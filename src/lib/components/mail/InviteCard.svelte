<script lang="ts">
	import { enhance } from '$app/forms';
	import Icon from '#lib/components/Icon.svelte';
	import { describeRange } from '#lib/components/calendar/dates.ts';
	import type { InvitePreview } from '#lib/types.ts';

	let { ics, preview: initial, subject }: { ics: string; preview: InvitePreview; subject: string | null } = $props();

	// Replaced by the action's result, so the card reflects the calendar without reloading the message.
	let latest = $state<InvitePreview | null>(null);
	let busy = $state(false);
	let error = $state<string | null>(null);
	const preview = $derived(latest ?? initial);

	const pending = $derived(preview.added + preview.updated + preview.removed > 0);
	const action = $derived.by(() => {
		if (!pending) return null;
		if (preview.cancellation) return { label: 'Remove from calendar', icon: 'event_busy' };
		if (preview.added && !preview.updated && !preview.removed) return { label: 'Add to calendar', icon: 'calendar_add_on' };
		return { label: 'Update calendar', icon: 'edit_calendar' };
	});
	const title = $derived(preview.event?.title || subject || '(no title)');
</script>

<section class="panel invite" class:cancelled={preview.cancellation}>
	<div class="glyph"><Icon name={preview.cancellation ? 'event_busy' : 'event'} /></div>
	<div class="grow stack details">
		<div class="row title-row">
			<strong class="truncate">{title}</strong>
			{#if preview.cancellation}<span class="badge badge-danger">Cancelled</span>{/if}
		</div>
		{#if preview.event}<span class="muted small">{describeRange(preview.event)}</span>{/if}
		{#if preview.event?.location || preview.occurrences > 1}
			<span class="faint small truncate">
				{[preview.event?.location, preview.occurrences > 1 && `${preview.occurrences} occurrences`].filter(Boolean).join(' · ')}
			</span>
		{/if}
		{#if error}<span class="err small">{error}</span>{/if}
	</div>

	{#if action}
		<form
			method="POST"
			action="?/addToCalendar"
			use:enhance={() => {
				busy = true;
				error = null;
				// No update(): re-running the load would refetch the message from the provider.
				return async ({ result }) => {
					busy = false;
					if (result.type === 'success' && result.data?.preview) latest = result.data.preview as InvitePreview;
					else if (result.type === 'failure') error = String(result.data?.message ?? 'Couldn’t update the calendar.');
					else if (result.type === 'error') error = result.error?.message ?? 'Couldn’t update the calendar.';
				};
			}}
		>
			<input type="hidden" name="ics" value={ics} />
			<button class="btn btn-sm" class:btn-primary={!preview.cancellation} class:btn-danger={preview.cancellation} disabled={busy}>
				{#if busy}<span class="spinner"></span>{:else}<Icon name={action.icon} />{/if}
				{action.label}
			</button>
		</form>
	{:else if !preview.cancellation}
		<a class="btn btn-sm btn-ghost" href="/calendar{preview.month ? `?m=${preview.month}` : ''}"><Icon name="event_available" /> In calendar</a>
	{/if}
</section>

<style>
	.invite {
		display: flex;
		align-items: center;
		gap: var(--space-4);
		padding: var(--space-3) var(--space-4);
		box-shadow: inset 3px 0 0 var(--accent);
	}
	.invite.cancelled {
		box-shadow: inset 3px 0 0 var(--danger);
	}
	.glyph {
		display: grid;
		place-items: center;
		flex: none;
		width: 36px;
		height: 36px;
		border-radius: var(--radius);
		background: var(--accent-soft);
		color: var(--accent);
		font-size: 1.25rem;
	}
	.cancelled .glyph {
		background: var(--danger-soft);
		color: var(--danger);
	}
	.details {
		gap: 2px;
		min-width: 0;
	}
	.title-row {
		gap: var(--space-2);
		min-width: 0;
	}
	.small {
		font-size: var(--text-xs);
	}
	.err {
		color: var(--danger);
	}
	form,
	a {
		flex: none;
	}

	@media (max-width: 640px) {
		.invite {
			flex-wrap: wrap;
		}
		.glyph {
			display: none;
		}
	}
</style>
