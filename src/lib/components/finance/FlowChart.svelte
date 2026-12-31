<script lang="ts">
	// Where the money went: income on the left flows through the month's total into
	// spending categories (and what was left over) on the right.
	import { money, moneyRound } from '#lib/finance/money.ts';

	interface Node {
		id: string;
		label: string;
		value: number;
		/** What is left of income after spending. */
		tone?: 'ok' | 'bad';
		/** Selecting it filters the view (categories only). */
		selectable?: boolean;
	}

	let {
		sources,
		targets,
		selected = null,
		onselect
	}: {
		sources: Node[];
		targets: Node[];
		selected?: string | null;
		onselect?: (id: string) => void;
	} = $props();

	const NODE_W = 5;
	const GAP = 8;
	const MIN_H = 2;
	const ROW = 26;

	let width = $state(800);
	let hover = $state<{ side: 'in' | 'out'; id: string } | null>(null);

	const narrow = $derived(width < 620);
	const padL = $derived(narrow ? 108 : 168);
	const padR = $derived(narrow ? 128 : 208);
	const total = $derived(Math.max(1, sources.reduce((n, s) => n + s.value, 0), targets.reduce((n, t) => n + t.value, 0)));
	const rows = $derived(Math.max(sources.length, targets.length));
	const height = $derived(Math.max(220, rows * ROW + 40));

	interface Placed extends Node {
		y: number;
		h: number;
		/** Where its ribbon meets the middle bar. */
		my: number;
		mh: number;
	}

	/** Stacks nodes down a column and their ribbons down the middle bar, both to one scale. */
	function place(nodes: Node[], scale: number, midTop: number): Placed[] {
		const heights = nodes.map((n) => Math.max(MIN_H, n.value * scale));
		const used = heights.reduce((a, b) => a + b, 0) + GAP * Math.max(0, nodes.length - 1);
		let y = (height - used) / 2;
		let my = midTop;
		return nodes.map((n, i) => {
			const placed = { ...n, y, h: heights[i], my, mh: n.value * scale };
			y += heights[i] + GAP;
			my += n.value * scale;
			return placed;
		});
	}

	const layout = $derived.by(() => {
		const scale = (height - 24 - GAP * (rows - 1)) / total;
		const midH = total * scale;
		const midTop = (height - midH) / 2;
		const sumIn = sources.reduce((n, s) => n + s.value, 0) * scale;
		const sumOut = targets.reduce((n, t) => n + t.value, 0) * scale;
		return {
			midTop,
			midH,
			left: place(sources, scale, midTop + (midH - sumIn) / 2),
			right: place(targets, scale, midTop + (midH - sumOut) / 2)
		};
	});

	const xL = $derived(padL);
	const xM = $derived(padL + (width - padL - padR) * 0.4);
	const xR = $derived(width - padR - NODE_W);

	/** A ribbon between two vertical spans. */
	function ribbon(x0: number, y0: number, h0: number, x1: number, y1: number, h1: number): string {
		const c = (x0 + x1) / 2;
		return `M${x0} ${y0}C${c} ${y0} ${c} ${y1} ${x1} ${y1}V${y1 + h1}C${c} ${y1 + h1} ${c} ${y0 + h0} ${x0} ${y0 + h0}Z`;
	}

	const share = (v: number) => `${Math.round((v / total) * 100)}%`;
	const dim = (side: 'in' | 'out', id: string) => (hover ? hover.side !== side || hover.id !== id : selected ? side === 'out' && selected !== id : false);
	const fits = (h: number) => h + GAP >= 13;
</script>

<div class="chart" bind:clientWidth={width}>
	<svg {width} {height} role="group" aria-label="Income flowing into spending categories">
		{#each layout.left as n (n.id)}
			<g class="node" class:dim={dim('in', n.id)} onpointerenter={() => (hover = { side: 'in', id: n.id })} onpointerleave={() => (hover = null)} role="img" aria-label="{n.label}: {money(n.value)}">
				<path class="ribbon" class:bad={n.tone === 'bad'} d={ribbon(xL + NODE_W, n.y, n.h, xM, n.my, n.mh)} />
				<rect class="bar" class:bad={n.tone === 'bad'} x={xL} y={n.y} width={NODE_W} height={n.h} rx="2" />
				<text class="name" x={xL - 10} y={n.y + n.h / 2 - (narrow ? 0 : 0)} text-anchor="end" dominant-baseline="middle">
					<tspan>{n.label.length > (narrow ? 13 : 20) ? n.label.slice(0, narrow ? 12 : 19) + '…' : n.label}</tspan>
					{#if !narrow}<tspan class="amount" dx="8">{moneyRound(n.value)}</tspan>{/if}
				</text>
			</g>
		{/each}

		<rect class="mid" x={xM} y={layout.midTop} width={NODE_W} height={layout.midH} rx="2" />

		{#each layout.right as n (n.id)}
			<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
			<g
				class="node"
				class:dim={dim('out', n.id)}
				class:selectable={n.selectable && !!onselect}
				onpointerenter={() => (hover = { side: 'out', id: n.id })}
				onpointerleave={() => (hover = null)}
				onfocus={() => (hover = { side: 'out', id: n.id })}
				onblur={() => (hover = null)}
				onclick={() => n.selectable && onselect?.(n.id)}
				onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && n.selectable && (e.preventDefault(), onselect?.(n.id))}
				role={n.selectable && onselect ? 'button' : 'img'}
				tabindex={n.selectable && onselect ? 0 : undefined}
				aria-pressed={n.selectable && onselect ? selected === n.id : undefined}
				aria-label="{n.label}: {money(n.value)}, {share(n.value)}"
			>
				<path class="ribbon" class:ok={n.tone === 'ok'} d={ribbon(xM + NODE_W, n.my, n.mh, xR, n.y, n.h)} />
				<rect class="bar" class:ok={n.tone === 'ok'} x={xR} y={n.y} width={NODE_W} height={n.h} rx="2" />
				<rect class="hit" x={xR} y={n.y - GAP / 2} width={padR + NODE_W} height={n.h + GAP} />
				{#if fits(n.h) || hover?.id === n.id}
					<text class="name" x={xR + NODE_W + 10} y={n.y + n.h / 2} dominant-baseline="middle">
						<tspan>{n.label}</tspan>
						<tspan class="amount" dx="8">{moneyRound(n.value)}</tspan>
						{#if !narrow}<tspan class="share" dx="6">{share(n.value)}</tspan>{/if}
					</text>
				{/if}
			</g>
		{/each}
	</svg>
</div>

<style>
	.node {
		transition: opacity var(--transition);
	}
	.node.dim {
		opacity: 0.3;
	}
	.node.selectable {
		cursor: pointer;
	}
	.node:focus-visible {
		outline: none;
	}
	.node:focus-visible .bar {
		stroke: var(--focus);
		stroke-width: 2;
	}
	.ribbon {
		fill: var(--chart);
		opacity: 0.22;
	}
	.bar,
	.mid {
		fill: var(--chart);
	}
	.mid {
		fill: var(--text-muted);
	}
	.ribbon.ok,
	.bar.ok {
		fill: var(--ok);
	}
	.ribbon.bad,
	.bar.bad {
		fill: var(--danger);
	}
	.hit {
		fill: transparent;
	}
	.chart .name {
		font-family: var(--font-ui);
		font-size: var(--text-sm);
		fill: var(--text);
	}
	.chart .amount {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		fill: var(--text-muted);
	}
	.chart .share {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		fill: var(--text-faint);
	}
</style>
