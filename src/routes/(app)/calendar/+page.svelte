<script lang="ts">
	import { invalidate } from '$app/navigation';
	import { onMount } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';
	import CalendarList from '#lib/components/calendar/CalendarList.svelte';
	import EventDialog from '#lib/components/calendar/EventDialog.svelte';
	import TodoList from '#lib/components/todos/TodoList.svelte';
	import { quoteOfTheDay } from '#lib/quotes.ts';
	import {
		eventDays,
		localDayKey,
		monthGrid,
		monthKey,
		monthTitle,
		shiftMonth,
		shortTime,
		weekdayNames,
		type EventDialogTarget
	} from '#lib/components/calendar/dates.ts';
	import type { CalendarEvent } from '#lib/types.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const HIDDEN_KEY = 'mailyr.calendar.hidden';
	const STALE_MS = 60 * 60_000;
	const MAX_CHIPS = 3;

	// Event placement and "today" depend on the browser's time zone, so they render after mount.
	let mounted = $state(false);
	let today = $state('');
	let hidden = $state<string[]>([]);
	let syncing = $state(false);
	let dialogTarget = $state<EventDialogTarget | null>(null);
	let dayList = $state<string | null>(null);
	let dayDialog: HTMLDialogElement;
	let calendarList: ReturnType<typeof CalendarList>;
	/** Nesting depth of dragenter/dragleave while files are dragged over the window. */
	let dragDepth = $state(0);

	const grid = $derived(monthGrid(data.year, data.month));
	const weekdays = weekdayNames();
	const prev = $derived(shiftMonth(data.year, data.month, -1));
	const next = $derived(shiftMonth(data.year, data.month, 1));
	const colorOf = $derived(new Map(data.calendars.map((c) => [c.id, c.color])));
	const quote = $derived(today ? quoteOfTheDay(today) : null);

	interface Placed {
		event: CalendarEvent;
		color: string;
		/** Continues from the previous day. */
		cont: boolean;
		/** Spans more than one day or is all-day: drawn as a bar. */
		bar: boolean;
	}

	const byDay = $derived.by(() => {
		const map = new Map<string, Placed[]>();
		if (!mounted) return map;
		for (const event of data.events) {
			if (hidden.includes(event.calendar_id)) continue;
			const days = eventDays(event);
			const bar = event.all_day || days.length > 1;
			days.forEach((key, i) => {
				const list = map.get(key) ?? map.set(key, []).get(key)!;
				list.push({ event, color: colorOf.get(event.calendar_id) ?? 'var(--focus)', cont: i > 0, bar });
			});
		}
		// Bars (all-day, multi-day) first, then by start time.
		for (const list of map.values())
			list.sort((a, b) => Number(b.bar) - Number(a.bar) || a.event.starts_at.localeCompare(b.event.starts_at));
		return map;
	});

	const dayListTitle = $derived(
		dayList
			? new Date(`${dayList}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' })
			: ''
	);

	onMount(() => {
		today = localDayKey(new Date());
		try {
			hidden = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '[]');
		} catch {
			hidden = [];
		}
		mounted = true;

		const stale = data.calendars.some(
			(c) => c.kind === 'ical' && (!c.last_synced_at || Date.now() - Date.parse(c.last_synced_at) > STALE_MS)
		);
		if (stale) refreshSubscriptions();
	});

	$effect(() => {
		if (mounted) localStorage.setItem(HIDDEN_KEY, JSON.stringify(hidden));
	});

	$effect(() => {
		if (dayList && !dayDialog.open) dayDialog.showModal();
		else if (!dayList && dayDialog?.open) dayDialog.close();
	});

	async function refreshSubscriptions() {
		syncing = true;
		try {
			await fetch('/api/calendar/sync', { method: 'POST' });
			await invalidate('app:calendar');
		} finally {
			syncing = false;
		}
	}

	function openEvent(event: CalendarEvent) {
		dayList = null;
		dialogTarget = { kind: 'event', event };
	}

	function newEvent(date: string) {
		dayList = null;
		dialogTarget = { kind: 'new', date };
	}

	const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;

	function onDragEnter(e: DragEvent) {
		if (!hasFiles(e)) return;
		e.preventDefault();
		dragDepth++;
	}

	function onDragOver(e: DragEvent) {
		if (!hasFiles(e)) return;
		e.preventDefault();
		e.dataTransfer!.dropEffect = 'copy';
	}

	function onDrop(e: DragEvent) {
		if (!hasFiles(e)) return;
		e.preventDefault();
		dragDepth = 0;
		if (e.dataTransfer?.files.length) calendarList.importFiles(e.dataTransfer.files);
	}

	const todayHref = $derived.by(() => {
		const d = new Date();
		return `?m=${monthKey(d.getFullYear(), d.getMonth() + 1)}`;
	});
</script>

<svelte:window
	ondragenter={onDragEnter}
	ondragover={onDragOver}
	ondragleave={(e) => hasFiles(e) && (dragDepth = Math.max(0, dragDepth - 1))}
	ondrop={onDrop}
/>

<svelte:head><title>{monthTitle(data.year, data.month)} · Calendar · Mailyr</title></svelte:head>

{#snippet chip(p: Placed)}
	<button
		class="chip"
		class:bar={p.bar}
		class:cont={p.cont}
		style="--cal: {p.color}"
		title="{p.event.title || '(no title)'}{p.event.location ? ` · ${p.event.location}` : ''}"
		onclick={() => openEvent(p.event)}
	>
		{#if !p.bar}<span class="dot"></span>{/if}
		{#if !p.event.all_day && !p.cont}<span class="time mono">{shortTime(p.event.starts_at)}</span>{/if}
		<span class="truncate">{p.event.title || '(no title)'}</span>
	</button>
{/snippet}

<div class="page calendar-page">
	<header class="page-header">
		<div class="stack" style="gap: var(--space-2)">
			<span class="eyebrow">Calendar</span>
			<h1 class="page-title">{monthTitle(data.year, data.month)}</h1>
		</div>
		{#if quote}
			<figure class="quote">
				<figcaption class="eyebrow">Quote of the day</figcaption>
				<blockquote>{quote.text}</blockquote>
				<cite class="muted">{quote.author}</cite>
			</figure>
		{/if}
		<div class="row nav">
			<a class="icon-btn" href="?m={monthKey(prev.year, prev.month)}" aria-label="Previous month" data-sveltekit-noscroll
				><Icon name="chevron_left" /></a
			>
			<a class="btn btn-sm" href={todayHref} data-sveltekit-noscroll>Today</a>
			<a class="icon-btn" href="?m={monthKey(next.year, next.month)}" aria-label="Next month" data-sveltekit-noscroll
				><Icon name="chevron_right" /></a
			>
			<button class="btn btn-primary" onclick={() => newEvent(today || grid.find((d) => d.inMonth)!.key)}>
				<Icon name="add" /> New event
			</button>
		</div>
	</header>

	<div class="layout">
		<section class="panel month" aria-label={monthTitle(data.year, data.month)}>
			<div class="weekdays">
				{#each weekdays as w}<div class="eyebrow weekday">{w}</div>{/each}
			</div>
			<div class="grid" style="--weeks: {grid.length / 7}">
				{#each grid as d (d.key)}
					{@const placed = byDay.get(d.key) ?? []}
					{@const overflow = placed.length > MAX_CHIPS ? placed.length - (MAX_CHIPS - 1) : 0}
					<div class="cell" class:out={!d.inMonth} class:today={d.key === today}>
						<button class="cell-hit" onclick={() => newEvent(d.key)} aria-label="New event on {d.key}"></button>
						<span class="day mono">{d.day}</span>
						<div class="chips">
							{#each overflow ? placed.slice(0, MAX_CHIPS - 1) : placed as p (p.event.id)}
								{@render chip(p)}
							{/each}
							{#if overflow}
								<button class="more" onclick={() => (dayList = d.key)}>+{overflow} more</button>
							{/if}
						</div>
					</div>
				{/each}
			</div>
		</section>

		<aside class="side">
			<CalendarList bind:this={calendarList} calendars={data.calendars} colors={data.colors} bind:hidden {syncing} />
			<div class="todo-slot">
				<TodoList todos={data.todos} />
			</div>
		</aside>

	</div>
</div>

<EventDialog bind:target={dialogTarget} calendars={data.calendars} />

{#if dragDepth > 0}
	<div class="drop-zone" aria-hidden="true">
		<div class="drop-target">
			<Icon name="upload_file" />
			<span class="eyebrow">Drop .ics to import</span>
		</div>
	</div>
{/if}

<dialog bind:this={dayDialog} class="panel day-dialog" onclose={() => (dayList = null)} aria-label={dayListTitle}>
	{#if dayList}
		<div class="panel-header">
			<h2 class="eyebrow">{dayListTitle}</h2>
			<button class="icon-btn" onclick={() => (dayList = null)} aria-label="Close"><Icon name="close" /></button>
		</div>
		<div class="day-list stack">
			{#each byDay.get(dayList) ?? [] as p (p.event.id)}{@render chip(p)}{/each}
			<button class="btn btn-sm" onclick={() => newEvent(dayList!)}><Icon name="add" /> New event</button>
		</div>
	{/if}
</dialog>

<style>
	.calendar-page {
		max-width: 1480px;
	}
	.nav {
		gap: var(--space-2);
	}
	.layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 280px;
		gap: var(--space-5);
	}
	.month {
		display: flex;
		flex-direction: column;
		overflow: hidden;
	}
	/* The to-do list fills the space under Calendars, so the side column ends level with the month. */
	.side {
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
		min-width: 0;
	}
	.todo-slot {
		flex: 1;
		/* Its contents don't stretch the row: the month sets the height, the list scrolls inside. */
		contain: size;
		min-height: 240px;
		display: flex;
		flex-direction: column;
	}
	.todo-slot > :global(.todos) {
		flex: 1;
	}
	/* Sits in the header between the title and the month nav, so it never falls below the fold. */
	.quote {
		flex: 1 1 320px;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-1);
		max-width: 68ch;
		margin: 0 auto;
		text-align: center;
	}
	.quote blockquote {
		margin: 0;
		font-size: var(--text-sm);
		font-weight: 300;
		line-height: 1.45;
		color: var(--text);
	}
	.quote blockquote::before {
		content: '“';
	}
	.quote blockquote::after {
		content: '”';
	}
	.quote cite {
		font-size: var(--text-xs);
		font-style: normal;
		letter-spacing: 0.04em;
	}
	.quote cite::before {
		content: '— ';
	}
	.weekdays,
	.grid {
		display: grid;
		grid-template-columns: repeat(7, minmax(0, 1fr));
	}
	.weekday {
		padding: var(--space-3) var(--space-3) var(--space-2);
		border-bottom: 1px solid var(--border);
	}
	.grid {
		flex: 1;
		grid-template-rows: repeat(var(--weeks), minmax(118px, 1fr));
	}
	.cell {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		min-width: 0;
		padding: var(--space-2) var(--space-1) var(--space-2);
		border-right: 1px solid var(--border);
		border-bottom: 1px solid var(--border);
	}
	.cell:nth-child(7n) {
		border-right: 0;
	}
	.grid > .cell:nth-last-child(-n + 7) {
		border-bottom: 0;
	}
	.cell.out {
		background: var(--bg-elevated);
	}
	.cell.out .day {
		color: var(--text-faint);
	}
	.cell-hit {
		position: absolute;
		inset: 0;
		border: 0;
		padding: 0;
		background: transparent;
		cursor: pointer;
		transition: background var(--transition);
	}
	.cell-hit:hover {
		background: var(--surface-hover);
	}
	.day {
		position: relative;
		pointer-events: none;
		align-self: flex-start;
		display: grid;
		place-items: center;
		min-width: 24px;
		height: 24px;
		margin-left: var(--space-1);
		border-radius: var(--radius-pill);
		font-size: var(--text-xs);
		color: var(--text-muted);
	}
	/* Today: the HAL eye. */
	.today .day {
		background: var(--accent);
		color: #fff;
		box-shadow: var(--accent-glow);
	}
	.chips {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
		pointer-events: none;
	}
	.chips > :global(*) {
		pointer-events: auto;
	}
	.chip {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		width: 100%;
		min-width: 0;
		height: 22px;
		padding: 0 var(--space-2) 0 var(--space-1);
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--text);
		font: inherit;
		font-size: var(--text-xs);
		text-align: left;
		cursor: pointer;
		transition: background var(--transition);
	}
	.chip:hover {
		background: var(--surface-2);
	}
	.chip.bar {
		padding-left: var(--space-2);
		background: color-mix(in srgb, var(--cal) 22%, transparent);
		box-shadow: inset 3px 0 0 var(--cal);
	}
	.chip.bar.cont {
		box-shadow: none;
		border-top-left-radius: 0;
		border-bottom-left-radius: 0;
	}
	.chip.bar:hover {
		background: color-mix(in srgb, var(--cal) 34%, transparent);
	}
	.dot {
		width: 7px;
		height: 7px;
		margin: 0 2px;
		flex: none;
		border-radius: 50%;
		background: var(--cal);
	}
	.time {
		flex: none;
		color: var(--text-muted);
		font-size: 0.68rem;
	}
	.more {
		align-self: flex-start;
		height: 20px;
		padding: 0 var(--space-2);
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--text-muted);
		font: inherit;
		font-size: var(--text-xs);
		cursor: pointer;
	}
	.more:hover {
		background: var(--surface-2);
		color: var(--text);
	}
	.day-dialog {
		width: min(360px, calc(100vw - 2 * var(--space-4)));
		padding: 0;
		color: var(--text);
		box-shadow: var(--shadow);
	}
	.day-dialog::backdrop {
		background: rgb(0 0 0 / 0.55);
	}
	.day-list {
		gap: 2px;
		padding: var(--space-3);
	}
	.day-list .btn {
		margin-top: var(--space-2);
	}

	.drop-zone {
		position: fixed;
		inset: 0;
		z-index: 100;
		display: grid;
		place-items: center;
		padding: var(--space-5);
		background: rgb(0 0 0 / 0.55);
		pointer-events: none;
	}
	.drop-target {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: var(--space-3);
		width: 100%;
		height: 100%;
		border: 2px dashed var(--accent);
		border-radius: var(--radius-lg);
		box-shadow: inset 0 0 60px var(--accent-soft);
		color: var(--accent);
		font-size: 2.5rem;
	}
	.drop-target .eyebrow {
		color: var(--accent);
	}

	@media (max-width: 1100px) {
		.layout {
			grid-template-columns: 1fr;
		}
		.todo-slot {
			contain: none;
			min-height: 0;
			max-height: 480px;
		}
	}
	@media (max-width: 640px) {
		.calendar-page {
			padding-inline: var(--space-2);
		}
		.grid {
			grid-template-rows: repeat(var(--weeks), minmax(76px, 1fr));
		}
		.time {
			display: none;
		}
		.chip {
			height: 18px;
			padding-inline: 2px;
		}
	}
</style>
