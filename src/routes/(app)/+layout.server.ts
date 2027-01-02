import { listAccounts } from '#lib/server/accounts.ts';
import { COLLAPSED_COOKIE, SYSTEMS, type SystemId } from '#lib/systems.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals, cookies, depends }) => {
	depends('app:mail');
	const accounts = await listAccounts(locals.supabase);

	const unread = await Promise.all(
		accounts.map(async (a) => {
			const { count } = await locals.supabase
				.from('messages')
				.select('id', { count: 'exact', head: true })
				.eq('account_id', a.id)
				.eq('folder', 'inbox')
				.eq('is_read', false);
			return [a.id, count ?? 0] as const;
		})
	);

	const saved = cookies.get(COLLAPSED_COOKIE)?.split('.') ?? [];

	return {
		collapsed: (Object.keys(SYSTEMS) as SystemId[]).filter((id) => saved.includes(id)),
		user: { id: locals.user!.id, email: locals.user!.email ?? null },
		accounts: accounts.map(({ sync_state: _s, ...a }) => a),
		unread: Object.fromEntries(unread) as Record<string, number>
	};
};
