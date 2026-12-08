import type { SupabaseClient } from '@supabase/supabase-js';
import type { Todo } from '#lib/types.ts';
import { check } from './db-error.ts';

export const TODO_MAX_LENGTH = 500;
/** Most ids accepted by one reorder. */
export const TODO_REORDER_MAX = 1000;

export async function listTodos(sb: SupabaseClient): Promise<Todo[]> {
	const { data, error } = await sb.from('todos').select('id, title').order('position').order('created_at');
	check(error, 'Loading to-dos');
	return (data ?? []) as Todo[];
}

/** Adds a to-do at the top of the list. */
export async function addTodo(sb: SupabaseClient, title: string): Promise<Todo> {
	const { data: first, error: firstErr } = await sb.from('todos').select('position').order('position').limit(1).maybeSingle();
	check(firstErr, 'Adding to-do');
	const position = first ? first.position - 1 : 0;
	const { data, error } = await sb.from('todos').insert({ title, position }).select('id, title').single();
	check(error, 'Adding to-do');
	return data as Todo;
}

/** Checking a to-do off removes it. */
export async function completeTodo(sb: SupabaseClient, id: string) {
	const { error } = await sb.from('todos').delete().eq('id', id);
	check(error, 'Completing to-do');
}

/** Saves the list order: `ids` first to last. */
export async function reorderTodos(sb: SupabaseClient, ids: string[]) {
	const { error } = await sb.rpc('reorder_todos', { ids });
	check(error, 'Reordering to-dos');
}
