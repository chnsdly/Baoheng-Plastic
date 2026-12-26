// Render the production build with no external requests or lead submissions.
const {chromium} = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(process.argv[2] || "public");
const origin = "https://www.baohengplastic.com";
const shots = process.env.STORE_REVIEW_SHOTS;
const errors = [];
(async () => {
  const browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL || "chrome"});
  try {
    const page = await browser.newPage({serviceWorkers:"block", reducedMotion:"reduce"});
    page.setDefaultTimeout(5500);
    page.on("pageerror", e => errors.push(e.message));
    await page.route("**/*", route => {
      const req = route.request(), u = new URL(req.url());
      if (u.origin !== origin || req.method() !== "GET") return route.abort();
      const file = path.join(root, decodeURIComponent(u.pathname), u.pathname.endsWith("/") ? "index.html" : "");
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) {
        errors.push("Missing " + u.pathname);
        return route.abort();
      }
      return route.fulfill({path:file});
    });
    const one = s => page.locator(s).first();
    for (const lang of ["zh","en","es","fr","ko","ru"]) {
      const host = origin + (lang === "en" ? "/" : "/" + lang + "/");
      const go = async slug => { await page.goto(host + slug); };
      async function width(w) {
        await page.setViewportSize({width:w,height:850});
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),lang + " overflow " + w + " " + page.url());
      }
      async function shot(name) {
        if (!shots || !["zh","fr"].includes(lang)) return;
        const w = page.viewportSize().width;
        await page.screenshot({path:path.join(shots,lang + "-" + name + "-" + w + ".jpg"),quality:80,animations:"disabled"});
      }
      await go("");
      await width(1440);
      assert.deepEqual(await page.locator("[data-scene]").allInnerTexts(),["01","02"]);
      await one('[data-scene="1"]').click();
      assert.equal(await one("#campaign.zoomed").count(),1);
      await one('[data-scene="0"]').click();
      await one('[data-drop="families"]').click();
      assert.equal(await page.locator("#families .category:visible").count(),4);
      assert.equal(await one('#families a[href*="steel=optional"]').count(),1);
      await shot("products");
      await page.keyboard.press("Escape");
      await one('[data-drop="industry35"]').click();
      assert.equal(await page.locator("#industry35 a:visible").count(),9);
      await page.keyboard.press("Escape");
      await one('[data-step="1"]').click();
      assert.equal(await one(".quick-sizes").isVisible(),false);
      await one('[data-step="-1"]').click();
      assert.equal(await page.locator(".quick-sizes a:visible").count(),3);
      await one("#industries").evaluate(e=>e.scrollIntoView());
      await one("#scenePhoto").evaluate(i=>i.decode());
      await shot("scenes");
      await one('[aria-controls="scene-2"]').click();
      assert.equal(await one(".scene-source").isVisible(),false);
      await one('[aria-controls="scene-0"]').click();
      assert.equal(await one(".scene-source").isVisible(),true);
      await page.evaluate(()=>window.scrollTo(0,0));
      for (const w of [320,390,820]) {
        await width(w);
        await one("[data-drop=drawer]").click();
        const rect = await one("#drawer").boundingBox();
        assert.ok(Math.abs(rect.x) < 1 && Math.abs(rect.width-w)<1,lang+" drawer "+JSON.stringify(rect));
        assert.equal(await page.locator("#drawer .category:visible").count(),4);
        await shot("drawer");
        await page.keyboard.press("Escape");
      }
      await go("products/pallets/?footprint=1200+%C3%97+1000");
      await width(390);
      assert.equal(await one('#filters [name=handling]').isVisible(),false);
      assert.equal(await page.locator("#cards .tile:visible").count(),8);
      await shot("chips");
      await one(".chips35 button:not([data-clear])").click();
      assert.equal(await one('[name=footprint]').inputValue(),"");
      await one("[data-refine]").click();
      assert.equal(await one('#filters [name=handling]').isVisible(),true);
      await one('[name=footprint]').selectOption({label:"1200 × 1000"});
      await one('[name=handling]').selectOption("rated");
      assert.ok(await one('#cards [data-key="3-runner_1210"]').isVisible());
      await shot("expanded");
      await one("[data-refine]").click();
      assert.equal(await page.locator(".chips35 button:not([data-clear]):visible").count(),2);
      await one(".chips35 [data-clear]").click();
      for (const w of [320,390,768,1151,1440]) {
        await width(w);
        await shot("pallets");
      }
      await go("resources/");
      await shot("articles");
      await one("[name=articleSearch]").fill("600");
      for (const n of ["0","2"]) {
        await one("select[name=group]").selectOption(n);
        assert.ok(await one('#matches a[href*="261222-600x400"]').isVisible(),lang + " article group " + n);
      }
      await go("industries/warehousing-logistics/");
      await one(".sector-hero img").evaluate(i=>i.decode());
      assert.ok(await one(".scene-source").isVisible());
      for (const w of [1440,820,390]) { await width(w); await shot("warehouse"); }
      console.log(lang + " navigation, homepage, category filters, article groups and warehouse OK");
    }
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
