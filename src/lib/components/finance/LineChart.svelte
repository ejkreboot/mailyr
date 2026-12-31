<script lang="ts">
	// Line chart over evenly spaced points: a crosshair finds the point, the tooltip reads every series.
	import { linePath, niceTicks } from './chart.ts';

	interface Series {
		name: string;
		/** One value per label; null where there is none. */
		values: (number | null)[];
		/** Context rather than the subject: drawn in gray. */
		muted?: boolean;
	}

	let {
		series,
		labels,
		format,
		axisFormat = format,
		height = 200,
		zero = false,
		area = false,
		label
	}: {
		series: Series[];
		/** Tooltip heading for each point. */
		labels: string[];
		format: (value: number) => string;
		axisFormat?: (value: number) => string;
		height?: number;
		/** Start the value axis at zero. */
		zero?: boolean;
		/** Wash under the first series. */
		area?: boolean;
		/** Accessible name. */
		label: string;
	} = $props();

	const PAD = { top: 10, right: 12, bottom: 22, left: 52 };

	let width = $state(600);
	let hover = $state<number | null>(null);

	const count = $derived(labels.length);
	const plotW = $derived(Math.max(10, width - PAD.left - PAD.right));
	const plotH = $derived(height - PAD.top - PAD.bottom);

	const domain = $derived.by(() => {
		const all = series.flatMap((s) => s.values).filter((v): v is number => v !== null);
		let min = all.length ? Math.min(...all) : 0;
		let max = all.length ? Math.max(...all) : 1;
		if (zero) min = Math.min(0, min);
		const pad = (max - min || Math.abs(max) || 1) * 0.08;
		return { min: zero && min === 0 ? 0 : min - pad, max: max + pad };
	});
	const ticks = $derived(niceTicks(domain.min, domain.max, 3).filter((t) => t >= domain.min && t <= domain.max));

	const x = (i: number) => PAD.left + (count > 1 ? (i / (count - 1)) * plotW : plotW / 2);
	const y = (v: number) => PAD.top + plotH - ((v - domain.min) / (domain.max - domain.min || 1)) * plotH;

	const paths = $derived(series.map((s) => linePath(s.values.map((v, i) => [x(i), v === null ? null : y(v)]))));
	const areaPath = $derived.by(() => {
		if (!area || !series.length) return '';
		const pts = series[0].values.map((v, i) => [x(i), v] as const).filter((p): p is readonly [number, number] => p[1] !== null);
		if (pts.length < 2) return '';
		const base = PAD.top + plotH;
		return `M${pts[0][0].toFixed(1)} ${base}` + pts.map(([px, v]) => `L${px.toFixed(1)} ${y(v).toFixed(1)}`).join('') + `L${pts[pts.length - 1][0].toFixed(1)} ${base}Z`;
	});
	/** Index of the last point of each series, for its end marker. */
	const ends = $derived(series.map((s) => s.values.findLastIndex((v) => v !== null)));
	/** A few evenly spaced labels along the bottom. */
	const xTicks = $derived.by(() => {
		const n = Math.min(count, width < 420 ? 3 : 5);
		return n < 2 ? [0] : Array.from({ length: n }, (_, i) => Math.round((i / (n - 1)) * (count - 1)));
	});

	function move(e: PointerEvent) {
		const rect = (e.currentTarget as SVGElement).getBoundingClientRect();
		const ratio = (e.clientX - rect.left - PAD.left) / plotW;
		hover = Math.max(0, Math.min(count - 1, Math.round(ratio * (count - 1))));
	}

	function key(e: KeyboardEvent) {
		if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
		e.preventDefault();
		const from = hover ?? count - 1;
		hover = Math.max(0, Math.min(count - 1, from + (e.key === 'ArrowLeft' ? -1 : 1)));
	}
</script>

<!-- The arrow keys step through the points, as the pointer does. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div class="chart" bind:clientWidth={width} role="img" aria-label={label} tabindex="0" onkeydown={key} onblur={() => (hover = null)}>
	<svg {width} {height} role="presentation" onpointermove={move} onpointerleave={() => (hover = null)}>
		{#each ticks as t (t)}
			<line class="grid" x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} />
			<text x={PAD.left - 8} y={y(t)} text-anchor="end" dominant-baseline="middle">{axisFormat(t)}</text>
		{/each}
		{#each xTicks as i (i)}
			<text x={x(i)} y={height - 4} text-anchor={i === 0 ? 'start' : i === count - 1 ? 'end' : 'middle'}>{labels[i]}</text>
		{/each}

		{#if areaPath}<path class="area" d={areaPath} />{/if}
		<!-- Context first, the subject on top. -->
		{#each series as s, i (s.name)}
			{#if s.muted}<path class="line muted" d={paths[i]} />{/if}
		{/each}
		{#each series as s, i (s.name)}
			{#if !s.muted}
				<path class="line" d={paths[i]} />
				{#if ends[i] >= 0 && hover === null}
					<circle class="dot" cx={x(ends[i])} cy={y(s.values[ends[i]]!)} r="4" />
				{/if}
			{/if}
		{/each}

		{#if hover !== null}
			<line class="cross" x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + plotH} />
			{#each series as s (s.name)}
				{@const v = s.values[hover]}
				{#if v !== null && v !== undefined}<circle class="dot" class:muted={s.muted} cx={x(hover)} cy={y(v)} r="4" />{/if}
			{/each}
		{/if}
	</svg>

	{#if hover !== null}
		<!-- The readout sits on the side of the crosshair with more room, off the line it describes. -->
		<div class="chart-tip" style="{x(hover) > width / 2 ? `right: ${width - x(hover) + 12}px` : `left: ${x(hover) + 12}px`}; top: {PAD.top}px">
			<span>{labels[hover]}</span>
			{#each series as s (s.name)}
				{@const v = s.values[hover]}
				{#if v !== null && v !== undefined}
					<span class="tip-row">
						<span class="chart-key" style="--key: {s.muted ? 'var(--chart-muted)' : 'var(--chart)'}"></span>
						<strong>{format(v)}</strong>
						{#if series.length > 1}{s.name}{/if}
					</span>
				{/if}
			{/each}
		</div>
	{/if}
</div>

<style>
	.grid {
		stroke: var(--chart-grid);
		stroke-width: 1;
	}
	.line {
		fill: none;
		stroke: var(--chart);
		stroke-width: 2;
		stroke-linejoin: round;
		stroke-linecap: round;
	}
	.line.muted {
		stroke: var(--chart-muted);
	}
	.area {
		fill: var(--chart-soft);
	}
	.dot {
		fill: var(--chart);
		stroke: var(--surface);
		stroke-width: 2;
	}
	.dot.muted {
		fill: var(--chart-muted);
	}
	.cross {
		stroke: var(--border-strong);
		stroke-width: 1;
	}
	.tip-row {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}
</style>
