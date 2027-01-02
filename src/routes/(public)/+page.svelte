<script lang="ts">
	import { SYSTEMS } from '#lib/systems.ts';

	const systems = [
		{ ...SYSTEMS.com, text: 'Every mailbox reports to one console. Gmail and IMAP together, or each on its own.' },
		{ ...SYSTEMS.cal, text: 'Your events, the calendars you subscribe to, and what remains to be done, side by side.' },
		{ ...SYSTEMS.fin, text: 'Balances, spending and recurring charges from the accounts you choose to connect.' }
	];
</script>

<svelte:head>
	<title>Mailyr · Manage your life in one place</title>
	<meta name="description" content="Mailyr brings your mail, calendar, tasks and finances into one console." />
</svelte:head>

<main class="landing">
	<section class="hero">
		<span class="logo" aria-hidden="true"></span>

		<div class="pitch">
			<h1 class="display">Manage your life in one place.</h1>
			<p class="voice">
				Good evening. I am Mailyr. I will watch over your mail, your calendar and your money. You need only decide
				what matters.
			</p>
			<div class="row actions">
				<a class="btn btn-primary" href="/login">Sign in</a>
				<p class="eyebrow">All systems are functioning normally</p>
			</div>
		</div>
	</section>

	<section class="systems" aria-label="What Mailyr does">
		{#each systems as system (system.code)}
			<article class="screen">
				<h2><span class="code display">{system.code}</span> <span class="eyebrow">{system.name}</span></h2>
				<p>{system.text}</p>
			</article>
		{/each}
	</section>
</main>

<style>
	/* One column, as wide as the hero. */
	.landing {
		flex: 1;
		display: grid;
		grid-template-columns: fit-content(100%);
		place-content: center;
		gap: var(--space-7);
	}
	.hero {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-7);
	}

	.logo {
		--logo-size: clamp(104px, 12vw, 136px);
	}

	.pitch {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
	}
	/* Sized by the actions row: these two wrap to it, so the hero ends where its text does. */
	.pitch h1,
	.voice {
		width: 0;
	}
	.pitch h1 {
		font-size: clamp(1.25rem, 3vw, 1.9rem);
		line-height: 1.4;
		min-width: min(100%, 20ch);
	}
	.voice {
		font-size: var(--text-lg);
		font-weight: 300;
		min-width: 100%;
	}
	.actions {
		flex-wrap: wrap;
		gap: var(--space-4);
	}

	/* Instrument screens, each labelled with a three-letter system code. */
	.systems {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: var(--space-3);
		/* Fill the column without widening it. */
		width: 0;
		min-width: 100%;
	}
	.screen {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		padding: var(--space-4);
		border: 3px solid var(--screen-frame);
		border-radius: var(--radius);
		background: var(--screen);
		color: var(--screen-text);
		box-shadow: inset 0 0 0 1px var(--screen-line);
		font-size: var(--text-sm);
	}
	.screen h2 {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		padding-bottom: var(--space-2);
		border-bottom: 1px solid var(--screen-line);
	}
	.code {
		font-size: var(--text-xl);
	}
	.screen .eyebrow {
		color: var(--screen-text);
	}

	@media (max-width: 560px) {
		.systems {
			grid-template-columns: minmax(0, 1fr);
		}
		.hero {
			flex-direction: column;
			gap: var(--space-4);
		}
		.logo {
			--logo-size: 88px;
		}
		.screen {
			padding: var(--space-3);
		}
	}
</style>
