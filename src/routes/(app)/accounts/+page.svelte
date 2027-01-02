<script lang="ts">
	import { enhance } from '$app/forms';
	import Icon from '#lib/components/Icon.svelte';
	import { fullDate, longDate, plural } from '#lib/format.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let busy = $state<string | null>(null);
</script>

<svelte:head><title>Accounts · Mailyr</title></svelte:head>

<div class="page">
	<header class="page-header">
		<div class="stack" style="gap: var(--space-2)">
			<span class="eyebrow">Configuration</span>
			<h1 class="page-title">Accounts</h1>
		</div>
	</header>

	{#if data.connected}
		<div class="alert alert-ok"><Icon name="check_circle" /> Connected {data.connected}. Initial sync is running.</div>
	{/if}
	{#if data.connectError}
		<div class="alert alert-error"><Icon name="error" /> {data.connectError}</div>
	{/if}
	{#if form?.message}
		<div class="alert alert-error"><Icon name="error" /> {form.message}</div>
	{:else if form?.synced}
		<div class="alert alert-ok">
			<Icon name="check_circle" /> Synced {form.synced.email}: {plural(form.synced.added, 'message')} updated.
		</div>
	{/if}

	<section class="panel">
		<div class="panel-header">
			<h2>Connected mailboxes</h2>
			<span class="count">{data.accounts.length}</span>
		</div>
		{#if data.accounts.length === 0}
			<div class="empty-state">
				<span class="logo" style="--logo-size: 34px"></span>
				<p>No mailboxes yet. Connect one below to begin.</p>
			</div>
		{:else}
			<ul class="list">
				{#each data.accounts as a (a.id)}
					<li class="list-item">
						<span class="dot" style="--acct: {a.color}"></span>
						<div class="grow stack" style="gap: 2px">
							<span class="truncate">{a.display_name || a.email}</span>
							<span class="muted mono truncate">
								{a.provider === 'gmail' ? 'Gmail' : 'IMAP / SMTP'} · {a.email}
							</span>
							{#if a.sync_error}
								<span class="err">Sync error: {a.sync_error}</span>
							{/if}
						</div>
						<span class="faint mono synced">
							{a.last_synced_at ? `Synced ${longDate(a.last_synced_at)}` : 'Never synced'}
						</span>
						<form
							method="POST"
							action="?/sync"
							use:enhance={() => {
								busy = a.id;
								return async ({ update }) => {
									await update();
									busy = null;
								};
							}}
						>
							<input type="hidden" name="id" value={a.id} />
							<button class="icon-btn" title="Sync now" disabled={busy === a.id}>
								{#if busy === a.id}<span class="spinner"></span>{:else}<Icon name="sync" />{/if}
							</button>
						</form>
						<form
							method="POST"
							action="?/remove"
							use:enhance={({ cancel }) => {
								if (!confirm(`Disconnect ${a.email}? Cached mail is removed from Mailyr; nothing is deleted at ${a.provider === 'gmail' ? 'Gmail' : 'the provider'}.`)) cancel();
							}}
						>
							<input type="hidden" name="id" value={a.id} />
							<button class="icon-btn" title="Disconnect"><Icon name="link_off" /></button>
						</form>
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	<section class="panel">
		<div class="panel-header">
			<h2>Two-step sign-in</h2>
			<a class="btn btn-sm" href="/login/setup?next=/accounts"><Icon name="add" /> Add authenticator</a>
		</div>
		<ul class="list">
			{#each data.authenticators as f (f.id)}
				<li class="list-item">
					<Icon name="phonelink_lock" />
					<div class="grow stack" style="gap: 2px">
						<span>Authenticator app</span>
						<span class="muted mono">Added {fullDate(f.added)}</span>
					</div>
					{#if data.authenticators.length > 1}
						<form
							method="POST"
							action="?/removeAuthenticator"
							use:enhance={({ cancel }) => {
								if (!confirm('Remove this authenticator? Its codes will stop working for sign-in.')) cancel();
							}}
						>
							<input type="hidden" name="id" value={f.id} />
							<button class="icon-btn" title="Remove"><Icon name="delete" /></button>
						</form>
					{/if}
				</li>
			{/each}
		</ul>
	</section>

	<section class="stack">
		<span class="eyebrow">Connect a mailbox</span>
		<div class="grid">
			{#if data.gmailEnabled}
				<a class="card stack provider" href="/accounts/connect/google" data-sveltekit-reload>
					<Icon name="mail" class="big" />
					<h3>Gmail</h3>
					<p class="muted">Sign in with Google. Mailyr asks for read, modify and send access.</p>
				</a>
			{:else}
				<div class="card stack provider disabled">
					<Icon name="mail" class="big" />
					<h3>Gmail</h3>
					<p class="muted">Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to enable Gmail. Gmail also works over IMAP with an app password.</p>
				</div>
			{/if}
			<a class="card stack provider" href="/accounts/connect/imap">
				<Icon name="dns" class="big" />
				<h3>IMAP / SMTP</h3>
				<p class="muted">iCloud, Outlook, Yahoo, Fastmail, Proton Bridge, or any standard mail server.</p>
			</a>
		</div>
	</section>
</div>

<style>
	.dot {
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--acct);
		flex: none;
	}
	.err {
		color: var(--danger);
		font-size: var(--text-xs);
	}
	.synced {
		font-size: var(--text-xs);
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
		gap: var(--space-4);
	}
	.provider {
		gap: var(--space-2);
	}
	.provider :global(.big) {
		font-size: 1.8rem;
		color: var(--text-muted);
	}
	.provider.disabled {
		opacity: 0.6;
	}
	@media (max-width: 720px) {
		.synced {
			display: none;
		}
	}
</style>
