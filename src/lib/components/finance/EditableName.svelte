<script lang="ts">
	// A name the user can change in place. Clearing it goes back to the original.
	import { tick } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { NAME_MAX } from '#lib/finance/types.ts';

	let {
		name,
		original,
		onsave,
		muted = false
	}: {
		/** The name shown now. */
		name: string;
		/** The name the institution gives it. */
		original: string;
		/** Saves the user's name; null means "use the original". */
		onsave: (name: string | null) => Promise<unknown>;
		muted?: boolean;
	} = $props();

	let editing = $state(false);
	let saving = $state(false);
	let draft = $state('');
	let input = $state<HTMLInputElement>();

	async function edit() {
		draft = name;
		editing = true;
		await tick();
		input?.focus();
		input?.select();
	}

	async function commit() {
		if (!editing || saving) return;
		const typed = draft.trim();
		const next = typed && typed !== original ? typed : null;
		if ((next ?? original) === name) {
			editing = false;
			return;
		}
		saving = true;
		try {
			await onsave(next);
		} finally {
			saving = false;
			editing = false;
		}
	}

	function key(e: KeyboardEvent) {
		if (e.key === 'Enter') commit();
		else if (e.key === 'Escape') editing = false;
	}
</script>

{#if editing}
	<input
		bind:this={input}
		class="input rename"
		bind:value={draft}
		placeholder={original}
		maxlength={NAME_MAX}
		aria-label="Name for {original}"
		disabled={saving}
		onkeydown={key}
		onblur={commit}
	/>
{:else}
	<span class="editable">
		<span class="truncate" class:muted title={name !== original ? original : undefined}>{name}</span>
		<button class="icon-btn pencil" title="Rename" aria-label="Rename {name}" onclick={edit}><Icon name="edit" /></button>
	</span>
{/if}

<style>
	.editable {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		min-width: 0;
	}
	/* The pencil stays out of the way until the name's row is pointed at, or it is focused. */
	.pencil {
		flex: none;
		width: 22px;
		height: 22px;
		font-size: 0.8rem;
		opacity: 0;
	}
	.editable:hover .pencil,
	:global(.list-item:hover) .pencil,
	.pencil:focus-visible {
		opacity: 1;
	}
	.rename {
		height: 28px;
		margin: -3px 0 -3px calc(var(--space-2) * -1);
		padding: 0 var(--space-2);
		max-width: 320px;
	}
	@media (hover: none) {
		.pencil {
			opacity: 1;
		}
	}
</style>
