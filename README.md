# Mailyr

A web email manager: one console for all your mailboxes, with junk mail handled in bulk.

- **Unified inbox** across Gmail and any IMAP/SMTP provider, plus per-mailbox views.
- **Senders view**: every sender ranked by volume. Open one to see all of its mail, then archive, delete or block it in one action, with no rules to set up.
- **Automated unsubscribe**: RFC 8058 one-click POST first, then `mailto:` (sent from the mailbox that received the mail), then a link for you to confirm yourself. Every attempt is logged.
- **Block**: future mail from a blocked sender goes straight to trash on every sync.
- **Calendar**: a month view with your own events (create, edit, delete) plus read-only subscriptions to external calendars by iCal link (`https://` or `webcal://`). Unsubscribing removes the calendar and all of its events.

Built with SvelteKit 3 (Svelte 5), Supabase (Auth + Postgres with RLS) and Vercel.

## How it works

- Mailyr caches **message headers only** in Postgres (`messages`), which powers the unified views, search and the per-sender rollup (`sender_summary` view). Message bodies are fetched live from the provider when opened.
- Mailbox credentials (IMAP passwords, Google refresh tokens) are encrypted with AES-256-GCM (`MAILYR_ENCRYPTION_KEY`) and stored in `mail_account_secrets`. That table has RLS on and no policies, so only the server (service role) can read it.
- Actions (archive, delete, read, star, spam) are applied at the provider first, then mirrored in the cache.
- Sync runs on demand: when the app opens and the last sync is older than 5 minutes, from the **Sync now** button, and after sending.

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
    ical.ts                   iCal feed fetch (SSRF-guarded) + parse/recurrence expansion
  routes/(auth)/              login, auth callback, sign out
  routes/(app)/               mail/, senders/, calendar/, compose/, accounts/, api/
supabase/migrations/          schema, RLS, sender_summary view, calendar tables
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

### 2. Environment

Copy `.env.ex` to `.env` and fill it in:

| Variable | Notes |
| --- | --- |
| `PUBLIC_SUPABASE_URL`, `PUBLIC_SUPABASE_ANON_KEY` | Project Settings → API |
| `SUPABASE_SERVICE_ROLE_KEY` | Server only. Used only to read and write encrypted credentials. |
| `MAILYR_ENCRYPTION_KEY` | `openssl rand -base64 32`. If you lose or change it, every mailbox has to be reconnected. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional; needed only for Gmail OAuth. |

### 3. Gmail (optional)

In Google Cloud Console: enable the **Gmail API**, configure the OAuth consent screen (add yourself as a test user while the app is in testing), and create an OAuth client of type *Web application* with this authorized redirect URI:

```
<origin>/accounts/connect/google/callback
```

Mailyr requests the `gmail.modify` scope (read, label, trash and send). This is a restricted scope: to publish the app to other users, Google requires app verification. Without OAuth you can still add Gmail over IMAP with an app password.

### 4. Run

```bash
npm install
```

```bash
npm run dev
```

### Deploy

The project uses `@sveltejs/adapter-vercel` (Node 24, 60s function limit for sync). Import the repo in Vercel, add the environment variables above, and add the production origin to the Supabase and Google redirect settings.

## Scripts

- `npm run dev`: dev server
- `npm run build`: production build
- `npm run check`: svelte-check / TypeScript

## Limitations

- Sync is pull-based and runs on request; there is no background sync or push yet.
- Initial sync pulls the newest 250 messages per folder; older mail isn't imported yet.
- Outlook.com and many Microsoft 365 tenants have disabled password IMAP; OAuth for Microsoft isn't implemented yet.
