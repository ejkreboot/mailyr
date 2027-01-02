<script lang="ts">
	// Adds a property or changes one: its details, the loans against it and its dated values.
	import { untrack } from 'svelte';
	import { invalidate } from '$app/navigation';
	import { page } from '$app/state';
	import Icon from '#lib/components/Icon.svelte';
	import { dayLabel, localToday } from '#lib/finance/dates.ts';
	import { money, moneyRound } from '#lib/finance/money.ts';
	import { latestValue, MANUAL_SOURCES, SOURCE_LABEL } from '#lib/finance/property.ts';
	import { accountGroup, NAME_MAX, type FinanceAccount, type Property, type ValueSource } from '#lib/finance/types.ts';
	import { financeCall } from './api.ts';
	import { propertyForm } from './property-dialog.svelte.ts';

	let { estimates }: { /** RentCast is set up. */ estimates: boolean } = $props();

	let dialog: HTMLDialogElement;
	let name = $state('');
	let address = $state('');
	let autoEstimate = $state(false);
	let loans = $state<string[]>([]);
	let amount = $state<number | null>(null);
	let date = $state('');
	let source = $state<ValueSource>('estimate');
	let busy = $state(false);
	let error = $state<string | null>(null);

	const request = $derived(propertyForm.request);
	const properties = $derived((page.data.properties ?? []) as Property[]);
	const property = $derived(request?.id ? (properties.find((p) => p.id === request.id) ?? null) : null);
	const choices = $derived(((page.data.accounts ?? []) as FinanceAccount[]).filter((a) => accountGroup(a) === 'loan'));
	const values = $derived(property ? property.values.toSorted((a, b) => b.date.localeCompare(a.date)) : []);
	const currency = $derived(property?.currency ?? 'USD');
	const today = $derived(request ? localToday() : '');
	const wantsEstimate = $derived(estimates && autoEstimate);
	const complete = $derived(!!name.trim() && (!wantsEstimate || !!address.trim()) && (!!property || !!amount || wantsEstimate));

	$effect(() => {
		if (request) {
			untrack(reset);
			if (!dialog.open) dialog.showModal();
		} else if (dialog?.open) dialog.close();
	});

	function reset() {
		name = property?.name ?? '';
		address = property?.address ?? '';
		autoEstimate = property?.auto_estimate ?? false;
		loans = property ? choices.filter((a) => a.property_id === property.id).map((a) => a.id) : [];
		amount = null;
		date = localToday();
		source = 'estimate';
		error = null;
	}

	const close = () => (propertyForm.request = null);
	const elsewhere = (a: FinanceAccount) => (a.property_id && a.property_id !== property?.id ? properties.find((p) => p.id === a.property_id)?.name : undefined);

	async function run(fn: () => Promise<unknown>) {
		if (busy) return;
		busy = true;
		error = null;
		try {
			await fn();
		} catch (e) {
			error = e instanceof Error ? e.message : 'That did not work.';
		} finally {
			busy = false;
		}
	}

	function save(e: SubmitEvent) {
		e.preventDefault();
		run(async () => {
			const value = amount ? { amount, date, source } : undefined;
			const details = { name, address, autoEstimate, loans };
			// A first estimate comes at once: when estimates are turned on, or the address changes.
			const ask = wantsEstimate && (!property?.auto_estimate || address.trim() !== property.address);
			// Turning them back on for the same address waits until the monthly estimate is due.
			const automatic = !!property?.estimate_checked_at && address.trim() === property.address;
			let id = property?.id;
			if (id) {
				await financeCall('properties', { id, ...details }, 'PATCH');
				if (value) await financeCall(`properties/${id}/values`, value);
			} else id = (await financeCall('properties', { ...details, value })).id as string;
			close();
			// A failure is kept on the property and shown in its row.
			if (ask) await financeCall(`properties/${id}/estimate`, { automatic }).catch(() => invalidate('app:finance'));
		});
	}

	function remove() {
		if (!property || !confirm(`Remove ${property.name} and its recorded values?`)) return;
		const { id } = property;
		run(async () => {
			await financeCall('properties', { id }, 'DELETE');
			close();
		});
	}
</script>

<dialog bind:this={dialog} class="dialog panel" onclose={close} aria-labelledby="property-title">
	{#if request}
		<div class="panel-header">
			<div class="stack head">
				<span class="eyebrow">Real estate</span>
				<h2 id="property-title">{property?.name ?? 'Add property'}</h2>
			</div>
			<button class="icon-btn" onclick={close} aria-label="Close"><Icon name="close" /></button>
		</div>

		<form onsubmit={save}>
			<div class="fields">
				<div class="field">
					<label for="property-name">Name</label>
					<input id="property-name" class="input" bind:value={name} maxlength={NAME_MAX} required />
				</div>
				<div class="field">
					<label for="property-address">Address</label>
					<input id="property-address" class="input" bind:value={address} maxlength="200" placeholder="Street, City, State, ZIP" required={wantsEstimate} autocomplete="off" />
				</div>
				{#if estimates}
					<label class="check">
						<input type="checkbox" class="checkbox" bind:checked={autoEstimate} />
						<span class="stack">
							<span>Estimate the value monthly with RentCast</span>
							<span class="hint">Sends the address to RentCast.</span>
						</span>
					</label>
				{/if}

				<fieldset>
					<legend class="eyebrow">{property ? 'New value' : 'Value'}</legend>
					<div class="value">
						<input class="input" type="number" bind:value={amount} min="1" max="9999999999" step="any" inputmode="decimal" placeholder={currency} aria-label="Value in {currency}" required={!property && !wantsEstimate} />
						<input class="input" type="date" bind:value={date} min="1900-01-01" max={today} aria-label="Date of the value" required={!!amount} />
						<select class="select" bind:value={source} aria-label="Kind of value">
							{#each MANUAL_SOURCES as s (s)}<option value={s}>{SOURCE_LABEL[s]}</option>{/each}
						</select>
					</div>
				</fieldset>

				{#if choices.length}
					<fieldset>
						<legend class="eyebrow">Loans on this property</legend>
						{#each choices as a (a.id)}
							{@const other = elsewhere(a)}
							<label class="check loan">
								<input type="checkbox" class="checkbox" bind:group={loans} value={a.id} />
								<span class="grow truncate">{a.name}{#if other}<span class="faint">{' · '}{other}</span>{/if}</span>
								<span class="mono">{a.current_balance == null ? '—' : money(a.current_balance, a.currency)}</span>
							</label>
						{/each}
					</fieldset>
				{/if}

				{#if property && values.length}
					{@const current = latestValue(property)}
					<fieldset>
						<legend class="eyebrow">Recorded values</legend>
						<ul class="history">
							{#each values as v (v.id)}
								<li>
									<span class="mono faint day">{dayLabel(v.date, today)}</span>
									<span class="grow stack">
										<span class:muted={v.id !== current?.id}>{SOURCE_LABEL[v.source]}</span>
										{#if v.range_low && v.range_high}<span class="mono hint">{moneyRound(v.range_low, currency)} – {moneyRound(v.range_high, currency)}</span>{/if}
									</span>
									<span class="mono" class:muted={v.id !== current?.id}>{moneyRound(v.amount, currency)}</span>
									<button
										type="button"
										class="icon-btn"
										title="Remove value"
										aria-label="Remove the value from {dayLabel(v.date, today)}"
										disabled={busy}
										onclick={() => run(() => financeCall(`properties/${property.id}/values`, { id: v.id }, 'DELETE'))}
									>
										<Icon name="delete" />
									</button>
								</li>
							{/each}
						</ul>
					</fieldset>
				{/if}

				{#if error}<div class="alert alert-error" role="alert"><Icon name="error" /> {error}</div>{/if}
			</div>

			<div class="row footer">
				{#if property}<button type="button" class="btn btn-danger" onclick={remove} disabled={busy}>Remove</button>{/if}
				<span class="grow"></span>
				<button type="button" class="btn" onclick={close}>Cancel</button>
				<button class="btn btn-primary" disabled={busy || !complete}>
					{#if busy}<span class="spinner"></span>{/if}
					{property ? 'Save' : 'Add property'}
				</button>
			</div>
		</form>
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
	.head {
		gap: 2px;
	}
	.fields {
		display: grid;
		gap: var(--space-5);
		padding: var(--space-5);
	}
	fieldset {
		min-width: 0;
		margin: 0;
		padding: 0;
		border: 0;
	}
	legend {
		padding: 0;
		margin-bottom: var(--space-2);
	}
	.value {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: var(--space-2);
	}
	.check {
		display: flex;
		align-items: flex-start;
		gap: var(--space-3);
		font-size: var(--text-sm);
		cursor: pointer;
	}
	.check .stack,
	.history .stack {
		gap: 2px;
	}
	.check .checkbox {
		flex: none;
		margin-top: 2px;
	}
	.loan {
		padding-block: var(--space-2);
	}
	.history {
		list-style: none;
		margin: 0;
		padding: 0;
		font-size: var(--text-sm);
	}
	.history li {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		padding-block: var(--space-1);
	}
	.day {
		flex: none;
		width: 96px;
		font-size: var(--text-xs);
	}
	.footer {
		gap: var(--space-2);
		padding: var(--space-4) var(--space-5);
		border-top: 1px solid var(--border);
	}
	@media (max-width: 480px) {
		.value {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
