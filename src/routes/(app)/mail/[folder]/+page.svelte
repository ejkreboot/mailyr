<script lang="ts">
	import { invalidate } from '$app/navigation';
	import { page } from '$app/state';
	import Icon from '#lib/components/Icon.svelte';
	import MessageList from '#lib/components/MessageList.svelte';
	import SenderActions, { type SenderNotice } from '#lib/components/senders/SenderActions.svelte';
	import { actOnMessages } from '#lib/api.ts';
	import { FOLDERS, type MessageAction, type Folder } from '#lib/types.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const titles: Record<Folder, string> = {
		inbox: 'Inbox',
		sent: 'Sent',
		archive: 'Archive',
		spam: 'Spam',
		trash: 'Trash',
		drafts: 'Drafts'
	};
	const emptyText: Record<Folder, string> = {
		inbox: 'Inbox zero. All systems nominal.',
		sent: 'Nothing sent yet.',
		archive: 'The archive is empty.',
		spam: 'No spam. Good.',
		trash: 'Trash is empty.',
		drafts: 'No drafts.'
	};

	const accounts = $derived(page.data.accounts ?? []);
	const unread = $derived(page.data.unread ?? {});
	const account = $derived(data.accountId ? accounts.find((a: { id: string }) => a.id === data.accountId) : undefined);
	const unreadCount = $derived(
		data.accountId ? (unread[data.accountId] ?? 0) : (Object.values(unread) as number[]).reduce((a, b) => a + b, 0)
	);

	let selected = $state<string[]>([]);
	let busy = $state(false);
	let syncing = $state(false);
	let error = $state<string | null>(null);
	let notice = $state<SenderNotice | null>(null);

	// Reset selection when the view changes.
	$effect(() => {
		void data.folder;
		void data.page;
		void data.accountId;
		void data.q;
		selected = [];
		notice = null;
	});

	const allSelected = $derived(data.messages.length > 0 && selected.length === data.messages.length);
	const someSelected = $derived(selected.length > 0 && !allSelected);
	const firstIdx = $derived(data.total === 0 ? 0 : (data.page - 1) * data.pageSize + 1);
	const lastIdx = $derived(Math.min(data.total, data.page * data.pageSize));
	const hasNext = $derived(data.page * data.pageSize < data.total);

	function href(opts: { folder?: string; page?: number; q?: string } = {}) {
		const p = new URLSearchParams();
		if (data.accountId) p.set('account', data.accountId);
		const q = opts.q ?? data.q;
		if (q) p.set('q', q);
		if (opts.page && opts.page > 1) p.set('page', String(opts.page));
		const s = p.toString();
		return `/mail/${opts.folder ?? data.folder}${s ? `?${s}` : ''}`;
	}

	async function run(action: MessageAction) {
		if (busy || selected.length === 0) return;
		busy = true;
		error = null;
		notice = null;
		try {
			await actOnMessages(selected, action);
			selected = [];
		} catch (e) {
			error = e instanceof Error ? e.message : 'Action failed';
		} finally {
			busy = false;
		}
	}

	const selectedRows = $derived(data.messages.filter((m) => selected.includes(m.id)));
	const allStarred = $derived(selectedRows.length > 0 && selectedRows.every((m) => m.is_starred));
	const allRead = $derived(selectedRows.length > 0 && selectedRows.every((m) => m.is_read));

	async function refresh() {
		if (syncing) return;
		syncing = true;
		error = null;
		try {
			const res = await fetch('/api/sync', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(data.accountId ? { accountId: data.accountId } : {})
			});
			if (!res.ok) {
				const body = await res.json().catch(() => ({}));
				throw new Error(body?.message ?? `Sync failed (${res.status})`);
			}
			const body = await res.json().catch(() => ({}));
			const failed = (body?.results ?? []).find((r: { error?: string | null }) => r.error);
			if (failed) error = `Sync error for ${failed.email}: ${failed.error}`;
			await invalidate('app:mail');
		} catch (e) {
			error = e instanceof Error ? e.message : 'Sync failed';
		} finally {
			syncing = false;
		}
	}

	function onkeydown(e: KeyboardEvent) {
		const t = e.target as HTMLElement | null;
		if (e.metaKey || e.ctrlKey || e.altKey) return;
		if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
		if (e.key === 'e' && data.folder !== 'archive') run({ type: 'move', to: 'archive' });
		else if (e.key === '#' && data.folder !== 'trash') run({ type: 'move', to: 'trash' });
	}
</script>

<svelte:window {onkeydown} />
<svelte:head><title>{titles[data.folder]} · Mailyr</title></svelte:head>

<div class="page">
	<header class="page-header">
		<div class="stack" style="gap: var(--space-2)">
			<span class="eyebrow">
				{#if account}
					<span class="dot" style="--acct: {account.color}"></span>
					{account.display_name || account.email}
					<span class="mono faint">{account.email}</span>
				{:else}
					Unified
				{/if}
			</span>
			<div class="row">
				<h1 class="page-title">{titles[data.folder]}</h1>
				{#if data.folder === 'inbox' && unreadCount > 0}<span class="badge badge-accent">{unreadCount.toLocaleString()} unread</span>{/if}
			</div>
		</div>
		<div class="row">
			<form class="row" method="GET" action="/mail/{data.folder}" role="search">
				{#if data.accountId}<input type="hidden" name="account" value={data.accountId} />{/if}
				<input class="input" type="search" name="q" placeholder="Search mail" value={data.q} aria-label="Search mail" />
				<button class="icon-btn" title="Search" aria-label="Search"><Icon name="search" /></button>
			</form>
			<button class="icon-btn" title="Refresh" aria-label="Refresh" onclick={refresh} disabled={syncing}>
				{#if syncing}<span class="spinner"></span>{:else}<Icon name="sync" />{/if}
			</button>
		</div>
	</header>

	<nav class="row tabs" aria-label="Folders">
		{#each FOLDERS as f (f)}
			<a class="btn btn-sm" class:btn-ghost={f !== data.folder} class:btn-primary={f === data.folder} href={href({ folder: f, page: 1, q: '' })} aria-current={f === data.folder ? 'page' : undefined}>
				{titles[f]}
			</a>
		{/each}
	</nav>

	{#if error}<div class="alert alert-error"><Icon name="error" /> {error}</div>{/if}
	{#if notice}
		<div class="alert" class:alert-ok={notice.kind === 'ok'} class:alert-warn={notice.kind === 'warn'} class:alert-error={notice.kind === 'error'} role="status">
			<Icon name={notice.kind === 'ok' ? 'check_circle' : notice.kind === 'warn' ? 'info' : 'error'} />
			<div class="grow stack" style="gap: var(--space-2)">
				<span>{notice.text}</span>
				{#if notice.links}
					<span class="row wrap">
						{#each notice.links as l (l.href)}
							<a class="btn btn-sm" href={l.href} target="_blank" rel="noopener noreferrer"><Icon name="open_in_new" /> {l.label}</a>
						{/each}
					</span>
				{/if}
			</div>
			<button class="icon-btn" aria-label="Dismiss" title="Dismiss" onclick={() => (notice = null)}><Icon name="close" /></button>
		</div>
	{/if}

	<section class="panel">
		<div class="toolbar wrap">
			<input
				type="checkbox"
				class="checkbox"
				aria-label="Select all"
				checked={allSelected}
				indeterminate={someSelected}
				disabled={data.messages.length === 0}
				onchange={(e) => (selected = e.currentTarget.checked ? data.messages.map((m) => m.id) : [])}
			/>
			{#if selected.length > 0}
				<span class="mono muted sel-count">{selected.length} selected</span>
				{#if data.folder === 'trash' || data.folder === 'archive'}
					<button class="btn btn-sm" disabled={busy} onclick={() => run({ type: 'move', to: 'inbox' })}><Icon name="inbox" /> Move to inbox</button>
				{/if}
				{#if data.folder !== 'archive' && data.folder !== 'trash'}
					<button class="btn btn-sm" disabled={busy} onclick={() => run({ type: 'move', to: 'archive' })}><Icon name="archive" /> Archive</button>
				{/if}
				{#if data.folder !== 'trash'}
					<button class="btn btn-sm" disabled={busy} onclick={() => run({ type: 'move', to: 'trash' })}><Icon name="delete" /> Delete</button>
				{/if}
				<button class="btn btn-sm btn-ghost" disabled={busy} onclick={() => run({ type: 'read', value: !allRead })}>
					<Icon name={allRead ? 'mark_email_unread' : 'drafts'} /> {allRead ? 'Mark unread' : 'Mark read'}
				</button>
				<button class="btn btn-sm btn-ghost" disabled={busy} onclick={() => run({ type: 'star', value: !allStarred })}>
					<Icon name="star" filled={allStarred} /> {allStarred ? 'Unstar' : 'Star'}
				</button>
				{#if data.folder === 'spam'}
					<button class="btn btn-sm btn-ghost" disabled={busy} onclick={() => run({ type: 'move', to: 'inbox' })}><Icon name="report_off" /> Not spam</button>
				{:else if data.folder !== 'sent'}
					<button class="btn btn-sm btn-ghost" disabled={busy} onclick={() => run({ type: 'move', to: 'spam' })}><Icon name="report" /> Spam</button>
				{/if}
				{#if data.folder !== 'sent'}
					<SenderActions
						rows={selectedRows}
						disabled={busy}
						onresult={(n) => {
							error = null;
							notice = n;
						}}
						ondone={() => (selected = [])}
					/>
				{/if}
				{#if busy}<span class="spinner"></span>{/if}
			{/if}
			<span class="grow"></span>
			<span class="row pager">
				<span class="mono muted range">{firstIdx.toLocaleString()}–{lastIdx.toLocaleString()} of {data.total.toLocaleString()}</span>
				<a class="icon-btn" class:disabled={data.page <= 1} aria-disabled={data.page <= 1} aria-label="Newer" title="Newer" href={data.page > 1 ? href({ page: data.page - 1 }) : undefined}><Icon name="chevron_left" /></a>
				<a class="icon-btn" class:disabled={!hasNext} aria-disabled={!hasNext} aria-label="Older" title="Older" href={hasNext ? href({ page: data.page + 1 }) : undefined}><Icon name="chevron_right" /></a>
			</span>
		</div>

		{#if accounts.length === 0}
			<div class="empty-state">
				<span class="hal" style="--hal-size: 34px"></span>
				<p>No mailboxes connected yet.</p>
				<a class="btn btn-primary" href="/accounts">Connect a mailbox</a>
			</div>
		{:else}
			<MessageList
				messages={data.messages}
				{accounts}
				bind:selected
				showAccount={!data.accountId}
				showSender={data.folder !== 'sent'}
				empty={data.q ? `No messages match “${data.q}”.` : emptyText[data.folder]}
			/>
		{/if}
	</section>
</div>

<style>
	.dot {
		display: inline-block;
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--acct);
		margin-right: var(--space-1);
	}
	.tabs,
	.wrap {
		flex-wrap: wrap;
	}
	.sel-count,
	.range {
		font-size: var(--text-xs);
	}
	.pager {
		flex: none;
		gap: var(--space-1);
		margin-left: auto;
	}
	.disabled {
		pointer-events: none;
		opacity: 0.35;
	}
</style>
