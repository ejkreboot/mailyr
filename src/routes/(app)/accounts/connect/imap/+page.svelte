<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import Icon from '#lib/components/Icon.svelte';
	import { IMAP_PRESETS, getPreset, guessPreset } from '#lib/imap-presets.ts';
	import type { PageProps } from './$types';

	let { form }: PageProps = $props();

	const v = untrack(() => form?.values);
	const initial = getPreset(v?.preset ?? 'custom');

	let email = $state(v?.email ?? '');
	let displayName = $state(v?.displayName ?? '');
	let password = $state('');
	let presetId = $state(initial.id);
	let presetTouched = $state(Boolean(v?.preset));
	let imapHost = $state(v?.imapHost ?? initial.imap.host);
	let imapPort = $state(v?.imapPort ?? String(initial.imap.port));
	let imapSecurity = $state(v?.imapSecurity ?? initial.imap.security);
	let imapUser = $state(v?.imapUser ?? '');
	let smtpHost = $state(v?.smtpHost ?? initial.smtp.host);
	let smtpPort = $state(v?.smtpPort ?? String(initial.smtp.port));
	let smtpSecurity = $state(v?.smtpSecurity ?? initial.smtp.security);
	let smtpUser = $state(v?.smtpUser ?? '');
	let smtpPass = $state('');
	let busy = $state(false);

	const preset = $derived(getPreset(presetId));

	function applyPreset(id: string) {
		const p = getPreset(id);
		presetId = p.id;
		imapHost = p.imap.host;
		imapPort = String(p.imap.port);
		imapSecurity = p.imap.security;
		smtpHost = p.smtp.host;
		smtpPort = String(p.smtp.port);
		smtpSecurity = p.smtp.security;
	}

	function onEmailInput() {
		if (presetTouched) return;
		const guess = guessPreset(email);
		if (guess !== presetId) applyPreset(guess);
	}

	function onPresetChange() {
		presetTouched = true;
		applyPreset(presetId);
	}
</script>

<svelte:head><title>Connect IMAP / SMTP · Mailyr</title></svelte:head>

<div class="page narrow">
	<header class="page-header">
		<div class="stack" style="gap: var(--space-2)">
			<a class="muted back" href="/accounts"><Icon name="arrow_back" /> Accounts</a>
			<span class="eyebrow">Connect a mailbox</span>
			<h1 class="page-title">IMAP / SMTP</h1>
		</div>
	</header>

	{#if form?.message}
		<div class="alert alert-error"><Icon name="error" /> {form.message}</div>
	{/if}

	<form
		class="panel stack form"
		method="POST"
		use:enhance={() => {
			busy = true;
			return async ({ update }) => {
				await update({ reset: false });
				password = '';
				smtpPass = '';
				busy = false;
			};
		}}
	>
		<div class="field">
			<label for="email">Email address</label>
			<input
				id="email"
				name="email"
				class="input"
				type="email"
				autocomplete="email"
				placeholder="you@example.com"
				required
				bind:value={email}
				oninput={onEmailInput}
			/>
		</div>

		<div class="field">
			<label for="displayName">Display name <span class="faint">(optional)</span></label>
			<input id="displayName" name="displayName" class="input" autocomplete="name" bind:value={displayName} />
		</div>

		<div class="field">
			<label for="preset">Provider</label>
			<select id="preset" name="preset" class="select" bind:value={presetId} onchange={onPresetChange}>
				{#each IMAP_PRESETS as p (p.id)}
					<option value={p.id}>{p.label}</option>
				{/each}
			</select>
			<span class="hint">{preset.hint}</span>
			{#if preset.helpUrl}
				<a class="hint link" href={preset.helpUrl} target="_blank" rel="noopener noreferrer">
					<Icon name="open_in_new" /> {preset.helpLabel}
				</a>
			{/if}
		</div>

		<div class="field">
			<label for="password">{preset.appPassword ? 'App password' : 'Password'}</label>
			<input
				id="password"
				name="password"
				class="input"
				type="password"
				autocomplete="off"
				required
				bind:value={password}
			/>
			{#if preset.appPassword}
				<span class="hint">Use an app-specific password. Your regular account password will not work.</span>
			{/if}
		</div>

		<details class="advanced">
			<summary><Icon name="tune" /> Advanced server settings</summary>

			<div class="stack section">
				<span class="eyebrow">Incoming (IMAP)</span>
				<div class="grid">
					<div class="field wide">
						<label for="imapHost">Host</label>
						<input id="imapHost" name="imapHost" class="input" placeholder="imap.example.com" bind:value={imapHost} />
					</div>
					<div class="field">
						<label for="imapPort">Port</label>
						<input id="imapPort" name="imapPort" class="input" inputmode="numeric" bind:value={imapPort} />
					</div>
					<div class="field">
						<label for="imapSecurity">Security</label>
						<select id="imapSecurity" name="imapSecurity" class="select" bind:value={imapSecurity}>
							<option value="tls">SSL/TLS</option>
							<option value="starttls">STARTTLS</option>
						</select>
					</div>
					<div class="field wide">
						<label for="imapUser">Username</label>
						<input id="imapUser" name="imapUser" class="input" placeholder={email || 'Same as email address'} bind:value={imapUser} />
					</div>
				</div>
			</div>

			<div class="stack section">
				<span class="eyebrow">Outgoing (SMTP)</span>
				<div class="grid">
					<div class="field wide">
						<label for="smtpHost">Host</label>
						<input id="smtpHost" name="smtpHost" class="input" placeholder="smtp.example.com" bind:value={smtpHost} />
					</div>
					<div class="field">
						<label for="smtpPort">Port</label>
						<input id="smtpPort" name="smtpPort" class="input" inputmode="numeric" bind:value={smtpPort} />
					</div>
					<div class="field">
						<label for="smtpSecurity">Security</label>
						<select id="smtpSecurity" name="smtpSecurity" class="select" bind:value={smtpSecurity}>
							<option value="tls">SSL/TLS</option>
							<option value="starttls">STARTTLS</option>
						</select>
					</div>
					<div class="field">
						<label for="smtpUser">Username</label>
						<input id="smtpUser" name="smtpUser" class="input" placeholder="Same as IMAP" bind:value={smtpUser} />
					</div>
					<div class="field">
						<label for="smtpPass">Password</label>
						<input
							id="smtpPass"
							name="smtpPass"
							class="input"
							type="password"
							autocomplete="off"
							placeholder="Same as IMAP"
							bind:value={smtpPass}
						/>
					</div>
				</div>
			</div>
		</details>

		<div class="row actions">
			<button class="btn btn-primary" disabled={busy}>
				{#if busy}<span class="spinner"></span> Testing connection{:else}<Icon name="link" /> Connect{/if}
			</button>
			<a class="btn btn-ghost" href="/accounts">Cancel</a>
		</div>
		<p class="hint">Mailyr logs in to IMAP and verifies SMTP before saving. Credentials are stored encrypted.</p>
	</form>
</div>

<style>
	.narrow {
		max-width: 640px;
	}
	.back {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		font-size: var(--text-sm);
	}
	.form {
		padding: var(--space-5);
		gap: var(--space-4);
	}
	.link {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		color: var(--focus);
	}
	.advanced summary {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		cursor: pointer;
		color: var(--text-muted);
		font-size: var(--text-sm);
	}
	.section {
		margin-top: var(--space-4);
		gap: var(--space-3);
	}
	.grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-3);
	}
	.wide {
		grid-column: 1 / -1;
	}
	.actions {
		gap: var(--space-3);
	}
	@media (max-width: 520px) {
		.grid {
			grid-template-columns: 1fr;
		}
	}
</style>
