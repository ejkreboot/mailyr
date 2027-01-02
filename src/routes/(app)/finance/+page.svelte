<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import EditableName from '#lib/components/finance/EditableName.svelte';
	import LineChart from '#lib/components/finance/LineChart.svelte';
	import Sparkline from '#lib/components/finance/Sparkline.svelte';
	import { onMount } from 'svelte';
	import { invalidate } from '$app/navigation';
	import { chooseAccounts } from '#lib/components/finance/account-picker.svelte.ts';
	import { financeCall } from '#lib/components/finance/api.ts';
	import { addProperty, editProperty } from '#lib/components/finance/property-dialog.svelte.ts';
	import { dayLabel, daysBetween } from '#lib/finance/dates.ts';
	import { money, moneyCompact, moneyRound } from '#lib/finance/money.ts';
	import { isStale, latestValue, SOURCE_LABEL, standing } from '#lib/finance/property.ts';
	import { accountGroup, type AccountGroup } from '#lib/finance/types.ts';
	import { longDate, plural } from '#lib/format.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const GROUPS: { id: AccountGroup; label: string }[] = [
		{ id: 'cash', label: 'Cash' },
		{ id: 'credit', label: 'Credit cards' },
		{ id: 'investment', label: 'Investments' },
		{ id: 'loan', label: 'Loans' },
		{ id: 'other', label: 'Other' }
	];
	/** Groups listed after real estate. */
	const DEBTS: AccountGroup[] = ['loan', 'other'];
	const SCOPE_KEY = 'mailyr:net-worth-real-estate';
	/** The change shown beside net worth looks back this many days. */
	const LOOKBACK = 30;

	let busy = $state<string | null>(null);
	let error = $state<string | null>(null);
	/** Whether the net worth figures count real estate and the loans on it. */
	let withRealEstate = $state(true);

	const finance = $derived(data.finance);
	const visible = $derived(data.accounts.filter((a) => !a.hidden));
	const hidden = $derived(data.accounts.filter((a) => a.hidden));
	const groups = $derived(
		GROUPS.map((g) => {
			const accounts = visible.filter((a) => accountGroup(a) === g.id);
			return { ...g, accounts, total: accounts.reduce((n, a) => n + (a.current_balance ?? 0), 0) };
		}).filter((g) => g.accounts.length)
	);
	type Group = (typeof groups)[number];
	const owned = $derived(data.properties.filter((p) => !p.hidden));
	const ownedTotal = $derived(owned.reduce((n, p) => n + (latestValue(p)?.amount ?? 0), 0));
	const leftOut = $derived(data.properties.filter((p) => p.hidden));
	const worth = $derived(withRealEstate || !owned.length ? data.all : data.withoutRealEstate);
	const currency = $derived(visible[0]?.currency ?? 'USD');
	const change = $derived(worth.trend.length > LOOKBACK ? worth.totals.net - worth.trend[worth.trend.length - 1 - LOOKBACK].value : null);
	const upcomingTotal = $derived(data.upcoming.reduce((n, u) => n + u.amount, 0));

	function when(date: string): string {
		const days = daysBetween(data.today, date);
		return days <= 0 ? 'Today' : days === 1 ? 'Tomorrow' : dayLabel(date);
	}

	async function run(id: string, fn: () => Promise<unknown>) {
		if (busy) return;
		busy = id;
		error = null;
		try {
			await fn();
		} catch (e) {
			error = e instanceof Error ? e.message : 'That did not work.';
		} finally {
			busy = null;
		}
	}

	const setHidden = (id: string, value: boolean) => run(id, () => financeCall('accounts', { id, hidden: value }));
	const renameAccount = (id: string, name: string | null) => run(id, () => financeCall('accounts', { id, name }));
	const renameItem = (id: string, name: string | null) => run(id, () => financeCall('items', { id, name }, 'PATCH'));

	const setPropertyHidden = (id: string, value: boolean) => run(id, () => financeCall('properties', { id, hidden: value }, 'PATCH'));
	const estimate = (id: string) =>
		run(id, async () => {
			try {
				await financeCall(`properties/${id}/estimate`, {});
			} catch (e) {
				// The reason may now be on the property's row.
				await invalidate('app:finance');
				if (!data.properties.find((p) => p.id === id)?.estimate_error) throw e;
			}
		});

	function setScope(on: boolean) {
		withRealEstate = on;
		try {
			localStorage.setItem(SCOPE_KEY, on ? 'on' : 'off');
		} catch {
			// Storage is blocked: the choice lasts until the page closes.
		}
	}

	onMount(async () => {
		try {
			withRealEstate = localStorage.getItem(SCOPE_KEY) !== 'off';
		} catch {
			// Storage is blocked: keep the default.
		}
		if (!data.estimatesDue.length) return;
		// Monthly estimates are refreshed when the page is opened; a failure shows on the property.
		await Promise.allSettled(
			data.estimatesDue.map((id) =>
				fetch(`/api/finance/properties/${id}/estimate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ automatic: true }) })
			)
		);
		await invalidate('app:finance');
	});

	function disconnect(id: string, name: string) {
		if (!confirm(`Disconnect ${name}? Its accounts and transactions are removed from Mailyr. Nothing changes at ${name}.`)) return;
		run(id, () => financeCall('items', { id }, 'DELETE'));
	}
</script>

{#if error}<div class="alert alert-error"><Icon name="error" /> {error}</div>{/if}

{#snippet accountPanel(g: Group)}
	<section class="panel">
		<div class="panel-header">
			<h2 class="eyebrow">{g.label}</h2>
			<span class="mono total">{money(g.total, currency)}</span>
		</div>
		<ul class="list">
			{#each g.accounts as a (a.id)}
				{@const used = g.id === 'credit' && a.credit_limit ? Math.max(0, Math.min(1, (a.current_balance ?? 0) / a.credit_limit)) : null}
				<li class="list-item acct">
					<div class="grow stack who">
						<EditableName name={a.name} original={a.original_name} onsave={(name) => renameAccount(a.id, name)} />
						<span class="muted mono sub truncate">{a.institution}{a.mask ? ` ··${a.mask}` : ''}</span>
						{#if used !== null}
							<span class="usage">
								<span class="meter" class:warn={used >= 0.3 && used < 0.7} class:high={used >= 0.7} style="--value: {used}"></span>
								<span class="faint mono sub">{Math.round(used * 100)}% of {moneyRound(a.credit_limit!, a.currency)}</span>
							</span>
						{/if}
					</div>
					{#if a.history}<Sparkline values={a.history} label="{a.name} balance, last {data.days} days" />{/if}
					<span class="mono bal">{a.current_balance == null ? '—' : money(a.current_balance, a.currency)}</span>
					<button class="icon-btn quiet" title="Leave out of totals" aria-label="Leave {a.name} out of totals" disabled={busy === a.id} onclick={() => setHidden(a.id, true)}>
						<Icon name="visibility_off" />
					</button>
				</li>
			{/each}
		</ul>
	</section>
{/snippet}

<section class="panel hero">
	<div class="hero-head">
		<div class="stack lead">
			<span class="eyebrow">Net worth</span>
			<span class="figure">{money(worth.totals.net, currency)}</span>
			{#if change !== null}
				<span class="stat-note">
					<span class="delta" class:good={change > 0} class:bad={change < 0}>
						<Icon name={change >= 0 ? 'arrow_upward' : 'arrow_downward'} />{money(Math.abs(change), currency)}
					</span>
					in {LOOKBACK} days
				</span>
			{/if}
			{#if owned.length}
				<label class="scope">
					<input type="checkbox" class="checkbox" checked={withRealEstate} onchange={(e) => setScope(e.currentTarget.checked)} />
					Real estate
				</label>
			{/if}
		</div>
		<dl class="sides">
			<div class="stat">
				<dt class="eyebrow">Assets</dt>
				<dd class="stat-value">{moneyRound(worth.totals.assets, currency)}</dd>
			</div>
			<div class="stat">
				<dt class="eyebrow">Debts</dt>
				<dd class="stat-value">{moneyRound(worth.totals.liabilities, currency)}</dd>
			</div>
		</dl>
	</div>
	{#if worth.trend.length}
		<LineChart
			series={[{ name: 'Net worth', values: worth.trend.map((p) => p.value) }]}
			labels={worth.trend.map((p) => dayLabel(p.date, data.today))}
			format={(v) => money(v, currency)}
			axisFormat={(v) => moneyCompact(v, currency)}
			height={190}
			area
			label="Net worth over the last {data.days} days"
		/>
	{/if}
</section>

<div class="cols">
	<div class="stack">
		{#each groups.filter((g) => !DEBTS.includes(g.id)) as g (g.id)}{@render accountPanel(g)}{/each}

		<section class="panel">
			<div class="panel-header">
				<h2 class="eyebrow">Real estate</h2>
				<div class="row estate-head">
					{#if owned.length}<span class="mono total">{moneyRound(ownedTotal, currency)}</span>{/if}
					<button class="icon-btn" title="Add property" aria-label="Add property" onclick={addProperty}><Icon name="add" /></button>
				</div>
			</div>
			{#if owned.length}
				<ul class="list">
					{#each owned as p (p.id)}
						{@const value = latestValue(p)}
						{@const stand = standing(p, data.accounts)}
						<li class="list-item acct estate">
							<div class="grow stack who">
								<span class="truncate">{p.name}</span>
								{#if value}
									<span class="row dated">
										<span class="muted mono sub truncate">{SOURCE_LABEL[value.source]} · {dayLabel(value.date, data.today)}</span>
										{#if isStale(value, data.today)}<span class="badge badge-warn">Old value</span>{/if}
									</span>
								{/if}
							</div>
							<span class="mono bal">{value ? moneyRound(value.amount, p.currency) : '—'}</span>
							{#if stand?.owed}
								<span class="usage">
									<span class="meter" class:high={stand.ltv > 1} style="--value: {Math.max(0, Math.min(1, stand.ltv))}"></span>
									<span class="faint mono sub">{Math.round(stand.ltv * 100)}% owed · {moneyRound(stand.equity, p.currency)} equity</span>
								</span>
							{/if}
							<div class="row tools">
								{#if p.auto_estimate && finance.estimates}
									<button class="icon-btn" title="Get a new estimate" aria-label="Get a new estimate for {p.name}" disabled={busy === p.id} onclick={() => estimate(p.id)}>
										{#if busy === p.id}<span class="spinner"></span>{:else}<Icon name="sync" />{/if}
									</button>
								{/if}
								<button class="icon-btn" title="Edit" aria-label="Edit {p.name}" onclick={() => editProperty(p.id)}><Icon name="edit" /></button>
								<button class="icon-btn" title="Leave out of totals" aria-label="Leave {p.name} out of totals" disabled={busy === p.id} onclick={() => setPropertyHidden(p.id, true)}>
									<Icon name="visibility_off" />
								</button>
							</div>
							{#if p.estimate_error}<span class="bad sub wide">{p.estimate_error}</span>{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</section>

		{#each groups.filter((g) => DEBTS.includes(g.id)) as g (g.id)}{@render accountPanel(g)}{/each}

		{#if hidden.length || leftOut.length}
			<section class="panel">
				<div class="panel-header">
					<h2 class="eyebrow">Left out of totals</h2>
					<span class="count">{hidden.length + leftOut.length}</span>
				</div>
				<ul class="list">
					{#each leftOut as p (p.id)}
						{@const value = latestValue(p)}
						<li class="list-item acct">
							<div class="grow stack who">
								<span class="truncate muted">{p.name}</span>
								<span class="faint mono sub truncate">Real estate</span>
							</div>
							<span class="mono bal muted">{value ? moneyRound(value.amount, p.currency) : '—'}</span>
							<button class="icon-btn" title="Edit" aria-label="Edit {p.name}" onclick={() => editProperty(p.id)}><Icon name="edit" /></button>
							<button class="icon-btn" title="Include in totals" aria-label="Include {p.name} in totals" disabled={busy === p.id} onclick={() => setPropertyHidden(p.id, false)}>
								<Icon name="visibility" />
							</button>
						</li>
					{/each}
					{#each hidden as a (a.id)}
						<li class="list-item acct">
							<div class="grow stack who">
								<EditableName name={a.name} original={a.original_name} onsave={(name) => renameAccount(a.id, name)} muted />
								<span class="faint mono sub truncate">{a.institution}{a.mask ? ` ··${a.mask}` : ''}</span>
							</div>
							<span class="mono bal muted">{a.current_balance == null ? '—' : money(a.current_balance, a.currency)}</span>
							<button class="icon-btn" title="Include in totals" aria-label="Include {a.name} in totals" disabled={busy === a.id} onclick={() => setHidden(a.id, false)}>
								<Icon name="visibility" />
							</button>
						</li>
					{/each}
				</ul>
			</section>
		{/if}

		{#if finance.items.length}
			<section class="panel">
				<div class="panel-header">
					<h2 class="eyebrow">Institutions</h2>
					<span class="count">{finance.items.length}</span>
				</div>
				<ul class="list">
					{#each finance.items as item (item.id)}
						{@const own = data.accounts.filter((a) => a.item_id === item.id)}
						{@const n = own.length}
						{@const twin = finance.items.some((i) => i.id !== item.id && i.institution_name === item.institution_name)}
						<li class="list-item">
							<div class="grow stack who">
								{#if finance.demo}
									<span class="truncate">{item.institution_name}</span>
								{:else}
									<EditableName name={item.institution_name} original={item.original_name} onsave={(name) => renameItem(item.id, name)} />
								{/if}
								<span class="mono sub truncate" class:faint={item.status === 'ok' && !item.needs_consent} class:bad={item.status !== 'ok' || item.needs_consent}>
									{#if item.needs_consent}Consent needed
									{:else if item.status === 'login_required'}Sign-in needed
									{:else if item.status === 'error'}Update failed
									{:else if item.needs_accounts}No accounts added
									{:else if twin && n}{own.map((a) => (a.mask ? `··${a.mask}` : a.name)).join(' ')}
									{:else}{plural(n, 'account')} · {item.last_synced_at ? longDate(item.last_synced_at) : 'not updated yet'}{/if}
								</span>
							</div>
							{#if !finance.demo}
								<button class="icon-btn" title="Choose accounts" aria-label="Choose accounts from {item.institution_name}" onclick={() => chooseAccounts(item.id, item.institution_name, item.needs_accounts)}>
									<Icon name="checklist" />
								</button>
								<button class="icon-btn" title="Disconnect" aria-label="Disconnect {item.institution_name}" disabled={busy === item.id} onclick={() => disconnect(item.id, item.institution_name)}>
									{#if busy === item.id}<span class="spinner"></span>{:else}<Icon name="link_off" />{/if}
								</button>
							{/if}
						</li>
					{/each}
				</ul>
			</section>
		{/if}
	</div>

	<aside class="stack">
		<section class="panel">
			<div class="panel-header">
				<h2 class="eyebrow">Next 14 days</h2>
				{#if data.upcoming.length}<span class="mono total">{money(upcomingTotal, currency)}</span>{/if}
			</div>
			{#if data.upcoming.length}
				<ul class="list">
					{#each data.upcoming as u (u.key)}
						<li class="list-item due">
							<span class="mono faint day">{when(u.next)}</span>
							<span class="grow truncate">{u.merchant}</span>
							<span class="mono">{u.variable ? '~' : ''}{money(u.amount, u.currency)}</span>
						</li>
					{/each}
				</ul>
				<a class="more" href="/finance/recurring">All recurring charges <Icon name="chevron_right" /></a>
			{:else}
				<p class="none muted">No recurring charges expected.</p>
			{/if}
		</section>
	</aside>
</div>

<style>
	.hero {
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
		padding: var(--space-5);
	}
	.hero-head {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		gap: var(--space-5);
		flex-wrap: wrap;
	}
	.lead {
		gap: var(--space-3);
	}
	.sides {
		display: flex;
		gap: var(--space-6);
		margin: 0;
	}
	.sides dd {
		margin: 0;
		font-size: var(--text-lg);
	}
	.scope {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		font-size: var(--text-sm);
		color: var(--text-muted);
		cursor: pointer;
	}
	.estate-head {
		gap: var(--space-2);
		margin: -6px calc(var(--space-2) * -1) -6px 0;
	}
	/* Name and value, then equity and actions. */
	.estate {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: 0 var(--space-4);
	}
	.estate .usage {
		flex-wrap: wrap;
		row-gap: 0;
	}
	.estate .bal {
		padding-right: var(--space-2);
	}
	.dated {
		gap: var(--space-2);
		min-width: 0;
	}
	.dated .badge {
		flex: none;
		height: 18px;
	}
	.wide {
		grid-column: 1 / -1;
	}
	.tools {
		grid-column: 2;
		justify-content: flex-end;
		flex: none;
		gap: 0;
	}
	.cols {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 340px;
		gap: var(--space-5);
		align-items: start;
	}
	.total {
		color: var(--text);
	}
	.who {
		gap: 2px;
	}
	.sub {
		font-size: var(--text-xs);
	}
	.bad {
		color: var(--danger);
	}
	.acct {
		gap: var(--space-4);
		padding-right: var(--space-3);
	}
	.bal {
		min-width: 104px;
		text-align: right;
		white-space: nowrap;
	}
	.usage {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		margin-top: var(--space-1);
	}
	.usage .meter {
		width: 96px;
	}
	/* Row actions stay out of the way until the row is pointed at or focused. */
	.quiet {
		opacity: 0;
	}
	.acct:hover .quiet,
	.quiet:focus-visible {
		opacity: 1;
	}
	.due {
		padding-block: var(--space-2);
	}
	.day {
		width: 72px;
		flex: none;
		font-size: var(--text-xs);
	}
	.more {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: var(--space-1);
		padding: var(--space-3) var(--space-4);
		border-top: 1px solid var(--border);
		font-size: var(--text-xs);
		color: var(--text-muted);
	}
	.none {
		padding: var(--space-5);
		font-size: var(--text-sm);
	}
	@media (max-width: 980px) {
		.cols {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	@media (max-width: 560px) {
		.acct :global(.spark) {
			display: none;
		}
		.quiet {
			opacity: 1;
		}
	}
</style>
