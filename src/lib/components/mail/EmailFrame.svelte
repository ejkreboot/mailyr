<script lang="ts">
	// Renders an email body safely: sandboxed iframe for HTML, escaped+linkified text otherwise.
	import { buildSrcdoc, linkify } from './email.ts';

	let { html, text, allowRemote = false }: { html: string | null; text: string | null; allowRemote?: boolean } = $props();

	let frame = $state<HTMLIFrameElement>();
	let height = $state(240);
	let observer: ResizeObserver | undefined;

	const srcdoc = $derived(html ? buildSrcdoc(html, allowRemote) : '');

	function measure() {
		const doc = frame?.contentDocument;
		if (!doc) return;
		const h = Math.max(doc.documentElement.scrollHeight, doc.body?.scrollHeight ?? 0);
		if (h > 0) height = h + 2;
	}

	function onload() {
		measure();
		observer?.disconnect();
		const doc = frame?.contentDocument;
		if (doc?.body) {
			observer = new ResizeObserver(measure);
			observer.observe(doc.body);
			observer.observe(doc.documentElement);
		}
	}

	$effect(() => {
		const onResize = () => measure();
		window.addEventListener('resize', onResize);
		return () => {
			window.removeEventListener('resize', onResize);
			observer?.disconnect();
		};
	});
</script>

{#if html}
	<iframe
		bind:this={frame}
		class="frame"
		title="Message body"
		sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
		referrerpolicy="no-referrer"
		{srcdoc}
		{onload}
		style="height: {height}px"
	></iframe>
{:else if text}
	<!-- linkify() escapes all input before adding anchors -->
	<div class="plain">{@html linkify(text)}</div>
{:else}
	<p class="muted plain-empty">(This message has no content.)</p>
{/if}

<style>
	.frame {
		display: block;
		width: 100%;
		border: 0;
		border-radius: var(--radius);
		min-height: 120px;
	}
	.plain {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		font-family: var(--font-mono);
		font-size: var(--text-sm);
		line-height: 1.6;
		color: var(--text);
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius);
		padding: var(--space-5);
	}
	.plain :global(a) {
		color: var(--focus);
	}
	.plain-empty {
		padding: var(--space-5);
	}
</style>
