<script module>
	// Taken once per page load, after the server worked out nextDayIn, so the
	// switch comes a little late rather than early, however often the
	// background mounts.
	const pageLoadedAt = Date.now();
</script>

<script>
	import { getContext } from 'svelte';
	import { watchImage } from '$lib/imageLoad.js';
	import { getWallpaperUrl, getWallpaperOriginalUrl, rotatingWallpaperIndex, wallpaperVisitIndex } from '$lib/wallpaper.js';

	let { wallpaperId = null, currentId = $bindable(null) } = $props();
	const config = getContext('config')?.wallpapers;
	// Move on at each server boundary. Count from the wall clock, since timers
	// stall while a laptop sleeps.
	let day = $state(config?.day);
	$effect(() => {
		if (config?.day == null || !config.nextDayIn || config.rotate === 'load') return;
		const tick = () => {
			const past = Date.now() - pageLoadedAt - config.nextDayIn;
			day = config.day + (past >= 0 ? 1 + Math.floor(past / (config.periodMs || 86400000)) : 0);
		};
		tick();
		const timer = setInterval(tick, 60000);
		document.addEventListener('visibilitychange', tick);
		return () => {
			clearInterval(timer);
			document.removeEventListener('visibilitychange', tick);
		};
	});
	const wallpapers = $derived(config && { ...config, day });
	let visitId = $state(null);
	$effect(() => {
		if (config?.rotate === 'load') visitId = wallpaperVisitIndex(config.count);
	});
	const pickedId = $derived(Number.isInteger(Number(wallpaperId)) && Number(wallpaperId) >= 1 && Number(wallpaperId) <= config?.count ? wallpaperId : null);
	const shownId = $derived(pickedId || (config?.rotate === 'load' ? visitId : null));
	$effect(() => { currentId = shownId || rotatingWallpaperIndex(config, day); });
	let loaded = $state(false);
	let failed = $state(false);
	let imgSrc = $derived(getWallpaperUrl(shownId, wallpapers));
	// The original, swapped in over the 1920px image once it has loaded, on a
	// screen with more pixels than that. Without a resizer the first image
	// already is the original.
	let fullSrc = $state('');
	let fullShown = $state(false);

	// Reset load state when wallpaper changes
	$effect(() => {
		imgSrc;
		loaded = false;
		failed = false;
		fullSrc = '';
		fullShown = false;
	});

	let img = $state(null);
	$effect(() => {
		if (img) return watchImage(img, { onload: () => loaded = true, onerror: () => failed = true });
	});

	$effect(() => {
		if (!loaded || !img || !wallpapers?.resized) return;
		if (screen.width * devicePixelRatio <= 1920) return;
		const shown = img.naturalWidth;
		const src = getWallpaperOriginalUrl(shownId, wallpapers);
		const pre = new Image();
		pre.onload = () => { if (pre.naturalWidth > shown) fullSrc = src; };
		pre.src = src;
		return () => { pre.onload = null; };
	});

	let fullImg = $state(null);
	$effect(() => {
		if (fullImg) return watchImage(fullImg, { onload: () => fullShown = true });
	});
</script>

<div class="dashboard-wallpaper fixed inset-0 -z-20 {failed ? 'bg-surface' : ''}">
	{#if imgSrc && !failed}
		{#key imgSrc}
		<img
			src={imgSrc}
			alt=""
			fetchpriority="high"
			class="w-full h-full object-cover transition-opacity duration-700 {loaded ? 'opacity-100' : 'opacity-0'}"
			bind:this={img}
		/>
		{/key}
		{#if fullSrc}
			<img
				src={fullSrc}
				alt=""
				class="absolute inset-0 w-full h-full object-cover transition-opacity duration-700 {fullShown ? 'opacity-100' : 'opacity-0'}"
				bind:this={fullImg}
			/>
		{/if}
	{/if}
</div>
<!-- A soft dark fade at the top, under the clock, and at the bottom, under
     the dock and the footer, so white text reads on a pale photo too; the
     middle stays lightly tinted, so the photo itself shows. -->
<div class="fixed inset-0 -z-10 pointer-events-none [background:var(--wallpaper-scrim)]"></div>
