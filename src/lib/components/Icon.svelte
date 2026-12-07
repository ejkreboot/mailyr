<script lang="ts">
	// Google Material Symbols Outlined. Names: https://fonts.google.com/icons
	let { name, filled = false, label, class: extra = '' }: { name: string; filled?: boolean; label?: string; class?: string } = $props();
</script>

<span class="icon {extra}" class:filled aria-hidden={label ? undefined : 'true'} aria-label={label} role={label ? 'img' : undefined}
	>{name}</span
>
