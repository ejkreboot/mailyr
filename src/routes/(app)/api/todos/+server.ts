import { error, json } from '@sveltejs/kit';
import { addTodo, completeTodo, reorderTodos, TODO_MAX_LENGTH, TODO_REORDER_MAX } from '#lib/server/todos.ts';
import type { RequestHandler } from './$types';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function body(request: Request): Promise<Record<string, unknown>> {
	const data = await request.json().catch(() => null);
	if (!data || typeof data !== 'object') error(400, 'Expected JSON body');
	return data;
}

function uuid(raw: unknown): string {
	if (typeof raw !== 'string' || !UUID.test(raw)) error(400, 'Invalid id');
	return raw;
}

/** POST { title } — add a to-do at the top. Returns the new to-do. */
export const POST: RequestHandler = async ({ request, locals }) => {
	const raw = (await body(request)).title;
	const title = typeof raw === 'string' ? raw.trim().slice(0, TODO_MAX_LENGTH) : '';
	if (!title) error(400, 'A to-do needs some text.');
	return json(await addTodo(locals.supabase, title));
};

/** PUT { ids } — save the order, first to last. */
export const PUT: RequestHandler = async ({ request, locals }) => {
	const ids = (await body(request)).ids;
	if (!Array.isArray(ids) || ids.length > TODO_REORDER_MAX) error(400, 'Provide ids');
	await reorderTodos(locals.supabase, ids.map(uuid));
	return json({ ok: true });
};

/** DELETE { id } — check a to-do off. */
export const DELETE: RequestHandler = async ({ request, locals }) => {
	await completeTodo(locals.supabase, uuid((await body(request)).id));
	return json({ ok: true });
};
