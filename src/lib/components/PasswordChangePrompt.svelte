<script>
	import { watchImage } from '$lib/imageLoad.js';
	import { dialog } from '$lib/actions/dialog.js';
	import { getContext } from 'svelte';
	import { prefs } from '$lib/stores/prefs.js';
	import { getWallpaperUrl } from '$lib/wallpaper.js';
	import { browser } from '$app/environment';

	const siteConfig = getContext('config');
	const passwordChangeUrl = siteConfig?.auth?.password_change_url;
	const brandName = siteConfig?.branding?.name || 'Holm';
	const brandLogo = siteConfig?.branding?.logo;
	// A logo that fails to load gives way to Holm's own mark.
	let logoBroken = $state(false);

	let wallpaperUrl = $state('');
	let wallpaperLoaded = $state(false);
	let wallpaperImg = $state(null);
	$effect(() => {
		if (wallpaperImg) return watchImage(wallpaperImg, { onload: () => wallpaperLoaded = true });
	});
	const showWallpaper = $derived(($prefs.theme || 'auto') === 'auto');

	$effect(() => {
		if (!browser) return;
		wallpaperUrl = showWallpaper ? getWallpaperUrl() : '';
	});

	// Only when onboarding lists a password slide. Onboarding asks there; this
	// covers users who finished onboarding without it, or onboarding turned off.
	const passwordSlideListed = !!siteConfig?.onboarding?.slides?.some((s) => s.type === 'password');
	let { ready = true } = $props();
	let opened = $state(false);

	// Block access until password is changed (first login = no passwordVerified flag)
	const blocked = $derived(
		ready &&
		passwordSlideListed &&
		!!passwordChangeUrl &&
		!$prefs.passwordVerified &&
		!!$prefs.firstLoginAt
	);

	function handleChanged() {
		prefs.update(p => ({ ...p, passwordVerified: true }));
	}
</script>

{#if blocked}
	<div use:dialog class="fixed inset-0 flex flex-col items-center justify-center z-[200] p-4">
		<!-- Wallpaper background -->
		<div class="fixed inset-0 -z-20 bg-surface">
			{#if wallpaperUrl}
				<img src={wallpaperUrl} alt="" loading="lazy" decoding="async" class="w-full h-full object-cover transition-opacity duration-700 {wallpaperLoaded ? 'opacity-100' : 'opacity-0'}" bind:this={wallpaperImg} />
			{/if}
		</div>
		<div class="fixed inset-0 -z-10 pointer-events-none backdrop-blur-[6px] login-overlay"></div>

		<div class="glass-card menu-surface rounded-xl p-8 w-full max-w-[360px] text-center shadow-theme animate-modal-enter">
			{#if brandLogo && !logoBroken}
				<img src={brandLogo} alt="" class="w-12 h-12 mx-auto mb-4" onerror={() => (logoBroken = true)} />
			{:else}
				<svg viewBox="4 4 24 24" class="w-12 h-12 mx-auto mb-4" xmlns="http://www.w3.org/2000/svg">
					<circle cx="16" cy="16" r="9" fill="none" stroke="currentColor" stroke-width="1.5"/>
					<circle cx="16" cy="16" r="3" fill="currentColor"/>
				</svg>
			{/if}
			<span class="text-sm font-medium text-content-muted mb-3 block">{brandName}</span>
			<h2 class="text-2xl font-semibold mb-2">Change password</h2>
			<p class="text-content-muted text-sm mb-6">
				Change your default password to something only you know. It opens in a new tab; come back here when you're done.
			</p>

			<a
				href={passwordChangeUrl}
				target="_blank"
				rel="noopener noreferrer"
				onclick={() => opened = true}
				style="border: none;"
				class="block w-full py-3 px-4 rounded-md text-sm font-medium font-mono text-center no-underline cursor-pointer transition-[opacity,background] duration-200 login-btn mb-2"
			>Change password</a>

			<button
				class="w-full py-3 px-4 rounded-md text-sm font-medium font-mono cursor-pointer transition-colors duration-200 bg-surface-card-strong text-content border border-border-card mt-3 hover:bg-surface-card-strong disabled:opacity-40 disabled:cursor-default"
				disabled={!opened}
				onclick={handleChanged}
			>Done, continue</button>
		</div>
	</div>
{/if}

