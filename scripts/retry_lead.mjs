/**
 * Optional manual recovery after scripts/lead_delivery.sql + LEAD_DELIVERY_TRACKING=1.
 * Use ONLY after checking n8n and CRM for the original Idempotency-Key. Do not
 * re-send a webhook if n8n already received it; rerun the failed downstream step.
 * Use an authorized operator environment with CLOUDFLARE_ACCOUNT_ID, D1_DATABASE_ID
 * and a scoped CLOUDFLARE_API_TOKEN. Never paste credentials into command arguments.
 *   node scripts/retry_lead.mjs <submission_id>             (read-only status)
 *   node scripts/retry_lead.mjs <submission_id> --deliver   (one explicit attempt)
 * --deliver additionally requires the same trusted HTTPS N8N_WEBHOOK_URL as Pages.
 * Interrupted manual_retry records are intentionally not automatically reclaimed.
 * Check both systems before an operator resets status to 'uncertain' if necessary.
 *
 * Without tracking: use the timestamp in lead_notification_failure to find the lead
 * in the existing authorized lead admin/D1. Reconcile n8n, contact sales manually,
 * and log the acknowledgement in the CRM. This CLI never guesses a lead by time.
 */
import { pathToFileURL } from 'node:url';

export async function recover(id, send, query, post) {
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) throw Error("Invalid submission ID.");
  const columns = "submission_id, created_at, notify_status, notify_attempts, notify_error, notify_updated_at";
  const read = async () => {
    const [row] = await query("SELECT " + columns + " FROM leads WHERE submission_id = ?", [id]);
    if (!row) throw Error("No tracked submission.");
    return row;
  };
  if (!send) return read();
  const now = () => new Date().toISOString();
  // Only one operator may claim a failed delivery. Do not claim recent in-flight work.
  const [row] = await query(
    "UPDATE leads SET notify_status = 'manual_retry', notify_attempts = notify_attempts + 1, notify_updated_at = ? " +
    "WHERE submission_id = ? AND (notify_status IN ('not_configured','http_error','uncertain') OR " +
    "(notify_status = 'pending' AND datetime(notify_updated_at) < datetime('now','-5 minutes'))) RETURNING *",
    [now(), id]
  );
  if (!row) throw Error("Not eligible for manual recovery.");
  const payload = {};
  for (const key of ["name","email","phone","company","country","message","intent","industry","product",
    "language","ip","consent","utm_source","utm_medium","utm_campaign","utm_term","utm_content"]) {
    payload[key] = row[key];
  }
  Object.assign(payload, {
    createdAt: row.created_at, formType: row.form_type, pageUrl: row.page_url, referrerUrl: row.referrer_url,
    landingPageUrl: row.landing_page_url, contentAsset: row.content_asset, userAgent: row.user_agent,
  });
  let status = "uncertain", detail = "network";
  try {
    const result = await post(payload, id);
    status = result.ok ? "accepted" : "http_error";
    detail = result.ok ? "" : "HTTP_" + result.status;
  } catch (error) {
    if (error?.name === "TimeoutError") detail = "timeout";
  }
  const updated = await query(
    "UPDATE leads SET notify_status = ?, notify_error = ?, notify_updated_at = ? " +
    "WHERE submission_id = ? AND notify_status = 'manual_retry' RETURNING " + columns,
    [status, detail, now(), id]
  );
  if (updated.length !== 1) throw Error("Unconfirmed update. Verify delivery manually.");
  return updated[0];
}

async function main() {
  const [id, action, ...rest] = process.argv.slice(2);
  if (!id || (action && action !== "--deliver") || rest.length) throw Error("Invalid arguments.");
  const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token, D1_DATABASE_ID: db } = process.env;
  if (!token || !/^[a-z0-9]+$/i.test(account || "") || !/^[a-z0-9-]+$/i.test(db || "")) throw Error("Incomplete environment.");
  const hook = action && new URL(process.env.N8N_WEBHOOK_URL);
  if (action && hook.protocol !== "https:") throw Error("HTTPS required.");
  async function query(sql, params) {
    const response = await fetch("https://api.cloudflare.com/client/v4/accounts/" + account + "/d1/database/" + db + "/query", {
      method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ sql, params }), redirect: "error", signal: AbortSignal.timeout(15000),
    });
    const answer = await response.json();
    if (!response.ok || !answer.success || !answer.result?.[0]?.success) throw Error("D1 operation failed.");
    return answer.result[0].results;
  }
  const result = await recover(id, !!action, query, (payload, key) => fetch(hook, {
    method: "POST", redirect: "manual", signal: AbortSignal.timeout(8000),
    headers: { "Content-Type": "application/json", "Idempotency-Key": key },
    body: JSON.stringify(payload),
  }));
  console.log(result);
  if (action && result.notify_status !== "accepted") process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    console.error("Recovery not confirmed. Check the ID, configuration, D1 state and n8n history before any further action.");
    process.exitCode = 1;
  });
}
