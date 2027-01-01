import { fail, redirect } from '@sveltejs/kit';
import { saveAccount } from '#lib/server/accounts.ts';
import { BlockedHostError, IMAP_PORTS, SMTP_PORTS } from '#lib/server/net.ts';
import { createImapProvider } from '#lib/server/providers/imap.ts';
import { MailError } from '#lib/server/providers/imap/helpers.ts';
import type { ImapCredentials } from '#lib/server/providers/types.ts';
import { getPreset, guessPreset } from '#lib/imap-presets.ts';
import type { Actions } from './$types';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function str(data: FormData, key: string): string {
	return String(data.get(key) ?? '').trim();
}

function endpoint(data: FormData, prefix: 'imap' | 'smtp') {
	return {
		host: str(data, `${prefix}Host`),
		port: Number(str(data, `${prefix}Port`)),
		secure: str(data, `${prefix}Security`) !== 'starttls',
		user: str(data, `${prefix}User`)
	};
}

export const actions: Actions = {
	default: async ({ request, locals }) => {
		const data = await request.formData();
		const email = str(data, 'email').toLowerCase();
		const displayName = str(data, 'displayName');
		const password = String(data.get('password') ?? '');
		const smtpPassRaw = String(data.get('smtpPass') ?? '');
		const presetId = str(data, 'preset') || guessPreset(email);
		const preset = getPreset(presetId);

		const imap = endpoint(data, 'imap');
		const smtp = endpoint(data, 'smtp');
		// Never echoed back: passwords are not part of `values`.
		const values = {
			email,
			displayName,
			preset: preset.id,
			imapHost: imap.host,
			imapPort: str(data, 'imapPort'),
			imapSecurity: imap.secure ? 'tls' : 'starttls',
			imapUser: imap.user,
			smtpHost: smtp.host,
			smtpPort: str(data, 'smtpPort'),
			smtpSecurity: smtp.secure ? 'tls' : 'starttls',
			smtpUser: smtp.user
		};
		const bad = (message: string) => fail(400, { message, values });

		if (!EMAIL_RE.test(email)) return bad('Enter a valid email address.');
		if (!password) return bad('Enter your password.');
		if (!imap.host) return bad('Enter the IMAP server host under advanced settings.');
		if (!smtp.host) return bad('Enter the SMTP server host under advanced settings.');
		for (const [label, port, allowed] of [['IMAP', imap.port, IMAP_PORTS], ['SMTP', smtp.port, SMTP_PORTS]] as const) {
			if (!allowed.includes(port)) return bad(`The ${label} port must be one of ${allowed.join(', ')}.`);
		}

		const credentials: ImapCredentials = {
			kind: 'imap',
			imap: { ...imap, user: imap.user || email, pass: password },
			smtp: {
				...smtp,
				user: smtp.user || imap.user || email,
				pass: smtpPassRaw || password
			}
		};

		const provider = createImapProvider(credentials, { accountEmail: email });
		try {
			await provider.testConnection();
		} catch (err) {
			const known = err instanceof MailError || err instanceof BlockedHostError;
			return bad(known ? err.message : 'Could not connect to the mail server.');
		} finally {
			await provider.close();
		}

		await saveAccount(locals.supabase, { provider: 'imap', email, displayName: displayName || null }, credentials);
		redirect(303, `/accounts?connected=${encodeURIComponent(email)}`);
	}
};
