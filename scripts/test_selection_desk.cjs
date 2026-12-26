// Usage: node scripts/test_selection_desk.cjs public
// Serve only local files. Exercise the buyer journey without submitting forms.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const {chromium} = require("playwright");
const origin = "https://www.baohengplastic.com";
const root = path.resolve(process.argv[2] || "public");
const issues = [];
const shots = process.env.SITE_SCREENSHOTS;
async function local(route){
  const req = route.request(), url = new URL(req.url());
  if (req.method() !== "GET") issues.push("Unexpected submit");
  if (url.origin !== origin || req.method() !== "GET") return route.abort();
  const f = path.join(root,decodeURIComponent(url.pathname),url.pathname.endsWith("/") ? "index.html" : "");
  if (!f.startsWith(root+path.sep) || !fs.existsSync(f)) {
    issues.push("Missing " + url.pathname);
    return route.abort();
  }
  return route.fulfill({path:f});
}
async function check(page,lang){
  const prefix = lang==="en" ? "" : "/" + lang;
  const open = slug=>page.goto(origin + prefix + "/" + slug);
  const shot = async id=>{
    if (shots && ["en","zh","ru"].includes(lang)) await page.screenshot({path:path.join(shots,lang+"-"+id+".jpg"),quality:85});
  };
  await open("selection-support/?product=Test%20model&product_ref=old");
  const desk = page.locator(".selection-desk");
  assert.equal(await page.locator("form.lead-form").count(),1);
  const btns = desk.locator(".select-family button");
  assert.equal(await btns.count(),4);
  const note = desk.locator("textarea[name=message]");
  const data = key=>desk.locator("[name="+key+"]").inputValue();
  assert.equal(await data("intent"),"selection-support");
  const h = await desk.evaluate(async el => {await document.fonts.ready;await Promise.all(Array.from(el.querySelectorAll("img")).map(pic=>pic.decode()));return document.documentElement.scrollHeight;});
  for (const w of [390,320,768,912,1360]){
    await page.setViewportSize({width:w,height: w>880 ? 910:844});
    const delta=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
    assert.ok(delta<=1,lang+" "+w+" "+delta);
    if(w===390||w===1360) await shot("selection-"+w);
  }
  await note.fill("Keep this draft");
  for (let i=0;i<4;i++){
    const btn=btns.nth(i);
    await btn.click();
    assert.equal(await data("product"),(await btn.textContent()).trim());
    assert.equal(await data("product_ref"),"");
    assert.equal(await data("message"),"Keep this draft");
    assert.equal(await note.getAttribute("placeholder"),await desk.locator("[data-tip]").textContent());
    assert.equal(await desk.locator("button[aria-pressed=true]").count(),1);
    assert.ok((await desk.locator("[data-browse]").getAttribute("href")).includes("/products/"));
    await btn.click();
    assert.equal(await data("product"),"Test model");
    assert.equal(await data("product_ref"),"old");
  }
  assert.equal(await page.locator(".select-reference details").count(),7);
  assert.equal(await page.locator(".select-reference details a").count(),16);
  await page.setViewportSize({width:390,height:844});
  await open("products/pallets/rackable-plastic-pallets/3-runner_1208/");
  const mass=page.locator("[data-mass]"), more=page.locator(".fit-alternatives");
  assert.ok(await mass.isVisible(), "Weight field is visible on initial mobile load");
  await mass.fill("950");
  assert.equal(await page.locator("[data-fit-result]").getAttribute("data-state"),"over");
  assert.ok(await more.isVisible(),lang+" missing alternative");
  const url=new URL(await more.getAttribute("href"));
  assert.equal(url.searchParams.get("footprint"),"1200 × 800");
  assert.equal(url.searchParams.get("q"),"dynamic 950 kg");
  await page.locator("#fit-check").evaluate(el=>el.scrollIntoView());
  await shot("load-choice");
  await more.click();await page.locator("#filters:not([inert])").waitFor();
  const choices = page.locator("#cards .tile:visible");
  assert.equal(await choices.count(),2);
  for(const el of await choices.all()){
    assert.ok(parseFloat(await el.getAttribute("data-dynamic"))>=.95);
    assert.equal(await el.getAttribute("data-footprint"),"1200 × 800");
  }
  await open("products/pallets/nestable-plastic-pallets/nine-leg_1311/");
  assert.equal(await page.locator(".fit-steel").count(),0);
  assert.ok(await mass.isVisible(), "Weight field is visible without the steel option");
  await page.locator("[data-use-case=racking]").click();
  assert.equal(await page.locator("[data-fit-result]").getAttribute("data-state"),"missing");
  assert.ok(await more.isVisible());
  await mass.fill("2000000");assert.ok(await more.isHidden());
  await mass.fill("950");await more.click();await page.locator("#filters:not([inert])").waitFor();
  assert.equal(await choices.count(),1);
  assert.equal(await choices.first().getAttribute("data-key"),"3-runner_1311");
  await choices.first().click();
  await page.locator('.review-tools a[href="#fit-check"]').click();
  await page.locator('.fit-steel').waitFor();
  await page.locator("[data-use-case=racking]").click();
  await page.locator(".fit-steel label").last().click();
  await mass.fill("990");
  await page.locator("[data-span]").fill("920");
  await page.locator("[data-request-fit]").click();
  const message = await page.locator("#inquiry textarea[name=message]").inputValue();
  assert.ok(message.includes("990 kg") && message.includes("920 mm"));
  assert.ok(message.includes(await page.locator(".fit-steel label").last().locator("span").textContent()));
  console.log(lang, "mobile height",h,"selection, drafts, fit alternatives, tube option passed");
}
(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:"reduce",serviceWorkers:"block"});
    await page.context().route("**/*",local);
    page.on("pageerror",e=>issues.push(e.message));
    page.setDefaultTimeout(18000);
    for (const lang of ["en","zh","fr","ru","es","ko"]) await check(page,lang);
    assert.deepEqual(issues,[]);
  } finally {await browser.close();}
})().catch(e=>{console.error(e,issues);process.exitCode=1;});
