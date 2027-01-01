-- Finance: the account holder's consent, recorded per connection.

-- Which wording was agreed to (CONSENT_VERSION in src/lib/finance/consent.ts) and when.
-- Null: connected before consent was recorded. Nothing is pulled from Plaid for the
-- connection until it is given.
alter table public.finance_items add column consent_version text check (char_length(consent_version) between 1 and 40);
alter table public.finance_items add column consented_at timestamptz;
