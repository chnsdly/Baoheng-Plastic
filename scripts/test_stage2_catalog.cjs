// Usage: node scripts/test_stage2_catalog.cjs <Hugo production output directory>
// Playwright + Chromium. BROWSER_CHANNEL=chrome selects the installed Chrome.
// Serve only local GETs. Never follow contact links, submit a form or call an API.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const variants = require("../data/box_variants.json");
const root = path.resolve(process.argv[2] || "public");
const site = "https://www.baohengplastic.com";
const boxes = "/products/pallet-boxes-bulk-containers/foldable-pallet-boxes/";
const runner = "/products/pallets/rackable-plastic-pallets/3-runner_1210/";
const crates = "/products/crates-boxes-totes/folding-crates/foldable-crates/";
const article = "/resources/buying-guides/261222-600x400-crate-plastic-pallet-layout/";
const footprint = "1200 × 1000";
const ids = ["fpbss80", "fpbssdd80", "fpbvs80"].flatMap(base => [base+"a", base+"b"]);
const model = id => "1210-BF-" + id.toUpperCase();
const words = {en:/pallet/i, zh:/托盘/, fr:/palette/i, es:/pal[ée]/i, ru:/поддон/i, ko:/팔레트/};
const emptySections = /\/resources\/(?:faq|case-studies)\/(?:$|[?#<"])/;

function fileFor(url) {
  const p = decodeURIComponent(url.pathname);
  const file = path.join(root, p, p.endsWith("/") ? "index.html" : "");
  return file.startsWith(root + path.sep) && fs.statSync(file, {throwIfNoEntry:false})?.isFile() ? file : null;
}

function checkLink(href, prefix, destination) {
  const url = new URL(href, site);
  assert.equal(url.origin, site, href);
  assert.equal(url.pathname.match(/^\/(zh|fr|es|ru|ko)(?=\/)/)?.[0] || "", prefix, href);
  if (destination) assert.equal(url.pathname, prefix + destination, href);
  assert.ok(fileFor(url), "Missing local page: " + href);
  return url;
}

async function visible(locator, label) {
  assert.equal(await locator.count(), 1, label);
  assert.ok(await locator.isVisible(), "Hidden: " + label);
}

async function checkChat(page, code, phone) {
  const link = page.locator(".mainproduct [data-wa-product]");
  await visible(link, "Product WhatsApp " + code);
  const url = new URL(await link.getAttribute("href"));
  assert.equal(url.origin, "https://wa.me");
  assert.equal(url.pathname.replace(/\//g, ""), phone);
  const text = url.searchParams.get("text") || "";
  // A code present only in the URL is not a model in the message body.
  assert.ok(text.split("https://")[0].includes(code), "Missing WhatsApp model " + code + ": " + text);
  return text;
}

async function checkDiagrams(page, prefix) {
  const figure = page.locator("figure.crate-layers");
  await visible(figure, "Crate layout");
  const svgs = figure.locator(":scope > div > div > svg");
  assert.equal(await svgs.count(), 2);
  for (const i of [0, 1]) {
    const svg = svgs.nth(i);
    await visible(svg, "Layer " + i);
    assert.equal(await svg.locator('rect[width="600"][height="400"]').count(), 4 + i);
    assert.equal(await svg.locator('g[transform="rotate(90)"]').count(), i ? 3 : 0);
    const sizes = await svg.locator("rect,path").evaluateAll(nodes => nodes.map(node => {
      const { width, height } = node.getBBox();
      return [width, height];
    }));
    assert.equal(sizes.filter(([w,h]) => w === 1200 && h === (i ? 1000 : 800)).length, 1);
  }
  const text = (await figure.innerText()).replace(/\s/g, "");
  assert.ok(text.includes("2+2=4") && text.includes("2+3=5") && text.includes("90°"), text);
  checkLink(await figure.locator("figcaption a").getAttribute("href"), prefix, runner);
}

async function test() {
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL,
    args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"]
  });
  try {
    const context = await browser.newContext({
      serviceWorkers:"block", viewport:{width:390,height:844}, reducedMotion:"reduce"
    });
    const errors = [];
    const cache = new Map();
    await context.route("**/*", route => {
      const req = route.request(), url = new URL(req.url());
      if (req.method() !== "GET") {
        errors.push(req.method() + " blocked: " + url.pathname);
        return route.abort();
      }
      if (url.origin !== site || url.pathname.startsWith("/api/")) return route.abort();
      const file = fileFor(url);
      if (!file) return route.abort();
      if (["script","stylesheet"].includes(req.resourceType())) {
        if (!cache.has(file)) cache.set(file, fs.readFileSync(file));
        return route.fulfill({body: cache.get(file), contentType: file.endsWith(".css") ? "text/css" : "text/javascript"});
      }
      return route.fulfill({path:file});
    });
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    page.on("pageerror", e => errors.push(page.url() + " " + e.message));
    for (const [lang, keyword] of Object.entries(words)) {
      const prefix = lang === "en" ? "" : "/" + lang;
      const go = async route => {
        const url = checkLink(prefix + route, prefix);
        const response = await page.goto(url.href);
        assert.equal(response.status(), 200, url.href);
        assert.deepEqual(errors, []);
      };
      await go("/");
      const title = await page.title();
      assert.match(title, keyword);
      assert.match(title, /Baoheng/);
      assert.doesNotMatch(title, /…|\.\.\./);
      for (const selector of ['meta[property="og:title"]','meta[name="twitter:title"]']) {
        assert.equal(await page.locator(selector).getAttribute("content"), title);
      }
      const sizes = page.locator(".quick-sizes a");
      const sizeIndex = await sizes.evaluateAll((links, size) => links.findIndex(a =>
        new URL(a.href).searchParams.get("footprint") === size), footprint);
      assert.ok(sizeIndex >= 0, lang + " homepage size shortcut");
      const size = sizes.nth(sizeIndex);
      await visible(size, "Homepage " + footprint);
      const target = checkLink(await size.getAttribute("href"), prefix, "/products/pallets/");
      await go(target.pathname.slice(prefix.length) + target.search);
      assert.equal(await page.locator('select[name="footprint"]').inputValue(), footprint);
      const found = await page.locator("#cards .tile:visible").evaluateAll(cards => cards.map(c => c.dataset.footprint));
      assert.deepEqual(found, Array(8).fill(footprint), lang + " footprint results");

      await go("/resources/");
      const sidebar = page.locator(".guides35 aside a");
      assert.ok(await sidebar.count() >= 3);
      for (const href of await sidebar.evaluateAll(links => links.map(a => a.href))) {
        assert.doesNotMatch(checkLink(href, prefix).pathname, emptySections);
      }
      const sitemap = fileFor(new URL(prefix + "/sitemap.xml", site));
      assert.ok(sitemap, lang + " sitemap");
      assert.doesNotMatch(fs.readFileSync(sitemap, "utf8"), emptySections);
      for (const key of ["faq", "case-studies"]) {
        const legacy = "/resources/" + key + "/";
        await go(legacy);
        assert.match(await page.locator('meta[name="robots"]').getAttribute("content"), /\bnoindex\b/);
        assert.equal(await page.locator("#articles, [name=articleSearch]").count(), 0);
        const choices = page.locator(".guideRows35 article a:visible");
        const links = await choices.evaluateAll(anchors => anchors.map(a => a.href));
        assert.equal(new Set(links).size, 3, lang + legacy);
        for (const href of links) assert.doesNotMatch(checkLink(href, prefix).pathname, emptySections);
        const quote = page.locator(".guideRows35 > a.textlink");
        await visible(quote, lang + legacy + " inquiry");
        const url = checkLink(await quote.getAttribute("href"), prefix, "/contact/");
        assert.equal(url.searchParams.get("content_asset"), prefix + legacy);
      }

      await go("/contact/");
      const mail = page.locator('main a[href^="mailto:"]:visible').first();
      const tel = page.locator('main a[href^="tel:"]:visible').first();
      await visible(mail, lang+" email");
      await visible(tel, lang+" phone");
      assert.equal(await mail.getAttribute("href"), "mailto:sales@baohengplastic.com");
      const number = await tel.getAttribute("href");
      assert.match(number, /^tel:\+8613325077372$/);
      const phone = number.slice(5);
      await go(article);
      await checkDiagrams(page, prefix);
      await go(runner);
      await checkChat(page, "1210", phone);

      await go(boxes);
      const copy = variants.text[lang];
      for (const id of ids) {
        const card = page.locator('#cards .tile[data-key="'+id+'"]');
        await visible(card, id);
        checkLink(await card.getAttribute("href"), prefix, boxes+id+"/");
        assert.equal((await card.locator(".catalog-code").textContent()).trim(), model(id));
        assert.equal((await card.locator(".tag").textContent()).trim(), copy[id.endsWith("a") ? "bar" : "feet"].caption);
      }
      await page.locator("[data-display]").click();
      for (const id of ids) {
        const row = page.locator('#model-list [data-family="'+id+'"]');
        await visible(row, "Table " + id);
        const link = row.locator(".catalog-code");
        assert.equal((await link.textContent()).trim(), model(id));
        checkLink(await link.getAttribute("href"), prefix, boxes+id+"/");
      }
      for (const id of ids) {
        await go(boxes+id+"/");
        const main = page.locator(".mainproduct");
        assert.equal(await main.getAttribute("data-model"), id);
        assert.equal(await main.getAttribute("data-code"), model(id));
        assert.ok((await main.locator(".detail").innerText()).includes(model(id)), id);
        const other = id.slice(0,-1)+(id.endsWith("a") ? "b" : "a");
        const counterpart = main.locator(".detail .summary a.textlink");
        await visible(counterpart, "A/B counterpart " + id);
        checkLink(await counterpart.getAttribute("href"), prefix, boxes+other+"/");
        await checkChat(page, model(id), phone);
      }
      await go(crates);
      const options = page.locator(".mainproduct [data-option]");
      assert.ok(await options.count() >= 2);
      const first = await options.first().getAttribute("data-option");
      const second = await options.nth(1).getAttribute("data-option");
      await checkChat(page, first, phone);
      await options.nth(1).click();
      assert.equal(await options.nth(1).getAttribute("aria-current"), "true");
      assert.ok(!(await checkChat(page, second, phone)).includes(first), "Stale model " + first);
      assert.deepEqual(errors, []);
      console.log(lang + " · home, 8 pallets, resource fallbacks, contact, 4/5-crate plans, 3 box pairs and WhatsApp model switch · OK");
    }
  } finally {
    await browser.close();
  }
}
test().catch(err => {console.error(err); process.exitCode = 1;});
