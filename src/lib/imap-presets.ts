// Client-safe IMAP/SMTP provider presets for the connect form.

export type Security = 'tls' | 'starttls';

export interface ImapPreset {
	id: string;
	label: string;
	/** Email domains that auto-select this preset. */
	domains: string[];
	imap: { host: string; port: number; security: Security };
	smtp: { host: string; port: number; security: Security };
	/** Short note shown under the preset select. */
	hint: string;
	/** Where to create an app password, when confident of the URL. */
	helpUrl?: string;
	helpLabel?: string;
	/** True when the password field should be called an app password. */
	appPassword: boolean;
}

const tls = (host: string, port: number) => ({ host, port, security: 'tls' as const });
const starttls = (host: string, port: number) => ({ host, port, security: 'starttls' as const });

export const IMAP_PRESETS: ImapPreset[] = [
	{
		id: 'gmail',
		label: 'Gmail (app password)',
		domains: ['gmail.com', 'googlemail.com'],
		imap: tls('imap.gmail.com', 993),
		smtp: tls('smtp.gmail.com', 465),
		hint: 'Requires 2-Step Verification and a 16-character app password, not your Google password. Tip: the Gmail option on the accounts page uses Google sign-in instead.',
		helpUrl: 'https://myaccount.google.com/apppasswords',
		helpLabel: 'Create a Google app password',
		appPassword: true
	},
	{
		id: 'icloud',
		label: 'iCloud Mail',
		domains: ['icloud.com', 'me.com', 'mac.com'],
		imap: tls('imap.mail.me.com', 993),
		smtp: starttls('smtp.mail.me.com', 587),
		hint: 'Requires an app-specific password. The username is your full iCloud address.',
		helpUrl: 'https://account.apple.com/account/manage',
		helpLabel: 'Manage your Apple Account (Sign-In and Security > App-Specific Passwords)',
		appPassword: true
	},
	{
		id: 'yahoo',
		label: 'Yahoo Mail',
		domains: ['yahoo.com', 'ymail.com', 'yahoo.co.uk', 'yahoo.ca', 'yahoo.fr', 'yahoo.de', 'rocketmail.com'],
		imap: tls('imap.mail.yahoo.com', 993),
		smtp: tls('smtp.mail.yahoo.com', 465),
		hint: 'Requires an app password generated in Yahoo Account Security.',
		helpUrl: 'https://login.yahoo.com/account/security',
		helpLabel: 'Yahoo Account Security',
		appPassword: true
	},
	{
		id: 'fastmail',
		label: 'Fastmail',
		domains: ['fastmail.com', 'fastmail.fm'],
		imap: tls('imap.fastmail.com', 993),
		smtp: tls('smtp.fastmail.com', 465),
		hint: 'Requires an app password with IMAP and SMTP access (Settings > Privacy & Security > Integrations).',
		helpUrl: 'https://app.fastmail.com/settings/security/integrations',
		helpLabel: 'Fastmail app passwords',
		appPassword: true
	},
	{
		id: 'zoho',
		label: 'Zoho Mail',
		domains: ['zoho.com', 'zohomail.com'],
		imap: tls('imap.zoho.com', 993),
		smtp: tls('smtp.zoho.com', 465),
		hint: 'IMAP access must be enabled in Zoho Mail settings. Accounts in other regions use zoho.eu or zoho.in hosts; adjust under advanced settings. Use an app-specific password if you have two-factor authentication.',
		appPassword: false
	},
	{
		id: 'outlook',
		label: 'Outlook.com / Microsoft 365',
		domains: ['outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'outlook.co.uk', 'hotmail.co.uk'],
		imap: tls('outlook.office365.com', 993),
		smtp: starttls('smtp.office365.com', 587),
		hint: 'Microsoft has disabled password sign-in for many accounts, especially work and school accounts, so this may fail even with correct credentials.',
		appPassword: false
	},
	{
		id: 'gmx',
		label: 'GMX',
		domains: ['gmx.com', 'gmx.net', 'gmx.de', 'gmx.at', 'gmx.ch'],
		imap: tls('imap.gmx.com', 993),
		smtp: tls('mail.gmx.com', 465),
		hint: 'Enable external IMAP/SMTP access in GMX settings first (POP3 & IMAP).',
		appPassword: false
	},
	{
		id: 'aol',
		label: 'AOL',
		domains: ['aol.com', 'aim.com'],
		imap: tls('imap.aol.com', 993),
		smtp: tls('smtp.aol.com', 465),
		hint: 'Requires an app password generated in AOL Account Security.',
		helpUrl: 'https://login.aol.com/account/security',
		helpLabel: 'AOL Account Security',
		appPassword: true
	},
	{
		id: 'custom',
		label: 'Custom server',
		domains: [],
		imap: tls('', 993),
		smtp: tls('', 465),
		hint: 'Enter your provider’s IMAP and SMTP server details under advanced settings. Proton Mail users can point this at Proton Bridge (127.0.0.1) only when Mailyr runs on the same machine.',
		appPassword: false
	}
];

export function getPreset(id: string): ImapPreset {
	return IMAP_PRESETS.find((p) => p.id === id) ?? IMAP_PRESETS[IMAP_PRESETS.length - 1];
}

/** Picks a preset id from an email's domain; 'custom' when nothing matches. */
export function guessPreset(email: string): string {
	const domain = email.trim().toLowerCase().split('@')[1] ?? '';
	if (!domain) return 'custom';
	return IMAP_PRESETS.find((p) => p.domains.includes(domain))?.id ?? 'custom';
}
