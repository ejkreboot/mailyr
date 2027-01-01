<script lang="ts">
	import { enhance } from '$app/forms';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let mode = $state<'signin' | 'signup'>('signin');
	let busy = $state(false);

	$effect(() => {
		if (form?.mode) mode = form.mode as 'signin' | 'signup';
	});
</script>

<svelte:head><title>Sign in · Mailyr</title></svelte:head>

{#if form?.confirm}
	<div class="alert alert-ok">Check {form.email} for a confirmation link, then sign in.</div>
{:else if form?.message}
	<div class="alert alert-error">{form.message}</div>
{/if}

<form
	method="POST"
	action="?/{mode}&next={encodeURIComponent(data.next)}"
	class="stack"
	use:enhance={() => {
		busy = true;
		return async ({ update }) => {
			await update({ reset: false });
			busy = false;
		};
	}}
>
	<div class="field">
		<label for="email">Email</label>
		<input class="input" id="email" name="email" type="email" autocomplete="email" required value={form?.email ?? ''} />
	</div>
	<div class="field">
		<label for="password">Password</label>
		<input
			class="input"
			id="password"
			name="password"
			type="password"
			autocomplete={mode === 'signin' ? 'current-password' : 'new-password'}
			minlength={mode === 'signup' ? 8 : undefined}
			required
		/>
	</div>
	<button class="btn btn-primary" disabled={busy}>
		{#if busy}<span class="spinner"></span>{/if}
		{mode === 'signin' ? 'Sign in' : 'Create account'}
	</button>
</form>

{#if data.signups}
	<button class="btn btn-ghost btn-sm" type="button" onclick={() => (mode = mode === 'signin' ? 'signup' : 'signin')}>
		{mode === 'signin' ? 'New here? Create an account' : 'Have an account? Sign in'}
	</button>
{/if}
