<script>
	import { watchImage } from '$lib/imageLoad.js';
	import { getIconSrc, getIconClass, handleIconError, getBrandIconClass, getBrandBgStyle } from '$lib/iconHelpers.js';

	let {
		icon = null,
		name = '',
		size = 'w-5 h-5',
		wrapSize = 'w-8 h-8',
		iconStyle = 'colored',
		wrap = false,
		className = ''
	} = $props();

	let failed = $state(false);
	let imgEl = $state(null);
	let letterEl = $state(null);
	let fontSize = $state('0.6875rem');
	let fontWeight = $state(500);

	const src = $derived(icon ? getIconSrc(iconStyle, icon) : null);
	const imgClass = $derived(
		iconStyle === 'colored' ? getBrandIconClass(iconStyle, icon) : getIconClass(iconStyle, icon)
	);
	const letter = $derived((name || '?')[0].toUpperCase());
	const wrapBg = $derived(icon && iconStyle === 'colored' ? getBrandBgStyle(icon) : '');

	$effect(() => {
		if (letterEl) {
			const px = Math.max(11, Math.round(letterEl.offsetWidth * 0.55));
			fontSize = `${px}px`;
			// 600 only at heading size; a small letter draws at 500.
			fontWeight = px < 16 ? 500 : 600;
		}
	});

	// Not onerror=: on a server-rendered <img> that becomes an inline handler,
	// which the CSP blocks (see imageLoad.js).
	$effect(() => {
		if (imgEl) return watchImage(imgEl, { onerror: onError });
	});

	function onError(e) {
		const before = e.target.getAttribute('src');
		if (icon) handleIconError(e, icon);
		// No fallback to swap to (the failing URL already was the fallback):
		// show the letter now rather than a blank tile. If the fallback fails
		// too, this runs again and lands here.
		if (e.target.getAttribute('src') === before || !e.target.src || e.target.src === window.location.href) {
			failed = true;
		}
	}
</script>

{#if wrap}
	<div class="app-icon-wrap {wrapSize} rounded-icon flex items-center justify-center relative overflow-hidden shrink-0 bg-surface-card-strong {className}" class:is-brand={src && !failed && iconStyle === 'colored' && icon?.brandExplicit && icon?.brandColor} style={src && !failed ? wrapBg : ''}>
		{#if src && !failed}
			<img {src} alt={name} class="{size} {imgClass}" bind:this={imgEl} />
		{:else}
			<span
				bind:this={letterEl}
				class="{size} text-content-dim flex items-center justify-center"
				style="font-size: {fontSize}; font-weight: {fontWeight}; line-height: 1;"
			>{letter}</span>
		{/if}
	</div>
{:else}
	{#if src && !failed}
		<img {src} alt={name} class="{size} shrink-0 {imgClass} {className}" bind:this={imgEl} />
	{:else}
		<span
			bind:this={letterEl}
			class="{size} shrink-0 text-content-dim flex items-center justify-center {className}"
			style="font-size: {fontSize}; font-weight: {fontWeight}; line-height: 1;"
		>{letter}</span>
	{/if}
{/if}
