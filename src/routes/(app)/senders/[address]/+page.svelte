<script lang="ts">
	import { enhance } from '$app/forms';
	import Icon from '#lib/components/Icon.svelte';
	import MessageList from '#lib/components/MessageList.svelte';
	import { actOnMessages, actOnSender } from '#lib/api.ts';
	import { longDate, shortDate, senderLabel, plural } from '#lib/format.ts';
	import { unsubscribeSender, openUnsubscribePage } from '#lib/components/senders/unsubscribe-client.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let selected = $state<string[]>([]);
	let alsoDelete = $state(false);
	let busy = $state<string | null>(null);
	let notice = $state<{ kind: 'ok' | 'error'; text: string } | null>(null);

	const s = $derived(data.summary);
	const pages = $derived(Math.max(1, Math.ceil(data.total / data.pageSize)));
	const blocked = $derived(data.rule === 'block');
	const canUnsub = $derived(!!s?.can_unsubscribe && s.unsubscribe_status !== 'success');
	const base = $derived(`/senders/${encodeURIComponent(data.address)}`);

	$effect(() => {
		// Drop selections that are no longer on screen after a refresh.
		const ids = new Set(data.messages.map((m) => m.id));
		if (selected.some((id) => !ids.has(id))) selected = selected.filter((id) => ids.has(id));
	});

	async function run(key: string, fn: () => Promise<string>) {
		if (busy) return;
		busy = key;
		notice = null;
		try {
			notice = { kind: 'ok', text: await fn() };
		} catch (e) {
			notice = { kind: 'error', text: e instanceof Error ? e.message : 'Action failed' };
		} finally {
			busy = null;
		}
	}

	function doUnsubscribe() {
		return run('unsub', async () => {
			const r = await unsubscribeSender(data.address, { then: alsoDelete ? 'trash' : undefined });
			if (r.status === 'manual' && r.url) {
				openUnsubscribePage(r.url);
				return `Opened the unsubscribe page. Confirm there to finish.${r.moved ? ` ${plural(r.moved, 'message')} moved to trash.` : ''}`;
			}
			if (r.status !== 'success') throw new Error(r.message ?? 'Unsubscribe failed');
			return `${r.message ?? 'Unsubscribed.'}${r.moved ? ` ${plural(r.moved, 'message')} moved to trash.` : ''}`;
		});
	}

	function moveAll(to: 'archive' | 'trash') {
		if (to === 'trash' && !confirm(`Move all ${plural(s?.message_count ?? 0, 'message')} from ${data.address} to trash? Trash is recoverable.`)) return;
		return run(to, async () => {
			const r = await actOnSender(data.address, { type: 'move', to });
			return `${plural(r.count, 'message')} moved to ${to}.`;
		});
	}

	function bulk(key: string, act: Parameters<typeof actOnMessages>[1], text: string, confirmText?: string) {
		if (confirmText && !confirm(confirmText)) return;
		const ids = [...selected];
		return run(key, async () => {
			const r = await actOnMessages(ids, act);
			selected = [];
			return `${plural(r.count, 'message')} ${text}`;
		});
	}

	const methodLabel = { 'one-click': 'One-click', mailto: 'Email', http: 'Web page' } as const;
	const statusCls = { success: 'badge-ok', manual: 'badge-warn', pending: 'badge-warn', failed: 'badge-danger' } as const;
</script>

<svelte:head><title>{s ? senderLabel(s.from_name, s.from_address) : data.address} · Senders · Mailyr</title></svelte:head>

<div class="page">
	<a class="muted back" href="/senders"><Icon name="arrow_back" /> All senders</a>

	{#if form?.message}
		<div class="alert" class:alert-error={!form.ok} class:alert-ok={form.ok}><Icon name={form.ok ? 'check_circle' : 'error'} /> {form.message}</div>
	{/if}
	{#if notice}
		<div class="alert" class:alert-error={notice.kind === 'error'} class:alert-ok={notice.kind === 'ok'}>
			<Icon name={notice.kind === 'ok' ? 'check_circle' : 'error'} /> {notice.text}
		</div>
	{/if}

	{#if !s}
		<div class="panel">
			<div class="empty-state">
				<span class="logo" style="--logo-size: 34px"></span>
				<p>No mail from <span class="mono">{data.address}</span> in your inbox, archive or spam.</p>
				<a class="btn" href="/senders">Back to senders</a>
			</div>
		</div>
	{:else}
		<header class="page-header">
			<div class="stack" style="gap: var(--space-2); min-width: 0">
				<span class="eyebrow">Sender</span>
				<h1 class="page-title truncate">{senderLabel(s.from_name, s.from_address)}</h1>
				<div class="row meta">
					<span class="mono muted">{s.from_address}</span>
					<span class="badge">{s.from_domain}</span>
					{#if s.is_mailing_list || s.can_unsubscribe}<span class="badge">List</span>{/if}
					{#if s.unsubscribe_status === 'success'}<span class="badge badge-ok">Unsubscribed</span>{/if}
					{#if blocked}<span class="badge badge-danger">Blocked</span>{/if}
				</div>
			</div>
		</header>

		<section class="stats">
			<div class="card stat"><span class="eyebrow">Messages</span><span class="mono num">{s.message_count.toLocaleString()}</span></div>
			<div class="card stat"><span class="eyebrow">Unread</span><span class="mono num">{s.unread_count.toLocaleString()}</span></div>
			<div class="card stat"><span class="eyebrow">First seen</span><span class="mono">{shortDate(s.first_sent_at)}</span></div>
			<div class="card stat"><span class="eyebrow">Last seen</span><span class="mono">{shortDate(s.last_sent_at)}</span></div>
		</section>

		<section class="panel">
			<div class="panel-header"><h2>Actions</h2></div>
			<div class="stack actions">
				<div class="row wrap">
					{#if canUnsub}
						<button class="btn btn-danger" disabled={busy !== null} onclick={doUnsubscribe}>
							{#if busy === 'unsub'}<span class="spinner"></span>{:else}<Icon name="unsubscribe" />{/if} Unsubscribe
						</button>
						<label class="row check">
							<input type="checkbox" class="checkbox" bind:checked={alsoDelete} />
							<span class="muted">Also delete existing mail (to trash)</span>
						</label>
					{:else if s.unsubscribe_status === 'success'}
						<span class="muted"><Icon name="check_circle" /> Already unsubscribed</span>
					{:else}
						<span class="muted">No unsubscribe information available</span>
					{/if}
				</div>
				<div class="row wrap">
					<button class="btn" disabled={busy !== null} onclick={() => moveAll('archive')}><Icon name="archive" /> Archive all</button>
					<button class="btn" disabled={busy !== null} onclick={() => moveAll('trash')}><Icon name="delete" /> Delete all</button>
					<form
						method="POST"
						action={blocked ? '?/unblock' : '?/block'}
						use:enhance={({ cancel }) => {
							if (!blocked && !confirm(`Block ${data.address}? Existing mail moves to trash and future mail goes straight to trash.`)) cancel();
						}}
					>
						<button class="btn" class:btn-danger={!blocked} disabled={busy !== null}>
							<Icon name={blocked ? 'check_circle' : 'block'} /> {blocked ? 'Unblock' : 'Block'}
						</button>
					</form>
					<a class="btn btn-ghost" href="/compose?to={encodeURIComponent(data.address)}"><Icon name="edit" /> Compose to sender</a>
				</div>
				<p class="hint">Delete moves mail to trash, where it can be recovered.</p>
			</div>
		</section>
	{/if}

	{#if s || data.messages.length}
		<section class="panel">
			<div class="toolbar wrap">
				{#if selected.length}
					<span class="mono">{selected.length} selected</span>
					<button class="btn btn-sm" disabled={busy !== null} onclick={() => bulk('b-archive', { type: 'move', to: 'archive' }, 'archived.')}><Icon name="archive" /> Archive</button>
					<button class="btn btn-sm" disabled={busy !== null} onclick={() => bulk('b-delete', { type: 'move', to: 'trash' }, 'moved to trash.', `Move ${plural(selected.length, 'message')} to trash? Trash is recoverable.`)}><Icon name="delete" /> Delete</button>
					<button class="btn btn-sm" disabled={busy !== null} onclick={() => bulk('b-read', { type: 'read', value: true }, 'marked read.')}><Icon name="drafts" /> Mark read</button>
				{:else}
					<span class="eyebrow">Messages</span>
					<span class="count">{data.total}</span>
				{/if}
				<span class="grow"></span>
				{#if data.includeTrash}
					<a class="btn btn-ghost btn-sm" href={base}>Hide trash</a>
				{:else if data.trashCount}
					<a class="btn btn-ghost btn-sm" href="{base}?trash=1">Include trash ({data.trashCount})</a>
				{/if}
			</div>
			<MessageList messages={data.messages} accounts={data.accounts} bind:selected empty="No messages to show." />
			{#if pages > 1}
				<div class="toolbar">
					<span class="muted mono">Page {data.page} / {pages}</span>
					<span class="grow"></span>
					{#if data.page > 1}<a class="btn btn-sm" href="{base}?{data.includeTrash ? 'trash=1&' : ''}page={data.page - 1}"><Icon name="chevron_left" /> Newer</a>{/if}
					{#if data.page < pages}<a class="btn btn-sm" href="{base}?{data.includeTrash ? 'trash=1&' : ''}page={data.page + 1}">Older <Icon name="chevron_right" /></a>{/if}
				</div>
			{/if}
		</section>
	{/if}

	{#if data.requests.length}
		<section class="panel">
			<div class="panel-header">
				<h2>Unsubscribe history</h2>
				<span class="count">{data.requests.length}</span>
			</div>
			<ul class="list">
				{#each data.requests as r (r.id)}
					<li class="list-item">
						<span class="badge {statusCls[r.status]}">{r.status}</span>
						<span class="badge">{methodLabel[r.method]}</span>
						<div class="grow stack" style="gap: 2px">
							<span class="mono truncate muted" title={r.target}>{r.target || '(no target)'}</span>
							{#if r.error}<span class="err">{r.error}</span>{/if}
						</div>
						{#if r.method === 'http' && r.target}
							<button class="btn btn-sm" onclick={() => openUnsubscribePage(r.target)}><Icon name="open_in_new" /> Open</button>
						{/if}
						<time class="mono faint when" datetime={r.created_at}>{longDate(r.created_at)}</time>
					</li>
				{/each}
			</ul>
		</section>
	{/if}
</div>

<style>
	.back {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		font-size: var(--text-sm);
		width: fit-content;
	}
	.meta,
	.wrap {
		flex-wrap: wrap;
	}
	.stats {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
		gap: var(--space-4);
	}
	.stat {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}
	.num {
		font-size: var(--text-xl);
		color: var(--text);
	}
	.actions {
		padding: var(--space-4);
	}
	.check {
		gap: var(--space-2);
		cursor: pointer;
	}
	.err {
		color: var(--danger);
		font-size: var(--text-xs);
	}
	.when {
		font-size: var(--text-xs);
		white-space: nowrap;
	}
</style>
