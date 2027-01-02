<script lang="ts">
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<main class="login">
	<section class="stack card">
		<div class="row brand">
			<span class="logo" style="--logo-size: 22px"></span>
			<span class="display wordmark">Mailyr</span>
		</div>

		{@render children()}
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
</style>
