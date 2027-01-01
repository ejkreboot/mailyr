<script lang="ts">
	import { SYSTEMS } from '#lib/systems.ts';

	const systems = [
		{ ...SYSTEMS.com, text: 'Every mailbox reports to one console. Gmail and IMAP together, or each on its own.' },
		{
			...SYSTEMS.snd,
			text: 'Name a sender and I will show you everything they sent. Archive it, delete it, block them, or ask to be unsubscribed.'
		},
		{ ...SYSTEMS.cal, text: 'Your events, the calendars you subscribe to, and what remains to be done, side by side.' },
		{
			...SYSTEMS.fin,
			text: 'Balances, spending and recurring charges from the accounts you choose to connect.'
		}
	];
</script>

<svelte:head>
	<title>Mailyr · Manage your life in one place</title>
	<meta name="description" content="Mailyr brings your mail, calendar, tasks and finances into one console." />
</svelte:head>

<main class="landing">
	<section class="hero">
		<div class="mainframe" aria-hidden="true">
			<div class="lamps"><i class="on"></i><i class="busy"></i><i></i><i></i></div>
			<span class="bay"></span>
			<span class="bay"></span>
			<span class="bay"></span>
		</div>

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
	.landing {
		flex: 1;
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: var(--space-7);
	}
	.hero {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-7);
	}

	/* A brushed-metal mainframe cabinet: indicator lamps over three recessed vent bays. */
	.mainframe {
		flex: none;
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		width: clamp(104px, 12vw, 136px);
		aspect-ratio: 3 / 4;
		padding: var(--space-2);
		border-radius: var(--radius);
		background: var(--cabinet);
		box-shadow:
			var(--shadow),
			inset 0 1px 0 var(--cabinet-light),
			inset 0 -1px 0 var(--cabinet-bay);
	}
	.lamps {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-1);
		padding: 2px var(--space-1) 0;
	}
	.lamps i {
		width: 5px;
		height: 5px;
		border-radius: var(--radius-pill);
		background: var(--cabinet-lamp);
	}
	.lamps .on {
		background: var(--accent);
		box-shadow: 0 0 6px var(--accent);
	}
	.lamps .busy {
		background: var(--cabinet-light);
		animation: blink 2.4s steps(2, jump-none) infinite;
	}
	@keyframes blink {
		50% {
			opacity: 0.25;
		}
	}
	/* Slats sit inside the bay's padding, on a dark recess. */
	.bay {
		flex: 1;
		padding: var(--space-1) var(--space-2);
		border-radius: var(--radius-sm);
		background:
			repeating-linear-gradient(to bottom, var(--cabinet-slat) 0 2px, transparent 2px 6px) content-box,
			linear-gradient(var(--cabinet-bay), var(--cabinet-bay)) border-box;
		box-shadow:
			inset 0 1px 2px var(--screen-frame),
			0 1px 0 var(--cabinet-light);
	}

	.pitch {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
	}
	.pitch h1 {
		font-size: clamp(1.25rem, 3vw, 1.9rem);
		line-height: 1.4;
		max-width: 20ch;
	}
	.voice {
		font-size: var(--text-lg);
		font-weight: 300;
		max-width: 52ch;
	}
	.actions {
		flex-wrap: wrap;
		gap: var(--space-4);
	}

	/* Instrument screens, each labelled with a three-letter system code. */
	.systems {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: var(--space-3);
		padding-inline: var(--space-6);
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

	@media (max-width: 760px) {
		.systems {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			padding-inline: 0;
		}
	}
	@media (max-width: 560px) {
		.hero {
			flex-direction: column;
			gap: var(--space-4);
		}
		.mainframe {
			width: 88px;
			gap: var(--space-1);
		}
		.screen {
			padding: var(--space-3);
		}
	}
</style>
