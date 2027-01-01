import { fail } from '@sveltejs/kit';
import { applyActionToSender } from '#lib/server/mail.ts';
import type { MessageRow, SenderSummary } from '#lib/types.ts';
import type { Actions, PageServerLoad } from './$types';
import { check } from '#lib/server/db-error.ts';

const PAGE_SIZE = 50;

export const load: PageServerLoad = async ({ locals, params, url, depends }) => {
	depends('app:mail');
	const sb = locals.supabase;
	// Route params arrive decoded; decoding again would turn one sender's address into another's.
	const address = params.address.trim().toLowerCase();
	const includeTrash = url.searchParams.get('trash') === '1';
	const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
	const folders = includeTrash ? ['inbox', 'archive', 'spam', 'trash'] : ['inbox', 'archive', 'spam'];

	const [summary, messages, requests, rule, accounts] = await Promise.all([
		sb.from('sender_summary').select('*').eq('from_address', address).maybeSingle(),
		sb
			.from('messages')
			.select('*', { count: 'exact' })
			.eq('from_address', address)
			.in('folder', folders)
			.order('sent_at', { ascending: false })
			.range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
		sb
			.from('unsubscribe_requests')
			.select('*')
			.eq('from_address', address)
			.order('created_at', { ascending: false })
			.limit(20),
		sb.from('sender_rules').select('*').eq('from_address', address).maybeSingle(),
		sb.from('mail_accounts').select('id, email, color')
	]);

	let trashCount = 0;
	if (!includeTrash) {
		const { count } = await sb
			.from('messages')
			.select('id', { count: 'exact', head: true })
			.eq('from_address', address)
			.eq('folder', 'trash');
		trashCount = count ?? 0;
	}

	return {
		address,
		summary: (summary.data ?? null) as SenderSummary | null,
		messages: (messages.data ?? []) as MessageRow[],
		total: messages.count ?? 0,
		page,
		pageSize: PAGE_SIZE,
		includeTrash,
		trashCount,
		requests: (requests.data ?? []) as {
			id: string;
			method: 'one-click' | 'mailto' | 'http';
			target: string;
			status: 'pending' | 'success' | 'failed' | 'manual';
			error: string | null;
			created_at: string;
		}[],
		rule: (rule.data?.action ?? null) as 'block' | 'allow' | null,
		accounts: (accounts.data ?? []) as { id: string; email: string; color: string }[]
	};
};

export const actions: Actions = {
	block: async ({ locals, params }) => {
		if (!locals.user) return fail(401, { message: 'Not signed in' });
		const sender = params.address.trim().toLowerCase();
		try {
			const { error } = await locals.supabase
				.from('sender_rules')
				.upsert({ user_id: locals.user.id, from_address: sender, action: 'block' }, { onConflict: 'user_id,from_address' });
			check(error);
			const { count } = await applyActionToSender(locals.supabase, sender, { type: 'move', to: 'trash' });
			return { ok: true, message: `Blocked. ${count} message${count === 1 ? '' : 's'} moved to trash; future mail goes straight to trash.` };
		} catch (e) {
			return fail(500, { message: e instanceof Error ? e.message : 'Could not block sender' });
		}
	},
	unblock: async ({ locals, params }) => {
		if (!locals.user) return fail(401, { message: 'Not signed in' });
		const sender = params.address.trim().toLowerCase();
		const { error } = await locals.supabase.from('sender_rules').delete().eq('from_address', sender);
		if (error) return fail(500, { message: error.message });
		return { ok: true, message: 'Unblocked. Future mail will arrive normally.' };
	}
};
