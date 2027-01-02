<script lang="ts">
	// Shared message list used by mailbox views and the sender detail page.
	import Icon from './Icon.svelte';
	import { shortDate, senderLabel } from '#lib/format.ts';
	import type { MailAccount, MessageRow } from '#lib/types.ts';

	let {
		messages,
		accounts = [],
		selected = $bindable([]),
		showAccount = true,
		showSender = true,
		empty = 'Nothing here.'
	}: {
		messages: MessageRow[];
		accounts?: Pick<MailAccount, 'id' | 'email' | 'color'>[];
		selected?: string[];
		showAccount?: boolean;
		/** In "sent" views pass false to show recipients instead. */
		showSender?: boolean;
		empty?: string;
	} = $props();

	const accountById = $derived(new Map(accounts.map((a) => [a.id, a])));

	function toggle(id: string, on: boolean) {
		selected = on ? [...selected, id] : selected.filter((s) => s !== id);
	}

	function who(m: MessageRow) {
		if (showSender) return senderLabel(m.from_name, m.from_address);
		const to = m.to_addresses?.[0];
		return to ? `To: ${senderLabel(to.name, to.address)}` : '(no recipients)';
	}
</script>

{#if messages.length === 0}
	<div class="empty-state">
		<span class="logo" style="--logo-size: 28px"></span>
		<p>{empty}</p>
	</div>
{:else}
	<ul class="list">
		{#each messages as m (m.id)}
			{@const account = accountById.get(m.account_id)}
			<li class="list-item message" class:unread={!m.is_read} class:selected={selected.includes(m.id)}>
				<input
					type="checkbox"
					class="checkbox"
					aria-label="Select message"
					checked={selected.includes(m.id)}
					onchange={(e) => toggle(m.id, e.currentTarget.checked)}
				/>
				<span class="star" class:on={m.is_starred} title={m.is_starred ? 'Starred' : ''}>
					<Icon name="star" filled={m.is_starred} />
				</span>
				<a class="body" href="/mail/message/{m.id}">
					<span class="who truncate">{who(m)}</span>
					<span class="what truncate">
						<span class="subject">{m.subject || '(no subject)'}</span>
						{#if m.snippet}<span class="snippet"> — {m.snippet}</span>{/if}
					</span>
				</a>
				{#if m.has_attachments}<Icon name="attach_file" class="faint" />{/if}
				{#if showAccount && account}
					<span class="acct" style="--acct: {account.color}" title={account.email}></span>
				{/if}
				<time class="date mono" datetime={m.sent_at}>{shortDate(m.sent_at)}</time>
			</li>
		{/each}
	</ul>
{/if}

<style>
	.message {
		padding-block: var(--space-2);
		color: var(--text-muted);
		font-weight: 400;
	}
	.star {
		color: var(--text-faint);
		font-size: var(--text-sm);
	}
	.star.on {
		color: var(--warn);
	}
	.body {
		flex: 1;
		min-width: 0;
		display: grid;
		grid-template-columns: minmax(120px, 220px) 1fr;
		gap: var(--space-4);
		align-items: baseline;
		padding-block: var(--space-2);
	}
	.unread .who,
	.unread .subject {
		color: var(--text);
		font-weight: 600;
	}
	.snippet {
		color: var(--text-faint);
	}
	.acct {
		flex: none;
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--acct);
	}
	.date {
		flex: none;
		width: 92px;
		text-align: right;
		color: var(--text-faint);
		font-size: var(--text-xs);
	}
	@media (max-width: 720px) {
		.body {
			grid-template-columns: 1fr;
			gap: 0;
		}
	}
</style>
