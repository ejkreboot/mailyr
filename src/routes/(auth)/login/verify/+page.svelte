<script lang="ts">
	import { enhance } from '$app/forms';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let busy = $state(false);
</script>

<svelte:head><title>Verify · Mailyr</title></svelte:head>

{#if form?.message}
	<div class="alert alert-error">{form.message}</div>
{/if}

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
	<div class="field">
		<label for="code">Authenticator code</label>
		<!-- svelte-ignore a11y_autofocus -->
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
			autofocus
		/>
	</div>
	<button class="btn btn-primary" disabled={busy}>
		{#if busy}<span class="spinner"></span>{/if}
		Verify
	</button>
</form>

<form method="POST" action="/auth/signout" class="stack">
	<button class="btn btn-ghost btn-sm">Sign out</button>
</form>
