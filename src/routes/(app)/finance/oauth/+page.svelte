<script lang="ts">
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { openPlaidLink } from '#lib/components/finance/plaid-link.ts';

	// A bank's OAuth sign-in returns here; Plaid Link picks up where it left off.
	let error = $state<string | null>(null);

	onMount(async () => {
		try {
			await openPlaidLink({ resume: true });
			await goto('/finance', { invalidateAll: true });
		} catch (e) {
			error = e instanceof Error ? e.message : 'The bank connection did not complete.';
		}
	});
</script>

{#if error}
	<div class="alert alert-error"><Icon name="error" /> <span class="grow">{error}</span> <a class="btn btn-sm" href="/finance">Back</a></div>
{:else}
	<div class="alert" role="status"><span class="logo pulse"></span> <span>Finishing the bank connection…</span></div>
{/if}
