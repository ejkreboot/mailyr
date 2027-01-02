# Mailyr

A web email manager: one console for all your mailboxes, with junk mail handled in bulk.

- **Unified inbox** across Gmail and any IMAP/SMTP provider, plus per-mailbox views.
- **Senders view**: every sender ranked by volume. Open one to see all of its mail, then archive, delete or block it in one action, with no rules to set up.
- **Automated unsubscribe**: RFC 8058 one-click POST first, then `mailto:` (sent from the mailbox that received the mail, after you approve the address it goes to), then a link for you to confirm yourself. Every attempt is logged.
- **Block**: future mail from a blocked sender goes straight to trash on every sync.
- **Calendar**: a month view with your own events (create, edit, delete) plus read-only subscriptions to external calendars by iCal link (`https://` or `webcal://`). Unsubscribing removes the calendar and all of its events.
- **To-do list** beside the calendar: drag (or use the arrow keys on the handle) to reorder; checking an item off removes it.
- **Finance**: connect banks and cards through Plaid, then:
  - **Balances**: net worth with a 90-day trend, every account grouped (cash, credit, investments, real estate, loans), credit utilisation, equity in each property, and the recurring charges due in the next 14 days.
  - **Spending**: a month at a time — where income went (flow diagram), categories against their 3-month average, spending pace against the month before, a 12-month trend, and every transaction. Changing a transaction's category re-files everything from that merchant.
  - **Subscriptions**: recurring charges found in the transaction history, split into subscriptions and bills. Charges worth a second look are listed first (a price rise, a yearly renewal coming up, several services of the same kind, mail from the merchant that is never opened). Each one shows its charge history and how to cancel: a direct link and steps for ~140 common services, or Apple / Google Play / PayPal / Amazon when the charge is billed through them. Mark one cancelled and Mailyr flags it if it charges again.

Built with SvelteKit 3 (Svelte 5), Supabase (Auth + Postgres with RLS) and Vercel.

## How it works

- Mailyr caches **message headers only** in Postgres (`messages`), which powers the unified views, search and the per-sender rollup (`sender_summary` view). Message bodies are fetched live from the provider when opened.
- Mailbox credentials (IMAP passwords, Google refresh tokens) are encrypted with AES-256-GCM (`MAILYR_ENCRYPTION_KEY`) and stored in `mail_account_secrets`. That table has RLS on and no policies, so only the server (service role) can read it.
- Actions (archive, delete, read, star, spam) are applied at the provider first, then mirrored in the cache.
- Sync runs on demand: when the app opens and the last sync is older than 5 minutes, from the **Sync now** button, and after sending.
- Finance data comes from Plaid's `/transactions/sync` (up to two years of history) and is cached in Postgres (`finance_accounts`, `finance_transactions`). Plaid access tokens are encrypted like mailbox credentials and stored in `finance_item_secrets` (RLS on, no policies); everything else from Plaid sits in the Supabase database, which Supabase encrypts at rest (AES-256), and nowhere else. Before Plaid Link opens, the account holder agrees to what is read and why (`src/lib/finance/consent.ts`); the wording's version and the time are recorded on the connection, and the server refuses to create a Link token, exchange a public token or sync without it. Only the Transactions product is requested, only the accounts the user chooses are stored, and only the fields the views use. It refreshes when a finance page opens and the last update is older than 6 hours, or from the update button. Recurring charges, categories and past balances are computed from the cached transactions on each load; only your decisions (kept / cancelled / hidden charges, merchant categories, hidden accounts) are stored.

```
src/
  env.ts                      environment variables (SvelteKit 3 defineEnvVars)
  hooks.server.ts             Supabase session + auth guard
  lib/styles/app.css          the unified design system (tokens + shared classes)
  lib/server/
    providers/                MailProvider contract, gmail.ts, imap.ts
    accounts.ts               accounts + encrypted credentials
    sync.ts                   provider → header cache, block rules
    mail.ts                   message actions, bodies, sending
    unsubscribe.ts            unsubscribe engine
    calendar.ts               calendars, events, iCal subscriptions
    todos.ts                  to-do list
    finance/                  Plaid client, bank connections, sync, data loader, sample data
  lib/finance/                recurring-charge detection, spending rollups, balances, categories,
                              cancellation directory (shared by server and browser)
  lib/components/finance/     charts (line, columns, flow, charge history) and Plaid Link
    ical.ts                   iCal feed fetch (SSRF-guarded) + parse/recurrence expansion
  routes/(public)/            landing page, privacy policy, terms of service
  routes/(auth)/              login, auth callback, sign out
  routes/(app)/               mail/, senders/, calendar/, finance/, compose/, accounts/, api/
supabase/migrations/          schema, RLS, sender_summary view, calendar, to-do and finance tables
```

## Setup

### 1. Supabase

Create a project at [supabase.com](https://supabase.com), then apply the schema:

```bash
supabase link --project-ref <your-project-ref>
```

```bash
supabase db push
```

You can also paste `supabase/migrations/20261206000000_init.sql` into the SQL editor.

Under **Authentication → URL Configuration**, set the Site URL to your app origin and add `<origin>/auth/callback` to the redirect URLs, so email confirmation links work.

New signups are closed by default. The anon key is public, so hiding the form isn't enough: turn off **Allow new users to sign up** under **Authentication → Sign In / Providers** as well. Existing accounts keep working, and users can still be added from the Supabase dashboard. To open signups again, turn that setting back on and set `ALLOW_SIGNUPS=true`.

Sign-in takes a password and a code from an authenticator app (TOTP, on by default under **Authentication → Multi-Factor**). A first sign-in walks through scanning the QR code; nothing in the app opens until a code is verified. More authenticators can be added under **Accounts → Two-step sign-in**; keep a second one as the fallback for a lost phone, since there are no recovery codes. The `require_mfa` migration enforces the same rule in the database, so apply it only after this version of the app is deployed.

### 2. Environment

Copy `.env.ex` to `.env` and fill it in:

| Variable | Notes |
| --- | --- |
| `PUBLIC_SUPABASE_URL`, `PUBLIC_SUPABASE_ANON_KEY` | Project Settings → API |
| `SUPABASE_SERVICE_ROLE_KEY` | Server only. Used only to read and write encrypted credentials. |
| `MAILYR_ENCRYPTION_KEY` | `openssl rand -base64 32`. If you lose or change it, every mailbox has to be reconnected. |
| `ALLOW_SIGNUPS` | `true` lets the sign-in page create accounts. Off unless set. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional; needed only for Gmail OAuth. |
| `PLAID_CLIENT_ID`, `PLAID_SECRET` | Optional; needed only for Finance. |
| `PLAID_ENV` | `production` (default) or `sandbox`: the environment the secret belongs to. |
| `RENTCAST_KEY` | Optional; monthly property value estimates. Without it, values are entered by hand. |
| `PLAID_REDIRECT_URI` | Optional. `<origin>/finance/oauth`, also registered in the Plaid dashboard. Only needed for bank OAuth sign-in on mobile browsers; desktop browsers use a pop-up. |

### 3. Gmail (optional)

In Google Cloud Console, in the project that holds your OAuth client:

1. **Enable the Gmail API** (APIs & Services → Library → Gmail API → Enable). Mailyr reads, syncs and sends Gmail through this API, not IMAP. Without it, connecting a Gmail account fails on the Accounts page with "Could not read your Gmail profile: Gmail API has not been used in project … or it is disabled". After you enable it, Google can take a few minutes to apply the change before you retry.
2. Configure the OAuth consent screen. While the app is in testing, add yourself as a test user.
3. Create an OAuth client of type *Web application* with this authorized redirect URI:

```
<origin>/accounts/connect/google/callback
```

**Quota.** Since May 2026, Google limits each user to 6,000 Gmail API quota units a minute, and this can't be raised for standard projects ([quota reference](https://developers.google.com/workspace/gmail/api/reference/quota)). Fetching one message's headers costs 20 units, so Mailyr paces its requests to stay under the limit. A new Gmail account's first sync (the latest 250 inbox messages, plus fewer from sent, archive, spam and trash) arrives in parts over a few minutes. While the app is open it continues automatically about once a minute; otherwise the next sync picks up where the last one stopped.

Mailyr requests the `gmail.modify` scope (read, label, trash and send). This is a restricted scope: to publish the app to other users, Google requires app verification. Without OAuth you can still add Gmail over IMAP with an app password.

### 4. Finance (optional)

Create keys at [dashboard.plaid.com](https://dashboard.plaid.com) with the **Transactions** product enabled, set them in `.env`, and apply the finance migration (`supabase db push`). Then open **Finance → Balances** and choose **Connect a bank**. When the institution has more than one account, Mailyr asks which ones to add; only those are synced and stored. The same institution can be connected more than once (two people's logins at one bank): each login is its own connection, and an account both logins can see (a joint account) is marked in the chooser and left unticked the second time, so it isn't counted twice. The choice can be changed later from **Institutions → Choose accounts** on the Balances page (removing an account removes its transactions; adding one pulls its history). Institutions and accounts can be renamed on the Balances page (the pencil beside the name); clearing a name goes back to the bank's own. The first connection imports recent months within seconds and the rest of the two-year history over the next few minutes; the page keeps checking while it is open.

Plaid bills Transactions per connected institution per month in production. Disconnecting an institution in Mailyr ends the connection at Plaid as well, and deletes its accounts and transactions here. If Plaid can't be reached, nothing is removed and you can try again: the stored access token is the only way to end the connection there.

The `finance_item_lockdown` migration makes the server the only writer of a connection's row (creating it, recording consent, removing it); apply it after this version of the app is deployed. With it, a user can't be deleted in Supabase while they still have connected institutions: disconnect them in the app first.

A connection made before consent was recorded (before the `finance_consent` migration) is paused: the Finance pages ask its account holder to review and agree, and it updates again once they have.

With a sandbox secret (`PLAID_ENV=sandbox`), Plaid's test institutions accept `user_good` / `pass_good`. In development you can also look at the views with built-in sample data and no bank at all: open `/finance?demo=1` (and `/finance?demo=0` to go back). Sample mode never reads or writes the finance tables.

**Real estate.** Add a property on the Balances page with a value and its date, and tick the loans secured by it. Its full value counts as an asset and the loans stay among the debts; equity is shown but not added again. Each value is kept (`finance_property_values`) and the latest one counts. In the trend, a property moves in a straight line between dated values and is level before the first, so adding one doesn't read as a gain. The checkbox under net worth takes real estate, and the loans on it, out of the figures.

With a [RentCast](https://developers.rentcast.io) key, a property can be estimated from its address. This is off until turned on for a property, because it sends the address to RentCast. Requests are metered (and billed beyond the plan's allowance), so an estimate is refreshed at most every 30 days when the Balances page opens, and at most once a day from the property's update button.

The `finance_properties` migration only adds to the schema: apply it before deploying this version of the app, which reports the finance tables as out of date without it.

### 5. Run

```bash
npm install
```

```bash
npm run dev
```

### Deploy

The project uses `@sveltejs/adapter-vercel` (Node 24, 60s function limit for sync). Import the repo in Vercel, add the environment variables above, and add the production origin to the Supabase and Google redirect settings. Only `main` is deployed (`vercel.json`): other branches aren't built, so the secrets stay out of Vercel's Preview environment.

## Scripts

- `npm run dev`: dev server
- `npm run build`: production build
- `npm run check`: svelte-check / TypeScript
- `node scripts/check-rls.mjs`: fails if a public table in the migrations ends up without row level security
- `node scripts/supabase-advisors.mjs`: fails if Supabase's Security Advisor reports an error (needs `SUPABASE_ACCESS_TOKEN` and `SUPABASE_PROJECT_REF`)

## Monitoring

GitHub runs these from `.github/`:

- **Dependabot** (`dependabot.yml`): weekly pull requests for npm packages and GitHub Actions. Dependabot alerts and security updates are separate: they have to be enabled in the repository's Code security settings.
- **CI** (`workflows/ci.yml`): type check, build and the RLS check on every push and pull request; `npm audit --audit-level=high` on those and every Monday.
- **CodeQL** (`workflows/codeql.yml`): static analysis of the TypeScript and JavaScript on every push, pull request and Monday. It does not read `.svelte` files.
- **Supabase advisors** (`workflows/supabase-advisors.yml`): every Monday, the project's Security Advisor. It needs the repository secrets `SUPABASE_ACCESS_TOKEN` (a Supabase access token that can read advisors) and `SUPABASE_PROJECT_REF`; without them it passes without checking anything.

## Limitations

- Sync is pull-based and runs on request; there is no background sync or push yet.
- Initial sync pulls the newest 250 messages per folder; older mail isn't imported yet.
- Outlook.com and many Microsoft 365 tenants have disabled password IMAP; OAuth for Microsoft isn't implemented yet.
- IMAP and SMTP servers must be on the public internet and on the standard ports (IMAP 143 or 993; SMTP 25, 465, 587 or 2525). A local bridge such as Proton Bridge can't be used.
- Finance is US-only (Plaid `country_codes: ['US']`) and assumes one currency for totals. There are no Plaid webhooks: data updates when a finance page is open. Investment and loan accounts show a balance only; their past balances aren't reconstructed.
- A recurring charge needs to repeat before it is found: three times for monthly charges, twice for yearly ones. The cancellation directory was compiled on 2026-12-31; services change their account pages, so a link may land one step away from the cancel button.
