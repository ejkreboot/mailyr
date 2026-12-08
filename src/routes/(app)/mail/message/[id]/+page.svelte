<script lang="ts">
	import { goto } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import EmailFrame from '#lib/components/mail/EmailFrame.svelte';
	import InviteCard from '#lib/components/mail/InviteCard.svelte';
	import { formatBytes, hasRemoteImages } from '#lib/components/mail/email.ts';
	import { actOnMessages } from '#lib/api.ts';
	import { formatAddresses, longDate, senderLabel } from '#lib/format.ts';
	import type { MessageAction } from '#lib/types.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const m = $derived(data.message);
	const folderHref = $derived(`/mail/${m.folder}`);

	let busy = $state(false);
	let error = $state<string | null>(null);
	let starred = $state<boolean | null>(null);
	let allowRemote = $state(false);
	const isStarred = $derived(starred ?? m.is_starred);

	type UnsubResult = { status: 'success' | 'manual' | 'failed' | 'pending'; method?: string; url?: string; message?: string };
	let unsub = $state<UnsubResult | null>(null);
	let unsubBusy = $state(false);

	async function move(to: 'inbox' | 'archive' | 'trash' | 'spam') {
		await run({ type: 'move', to }, () => goto(folderHref));
	}

	async function run(action: MessageAction, after?: () => unknown) {
		if (busy) return;
		busy = true;
		error = null;
		try {
			await actOnMessages([m.id], action);
			await after?.();
		} catch (e) {
			error = e instanceof Error ? e.message : 'Action failed';
		} finally {
			busy = false;
		}
	}

	async function toggleStar() {
		const next = !isStarred;
		await run({ type: 'star', value: next }, () => (starred = next));
	}

	async function unsubscribe() {
		if (unsubBusy) return;
		unsubBusy = true;
		error = null;
		try {
			const res = await fetch('/api/unsubscribe', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ sender: m.from_address })
			});
			const body = await res.json().catch(() => ({}));
			if (!res.ok) throw new Error(body?.message ?? `Unsubscribe failed (${res.status})`);
			unsub = body as UnsubResult;
			if (unsub.status === 'manual' && unsub.url) window.open(unsub.url, '_blank', 'noopener,noreferrer');
		} catch (e) {
			unsub = { status: 'failed', message: e instanceof Error ? e.message : 'Unsubscribe failed' };
		} finally {
			unsubBusy = false;
		}
	}

	function onkeydown(e: KeyboardEvent) {
		const t = e.target as HTMLElement | null;
		if (e.metaKey || e.ctrlKey || e.altKey) return;
		if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
		if (e.key === 'e' && m.folder !== 'archive') move('archive');
		else if (e.key === '#' && m.folder !== 'trash') move('trash');
	}
</script>

<svelte:window {onkeydown} />
<svelte:head><title>{m.subject || '(no subject)'} · Mailyr</title></svelte:head>

<div class="page">
	<div class="toolbar bar">
		<a class="btn btn-sm btn-ghost" href={folderHref}><Icon name="arrow_back" /> Back</a>
		<span class="grow"></span>
		<a class="btn btn-sm" href="/compose?reply={m.id}"><Icon name="reply" /> Reply</a>
		<a class="btn btn-sm btn-ghost" href="/compose?replyAll={m.id}"><Icon name="reply_all" /> Reply all</a>
		<a class="btn btn-sm btn-ghost" href="/compose?forward={m.id}"><Icon name="forward" /> Forward</a>
		<span class="sep"></span>
		{#if m.folder !== 'archive' && m.folder !== 'trash'}
			<button class="icon-btn" title="Archive" aria-label="Archive" disabled={busy} onclick={() => move('archive')}><Icon name="archive" /></button>
		{:else}
			<button class="icon-btn" title="Move to inbox" aria-label="Move to inbox" disabled={busy} onclick={() => move('inbox')}><Icon name="inbox" /></button>
		{/if}
		{#if m.folder !== 'trash'}
			<button class="icon-btn" title="Delete" aria-label="Delete" disabled={busy} onclick={() => move('trash')}><Icon name="delete" /></button>
		{/if}
		{#if m.folder === 'spam'}
			<button class="icon-btn" title="Not spam" aria-label="Not spam" disabled={busy} onclick={() => move('inbox')}><Icon name="report_off" /></button>
		{:else if m.folder !== 'sent'}
			<button class="icon-btn" title="Mark as spam" aria-label="Mark as spam" disabled={busy} onclick={() => move('spam')}><Icon name="report" /></button>
		{/if}
		<button class="icon-btn" class:active={isStarred} title={isStarred ? 'Unstar' : 'Star'} aria-label={isStarred ? 'Unstar' : 'Star'} disabled={busy} onclick={toggleStar}>
			<Icon name="star" filled={isStarred} />
		</button>
		<button class="icon-btn" title="Mark unread" aria-label="Mark unread" disabled={busy} onclick={() => run({ type: 'read', value: false }, () => goto(folderHref))}>
			<Icon name="mark_email_unread" />
		</button>
	</div>

	{#if error}<div class="alert alert-error"><Icon name="error" /> {error}</div>{/if}

	<header class="stack head">
		<h1 class="subject">{m.subject || '(no subject)'}</h1>
		<div class="spread meta-row">
			<div class="stack" style="gap: 2px">
				<div class="row">
					<strong>{senderLabel(m.from_name, m.from_address)}</strong>
					<a class="mono muted from" href="/senders/{encodeURIComponent(m.from_address)}" title="All mail from this sender">&lt;{m.from_address}&gt;</a>
				</div>
				<span class="mono faint small">To: {formatAddresses(m.to_addresses) || '—'}</span>
				{#if m.cc_addresses?.length}<span class="mono faint small">Cc: {formatAddresses(m.cc_addresses)}</span>{/if}
			</div>
			<div class="stack end">
				<time class="mono muted small" datetime={m.sent_at}>{longDate(m.sent_at)}</time>
				<span class="row small muted">
					<span class="dot" style="--acct: {data.account.color}"></span>
					<span class="mono">{data.account.email}</span>
				</span>
			</div>
		</div>
		<div class="row wrap">
			<a class="btn btn-sm btn-ghost" href="/senders/{encodeURIComponent(m.from_address)}"><Icon name="person_search" /> All mail from this sender</a>
			{#if m.list_unsubscribe}
				<button class="btn btn-sm" disabled={unsubBusy || unsub?.status === 'success'} onclick={unsubscribe}>
					{#if unsubBusy}<span class="spinner"></span>{:else}<Icon name="unsubscribe" />{/if} Unsubscribe
				</button>
			{/if}
		</div>
		{#if unsub}
			{#if unsub.status === 'success'}
				<div class="alert alert-ok"><Icon name="check_circle" /> {unsub.message ?? 'Unsubscribed.'}</div>
			{:else if unsub.status === 'pending'}
				<div class="alert alert-ok"><Icon name="schedule" /> {unsub.message ?? 'Unsubscribe request sent; waiting for confirmation.'}</div>
			{:else if unsub.status === 'manual'}
				<div class="alert alert-ok">
					<Icon name="open_in_new" /> {unsub.message ?? 'Finish unsubscribing on the sender’s page, which opened in a new tab.'}
				</div>
			{:else}
				<div class="alert alert-error"><Icon name="error" /> {unsub.message ?? 'Could not unsubscribe automatically.'}</div>
			{/if}
		{/if}
	</header>

	{#await data.body}
		<div class="panel loading"><span class="spinner"></span> <span class="muted">Fetching message from the provider…</span></div>
	{:then body}
		{#if 'error' in body}
			<div class="alert alert-error"><Icon name="error" /> Couldn’t load the message body: {body.error}</div>
		{:else}
			{#if body.html && !allowRemote && hasRemoteImages(body.html)}
				<div class="alert notice">
					<Icon name="hide_image" /> <span class="grow">Remote images blocked to protect your privacy.</span>
					<button class="btn btn-sm" onclick={() => (allowRemote = true)}>Load remote images</button>
				</div>
			{/if}
			{#if body.invite}
				<InviteCard ics={body.invite.ics} preview={body.invite.preview} subject={m.subject} />
			{/if}
			{#if body.attachments.length}
				<ul class="row wrap attachments">
					{#each body.attachments as a, i (i)}
						<li class="badge"><Icon name="attach_file" /> {a.filename || 'attachment'} <span class="mono faint">{formatBytes(a.size)}</span></li>
					{/each}
				</ul>
			{/if}
			<EmailFrame html={body.html} text={body.text} {allowRemote} />
		{/if}
	{:catch}
		<div class="alert alert-error"><Icon name="error" /> Couldn’t load the message body.</div>
	{/await}
</div>

<style>
	.bar {
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--surface);
		flex-wrap: wrap;
	}
	.sep {
		width: 1px;
		align-self: stretch;
		background: var(--border);
		margin-inline: var(--space-1);
	}
	.head {
		gap: var(--space-3);
	}
	.subject {
		font-size: var(--text-xl);
		font-weight: 500;
		line-height: 1.25;
	}
	.meta-row {
		align-items: flex-start;
		flex-wrap: wrap;
	}
	.end {
		align-items: flex-end;
		gap: 2px;
	}
	.small {
		font-size: var(--text-xs);
	}
	.from {
		font-size: var(--text-sm);
	}
	.from:hover {
		color: var(--text);
	}
	.wrap {
		flex-wrap: wrap;
	}
	.dot {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--acct);
	}
	.notice {
		align-items: center;
	}
	.attachments {
		list-style: none;
		padding: 0;
		margin: 0;
	}
	.loading {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		padding: var(--space-5);
	}
</style>
