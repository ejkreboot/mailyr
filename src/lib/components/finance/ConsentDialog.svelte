<script lang="ts">
	// The terms the account holder agrees to before a bank is connected (or, for a connection
	// made before consent was recorded, before it is used again).
	import Icon from '#lib/components/Icon.svelte';
	import { CONSENT_STATEMENT, CONSENT_TERMS } from '#lib/finance/consent.ts';
	import { answerConsent, consent } from './consent.svelte.ts';

	let dialog: HTMLDialogElement;
	let agreed = $state(false);

	const request = $derived(consent.request);

	$effect(() => {
		if (request) {
			agreed = false;
			if (!dialog.open) dialog.showModal();
		} else if (dialog?.open) dialog.close();
	});
</script>

<dialog bind:this={dialog} class="dialog panel" onclose={() => answerConsent(false)} aria-labelledby="consent-title">
	{#if request}
		<div class="panel-header">
			<div class="stack head">
				<span class="eyebrow">Consent</span>
				<h2 id="consent-title">{request.institution ?? 'Connect a bank'}</h2>
			</div>
			<button class="icon-btn" onclick={() => answerConsent(false)} aria-label="Close"><Icon name="close" /></button>
		</div>

		<ul class="terms">
			{#each CONSENT_TERMS as term (term)}
				<li>{term}</li>
			{/each}
		</ul>

		<label class="agree">
			<input type="checkbox" class="checkbox" bind:checked={agreed} />
			<span>{CONSENT_STATEMENT}</span>
		</label>

		<div class="row footer">
			<span class="grow"></span>
			<button class="btn" onclick={() => answerConsent(false)}>Cancel</button>
			<button class="btn btn-primary" onclick={() => answerConsent(true)} disabled={!agreed}>Agree and continue</button>
		</div>
	{/if}
</dialog>

<style>
	.dialog {
		width: min(520px, calc(100vw - 2 * var(--space-4)));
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
	.head {
		gap: 2px;
	}
	.terms {
		display: grid;
		gap: var(--space-3);
		margin: 0;
		padding: var(--space-5) var(--space-5) var(--space-4) calc(var(--space-5) + 1.1em);
		font-size: var(--text-sm);
		line-height: 1.5;
	}
	.terms li::marker {
		color: var(--text-faint);
	}
	.agree {
		display: flex;
		align-items: flex-start;
		gap: var(--space-3);
		margin: 0 var(--space-5);
		padding: var(--space-3) var(--space-4);
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--surface-2);
		font-size: var(--text-sm);
		line-height: 1.5;
		cursor: pointer;
	}
	.agree .checkbox {
		flex: none;
		margin-top: 2px;
	}
	.footer {
		gap: var(--space-2);
		padding: var(--space-4) var(--space-5);
		margin-top: var(--space-4);
		border-top: 1px solid var(--border);
	}
</style>
