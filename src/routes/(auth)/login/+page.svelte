<script lang="ts">
	import { enhance } from '$app/forms';
	import type { PageProps } from './$types';

	let { form }: PageProps = $props();
	let mode = $state<'signin' | 'signup'>('signin');
	let busy = $state(false);

	$effect(() => {
		if (form?.mode) mode = form.mode as 'signin' | 'signup';
	});
</script>

<svelte:head><title>Sign in · Mailyr</title></svelte:head>

<main class="login">
	<div class="monolith" aria-hidden="true"></div>

	<section class="stack card">
		<div class="row brand">
			<span class="hal" style="--hal-size: 22px"></span>
			<span class="display wordmark">Mailyr</span>
		</div>
		<p class="muted">Every inbox, one console. Junk dealt with in bulk.</p>

		{#if form?.confirm}
			<div class="alert alert-ok">Check {form.email} for a confirmation link, then sign in.</div>
		{:else if form?.message}
			<div class="alert alert-error">{form.message}</div>
		{/if}

		<form
			method="POST"
			action="?/{mode}"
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

		<button class="btn btn-ghost btn-sm" type="button" onclick={() => (mode = mode === 'signin' ? 'signup' : 'signin')}>
			{mode === 'signin' ? 'New here? Create an account' : 'Have an account? Sign in'}
		</button>
	</section>
</main>

<style>
	.login {
		min-height: 100vh;
		display: grid;
		place-items: center;
		padding: var(--space-5);
		position: relative;
		overflow: hidden;
	}
	.monolith {
		position: absolute;
		width: 90px;
		height: 400px;
		left: 12%;
		bottom: -40px;
		background: linear-gradient(100deg, #000 0%, #14161c 60%, #000 100%);
		border: 1px solid var(--border);
		box-shadow: var(--shadow);
		opacity: 0.8;
	}
	.card {
		width: min(400px, 100%);
		padding: var(--space-6);
		box-shadow: var(--shadow);
		position: relative;
	}
	.brand {
		gap: var(--space-3);
	}
	.wordmark {
		font-size: var(--text-lg);
	}
	@media (max-width: 720px) {
		.monolith {
			display: none;
		}
	}
</style>
