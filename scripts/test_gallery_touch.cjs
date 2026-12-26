// node scripts/test_gallery_touch.cjs public [--source]
// Run against an isolated Hugo build. --source substitutes just storefront.js.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const root = path.resolve(process.argv[2] || "public");
const domain = "https://www.baohengplastic.com";
async function serve(route) {
  const req = route.request(), url = new URL(req.url());
  if (url.origin !== domain || req.method() !== "GET") return route.abort();
  const file = path.join(root, decodeURIComponent(url.pathname), url.pathname.endsWith("/") ? "index.html" : "");
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.abort();
  if (process.argv.includes("--source") && url.pathname.startsWith("/js/storefront.")) {
    return route.fulfill({path:path.resolve(__dirname,"../assets/js/storefront.js")});
  }
  return route.fulfill({path:file});
}

(async () => {
  const browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL});
  try {
    const page = await browser.newPage({viewport:{width:360,height:800},
      hasTouch:true,isMobile:true,reducedMotion:"reduce",serviceWorkers:"block"});
    page.setDefaultTimeout(7000);
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.context().route("**/*",serve);
    const input = await page.context().newCDPSession(page);
    const send = (type,touchPoints) => input.send("Input.dispatchTouchEvent",{type,touchPoints});
    const main = page.locator(".galmain"), surface = page.locator("#viewer .canvas button");
    const viewer = page.locator("#viewer[open]");
    const go = slug => page.goto(domain + "/products/" + slug + "/",{waitUntil:"domcontentloaded"});
    const photo = () => page.locator('[data-pic][aria-current="true"]').getAttribute("data-pic");
    const frame = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    async function drag(el,dx,dy=0,pair=false) {
      const r = await el.boundingBox();
      const x = Math.round(r.x + r.width/2 - dx/2), y = Math.round(r.y+r.height/2-dy/2);
      const points = i => [0,...(pair?[1]:[])].map(id => ({id,x:x+dx*i/6,y:y+dy*i/6+id*30}));
      await send("touchStart",points(0));
      for(let i=1;i<=6;i++) await send("touchMove",points(i));
      await send("touchEnd",[]);
      await frame();
    }

    await go("pallets/rackable-plastic-pallets/3-runner_1210");
    assert.equal(await page.locator(".thumbs a").count(),3);
    await page.locator(".thumbs").evaluate(el => el.style.maxWidth="115px");
    await drag(main,-100);
    assert.equal(await photo(),"1");
    assert.equal(await viewer.count(),0);
    await drag(main,-100,0,true);
    assert.equal(await photo(),"1");
    await drag(main,100);
    assert.equal(await photo(),"0");
    await drag(main,100);
    assert.equal(await photo(),"2");
    assert(await page.locator(".thumbs").evaluate(el => el.scrollLeft > 0));
    await main.tap();
    await viewer.waitFor();
    await drag(surface,-100);
    assert.equal(await photo(),"0");
    await surface.tap();
    await page.locator(".canvas .zoomed").waitFor();
    const left = () => page.locator(".canvas").evaluate(el => el.scrollLeft);
    const start = await left();
    await drag(page.locator(".canvas"),-100);
    assert.equal(await photo(),"0");
    assert(await left() > start, "zoomed photo pans horizontally");
    await page.keyboard.press("Escape");
    await page.locator(".drawing [data-zoom]").first().tap();
    await viewer.waitFor();
    assert.match(await page.locator(".lightTitle").textContent(), /Dimension drawing/);
    await page.keyboard.press("ArrowRight");
    assert.equal(await photo(),"2");
    assert.match(await page.locator(".lightTitle").textContent(), /Steel tube layout/);
    await page.keyboard.press("Escape");
    await page.evaluate(() => window.scrollTo({top:0,behavior:"instant"}));
    await drag(main,0,-90);
    assert(await page.evaluate(() => scrollY>0), "vertical page scroll preserved");
    assert.equal(await photo(),"2");

    await go("crates-boxes-totes/folding-crates/foldable-crates");
    const selection = () => page.locator(".mainproduct").getAttribute("data-reference");
    const order = await selection();
    assert.match(order,/28-BF/);
    await drag(main,-100);
    assert.equal(await selection(),order);
    await main.tap();
    await viewer.waitFor();
    await drag(surface,-100);
    assert.match(await page.locator(".lightTitle").textContent(), /31-BF/);
    await page.keyboard.press("Escape");
    assert.equal(await selection(),order);
    await main.tap();
    assert.match(await page.locator(".lightTitle").textContent(), /28-BF/);
    await page.keyboard.press("Escape");
    await go("waste-bins/660l-waste");
    await drag(main,-100);
    assert.equal(await viewer.count(),0);
    await main.tap();
    await viewer.waitFor();
    assert.equal(await page.locator("#viewer [data-next]:visible").count(),0);
    assert.deepEqual(errors,[]);
    console.log("Touch gallery passed: swipes, thumbnail strip, pinch, pan, scroll, drawing, model isolation and single photo.");
  } finally { await browser.close(); }
})().catch(e => {console.error(e);process.exitCode=1;});
