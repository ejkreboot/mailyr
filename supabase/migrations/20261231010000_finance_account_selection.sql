-- Finance: the user chooses which of an institution's accounts Mailyr holds.

-- Plaid account ids chosen for the item. Only these are synced and stored.
--   null — every account (connections made before accounts could be chosen)
--   {}   — connected, nothing chosen yet
alter table public.finance_items add column selected_accounts text[];
