// Usage: node scripts/test_inquiry_pages.cjs <Hugo production output directory>
// Requires Playwright. BROWSER_CHANNEL=chrome uses installed Chrome.
// Only local GET fixtures and synthetic JSON POST receipts are allowed.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const root = path.resolve(process.argv[2] || "public");
const origin = "https://www.baohengplastic.com";

async function test() {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 }, serviceWorkers: "block", reducedMotion: "reduce"
    });
    page.setDefaultTimeout(10000);
    const errors = [], posts = [];
    let status = 503, next;
    page.on("pageerror", e => errors.push(e.message));
    await page.route("**/*", route => {
      const req = route.request(), u = new URL(req.url());
      if (u.origin !== origin) return route.abort();
      if (req.method() === "POST" && u.pathname === "/api/lead") {
        posts.push(req.postDataBuffer()?.toString("utf8") || "");
        return route.fulfill({ status, json: status === 200
          ? { saved: true, created: true, redirect: next } : { error: "test" } });
      }
      if (req.method() !== "GET") return route.abort();
      const file = path.join(root, decodeURIComponent(u.pathname), u.pathname.endsWith("/") ? "index.html" : "");
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.abort();
      return route.fulfill({ path: file });
    });
    const events = () => page.evaluate(() =>
      (window.dataLayer || []).filter(e => e.event === "baoheng_lead_submit_success"));
    const download = page.locator("#dl-btn");
    for (const lang of ["en", "zh", "ko", "es", "ru", "fr"]) {
      const prefix = lang === "en" ? "" : "/" + lang;
      const base = origin + prefix;
      next = base + "/thanks/";
      await page.goto(base + "/selection-support/");
      // Pointer users pick a family and can enter the form directly.
      const family = page.locator(".select-family button").first();
      await family.click();
      assert.equal(await family.getAttribute("aria-pressed"), "true", lang);
      const message = page.locator("#selection-support-form textarea[name=message]");
      await message.click();
      assert.ok(await message.evaluate(el => el === document.activeElement), lang);

      // Tab reveals a shortcut before the family controls. Check real keyboard access.
      await page.locator("main .crumb a").last().focus();
      await page.keyboard.press("Tab");
      const skip = page.locator('main a[href="#selection-support-form"]');
      assert.ok(await skip.evaluate(el => el === document.activeElement &&
        el.getBoundingClientRect().width > 1 && el.getBoundingClientRect().height > 1), lang);
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => {
        const el = document.getElementById("selection-support-form");
        return el && document.activeElement === el && scrollY > 0 && el.getBoundingClientRect().top < innerHeight;
      });
      await page.goto(next + "?dl=brochure-a4");
      assert.equal(await download.getAttribute("href"), "/downloads/brochure-a4", lang);
      assert.ok(await download.isVisible(), lang + " download missing");
      assert.deepEqual(await events(), []);
      await page.goto(next + "?dl=..%2Fbad");
      assert.ok(await download.isHidden(), lang + " invalid download slug");
      const dir = "/resources/buying-guides/";
      const first = fs.readdirSync(path.join(root, prefix, dir)).sort().find(name =>
        /^\d/.test(name) && fs.existsSync(path.join(root, prefix, dir, name, "index.html")));
      assert.ok(first);
      const article = prefix + dir + first + "/";
      await page.goto(origin + article + "?utm_source=offline-test&utm_campaign=local-" + lang);
      await page.goto(base + "/contact/", { referer: origin + article });
      const form = page.locator("form.lead-form:visible").first();
      assert.deepEqual(await form.locator("label :is(input,textarea):visible").evaluateAll(els =>
        els.map(el => [el.name,el.required])), [
        ["name",true], ["country",true], ["email",true], ["phone",true], ["message",false]
      ], lang + " required fields and optional notes");
      const extra = form.locator(".lead-extra");
      await extra.locator("summary").click();
      assert.deepEqual(await extra.locator("input:visible").evaluateAll(els =>
        els.map(el => [el.name,el.required])), [["qty",false], ["company",false], ["application",false]]);
      await extra.locator("[name=qty]").fill("200");
      await extra.locator("summary").click();
      assert.ok(await extra.locator("[name=qty]").isHidden());
      assert.equal(await form.evaluate(el => new FormData(el).get("qty")), "200");
      assert.equal(await form.locator("input[name=language]").inputValue(), lang);
      assert.equal(await form.locator("input[name=content_asset]").inputValue(), article);
      assert.equal(await form.locator("input[name=utm_campaign]").inputValue(), "local-" + lang);
      const fields = {name: "Offline Test", country: "China", email: "qa@example.invalid",
        phone: "+12025550123", message: "Local test only"};
      for (const [key, value] of Object.entries(fields)) await form.locator("[name=" + key + "]").fill(value);
      const submit = () => form.evaluate(el => el.requestSubmit());
      posts.length = 0;
      status = 503;
      await submit();
      await form.locator(".lead-form__status").waitFor({ state: "visible" });
      assert.equal(posts.length, 1);
      assert.deepEqual(await events(), []);
      assert.equal(await form.locator("[name=message]").inputValue(), fields.message);
      assert.ok(await form.locator('button[type="submit"]').isEnabled());
      status = 200;
      await Promise.all([page.waitForURL(next), submit()]);
      assert.equal(posts.length, 2);
      const ids = posts.map(s => /name="submission_id"\r?\n\r?\n([a-f0-9-]+)/.exec(s)?.[1]);
      assert.ok(ids[0] && ids[0] === ids[1], lang + " missing or unstable draft id");
      assert.ok(await download.isHidden());
      const success = await events();
      assert.equal(success.length, 1);
      assert.equal(success[0].language, lang);
      assert.equal(success[0].content_asset, article);
      assert.ok(!JSON.stringify(success).includes(fields.email));
      await page.reload();
      assert.deepEqual(await events(), []);
      assert.deepEqual(errors, []);
      console.log(lang + " · selection, download, article attribution, error recovery, single conversion · OK");
    }
  } finally { await browser.close(); }
}
test().catch(err => { console.error(err); process.exitCode = 1; });
