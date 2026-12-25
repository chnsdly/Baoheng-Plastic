interface LeadEnvironment {
  DB: D1Database;
  R2: R2Bucket;
  TURNSTILE_SECRET: string;
  N8N_WEBHOOK_URL?: string;
  // Optional. Enable only after applying scripts/lead_delivery.sql.
  LEAD_DELIVERY_TRACKING?: string;
}

const MAX_LENGTHS: Record<string, number> = {
  name: 200,
  email: 320,
  phone: 100,
  company: 250,
  country: 120,
  message: 5000,
  form_type: 80,
  page_url: 512,
  download_slug: 200,
  intent: 160,
  industry: 160,
  product: 250,
  product_ref: 110,
  language: 20,
  referrer_url: 512,
  landing_page_url: 512,
  content_asset: 512,
  utm_source: 160,
  utm_medium: 160,
  utm_campaign: 160,
  utm_term: 160,
  utm_content: 160,
};

const THANKS_PATHS: Record<string, string> = {
  en: "/thanks/",
  es: "/es/thanks/",
  fr: "/fr/thanks/",
  ru: "/ru/thanks/",
  zh: "/zh/thanks/",
  ko: "/ko/thanks/",
};

function getThanksUrl(language: string, requestUrl: string): URL {
  const normalizedLanguage = language.trim().toLowerCase();
  return new URL(THANKS_PATHS[normalizedLanguage] || THANKS_PATHS.en, requestUrl);
}

function cleanPageUrl(value: string, requestUrl: string): string {
  if (!value) return "";
  try {
    const url = new URL(value, requestUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    if (url.origin !== new URL(requestUrl).origin) return "";
    return `${url.origin}${url.pathname}`.slice(0, 512);
  } catch (_) {
    return "";
  }
}

function cleanReferrerUrl(value: string, requestUrl: string): string {
  if (!value) return "";
  try {
    const url = new URL(value, requestUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    const requestOrigin = new URL(requestUrl).origin;
    return (url.origin === requestOrigin ? `${url.origin}${url.pathname}` : url.origin).slice(0, 512);
  } catch (_) {
    return "";
  }
}

function cleanAsset(value: string, requestUrl: string): string {
  if (!value) return "";
  try {
    const url = new URL(value, requestUrl);
    if (url.origin !== new URL(requestUrl).origin) return "";
    return /^\/(?:(?:en|es|fr|ru|zh|ko)\/)?resources\//.test(url.pathname) ? url.pathname.slice(0, 512) : "";
  } catch (_) {
    return "";
  }
}

export const onRequestPost: PagesFunction<LeadEnvironment> = async ({ request, env, waitUntil }) => {
  const form = await request.formData();

  if (String(form.get("website") || "").trim()) {
    return new Response("ok", { status: 200 });
  }

  const token = String(form.get("cf-turnstile-response") || "");
  const ip = request.headers.get("CF-Connecting-IP") || "";
  const verification = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: new URLSearchParams({
      secret: env.TURNSTILE_SECRET,
      response: token,
      remoteip: ip,
    }),
  }).then((response) => response.json() as Promise<{ success?: boolean }>);

  if (!verification.success) {
    return new Response("Bot check failed", { status: 400 });
  }

  const get = (key: string): string => {
    const value = String(form.get(key) || "").trim();
    return value.slice(0, MAX_LENGTHS[key] || 512);
  };

  const now = new Date().toISOString();
  const pageUrl = cleanPageUrl(get("page_url") || request.headers.get("Referer") || "", request.url);
  const referrerUrl = cleanReferrerUrl(get("referrer_url"), request.url);
  const landingPageUrl = cleanPageUrl(get("landing_page_url"), request.url);
  const formType = get("form_type") || "contact";
  const downloadSlug = get("download_slug");
  const language = get("language");
  const consent = get("consent");
  const userAgent = (request.headers.get("User-Agent") || "").slice(0, 512);

  // Keep the same D1 and webhook contract for all form types, including native POST.
  const notes = String(form.get("message") || "").trim();
  const quantity = String(form.get("qty") || "").trim();
  const application = String(form.get("application") || "").trim();
  const productRef = get("product_ref").replace(/[\r\n]+/g, " ");
  const message = [
    notes,
    productRef && "Product ref: " + productRef,
    quantity && "Quantity: " + quantity,
    application && "Application: " + application,
  ].filter(Boolean).join("\n");
  if (message.length > MAX_LENGTHS.message) {
    return new Response("Message too long", { status: 422 });
  }

  const leadPayload = {
    name: get("name"),
    email: get("email"),
    phone: get("phone"),
    company: get("company"),
    country: get("country"),
    message,
    formType,
    pageUrl,
    intent: get("intent"),
    industry: get("industry"),
    product: get("product"),
    language,
    referrerUrl,
    landingPageUrl,
    contentAsset: cleanAsset(get("content_asset"), request.url),
    createdAt: now,
    ip,
    userAgent,
    consent,
    utm_source: get("utm_source"),
    utm_medium: get("utm_medium"),
    utm_campaign: get("utm_campaign"),
    utm_term: get("utm_term"),
    utm_content: get("utm_content"),
  };

  const submittedId = get("submission_id");
  const clientId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(submittedId)
    ? submittedId.toLowerCase() : "";
  const submissionId = clientId || crypto.randomUUID();
  const columns = {
    created_at: now, name: leadPayload.name, email: leadPayload.email,
    phone: leadPayload.phone, company: leadPayload.company, country: leadPayload.country,
    message, form_type: formType, page_url: pageUrl, utm_source: leadPayload.utm_source,
    utm_medium: leadPayload.utm_medium, utm_campaign: leadPayload.utm_campaign,
    utm_term: leadPayload.utm_term, utm_content: leadPayload.utm_content, ip, user_agent: userAgent, consent,
  };
  const extra = {
    intent: leadPayload.intent, industry: leadPayload.industry, product: leadPayload.product,
    language, referrer_url: referrerUrl, landing_page_url: landingPageUrl, content_asset: leadPayload.contentAsset,
  };
  const delivery = {
    submission_id: submissionId, notify_status: "pending", notify_attempts: 0,
    notify_updated_at: now, notify_error: "",
  };
  // Column names here are developer constants. Never interpolate form or URL keys into SQL.
  const save = async (extended: boolean, tracking: boolean) => {
    // Older tables lack product, intent, industry and language. Preserve these
    // distinctions in their message column even when a direct link has no product_ref.
    // Use this exact stored string in the retry check too. Never trim customer notes
    // to make room for the fallback metadata or modify the existing webhook payload.
    let storedMessage = message;
    if (!extended) {
      const context = Object.fromEntries(Object.entries({
        product: extra.product, intent: extra.intent, industry: extra.industry,
        language: extra.language, content_asset: extra.content_asset,
      }).filter(([, value]) => value));
      if (Object.keys(context).length) {
        storedMessage = [message, "Enquiry context: " + JSON.stringify(context)].filter(Boolean).join("\n");
      }
    }
    const row = { ...columns, message: storedMessage, ...(extended ? extra : {}), ...(tracking ? delivery : {}) };
    const fields = Object.keys(row);
    const values = Object.values(row);
    if (tracking && clientId) {
      const result = await env.DB.prepare(`
        INSERT INTO leads (${fields.join(",")}) VALUES (${fields.map(() => "?").join(",")})
        ON CONFLICT(submission_id) DO NOTHING
      `).bind(...values).run();
      if (result.meta.changes === 1) return "new";
      // Reusing an ID for a different enquiry must not silently lose the new message.
      const same = await env.DB.prepare(`
        SELECT 1 FROM leads WHERE submission_id = ? AND name = ? AND email = ?
        AND phone = ? AND company = ? AND country = ? AND message = ? AND form_type = ?
        AND page_url = ? AND product = ? AND intent = ? AND industry = ? AND language = ?
      `).bind(submissionId, columns.name, columns.email, columns.phone, columns.company,
        columns.country, message, formType, pageUrl, extra.product, extra.intent, extra.industry, language).first();
      return same ? "duplicate" : "conflict";
    }
    // Original schemas and native POSTs have no persistent idempotency token.
    // Serialize a short exact-match check and the insert in one SQLite statement.
    // Never deduplicate on contact, IP or landing page alone.
    const identity = {
      name: columns.name, email: columns.email, phone: columns.phone, company: columns.company,
      country: columns.country, message: storedMessage, form_type: formType, page_url: pageUrl,
      ...(extended ? { product: extra.product, intent: extra.intent, industry: extra.industry, language } : {}),
    };
    const cutoff = new Date(Date.parse(now) - 90_000).toISOString();
    const result = await env.DB.prepare(`
      INSERT INTO leads (${fields.join(",")})
      SELECT ${fields.map(() => "?").join(",")}
      WHERE NOT EXISTS (
        SELECT 1 FROM leads WHERE created_at >= ? AND ${Object.keys(identity).map(k => k + " = ?").join(" AND ")}
      )
    `).bind(...values, cutoff, ...Object.values(identity)).run();
    return result.meta.changes === 1 ? "new" : "duplicate";
  };

  const missingColumn = (error: unknown) =>
    /no such column|no column named|has no column named/i.test(String(error));
  let tracked = env.LEAD_DELIVERY_TRACKING === "1";
  let outcome: string;
  try {
    outcome = await save(true, tracked);
  } catch (error) {
    if (!missingColumn(error) && !(tracked && /ON CONFLICT clause does not match/i.test(String(error)))) throw error;
    if (tracked) {
      console.error("lead_tracking_schema_missing", { submissionId, createdAt: now });
      tracked = false;
      try {
        outcome = await save(true, false);
      } catch (fallbackError) {
        if (!missingColumn(fallbackError)) throw fallbackError;
        outcome = await save(false, false);
      }
    } else {
      outcome = await save(false, false);
    }
  }
  if (outcome === "conflict") return new Response("Submission conflict", { status: 409 });

  if (outcome === "new") {
    const task = notifyLead(env, leadPayload, submissionId, tracked);
    if (typeof waitUntil === "function") waitUntil(task);
    else await task;
  }

  // Keep native 303 redirects. Enhanced forms only mark analytics success on this receipt.
  const reply = (url: URL, cookie?: string) => {
    const headers = new Headers({ "Cache-Control": "no-store" });
    if (cookie) headers.set("Set-Cookie", cookie);
    if (request.headers.get("Accept") === "application/json") {
      return Response.json({ saved: true, created: outcome === "new", redirect: url.toString() }, { headers });
    }
    headers.set("Location", url.toString());
    return new Response(null, { status: 303, headers });
  };

  if (formType === "download" && downloadSlug) {
    const id = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

    await env.DB.prepare(`
      INSERT INTO tickets (id, slug, created_at, expires_at)
      VALUES (?,?,?,?)
    `).bind(id, downloadSlug, now, expiresAt).run();

    const url = getThanksUrl(language, request.url);
    url.searchParams.set("dl", downloadSlug);

    return reply(url, `dl_ticket=${id}; Path=/downloads; HttpOnly; Secure; SameSite=Lax; Max-Age=900`);
  }

  return reply(getThanksUrl(language, request.url));
};

async function notifyLead(
  env: LeadEnvironment, payload: { createdAt: string }, submissionId: string, tracked: boolean,
): Promise<void> {
  const context = { submissionId, createdAt: payload.createdAt };
  let status = "not_configured";
  let detail = "webhook_missing";
  if (env.N8N_WEBHOOK_URL) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(env.N8N_WEBHOOK_URL, {
        method: "POST",
        redirect: "manual",
        headers: { "Content-Type": "application/json", "Idempotency-Key": submissionId },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      // A 2xx confirms the webhook accepted the request, not delivery to sales.
      status = response.ok ? "accepted" : "http_error";
      detail = response.ok ? "" : "HTTP_" + response.status;
      if (response.body) await response.body.cancel().catch(() => {});
    } catch {
      status = "uncertain";
      detail = controller.signal.aborted ? "timeout" : "network";
    } finally {
      clearTimeout(timer);
    }
  }
  // Avoid client fields, webhook addresses, response bodies or exception strings in logs.
  if (status !== "accepted") console.error("lead_notification_failure", { ...context, status, detail });
  if (!tracked) return;
  try {
    const update = await env.DB.prepare(`
      UPDATE leads SET notify_status = ?, notify_error = ?, notify_updated_at = ?, notify_attempts = ?
      WHERE submission_id = ? AND notify_status = 'pending'
    `).bind(status, detail, new Date().toISOString(), env.N8N_WEBHOOK_URL ? 1 : 0, submissionId).run();
    if (update.meta.changes !== 1) console.error("lead_notification_status_unconfirmed", context);
  } catch {
    console.error("lead_notification_status_unconfirmed", context);
  }
}
