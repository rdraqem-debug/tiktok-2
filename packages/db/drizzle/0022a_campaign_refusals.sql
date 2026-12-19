-- 0022a: the last refusal a campaign hit, kept on the row.
--
-- A refusal that lives only in the browser disappears on refresh, and a user who
-- comes back sees a draft with zeros and no reason. This is the reason, in the
-- API's own words, until a later send succeeds and clears it.

alter table message_campaigns add column if not exists last_refusal_code text;
alter table message_campaigns add column if not exists last_refusal_note text;
alter table message_campaigns add column if not exists last_refusal_at timestamptz;
