<script lang="ts" module>
	export interface SenderNotice {
		kind: 'ok' | 'warn' | 'error';
		text: string;
		/** Manual unsubscribe pages the user still has to visit. */
		links?: { href: string; label: string }[];
	}
</script>

<script lang="ts">
	// Selection-driven sender actions: sweep all mail from the selected senders, and
	// unsubscribe from the ones that carry a List-Unsubscribe header.
	import { invalidate } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import { actOnSenders } from '#lib/api.ts';
	import { plural, senderLabel } from '#lib/format.ts';
	import { unsubscribeSender } from './unsubscribe-client.ts';
	import type { MessageRow } from '#lib/types.ts';

	let {
		rows,
		disabled = false,
		onresult,
		ondone
	}: {
		/** The currently selected messages. */
		rows: MessageRow[];
		disabled?: boolean;
		onresult: (notice: SenderNotice) => void;
		/** Called after an action that changed mail, so the page can clear its selection. */
		ondone?: () => void;
	} = $props();

	let busy = $state<'sweep' | 'unsub' | null>(null);

	/** Unique senders among the selection, keyed by lowercased address. */
	const senders = $derived.by(() => {
		const map = new Map<string, { address: string; label: string; canUnsub: boolean }>();
		for (const m of rows) {
			const address = m.from_address.toLowerCase();
			const prev = map.get(address);
			map.set(address, {
				address,
				label: prev?.label ?? senderLabel(m.from_name, m.from_address),
				canUnsub: (prev?.canUnsub ?? false) || !!m.list_unsubscribe
			});
		}
		return [...map.values()];
	});
	const unsubSenders = $derived(senders.filter((s) => s.canUnsub));

	function who(list: typeof senders) {
		return list.length === 1 ? list[0].label : plural(list.length, 'sender');
	}
	function titleFor(list: typeof senders) {
		return list.map((s) => s.address).join('\n');
	}

	async function sweep() {
		if (busy || disabled || !senders.length) return;
		const target = senders.length === 1 ? senders[0].address : `${plural(senders.length, 'sender')}:\n\n${titleFor(senders)}`;
		if (!confirm(`Move all mail from ${target}\n\nto trash? This covers inbox, archive and spam. Trash is recoverable.`)) return;
		busy = 'sweep';
		try {
			const { count } = await actOnSenders(
				senders.map((s) => s.address),
				{ type: 'move', to: 'trash' }
			);
			onresult({ kind: 'ok', text: `${plural(count, 'message')} from ${who(senders)} moved to trash.` });
			ondone?.();
		} catch (e) {
			onresult({ kind: 'error', text: e instanceof Error ? e.message : 'Delete failed' });
		} finally {
			busy = null;
		}
	}

	async function unsubscribe() {
		if (busy || disabled || !unsubSenders.length) return;
		busy = 'unsub';
		const done: string[] = [];
		const failed: string[] = [];
		const links: { href: string; label: string }[] = [];
		try {
			for (const s of unsubSenders) {
				const r = await unsubscribeSender(s.address, { refresh: false });
				if (r.status === 'success') done.push(s.label);
				else if (r.status === 'manual' && r.url) links.push({ href: r.url, label: s.label });
				else failed.push(`${s.label}: ${r.message ?? 'failed'}`);
			}
		} finally {
			await invalidate('app:mail');
			busy = null;
		}

		const parts: string[] = [];
		if (done.length) parts.push(`Unsubscribed from ${done.length === 1 ? done[0] : plural(done.length, 'sender')}.`);
		if (links.length) parts.push(`${plural(links.length, 'sender')} need${links.length === 1 ? 's' : ''} a visit to finish:`);
		if (failed.length) parts.unshift(`Could not unsubscribe — ${failed.join('; ')}.`);
		const kind = failed.length && !done.length && !links.length ? 'error' : failed.length || links.length ? 'warn' : 'ok';
		onresult({ kind, text: parts.join(' '), links: links.length ? links : undefined });
		if (done.length || links.length) ondone?.();
	}
</script>

{#if senders.length}
	<span class="toolbar-sep" aria-hidden="true"></span>
	<button
		class="btn btn-sm btn-danger"
		disabled={disabled || busy !== null}
		title="Move all mail from {titleFor(senders)} to trash"
		onclick={sweep}
	>
		{#if busy === 'sweep'}<span class="spinner"></span>{:else}<Icon name="delete_sweep" />{/if}
		{senders.length === 1 ? 'Delete from sender' : `Delete from ${senders.length} senders`}
	</button>
	{#if unsubSenders.length}
		<button
			class="btn btn-sm"
			disabled={disabled || busy !== null}
			title="Unsubscribe from {titleFor(unsubSenders)}"
			onclick={unsubscribe}
		>
			{#if busy === 'unsub'}<span class="spinner"></span>{:else}<Icon name="unsubscribe" />{/if}
			{unsubSenders.length === 1 ? 'Unsubscribe' : `Unsubscribe (${unsubSenders.length})`}
		</button>
	{/if}
{/if}
