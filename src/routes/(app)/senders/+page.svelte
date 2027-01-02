<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto, invalidate } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import { actOnSender } from '#lib/api.ts';
	import { shortDate, senderLabel, plural } from '#lib/format.ts';
	import { unsubscribeSender, openUnsubscribePage, type UnsubscribeResponse } from '#lib/components/senders/unsubscribe-client.ts';
	import type { SenderSummary } from '#lib/types.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let selected = $state<string[]>([]);
	let search = $state('');
	let busyRow = $state<string | null>(null);
	let notice = $state<{ kind: 'ok' | 'error'; text: string } | null>(null);
	let progress = $state<{ done: number; total: number; label: string } | null>(null);
	let report = $state<{ title: string; manual: { sender: string; url: string }[]; failed: { sender: string; reason: string }[]; ok: number; moved: number } | null>(null);

	$effect(() => {
		search = data.q;
	});
	// Selection never outlives the rows on screen.
	$effect(() => {
		const visible = new Set(data.senders.map((s) => s.from_address));
		if (selected.some((s) => !visible.has(s))) selected = selected.filter((s) => visible.has(s));
	});

	const maxCount = $derived(Math.max(1, ...data.senders.map((s) => s.message_count)));
	const pages = $derived(Math.max(1, Math.ceil(data.total / data.pageSize)));
	const allSelected = $derived(data.senders.length > 0 && selected.length === data.senders.length);
	const working = $derived(progress !== null);
	const selectedRows = $derived(data.senders.filter((s) => selected.includes(s.from_address)));
	const selectedMessages = $derived(selectedRows.reduce((n, s) => n + s.message_count, 0));

	const filters = [
		['all', 'All'],
		['lists', 'Mailing lists'],
		['unread', 'Unread'],
		['unsubscribed', 'Unsubscribed'],
		['blocked', 'Blocked']
	] as const;
	const sorts = [
		['volume', 'Volume'],
		['unread', 'Unread'],
		['recent', 'Most recent'],
		['name', 'Name']
	] as const;

	function href(over: Record<string, string | number | null>) {
		const p = new URLSearchParams();
		const base: Record<string, string | number | null> = { q: data.q || null, filter: data.filter === 'all' ? null : data.filter, sort: data.sort === 'volume' ? null : data.sort, page: null };
		for (const [k, v] of Object.entries({ ...base, ...over })) if (v !== null && v !== '') p.set(k, String(v));
		const s = p.toString();
		return s ? `?${s}` : '?';
	}

	function submitSearch(e: SubmitEvent) {
		e.preventDefault();
		goto(href({ q: search.trim() || null, page: null }));
	}

	function toggleAll(on: boolean) {
		selected = on ? data.senders.map((s) => s.from_address) : [];
	}
	function toggle(addr: string, on: boolean) {
		selected = on ? [...selected, addr] : selected.filter((s) => s !== addr);
	}

	/** Run fn over items with a small concurrency limit, reporting progress. */
	async function pool<T>(items: T[], label: string, fn: (item: T) => Promise<void>, limit = 3) {
		progress = { done: 0, total: items.length, label };
		let next = 0;
		const worker = async () => {
			while (next < items.length) {
				const item = items[next++];
				await fn(item);
				progress = progress && { ...progress, done: progress.done + 1 };
			}
		};
		await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
		progress = null;
	}

	async function runBulk(kind: 'unsub-delete' | 'delete' | 'archive') {
		const rows = selectedRows;
		if (!rows.length || working) return;
		const msgs = selectedMessages;
		if (kind === 'unsub-delete' && !confirm(`Unsubscribe from ${plural(rows.length, 'sender')} and move ${plural(msgs, 'message')} to trash? Trash is recoverable. Mail is only moved for senders where unsubscribing succeeds or needs a manual step.`)) return;
		if (kind === 'delete' && !confirm(`Move ${plural(msgs, 'message')} from ${plural(rows.length, 'sender')} to trash? Trash is recoverable.`)) return;
		if (kind === 'archive' && !confirm(`Archive ${plural(msgs, 'message')} from ${plural(rows.length, 'sender')}?`)) return;

		notice = null;
		report = null;
		const manual: { sender: string; url: string }[] = [];
		const failed: { sender: string; reason: string }[] = [];
		let ok = 0;
		let moved = 0;
		const label = kind === 'unsub-delete' ? 'Unsubscribing' : kind === 'delete' ? 'Deleting' : 'Archiving';
		await pool(rows, label, async (row) => {
			const sender = row.from_address;
			try {
				if (kind === 'unsub-delete') {
					const r: UnsubscribeResponse = await unsubscribeSender(sender, { then: 'trash', refresh: false });
					moved += r.moved ?? 0;
					if (r.status === 'success') ok++;
					else if (r.status === 'manual' && r.url) manual.push({ sender, url: r.url });
					else failed.push({ sender, reason: r.message ?? 'Unsubscribe failed' });
				} else {
					const r = await actOnSender(sender, { type: 'move', to: kind === 'delete' ? 'trash' : 'archive' });
					moved += r.count;
					ok++;
				}
			} catch (e) {
				failed.push({ sender, reason: e instanceof Error ? e.message : 'Failed' });
			}
		});
		await invalidate('app:mail');
		selected = [];
		report = {
			title: kind === 'unsub-delete' ? 'Unsubscribe & delete' : kind === 'delete' ? 'Delete all' : 'Archive all',
			manual,
			failed,
			ok,
			moved
		};
	}

	async function rowAction(s: SenderSummary, kind: 'unsubscribe' | 'archive' | 'delete') {
		if (working || busyRow) return;
		if (kind === 'delete' && !confirm(`Move all ${plural(s.message_count, 'message')} from ${s.from_address} to trash? Trash is recoverable.`)) return;
		busyRow = s.from_address;
		notice = null;
		try {
			if (kind === 'unsubscribe') {
				const r = await unsubscribeSender(s.from_address);
				if (r.status === 'manual' && r.url) {
					openUnsubscribePage(r.url);
					notice = { kind: 'ok', text: `Opened ${s.from_address}'s unsubscribe page. Confirm there to finish.` };
				} else {
					notice = { kind: r.status === 'success' ? 'ok' : 'error', text: r.message ?? r.status };
				}
			} else {
				const r = await actOnSender(s.from_address, { type: 'move', to: kind === 'delete' ? 'trash' : 'archive' });
				notice = { kind: 'ok', text: `${plural(r.count, 'message')} moved to ${kind === 'delete' ? 'trash' : 'archive'}.` };
			}
		} catch (e) {
			notice = { kind: 'error', text: e instanceof Error ? e.message : 'Action failed' };
		} finally {
			busyRow = null;
		}
	}

	function unsubBadge(s: SenderSummary) {
		if (s.unsubscribe_status === 'success') return { text: 'Unsubscribed', cls: 'badge-ok' };
		if (s.unsubscribe_status === 'manual') return { text: 'Unsub manual', cls: 'badge-warn' };
		if (s.unsubscribe_status === 'pending') return { text: 'Unsub pending', cls: 'badge-warn' };
		return null;
	}
</script>

<svelte:head><title>Senders · Mailyr</title></svelte:head>

<div class="page">
	<header class="page-header">
		<div class="stack" style="gap: var(--space-2)">
			<span class="eyebrow">Junk management</span>
			<h1 class="page-title">Senders</h1>
		</div>
	</header>

	<section class="stats" aria-label="Totals">
		{#each [['Senders', data.stats.senders], ['Messages', data.stats.messages], ['Mailing lists', data.stats.lists], ['Unread', data.stats.unread]] as [label, n] (label)}
			<div class="card stat">
				<span class="eyebrow">{label}</span>
				<span class="mono num">{Number(n).toLocaleString()}</span>
			</div>
		{/each}
	</section>

	{#if data.loadError}<div class="alert alert-error"><Icon name="error" /> {data.loadError}</div>{/if}
	{#if form?.message}
		<div class="alert" class:alert-error={!form.ok} class:alert-ok={form.ok}><Icon name={form.ok ? 'check_circle' : 'error'} /> {form.message}</div>
	{/if}
	{#if notice}
		<div class="alert" class:alert-error={notice.kind === 'error'} class:alert-ok={notice.kind === 'ok'}>
			<Icon name={notice.kind === 'ok' ? 'check_circle' : 'error'} /> {notice.text}
		</div>
	{/if}

	{#if progress}
		<div class="alert" role="status">
			<span class="logo pulse"></span>
			<span>{progress.label}&hellip; <span class="mono">{progress.done} / {progress.total}</span></span>
		</div>
	{/if}

	{#if report}
		<section class="panel">
			<div class="panel-header">
				<h2>{report.title}: result</h2>
				<button class="icon-btn" title="Dismiss" onclick={() => (report = null)}><Icon name="close" /></button>
			</div>
			<div class="stack report">
				<p>
					<span class="mono">{report.ok}</span> succeeded, <span class="mono">{report.moved}</span> messages moved.
					{#if report.moved}Deleted mail is in trash and can be recovered.{/if}
				</p>
				{#if report.manual.length}
					<div class="stack" style="gap: var(--space-2)">
						<span class="eyebrow">Needs your confirmation ({report.manual.length})</span>
						{#each report.manual as m (m.sender)}
							<div class="row">
								<span class="mono truncate grow">{m.sender}</span>
								<button class="btn btn-sm" onclick={() => openUnsubscribePage(m.url)}><Icon name="open_in_new" /> Open</button>
							</div>
						{/each}
					</div>
				{/if}
				{#if report.failed.length}
					<div class="stack" style="gap: var(--space-2)">
						<span class="eyebrow">Failed ({report.failed.length})</span>
						{#each report.failed as f (f.sender)}
							<div class="row fail">
								<span class="mono truncate">{f.sender}</span>
								<span class="muted grow">{f.reason}</span>
							</div>
						{/each}
					</div>
				{/if}
			</div>
		</section>
	{/if}

	<section class="panel">
		<div class="toolbar controls">
			<form class="row grow" onsubmit={submitSearch} role="search">
				<input class="input" type="search" placeholder="Search name, address or domain" bind:value={search} aria-label="Search senders" />
				<button class="btn btn-sm" type="submit"><Icon name="search" /> Search</button>
			</form>
			<div class="row chips" role="group" aria-label="Filter">
				{#each filters as [key, label] (key)}
					<a class="btn btn-sm" class:btn-primary={data.filter === key} class:btn-ghost={data.filter !== key} href={href({ filter: key === 'all' ? null : key, page: null })}>{label}</a>
				{/each}
			</div>
			<div class="row" role="group" aria-label="Sort">
				<span class="eyebrow">Sort</span>
				{#each sorts as [key, label] (key)}
					<a class="btn btn-sm" class:btn-primary={data.sort === key} class:btn-ghost={data.sort !== key} href={href({ sort: key === 'volume' ? null : key, page: null })}>{label}</a>
				{/each}
			</div>
		</div>

		{#if selected.length}
			<div class="toolbar bulk">
				<span class="mono">{selected.length} selected &middot; {plural(selectedMessages, 'message')}</span>
				<span class="grow"></span>
				<button class="btn btn-danger btn-sm" disabled={working} onclick={() => runBulk('unsub-delete')}><Icon name="unsubscribe" /> Unsubscribe &amp; delete all</button>
				<button class="btn btn-sm" disabled={working} onclick={() => runBulk('delete')}><Icon name="delete" /> Delete all</button>
				<button class="btn btn-sm" disabled={working} onclick={() => runBulk('archive')}><Icon name="archive" /> Archive all</button>
				<form
					method="POST"
					action="?/block"
					use:enhance={({ cancel }) => {
						if (!confirm(`Block ${plural(selected.length, 'sender')}? Their existing mail (${plural(selectedMessages, 'message')}) moves to trash and future mail goes straight to trash.`)) cancel();
						return async ({ update }) => {
							await update();
							selected = [];
						};
					}}
				>
					{#each selected as s (s)}<input type="hidden" name="sender" value={s} />{/each}
					<button class="btn btn-sm" disabled={working}><Icon name="block" /> Block</button>
				</form>
			</div>
		{/if}

		{#if data.senders.length === 0}
			<div class="empty-state">
				<span class="logo" style="--logo-size: 34px"></span>
				{#if data.stats.senders === 0}
					<p>No mail yet. <a href="/accounts">Connect a mailbox</a> and your senders will appear here.</p>
				{:else}
					<p>No senders match these filters. <a href="/senders">Clear filters</a></p>
				{/if}
			</div>
		{:else}
			<div class="scroll">
				<table class="table">
					<thead>
						<tr>
							<th class="c-check"><input type="checkbox" class="checkbox" aria-label="Select all senders" checked={allSelected} onchange={(e) => toggleAll(e.currentTarget.checked)} /></th>
							<th>Sender</th>
							<th>Messages</th>
							<th class="num-col">Unread</th>
							<th>Last</th>
							<th>Status</th>
							<th class="c-actions"><span class="sr-only">Actions</span></th>
						</tr>
					</thead>
					<tbody>
						{#each data.senders as s (s.from_address)}
							{@const badge = unsubBadge(s)}
							<tr class:selected={selected.includes(s.from_address)}>
								<td class="c-check">
									<input type="checkbox" class="checkbox" aria-label="Select {s.from_address}" checked={selected.includes(s.from_address)} onchange={(e) => toggle(s.from_address, e.currentTarget.checked)} />
								</td>
								<td>
									<a class="who" href="/senders/{encodeURIComponent(s.from_address)}">
										<span class="avatar" aria-hidden="true">{(senderLabel(s.from_name, s.from_address)[0] ?? '?').toUpperCase()}</span>
										<span class="stack" style="gap: 2px; min-width: 0">
											<span class="truncate name">{senderLabel(s.from_name, s.from_address)}</span>
											<span class="muted mono truncate addr">{s.from_address}</span>
										</span>
									</a>
								</td>
								<td>
									<div class="vol">
										<span class="mono">{s.message_count.toLocaleString()}</span>
										<span class="bar"><span class="fill" style="width: {Math.max(2, (s.message_count / maxCount) * 100)}%"></span></span>
									</div>
								</td>
								<td class="num-col mono" class:faint={s.unread_count === 0}>{s.unread_count.toLocaleString()}</td>
								<td class="mono faint nowrap">{shortDate(s.last_sent_at)}</td>
								<td>
									<div class="row badges">
										{#if s.is_mailing_list || s.can_unsubscribe}<span class="badge">List</span>{/if}
										{#if badge}<span class="badge {badge.cls}">{badge.text}</span>{/if}
										{#if s.rule === 'block'}<span class="badge badge-danger">Blocked</span>{/if}
									</div>
								</td>
								<td class="c-actions">
									<div class="row actions">
										{#if s.can_unsubscribe && s.unsubscribe_status !== 'success'}
											<button class="icon-btn" title="Unsubscribe" disabled={working || busyRow === s.from_address} onclick={() => rowAction(s, 'unsubscribe')}>
												{#if busyRow === s.from_address}<span class="spinner"></span>{:else}<Icon name="unsubscribe" />{/if}
											</button>
										{/if}
										<button class="icon-btn" title="Archive all" disabled={working || busyRow === s.from_address} onclick={() => rowAction(s, 'archive')}><Icon name="archive" /></button>
										<button class="icon-btn" title="Delete all (moves to trash)" disabled={working || busyRow === s.from_address} onclick={() => rowAction(s, 'delete')}><Icon name="delete" /></button>
										<form method="POST" action={s.rule === 'block' ? '?/unblock' : '?/block'} use:enhance={({ cancel }) => {
											if (s.rule !== 'block' && !confirm(`Block ${s.from_address}? Existing mail moves to trash and future mail goes straight to trash.`)) cancel();
										}}>
											<input type="hidden" name="sender" value={s.from_address} />
											<button class="icon-btn" class:active={s.rule === 'block'} title={s.rule === 'block' ? 'Unblock' : 'Block'} disabled={working}><Icon name={s.rule === 'block' ? 'check_circle' : 'block'} /></button>
										</form>
									</div>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>

			{#if pages > 1}
				<div class="toolbar pager">
					<span class="muted mono">{data.total.toLocaleString()} senders &middot; page {data.page} / {pages}</span>
					<span class="grow"></span>
					{#if data.page > 1}<a class="btn btn-sm" href={href({ page: data.page - 1 })}><Icon name="chevron_left" /> Prev</a>{/if}
					{#if data.page < pages}<a class="btn btn-sm" href={href({ page: data.page + 1 })}>Next <Icon name="chevron_right" /></a>{/if}
				</div>
			{/if}
		{/if}
	</section>
</div>

<style>
	.stats {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
		gap: var(--space-4);
	}
	.stat {
		gap: var(--space-2);
		display: flex;
		flex-direction: column;
	}
	.num {
		font-size: var(--text-xl);
		color: var(--text);
	}
	.controls {
		flex-wrap: wrap;
		gap: var(--space-3);
	}
	.controls form {
		min-width: 240px;
	}
	.chips {
		gap: var(--space-1);
		flex-wrap: wrap;
	}
	.bulk {
		background: var(--accent-soft);
		flex-wrap: wrap;
	}
	.scroll {
		overflow-x: auto;
	}
	.c-check {
		width: 40px;
	}
	.c-actions {
		width: 1%;
		white-space: nowrap;
	}
	.num-col {
		text-align: right;
	}
	.nowrap {
		white-space: nowrap;
	}
	.who {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-width: 0;
		max-width: 360px;
		color: inherit;
		text-decoration: none;
	}
	.who:hover .name {
		text-decoration: underline;
	}
	.avatar {
		flex: none;
		display: grid;
		place-items: center;
		width: 32px;
		height: 32px;
		border-radius: 50%;
		background: var(--surface-2);
		border: 1px solid var(--border-strong);
		font-family: var(--font-display);
		font-size: var(--text-xs);
		color: var(--text-muted);
	}
	.addr {
		font-size: var(--text-xs);
	}
	.vol {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		min-width: 90px;
	}
	.bar {
		display: block;
		height: 3px;
		background: var(--border);
		border-radius: var(--radius-pill);
		overflow: hidden;
	}
	.fill {
		display: block;
		height: 100%;
		background: var(--text-muted);
	}
	.badges {
		gap: var(--space-1);
		flex-wrap: wrap;
	}
	.actions {
		gap: var(--space-1);
	}
	.report {
		padding: var(--space-4);
	}
	.fail {
		align-items: baseline;
	}
	tr.selected td {
		background: var(--accent-soft);
	}
</style>
