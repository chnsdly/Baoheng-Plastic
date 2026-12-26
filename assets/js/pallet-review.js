"use strict";
(() => {
  const panel = document.querySelector("#fit-check");
  if (!panel) return;
  // Open before the browser follows the anchor, even on a repeated jump.
  document.querySelector('.review-tools a[href="#fit-check"]')?.addEventListener("click", event => {
    if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) panel.open = true;
  });
  const revealFit = () => { if (location.hash === "#fit-check") panel.open = true; };
  window.addEventListener("hashchange", revealFit);
  revealFit();
  const one = sel => panel.querySelector(sel);
  const modes = Array.from(panel.querySelectorAll("[data-use-case]"));
  const data = one(".fit-fields").dataset;
  const mass = one("[data-mass]"), span = one("[data-span]");
  const steel = one(".fit-steel");
  const request = one("[data-request-fit]");
  const result = one("[data-fit-result]");
  const printable = document.querySelector("[data-print-use]");
  const alternatives = one(".fit-alternatives");
  const catalogue = alternatives.href;
  const ratings = JSON.parse(alternatives.dataset.ratings);
  const number = new Intl.NumberFormat(document.documentElement.lang);
  let current = modes[0], note = "";
  // Accept whole quantities, with the local thousands separator or spaces.
  // A decimal, a different unit or mixed grouping must never be rounded down.
  const separator = number.formatToParts(10000).find(p => p.type === "group")?.value.normalize("NFKC");
  const read = el => {
    const raw = el.value.normalize("NFKC").trim();
    if (!raw) return null;
    let value = raw.replace(el === mass ? /\s*kg$/i : /\s*mm$/i, "");
    const group = value.match(/^[1-9]\d{0,2}([., ])\d{3}(?:\1\d{3})?$/);
    if (group && (group[1] === separator || group[1] === " ")) value = value.split(group[1]).join("");
    return /^\d{1,9}$/.test(value) && Number(value)>0 ? Number(value) : NaN;
  };
  function refresh() {
    const rack = current.dataset.useCase === "racking";
    modes.forEach(btn => btn.setAttribute("aria-pressed", btn === current ? "true" : "false"));
    span.closest("label").hidden = !rack;
    one("[data-case-note]").textContent = current.dataset.hint;
    const load = read(mass), spacing = rack ? read(span) : null;
    const limit = Number(current.dataset.limit);
    const invalid = Number.isNaN(load) || Number.isNaN(spacing);
    mass.setAttribute("aria-invalid", String(Number.isNaN(load)));
    span.setAttribute("aria-invalid", String(Number.isNaN(spacing)));
    const state = invalid ? "invalid" : !limit ? "missing" : load === null ? "empty" : load > limit ? "over" : "within";
    result.dataset.state = state;
    result.textContent = data[state] || "";
    one("[data-fit-limit]").textContent = current.dataset.rating + " · " + (limit ? number.format(limit) + " kg" : "—");
    // If this model falls short, show a live catalogue link only when there
    // are matches. Prefer the requested footprint. Do not include the span or notes.
    alternatives.hidden = true;
    if (state === "over" || state === "missing") {
      const kind = current.dataset.useCase;
      const minimum = load || 1;
      const options = ratings.filter(row => row[kind] >= minimum);
      if (options.length) {
        const same = options.filter(row => row.size === alternatives.dataset.footprint);
        const url = new URL(catalogue);
        if (same.length) url.searchParams.set("footprint", alternatives.dataset.footprint);
        if (load) url.searchParams.set("q", kind + " " + load + " kg");
        else url.searchParams.set("handling", "rated");
        const parts = [alternatives.dataset.label + " (" + (same.length || options.length) + ")"];
        if (same.length) parts.push(alternatives.dataset.footprint + " mm");
        if (load) parts.push(current.dataset.rating + " ≥ " + number.format(load) + " kg");
        alternatives.querySelector("span").textContent = parts.join(" · ");
        alternatives.href = url.href;
        alternatives.hidden = false;
      }
    }
    const details = [current.textContent.trim()];
    if (load) details.push(mass.closest("label").firstChild.textContent.trim() + " " + load + " kg");
    if (spacing) details.push(span.closest("label").firstChild.textContent.trim() + " " + spacing + " mm");
    const preference = steel?.querySelector("input:checked");
    if (preference) details.push(steel.querySelector("legend").textContent + " – " + preference.nextElementSibling.textContent);
    note = details.join(" · ");
    printable.hidden = invalid || (!load && !spacing && (!preference || preference.defaultChecked));
    printable.querySelector("p").textContent = note + (result.textContent ? " — " + result.textContent : "");
  }
  modes.forEach(btn => btn.addEventListener("click", () => { current = btn; refresh(); }));
  steel?.addEventListener("change", refresh);
  for (const el of [mass,span]) el.addEventListener("input", refresh);
  refresh();
  request.addEventListener("click", event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    refresh();
    if (result.dataset.state !== "invalid") return;
    event.preventDefault();
    event.stopImmediatePropagation();
    one('[aria-invalid="true"]').focus();
  }, true);

  // The storefront opens the existing selection-support draft first. Only replace
  // a line generated by this page. Customer-entered text stays editable and private.
  let generated = "";
  request.addEventListener("click", event => {
    if (!event.defaultPrevented) return;
    const input = document.querySelector("#inquiry[open] textarea[name=message]");
    if (!input) return;
    const value = input.value;
    const line = data.note + " " + note;
    const lines = value.split("\n");
    if (generated && lines.includes(generated)) lines[lines.indexOf(generated)] = line;
    else if (!lines.includes(line)) lines.unshift(line);
    const updated = lines.join("\n").trimEnd();
    if (updated.length <= input.maxLength) {
      input.value = updated;
      generated = line;
    }
  });
  // Keep optional load details separate from typed notes. Only a buyer's
  // explicit choice adds them to the existing message, never to a public URL.
  const quote = document.querySelector("#inquiry form");
  if (quote) {
    const box = one("[data-quote-fit]").content.firstElementChild.cloneNode(true);
    const attach = box.querySelector("input"), preview = box.querySelector("p");
    const editor = box.querySelector("textarea"), message = quote.elements.message;
    const limit = message.maxLength;
    let source = "";
    function mergedNotes() {
      const extra = editor.value.trim();
      if (!extra || message.value.split("\n").includes(extra)) return message.value;
      return [message.value, extra].filter(Boolean).join("\n");
    }
    function sync() {
      editor.hidden = !attach.checked;
      preview.hidden = attach.checked;
      preview.textContent = editor.value.trim() || source;
      message.setCustomValidity(!box.hidden && attach.checked && mergedNotes().length > limit
        ? quote.dataset.length : "");
    }
    quote.querySelector(".lead-form__request").after(box);
    attach.addEventListener("change", () => {
      if (attach.checked && !editor.value.trim()) editor.value = source;
      sync();
    });
    editor.addEventListener("input", sync);
    message.addEventListener("input", sync);
    quote.addEventListener("formdata", event => {
      if (!box.hidden && attach.checked) event.formData.set("message", mergedNotes());
    });
    for (const link of document.querySelectorAll("[data-quote],[data-help]")) {
      link.addEventListener("click", event => {
        if (!event.defaultPrevented || !quote.closest("dialog").open) return;
        refresh();
        box.hidden = !link.hasAttribute("data-quote") || printable.hidden;
        // A new configuration needs a new opt-in. Returning to the same one
        // preserves edits even when the buyer opens the fit-check draft.
        if (!box.hidden && source !== note) {
          source = note;
          editor.value = source;
          attach.checked = false;
        }
        sync();
      });
    }
  }
  const printButton = document.querySelector("[data-print-sheet]");
  const share = document.querySelector("[data-copy-link]");
  const fallback = document.querySelector("[data-copy-fallback]");
  if (typeof window.print === "function") {
    printButton.hidden = false;
    printButton.addEventListener("click", async () => {
      refresh();
      const pics = Array.from(document.querySelectorAll(".pallet-print img"));
      await Promise.all(pics.map(pic => {
        pic.loading = "eager";
        return pic.decode ? pic.decode().catch(() => {}) : Promise.resolve();
      }));
      window.print();
    });
  }
  share.hidden = false;
  const label = share.querySelector("span"), initial = label.textContent;
  let timer;
  share.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(share.dataset.copyLink);
      fallback.hidden = true;
      label.textContent = share.dataset.done;
      clearTimeout(timer);
      timer = setTimeout(() => { label.textContent = initial; }, 2500);
    } catch (_) {
      fallback.hidden = false;
      fallback.focus();
      fallback.select();
    }
  });
})();
