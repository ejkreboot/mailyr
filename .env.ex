# Copy to .env and fill in.

# Supabase (Project Settings → API)
PUBLIC_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
SUPABASE_PROJECT_REF=

# 32 random bytes, base64. Generate with: openssl rand -base64 32
# Encrypts stored mailbox passwords / OAuth tokens. Changing it orphans existing connections.
MAILYR_ENCRYPTION_KEY=

# "true" lets the sign-in page create accounts. Off unless set.
# Supabase must allow it too: Authentication → Sign In / Providers → Allow new users to sign up.
ALLOW_SIGNUPS=

# Google OAuth (Gmail import). Optional.
# Authorized redirect URI: <app origin>/accounts/connect/google/callback
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=

# Plaid API keys for personal finance tools
PLAID_CLIENT_ID=
PLAID_SECRET=
# Which Plaid environment the secret belongs to: production (default) or sandbox.
PLAID_ENV=
# Optional: <app origin>/finance/oauth, also registered in the Plaid dashboard.
# Only needed for bank OAuth sign-in on mobile browsers; desktop uses a pop-up.
PLAID_REDIRECT_URI=

# rentcast api for property valuations
RENTCAST_KEY=
