<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import FlowChart from '#lib/components/finance/FlowChart.svelte';
	import LineChart from '#lib/components/finance/LineChart.svelte';
	import MonthBars from '#lib/components/finance/MonthBars.svelte';
	import { financeCall } from '#lib/components/finance/api.ts';
	import { CATEGORIES, category, plaidCategory } from '#lib/finance/categories.ts';
	import { dayLabel, daysInMonth, monthLabel, monthTitle, shiftMonth } from '#lib/finance/dates.ts';
	import { money, moneyCompact, moneyRound, percentChange } from '#lib/finance/money.ts';
	import type { SpendTxn } from '#lib/finance/spending.ts';
	import { plural } from '#lib/format.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	/** Categories and income sources drawn in the flow before the rest is folded together. */
	const FLOW_CATEGORIES = 7;
	const FLOW_SOURCES = 3;
	const PAGE = 60;

	let filter = $state<string | null>(null);
	let search = $state('');
	let shown = $state(PAGE);
	let saving = $state<string | null>(null);
	let error = $state<string | null>(null);

	const s = $derived(data.summary);
	const cur = $derived(data.currency);
	const isCurrent = $derived(data.month === data.current);
	const previous = $derived(shiftMonth(data.month, -1));
	const net = $derived(s.income - s.spent);

	// A new month starts with a clean slate.
	$effect(() => {
		data.month;
		filter = null;
		search = '';
		shown = PAGE;
	});

	/** Days of the month that have happened. */
	const elapsed = $derived(isCurrent ? +data.today.slice(8, 10) : daysInMonth(data.month));
	/** What the month before had spent by the same day (its whole total, for a finished month). */
	const before = $derived.by(() => {
		const point = s.pace[Math.min(elapsed, daysInMonth(previous)) - 1];
		return point?.previous ?? null;
	});
	const spentChange = $derived(before ? percentChange(s.spent, before) : null);

	const positive = $derived(s.categories.filter((c) => c.total > 0));
	const maxCategory = $derived(Math.max(1, ...positive.map((c) => c.total)));

	const flow = $derived.by(() => {
		const sources = s.incomeSources.slice(0, FLOW_SOURCES).map((x) => ({ id: `in:${x.name}`, label: x.name, value: x.total }));
		const otherIncome = s.incomeSources.slice(FLOW_SOURCES).reduce((n, x) => n + x.total, 0);
		if (otherIncome > 0) sources.push({ id: 'in:other', label: 'Other income', value: otherIncome });
		const targets = positive.slice(0, FLOW_CATEGORIES).map((c) => ({ id: c.id, label: category(c.id).label, value: c.total, selectable: true }));
		const rest = positive.slice(FLOW_CATEGORIES).reduce((n, c) => n + c.total, 0);
		const spent = targets.reduce((n, t) => n + t.value, 0) + rest;
		const income = sources.reduce((n, x) => n + x.value, 0);
		return {
			sources: [...sources, ...(spent > income ? [{ id: 'in:balance', label: 'From savings', value: spent - income, tone: 'bad' as const }] : [])],
			targets: [
				...targets,
				...(rest > 0 ? [{ id: 'out:rest', label: 'Everything else', value: rest }] : []),
				...(income > spent ? [{ id: 'out:left', label: 'Left over', value: income - spent, tone: 'ok' as const }] : [])
			]
		};
	});

	const paceLabels = $derived(s.pace.map((p) => dayLabel(`${data.month}-${String(Math.min(p.day, daysInMonth(data.month))).padStart(2, '0')}`, data.today)));
	const hasPrevious = $derived(s.pace.some((p) => p.previous !== null));

	const query = $derived(search.trim().toLowerCase());
	const rows = $derived(
		s.transactions.filter((t) => (!filter || t.category === filter) && (!query || t.merchant.toLowerCase().includes(query) || t.name.toLowerCase().includes(query)))
	);
	const rowsTotal = $derived(rows.reduce((n, t) => n + t.amount, 0));

	const monthHref = (m: string) => (m === data.current ? '?' : `?m=${m}`);
	const toggle = (id: string) => {
		filter = filter === id ? null : id;
		shown = PAGE;
	};

	/** How a category compares with its usual month, when the difference is worth a glance. */
	function versusTypical(total: number, typical: number | null): { text: string; tone: 'good' | 'bad' | '' } | null {
		if (typical === null) return null;
		const diff = total - typical;
		if (Math.abs(diff) < 1) return null;
		const notable = Math.abs(diff) >= 25 && Math.abs(diff) >= typical * 0.2;
		return { text: `${diff > 0 ? '+' : '−'}${moneyRound(Math.abs(diff), cur)}`, tone: notable ? (diff > 0 ? 'bad' : 'good') : '' };
	}

	async function recategorize(t: SpendTxn, id: string) {
		saving = t.merchant_key;
		error = null;
		try {
			// Choosing the automatic category removes the rule rather than pinning it.
			await financeCall('categories', { merchant: t.merchant_key, category: id === plaidCategory(t.pfc_primary, t.pfc_detailed) ? null : id });
		} catch (e) {
			error = e instanceof Error ? e.message : 'Could not change the category.';
		} finally {
			saving = null;
		}
	}
</script>

<div class="row monthbar">
	{#if data.month > data.earliest}
		<a class="icon-btn" href={monthHref(previous)} aria-label="Previous month" data-sveltekit-noscroll><Icon name="chevron_left" /></a>
	{:else}
		<span class="icon-btn off" aria-hidden="true"><Icon name="chevron_left" /></span>
	{/if}
	<h2 class="month">{monthTitle(data.month)}</h2>
	{#if !isCurrent}
		<a class="icon-btn" href={monthHref(shiftMonth(data.month, 1))} aria-label="Next month" data-sveltekit-noscroll><Icon name="chevron_right" /></a>
		<a class="btn btn-sm" href="?" data-sveltekit-noscroll>This month</a>
	{:else}
		<span class="icon-btn off" aria-hidden="true"><Icon name="chevron_right" /></span>
	{/if}
</div>

{#if error}<div class="alert alert-error"><Icon name="error" /> {error}</div>{/if}

<section class="stat-grid" aria-label="Totals">
	<div class="card stat">
		<span class="eyebrow">Spent</span>
		<span class="stat-value">{money(s.spent, cur)}</span>
		<span class="stat-note">
			{#if spentChange}
				<span class="delta" class:bad={s.spent > before! * 1.05} class:good={s.spent < before! * 0.95}>{spentChange}</span>
				vs {monthLabel(previous)}{isCurrent ? ' by this day' : ''}
			{/if}
		</span>
	</div>
	<div class="card stat">
		<span class="eyebrow">Income</span>
		<span class="stat-value">{money(s.income, cur)}</span>
		<span class="stat-note">{#if s.incomeSources.length}{plural(s.incomeSources.length, 'source')}{/if}</span>
	</div>
	<div class="card stat">
		<span class="eyebrow">{net >= 0 ? 'Left over' : 'Overspent'}</span>
		<span class="stat-value">{money(Math.abs(net), cur)}</span>
		<span class="stat-note">
			{#if s.income > 0}
				<span class="delta" class:good={net > 0} class:bad={net < 0}>{Math.round((Math.abs(net) / s.income) * 100)}%</span> of income
			{/if}
		</span>
	</div>
	<div class="card stat">
		<span class="eyebrow">Per day</span>
		<span class="stat-value">{money(elapsed ? s.spent / elapsed : 0, cur)}</span>
		<span class="stat-note">{plural(elapsed, 'day')}</span>
	</div>
</section>

{#if s.transactions.length === 0}
	<section class="panel">
		<div class="empty-state">
			<Icon name="receipt_long" />
			<p>No transactions in {monthTitle(data.month)}.</p>
		</div>
	</section>
{:else}
	{#if flow.targets.length && flow.sources.length}
		<section class="panel flow">
			<div class="panel-header">
				<h2 class="eyebrow">Flow</h2>
				{#if filter}<button class="btn btn-sm" onclick={() => (filter = null)}><Icon name="close" /> {category(filter).label}</button>{/if}
			</div>
			<div class="pad">
				<FlowChart sources={flow.sources} targets={flow.targets} selected={filter} onselect={toggle} />
			</div>
		</section>
	{/if}

	<div class="cols">
		<section class="panel">
			<div class="panel-header">
				<h2 class="eyebrow">Categories</h2>
				<span class="count">vs 3-month average</span>
			</div>
			<ul class="list cats">
				{#each positive as c (c.id)}
					{@const info = category(c.id)}
					{@const vs = versusTypical(c.total, c.typical)}
					<li>
						<button class="cat" class:on={filter === c.id} aria-pressed={filter === c.id} onclick={() => toggle(c.id)}>
							<Icon name={info.icon} />
							<span class="cat-main">
								<span class="spread">
									<span class="truncate">{info.label}</span>
									<span class="mono">{money(c.total, cur)}</span>
								</span>
								<span class="track"><span class="fill" style="width: {(c.total / maxCategory) * 100}%"></span></span>
							</span>
							<span class="mono vs {vs?.tone ?? ''}">{vs?.text ?? ''}</span>
						</button>
					</li>
				{/each}
			</ul>
		</section>

		<div class="stack">
			<section class="panel">
				<div class="panel-header">
					<h2 class="eyebrow">Pace</h2>
					{#if hasPrevious}
						<div class="legend">
							<span><span class="chart-key"></span>{monthLabel(data.month)}</span>
							<span><span class="chart-key" style="--key: var(--chart-muted)"></span>{monthLabel(previous)}</span>
						</div>
					{/if}
				</div>
				<div class="pad">
					<LineChart
						series={[
							{ name: monthLabel(data.month), values: s.pace.map((p) => p.current) },
							...(hasPrevious ? [{ name: monthLabel(previous), values: s.pace.map((p) => p.previous), muted: true }] : [])
						]}
						labels={paceLabels}
						format={(v) => money(v, cur)}
						axisFormat={(v) => moneyCompact(v, cur)}
						height={180}
						zero
						label="Cumulative spending by day, {monthTitle(data.month)} and the month before"
					/>
				</div>
			</section>
			{#if data.trend.length > 1}
				<section class="panel">
					<div class="panel-header"><h2 class="eyebrow">By month</h2></div>
					<div class="pad">
						<MonthBars months={data.trend} selected={data.month} href={monthHref} height={170} />
					</div>
				</section>
			{/if}
		</div>
	</div>

	<section class="panel">
		<div class="toolbar controls">
			<input class="input search" type="search" placeholder="Search transactions" bind:value={search} aria-label="Search transactions" oninput={() => (shown = PAGE)} />
			{#if filter}
				<button class="btn btn-sm" onclick={() => (filter = null)} title="Clear filter"><Icon name={category(filter).icon} /> {category(filter).label} <Icon name="close" /></button>
			{/if}
			<span class="grow"></span>
			<span class="mono muted tally">{plural(rows.length, 'transaction')}{filter || query ? ` · ${money(rowsTotal, cur)}` : ''}</span>
		</div>
		{#if rows.length === 0}
			<div class="empty-state"><p>Nothing matches.</p></div>
		{:else}
			<div class="scroll">
				<table class="table">
					<thead>
						<tr>
							<th>Date</th>
							<th>Merchant</th>
							<th class="wide-only">Account</th>
							<th>Category</th>
							<th class="num">Amount</th>
						</tr>
					</thead>
					<tbody>
						{#each rows.slice(0, shown) as t (t.id)}
							<tr>
								<td class="mono faint nowrap">{dayLabel(t.date, data.today)}</td>
								<td>
									<span class="merchant" title={t.name}>
										<span class="truncate">{t.merchant}</span>
										{#if t.pending}<span class="badge pending">Pending</span>{/if}
									</span>
								</td>
								<td class="wide-only faint mono sub nowrap">{data.accounts[t.account_id] ?? ''}</td>
								<td>
									<label class="pick">
										<Icon name={category(t.category).icon} />
										<select
											class="pick-select"
											aria-label="Category for {t.merchant}"
											value={t.category}
											disabled={saving === t.merchant_key}
											onchange={(e) => recategorize(t, e.currentTarget.value)}
										>
											{#each CATEGORIES as c (c.id)}<option value={c.id}>{c.label}</option>{/each}
										</select>
									</label>
								</td>
								<td class="num mono nowrap" class:in={t.amount < 0}>{t.amount < 0 ? '+' : ''}{money(Math.abs(t.amount), t.currency)}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
			{#if rows.length > shown}
				<div class="toolbar pager">
					<span class="grow"></span>
					<button class="btn btn-sm" onclick={() => (shown = rows.length)}>Show all {rows.length}</button>
				</div>
			{/if}
		{/if}
	</section>
{/if}

<style>
	.monthbar {
		gap: var(--space-1);
	}
	.month {
		min-width: 9.5em;
		text-align: center;
		font-size: var(--text-md);
		font-weight: 400;
	}
	.off {
		opacity: 0.25;
		pointer-events: none;
	}
	.pad {
		padding: var(--space-4) var(--space-5);
	}
	.cols {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		gap: var(--space-5);
		align-items: start;
	}
	.cats {
		padding: var(--space-2);
	}
	.cat {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) 72px;
		align-items: center;
		gap: var(--space-3);
		width: 100%;
		padding: var(--space-2) var(--space-3);
		border: 0;
		border-radius: var(--radius);
		background: transparent;
		color: var(--text);
		font: inherit;
		font-size: var(--text-sm);
		text-align: left;
		cursor: pointer;
		transition: background var(--transition);
	}
	.cat:hover {
		background: var(--surface-2);
	}
	.cat.on {
		background: var(--chart-soft);
	}
	.cat :global(.icon) {
		color: var(--text-muted);
	}
	.cat-main {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		min-width: 0;
	}
	.track {
		display: block;
		height: 4px;
	}
	.fill {
		display: block;
		height: 100%;
		min-width: 2px;
		border-radius: 0 var(--radius-pill) var(--radius-pill) 0;
		background: var(--chart);
	}
	.vs {
		text-align: right;
		font-size: var(--text-xs);
		color: var(--text-faint);
		white-space: nowrap;
	}
	.vs.bad {
		color: var(--danger);
	}
	.vs.good {
		color: var(--ok);
	}
	.controls {
		gap: var(--space-3);
		flex-wrap: wrap;
	}
	.search {
		max-width: 320px;
		height: 34px;
	}
	.tally {
		font-size: var(--text-xs);
	}
	.scroll {
		overflow-x: auto;
	}
	.num {
		text-align: right;
	}
	.nowrap {
		white-space: nowrap;
	}
	.in {
		color: var(--ok);
	}
	.merchant {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		max-width: 340px;
	}
	.table td {
		padding-block: var(--space-2);
	}
	.sub {
		font-size: var(--text-xs);
	}
	.pending {
		flex: none;
		height: 18px;
	}
	.pick {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		color: var(--text-muted);
	}
	.pick-select {
		appearance: none;
		padding: var(--space-1) var(--space-2);
		margin-left: calc(var(--space-2) * -1);
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--text);
		font: inherit;
		font-size: var(--text-sm);
		cursor: pointer;
	}
	.pick-select:hover,
	.pick-select:focus {
		border-color: var(--border-strong);
		background: var(--bg-elevated);
	}
	@media (max-width: 980px) {
		.cols {
			grid-template-columns: minmax(0, 1fr);
		}
		.wide-only {
			display: none;
		}
	}
	@media (max-width: 560px) {
		.flow {
			display: none;
		}
	}
</style>
