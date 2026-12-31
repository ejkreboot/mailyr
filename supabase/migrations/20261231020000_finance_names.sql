-- Finance: the user's own names for institutions and accounts.
-- Null means the name the institution reports. Sync never touches these.
alter table public.finance_items add column nickname text check (char_length(nickname) between 1 and 80);
alter table public.finance_accounts add column nickname text check (char_length(nickname) between 1 and 80);
