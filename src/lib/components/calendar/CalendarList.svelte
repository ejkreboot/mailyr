<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import { longDate } from '#lib/format.ts';
	import type { CalendarRow } from '#lib/types.ts';

	let {
		calendars,
		colors,
		hidden = $bindable(),
		syncing = false
	}: { calendars: CalendarRow[]; colors: string[]; hidden: string[]; syncing?: boolean } = $props();

	let busy = $state<string | null>(null);
	let notice = $state<{ ok: boolean; text: string } | null>(null);
	let showSubscribe = $state(false);
	let editing = $state<string | null>(null);
	let subscribeColor = $state('');
	let importForm: HTMLFormElement;
	let fileInput: HTMLInputElement;

	/** Matches IMPORT_MAX_BYTES on the server. */
	const IMPORT_MAX_BYTES = 4 * 1024 * 1024;

	const nextColor = $derived(colors[calendars.length % colors.length]);

	function toggle(id: string) {
		hidden = hidden.includes(id) ? hidden.filter((h) => h !== id) : [...hidden, id];
	}

	/** Shared enhance handler: tracks busy state, shows the result, refreshes the calendar. */
	function handle(key: string, onSuccess?: (data: Record<string, any> | undefined) => string | null, confirmText?: string) {
		return (({ cancel }) => {
			if (confirmText && !confirm(confirmText)) return cancel();
			busy = key;
			notice = null;
			return async ({ result, formElement }) => {
				busy = null;
				if (result.type === 'success') {
					const text = onSuccess?.(result.data);
					if (text) notice = { ok: true, text };
					formElement.reset();
					await invalidate('app:calendar');
				} else if (result.type === 'failure') {
					notice = { ok: false, text: String(result.data?.message ?? 'Something went wrong.') };
					await invalidate('app:calendar');
				} else if (result.type === 'error') {
					notice = { ok: false, text: result.error?.message ?? 'Something went wrong.' };
				}
			};
		}) satisfies SubmitFunction;
	}

	const plural = (n: number) => `${n.toLocaleString()} event${n === 1 ? '' : 's'}`;

	function importSummary(r: { calendar: string; added: number; updated: number; removed: number }) {
		const parts = [
			r.added && `${plural(r.added)} added`,
			r.updated && `${plural(r.updated)} updated`,
			r.removed && `${plural(r.removed)} removed`
		].filter(Boolean);
		return `${r.calendar}: ${parts.join(', ') || 'nothing changed'}.`;
	}

	/** Imports dropped or picked .ics files into the local calendar. */
	export function importFiles(files: Iterable<File>) {
		const ics = [...files].filter((f) => /\.ics$/i.test(f.name) || f.type === 'text/calendar');
		if (!ics.length) {
			notice = { ok: false, text: 'Only .ics files can be imported.' };
			return;
		}
		if (ics.reduce((n, f) => n + f.size, 0) > IMPORT_MAX_BYTES) {
			notice = { ok: false, text: 'Files larger than 4 MB can’t be imported.' };
			return;
		}
		const transfer = new DataTransfer();
		for (const f of ics) transfer.items.add(f);
		fileInput.files = transfer.files;
		importForm.requestSubmit();
	}
</script>

<section class="panel">
	<div class="panel-header">
		<h2 class="eyebrow">Calendars</h2>
		{#if syncing}<span class="spinner" title="Refreshing subscriptions"></span>{/if}
	</div>

	{#if notice}
		<div class="notice">
			<div class="alert" class:alert-ok={notice.ok} class:alert-error={!notice.ok}>
				<Icon name={notice.ok ? 'check_circle' : 'error'} />
				<span class="grow">{notice.text}</span>
				<button class="icon-btn" onclick={() => (notice = null)} aria-label="Dismiss"><Icon name="close" /></button>
			</div>
		</div>
	{/if}

	<ul class="list">
		{#each calendars as c (c.id)}
			{@const isHidden = hidden.includes(c.id)}
			<li class="cal">
				<div class="row cal-row">
					<button
						class="toggle"
						class:off={isHidden}
						style="--cal: {c.color}"
						role="switch"
						aria-checked={!isHidden}
						aria-label="Show {c.name}"
						onclick={() => toggle(c.id)}
					>
						{#if !isHidden}<Icon name="check" />{/if}
					</button>
					<div class="grow stack info">
						<span class="truncate" class:faint={isHidden}>{c.name}</span>
						{#if c.kind === 'ical'}
							{#if c.sync_error}
								<span class="err truncate" title={c.sync_error}>Sync error: {c.sync_error}</span>
							{:else}
								<span class="faint meta truncate">{c.last_synced_at ? `Synced ${longDate(c.last_synced_at)}` : 'Not synced yet'}</span>
							{/if}
						{/if}
					</div>
					<button
						class="icon-btn"
						title="Edit calendar"
						aria-expanded={editing === c.id}
						onclick={() => (editing = editing === c.id ? null : c.id)}><Icon name="tune" /></button
					>
				</div>

				{#if editing === c.id}
					<div class="edit stack">
						<form
							method="POST"
							action="?/updateCalendar"
							class="stack"
							use:enhance={handle(`update:${c.id}`, () => {
								editing = null;
								return null;
							})}
						>
							<input type="hidden" name="id" value={c.id} />
							<div class="field">
								<label for="cal-name-{c.id}">Name</label>
								<input id="cal-name-{c.id}" class="input" name="name" value={c.name} required maxlength="120" />
							</div>
							<fieldset class="field">
								<legend class="label">Color</legend>
								<div class="swatches">
									{#each colors as color}
										<label class="swatch-pick" style="--cal: {color}">
											<input type="radio" name="color" value={color} checked={c.color === color} class="sr-only" />
											<span aria-label={color}></span>
										</label>
									{/each}
								</div>
							</fieldset>
							<button class="btn btn-sm btn-primary" disabled={busy === `update:${c.id}`}>Save</button>
						</form>

						{#if c.kind === 'ical'}
							<p class="hint mono url" title={c.url}>{c.url}</p>
							<div class="row actions">
								<form method="POST" action="?/refreshCalendar" use:enhance={handle(`refresh:${c.id}`, (d) => `${d?.refreshed.name}: ${plural(d?.refreshed.count)} loaded.`)}>
									<input type="hidden" name="id" value={c.id} />
									<button class="btn btn-sm" disabled={busy === `refresh:${c.id}`}>
										{#if busy === `refresh:${c.id}`}<span class="spinner"></span>{:else}<Icon name="sync" />{/if} Refresh
									</button>
								</form>
								<form
									method="POST"
									action="?/removeCalendar"
									use:enhance={handle(
										`remove:${c.id}`,
										() => {
											editing = null;
											hidden = hidden.filter((h) => h !== c.id);
											return `Removed ${c.name} and its events.`;
										},
										`Unsubscribe from “${c.name}”? All of its events are removed from Mailyr.`
									)}
								>
									<input type="hidden" name="id" value={c.id} />
									<button class="btn btn-sm btn-danger" disabled={busy === `remove:${c.id}`}><Icon name="link_off" /> Unsubscribe</button>
								</form>
							</div>
						{/if}
					</div>
				{/if}
			</li>
		{/each}
	</ul>

	<div class="subscribe">
		{#if showSubscribe}
			<form
				method="POST"
				action="?/subscribe"
				class="stack"
				use:enhance={handle('subscribe', (d) => {
					showSubscribe = false;
					return `Subscribed to ${d?.subscribed.name}: ${plural(d?.subscribed.count)} loaded.`;
				})}
			>
				<div class="field">
					<label for="sub-url">iCal link</label>
					<!-- svelte-ignore a11y_autofocus -->
					<input id="sub-url" class="input" name="url" type="text" inputmode="url" required autofocus placeholder="https://… or webcal://…" />
					<span class="hint">The public or secret address in iCal format (.ics) from Google, Outlook, iCloud, etc.</span>
				</div>
				<div class="field">
					<label for="sub-name">Name <span class="faint">(optional)</span></label>
					<input id="sub-name" class="input" name="name" maxlength="120" placeholder="Taken from the feed" />
				</div>
				<fieldset class="field">
					<legend class="label">Color</legend>
					<div class="swatches">
						{#each colors as color}
							<label class="swatch-pick" style="--cal: {color}">
								<input
									type="radio"
									name="color"
									value={color}
									checked={(subscribeColor || nextColor) === color}
									onchange={() => (subscribeColor = color)}
									class="sr-only"
								/>
								<span aria-label={color}></span>
							</label>
						{/each}
					</div>
				</fieldset>
				<div class="row" style="gap: var(--space-2)">
					<button class="btn btn-primary btn-sm" disabled={busy === 'subscribe'}>
						{#if busy === 'subscribe'}<span class="spinner"></span> Loading…{:else}Subscribe{/if}
					</button>
					<button type="button" class="btn btn-ghost btn-sm" onclick={() => (showSubscribe = false)}>Cancel</button>
				</div>
			</form>
		{:else}
			<button class="btn btn-sm wide" onclick={() => (showSubscribe = true)}><Icon name="add_link" /> Subscribe to calendar</button>
		{/if}

		<form
			method="POST"
			action="?/importIcs"
			enctype="multipart/form-data"
			bind:this={importForm}
			use:enhance={handle('import', (d) => importSummary(d?.imported))}
		>
			<input
				bind:this={fileInput}
				type="file"
				name="file"
				accept=".ics,text/calendar"
				multiple
				class="sr-only"
				tabindex="-1"
				aria-hidden="true"
				onchange={() => fileInput.files?.length && importFiles(fileInput.files)}
			/>
			<button type="button" class="btn btn-sm wide" disabled={busy === 'import'} onclick={() => fileInput.click()}>
				{#if busy === 'import'}<span class="spinner"></span> Importing…{:else}<Icon name="upload_file" /> Import .ics file{/if}
			</button>
		</form>
	</div>
</section>

<style>
	.notice {
		padding: var(--space-3) var(--space-4) 0;
	}
	.cal {
		border-bottom: 1px solid var(--border);
	}
	.cal-row {
		padding: var(--space-3) var(--space-3) var(--space-3) var(--space-4);
		gap: var(--space-3);
	}
	.info {
		gap: 0;
		font-size: var(--text-sm);
	}
	.meta,
	.err {
		font-size: var(--text-xs);
	}
	.err {
		color: var(--danger);
	}
	.toggle {
		display: grid;
		place-items: center;
		width: 18px;
		height: 18px;
		flex: none;
		padding: 0;
		border: 1.5px solid var(--cal);
		border-radius: var(--radius-sm);
		background: var(--cal);
		color: var(--bg);
		font-size: 0.8rem;
		cursor: pointer;
	}
	.toggle.off {
		background: transparent;
	}
	.edit {
		gap: var(--space-3);
		padding: 0 var(--space-4) var(--space-4);
	}
	fieldset {
		border: 0;
		margin: 0;
		padding: 0;
	}
	.label {
		padding: 0;
		margin-bottom: var(--space-2);
	}
	.swatches {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}
	.swatch-pick span {
		display: block;
		width: 20px;
		height: 20px;
		border-radius: 50%;
		background: var(--cal);
		cursor: pointer;
		transition: box-shadow var(--transition);
	}
	.swatch-pick input:checked + span {
		box-shadow:
			0 0 0 2px var(--surface),
			0 0 0 4px var(--cal);
	}
	.swatch-pick input:focus-visible + span {
		outline: 2px solid var(--focus);
		outline-offset: 4px;
	}
	.url {
		overflow-wrap: anywhere;
		margin: 0;
	}
	.actions {
		gap: var(--space-2);
		flex-wrap: wrap;
	}
	.subscribe {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		padding: var(--space-4);
	}
	.wide {
		width: 100%;
	}
</style>
