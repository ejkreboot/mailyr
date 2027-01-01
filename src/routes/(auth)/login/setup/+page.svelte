<script lang="ts">
	import { enhance } from '$app/forms';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let busy = $state(false);

	/** The secret in groups of four, for typing into an authenticator by hand. */
	const grouped = $derived(data.secret.replace(/(.{4})/g, '$1 ').trim());
</script>

<svelte:head><title>Set up two-step sign-in · Mailyr</title></svelte:head>

{#if form?.message}
	<div class="alert alert-error">{form.message}</div>
{/if}

<p class="muted">Scan with an authenticator app, then enter the code it shows.</p>

<div class="stack scan">
	<img class="qr" src={data.qr} alt="QR code for your authenticator app" width="176" height="176" />
	<span class="mono hint">{grouped}</span>
</div>

<form
	method="POST"
	action="?next={encodeURIComponent(data.next)}"
	class="stack"
	use:enhance={() => {
		busy = true;
		return async ({ update }) => {
			await update();
			busy = false;
		};
	}}
>
	<input type="hidden" name="factorId" value={data.factorId} />
	<input type="hidden" name="qr" value={data.qr} />
	<input type="hidden" name="secret" value={data.secret} />
	<div class="field">
		<label for="code">Authenticator code</label>
		<input
			class="input input-code"
			id="code"
			name="code"
			inputmode="numeric"
			autocomplete="one-time-code"
			pattern="[0-9 ]*"
			maxlength="7"
			placeholder="000000"
			required
		/>
	</div>
	<button class="btn btn-primary" disabled={busy}>
		{#if busy}<span class="spinner"></span>{/if}
		{data.enrolled ? 'Add authenticator' : 'Turn on two-step sign-in'}
	</button>
</form>

{#if data.enrolled}
	<a class="btn btn-ghost btn-sm" href={data.next}>Cancel</a>
{:else}
	<form method="POST" action="/auth/signout" class="stack">
		<button class="btn btn-ghost btn-sm">Sign out</button>
	</form>
{/if}

<style>
	.scan {
		align-items: center;
		gap: var(--space-3);
	}
</style>
