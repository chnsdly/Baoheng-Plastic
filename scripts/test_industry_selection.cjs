// node scripts/test_industry_selection.cjs <Hugo output directory>
// Only serve the local build. Never submit an inquiry.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const {chromium} = require("playwright");
const root = path.resolve(process.argv[2] || "public");
const domain = "https://www.baohengplastic.com";

async function check() {
  const browser = await chromium.launch({channel: process.env.BROWSER_CHANNEL});
  try {
    const page = await browser.newPage({serviceWorkers:"block", viewport:{width:390,height:844}});
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.route("**/*", route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== domain || req.method() !== "GET") return route.abort();
      const file = path.join(root, decodeURIComponent(url.pathname), url.pathname.endsWith("/") ? "index.html" : "");
      if (!file.startsWith(root+path.sep) || !fs.existsSync(file)) return route.abort();
      return route.fulfill({path:file});
    });
    for (const prefix of ["","/zh","/fr","/es","/ko","/ru"]) {
      const base = domain + prefix;
      await page.goto(base+"/industries/");
      const sectors = await page.locator(".sectors-index .sector-card").evaluateAll(cards => cards.map(c => c.href));
      assert.equal(new Set(sectors).size, 8);
      const images = new Set();
      for (const url of sectors) {
        await page.goto(url);
        const slug = new URL(url).pathname.split("/").at(-2);
        const contact = base+"/selection-support/?industry="+slug;
        const calls = page.locator(".sector-actions a[href*='industry='],.sector-support a");
        assert.deepEqual(await calls.evaluateAll(nodes => nodes.map(a=>a.href)), [contact,contact],url);
        const products = await page.locator(".sector-products a").evaluateAll(nodes => nodes.map(a=>a.href));
        assert.equal(new Set(products).size, 3, url);
        assert.ok(products.every(href => href.startsWith(base+"/products/")), url);
        images.add(await page.locator("meta[property='og:image']").getAttribute("content"));
        await page.goto(contact);
        const heading = page.locator("#selection-title");
        const brief = JSON.parse(await heading.getAttribute("data-contexts"))[slug];
        assert.equal(await heading.textContent(),brief.title);
        assert.equal(await page.locator(".selection-desk [data-tip]").textContent(),brief.tip);
        const fields = await page.locator(".selection-desk form").evaluate(f=>Object.fromEntries(new FormData(f)));
        assert.equal(fields.industry,slug);
        assert.equal(fields.message,"");
        const translations = await page.locator("#langs a[lang]").evaluateAll(links=>links.map(a=>new URL(a.href).searchParams.get("industry")));
        assert.ok(translations.length && translations.every(v=>v===slug),contact);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),contact);
      }
      assert.equal(images.size,8);
      assert.deepEqual(errors,[]);
      console.log(prefix || "en","· 8 industry photos, recommendations, localized briefs and form context OK");
    }
  } finally {
    await browser.close();
  }
}
check().catch(err => { console.error(err); process.exitCode = 1; });
