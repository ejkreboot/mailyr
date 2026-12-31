<script lang="ts">
	import { page } from '$app/state';
	import { invalidate } from '$app/navigation';
	import { onMount } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';
	import AccountPicker from '#lib/components/finance/AccountPicker.svelte';
	import { chooseAccounts } from '#lib/components/finance/account-picker.svelte.ts';
	import { openPlaidLink } from '#lib/components/finance/plaid-link.ts';
	import { longDate, plural } from '#lib/format.ts';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	/** Balances and transactions change about once a day at the source. */
	const STALE_MS = 6 * 60 * 60_000;
	/** While a new connection's history is still arriving, look again this often. */
	const FOLLOW_UP_MS = 20_000;
	const FOLLOW_UP_LIMIT = 15;

	let syncing = $state(false);
	let linking = $state(false);
	let notice = $state<{ kind: 'ok' | 'error'; text: string } | null>(null);
	let followUp: ReturnType<typeof setTimeout> | undefined;
	let followUps = 0;

	const finance = $derived(data.finance);
	const title = $derived(
		page.url.pathname.startsWith('/finance/spending') ? 'Spending' : page.url.pathname.startsWith('/finance/recurring') ? 'Subscriptions' : 'Balances'
	);
	const broken = $derived(finance.items.filter((i) => i.status !== 'ok'));
	/** Connected, with the choice of accounts still to make. */
	const unchosen = $derived(finance.items.filter((i) => i.needs_accounts));
	const importing = $derived(!finance.demo && finance.items.some((i) => i.status === 'ok' && !i.needs_accounts && i.history_status !== 'complete'));
	const updated = $derived(
		finance.items
			.map((i) => i.last_synced_at)
			.filter((d): d is string => !!d)
			.sort()[0] ?? null
	);
	const canConnect = $derived(finance.enabled && finance.migrated && !finance.demo);

	async function sync() {
		if (syncing || finance.demo) return;
		syncing = true;
		clearTimeout(followUp);
		try {
			const res = await fetch('/api/finance/sync', { method: 'POST' });
			const body = await res.json().catch(() => null);
			await invalidate('app:finance');
			const pending = body?.results?.some((r: { history: string; error: string | null }) => !r.error && r.history !== 'complete');
			if (pending && followUps++ < FOLLOW_UP_LIMIT) followUp = setTimeout(sync, FOLLOW_UP_MS);
		} finally {
			syncing = false;
		}
	}

	async function link(itemId?: string) {
		if (linking) return;
		linking = true;
		notice = null;
		try {
			const outcome = await openPlaidLink({ itemId });
			if (outcome.status === 'closed') return;
			if (outcome.choose) {
				// Several accounts: nothing is added until the user picks.
				await invalidate('app:finance');
				chooseAccounts(outcome.choose, outcome.institution ?? 'Your institution', true);
				return;
			}
			notice = { kind: 'ok', text: `${outcome.status === 'connected' ? 'Connected' : 'Reconnected'} ${outcome.institution ?? 'your institution'}.` };
			followUps = 0;
			await sync();
		} catch (e) {
			notice = { kind: 'error', text: e instanceof Error ? e.message : 'Could not connect.' };
		} finally {
			linking = false;
			await invalidate('app:finance');
		}
	}

	/** The account chooser saved (and synced) a choice. */
	function chosen(outcome: { institution: string; added: number; total: number }) {
		notice = {
			kind: 'ok',
			text: outcome.added ? `Added ${plural(outcome.added, 'account')} from ${outcome.institution}.` : `${outcome.institution}: ${plural(outcome.total, 'account')} in Mailyr.`
		};
		// A newly added account's older history keeps arriving for a few minutes.
		followUps = 0;
		if (outcome.added) followUp = setTimeout(sync, FOLLOW_UP_MS);
	}

	onMount(() => {
		const stale = finance.items.some((i) => i.status === 'ok' && !i.needs_accounts && (!i.last_synced_at || Date.now() - Date.parse(i.last_synced_at) > STALE_MS || i.history_status !== 'complete'));
		if (stale) sync();
		return () => clearTimeout(followUp);
	});
</script>

<svelte:head><title>{title} · Finance · Mailyr</title></svelte:head>

<div class="page">
	<header class="page-header">
		<div class="stack" style="gap: var(--space-2)">
			<span class="eyebrow">Finance</span>
			<h1 class="page-title">{title}</h1>
		</div>
		<div class="row actions">
			{#if finance.demo}<span class="badge badge-warn">Sample data</span>{/if}
			{#if finance.items.length && !finance.demo}
				<span class="faint mono updated">{syncing ? 'Updating…' : updated ? `Updated ${longDate(updated)}` : 'Not updated yet'}</span>
				<button class="icon-btn" onclick={sync} disabled={syncing} title="Update now" aria-label="Update now">
					{#if syncing}<span class="spinner"></span>{:else}<Icon name="sync" />{/if}
				</button>
			{/if}
			{#if canConnect}
				<button class="btn" class:btn-primary={!finance.items.length} onclick={() => link()} disabled={linking}>
					<Icon name="add" /> Connect {finance.items.length ? 'another' : 'a bank'}
				</button>
			{/if}
		</div>
	</header>

	{#if !finance.migrated}
		<div class="alert alert-warn">
			<Icon name="database" />
			<span>The finance tables aren’t in this Supabase project yet. Apply the migration with <span class="mono">supabase db push</span>, then reload.</span>
		</div>
	{:else if !finance.enabled && !finance.demo}
		<div class="alert alert-warn">
			<Icon name="key" />
			<span>Set <span class="mono">PLAID_CLIENT_ID</span> and <span class="mono">PLAID_SECRET</span> to connect banks.</span>
		</div>
	{/if}
	{#if notice}
		<div class="alert" class:alert-error={notice.kind === 'error'} class:alert-ok={notice.kind === 'ok'}>
			<Icon name={notice.kind === 'ok' ? 'check_circle' : 'error'} />
			<span class="grow">{notice.text}</span>
			<button class="icon-btn" onclick={() => (notice = null)} aria-label="Dismiss"><Icon name="close" /></button>
		</div>
	{/if}
	{#each broken as item (item.id)}
		<div class="alert alert-error">
			<Icon name="link_off" />
			<span class="grow">
				{item.institution_name}: {item.status === 'login_required' ? 'sign in again to keep it updating.' : (item.error ?? 'could not update.')}
			</span>
			{#if item.status === 'login_required'}
				<button class="btn btn-sm" onclick={() => link(item.id)} disabled={linking}>Reconnect</button>
			{/if}
		</div>
	{/each}
	{#each unchosen as item (item.id)}
		<div class="alert">
			<Icon name="checklist" />
			<span class="grow">{item.institution_name} is connected. No accounts have been added yet.</span>
			<button class="btn btn-sm" onclick={() => chooseAccounts(item.id, item.institution_name, true)}>Choose accounts</button>
		</div>
	{/each}
	{#if importing}
		<div class="alert" role="status">
			<span class="hal pulse"></span>
			<span>Importing transaction history. Older months arrive over the next few minutes.</span>
		</div>
	{/if}

	{#if finance.items.length || page.url.pathname.startsWith('/finance/oauth')}
		{@render children()}
	{:else if finance.migrated}
		<section class="panel">
			<div class="empty-state">
				<span class="hal" style="--hal-size: 34px"></span>
				<p>No accounts connected.</p>
				{#if canConnect}
					<button class="btn btn-primary" onclick={() => link()} disabled={linking}><Icon name="account_balance" /> Connect a bank</button>
				{/if}
			</div>
		</section>
	{/if}
</div>

<AccountPicker ondone={chosen} />

<style>
	.actions {
		gap: var(--space-2);
		flex-wrap: wrap;
	}
	.updated {
		font-size: var(--text-xs);
	}
	@media (max-width: 720px) {
		.updated {
			display: none;
		}
	}
</style>
