import { error } from '@sveltejs/kit';
import { FOLDERS, type Folder, type MessageRow } from '#lib/types.ts';
import type { PageServerLoad } from './$types';

const PAGE_SIZE = 50;

/**
 * Escape a user string for a PostgREST `.or()` ilike filter whose value is double-quoted.
 * 1) LIKE-escape wildcards with backslash; 2) double every backslash for PostgREST's quoted
 * string syntax; 3) neutralise characters that could break out of the quoted value.
 */
function escapeLike(input: string): string {
	return input
		.replace(/[\\%_]/g, (c) => '\\' + c)
		.replace(/\\/g, '\\\\')
		.replace(/[,()"]/g, ' ')
		.trim();
}

export const load: PageServerLoad = async ({ params, url, locals, depends }) => {
	depends('app:mail');
	if (!FOLDERS.includes(params.folder as Folder)) error(404, 'Unknown folder');
	const folder = params.folder as Folder;

	const accountId = url.searchParams.get('account') || null;
	const q = (url.searchParams.get('q') ?? '').trim().slice(0, 200);
	const page = Math.max(1, Number.parseInt(url.searchParams.get('page') ?? '1', 10) || 1);
	const from = (page - 1) * PAGE_SIZE;

	let query = locals.supabase
		.from('messages')
		.select('*', { count: 'exact' })
		.eq('folder', folder)
		.order('sent_at', { ascending: false })
		.range(from, from + PAGE_SIZE - 1);
	if (accountId) query = query.eq('account_id', accountId);

	const term = escapeLike(q);
	if (term) {
		const pattern = `%${term}%`;
		query = query.or(
			['subject', 'from_name', 'from_address', 'snippet'].map((c) => `${c}.ilike."${pattern}"`).join(',')
		);
	}

	const { data, count, error: err } = await query;
	if (err) error(500, err.message);

	return {
		folder,
		accountId,
		q,
		page,
		pageSize: PAGE_SIZE,
		total: count ?? 0,
		messages: (data ?? []) as MessageRow[]
	};
};
