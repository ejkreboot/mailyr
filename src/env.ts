import { defineEnvVars } from '@sveltejs/kit/env';

const required = (name: string) => (value: string | undefined) => {
	if (!value) throw new Error(`Missing environment variable ${name} (see .env.ex)`);
	return value;
};
const optional = (value: string | undefined) => value || undefined;

export const variables = defineEnvVars({
	PUBLIC_SUPABASE_URL: {
		public: true,
		schema: required('PUBLIC_SUPABASE_URL'),
		description: 'Supabase project URL'
	},
	PUBLIC_SUPABASE_ANON_KEY: {
		public: true,
		schema: required('PUBLIC_SUPABASE_ANON_KEY'),
		description: 'Supabase anon (publishable) key'
	},
	SUPABASE_SERVICE_ROLE_KEY: {
		schema: required('SUPABASE_SERVICE_ROLE_KEY'),
		description: 'Supabase service-role key. Server only: used to read encrypted mail credentials.'
	},
	MAILYR_ENCRYPTION_KEY: {
		schema: (value) => {
			if (!value) throw new Error('Missing MAILYR_ENCRYPTION_KEY (32 bytes, base64). Generate: openssl rand -base64 32');
			if (Buffer.from(value, 'base64').length !== 32)
				throw new Error('MAILYR_ENCRYPTION_KEY must decode to exactly 32 bytes (openssl rand -base64 32)');
			return value;
		},
		description: 'AES-256-GCM key (base64, 32 bytes) for encrypting mailbox credentials at rest'
	},
	ALLOW_SIGNUPS: {
		schema: (value) => {
			if (value && value !== 'true' && value !== 'false') throw new Error('ALLOW_SIGNUPS must be "true" or "false"');
			return value === 'true';
		},
		description:
			'"true" lets the sign-in page create accounts. Off by default. Supabase must allow signups too (Authentication → Sign In / Providers).'
	},
	GOOGLE_CLIENT_ID: {
		schema: optional,
		description: 'Google OAuth client id (Gmail import). Optional: Gmail import is disabled without it.'
	},
	GOOGLE_CLIENT_SECRET: {
		schema: optional,
		description: 'Google OAuth client secret (Gmail import)'
	},
	PLAID_CLIENT_ID: {
		schema: optional,
		description: 'Plaid client id (finance). Optional: bank connections are disabled without it.'
	},
	PLAID_SECRET: {
		schema: optional,
		description: 'Plaid secret for PLAID_ENV'
	},
	PLAID_ENV: {
		schema: (value) => {
			if (value && value !== 'production' && value !== 'sandbox') throw new Error('PLAID_ENV must be "production" or "sandbox"');
			return value || 'production';
		},
		description: 'Plaid environment the keys belong to: production (default) or sandbox'
	},
	PLAID_REDIRECT_URI: {
		schema: optional,
		description: 'Optional. <origin>/finance/oauth, registered in the Plaid dashboard; needed only for bank OAuth on mobile browsers.'
	},
	RENTCAST_KEY: {
		schema: optional,
		description: 'RentCast API key (property value estimates). Optional: property values are entered by hand without it.'
	}
});
