-- Finance: hold only what the views use. Nothing reads an account's official name or its
-- available balance, so they are no longer stored.
alter table public.finance_accounts drop column official_name;
alter table public.finance_accounts drop column available_balance;
