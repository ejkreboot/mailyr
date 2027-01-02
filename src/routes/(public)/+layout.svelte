<script lang="ts">
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<div class="site">
	<header class="spread">
		<a class="row" href="/">
			<span class="logo" style="--logo-size: 18px"></span>
			<span class="display">Mailyr</span>
		</a>
		<a class="btn" href="/login">Sign in</a>
	</header>

	{@render children()}

	<footer class="site-footer">
		<a href="/privacy">Privacy Policy</a>
		<a href="/terms">Terms of Service</a>
		<a href="mailto:eric@mailyr.io">eric@mailyr.io</a>
	</footer>
</div>
