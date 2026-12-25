"use strict";
(() => {
  const desk = document.querySelector(".selection-desk");
  if (!desk) return;
  const form = desk.querySelector("form");
  const product = form.elements.product, ref = form.elements.product_ref;
  const message = form.elements.message;
  const tip = desk.querySelector("[data-tip]"), browse = desk.querySelector("[data-browse]");
  const topic = form.querySelector("[data-topic]");
  // Use the localized industry brief on arrival, without inserting text into the buyer's message.
  const heading = desk.querySelector("#selection-title");
  const contexts = JSON.parse(heading.dataset.contexts || "{}");
  const industry = new URLSearchParams(location.search).get("industry");
  if (industry && Object.hasOwn(contexts, industry)) {
    const brief = contexts[industry];
    heading.textContent = brief.title;
    tip.textContent = brief.tip;
    topic.textContent = brief.label;
    form.elements.industry.value = industry;
    for (const link of document.querySelectorAll("#langs a[lang]")) {
      const url = new URL(link.href);
      url.searchParams.set("industry", industry);
      link.href = url.href;
    }
  }
  const initial = {tip:tip.textContent, name:product.value, ref:ref.value,
    href:browse.href, label:browse.textContent, title:topic.textContent};
  const links = Array.from(desk.querySelectorAll("[data-requirement]"));
  const options = links.map(link => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.setAttribute("aria-pressed","false");
    btn.append(...link.childNodes);
    link.replaceWith(btn);
    btn.addEventListener("click",()=>select(btn.getAttribute("aria-pressed")==="true" ? null : btn));
    return btn;
  });
  function select(current) {
    options.forEach(btn=>btn.setAttribute("aria-pressed",String(current===btn)));
    const link = links[options.indexOf(current)];
    product.value = current ? current.textContent.trim() : initial.name;
    ref.value = current ? "" : initial.ref;
    topic.textContent = product.value || initial.title;
    message.placeholder = tip.textContent = link ? link.dataset.requirement : initial.tip;
    browse.href = link ? link.href : initial.href;
    browse.textContent = current ? product.value : initial.label;
  }
  select(null);
})();
