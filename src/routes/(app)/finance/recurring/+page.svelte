<script lang="ts">
	import { slide } from 'svelte/transition';
	import Icon from '#lib/components/Icon.svelte';
	import ChargeHistory from '#lib/components/finance/ChargeHistory.svelte';
	import { financeCall } from '#lib/components/finance/api.ts';
	import { VIA_GUIDES } from '#lib/finance/cancel.ts';
	import { dayLabel, daysBetween, monthYearLabel } from '#lib/finance/dates.ts';
	import { domainOf } from '#lib/finance/merchant.ts';
	import { money, moneyRound } from '#lib/finance/money.ts';
	import { cadence } from '#lib/finance/recurring.ts';
	import type { RecurringState } from '#lib/finance/types.ts';
	import { plural } from '#lib/format.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	type Item = PageProps['data']['items'][number];

	let open = $state<string | null>(null);
	let busy = $state<string | null>(null);
	let error = $state<string | null>(null);
	/** Stream keys a reminder was added for in this visit. */
	let reminded = $state<string[]>([]);

	const cur = $derived(data.currency);
	const of = (group: Item['group'], kind?: Item['kind']) => data.items.filter((i) => i.group === group && (!kind || i.kind === kind));
	const alerts = $derived(of('alert'));
	const review = $derived(of('review'));
	const subscriptions = $derived(of('active', 'subscription'));
	const bills = $derived(of('active', 'bill'));
	const ended = $derived(of('ended'));
	const ignored = $derived(of('ignored'));

	/** Subscriptions still being paid for, whatever list they are in. */
	const live = $derived([...alerts, ...review, ...subscriptions].filter((i) => i.kind === 'subscription'));
	const yearly = (list: Item[]) => list.reduce((n, i) => n + i.annual, 0);

	function nextLabel(i: Item): string {
		const days = daysBetween(data.today, i.next);
		if (days < 0) return 'due';
		return days === 0 ? 'today' : days === 1 ? 'tomorrow' : dayLabel(i.next, data.today);
	}

	async function setState(i: Item, state: RecurringState | null) {
		if (busy) return;
		busy = i.key;
		error = null;
		try {
			await financeCall('recurring', { key: i.key, state });
			if (state) open = null;
		} catch (e) {
			error = e instanceof Error ? e.message : 'Could not save.';
		} finally {
			busy = null;
		}
	}

	async function remind(i: Item) {
		if (busy) return;
		busy = i.key;
		error = null;
		try {
			const res = await fetch('/api/todos', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ title: `Cancel ${i.merchant} before ${dayLabel(i.next, data.today)} (${money(i.amount, i.currency)})` })
			});
			if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.message ?? 'Could not add the to-do.');
			reminded = [...reminded, i.key];
		} catch (e) {
			error = e instanceof Error ? e.message : 'Could not add the to-do.';
		} finally {
			busy = null;
		}
	}

	const searchUrl = (i: Item) => `https://duckduckgo.com/?q=${encodeURIComponent(`how to cancel ${i.merchant} subscription`)}`;
	const tone = { danger: 'badge-danger', warn: 'badge-warn', info: '' } as const;
</script>

{#snippet row(i: Item)}
	{@const expanded = open === i.key}
	{@const unit = cadence(i.cadence).unit}
	<li class="item" class:expanded>
		<button class="summary" aria-expanded={expanded} onclick={() => (open = expanded ? null : i.key)}>
			<span class="avatar" aria-hidden="true">{(i.merchant[0] ?? '?').toUpperCase()}</span>
			<span class="who">
				<span class="truncate name">{i.merchant}</span>
				<span class="muted mono sub truncate">
					{#if i.group === 'ended'}
						{i.state === 'cancelled' ? 'Cancelled' : 'Ended'} · last charged {dayLabel(i.last, data.today)}
					{:else if i.group === 'ignored'}
						Hidden
					{:else}
						<span class="cadence">{cadence(i.cadence).label} ·</span> next {nextLabel(i)}
					{/if}
				</span>
			</span>
			<span class="flags">
				{#each i.flags as f (f.id)}<span class="badge {tone[f.tone]}">{f.label}</span>{/each}
				{#if i.state === 'keep'}<span class="badge badge-ok">Keeping</span>{/if}
			</span>
			<span class="price mono">{i.variable ? '~' : ''}{money(i.amount, i.currency)}<span class="faint unit">/{unit}</span></span>
			<Icon name={expanded ? 'expand_less' : 'expand_more'} class="chev" />
		</button>

		{#if expanded}
			<div class="detail" transition:slide={{ duration: 160 }}>
				<div class="history">
					<ChargeHistory charges={i.charges} currency={i.currency} today={data.today} />
					<dl class="facts">
						<div><dt>Since</dt><dd>{monthYearLabel(i.first)}</dd></div>
						<div><dt>Charges</dt><dd>{i.charges.length}</dd></div>
						<div><dt>Paid</dt><dd>{moneyRound(i.total, i.currency)}</dd></div>
						<div><dt>Per year</dt><dd>{moneyRound(i.annual, i.currency)}</dd></div>
						<div class="wide"><dt>Charged to</dt><dd class="truncate">{data.accounts[i.accountId] ?? '—'}</dd></div>
					</dl>
				</div>

				{#if i.kind === 'subscription' && i.group !== 'ignored'}
					{@const via = i.via ? VIA_GUIDES[i.via] : null}
					{@const site = i.guide?.domain ?? domainOf(i.website)}
					<div class="cancel">
						<span class="eyebrow">{via ? `Billed through ${via.label}` : 'To cancel'}</span>
						{#if via || i.guide}
							<ol class="steps">
								{#each (via ?? i.guide)!.steps as step}<li>{step}</li>{/each}
							</ol>
							{#if !via && i.guide?.note}<p class="muted note">{i.guide.note}</p>{/if}
							{#if !via && i.guide?.phone}<p class="muted note">Phone <span class="mono">{i.guide.phone}</span></p>{/if}
						{:else}
							<p class="muted note">Look for Account, Billing or Membership after signing in{site ? ` at ${site}` : ''}.</p>
						{/if}
						<div class="row links">
							{#if via}
								<a class="btn btn-sm btn-primary" href={via.url} target="_blank" rel="noopener noreferrer"><Icon name="open_in_new" /> {via.label} subscriptions</a>
							{:else if i.guide}
								<a class="btn btn-sm btn-primary" href={i.guide.url} target="_blank" rel="noopener noreferrer"><Icon name="open_in_new" /> Open {i.guide.name}</a>
							{:else}
								{#if site}<a class="btn btn-sm btn-primary" href="https://{site}" target="_blank" rel="noopener noreferrer"><Icon name="open_in_new" /> Open {site}</a>{/if}
								<a class="btn btn-sm" href={searchUrl(i)} target="_blank" rel="noopener noreferrer"><Icon name="search" /> Search how to cancel</a>
							{/if}
							{#if i.mailDomain}
								<a class="btn btn-sm" href="/senders?q={encodeURIComponent(i.mailDomain)}">
									<Icon name="mail" />
									{i.mail ? `${plural(i.mail.messages, 'email')} · ${i.mail.unread} unread` : 'Emails'}
								</a>
							{/if}
							{#if i.active && i.state !== 'cancelled'}
								<button class="btn btn-sm" disabled={busy === i.key || reminded.includes(i.key)} onclick={() => remind(i)}>
									<Icon name={reminded.includes(i.key) ? 'check' : 'add_task'} />
									{reminded.includes(i.key) ? 'Added to to-dos' : 'Add to to-dos'}
								</button>
							{/if}
						</div>
					</div>
				{/if}

				<div class="row decide">
					{#if i.state === 'cancelled'}
						<span class="muted grow">Marked cancelled {dayLabel(i.decidedAt!.slice(0, 10), data.today)}.</span>
						<button class="btn btn-sm" disabled={busy === i.key} onclick={() => setState(i, null)}>Undo</button>
					{:else if i.state === 'ignored'}
						<span class="grow"></span>
						<button class="btn btn-sm" disabled={busy === i.key} onclick={() => setState(i, null)}>Show again</button>
					{:else}
						<span class="grow"></span>
						<button class="btn btn-sm btn-ghost" disabled={busy === i.key} onclick={() => setState(i, 'ignored')}>Not recurring</button>
						{#if i.kind === 'subscription' && i.active}
							{#if i.state === 'keep'}
								<button class="btn btn-sm" disabled={busy === i.key} onclick={() => setState(i, null)}>Stop keeping</button>
							{:else}
								<button class="btn btn-sm" disabled={busy === i.key} onclick={() => setState(i, 'keep')}><Icon name="check" /> Keep</button>
							{/if}
							<button class="btn btn-sm btn-danger" disabled={busy === i.key} onclick={() => setState(i, 'cancelled')}><Icon name="event_busy" /> I cancelled it</button>
						{/if}
					{/if}
				</div>
			</div>
		{/if}
	</li>
{/snippet}

{#snippet group(title: string, list: Item[], total: boolean)}
	{#if list.length}
		<section class="panel">
			<div class="panel-header">
				<h2 class="eyebrow">{title}</h2>
				<span class="count">{list.length}{total ? ` · ${moneyRound(yearly(list), cur)}/yr` : ''}</span>
			</div>
			<ul class="list">
				{#each list as i (i.key)}{@render row(i)}{/each}
			</ul>
		</section>
	{/if}
{/snippet}

{#if error}<div class="alert alert-error"><Icon name="error" /> {error}</div>{/if}

<section class="stat-grid" aria-label="Totals">
	<div class="card stat">
		<span class="eyebrow">Monthly</span>
		<span class="stat-value">{money(yearly(live) / 12, cur)}<span class="faint per">/mo</span></span>
		<span class="stat-note">{plural(live.length, 'subscription')}</span>
	</div>
	<div class="card stat">
		<span class="eyebrow">Yearly</span>
		<span class="stat-value">{moneyRound(yearly(live), cur)}</span>
		<span class="stat-note"></span>
	</div>
	<div class="card stat">
		<span class="eyebrow">To review</span>
		<span class="stat-value">{review.length + alerts.length}</span>
		<span class="stat-note">{#if review.length + alerts.length}{moneyRound(yearly([...alerts, ...review]), cur)} a year{/if}</span>
	</div>
	<div class="card stat">
		<span class="eyebrow">Bills</span>
		<span class="stat-value">{money(yearly(bills) / 12, cur)}<span class="faint per">/mo</span></span>
		<span class="stat-note">{plural(bills.length, 'bill')}</span>
	</div>
</section>

{#if data.items.length === 0}
	<section class="panel">
		<div class="empty-state">
			<Icon name="autorenew" />
			<p>No recurring charges found yet. They appear once a charge has repeated.</p>
		</div>
	</section>
{:else}
	{@render group('Still charging', alerts, true)}
	{@render group('Review', review, true)}
	{@render group('Subscriptions', subscriptions, true)}
	{@render group('Bills', bills, true)}
	{@render group('Ended', ended, false)}
	{@render group('Hidden', ignored, false)}
{/if}

<style>
	.per {
		font-size: var(--text-sm);
	}
	.item {
		border-bottom: 1px solid var(--border);
	}
	.item:last-child {
		border-bottom: 0;
	}
	.item.expanded {
		background: var(--surface-2);
	}
	.summary {
		display: grid;
		grid-template-columns: auto minmax(120px, 1.2fr) minmax(0, 2fr) auto auto;
		align-items: center;
		gap: var(--space-3);
		width: 100%;
		padding: var(--space-3) var(--space-4) var(--space-3) var(--space-5);
		border: 0;
		background: transparent;
		color: var(--text);
		font: inherit;
		text-align: left;
		cursor: pointer;
		transition: background var(--transition);
	}
	.summary:hover {
		background: var(--surface-2);
	}
	.summary :global(.chev) {
		color: var(--text-faint);
	}
	.avatar {
		flex: none;
		display: grid;
		place-items: center;
		width: 32px;
		height: 32px;
		border-radius: 50%;
		background: var(--surface-2);
		border: 1px solid var(--border-strong);
		font-family: var(--font-display);
		font-size: var(--text-xs);
		color: var(--text-muted);
	}
	.who {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}
	.sub {
		font-size: var(--text-xs);
	}
	.flags {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: var(--space-1);
		min-width: 0;
	}
	.price {
		min-width: 96px;
		text-align: right;
		white-space: nowrap;
	}
	.unit {
		font-size: var(--text-xs);
	}
	.detail {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		gap: var(--space-5) var(--space-6);
		padding: var(--space-4) var(--space-5) var(--space-5) calc(var(--space-5) + 32px + var(--space-3));
	}
	.history {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		min-width: 0;
	}
	.facts {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: var(--space-3) var(--space-4);
		margin: 0;
	}
	.facts .wide {
		grid-column: 1 / -1;
	}
	.facts dt {
		font-size: var(--text-xs);
		color: var(--text-faint);
	}
	.facts dd {
		margin: 0;
		font-family: var(--font-mono);
		font-size: var(--text-sm);
	}
	.cancel {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		min-width: 0;
	}
	.steps {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		margin: 0;
		padding-left: 1.4em;
		font-size: var(--text-sm);
	}
	.steps li::marker {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		color: var(--text-faint);
	}
	.note {
		font-size: var(--text-sm);
	}
	.links {
		flex-wrap: wrap;
		gap: var(--space-2);
	}
	.decide {
		grid-column: 1 / -1;
		gap: var(--space-2);
		flex-wrap: wrap;
		padding-top: var(--space-3);
		border-top: 1px solid var(--border);
		font-size: var(--text-sm);
	}
	@media (max-width: 860px) {
		.summary {
			grid-template-columns: auto minmax(0, 1fr) auto auto;
		}
		.flags {
			grid-column: 2 / -1;
			grid-row: 2;
			justify-content: flex-start;
		}
		.detail {
			grid-template-columns: minmax(0, 1fr);
			padding-left: var(--space-5);
		}
		.facts {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
	@media (max-width: 560px) {
		.cadence {
			display: none;
		}
		.summary {
			padding-inline: var(--space-4) var(--space-3);
		}
		.price {
			min-width: 0;
		}
	}
</style>
