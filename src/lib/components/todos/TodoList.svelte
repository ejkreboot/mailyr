<script lang="ts">
	import { tick } from 'svelte';
	import { flip } from 'svelte/animate';
	import { slide } from 'svelte/transition';
	import Icon from '#lib/components/Icon.svelte';
	import type { Todo } from '#lib/types.ts';

	let { todos: initial }: { todos: Todo[] } = $props();

	/** Local copy, changed optimistically; resyncs whenever the page data reloads. */
	let todos = $derived(initial);
	let draft = $state('');
	let adding = $state(false);
	let error = $state<string | null>(null);
	/** Checked items, shown ticked for a moment before they fall off the list. */
	let checked = $state<string[]>([]);
	let dragId = $state<string | null>(null);
	let listEl: HTMLUListElement;
	let orderAtDragStart = '';

	const CHECK_DELAY_MS = 350;
	const EDGE_PX = 28;

	async function send(method: string, body: unknown) {
		const res = await fetch('/api/todos', {
			method,
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body)
		});
		const data = await res.json().catch(() => ({}));
		if (!res.ok) throw new Error(data?.message ?? `Request failed (${res.status})`);
		return data;
	}

	async function add(e: SubmitEvent) {
		e.preventDefault();
		const title = draft.trim();
		if (!title || adding) return;
		adding = true;
		error = null;
		try {
			const todo: Todo = await send('POST', { title });
			todos = [todo, ...todos];
			draft = '';
		} catch (err) {
			error = (err as Error).message;
		} finally {
			adding = false;
		}
	}

	function complete(todo: Todo) {
		if (checked.includes(todo.id)) return;
		checked = [...checked, todo.id];
		error = null;
		setTimeout(async () => {
			const index = todos.findIndex((t) => t.id === todo.id);
			todos = todos.filter((t) => t.id !== todo.id);
			checked = checked.filter((id) => id !== todo.id);
			try {
				await send('DELETE', { id: todo.id });
			} catch (err) {
				error = (err as Error).message;
				const next = [...todos];
				next.splice(Math.min(index, next.length), 0, todo);
				todos = next;
			}
		}, CHECK_DELAY_MS);
	}

	const orderKey = () => todos.map((t) => t.id).join();

	async function saveOrder() {
		try {
			await send('PUT', { ids: todos.map((t) => t.id) });
		} catch (err) {
			error = (err as Error).message;
		}
	}

	function move(id: string, to: number) {
		const from = todos.findIndex((t) => t.id === id);
		to = Math.max(0, Math.min(todos.length - 1, to));
		if (from < 0 || from === to) return false;
		const next = [...todos];
		next.splice(to, 0, ...next.splice(from, 1));
		todos = next;
		return true;
	}

	// ── Dragging by the handle (mouse, pen and touch) ───────────────────
	// Move and release are watched on the window: reordering moves the row's DOM node,
	// which would drop pointer capture on the handle mid-drag.

	function onPointerDown(e: PointerEvent, id: string) {
		if (e.button !== 0 || dragId) return;
		e.preventDefault();
		dragId = id;
		orderAtDragStart = orderKey();
		window.addEventListener('pointermove', onPointerMove);
		window.addEventListener('pointerup', onPointerUp);
		window.addEventListener('pointercancel', onPointerUp);
	}

	function onPointerMove(e: PointerEvent) {
		if (!dragId) return;
		const box = listEl.getBoundingClientRect();
		// Scroll the list when the pointer nears its top or bottom edge.
		if (e.clientY < box.top + EDGE_PX) listEl.scrollTop -= 8;
		else if (e.clientY > box.bottom - EDGE_PX) listEl.scrollTop += 8;

		// offsetTop ignores the transforms of running flip animations, so the target is stable.
		const y = e.clientY - box.top + listEl.scrollTop;
		let target = 0;
		for (const el of listEl.children as HTMLCollectionOf<HTMLElement>) {
			if (el.dataset.id === dragId) continue;
			if (y > el.offsetTop + el.offsetHeight / 2) target++;
		}
		move(dragId, target);
	}

	function stopTracking() {
		window.removeEventListener('pointermove', onPointerMove);
		window.removeEventListener('pointerup', onPointerUp);
		window.removeEventListener('pointercancel', onPointerUp);
	}

	// Leaving the page mid-drag.
	$effect(() => stopTracking);

	function onPointerUp() {
		stopTracking();
		if (!dragId) return;
		dragId = null;
		if (orderKey() !== orderAtDragStart) saveOrder();
	}

	async function onHandleKey(e: KeyboardEvent, id: string) {
		if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
		e.preventDefault();
		const index = todos.findIndex((t) => t.id === id);
		if (!move(id, index + (e.key === 'ArrowUp' ? -1 : 1))) return;
		saveOrder();
		// Moving the row's DOM node drops focus; put it back so the arrows can be pressed again.
		await tick();
		listEl.querySelector<HTMLElement>(`[data-id="${id}"] .handle`)?.focus();
	}
</script>

<section class="panel todos">
	<div class="panel-header">
		<h2 class="eyebrow">To-do</h2>
		{#if todos.length}<span class="count">{todos.length}</span>{/if}
	</div>

	<form class="add" onsubmit={add}>
		<input class="input" bind:value={draft} placeholder="Add a to-do" maxlength="500" aria-label="New to-do" />
		<button class="icon-btn" disabled={!draft.trim() || adding} aria-label="Add">
			{#if adding}<span class="spinner"></span>{:else}<Icon name="add" />{/if}
		</button>
	</form>

	{#if error}
		<div class="notice">
			<div class="alert alert-error">
				<Icon name="error" />
				<span class="grow">{error}</span>
				<button class="icon-btn" onclick={() => (error = null)} aria-label="Dismiss"><Icon name="close" /></button>
			</div>
		</div>
	{/if}

	<ul class="list items" class:dragging={dragId} bind:this={listEl}>
		{#each todos as todo, i (todo.id)}
			{@const done = checked.includes(todo.id)}
			<li class="item" class:lifted={dragId === todo.id} class:done data-id={todo.id} animate:flip={{ duration: 160 }} out:slide={{ duration: 180 }}>
				<button
					class="handle"
					aria-label="Move “{todo.title}”, position {i + 1} of {todos.length}"
					title="Drag to reorder"
					onpointerdown={(e) => onPointerDown(e, todo.id)}
					onkeydown={(e) => onHandleKey(e, todo.id)}><Icon name="drag_indicator" /></button
				>
				<input type="checkbox" class="checkbox" id="todo-{todo.id}" checked={done} disabled={done} onchange={() => complete(todo)} />
				<label class="title" for="todo-{todo.id}">{todo.title}</label>
			</li>
		{/each}
	</ul>
</section>

<style>
	.todos {
		display: flex;
		flex-direction: column;
		min-height: 0;
	}
	.add {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		padding: var(--space-3) var(--space-3) var(--space-3) var(--space-4);
		border-bottom: 1px solid var(--border);
	}
	.add .input {
		height: 34px;
		font-size: var(--text-sm);
	}
	.add .icon-btn:disabled {
		opacity: 0.4;
		cursor: default;
	}
	.notice {
		padding: var(--space-3) var(--space-4) 0;
	}
	.items {
		position: relative;
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		padding: var(--space-2) 0;
	}
	.items.dragging {
		cursor: grabbing;
		user-select: none;
	}
	.item {
		display: flex;
		align-items: flex-start;
		gap: var(--space-2);
		padding: var(--space-2) var(--space-4) var(--space-2) var(--space-1);
		background: var(--surface);
		font-size: var(--text-sm);
		transition:
			background var(--transition),
			box-shadow var(--transition);
	}
	.item:hover {
		background: var(--surface-2);
	}
	.item.lifted {
		position: relative;
		z-index: 1;
		background: var(--surface-hover);
		box-shadow: var(--shadow);
	}
	.handle {
		display: grid;
		place-items: center;
		width: 22px;
		height: 22px;
		flex: none;
		padding: 0;
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--text-faint);
		font-size: 1rem;
		cursor: grab;
		touch-action: none;
		opacity: 0;
		transition:
			opacity var(--transition),
			color var(--transition);
	}
	.item:hover .handle,
	.handle:focus-visible,
	.lifted .handle {
		opacity: 1;
	}
	.handle:hover {
		color: var(--text);
	}
	.dragging .handle {
		cursor: grabbing;
	}
	.checkbox {
		flex: none;
		margin: 3px 0 0;
	}
	.title {
		flex: 1;
		min-width: 0;
		padding-top: 1px;
		line-height: 1.45;
		overflow-wrap: anywhere;
		cursor: pointer;
	}
	.done .title {
		color: var(--text-faint);
		text-decoration: line-through;
	}
	@media (hover: none) {
		.handle {
			opacity: 1;
		}
	}
</style>
