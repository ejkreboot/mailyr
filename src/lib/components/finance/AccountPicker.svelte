<script lang="ts">
	// Chooses which of an institution's accounts Mailyr holds: right after connecting, or later.
	import { invalidate } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import { money } from '#lib/finance/money.ts';
	import type { AccountChoice } from '#lib/finance/types.ts';
	import { plural } from '#lib/format.ts';
	import { picker } from './account-picker.svelte.ts';

	let { ondone }: { ondone?: (outcome: { institution: string; added: number; total: number }) => void } = $props();

	let dialog: HTMLDialogElement;
	let accounts = $state<AccountChoice[]>([]);
	let selected = $state<string[]>([]);
	let loading = $state(false);
	let saving = $state(false);
	let error = $state<string | null>(null);

	const request = $derived(picker.request);
	/** Accounts in Mailyr now that would be taken out, with their transactions. */
	const removing = $derived(accounts.filter((a) => a.selected && !selected.includes(a.id)).length);
	const changed = $derived(accounts.some((a) => a.selected !== selected.includes(a.id)));

	$effect(() => {
		if (request) {
			if (!dialog.open) dialog.showModal();
			load(request.itemId, request.fresh);
		} else if (dialog?.open) dialog.close();
	});

	async function load(itemId: string, fresh: boolean) {
		loading = true;
		error = null;
		accounts = [];
		selected = [];
		try {
			const res = await fetch(`/api/finance/items/${itemId}/accounts`);
			const body = await res.json().catch(() => ({}));
			if (!res.ok) throw new Error(body?.message ?? `Request failed (${res.status})`);
			// A fresh connection has nothing added yet: offer everything, to be unticked. Accounts
			// another login at this institution already brought in start unticked, so they aren't counted twice.
			accounts = (body.accounts as AccountChoice[]).map((a) => (fresh ? { ...a, selected: false } : a));
			selected = accounts.filter((a) => (fresh ? !a.duplicate : a.selected)).map((a) => a.id);
		} catch (e) {
			error = e instanceof Error ? e.message : 'Could not load the accounts.';
		} finally {
			loading = false;
		}
	}

	async function save() {
		if (!request || saving) return;
		saving = true;
		error = null;
		try {
			const res = await fetch(`/api/finance/items/${request.itemId}/accounts`, {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ accounts: selected })
			});
			const body = await res.json().catch(() => ({}));
			if (!res.ok) throw new Error(body?.message ?? `Request failed (${res.status})`);
			if (body.result?.error) throw new Error(body.result.error);
			const outcome = { institution: request.institution, added: accounts.filter((a) => !a.selected && selected.includes(a.id)).length, total: selected.length };
			await invalidate('app:finance');
			picker.request = null;
			ondone?.(outcome);
		} catch (e) {
			error = e instanceof Error ? e.message : 'Could not save.';
			await invalidate('app:finance');
		} finally {
			saving = false;
		}
	}

	/** Subtypes such as "auto" or "529" need their type beside them to read as an account. */
	const TYPE: Record<string, string> = { loan: 'Loan', investment: 'Investment', brokerage: 'Investment' };
	const kind = (a: AccountChoice) => {
		const label = a.subtype || a.type;
		const type = a.subtype ? TYPE[a.type] : undefined;
		return label.charAt(0).toUpperCase() + label.slice(1) + (type && !label.toLowerCase().includes(type.toLowerCase()) ? ` · ${type}` : '');
	};
	const toggleAll = () => (selected = selected.length === accounts.length ? [] : accounts.map((a) => a.id));
</script>

<dialog bind:this={dialog} class="dialog panel" onclose={() => (picker.request = null)} aria-labelledby="account-picker-title">
	{#if request}
		<div class="panel-header">
			<div class="stack head">
				<span class="eyebrow">{request.fresh ? 'Add accounts' : 'Accounts'}</span>
				<h2 id="account-picker-title">{request.institution}</h2>
			</div>
			<button class="icon-btn" onclick={() => (picker.request = null)} aria-label="Close"><Icon name="close" /></button>
		</div>

		{#if loading}
			<div class="empty-state"><span class="spinner"></span></div>
		{:else if !accounts.length}
			<div class="empty-state">
				<p>{error ?? 'This institution shared no accounts.'}</p>
			</div>
		{:else}
			<ul class="list">
				{#each accounts as a (a.id)}
					<li>
						<label class="list-item choice">
							<input type="checkbox" class="checkbox" bind:group={selected} value={a.id} disabled={saving} />
							<span class="grow stack who">
								<span class="row name">
									<span class="truncate">{a.name}</span>
									{#if a.duplicate}<span class="badge badge-warn">Already added</span>{/if}
								</span>
								<span class="muted mono sub truncate">{kind(a)}{a.mask ? ` ··${a.mask}` : ''}</span>
							</span>
							<span class="mono">{a.balance == null ? '—' : money(a.balance, a.currency)}</span>
						</label>
					</li>
				{/each}
			</ul>
			{#if error}<div class="alert alert-error note"><Icon name="error" /> {error}</div>{/if}
			{#if removing}
				<div class="alert alert-warn note">
					<Icon name="delete" />
					{plural(removing, 'account')} and {removing === 1 ? 'its' : 'their'} transactions will be removed from Mailyr.
				</div>
			{/if}
			<div class="row footer">
				<button class="btn btn-sm btn-ghost" onclick={toggleAll} disabled={saving}>{selected.length === accounts.length ? 'Select none' : 'Select all'}</button>
				<span class="grow"></span>
				<button class="btn" onclick={() => (picker.request = null)} disabled={saving}>Cancel</button>
				<button class="btn btn-primary" onclick={save} disabled={saving || (request.fresh ? !selected.length : !changed)}>
					{#if saving}<span class="spinner"></span>{/if}
					{request.fresh ? `Add ${plural(selected.length, 'account')}` : 'Save'}
				</button>
			</div>
		{/if}
	{/if}
</dialog>

<style>
	.dialog {
		width: min(480px, calc(100vw - 2 * var(--space-4)));
		max-height: calc(100vh - 2 * var(--space-6));
		padding: 0;
		color: var(--text);
		box-shadow: var(--shadow);
		overflow: auto;
	}
	.dialog::backdrop {
		background: rgb(0 0 0 / 0.55);
		backdrop-filter: blur(2px);
	}
	.head,
	.who {
		gap: 2px;
	}
	.choice {
		gap: var(--space-4);
		cursor: pointer;
	}
	.sub {
		font-size: var(--text-xs);
	}
	.name {
		gap: var(--space-2);
		min-width: 0;
	}
	.name .badge {
		flex: none;
		height: 18px;
	}
	.note {
		margin: var(--space-3) var(--space-5) 0;
	}
	.footer {
		gap: var(--space-2);
		padding: var(--space-4) var(--space-5);
		margin-top: var(--space-3);
		border-top: 1px solid var(--border);
	}
</style>
