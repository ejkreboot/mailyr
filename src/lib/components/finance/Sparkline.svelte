<script lang="ts">
	// A small trend line with no axes; the numbers beside it carry the values.
	import { linePath } from './chart.ts';

	let { values, width = 96, height = 26, label }: { values: number[]; width?: number; height?: number; label: string } = $props();

	const geometry = $derived.by(() => {
		const min = Math.min(...values);
		const max = Math.max(...values);
		const span = max - min;
		const px = (i: number) => 3 + (i / Math.max(1, values.length - 1)) * (width - 6);
		// A level history sits mid-height rather than on the floor.
		const py = (v: number) => (span ? 3 + (1 - (v - min) / span) * (height - 6) : height / 2);
		return { d: linePath(values.map((v, i) => [px(i), py(v)])), endX: px(values.length - 1), endY: py(values[values.length - 1]) };
	});
</script>

<svg class="spark" {width} {height} role="img" aria-label={label}>
	<path d={geometry.d} />
	<circle cx={geometry.endX} cy={geometry.endY} r="2.5" />
</svg>

<style>
	.spark {
		display: block;
		flex: none;
		overflow: visible;
	}
	path {
		fill: none;
		stroke: var(--chart-muted);
		stroke-width: 1.5;
		stroke-linejoin: round;
		stroke-linecap: round;
	}
	circle {
		fill: var(--chart);
	}
</style>
