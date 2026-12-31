<script lang="ts">
	// Spending by month: one column each, the selected month emphasised, each a link to its month.
	import { monthLabel, monthTitle } from '#lib/finance/dates.ts';
	import { money, moneyCompact } from '#lib/finance/money.ts';
	import type { MonthTotal } from '#lib/finance/spending.ts';
	import { niceTicks } from './chart.ts';

	let { months, selected, href, height = 180 }: { months: MonthTotal[]; selected: string; href: (month: string) => string; height?: number } = $props();

	const MAX_BAR = 24;

	let width = $state(600);
	let hover = $state<number | null>(null);

	/** Average of the months that are over (the last one is usually still running). */
	const average = $derived.by(() => {
		const done = months.slice(0, -1).filter((m) => m.spent > 0);
		return done.length >= 2 ? done.reduce((n, m) => n + m.spent, 0) / done.length : null;
	});
	// The average's label sits in the right margin, clear of the columns.
	const PAD = $derived({ top: 14, right: average === null ? 12 : 66, bottom: 22, left: 52 });
	const plotW = $derived(Math.max(10, width - PAD.left - PAD.right));
	const plotH = $derived(height - PAD.top - PAD.bottom);
	const top = $derived(Math.max(1, ...months.map((m) => m.spent)) * 1.08);
	const ticks = $derived(niceTicks(0, top, 3).filter((t) => t <= top));
	const band = $derived(plotW / Math.max(1, months.length));
	const bar = $derived(Math.min(MAX_BAR, Math.max(4, band - 6)));
	/** Month labels need about 30px each; when columns are closer, label every 2nd or 3rd, counting back from the last. */
	const labelEvery = $derived(Math.max(1, Math.ceil(30 / band)));

	const cx = (i: number) => PAD.left + band * (i + 0.5);
	const y = (v: number) => PAD.top + plotH - (Math.max(0, v) / top) * plotH;
	/** Column with a rounded top and a square foot on the baseline. */
	function column(i: number, v: number): string {
		const x0 = cx(i) - bar / 2;
		const base = PAD.top + plotH;
		const h = base - y(v);
		const r = Math.min(4, bar / 2, h);
		return `M${x0} ${base}V${base - h + r}Q${x0} ${base - h} ${x0 + r} ${base - h}H${x0 + bar - r}Q${x0 + bar} ${base - h} ${x0 + bar} ${base - h + r}V${base}Z`;
	}
</script>

<div class="chart" bind:clientWidth={width}>
	<svg {width} {height} role="group" aria-label="Spending by month">
		{#each ticks as t (t)}
			<line class="grid" x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} />
			<text x={PAD.left - 8} y={y(t)} text-anchor="end" dominant-baseline="middle">{moneyCompact(t)}</text>
		{/each}

		{#each months as m, i (m.month)}
			<a
				href={href(m.month)}
				data-sveltekit-noscroll
				aria-label="{monthTitle(m.month)}: {money(m.spent)} spent"
				aria-current={m.month === selected ? 'true' : undefined}
				onpointerenter={() => (hover = i)}
				onpointerleave={() => (hover = null)}
				onfocus={() => (hover = i)}
				onblur={() => (hover = null)}
			>
				<rect class="hit" x={cx(i) - band / 2} y={PAD.top} width={band} height={plotH + PAD.bottom} />
				{#if m.spent > 0}<path class="bar" class:selected={m.month === selected} class:hover={hover === i} d={column(i, m.spent)} />{/if}
				{#if (months.length - 1 - i) % labelEvery === 0}
					<text class:current={m.month === selected} x={cx(i)} y={height - 4} text-anchor="middle">{monthLabel(m.month)}</text>
				{/if}
			</a>
		{/each}

		{#if average !== null}
			<line class="ref" x1={PAD.left} x2={width - PAD.right} y1={y(average)} y2={y(average)} />
			<text class="ref-label" x={width - PAD.right + 8} y={y(average) - 3}>Average</text>
			<text class="ref-label" x={width - PAD.right + 8} y={y(average) + 11}>{moneyCompact(average)}</text>
		{/if}
	</svg>

	{#if hover !== null}
		{@const m = months[hover]}
		<div class="chart-tip" style="left: {Math.min(Math.max(cx(hover) + bar, 0), Math.max(0, width - 180))}px; top: {PAD.top}px">
			<span>{monthTitle(m.month)}</span>
			<span><strong>{money(m.spent)}</strong> spent</span>
			<span><strong>{money(m.income)}</strong> income</span>
		</div>
	{/if}
</div>

<style>
	.grid {
		stroke: var(--chart-grid);
		stroke-width: 1;
	}
	.hit {
		fill: transparent;
	}
	.bar {
		fill: var(--chart-muted);
		transition: fill var(--transition);
	}
	.bar.hover {
		fill: var(--text-muted);
	}
	.bar.selected {
		fill: var(--chart);
	}
	a:focus-visible {
		outline: none;
	}
	a:focus-visible .hit {
		stroke: var(--focus);
		stroke-width: 2;
	}
	text.current {
		fill: var(--text);
	}
	.ref {
		stroke: var(--text-muted);
		stroke-width: 1.5;
		stroke-dasharray: 6 4;
	}
	.ref-label {
		fill: var(--text-muted);
	}
</style>
