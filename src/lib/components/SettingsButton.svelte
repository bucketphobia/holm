<script>
	import { getContext } from 'svelte';
	import { prefs } from '$lib/stores/prefs.js';
	import { browser } from '$app/environment';

	const siteConfig = getContext('config');
	const passwordChangeUrl = siteConfig?.auth?.password_change_url;

	let { open = $bindable(false), onmanageapps = null, showAuth = true } = $props();

	let name = $derived($prefs.name || '');
	// A newer Holm puts a red dot on the button until Holm is updated.
	const update = siteConfig?.update || null;
	const updateOut = !!update && !!onmanageapps;

	function handleLogout() {
		prefs.reset();
		window.location.href = '/auth/logout';
	}

	// Settings opens Configure, where the account lives under
	// Profile. Only with customization off is there no Configure, so the
	// button falls back to a small menu with the account actions.
	function onTrigger() {
		if (onmanageapps) onmanageapps();
		else open = !open;
	}

	function handleClickOutside(e) {
		if (!e.target.closest('.user-menu')) open = false;
	}

	$effect(() => {
		if (!browser) return;
		if (open) {
			document.addEventListener('click', handleClickOutside);
			return () => document.removeEventListener('click', handleClickOutside);
		}
	});
</script>

{#snippet sliders()}
	<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg>
{/snippet}

<!-- In the top right corner; the fallback menu drops down. -->
<div class="user-menu relative z-[60] flex">
	<button
		class="corner-action icon-only"
		onclick={onTrigger}
		aria-label={updateOut ? `Settings, Holm ${update.latest} is available` : 'Settings'}
		title={updateOut ? `Holm ${update.latest} is available` : 'Settings'}
	>
		{@render sliders()}
		{#if updateOut}<span class="update-dot" aria-hidden="true"></span>{/if}
	</button>

	{#if open}
		<div class="absolute top-full mt-2 right-0 glass-card menu-surface rounded-xl overflow-hidden min-w-[180px] animate-menu-up shadow-lift">
			{#if showAuth && name}
				<div class="px-4 py-2.5 text-xs font-medium text-content-muted font-mono border-b border-border-card">{name}</div>
			{/if}
			{#if showAuth && passwordChangeUrl}
			<a
				href={passwordChangeUrl}
				target="_blank"
				rel="noopener noreferrer"
				class="flex items-center gap-2.5 w-full px-4 py-2.5 text-left text-sm text-content-muted font-mono bg-transparent border-none no-underline cursor-pointer hover:bg-surface-card-hover transition-colors duration-150"
			>
				<svg class="w-4 h-4 text-content-dim" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
				Change password
			</a>
			{/if}
			{#if showAuth}
			<button
				class="flex items-center gap-2.5 w-full px-4 py-2.5 text-left text-sm text-content-muted font-mono bg-transparent border-none cursor-pointer hover:bg-surface-card-hover transition-colors duration-150"
				onclick={handleLogout}
			>
				<svg class="w-4 h-4 text-content-dim" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
				Log out
			</button>
			{/if}
		</div>
	{/if}
</div>
