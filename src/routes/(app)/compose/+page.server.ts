import { fail, redirect } from '@sveltejs/kit';
import { htmlToText } from '#lib/components/mail/email.ts';
import { formatAddresses, longDate, parseAddressList, senderLabel } from '#lib/format.ts';
import { getAccount, listAccounts } from '#lib/server/accounts.ts';
import { getMessage, getMessageBody, sendMessage } from '#lib/server/mail.ts';
import { syncAccount } from '#lib/server/sync.ts';
import type { Address, MessageRow } from '#lib/types.ts';
import type { Actions, PageServerLoad } from './$types';

const ADDRESS_RE = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;

function withPrefix(prefix: 'Re' | 'Fwd', subject: string | null) {
	const s = (subject ?? '').trim();
	const re = prefix === 'Re' ? /^re:\s*/i : /^(fwd?|fw):\s*/i;
	return re.test(s) ? s : `${prefix}: ${s}`.trim();
}

function quoteBlock(m: MessageRow, text: string) {
	const quoted = text
		.split('\n')
		.map((l) => `> ${l}`.trimEnd())
		.join('\n');
	return `\n\nOn ${longDate(m.sent_at)}, ${senderLabel(m.from_name, m.from_address)} <${m.from_address}> wrote:\n${quoted}\n`;
}

export const load: PageServerLoad = async ({ url, locals }) => {
	const accounts = (await listAccounts(locals.supabase)).map((a) => ({
		id: a.id,
		email: a.email,
		display_name: a.display_name,
		color: a.color
	}));

	const replyId = url.searchParams.get('reply');
	const replyAllId = url.searchParams.get('replyAll');
	const forwardId = url.searchParams.get('forward');
	const sourceId = replyId || replyAllId || forwardId;

	const draft = {
		accountId: accounts[0]?.id ?? '',
		to: url.searchParams.get('to') ?? '',
		cc: '',
		bcc: '',
		subject: '',
		text: '',
		inReplyTo: '',
		references: ''
	};
	let mode: 'new' | 'reply' | 'replyAll' | 'forward' = 'new';

	if (sourceId) {
		const m = await getMessage(locals.supabase, sourceId);
		const account = accounts.find((a) => a.id === m.account_id);
		if (account) draft.accountId = account.id;

		const body = await getMessageBody(locals.supabase, m).catch(() => null);
		const original = body?.text?.trim() || (body?.html ? htmlToText(body.html) : '') || m.snippet || '';

		if (forwardId && !replyId && !replyAllId) {
			mode = 'forward';
			draft.subject = withPrefix('Fwd', m.subject);
			draft.text =
				`\n\n---------- Forwarded message ----------\nFrom: ${m.from_name ? `${m.from_name} <${m.from_address}>` : m.from_address}\n` +
				`Date: ${longDate(m.sent_at)}\nSubject: ${m.subject ?? ''}\nTo: ${formatAddresses(m.to_addresses)}\n\n${original}\n`;
		} else {
			mode = replyAllId && !replyId ? 'replyAll' : 'reply';
			draft.subject = withPrefix('Re', m.subject);
			draft.text = quoteBlock(m, original);
			const sender: Address = { name: m.from_name, address: m.from_address };
			// Replying to a message we sent: answer its recipients instead.
			const replyTo = m.folder === 'sent' ? (m.to_addresses ?? []) : [sender];
			draft.to = formatAddresses(replyTo);
			if (mode === 'replyAll') {
				const own = new Set(accounts.map((a) => a.email.toLowerCase()));
				const seen = new Set(replyTo.map((a) => a.address.toLowerCase()));
				const others = [...(m.to_addresses ?? []), ...(m.cc_addresses ?? [])].filter((a) => {
					const k = a.address.toLowerCase();
					if (own.has(k) || seen.has(k)) return false;
					seen.add(k);
					return true;
				});
				draft.cc = formatAddresses(others);
			}
			draft.inReplyTo = m.message_id_header ?? '';
			draft.references = m.message_id_header ?? '';
		}
	}

	return { accounts, draft, mode };
};

export const actions: Actions = {
	send: async ({ request, locals }) => {
		const f = await request.formData();
		const str = (k: string) => String(f.get(k) ?? '');
		const values = {
			accountId: str('accountId'),
			to: str('to'),
			cc: str('cc'),
			bcc: str('bcc'),
			subject: str('subject'),
			text: str('text'),
			inReplyTo: str('inReplyTo'),
			references: str('references')
		};

		const to = parseAddressList(values.to);
		const cc = parseAddressList(values.cc);
		const bcc = parseAddressList(values.bcc);
		if (!values.accountId) return fail(400, { message: 'Choose an account to send from.', values });
		if (to.length + cc.length + bcc.length === 0) return fail(400, { message: 'Add at least one recipient.', values });
		const bad = [...to, ...cc, ...bcc].find((a) => !ADDRESS_RE.test(a.address));
		if (bad) return fail(400, { message: `“${bad.address}” doesn’t look like a valid email address.`, values });

		try {
			await sendMessage(locals.supabase, values.accountId, {
				to,
				cc,
				bcc,
				subject: values.subject,
				text: values.text,
				inReplyTo: values.inReplyTo || null,
				references: values.references || null
			});
		} catch (e) {
			return fail(500, { message: e instanceof Error ? e.message : 'Sending failed.', values });
		}

		// Best effort: pull the sent message into the cache. Never fail the send over it.
		try {
			const account = await getAccount(locals.supabase, values.accountId);
			syncAccount(locals.supabase, account).catch(() => {});
		} catch {
			/* ignore */
		}

		redirect(303, `/mail/sent?account=${encodeURIComponent(values.accountId)}`);
	}
};
