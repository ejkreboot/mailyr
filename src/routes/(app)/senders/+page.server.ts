import { fail } from '@sveltejs/kit';
import { applyActionToSender } from '#lib/server/mail.ts';
import type { SenderSummary } from '#lib/types.ts';
import type { Actions, PageServerLoad } from './$types';
import { check } from '#lib/server/db-error.ts';

const PAGE_SIZE = 50;
const FILTERS = ['all', 'lists', 'unread', 'blocked', 'unsubscribed'] as const;
const SORTS = ['volume', 'unread', 'recent', 'name'] as const;

/** Escape a user string for use inside a PostgREST .or() ilike pattern. */
function escapeLike(s: string) {
	return s
		.replace(/[\\%_]/g, (c) => '\\' + c)
		.replace(/[,()"]/g, ' ')
		.trim();
}

export const load: PageServerLoad = async ({ locals, url, depends }) => {
	depends('app:mail');
	const sb = locals.supabase;
	const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
	const filterParam = url.searchParams.get('filter') ?? 'all';
	const sortParam = url.searchParams.get('sort') ?? 'volume';
	const filter = (FILTERS as readonly string[]).includes(filterParam) ? filterParam : 'all';
	const sort = (SORTS as readonly string[]).includes(sortParam) ? sortParam : 'volume';
	const page = Math.max(1, Number(url.searchParams.get('page')) || 1);

	let query = sb.from('sender_summary').select('*', { count: 'exact' });
	const like = escapeLike(q);
	if (like) {
		const p = `%${like}%`;
		query = query.or(`from_address.ilike.${p},from_name.ilike.${p},from_domain.ilike.${p}`);
	}
	if (filter === 'lists') query = query.or('is_mailing_list.eq.true,can_unsubscribe.eq.true');
	else if (filter === 'unread') query = query.gt('unread_count', 0);
	else if (filter === 'blocked') query = query.eq('rule', 'block');
	else if (filter === 'unsubscribed') query = query.in('unsubscribe_status', ['success', 'manual']);

	if (sort === 'volume') query = query.order('message_count', { ascending: false });
	else if (sort === 'unread') query = query.order('unread_count', { ascending: false }).order('message_count', { ascending: false });
	else if (sort === 'recent') query = query.order('last_sent_at', { ascending: false });
	else query = query.order('from_address', { ascending: true });
	query = query.order('from_address', { ascending: true }).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

	const head = { count: 'exact' as const, head: true };
	const [list, sendersAll, listsAll, unreadAll, totals] = await Promise.all([
		query,
		sb.from('sender_summary').select('*', head),
		sb.from('sender_summary').select('*', head).or('is_mailing_list.eq.true,can_unsubscribe.eq.true'),
		sb.from('messages').select('id', head).eq('is_read', false).in('folder', ['inbox', 'archive', 'spam']),
		sb.from('messages').select('id', head).in('folder', ['inbox', 'archive', 'spam'])
	]);

	return {
		senders: (list.data ?? []) as SenderSummary[],
		total: list.count ?? 0,
		page,
		pageSize: PAGE_SIZE,
		q,
		filter,
		sort,
		loadError: list.error?.message ?? null,
		stats: {
			senders: sendersAll.count ?? 0,
			messages: totals.count ?? 0,
			lists: listsAll.count ?? 0,
			unread: unreadAll.count ?? 0
		}
	};
};

async function setRule(
	supabase: App.Locals['supabase'],
	userId: string,
	sender: string,
	block: boolean
) {
	if (block) {
		const { error } = await supabase
			.from('sender_rules')
			.upsert({ user_id: userId, from_address: sender, action: 'block' }, { onConflict: 'user_id,from_address' });
		check(error);
		return (await applyActionToSender(supabase, sender, { type: 'move', to: 'trash' })).count;
	}
	const { error } = await supabase.from('sender_rules').delete().eq('from_address', sender);
	check(error);
	return 0;
}

export const actions: Actions = {
	/** Block one or more senders (form field "sender", repeatable): future mail is trashed, existing mail moved to trash. */
	block: async ({ request, locals }) => {
		if (!locals.user) return fail(401, { message: 'Not signed in' });
		const senders = (await request.formData()).getAll('sender').map((s) => String(s).toLowerCase()).filter(Boolean);
		if (!senders.length) return fail(400, { message: 'No sender given' });
		try {
			let moved = 0;
			for (const s of senders) moved += await setRule(locals.supabase, locals.user.id, s, true);
			return { ok: true, message: `Blocked ${senders.length} sender${senders.length === 1 ? '' : 's'}; ${moved} message${moved === 1 ? '' : 's'} moved to trash.` };
		} catch (e) {
			return fail(500, { message: e instanceof Error ? e.message : 'Could not block sender' });
		}
	},
	unblock: async ({ request, locals }) => {
		if (!locals.user) return fail(401, { message: 'Not signed in' });
		const sender = String((await request.formData()).get('sender') ?? '').toLowerCase();
		if (!sender) return fail(400, { message: 'No sender given' });
		try {
			await setRule(locals.supabase, locals.user.id, sender, false);
			return { ok: true, message: `Unblocked ${sender}.` };
		} catch (e) {
			return fail(500, { message: e instanceof Error ? e.message : 'Could not unblock sender' });
		}
	}
};
