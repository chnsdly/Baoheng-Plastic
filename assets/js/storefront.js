"use strict";
(() => {
  const one = (s, root = document) => root.querySelector(s);
  const all = (s, root = document) => Array.from(root.querySelectorAll(s));
  const clicks = (s, fn) => all(s).forEach(el => el.addEventListener("click", e => {
    if (el.tagName === "A" && (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)) return;
    fn(el, e);
  }));
  const mark = (s, active, attr = "aria-pressed") => all(s).forEach(el => el.setAttribute(attr, el === active));
  const save = fields => {
    const url = new URL(location.href);
    for (const [key, value] of Object.entries(fields)) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    history.replaceState(history.state, "", url);
  };
  const initial = new URL(location.href).searchParams;

  // Keep the six thank-you pages in sync. Access still requires a server-side ticket.
  const downloadLink = one("#dl-btn");
  if (downloadLink) {
    const slug = (initial.get("dl") || "").trim();
    if (slug && slug.length <= 200 && !/[\/\\?#\x00-\x1f]/.test(slug) && !/^\.+$/.test(slug)) {
      downloadLink.href = "/downloads/" + encodeURIComponent(slug);
      downloadLink.hidden = false;
    }
  }
  // Copy only public catalogue state. Keep translated paths and local drafts separate.
  function syncLanguages(fields) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(fields)) {
      if (value) params.set(key, value);
    }
    const suffix = params.size ? "?" + params : "";
    all("#langs a[lang]").forEach(link => {
      if (!link.dataset.translation) link.dataset.translation = link.getAttribute("href");
      link.setAttribute("href", link.dataset.translation + suffix);
    });
  }
  function placeIndustryMenu() {
    const menu = one("#industry35"), trigger = one('[data-drop="industry35"]');
    if (!menu || menu.hidden || !trigger?.offsetWidth) return;
    const header = menu.offsetParent;
    const x = trigger.getBoundingClientRect().left - header.getBoundingClientRect().left - 23;
    menu.style.left = Math.max(0, Math.min(x, header.clientWidth - menu.offsetWidth)) + "px";
  }
  const hideMenu = active => {
    all("[data-drop]").forEach(button => {
      button.setAttribute("aria-expanded", button === active);
      document.getElementById(button.dataset.drop).hidden = button !== active;
    });
    placeIndustryMenu();
  };
  window.addEventListener("resize", () => {
    const active = one('[data-drop][aria-expanded="true"]');
    if (active && !active.offsetWidth) hideMenu();
    else placeIndustryMenu();
  });
  clicks("[data-drop]", b => hideMenu(b.getAttribute("aria-expanded") === "true" ? null : b));
  for (const event of ["click", "focusin"]) document.addEventListener(event, e => {
    if (!e.target.closest(".mast") || (e.type === "click" && e.target.closest(".drop a"))) hideMenu();
  });
  document.addEventListener("keydown", e => {
    const trigger = e.target.closest("[data-drop]");
    if (trigger && e.key === "ArrowDown") {
      e.preventDefault();
      hideMenu(trigger);
    }
    const open = one('[data-drop][aria-expanded="true"]');
    if (!open) return;
    if (e.key === "Escape") { hideMenu(); open.focus(); return; }
    if (e.key !== "Tab" && e.key !== "ArrowDown") return;
    const menu = document.getElementById(open.dataset.drop);
    const first = one("a[href],button,summary", menu);
    if (first && trigger === open && !e.shiftKey) {
      e.preventDefault();
      first.focus();
    } else if (e.key === "Tab" && e.shiftKey && e.target === first) {
      e.preventDefault();
      open.focus();
    }
  });
  clicks("[data-scene]", b => {
    mark("[data-scene]", b);
    b.closest("#campaign").classList.toggle("zoomed", b.dataset.scene === "1");
  });
  const categories = all(".family32 .category");
  let family = 0;
  function selectFamily(i) {
    family = (i + categories.length) % categories.length;
    one(".quick-sizes").hidden = family !== 0;
    const current = categories[family], label = one(".fTitle", current).textContent;
    categories.forEach(el => el.classList.toggle("highlight", el === current));
    all("[data-art]").forEach((el, n) => el.classList.toggle("show", n === family));
    one(".product-art").setAttribute("href", current.getAttribute("href"));
    one(".product-art").setAttribute("aria-label", label);
    one(".caption32").textContent = label;
    one(".figure32").textContent = "0" + (family + 1) + " / 04";
  }
  categories.forEach((el, i) => {
    el.addEventListener("mouseenter", () => selectFamily(i));
    el.addEventListener("focus", () => selectFamily(i));
  });
  clicks("[data-step]", b => selectFamily(family + Number(b.dataset.step)));
  const showcase = one(".product-art");
  if (showcase) {
    let start;
    showcase.addEventListener("touchstart", e => {
      start = e.touches.length === 1 ? e.touches[0] : null;
    }, {passive:true});
    // Claim only horizontal swipes so the browser won't absorb the next tap as a fling stop.
    showcase.addEventListener("touchmove", e => {
      if (!start || e.touches.length !== 1 || !e.cancelable) return;
      const dx = Math.abs(e.touches[0].clientX - start.clientX);
      const dy = Math.abs(e.touches[0].clientY - start.clientY);
      if (dx > 10 && dx > dy * 1.5) e.preventDefault();
    }, {passive:false});
    showcase.addEventListener("touchcancel", () => { start = null; });
    showcase.addEventListener("touchend", e => {
      if (!start) return;
      const dx = e.changedTouches[0].clientX - start.clientX;
      const dy = e.changedTouches[0].clientY - start.clientY;
      start = null;
      if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      if (e.cancelable) e.preventDefault();
      selectFamily(family + (dx < 0 ? 1 : -1));
    }, {passive:false});
  }
  clicks(".applicationRow [data-use]", b => {
    mark(".applicationRow [data-use]", b, "aria-expanded");
    all(".applicationRow [data-use]").forEach(el => el.nextElementSibling.hidden = el !== b);
    const scene = one("#scenePhoto");
    scene.srcset = b.dataset.small + " 560w, " + b.dataset.use + " " + b.dataset.width + "w";
    scene.src = b.dataset.use;
    one(".scene-source", scene.parentElement).hidden = b.getAttribute("aria-controls") !== "scene-0";
  });
  clicks("[data-design]", b => {
    mark("[data-design]", b);
    all("[data-panel]").forEach(el => el.hidden = el.dataset.panel !== b.dataset.design);
  });
  clicks("[data-plant]", b => {
    mark("[data-plant]", b);
    const image = one(".factoryphoto img");
    image.srcset = b.dataset.srcset;
    image.src = b.dataset.plant;
    image.alt = b.dataset.alt;
    one(".plantcopy").textContent = b.dataset.copy;
  });

  clicks("[data-close]", b => b.closest("dialog").close());
  all("dialog").forEach(el => el.addEventListener("click", e => {
    if (e.target === el) el.close();
  }));
  clicks("[data-wa] a, .sales-contact a[href^='https://wa.me/']", link => {
    const placement = link.closest("[data-wa]") ? "fab" : "contact";
    try { (window.dataLayer = window.dataLayer || []).push({event:"WhatsAppOpen", placement}); } catch (_) {}
    try { if (window.fbq) window.fbq("trackCustom", "WhatsAppOpen", {placement}); } catch (_) {}
  });
  const detail = one(".mainproduct"), main = one(".galmain");
  let product = detail?.dataset.product || "";
  if (main) {
    const options = all("[data-option]"), photos = all("[data-pic]");
    const choices = options.length ? options : photos;
    const viewer = one("#viewer");
    const original = detail.dataset.product;
    const caption = one(".series-caption", detail);
    function setReference(code, dimensions) {
      const ref = [detail.dataset.model, code, dimensions].filter(Boolean).join(" | ");
      detail.dataset.reference = ref;
      const wa = one("[data-wa-intro]");
      if (wa) {
        const chat = one("a", wa);
        const url = new URL(chat.href);
        const page = new URL(location.pathname, location.origin);
        if (options.length) page.searchParams.set("model", code);
        url.searchParams.set("text", [wa.dataset.waIntro, product, dimensions, page.href].filter(Boolean).join("\n"));
        chat.href = url.href;
        all("[data-wa-product]", detail).forEach(a => a.href = url.href);
      }
      all("[data-help], [data-quote]").forEach(link => {
        const url = new URL(link.href);
        url.searchParams.set("product", product);
        url.searchParams.set("product_ref", ref);
        link.href = url;
      });
    }
    clicks("[data-wa-product]", () => {
      try { (window.dataLayer = window.dataLayer || []).push({event:"WhatsAppOpen", placement:"product"}); } catch (_) {}
    });
    if (!options.length) setReference(detail.dataset.code, detail.dataset.dims);
    const cover = one("img", main);
    const firstSource = {src:cover.src, srcset:cover.getAttribute("srcset")};
    let index = 0;
    function choose(el) {
      index = choices.indexOf(el);
      const image = one("img", main);
      main.href = el.href;
      if (index === 0 && firstSource.srcset) {
        if (!image.hasAttribute("srcset")) {
          image.setAttribute("srcset", firstSource.srcset);
          image.src = firstSource.src;
        }
      } else if (image.src !== el.href || image.hasAttribute("srcset")) {
        image.removeAttribute("srcset");
        image.src = el.href;
      }
      if (options.length) {
        const model = el.dataset.option;
        product = detail.dataset.product + " · " + model;
        image.alt = product;
        one(".dims35").textContent = el.dataset.size;
        mark("[data-option]", el, "aria-current");
        mark("[data-pick]", all("[data-pick]").find(b => b.dataset.pick === model));
        setReference(model, el.dataset.size);
        if (index || initial.has("model") || new URL(location.href).searchParams.has("model")) save({model});
        syncLanguages({model});
      } else {
        image.alt = [product,el.dataset.picName || el.dataset.shared].filter(Boolean).join(" · ");
        mark("[data-pic]", el, "aria-current");
        // Reveal the thumbnail without moving the page behind the open viewer.
        const strip = el.parentElement;
        const bounds = strip.getBoundingClientRect(), thumb = el.getBoundingClientRect();
        if (thumb.left < bounds.left) strip.scrollLeft += thumb.left - bounds.left;
        else if (thumb.right > bounds.right) strip.scrollLeft += thumb.right - bounds.right;
        if (caption) {
          caption.hidden = !el.dataset.shared;
          caption.textContent = el.dataset.shared || "";
        }
        one(".photono33").textContent = (index + 1) + " / " + photos.length;
      }
    }
    clicks("[data-pic],[data-option]", (b,e) => { e.preventDefault(); choose(b); });
    if (options.length) choose(options.find(b => b.dataset.option === initial.get("model")) || options[0]);
    clicks("[data-pick]", b => {
      const el = options.find(o => o.dataset.option === b.dataset.pick);
      if (el) { choose(el); el.focus({preventScroll:true}); detail.scrollIntoView(); }
    });
    const canvas = one(".canvas", viewer);
    const surface = one("button", canvas);
    const swipeAction = "pan-y pinch-zoom";
    let shown = 0;
    function show(src, label = product) {
      if (!options.length && choices[shown]?.dataset.picName) label += " · " + choices[shown].dataset.picName;
      if (!options.length && choices[shown]?.dataset.shared) label += " · " + choices[shown].dataset.shared;
      surface.classList.remove("zoomed");
      surface.style.touchAction = choices.length > 1 && shown >= 0 ? swipeAction : "";
      all("[data-next],[data-prev]", viewer).forEach(b => b.hidden = choices.length < 2 || shown < 0);
      one("img", canvas).src = src;
      one("img", canvas).alt = label;
      one(".lightTitle", viewer).textContent = label;
      if (!viewer.open) viewer.showModal();
    }
    clicks("[data-zoom]", (b,e) => {
      e.preventDefault();
      shown = b === main ? index : choices.findIndex(el => el.href === b.href);
      show(b.href);
    });
    clicks("[data-scale]", () => {
      const zoomed = surface.classList.toggle("zoomed");
      surface.style.touchAction = !zoomed && choices.length > 1 && shown >= 0 ? swipeAction : "";
      canvas.scrollTo(zoomed ? (canvas.scrollWidth - canvas.clientWidth)/2 : 0, zoomed ? (canvas.scrollHeight - canvas.clientHeight)/2 : 0);
    });
    function advance(step) {
      if (choices.length < 2 || shown < 0) return;
      // Browsing a series in the lightbox must never commit a new order model.
      shown = (shown + step + choices.length) % choices.length;
      const next = choices[shown];
      if (options.length) show(next.href, original + " · " + next.dataset.option);
      else {
        choose(next);
        show(main.href);
      }
    }
    // Only a decisive one-finger horizontal swipe changes pictures. Leave
    // vertical scrolling, pinch gestures and panning a zoomed photo native.
    function swipe(el, move) {
      let start;
      el.addEventListener("touchstart", e => {
        start = e.touches.length === 1 && !el.classList.contains("zoomed") ? e.touches[0] : null;
      }, {passive:true});
      el.addEventListener("touchmove", e => {
        if (e.touches.length !== 1) start = null;
        if (!start || !e.cancelable) return;
        // Suppress horizontal flings that would consume the next tap.
        const dx = Math.abs(e.touches[0].clientX - start.clientX);
        const dy = Math.abs(e.touches[0].clientY - start.clientY);
        if (dx > 10 && dx > dy * 1.5) e.preventDefault();
      }, {passive:false});
      el.addEventListener("touchcancel", () => { start = null; });
      el.addEventListener("touchend", e => {
        const from = start, to = e.changedTouches[0];
        start = null;
        if (!from || e.touches.length || from.identifier !== to.identifier) return;
        const dx = to.clientX - from.clientX, dy = to.clientY - from.clientY;
        if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
        if (e.cancelable) e.preventDefault();
        move(dx < 0 ? 1 : -1);
      }, {passive:false});
    }
    if (choices.length > 1) swipe(surface, advance);
    if (photos.length > 1 && !options.length) {
      main.style.touchAction = swipeAction;
      swipe(main, step => choose(photos[(index + step + photos.length) % photos.length]));
    }
    clicks("[data-next]", () => advance(1));
    clicks("[data-prev]", () => advance(-1));
    viewer.addEventListener("keydown", e => {
      if (one(".zoomed", viewer)) return;
      if (e.key === "ArrowRight") advance(1);
      if (e.key === "ArrowLeft") advance(-1);
    });
  }
  const compare = all("[data-compare]");
  function compareBy(button) {
    mark("[data-compare]", button);
    const set = button.dataset.compare;
    all("[data-set]").forEach(block => block.hidden = block.dataset.set !== set);
    history.replaceState({...history.state, set}, "");
  }
  if (compare.length) compareBy(compare.find(b => b.dataset.compare === history.state?.set) || compare[0]);
  clicks("[data-compare]", compareBy);

  const dialog = one("#inquiry");
  if (dialog) {
    const form = one("form", dialog), fields = form.elements;
    const type = fields.form_type.value, intent = fields.intent.value;
    // Only keep unsent notes in this page. Contact fields stay with the person.
    const drafts = new Map();
    const orderFields = ["qty", "application", "message"].filter(name => fields[name]);
    let draftKey = "", returnTarget;
    // Apply a search only when the buyer asks for help from an empty result.
    // Keep each search draft in memory, including edits or a cleared message.
    function searchNote(link) {
      if (!link.closest(".catalog-empty")) return "";
      const search = one("#filters [name=q], [name=catalogQuery]");
      const parts = [one("main h1")?.textContent.trim()];
      if (search?.value.trim()) {
        parts.push(search.closest("label").firstChild.textContent.trim() + " · " + search.value.trim().slice(0, 300));
      }
      for (const field of all("#filters select")) {
        if (field.value) parts.push(field.parentElement.firstChild.textContent.trim() + " " + field.selectedOptions[0].text);
      }
      return parts.filter(Boolean).join(" · ");
    }
    function selectDraft(key, note) {
      if (draftKey === key) return;
      if (draftKey) drafts.set(draftKey, orderFields.map(name => fields[name].value));
      const saved = drafts.get(key);
      orderFields.forEach((name,i) => { fields[name].value = saved?.[i] ?? (name === "message" ? note : ""); });
      const extra = one(".lead-extra",form);
      if (extra) extra.open = Boolean(fields.qty?.value || fields.company?.value || fields.application?.value);
      draftKey = key;
    }
    dialog.addEventListener("close", () => {
      if (returnTarget?.getClientRects().length) returnTarget.focus({preventScroll:true});
    });
    clicks("[data-quote],[data-help]", (link, e) => {
      returnTarget = link.closest("#drawer") ? one('[data-drop="drawer"]') : link;
      e.preventDefault();
      hideMenu();
      const help = link.hasAttribute("data-help");
      const note = help ? searchNote(link) : "";
      selectDraft(JSON.stringify([product, help, note]), note);
      fields.form_type.value = help ? "selection-support" : type;
      fields.intent.value = help ? "selection-support" : intent;
      if (product) {
        fields.product.value = product;
        fields.product_ref.value = detail.dataset.reference || "";
      }
      one("#lead-title").textContent = help ? form.dataset.helpLabel : form.dataset.quoteLabel;
      one("[data-topic]", form).textContent = help ? form.dataset.load : form.dataset.message;
      fields.message.placeholder = help ? form.dataset.helpHint : form.dataset.orderHint;
      one(".lead-form__status", form).hidden = true;
      one(".itemref", dialog).hidden = !product;
      if (product) {
        one(".itemref strong", dialog).textContent = product;
        one(".itemref span", dialog).textContent = one(".dims35,.detailsize", detail)?.textContent || "";
        if (main) one(".itemref img", dialog).src = one("[data-pic]", detail)?.href || main.href;
      }
      dialog.showModal();
      dialog.scrollTop = 0;
      if (one(".cf-turnstile", dialog) && !one("#challenge")) {
        const script = document.createElement("script");
        script.id = "challenge";
        script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js";
        script.onerror = () => script.remove();
        document.head.append(script);
      }
    });
  }
  all(".enhanced").forEach(el => el.removeAttribute("inert"));

  // Match explicit dimensions in order. Free text can also include material or model names.
  function searchTerm(query) {
    const normalize = text => text.toLowerCase().replace(/(\d)\s*l\b/g,"$1 l")
      .replace(/\bthree(?=[ -]runners?\b)/g,"3").replace(/\bnine(?=[ -]legs?\b)/g,"9").replace(/[\u2010-\u2015_\-\/]/g," ")
      .replace(/\b(runner|leg|pallet|drum)s\b/g,"$1").replace(/(\d)(runner|leg)\b/g,"$1 $2")
      .trim().replace(/\s+/g," ");
    // Index the option, never infer a rating or a standard configuration from it.
    const steel = "steel tubes pipes steel reinforced reinforcement supports metal inserts bars optional " +
      "可加钢管 内置钢管 钢管加固 钢管加强 钢管增强 加钢管托盘 钢管托盘 " +
      "renforts renforcées renforcés tubes en acier en option métalliques refuerzos reforzados tubos de acero opcionales " +
      "можно добавить стальные трубы со стальными трубами усиление усиленные сталью 강관 보강 가능";
    const shapes = [];
    const words = query.toLowerCase().replace(/(\d),(?=\d{3}(?!\d))/g,"$1").replace(/毫米|мм/g,"mm").replace(/(\d)\s*mm(?=\b|x)/g,"$1")
      .replace(/\b(\d+)(?:\s*[×x*]\s*|\s+)(\d{3,4})(?:(?:\s*[×x*]\s*|\s+)(\d{2,4}))?\b/g,(raw,l,w,h) => {
        if (!/[×x*]/.test(raw) && l.length < 3) return raw;
        shapes.push([l,w,h].filter(Boolean).map(Number));
        return " ";
      });
    const tokens = normalize(words.replace(/(\d)(?=[\u3400-\u9fff])|([\u3400-\u9fff])(?=\d)/g,"$1$2 ")).split(" ").filter(Boolean);
    return item => {
      const actual = (item.dims.match(/\d+/g) || []).map(Number);
      const text = normalize(item.query + " " + item.name + (item.steel === "optional" ? " " + steel : ""));
      return shapes.every(shape => shape.every((v,i) => actual[i] === v)) && tokens.every(k => text.includes(k));
    };
  }

  // Catalogue ratings are stored in metric tonnes. Only parse a quantity with a unit.
  // Preserve model numbers and the separate, ordered dimension search.
  function loadQuery(input, language) {
    const query = input.normalize("NFKC").toLowerCase().trim();
    const units = /(?<![\d.,])(\d{1,3}(?: \d{3})+|\d+)([.,]\d+)?\s*(kgs?|kilograms?|公斤|千克|кг|킬로그램|toneladas?|tonnes?|tons?|公吨|吨|тонн[аы]?|т|톤|t)(?![a-zа-яё\d])/gu;
    const loads = [...query.matchAll(units)];
    const invalid = {invalid:true, rest:""};
    if (!loads.length) {
      if (/\d\s*(?:kg|公斤|千克|кг|吨|тонн|т|톤|t|lbs?|pounds?)(?![a-zа-яё\d])/u.test(query)) return invalid;
      return {rest:query};
    }
    if (loads.length !== 1 || /[<≤]|>(?!\s*=)/.test(query)) return invalid;
    const [raw, integer, fraction, unit] = loads[0];
    if (/[-−]\s*$|(?:^|\s)\d{1,2}\s+$/.test(query.slice(0,loads[0].index))) return invalid;
    const kg = /^(?:kgs?|kilograms?|公斤|千克|кг|킬로그램)$/.test(unit);
    const thousands = /^(en|zh|ko)/i.test(language) ? "," : /^es/i.test(language) ? "." : " ";
    let number = integer.replaceAll(" ","");
    if (fraction) {
      // For a three-digit suffix, honour the site's grouping convention.
      // Ambiguous kg inputs must be restated, never silently reduced by 1,000.
      if (fraction.length === 4 && Number(integer) !== 0 && fraction[0] === thousands) {
        if (integer.length > 3) return invalid;
        number += fraction.slice(1);
      } else {
        if (fraction.length > (kg ? 3 : 4)) return invalid;
        number += "." + fraction.slice(1);
      }
    }
    const minimum = Number(number) / (kg ? 1000 : 1);
    if (!Number.isFinite(minimum*1000) || minimum <= 0) return invalid;
    let rest = query.replace(raw, " ");
    const ratings = {
      dynamic: /\b(?:dynamic|din[aá]mica|dynamique)\b|动载(?:荷)?|динами(?:ка|ческая)|동\s*하중/gu,
      static: /\b(?:static|est[aá]tica|statique)\b|静载(?:荷)?|стати(?:ка|ческая)|정\s*하중/gu,
      racking: /\b(?:(?:sur|en)\s+)?rack(?:ing|able)?\b|(?:en\s+)?estanter[ií]a|货架(?:载荷|载)?|架载|上架|стеллаж(?:ная)?|랙\s*하중/gu
    };
    const requested = Object.keys(ratings).filter(key => ratings[key].test(rest));
    if (requested.length > 1) return invalid;
    const rating = requested[0];
    if (rating) rest = rest.replace(ratings[rating], " ");
    rest = rest.replace(/\b(?:load|capacity|carga|charge)\b|нагрузка|[≥>=:]/gu, " ").trim();
    // Do not reinterpret a thousands separator when switching site languages.
    const kgText = Number((minimum*1000).toFixed(2)) + " kg";
    return {rest, rating, minimum, kgText, portable:query.replace(raw,kgText)};
  }

  if (one("#model-list")) {
    const table = one("#model-list"), cards = one("#cards"), toggle = one("[data-display]");
    const q = one("[name=catalogQuery]"), rows = all("[data-family]", table);
    const count = one("[data-match-count]");
    const families = all(".tile", cards).map(card => {
      const image = one("img", card), tag = one(".tag", card);
      return {card, image, tag, href:card.href, src:image?.src, srcset:image?.getAttribute("srcset"), label:tag?.textContent};
    });
    q.value = initial.get("q") || "";
    let compare = initial.get("view") === "table";
    function refresh() {
      const matches = searchTerm(q.value);
      const capacity = q.value.trim().match(/^(\d+)\s*(?:l|升|л)$/i);
      const found = new Map();
      let matchCount = 0;
      rows.forEach(row => {
        row.hidden = capacity ? row.dataset.family !== capacity[1] + "l-waste" : !matches(row.dataset);
        if (row.hidden) return;
        matchCount++;
        const key = row.dataset.family;
        if (!found.has(key)) found.set(key, []);
        found.get(key).push(row);
      });
      families.forEach(({card, image, tag, href, src, srcset, label}) => {
        const group = found.get(card.dataset.key);
        card.hidden = !group;
        const row = q.value.trim() && group?.[0];
        const model = row?.dataset?.modelCode;
        const match = model && group.length === 1 ? row.dataset : null;
        card.href = match ? one("a", row).href : href;
        if (tag) tag.textContent = match ? model + " · " + match.dims :
          model ? count.dataset.label + " · " + group.length : label;
        if (!image) return;
        if (match?.previewSrc) {
          image.removeAttribute("srcset");
          if (image.src !== match.previewSrc) image.src = match.previewSrc;
        } else {
          if (srcset && !image.hasAttribute("srcset")) image.setAttribute("srcset", srcset);
          if (image.src !== src) image.src = src;
        }
      });
      one(".model-empty").hidden = !!found.size;
      count.textContent = q.value.trim() ? count.dataset.label + " · " + matchCount : "";
      table.hidden = !compare || !found.size;
      cards.hidden = compare || !found.size;
      toggle.textContent = compare ? toggle.dataset.grid : toggle.dataset.table;
      toggle.setAttribute("aria-pressed", String(compare));
      const state = {view: compare ? "table" : "", q:q.value.trim()};
      save(state);
      syncLanguages(state);
    }
    q.addEventListener("input",refresh);
    clicks("[data-reset-models]", () => { q.value = ""; refresh(); q.focus(); });
    toggle.addEventListener("click", () => { compare = !compare; refresh(); });
    refresh();
  }

  if (one("#filters")) {
    const cards = one("#cards"), table = one("#spec-view");
    const items = all(".tile", cards), rows = new Map(all("[data-key]", table).map(row => [row.dataset.key,row]));
    const filters = all("#filters select"), q = one("[name=q]");
    const sort = one("[name=sort]"), per = one("[name=per]");
    const controls = [...filters,q,sort,per];
    const chips = one(".chips35"), reset = one("[data-clear]",chips);
    controls.forEach(el => {
      if (initial.has(el.name)) el.value = initial.get(el.name);
      if (el.selectedIndex === -1) el.selectedIndex = 0;
    });
    let page = Math.max(1, parseInt(initial.get("page"),10) || 1);
    let mode = initial.get("view") === "table" ? "table" : "grid";
    const area = el => {
      const [a,b] = el.dataset.footprint.split(" × ");
      return a*b || 0;
    };
    const passes = (data, field) => {
      const actual = data[field.name];
      if (["static","dynamic","racking"].includes(field.name)) return parseFloat(actual) >= parseFloat(field.value);
      if (["handling","use"].includes(field.name)) return actual.split(" ").includes(field.value);
      return actual === field.value;
    };
    const loadPrompt = one("#load-choice");
    const loadFields = filters.filter(el => ["static","dynamic","racking"].includes(el.name));
    function render() {
      const language = document.documentElement.lang || "en";
      const {rest, rating, minimum, invalid, kgText, portable} = loadQuery(q.value,language);
      const clarify = invalid || (minimum && !rating);
      loadPrompt.hidden = !minimum && !invalid;
      loadPrompt.replaceChildren();
      if (invalid) {
        loadPrompt.textContent = loadPrompt.dataset.example;
      } else if (minimum) {
        const amount = (minimum*1000).toLocaleString(language,{maximumFractionDigits:2}) + " kg";
        if (!rating) loadPrompt.append(loadPrompt.dataset.label);
        for (const field of loadFields) {
          if (rating && field.name !== rating) continue;
          const type = field.parentElement.firstChild.textContent.trim();
          const label = type + " " + amount;
          if (rating) {
            loadPrompt.append(label);
          } else {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = label;
            button.disabled = ![...field.options].some(o => parseFloat(o.value) >= minimum);
            button.onclick = () => {
              q.value = (rest + " " + type + " " + kgText).trim();
              update();
              q.focus({preventScroll:true});
            };
            loadPrompt.append(button);
          }
        }
      }
      const active = filters.filter(el => el.value);
      const matches = searchTerm(rest);
      const metric = rating || ["racking","static","dynamic"].find(name => active.some(el => el.name === name)) ||
        (active.some(el => el.name === "handling" && el.value === "rated") ? "racking" : "dynamic");
      const filtered = clarify ? [] : items.filter(el => matches(el.dataset) && active.every(field => passes(el.dataset,field)) &&
        (!rating || parseFloat(el.dataset[rating]) >= minimum));
      if (sort.value === "size") filtered.sort((a,b) => area(a)-area(b));
      if (sort.value === "name") filtered.sort((a,b) => a.dataset.name.localeCompare(b.dataset.name,undefined,{numeric:true}));
      const limit = Number(per.value) || items.length || 1;
      const total = Math.ceil(filtered.length / limit);
      page = Math.max(1, Math.min(page, total));
      const chosen = filtered.slice((page-1)*limit, page*limit);
      items.forEach(el => el.hidden = true);
      rows.forEach(row => row.hidden = true);
      chosen.forEach(el => {
        el.hidden = false;
        const stat = one("[data-stat]", el);
        if (stat) {
          const key = el.dataset[metric] ? metric : "dynamic";
          stat.textContent = stat.dataset[key];
          stat.classList.toggle("matched-load", key !== "dynamic");
        }
        cards.append(el);
        const row = rows.get(el.dataset.key);
        if (row) {
          row.hidden = false;
          if (row.tagName === "TR") row.parentElement.append(row);
        }
      });
      all("[data-matrix]",table).forEach(block => block.hidden = !one("tr[data-key]:not([hidden])",block));
      cards.hidden = mode === "table";
      table.hidden = !cards.hidden;
      mark("[data-view]", all("[data-view]").find(el => el.dataset.view === mode));
      one("#count").textContent = clarify ? "" : filtered.length + " " + one("#results").dataset.unit;
      one(".empty").hidden = !!filtered.length || !!invalid || !!one("button:enabled",loadPrompt);
      const nav = one(".pagenav");
      nav.replaceChildren();
      if (total > 1) for (let i=1; i<=total; i++) {
        const a = document.createElement("button");
        a.textContent = i;
        if (i === page) { a.className = "active"; a.setAttribute("aria-current","page"); }
        a.onclick = () => {
          page = i;
          render();
          one(".bar").scrollIntoView({block:"start"});
          one("[aria-current]",nav).focus({preventScroll:true});
        };
        nav.append(a);
      }
      chips.replaceChildren(reset);
      for (const field of [...active, ...(q.value ? [q] : [])]) {
        const button = document.createElement("button");
        button.textContent = (field === q ? q.value : field.parentElement.firstChild.textContent.trim() + " " + field.selectedOptions[0].text) + " ×";
        button.onclick = () => { field.value = ""; update(); q.focus({preventScroll:true}); };
        chips.insertBefore(button,reset);
      }
      chips.hidden = chips.children.length === 1;
      const params = {page:page === 1 ? "" : page,view:cards.hidden ? mode : ""};
      controls.forEach(el => params[el.name] = el.selectedIndex === 0 ? "" : el.value);
      save(params);
      syncLanguages(portable ? {...params, q:portable} : params);
    }
    function update() { page = 1; render(); }
    controls.forEach(el => el.addEventListener(el === q ? "input" : "change",update));
    clicks("[data-clear]", () => { [...filters,q].forEach(el => el.value = ""); update(); });
    clicks("[data-view]", b => { mode = b.dataset.view; render(); });
    clicks("[data-adjust],[data-refine]", b => {
      const open = b.getAttribute("aria-expanded") !== "true";
      b.setAttribute("aria-expanded",open);
      if (b.hasAttribute("data-refine")) one("#extras35").hidden = !open;
    });
    render();
  }

  if (one("#articles")) {
    const entries = JSON.parse(one("#articles").textContent);
    const group = one("[name=group]"), term = one("[name=articleSearch]");
    const status = one(".guideRows35 [role=status]"), label = status.textContent;
    const matches = one("#matches"), latest = one("#latest");
    const template = one("article",latest);
    term.value = initial.get("article") || "";
    group.value = initial.get("group") || "";
    function filterArticles() {
      const words = term.value.toLowerCase().trim().split(/\s+/);
      const filtered = entries.filter(item => (!group.value || item.groups.includes(group.value))
        && words.every(w => [item.title,item.terms,item.label].join(" ").toLowerCase().includes(w)));
      const active = !!(term.value || group.value);
      latest.hidden = one(".pagenav").hidden = active;
      matches.hidden = one("[data-clear]").hidden = !active;
      status.textContent = active ? label.replace(/^\d+/,filtered.length) : label;
      matches.replaceChildren();
      if (active && template) filtered.forEach(item => {
        const row = template.cloneNode(true), a = one("a",row);
        a.firstChild.textContent = item.title;
        a.href = item.url;
        one(".meta35",row).textContent = item.label;
        matches.append(row);
      });
      save({group:group.value,article:term.value});
    }
    term.addEventListener("input",filterArticles);
    group.addEventListener("change",filterArticles);
    clicks("[data-clear]", () => { group.value = term.value = ""; filterArticles(); });
    filterArticles();
  }
})();
