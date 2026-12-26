// Usage: node scripts/test_pallet_review.cjs <Hugo output directory>
// Requires Playwright and Chromium. BROWSER_CHANNEL=chrome uses an installed Chrome.
// Serve only local files, block all other requests and stub the native print dialog.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {chromium} = require("playwright");

const root = path.resolve(process.argv[2] || "public");
const origin = "https://www.baohengplastic.com";
const runner = "3-runner_1210";
const missingRack = "nine-leg_1210";
const dimensions = "1200 × 1000 × 150 mm";
const widths = [390, 1440];
const viewport = width => ({width, height: width === 390 ? 844 : 960});

function localBuild(route, errors) {
  const req = route.request(), url = new URL(req.url());
  if (url.pathname === "/api/lead") errors.push("Unexpected request to the lead endpoint");
  if (req.method() !== "GET" || url.origin !== origin || url.pathname.startsWith("/api/")) return route.abort();
  const file = path.resolve(root, "." + decodeURIComponent(url.pathname), url.pathname.endsWith("/") ? "index.html" : "");
  if (!file.startsWith(root + path.sep) || !fs.statSync(file, {throwIfNoEntry:false})?.isFile()) {
    if (["document", "stylesheet", "script"].includes(req.resourceType())) errors.push("Missing " + url.pathname);
    return route.abort();
  }
  return route.fulfill({path:file});
}

async function checkWidths(page, stage) {
  const original = page.viewportSize();
  for (const width of widths) {
    await page.setViewportSize(viewport(width));
    const overflow = await page.evaluate(async () => {
      await document.fonts.ready;
      const elements = [document.documentElement, document.querySelector("#inquiry[open]")].filter(Boolean);
      return elements.map(el => el.scrollWidth - el.clientWidth);
    });
    assert.ok(overflow.every(px => px <= 1), stage + " overflow at " + width + "px (page/dialog): " + overflow);
  }
  await page.setViewportSize(original);
}

async function checkRatings(cells, values, label) {
  const texts = await cells.allTextContents();
  assert.equal(texts.length, 3, label);
  texts.forEach((text, i) => {
    if (values[i] === null) assert.equal(text.trim(), "—", label + " missing rating");
    else {
      assert.match(text, /kg/i, label);
      assert.equal(text.replace(/\D/g, ""), String(values[i]), label);
    }
  });
}

async function checkOpenings(rows) {
  const texts = await rows.allTextContents();
  assert.equal(texts.length, 2);
  for (const [side, height] of [[1000,115], [1200,90]]) {
    const row = texts.find(text => text.includes(side + " mm"));
    assert.ok(row, "Missing " + side + " mm side");
    assert.ok(row.includes("280 × " + height + " mm"), row);
  }
}

async function checkComparison(page) {
  const same = page.locator('#comparison [data-set="same"]');
  const series = page.locator('#comparison [data-set="series"]');
  const rows = same.locator("tbody tr[data-key]");
  assert.equal(await page.locator('[data-compare="same"]').getAttribute("aria-pressed"), "true");
  assert.ok(await same.isVisible());
  assert.ok(await series.isHidden());
  const ids = await rows.evaluateAll(items => items.map(item => item.dataset.key));
  assert.equal(ids.length, 8);
  assert.equal(new Set(ids).size, 8);
  assert.equal(await same.locator("tr.selected").getAttribute("data-key"), runner);
  for (const text of await rows.locator("td.dim33").allTextContents()) assert.match(text, /^1200 × 1000 × /);
  const row = id => same.locator('tr[data-key="' + id + '"]');
  await checkRatings(row(runner).locator("td[data-col]"), [3000,900,1000], "runner comparison");
  await checkRatings(row(missingRack).locator("td[data-col]"), [2000,700,null], "nine-leg comparison");
  const target = await row(missingRack).locator("th a").getAttribute("href");
  await page.locator('[data-compare="series"]').click();
  assert.ok(await series.isVisible());
  assert.ok(await same.isHidden());
  await page.locator('[data-compare="same"]').click();
  assert.ok(await same.isVisible());
  return new URL(target, page.url()).href;
}

async function checkFit(page, missing = false) {
  const panel = page.locator("#fit-check");
  const mass = panel.locator("[data-mass]"), span = panel.locator("[data-span]");
  assert.ok(await mass.isHidden(), "Load tool is initially collapsed");
  assert.ok(await page.evaluate(() => {
    const before = (a,b) => document.querySelector(a).compareDocumentPosition(document.querySelector(b)) & Node.DOCUMENT_POSITION_FOLLOWING;
    return Boolean(before(".mainproduct",".sheet33") && before(".sheet33","#fit-check") &&
      before("#fit-check","#comparison") && before("#comparison",".review-close"));
  }), "Specs should precede the load tool and comparison");
  const jump = page.locator('.review-tools a[href="#fit-check"]');
  await jump.click();
  assert.ok(await mass.isVisible());
  await panel.locator("summary").click();
  assert.ok(await mass.isHidden());
  await jump.click();
  assert.ok(await mass.isVisible(), "Repeated anchor clicks reopen the tool");
  const result = panel.locator("[data-fit-result]");
  const state = async expected => {
    const actual = await result.getAttribute("data-state");
    assert.equal(actual, expected, "load " + await mass.inputValue() + " kg, span " + await span.inputValue() + " mm");
    if (expected !== "empty") assert.ok((await result.innerText()).trim(), "Missing feedback: " + expected);
  };
  const mode = async (kind, limit) => {
    const button = panel.locator('[data-use-case="' + kind + '"]');
    await button.click();
    assert.equal(await button.getAttribute("aria-pressed"), "true");
    assert.equal(await panel.locator('[data-use-case][aria-pressed="true"]').count(), 1);
    assert.equal(await span.isVisible(), kind === "racking");
    assert.equal(await button.getAttribute("data-limit"), limit);
    assert.equal(await panel.locator("[data-case-note]").textContent(), await button.getAttribute("data-hint"));
  };
  const enter = async (value, expected) => { await mass.fill(value); await state(expected); };
  await state("empty");
  await mode("dynamic", missing ? "700" : "900");
  if (missing) {
    await enter("700", "within");
    await enter("701", "over");
    await mode("racking", "");
    await enter("1", "missing");
    assert.match(await panel.locator("[data-fit-limit]").innerText(), /—$/);
    return;
  }
  await enter("900", "within");
  await enter("901", "over");
  await enter("９００", "within");
  await enter("900kg", "within");
  await enter("1 000 kg", "over");
  const language = await page.locator("html").getAttribute("lang");
  await enter("1,000 kg", /^(en|ko|zh)/.test(language) ? "over" : "invalid");
  await enter("1.000", /^es/.test(language) ? "over" : "invalid");
  for (const value of ["0", "-1", "1.5", "1,00", "900mm", "1e3", "1000.0"]) await enter(value, "invalid");
  await panel.locator("[data-request-fit]").click();
  assert.ok(await page.locator("#inquiry").isHidden());
  assert.ok(await mass.evaluate(el => el === document.activeElement));
  await enter("", "empty");
  await mode("static", "3000");
  await enter("3000", "within");
  await enter("3001", "over");
  await mode("racking", "1000");
  await enter("1001", "over");
  await enter("1000", "within");
  await span.fill("0");
  await state("invalid");
  await panel.locator("[data-request-fit]").click();
  assert.ok(await page.locator("#inquiry").isHidden());
  assert.ok(await span.evaluate(el => el === document.activeElement));
  await span.fill("950");
  await state("within");
  await panel.locator("summary").click();
  assert.ok(await mass.isHidden());
  await panel.locator("summary").press("Enter");
  assert.equal(await span.inputValue(), "950");
  assert.equal(await mass.inputValue(), "1000");
  await mode("dynamic", "900");
  await state("over");
  assert.doesNotMatch(await page.locator("[data-print-use] p").textContent(), /950 mm/);
  await mode("racking", "1000");
  await state("within");
}

async function checkDraft(page, product) {
  const dialog = page.locator("#inquiry"), message = dialog.locator('textarea[name="message"]');
  const close = () => dialog.locator("[data-close]").click();
  const open = async (selector, type) => {
    await page.locator(selector).click();
    await dialog.waitFor({state:"visible"});
    assert.equal(await dialog.locator('[name="form_type"]').inputValue(), type);
    assert.equal(await dialog.locator('[name="product"]').inputValue(), product);
    assert.equal(await dialog.locator(".itemref strong").innerText(), product);
    const ref = await dialog.locator('[name="product_ref"]').inputValue();
    assert.ok(ref.includes(runner) && ref.includes(dimensions), ref);
    return message.inputValue();
  };
  const fit = () => open("#fit-check [data-request-fit]", "selection-support");
  const initial = await fit();
  assert.match(initial, /1000 kg/);
  assert.match(initial, /950 mm/);
  const draft = initial + "\nKeep my packaging note.";
  await message.fill(draft);
  await checkWidths(page, "inquiry");
  await close();
  assert.equal(await fit(), draft);
  await close();
  assert.equal(await open(".mainproduct [data-quote]", "product-detail"), "");
  const extra = dialog.locator(".quote-fit");
  const attach = extra.locator("input"), editor = extra.locator("textarea");
  const payload = () => dialog.locator("form").evaluate(form=>new FormData(form).get("message"));
  assert.ok(await extra.isVisible());
  assert.ok(!await attach.isChecked());
  assert.match(await extra.innerText(), /1000 kg/);
  assert.match(await extra.innerText(), /950 mm/);
  const note = "Separate quotation note.";
  await message.fill(note);
  assert.equal(await payload(), note);
  await attach.check();
  const changed = await editor.inputValue() + " (confirmed)";
  await editor.fill(changed);
  assert.equal(await payload(), note + "\n" + changed);
  assert.equal(await payload(), note + "\n" + changed);
  await checkWidths(page, "quote load note");
  await close();
  assert.equal(await fit(), draft);
  assert.ok(await extra.isHidden());
  assert.equal(await payload(), draft);
  await close();
  assert.equal(await open(".review-close [data-quote]", "product-detail"), note);
  assert.ok(await attach.isChecked());
  assert.equal(await editor.inputValue(), changed);
  await attach.uncheck();
  assert.equal(await payload(), note);
  await attach.check();
  assert.equal(await payload(), note + "\n" + changed);
  await close();
  await page.locator("#fit-check [data-span]").fill("975");
  assert.equal(await open(".mainproduct [data-quote]", "product-detail"), note);
  assert.ok(!await attach.isChecked());
  assert.match(await extra.innerText(), /975 mm/);
  assert.equal(await payload(), note);
  await close();
  assert.equal(await fit(), draft.replace("950 mm", "975 mm"));
  await close();
  await page.locator("#fit-check [data-span]").fill("950");
  assert.equal(await fit(), draft);
  await close();

  // A tube preference requests a quote. It is not evidence of a rated load.
  const group = page.locator("#fit-check .fit-steel");
  const pick = choice => group.locator('input[value="' + choice + '"]');
  assert.ok(await pick("advise").isChecked());
  const rating = await page.locator("[data-fit-limit]").textContent();
  const label = choice => group.locator('input[value="' + choice + '"] + span').innerText();
  for (const choice of ["noTubes", "tubes", "advise"]) {
    await pick(choice).check();
    const visible = await label(choice);
    assert.equal(await page.locator("[data-fit-limit]").textContent(), rating);
    assert.ok((await page.locator("[data-print-use] p").textContent()).includes(visible));
    const current = await fit();
    assert.equal(current, draft.replace(await label("advise"), visible));
    assert.ok(current.includes(visible));
    await close();
  }
  await pick("tubes").check();
  assert.equal(await open(".mainproduct [data-quote]", "product-detail"), note);
  assert.ok((await extra.innerText()).includes(await label("tubes")));
  assert.ok(!await attach.isChecked());
  await attach.check();
  await message.fill("A".repeat(4499));
  assert.ok(await message.evaluate(el=>el.validity.customError));
  await attach.uncheck();
  assert.ok(!await message.evaluate(el=>el.validity.customError));
  await message.fill(note);
  await close();
}

async function checkPrint(page, product) {
  const sheet = page.locator(".pallet-print");
  assert.ok(await sheet.isHidden());
  await page.locator("[data-print-sheet]").click();
  await page.waitForFunction(() => window.__printCount === 1);
  await page.emulateMedia({media:"print"});
  assert.ok(await sheet.isVisible());
  assert.equal(await sheet.locator("h2").innerText(), product);
  assert.ok((await sheet.innerText()).includes(dimensions));
  await checkRatings(sheet.locator(".print-stats b"), [3000,900,1000], "print");
  await checkOpenings(sheet.locator(".print-clearance span"));
  assert.equal(await sheet.locator(".print-brand img").count(), 1);
  assert.equal(await sheet.locator(".print-images img").count(), 2);
  assert.ok(await sheet.locator("img").evaluateAll(images => images.every(img => img.complete && img.naturalWidth > 0)));
  const details = await sheet.locator("[data-print-use]").innerText();
  assert.match(details, /1000 kg/);
  assert.match(details, /950 mm/);
  assert.doesNotMatch(await sheet.innerText(), /packaging note|quotation note/);
  await page.emulateMedia({media:"screen"});
}

async function checkLanguage(browser, lang) {
  const page = await browser.newPage({viewport:viewport(390), serviceWorkers:"block", reducedMotion:"reduce"});
  const errors = [];
  try {
    page.setDefaultTimeout(12000);
    page.setDefaultNavigationTimeout(40000);
    page.on("pageerror", err => errors.push(err.message));
    await page.context().route("**/*", route => localBuild(route, errors));
    await page.addInitScript(() => {
      window.__printCount = 0;
      window.print = () => { window.__printCount++; };
      Object.defineProperty(navigator, "clipboard", {value:{
        writeText: async text => { window.__copied = text; }
      }});
    });
    const prefix = lang === "en" ? "" : "/" + lang;
    const url = origin + prefix + "/products/pallets/rackable-plastic-pallets/" + runner + "/";
    await page.goto(url);
    const detail = page.locator(".mainproduct.pallet-review");
    assert.equal(await detail.getAttribute("data-model"), runner);
    assert.equal(await detail.getAttribute("data-dims"), dimensions);
    const product = await detail.getAttribute("data-product");
    assert.match(product, /1210/);
    await checkRatings(detail.locator(".reference-loads dd"), [3000,900,1000], "runner");
    await checkOpenings(page.locator(".fork-info > div:has(strong)"));
    const missingUrl = await checkComparison(page);
    assert.ok(missingUrl.startsWith(origin + prefix + "/products/pallets/"));
    // A plain quote should not suggest load data the buyer never entered.
    await page.locator(".mainproduct [data-quote]").click();
    assert.ok(await page.locator("#inquiry").isVisible());
    assert.ok(await page.locator(".quote-fit").isHidden());
    const form = page.locator("#inquiry form");
    assert.ok(await form.locator("input[name=qty]").isHidden());
    await form.locator(".lead-extra summary").click();
    await form.locator("input[name=qty]").fill("200");
    await page.locator("#inquiry").evaluate(el => { el.scrollTop = el.scrollHeight; });
    assert.ok(await page.locator("#inquiry [data-close]").evaluate(el => {
      const rect = el.getBoundingClientRect();
      return rect.height >= 44 && rect.width >= 44 && rect.top >= 0 && rect.bottom <= innerHeight &&
        document.elementFromPoint(rect.left+22,rect.top+22) === el;
    }), "Mobile close button must remain reachable when scrolled");
    await page.locator("#inquiry [data-close]").click();
    await checkFit(page);
    await checkWidths(page, "racking");
    await checkDraft(page, product);
    await page.locator("[data-copy-link]").click();
    assert.equal(await page.evaluate(() => window.__copied), url);
    await checkPrint(page, product);
    await page.goto(missingUrl);
    assert.equal(await detail.getAttribute("data-model"), missingRack);
    await checkRatings(detail.locator(".reference-loads dd"), [2000,700,null], "nine-leg");
    await checkRatings(page.locator(".pallet-print .print-stats b"), [2000,700,null], "nine-leg print");
    assert.equal(await page.locator(".fit-steel").count(), 0);
    await checkFit(page, true);
    await checkWidths(page, "missing rack rating");
    await page.goto(url + "#fit-check");
    assert.ok(await page.locator("#fit-check [data-mass]").isVisible());
    assert.deepEqual(errors, []);
    console.log(lang + " · load boundaries, missing rack data, 8 same-size models, fork openings, tube requests, inquiry drafts, print and 390/1440px · OK");
  } catch (error) {
    console.error(lang, page.url(), errors);
    throw error;
  } finally {
    await page.close();
  }
}

async function test() {
  const browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL});
  try {
    for (const lang of ["en","zh","es","fr","ru","ko"]) await checkLanguage(browser, lang);
  } finally {
    await browser.close();
  }
}
test().catch(error => { console.error(error); process.exitCode = 1; });
