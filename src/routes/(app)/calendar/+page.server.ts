import { fail } from '@sveltejs/kit';
import {
	CALENDAR_COLORS,
	CalendarInputError,
	createEvent,
	deleteEvent,
	getCalendar,
	IMPORT_MAX_BYTES,
	importIcs,
	listCalendars,
	listEvents,
	parseEventForm,
	removeCalendar,
	subscribeCalendar,
	syncCalendar,
	updateCalendar,
	updateEvent
} from '#lib/server/calendar.ts';
import { listTodos } from '#lib/server/todos.ts';
import type { Actions, PageServerLoad } from './$types';

const DAY_MS = 86_400_000;

/** `?m=YYYY-MM`; defaults to the current month. */
function parseMonth(param: string | null): { year: number; month: number } {
	const m = /^(\d{4})-(\d{2})$/.exec(param ?? '');
	if (m && +m[2] >= 1 && +m[2] <= 12) return { year: +m[1], month: +m[2] };
	const now = new Date();
	return { year: now.getFullYear(), month: now.getMonth() + 1 };
}

export const load: PageServerLoad = async ({ locals, url, depends }) => {
	depends('app:calendar');
	const { year, month } = parseMonth(url.searchParams.get('m'));
	// The grid shows up to six weeks around the month; pad by a day on each side for time zones.
	const from = new Date(Date.UTC(year, month - 1, 1) - 8 * DAY_MS);
	const to = new Date(Date.UTC(year, month, 1) + 15 * DAY_MS);

	const [calendars, events, todos] = await Promise.all([
		listCalendars(locals.supabase),
		listEvents(locals.supabase, from, to),
		listTodos(locals.supabase)
	]);
	return { year, month, calendars, events, todos, colors: CALENDAR_COLORS };
};

/** Runs an action body, turning input problems into a 400 the page can show. */
async function attempt<T>(fn: () => Promise<T>) {
	try {
		return await fn();
	} catch (e) {
		if (e instanceof CalendarInputError) return fail(400, { message: e.message });
		throw e;
	}
}

const id = (form: FormData) => String(form.get('id') ?? '');

export const actions: Actions = {
	saveEvent: async ({ request, locals }) => {
		const form = await request.formData();
		return attempt(async () => {
			const input = parseEventForm(form);
			const event = id(form) ? await updateEvent(locals.supabase, id(form), input) : await createEvent(locals.supabase, input);
			return { saved: event.id };
		});
	},
	deleteEvent: async ({ request, locals }) => {
		const form = await request.formData();
		return attempt(async () => {
			await deleteEvent(locals.supabase, id(form));
			return { deleted: true };
		});
	},
	subscribe: async ({ request, locals }) => {
		const form = await request.formData();
		return attempt(async () => {
			const { calendar, count } = await subscribeCalendar(locals.supabase, {
				url: String(form.get('url') ?? ''),
				name: String(form.get('name') ?? ''),
				color: String(form.get('color') ?? '') || undefined
			});
			return { subscribed: { name: calendar.name, count } };
		});
	},
	importIcs: async ({ request, locals }) => {
		const form = await request.formData();
		const files = form.getAll('file').filter((f): f is File => f instanceof File && f.size > 0);
		if (!files.length) return fail(400, { message: 'Choose an .ics file to import.' });
		if (files.reduce((n, f) => n + f.size, 0) > IMPORT_MAX_BYTES) return fail(413, { message: 'Files larger than 4 MB can’t be imported.' });
		return attempt(async () => {
			const texts = await Promise.all(files.map(async (f) => ({ name: f.name || 'File', text: await f.text() })));
			return { imported: await importIcs(locals.supabase, texts) };
		});
	},
	refreshCalendar: async ({ request, locals }) => {
		const calendar = await getCalendar(locals.supabase, id(await request.formData()));
		const result = await syncCalendar(locals.supabase, calendar);
		if (result.error) return fail(502, { message: `${calendar.name}: ${result.error}` });
		return { refreshed: { name: calendar.name, count: result.count } };
	},
	updateCalendar: async ({ request, locals }) => {
		const form = await request.formData();
		return attempt(async () => {
			await updateCalendar(locals.supabase, id(form), {
				name: String(form.get('name') ?? ''),
				color: String(form.get('color') ?? '')
			});
			return { updated: true };
		});
	},
	removeCalendar: async ({ request, locals }) => {
		const form = await request.formData();
		return attempt(async () => {
			await removeCalendar(locals.supabase, id(form));
			return { removed: true };
		});
	}
};
