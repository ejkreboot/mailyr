<script lang="ts">
	import { enhance } from '$app/forms';
	import Icon from '#lib/components/Icon.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	// Prefer what the user last submitted (after a failure) over the server-built draft.
	const initial = $derived(form?.values ?? data.draft);
	let accountId = $state('');
	let to = $state('');
	let cc = $state('');
	let bcc = $state('');
	let subject = $state('');
	let text = $state('');
	let showCc = $state(false);
	let sending = $state(false);

	$effect(() => {
		accountId = initial.accountId;
		to = initial.to;
		cc = initial.cc;
		bcc = initial.bcc;
		subject = initial.subject;
		text = initial.text;
		showCc = Boolean(initial.cc || initial.bcc);
	});

	const title = $derived(
		{ new: 'New message', reply: 'Reply', replyAll: 'Reply all', forward: 'Forward' }[data.mode]
	);
</script>

<svelte:head><title>{title} · Mailyr</title></svelte:head>

<div class="page">
	<header class="page-header">
		<div class="stack" style="gap: var(--space-2)">
			<span class="eyebrow">Compose</span>
			<h1 class="page-title">{title}</h1>
		</div>
	</header>

	{#if data.accounts.length === 0}
		<div class="panel empty-state">
			<span class="logo" style="--logo-size: 34px"></span>
			<p>Connect a mailbox before sending mail.</p>
			<a class="btn btn-primary" href="/accounts">Connect a mailbox</a>
		</div>
	{:else}
		{#if form?.message}<div class="alert alert-error"><Icon name="error" /> {form.message}</div>{/if}

		<form
			class="panel stack form"
			method="POST"
			action="?/send"
			use:enhance={() => {
				sending = true;
				return async ({ update }) => {
					await update({ reset: false });
					sending = false;
				};
			}}
		>
			<input type="hidden" name="inReplyTo" value={initial.inReplyTo} />
			<input type="hidden" name="references" value={initial.references} />

			<div class="field">
				<label for="from">From</label>
				<select id="from" name="accountId" class="select" bind:value={accountId} required>
					{#each data.accounts as a (a.id)}
						<option value={a.id}>{a.display_name ? `${a.display_name} <${a.email}>` : a.email}</option>
					{/each}
				</select>
			</div>

			<div class="field">
				<div class="spread">
					<label for="to">To</label>
					{#if !showCc}<button type="button" class="btn btn-sm btn-ghost" onclick={() => (showCc = true)}>Cc / Bcc</button>{/if}
				</div>
				<input id="to" name="to" class="input" bind:value={to} placeholder="name@example.com, …" autocomplete="off" />
			</div>

			{#if showCc}
				<div class="field">
					<label for="cc">Cc</label>
					<input id="cc" name="cc" class="input" bind:value={cc} autocomplete="off" />
				</div>
				<div class="field">
					<label for="bcc">Bcc</label>
					<input id="bcc" name="bcc" class="input" bind:value={bcc} autocomplete="off" />
				</div>
			{/if}

			<div class="field">
				<label for="subject">Subject</label>
				<input id="subject" name="subject" class="input" bind:value={subject} />
			</div>

			<div class="field">
				<label for="text">Message</label>
				<textarea id="text" name="text" class="textarea body" rows="16" bind:value={text}></textarea>
			</div>

			<div class="row end">
				<a class="btn btn-ghost" href="/mail/inbox">Discard</a>
				<button class="btn btn-primary" disabled={sending}>
					{#if sending}<span class="spinner"></span>{:else}<Icon name="send" />{/if} Send
				</button>
			</div>
		</form>
	{/if}
</div>

<style>
	.form {
		padding: var(--space-5);
		gap: var(--space-4);
	}
	.body {
		min-height: 320px;
		font-family: var(--font-mono);
		font-size: var(--text-sm);
	}
	.end {
		justify-content: flex-end;
	}
</style>
