<script lang="ts">
	import { page } from '$app/state';
	import { invalidateAll } from '$app/navigation';
	import { onMount } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { COLLAPSED_COOKIE, SYSTEMS, type SystemId } from '#lib/systems.ts';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	let syncing = $state(false);
	let navOpen = $state(false);

	// Kept in a cookie so the server renders the sidebar as it was left.
	// svelte-ignore state_referenced_locally
	let collapsed = $state<SystemId[]>(data.collapsed);

	function toggle(id: SystemId) {
		collapsed = collapsed.includes(id) ? collapsed.filter((c) => c !== id) : [...collapsed, id];
		document.cookie = `${COLLAPSED_COOKIE}=${collapsed.join('.')}; path=/; max-age=31536000; samesite=lax`;
	}

	const folders = [
		{ id: 'inbox', label: 'Inbox', icon: 'inbox' },
		{ id: 'sent', label: 'Sent', icon: 'send' },
		{ id: 'archive', label: 'Archive', icon: 'archive' },
		{ id: 'spam', label: 'Spam', icon: 'report' },
		{ id: 'trash', label: 'Trash', icon: 'delete' }
	];

	const totalUnread = $derived(Object.values(data.unread).reduce((a, b) => a + b, 0));
	const currentAccount = $derived(page.url.searchParams.get('account'));

	/** A first Gmail sync arrives in parts, one Gmail quota minute apart. */
	const FOLLOW_UP_MS = 65_000;
	let followUp: ReturnType<typeof setTimeout> | undefined;

	async function sync() {
		if (syncing) return;
		syncing = true;
		clearTimeout(followUp);
		try {
			const res = await fetch('/api/sync', { method: 'POST' });
			const body = await res.json().catch(() => null);
			await invalidateAll();
			if (body?.results?.some((r: { pending?: number }) => (r.pending ?? 0) > 0)) followUp = setTimeout(sync, FOLLOW_UP_MS);
		} finally {
			syncing = false;
		}
	}

	onMount(() => {
		const stale = data.accounts.some(
			(a) => !a.last_synced_at || Date.now() - new Date(a.last_synced_at).getTime() > 5 * 60_000
		);
		if (stale && data.accounts.length) sync();
		return () => clearTimeout(followUp);
	});

	$effect(() => {
		page.url.pathname;
		navOpen = false;
	});

	const isFolder = (id: string) => page.url.pathname === `/mail/${id}` && !currentAccount;
</script>

{#snippet heading(id: SystemId)}
	{@const open = !collapsed.includes(id)}
	<h2 class="system">
		<button class="toggle" aria-expanded={open} aria-controls="nav-{id}" onclick={() => toggle(id)}>
			<span class="code display">{SYSTEMS[id].code}</span>
			<span class="eyebrow grow">{SYSTEMS[id].name}</span>
			{#if id === 'com' && !open && totalUnread}<span class="count">{totalUnread}</span>{/if}
			<Icon name="expand_more" class="chevron" />
		</button>
	</h2>
{/snippet}

<div class="shell" class:nav-open={navOpen}>
	<aside class="sidebar">
		<a class="brand row" href="/mail/inbox">
			<span class="logo" class:pulse={syncing} style="--logo-size: 18px"></span>
			<span class="display">Mailyr</span>
		</a>

		<nav class="stack nav">
			<div>
				{@render heading('com')}
				<div id="nav-com" hidden={collapsed.includes('com')}>
					<a class="btn btn-primary compose" href="/compose"><Icon name="edit" /> Compose</a>
					{#each folders as f}
						<a class="nav-item" class:active={isFolder(f.id)} href="/mail/{f.id}">
							<Icon name={f.icon} />
							<span class="grow">{f.label}</span>
							{#if f.id === 'inbox' && totalUnread}<span class="count">{totalUnread}</span>{/if}
						</a>
					{/each}
					<a class="nav-item" class:active={page.url.pathname.startsWith('/senders')} href="/senders">
						<Icon name="group" />
						<span class="grow">Senders</span>
					</a>

					{#if data.accounts.length}
						<div class="mailboxes">
							<div class="eyebrow section">Mailboxes</div>
							{#each data.accounts as a (a.id)}
								<a
									class="nav-item"
									class:active={currentAccount === a.id}
									href="/mail/inbox?account={a.id}"
									title={a.sync_error ? `Sync error: ${a.sync_error}` : a.email}
								>
									<span class="dot" style="--acct: {a.color}"></span>
									<span class="grow truncate">{a.display_name || a.email}</span>
									{#if a.sync_error}<Icon name="error" class="err" />{:else if data.unread[a.id]}<span class="count"
											>{data.unread[a.id]}</span
										>{/if}
								</a>
							{/each}
						</div>
					{/if}
				</div>
			</div>

			<div>
				{@render heading('cal')}
				<div id="nav-cal" hidden={collapsed.includes('cal')}>
					<a class="nav-item" class:active={page.url.pathname.startsWith('/calendar')} href="/calendar">
						<Icon name="calendar_month" />
						<span class="grow">Calendar</span>
					</a>
				</div>
			</div>

			<div>
				{@render heading('fin')}
				<div id="nav-fin" hidden={collapsed.includes('fin')}>
					<a class="nav-item" class:active={page.url.pathname === '/finance'} href="/finance">
						<Icon name="account_balance_wallet" />
						<span class="grow">Balances</span>
					</a>
					<a class="nav-item" class:active={page.url.pathname.startsWith('/finance/spending')} href="/finance/spending">
						<Icon name="bar_chart" />
						<span class="grow">Spending</span>
					</a>
					<a class="nav-item" class:active={page.url.pathname.startsWith('/finance/recurring')} href="/finance/recurring">
						<Icon name="autorenew" />
						<span class="grow">Subscriptions</span>
					</a>
				</div>
			</div>
		</nav>

		<div class="footer stack">
			<button class="nav-item" onclick={sync} disabled={syncing || !data.accounts.length}>
				<Icon name="sync" class={syncing ? 'spin' : ''} />
				<span class="grow">{syncing ? 'Syncing…' : 'Sync now'}</span>
			</button>
			<a class="nav-item" class:active={page.url.pathname.startsWith('/accounts')} href="/accounts">
				<Icon name="manage_accounts" />
				<span class="grow">Accounts</span>
			</a>
			<form method="POST" action="/auth/signout">
				<button class="nav-item" title={data.user.email ?? ''}>
					<Icon name="logout" />
					<span class="grow truncate">Sign out</span>
				</button>
			</form>
		</div>
	</aside>

	<div class="main">
		<header class="mobile-bar row">
			<button class="icon-btn" onclick={() => (navOpen = !navOpen)} aria-label="Menu"><Icon name="menu" /></button>
			<span class="logo" style="--logo-size: 14px"></span>
			<span class="display">Mailyr</span>
		</header>
		{@render children()}
	</div>
</div>

<style>
	.shell {
		display: grid;
		grid-template-columns: var(--sidebar-width) 1fr;
		min-height: 100vh;
	}
	.sidebar {
		position: sticky;
		top: 0;
		height: 100vh;
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
		padding: var(--space-5) var(--space-3);
		background: var(--bg-elevated);
		border-right: 1px solid var(--border);
		overflow-y: auto;
	}
	.brand {
		padding: 0 var(--space-3);
		gap: var(--space-3);
		font-size: var(--text-md);
	}
	.compose {
		display: flex;
		margin: var(--space-3) var(--space-2);
		height: 42px;
	}
	.nav {
		flex: 1;
		gap: var(--space-5);
	}
	.section {
		padding: 0 var(--space-3) var(--space-2);
	}
	.system {
		margin-bottom: var(--space-2);
		border-bottom: 1px solid var(--border);
	}
	.toggle {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		width: 100%;
		padding: var(--space-1) var(--space-3) var(--space-2);
		border: 0;
		background: transparent;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.toggle :global(.chevron) {
		font-size: 18px;
		color: var(--text-faint);
		transition:
			transform var(--transition),
			color var(--transition);
	}
	.toggle:hover :global(.chevron) {
		color: var(--text);
	}
	.toggle[aria-expanded='false'] :global(.chevron) {
		transform: rotate(-90deg);
	}
	.mailboxes {
		margin-top: var(--space-5);
	}
	.code {
		font-size: var(--text-sm);
	}
	.nav-item {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		width: 100%;
		height: 36px;
		padding: 0 var(--space-3);
		border: 0;
		border-radius: var(--radius);
		background: transparent;
		color: var(--text-muted);
		font: inherit;
		font-size: var(--text-sm);
		text-align: left;
		cursor: pointer;
		transition:
			background var(--transition),
			color var(--transition);
	}
	.nav-item:hover:not(:disabled) {
		background: var(--surface-hover);
		color: var(--text);
	}
	.nav-item:disabled {
		opacity: 0.5;
		cursor: default;
	}
	.nav-item.active {
		background: var(--surface-2);
		color: var(--text);
		box-shadow: inset 2px 0 0 var(--accent);
	}
	.dot {
		width: 8px;
		height: 8px;
		margin: 0 5px;
		border-radius: 50%;
		background: var(--acct);
		flex: none;
	}
	.footer {
		gap: 0;
		border-top: 1px solid var(--border);
		padding-top: var(--space-3);
	}
	.nav-item :global(.err) {
		color: var(--danger);
	}
	.nav-item :global(.spin) {
		animation: spin 1s linear infinite;
	}
	.main {
		min-width: 0;
	}
	.mobile-bar {
		display: none;
	}

	@media (max-width: 860px) {
		.shell {
			grid-template-columns: 1fr;
		}
		.sidebar {
			position: fixed;
			inset: 0 auto 0 0;
			width: var(--sidebar-width);
			z-index: 20;
			transform: translateX(-100%);
			transition: transform var(--transition);
			box-shadow: var(--shadow);
		}
		.nav-open .sidebar {
			transform: none;
		}
		.mobile-bar {
			display: flex;
			gap: var(--space-3);
			padding: var(--space-2) var(--space-3);
			border-bottom: 1px solid var(--border);
			font-size: var(--text-sm);
		}
	}
</style>
