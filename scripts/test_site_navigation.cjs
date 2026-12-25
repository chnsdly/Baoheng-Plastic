// Local deployment check. Run with node scripts/test_site_navigation.cjs path-to-rendered-site.
// All HTTP requests stay in the fresh build. Forms are never submitted.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const {chromium} = require("playwright");
const root = path.resolve(process.argv[2] || "public");
const domain = "https://www.baohengplastic.com";
const shots = process.env.SITE_SCREENSHOTS;
const issues = [];
const cache = new Map();

async function serve(route) {
  const req = route.request(), url = new URL(req.url());
  if (url.origin !== domain || req.method() !== "GET") return route.abort();
  const file = path.join(root, decodeURIComponent(url.pathname), url.pathname.endsWith("/") ? "index.html" : "");
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) {
    issues.push("Missing " + url.pathname);
    return route.abort();
  }
  if (["script","stylesheet"].includes(req.resourceType())) {
    if (!cache.has(file)) cache.set(file, fs.readFileSync(file));
    return route.fulfill({body:cache.get(file), contentType:file.endsWith(".css") ? "text/css" : "text/javascript"});
  }
  return route.fulfill({path:file});
}
function expect(value,note) {
  if (!value) issues.push(note);
}
async function checkSite(page,lang) {
  const prefix = lang === "en" ? "" : "/" + lang;
  const href = slug => prefix + "/" + slug;
  const go = async slug => {
    await page.goto(domain + href(slug),{waitUntil:"domcontentloaded"});
    await page.waitForLoadState("load");
    expect(await page.locator("main h1").count() === 1, lang+" "+slug+" h1");
    expect(await page.locator('a[href$="/about/"]').count() === 0, lang+" old route");
    for (const kind of [".nav","#drawer"]) for (const pageName of ["manufacturing","contact"]) {
      expect(await page.locator(kind+' a[href="'+href(pageName+'/')+'"]:not([data-quote])').count()===1,lang+" missing "+pageName+" in "+kind);
    }
  };
  const width = async(w,name) => {
    await page.setViewportSize({width:w,height:w<480?844:910});
    await page.evaluate(()=>document.fonts.ready);
    let bounds = await page.evaluate(()=>{
      const rects=Array.from(document.querySelectorAll('.mast .nav,.mast .brand,.mast .chooser')).map(el=>el.getBoundingClientRect()).filter(r=>r.width).sort((a,b)=>a.x-b.x);
      return [document.documentElement.scrollWidth-window.innerWidth,rects.some((r,i)=>r.right>window.innerWidth+1||i>0&&r.left<rects[i-1].right-1)];
    });
    expect(bounds[0]<=1&&!bounds[1], [lang,name,w,"overflow",bounds]);
    const nav=await page.locator("header.mast .nav").isVisible(), menu=await page.locator("header.mast .menu").isVisible();
    expect(menu!==nav,[lang,name,w,"menu",menu,nav]);
  };
  const shot = async(name,fullPage=false) => {
    if(!shots||!["zh","en"].includes(lang))return;
    await page.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].filter(i=>i.src).map(i=>{i.loading="eager";return i.decode().catch(()=>{})}))});
    await page.screenshot({path:path.join(shots,lang+"-"+name+".jpg"),quality:80,fullPage,animations:"disabled"});
  };
  await go("");
  for(const w of [1440,1200,1151,1150,1100,1041,1024,768,390,320]) await width(w,"home");
  await width(1360,"home");
  await shot("home");
  const factory = page.locator('.nav a[href="'+href('manufacturing/')+'"]');
  await factory.click();
  await page.locator("main .works").waitFor();
  expect(await page.locator(".works img").count()>=5,lang+" manufacturing photos");
  expect(await page.locator('.mast .nav [aria-current="page"]').count()===1,lang+" manufacturing active");
  for(const w of [1151,1440,860,320,390])await width(w,"manufacturing");
  await shot("works-m");
  await width(1330,"manufacturing"); await shot("works",true);
  await width(390,"manufacturing");
  await page.locator(".mast .menu").click();
  await page.locator("#drawer").waitFor();
  await shot("drawer");
  const contact = page.locator('#drawer a[href="'+href('contact/')+'"]:not([data-quote])');
  await contact.click();
  await page.locator("main #contact-inquiry").waitFor();
  expect(new URL(page.url()).pathname===href("contact/"),lang+" mobile contact target");
  expect(await page.locator("form.lead-form").count()===1,lang+" form");
  expect(await page.locator('.nav a[aria-current=page]').count()===1,lang+" active");
  for(const scheme of ['tel:', 'mailto:', 'https://wa.me/']) {
    expect(await page.locator('main a[href^="'+scheme+'"]:visible').count()===1,lang+' '+scheme);
  }
  for(const w of [320,640,930,1151,390])await width(w,"contact");
  await shot("contact-m");await width(1300,"contact");await shot("contact",true);
  await page.locator('.mast .nav a[href="'+href('manufacturing/')+'"]').click();
  await page.locator(".works-intro .btn").click();
  await page.locator("main #contact-inquiry").waitFor();
  expect(new URL(page.url()).searchParams.get("intent")==="manufacturing-support", lang+" intent");
  await go("products/pallets/rackable-plastic-pallets/3-runner_1210/");
  for(const w of [320,390,1151,1360])await width(w,"pallet");
  await shot("model");
  const thumb=page.locator('[data-pic]');
  const count=await thumb.count();expect(count>=2 && count<5, lang+" gallery "+count);
  await thumb.last().click();
  expect(await thumb.last().getAttribute("aria-current")==="true", lang+" gallery last image");
  await page.locator('.galmain').click();
  await page.locator('#viewer[open]').waitFor();
  await page.keyboard.press("Escape");
  await page.locator("#viewer").waitFor({state:"hidden"});
  await go("404.html");await width(390,"404");
  expect((await page.locator('meta[name="robots"]').getAttribute("content")).includes("noindex"),lang+" 404");
  console.log(lang,"navigation, responsive widths, factory, contact, gallery, 404 checked",issues.length);
}
(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL});
 try {
   if(shots)fs.mkdirSync(shots,{recursive:true});
   const page=await browser.newPage({serviceWorkers:"block",reducedMotion:"reduce"});
   page.setDefaultTimeout(15000);
   page.setDefaultNavigationTimeout(50000);
   page.on("pageerror",e=>issues.push(e.message));
   await page.context().route("**/*",serve);
   for(const lang of ["zh","en","ru","fr","es","ko"])await checkSite(page,lang);
   assert.deepEqual(issues,[]);
 }finally{await browser.close()}
})().catch(err=>{console.error(issues,err);process.exitCode=1});
