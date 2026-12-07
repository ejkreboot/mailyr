<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import type { CalendarEvent, CalendarRow } from '#lib/types.ts';
	import { addDays, allDayInputs, describeRange, fromLocalInputs, toLocalInputs, type EventDialogTarget } from './dates.ts';

	let { target = $bindable(), calendars }: { target: EventDialogTarget | null; calendars: CalendarRow[] } = $props();

	let dialog: HTMLDialogElement;
	let busy = $state(false);
	let errorMessage = $state<string | null>(null);

	// Editor state (local wall-clock values).
	let title = $state('');
	let location = $state('');
	let description = $state('');
	let allDay = $state(false);
	let startDate = $state('');
	let startTime = $state('');
	let endDate = $state('');
	let endTime = $state('');
	let calendarId = $state('');

	const editable = $derived(calendars.filter((c) => c.kind === 'local'));
	const event = $derived(target?.kind === 'event' ? target.event : null);
	const calendar = $derived(event ? calendars.find((c) => c.id === event.calendar_id) : null);
	const readOnly = $derived(!!calendar && calendar.kind !== 'local');

	const startsAt = $derived(allDay ? null : fromLocalInputs(startDate, startTime));
	const endsAt = $derived(allDay ? null : fromLocalInputs(endDate, endTime));
	const rangeInvalid = $derived(
		allDay ? endDate < startDate : !!startsAt && !!endsAt && endsAt.getTime() < startsAt.getTime()
	);

	$effect(() => {
		if (!target) {
			if (dialog?.open) dialog.close();
			return;
		}
		load(target);
		if (!dialog.open) dialog.showModal();
	});

	function load(t: EventDialogTarget) {
		errorMessage = null;
		calendarId = editable[0]?.id ?? '';
		if (t.kind === 'new') {
			title = location = description = '';
			allDay = false;
			const nextHour = new Date();
			const start = fromLocalInputs(t.date, `${String(Math.min(nextHour.getHours() + 1, 23)).padStart(2, '0')}:00`);
			if (t.date !== toLocalInputs(nextHour).date) start.setHours(9);
			setTimed(start, new Date(start.getTime() + 60 * 60_000));
			return;
		}
		const ev = t.event;
		title = ev.title;
		location = ev.location ?? '';
		description = ev.description ?? '';
		allDay = ev.all_day;
		calendarId = ev.calendar_id;
		if (ev.all_day) {
			const r = allDayInputs(ev);
			startDate = r.start;
			endDate = r.end;
			startTime = '09:00';
			endTime = '10:00';
		} else setTimed(new Date(ev.starts_at), new Date(ev.ends_at));
	}

	function setTimed(start: Date, end: Date) {
		({ date: startDate, time: startTime } = toLocalInputs(start));
		({ date: endDate, time: endTime } = toLocalInputs(end));
	}

	/** Moving the start keeps the event's length. */
	function onStartChange(prevDate: string, prevTime: string) {
		if (allDay) {
			const shift = Math.round((Date.parse(startDate) - Date.parse(prevDate)) / 86_400_000);
			if (Number.isFinite(shift) && endDate) endDate = addDays(endDate, shift);
			return;
		}
		const before = fromLocalInputs(prevDate, prevTime).getTime();
		const after = fromLocalInputs(startDate, startTime).getTime();
		const end = fromLocalInputs(endDate, endTime).getTime();
		if ([before, after, end].every(Number.isFinite)) setTimed(new Date(after), new Date(end + (after - before)));
	}

	function close() {
		target = null;
	}

	const submit: SubmitFunction = ({ action, cancel }) => {
		if (action.search.includes('deleteEvent') && !confirm(`Delete “${title || 'this event'}”?`)) return cancel();
		busy = true;
		errorMessage = null;
		return async ({ result }) => {
			busy = false;
			if (result.type === 'success') {
				close();
				await invalidate('app:calendar');
			} else if (result.type === 'failure') {
				errorMessage = String(result.data?.message ?? 'Something went wrong.');
			} else if (result.type === 'error') {
				errorMessage = result.error?.message ?? 'Something went wrong.';
			}
		};
	};
</script>

<dialog bind:this={dialog} class="dialog panel" onclose={close} aria-labelledby="event-dialog-title">
	{#if target}
		{#if readOnly && event}
			<div class="panel-header">
				<span class="row" style="gap: var(--space-2)">
					<span class="swatch" style="--cal: {calendar?.color}"></span>
					<span class="eyebrow truncate">{calendar?.name}</span>
				</span>
				<button class="icon-btn" onclick={close} aria-label="Close"><Icon name="close" /></button>
			</div>
			<div class="body stack">
				<h2 id="event-dialog-title">{event.title || '(no title)'}</h2>
				<div class="row muted"><Icon name="schedule" /> {describeRange(event)}</div>
				{#if event.location}<div class="row muted"><Icon name="location_on" /> <span class="wrap">{event.location}</span></div>{/if}
				{#if event.description}<p class="description">{event.description}</p>{/if}
				<p class="hint row"><Icon name="lock" /> Subscribed calendar · read-only</p>
			</div>
		{:else}
			<form method="POST" action="?/saveEvent" use:enhance={submit}>
				<div class="panel-header">
					<h2 id="event-dialog-title" class="eyebrow">{event ? 'Edit event' : 'New event'}</h2>
					<button type="button" class="icon-btn" onclick={close} aria-label="Close"><Icon name="close" /></button>
				</div>
				<div class="body stack">
					{#if errorMessage}<div class="alert alert-error"><Icon name="error" /> {errorMessage}</div>{/if}

					{#if event}<input type="hidden" name="id" value={event.id} />{/if}
					<input type="hidden" name="calendar_id" value={calendarId} />
					{#if allDay}
						<input type="hidden" name="start_date" value={startDate} />
						<input type="hidden" name="end_date" value={endDate} />
					{:else}
						<input type="hidden" name="starts_at" value={startsAt && !isNaN(startsAt.getTime()) ? startsAt.toISOString() : ''} />
						<input type="hidden" name="ends_at" value={endsAt && !isNaN(endsAt.getTime()) ? endsAt.toISOString() : ''} />
					{/if}

					<div class="field">
						<label for="ev-title">Title</label>
						<!-- svelte-ignore a11y_autofocus -->
						<input id="ev-title" class="input" name="title" bind:value={title} required maxlength="500" autofocus placeholder="Meeting with…" />
					</div>

					<label class="row all-day">
						<input type="checkbox" class="checkbox" name="all_day" bind:checked={allDay} /> All day
					</label>

					<div class="when">
						<div class="field">
							<label for="ev-start-date">Starts</label>
							<div class="row pair">
								<input
										id="ev-start-date"
										class="input"
										type="date"
										required
										value={startDate}
										onchange={(e) => {
											const prev = startDate;
											startDate = e.currentTarget.value;
											onStartChange(prev, startTime);
										}}
									/>
								{#if !allDay}
									<input
										class="input"
										type="time"
										required
										aria-label="Start time"
										value={startTime}
										onchange={(e) => {
											const prev = startTime;
											startTime = e.currentTarget.value;
											onStartChange(startDate, prev);
										}}
									/>
								{/if}
							</div>
						</div>
						<div class="field">
							<label for="ev-end-date">Ends</label>
							<div class="row pair">
								<input id="ev-end-date" class="input" type="date" required bind:value={endDate} min={startDate} />
								{#if !allDay}<input class="input" type="time" required aria-label="End time" bind:value={endTime} />{/if}
							</div>
						</div>
					</div>
					{#if rangeInvalid}<p class="hint err">The event ends before it starts.</p>{/if}

					<div class="field">
						<label for="ev-location">Location</label>
						<input id="ev-location" class="input" name="location" bind:value={location} maxlength="500" placeholder="Room, address or video link" />
					</div>
					<div class="field">
						<label for="ev-notes">Notes</label>
						<textarea id="ev-notes" class="textarea" name="description" bind:value={description} rows="4"></textarea>
					</div>
				</div>
				<div class="footer spread">
					{#if event}
						<button class="btn btn-danger" formaction="?/deleteEvent" formnovalidate disabled={busy}>
							<Icon name="delete" /> Delete
						</button>
					{:else}<span></span>{/if}
					<div class="row" style="gap: var(--space-2)">
						<button type="button" class="btn btn-ghost" onclick={close}>Cancel</button>
						<button class="btn btn-primary" disabled={busy || rangeInvalid}>
							{#if busy}<span class="spinner"></span>{/if}
							{event ? 'Save' : 'Create'}
						</button>
					</div>
				</div>
			</form>
		{/if}
	{/if}
</dialog>

<style>
	.dialog {
		width: min(520px, calc(100vw - 2 * var(--space-4)));
		max-height: calc(100vh - 2 * var(--space-6));
		padding: 0;
		color: var(--text);
		box-shadow: var(--shadow);
		overflow: auto;
	}
	.dialog::backdrop {
		background: rgb(0 0 0 / 0.55);
		backdrop-filter: blur(2px);
	}
	.body {
		padding: var(--space-5);
	}
	.footer {
		padding: var(--space-3) var(--space-5) var(--space-4);
		border-top: 1px solid var(--border);
	}
	.when {
		display: grid;
		gap: var(--space-3);
	}
	.pair {
		gap: var(--space-2);
	}
	.pair .input {
		min-width: 0;
	}
	.pair .input[type='time'] {
		width: 10em;
		flex: none;
	}
	.all-day {
		gap: var(--space-2);
		font-size: var(--text-sm);
		color: var(--text-muted);
		cursor: pointer;
		width: fit-content;
	}
	.textarea {
		min-height: 96px;
	}
	.swatch {
		width: 10px;
		height: 10px;
		border-radius: 3px;
		background: var(--cal);
		flex: none;
	}
	.description {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		font-size: var(--text-sm);
		max-height: 40vh;
		overflow: auto;
	}
	.wrap {
		overflow-wrap: anywhere;
	}
	.err {
		color: var(--danger);
	}
</style>
