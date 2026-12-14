<script>
	import { getContext } from 'svelte';

	const siteConfig = getContext('config');
	const brandName = siteConfig?.branding?.name || 'Holm';
	const privacyEnabled = siteConfig?.privacy?.enabled !== false;

	// The bottom corners and the line between them: brand and Privacy &
	// Terms left, the wallpaper's credit in the middle, Edit right. brand
	// is off when config hides the footer; Edit and the photo's credit stay.
	let { brand = true, onOpenPrivacy = null, credit = null, onEdit = null } = $props();
</script>

<div class="dashboard-footer grid grid-cols-[1fr_auto_1fr] max-md:grid-cols-[1fr_auto] items-center gap-3 pt-6 text-xs text-content-dim">
	<div class="footer-legal flex items-center gap-3 min-w-0">
		{#if brand}<span>{brandName}</span>{/if}
		{#if brand && privacyEnabled && onOpenPrivacy}
			<span class="opacity-40">&middot;</span>
			<button class="bg-transparent border-none text-content-dim font-mono cursor-pointer p-0 no-underline hover:text-content-muted" onclick={onOpenPrivacy}>Privacy & Terms</button>
		{/if}
	</div>
	{#if credit}
		<a class="footer-credit text-content-dim no-underline truncate max-md:col-span-2 max-md:row-start-1 max-md:justify-self-center" href={credit.href} target="_blank" rel="noopener noreferrer">{credit.text}</a>
	{:else}
		<span class="max-md:hidden"></span>
	{/if}
	<div class="flex justify-end">
		{#if onEdit}
			<button type="button" class="corner-action icon-only" onclick={onEdit} aria-label="Edit layout" title="Edit layout">
				<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg>
			</button>
		{/if}
	</div>
</div>

<style>
	/* The brand, Privacy & Terms and the credit sit a step below the
	   corners: a size smaller, and dim on a photo too (app.css). */
	.footer-legal,
	.footer-credit { font-size: 0.6875rem; }
	.footer-credit:hover { text-decoration: underline; text-underline-offset: 3px; }
</style>
