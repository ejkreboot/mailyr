<script lang="ts">
	// Every charge of one recurring series over time: a column per charge, so steps in price show.
	import { dayLabel, dayNumber, monthYearLabel } from '#lib/finance/dates.ts';
	import { money } from '#lib/finance/money.ts';
	import type { Charge } from '#lib/finance/recurring.ts';

	let { charges, currency = 'USD', today, height = 96 }: { charges: Charge[]; currency?: string; today: string; height?: number } = $props();

	const PAD = { top: 18, right: 8, bottom: 20, left: 8 };

	let width = $state(420);
	let hover = $state<number | null>(null);

	const plotW = $derived(Math.max(10, width - PAD.left - PAD.right));
	const plotH = $derived(height - PAD.top - PAD.bottom);
	const start = $derived(dayNumber(charges[0].date));
	const span = $derived(Math.max(1, dayNumber(charges[charges.length - 1].date) - start));
	const top = $derived(Math.max(...charges.map((c) => c.amount)));
	const bar = $derived(Math.min(10, Math.max(2, plotW / charges.length - 3)));

	const cx = (c: Charge) => PAD.left + bar / 2 + ((dayNumber(c.date) - start) / span) * (plotW - bar);
	const h = (c: Charge) => Math.max(2, (c.amount / top) * plotH);
	const last = $derived(charges[charges.length - 1]);
</script>

<div class="chart" bind:clientWidth={width}>
	<svg {width} {height} role="img" aria-label="{charges.length} charges from {dayLabel(charges[0].date, today)} to {dayLabel(last.date, today)}">
		<line class="base" x1={PAD.left} x2={width - PAD.right} y1={PAD.top + plotH + 0.5} y2={PAD.top + plotH + 0.5} />
		{#each charges as c, i (c.id)}
			{@const r = Math.min(2, bar / 2)}
			<g role="presentation" onpointerenter={() => (hover = i)} onpointerleave={() => (hover = null)}>
				<rect class="hit" x={cx(c) - Math.max(bar, plotW / charges.length) / 2} y={PAD.top} width={Math.max(bar, plotW / charges.length)} height={plotH} />
				<rect class="bar" class:latest={i === charges.length - 1} class:hover={hover === i} x={cx(c) - bar / 2} y={PAD.top + plotH - h(c)} width={bar} height={h(c)} rx={r} />
			</g>
		{/each}
		<text x={PAD.left} y={height - 4}>{monthYearLabel(charges[0].date)}</text>
		<text x={width - PAD.right} y={height - 4} text-anchor="end">{monthYearLabel(last.date)}</text>
		{#if hover === null}
			<text class="value" x={Math.min(cx(last), width - PAD.right)} y={PAD.top + plotH - h(last) - 6} text-anchor="end">{money(last.amount, currency)}</text>
		{/if}
	</svg>
	{#if hover !== null}
		{@const c = charges[hover]}
		<div class="chart-tip" style="left: {Math.min(Math.max(cx(c) - 60, 0), Math.max(0, width - 130))}px; top: -34px">
			<span><strong>{money(c.amount, currency)}</strong> {dayLabel(c.date, today)}</span>
		</div>
	{/if}
</div>

<style>
	.base {
		stroke: var(--border-strong);
		stroke-width: 1;
	}
	.hit {
		fill: transparent;
	}
	.bar {
		fill: var(--chart-muted);
	}
	.bar.hover {
		fill: var(--text-muted);
	}
	.bar.latest {
		fill: var(--chart);
	}
	.chart .value {
		fill: var(--text);
	}
</style>
