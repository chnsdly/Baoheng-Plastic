// Usage: node scripts/test_load_search.cjs <Hugo output directory>
// Needs Playwright and Chromium. Set BROWSER_CHANNEL=chrome for installed Chrome.
// Requests are fulfilled from the selected local build; no traffic leaves the browser.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {chromium} = require("playwright");
const root = path.resolve(process.argv[2] || "public");
const site = "https://www.baohengplastic.com";
const queries = {
  en: ["dynamic 1,000 kg", "static 3 tons", "rackable 1t", "dynamic 0.9 t"],
  zh: ["动载1,000公斤", "静载３吨", "货架载荷 1 吨", "动载 900 千克"],
  fr: ["charge dynamique 1 000 kg", "statique 3 tonnes", "sur rack 1 t", "dynamique 0,9 t"],
  es: ["carga dinámica 1.000 kg", "estática 3 toneladas", "en rack 1 t", "dinámica 0,9 t"],
  ru: ["Динамика 1 000 кг", "Статическая нагрузка 3 т", "Стеллаж 1 т", "динамическая 0,9 т"],
  ko: ["동하중 1,000 kg", "정하중 3톤", "랙 하중 1톤", "동하중 0.9 t"]
};
async function test() {
  const browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844},serviceWorkers:"block"});
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", err => errors.push(err.message));
    await page.route("**/*", route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() !== "GET" || url.origin !== site) return route.abort();
      const file = path.join(root,decodeURIComponent(url.pathname),url.pathname.endsWith("/") ? "index.html" : "");
      if (!file.startsWith(root+path.sep) || !fs.existsSync(file)) return route.abort();
      return route.fulfill({path:file});
    });
    for (const [lang, terms] of Object.entries(queries)) {
      const url = site + (lang === "en" ? "" : "/" + lang) + "/products/pallets/?per=all";
      await page.goto(url);
      const q = page.locator("input[name=q]");
      const prompt = page.locator("#load-choice");
      const cards = page.locator("#cards .tile");
      const data = await cards.evaluateAll(items => items.map(el => ({...el.dataset})));
      const keys = () => cards.evaluateAll(items => items.filter(el => !el.hidden).map(el => el.dataset.key).sort());
      const expected = (type,value) => data.filter(item => parseFloat(item[type]) >= value).map(item => item.key).sort();
      const check = async (query, wanted) => {
        await q.fill(query);
        assert.deepEqual(await keys(),wanted,lang+" "+query);
      };
      assert.equal(new Set(data.map(el => el.key)).size,44,lang+" pallet catalog");
      const dyn = expected("dynamic",1), rack = expected("racking",1);
      assert.equal(dyn.length,20);
      assert.equal(rack.length,9);
      const localized = {en:"steel pipes",zh:"可加钢管",fr:"tubes en acier",es:"tubos de acero",ru:"стальные трубы",ko:"강관 보강"};
      const steel = data.filter(item => item.steel === "optional").map(item => item.key).sort();
      assert.equal(steel.length,9);
      const optionLabel = await page.locator('select[name=steel] option[value="optional"]').textContent();
      for (const term of ["steel tubes","steel-reinforced",localized[lang],optionLabel]) await check(term,steel);
      assert.equal(await page.locator("#cards .tile:not([hidden]) .steel-note").count(),steel.length);
      await check(localized[lang]+" 1200x1000",data.filter(r => steel.includes(r.key) && r.dims.startsWith("1200 × 1000")).map(r => r.key).sort());
      await page.goto(url + "&steel=optional&view=table");
      assert.deepEqual(await keys(),steel);
      const selected = page.locator("#spec-view [data-key]:not([hidden])");
      assert.deepEqual(await selected.evaluateAll(rows=>rows.map(r=>r.dataset.key).sort()),steel);
      assert.equal(await selected.locator(".steel-note").count(),steel.length);
      assert.equal(new URL(await page.locator("#langs a[lang]").first().getAttribute("href"),site).searchParams.get("steel"),"optional");
      await page.locator("#filters [data-clear]").click();
      assert.equal(await page.locator("select[name=steel]").inputValue(),"");
      await page.locator('[data-view="grid"]').click();
      await check(terms[0],dyn);
      const translated = await page.locator("#langs a[lang]").first().getAttribute("href");
      assert.ok(new URL(translated,site).searchParams.get("q").includes("1000 kg"),translated);
      await check(terms[1],expected("static",3));
      await check(terms[2],rack);
      await check(terms[3],expected("dynamic",0.9));
      for (const term of ["dynamic 1000 kg","dynamic 1 t","1t dynamic"]) await check(term,dyn);
      for (const term of ["rackable 2t","racking 2t","racking 1500 kg"]) {
        await check(term,expected("racking",term.includes("1500") ? 1.5 : 2));
        assert.equal(await page.locator(".empty").isVisible(),true);
      }
      for (const term of ["dynamic 0 t","dynamic -1t","dynamic 1 50 kg","dynamic > 1t","dynamic 1,,000 kg","dynamic 10 lbs","static dynamic 1t","static 3t dynamic 1t"]) {
        await check(term,[]);
        assert.equal(await prompt.innerText(),await prompt.getAttribute("data-example"),term);
      }
      await check("1000 kg",[]);
      assert.equal(await prompt.locator("button").count(),3);
      await prompt.locator("button").nth(1).click();
      assert.deepEqual(await keys(),dyn);
      await page.reload();
      assert.deepEqual(await keys(),dyn);
      await check("1200 × 1000",data.filter(r => r.dims.startsWith("1200 × 1000")).map(r => r.key).sort());
      const matching = await keys();
      assert.equal(matching.length,8);
      for (const term of ["1,200 x 1,000 mm","1200*1000"]) await check(term,matching);
      await check("1200 x 1000 dynamic 1t",dyn.filter(key => matching.includes(key)));
      if (lang === "en") {
        await check("1210 3 runner",["3-runner_1210"]);
        await check("racking 1,500 kg",[]);
        await check("racking 1.5t",[]);
        await check("dynamic 1.000 kg",[]);
        assert.equal(await prompt.innerText(),await prompt.getAttribute("data-example"));
        await check("dynamic 1t",dyn);
        await page.locator('[data-view="table"]').click();
        const rows = await page.locator("#spec-view [data-key]:not([hidden])").evaluateAll(rows=>rows.map(row=>row.dataset.key).sort());
        assert.deepEqual(rows,dyn);
      }
      assert.deepEqual(errors,[]);
      console.log(lang+" · "+data.length+" cards, "+dyn.length+" dynamic ≥ 1 t, "+rack.length+" racking ≥ 1 t · OK");
    }
  } finally {
    await browser.close();
  }
}
test().catch(err=>{console.error(err);process.exitCode=1});
