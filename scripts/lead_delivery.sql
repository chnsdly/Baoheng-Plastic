-- OPTIONAL, run once only in an authorized D1 environment, initially on a test copy.
-- Verify the existing extended leads schema and absence of the five new columns first.
-- No API changes are required on old databases. Enable LEAD_DELIVERY_TRACKING=1 only
-- after all six statements succeed. Disable by unsetting the flag; retain the data.
ALTER TABLE leads ADD COLUMN submission_id TEXT;
ALTER TABLE leads ADD COLUMN notify_status TEXT;
ALTER TABLE leads ADD COLUMN notify_attempts INTEGER;
ALTER TABLE leads ADD COLUMN notify_updated_at TEXT;
ALTER TABLE leads ADD COLUMN notify_error TEXT;
CREATE UNIQUE INDEX idx_leads_submission_id ON leads(submission_id);

-- Read-only work list for authorized operators (not a new HTTP endpoint):
-- SELECT submission_id, created_at, notify_status, notify_attempts, notify_updated_at, notify_error
-- FROM leads WHERE notify_status IN ('not_configured','http_error','uncertain','manual_retry')
-- OR (notify_status = 'pending' AND datetime(notify_updated_at) < datetime('now','-5 minutes'))
-- ORDER BY created_at;
--
-- Confirm the original notification in n8n before any manual recovery, especially after timeouts.
-- Never repeat an accepted request solely because a later CRM step failed. Recover that step instead.
-- See scripts/retry_lead.mjs. A 2xx receipt does not prove final CRM delivery.
