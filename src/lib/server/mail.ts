// Message operations: apply actions remotely, then mirror them in the cache.
import type { SupabaseClient } from '@supabase/supabase-js';
import { error } from '@sveltejs/kit';
import type { Folder, MailAccount, MessageAction, MessageRow } from '#lib/types.ts';
import { getAccount, listAccounts, withProvider } from './accounts.ts';
import type { OutgoingMessage, ProviderMessageBody } from './providers/types.ts';
import { check } from './db-error.ts';

type Ref = Pick<MessageRow, 'id' | 'provider_message_id'>;
type AccountRef = Ref & Pick<MessageRow, 'account_id'>;

/** PostgREST filters travel in the URL; keep `in (...)` lists short. */
const IN_CHUNK = 150;

export function chunks<T>(items: T[], size = IN_CHUNK): T[][] {
	const out: T[][] = [];
	for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
	return out;
}

export async function moveMessagesForAccount(
	supabase: SupabaseClient,
	account: MailAccount,
	refs: Ref[],
	to: Folder
) {
	const idMap = await withProvider(account, (p) => p.move(refs.map((r) => r.provider_message_id), to));

	const unchanged: string[] = [];
	const renamed: { id: string; next: string }[] = [];
	const unknown: string[] = [];
	for (const r of refs) {
		const next = idMap.has(r.provider_message_id) ? idMap.get(r.provider_message_id) : r.provider_message_id;
		if (next == null) unknown.push(r.id);
		else if (next === r.provider_message_id) unchanged.push(r.id);
		else renamed.push({ id: r.id, next });
	}

	for (const ids of chunks(unchanged)) {
		await supabase.from('messages').update({ folder: to }).in('id', ids);
	}
	for (const group of chunks(renamed, 20)) {
		await Promise.all(
			group.map((r) => supabase.from('messages').update({ folder: to, provider_message_id: r.next }).eq('id', r.id))
		);
	}
	// New remote id unknown: drop the stale cache row; the next sync brings it back under its new id.
	for (const ids of chunks(unknown)) {
		await supabase.from('messages').delete().in('id', ids);
	}
}

async function groupByAccount(supabase: SupabaseClient, rows: AccountRef[]) {
	const accounts = new Map((await listAccounts(supabase)).map((a) => [a.id, a]));
	const groups = new Map<string, { account: MailAccount; refs: Ref[] }>();
	for (const row of rows) {
		const account = accounts.get(row.account_id);
		if (!account) continue;
		const g = groups.get(account.id) ?? { account, refs: [] };
		g.refs.push(row);
		groups.set(account.id, g);
	}
	return [...groups.values()];
}

async function applyToRows(supabase: SupabaseClient, rows: AccountRef[], action: MessageAction) {
	if (!rows.length) return { count: 0 };
	const groups = await groupByAccount(supabase, rows);
	await Promise.all(
		groups.map(async ({ account, refs }) => {
			if (action.type === 'move') {
				await moveMessagesForAccount(supabase, account, refs, action.to);
				return;
			}
			const flags = action.type === 'read' ? { read: action.value } : { starred: action.value };
			await withProvider(account, (p) => p.setFlags(refs.map((r) => r.provider_message_id), flags));
			const column = action.type === 'read' ? 'is_read' : 'is_starred';
			for (const ids of chunks(refs.map((r) => r.id))) {
				await supabase.from('messages').update({ [column]: action.value }).in('id', ids);
			}
		})
	);
	return { count: groups.reduce((n, g) => n + g.refs.length, 0) };
}

/** Apply one action to a set of cached message ids (any mix of accounts). */
export async function applyAction(supabase: SupabaseClient, ids: string[], action: MessageAction) {
	const rows: AccountRef[] = [];
	for (const part of chunks(ids)) {
		const { data, error: err } = await supabase
			.from('messages')
			.select('id, account_id, provider_message_id')
			.in('id', part);
		check(err);
		rows.push(...(data ?? []));
	}
	return applyToRows(supabase, rows, action);
}

/** Apply an action to every cached message from a sender (inbox, archive and spam). */
export async function applyActionToSender(supabase: SupabaseClient, fromAddress: string, action: MessageAction) {
	let query = supabase
		.from('messages')
		.select('id, account_id, provider_message_id')
		.eq('from_address', fromAddress.toLowerCase())
		.in('folder', ['inbox', 'archive', 'spam']);
	// Moving to a folder: skip mail already there.
	if (action.type === 'move') query = query.neq('folder', action.to);
	const { data, error: err } = await query.limit(5000);
	check(err);
	return applyToRows(supabase, data ?? [], action);
}

export async function getMessage(supabase: SupabaseClient, id: string): Promise<MessageRow> {
	const { data, error: err } = await supabase.from('messages').select('*').eq('id', id).maybeSingle();
	check(err);
	if (!data) error(404, 'Message not found');
	return data as MessageRow;
}

/** Fetches the full body live from the provider and marks the message read. */
export async function getMessageBody(
	supabase: SupabaseClient,
	message: MessageRow
): Promise<ProviderMessageBody> {
	const account = await getAccount(supabase, message.account_id);
	return withProvider(account, async (p) => {
		const body = await p.getMessage(message.provider_message_id);
		if (!message.is_read) {
			await p.setFlags([message.provider_message_id], { read: true }).catch(() => {});
			await supabase.from('messages').update({ is_read: true }).eq('id', message.id);
		}
		return body;
	});
}

export async function sendMessage(
	supabase: SupabaseClient,
	accountId: string,
	message: Omit<OutgoingMessage, 'from'>
) {
	const account = await getAccount(supabase, accountId);
	await withProvider(account, (p) =>
		p.send({ ...message, from: { name: account.display_name, address: account.email } })
	);
}
