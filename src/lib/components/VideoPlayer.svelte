<script>
	// A home video, played the way the iPhone's Photos app plays one: rounded-sm,
	// a big play button in the middle while paused, and a floating glass bar
	// with the scrubber that fades out while it plays.
	let { src, poster = '', label = '' } = $props();

	let wrap = $state(null);
	let video = $state(null);
	let paused = $state(true);
	let muted = $state(false);
	let current = $state(0);
	let length = $state(0);
	let ratio = $state(16 / 9);
	let idle = $state(false);
	let timer;

	const total = $derived(Number.isFinite(length) ? length : 0);

	function clock(s) {
		s = Math.max(0, Math.floor(s || 0));
		const m = Math.floor(s / 60);
		return `${m}:${String(s % 60).padStart(2, '0')}`;
	}

	// The bar hides after a moment of playing, and comes back on any movement.
	function wake() {
		idle = false;
		clearTimeout(timer);
		if (!paused) timer = setTimeout(() => (idle = true), 2500);
	}

	function toggle() {
		if (!video) return;
		if (video.paused) video.play().catch(() => {});
		else video.pause();
		wake();
	}

	function seek(e) {
		if (video && total) video.currentTime = Number(e.currentTarget.value);
		wake();
	}

	// Full screen keeps these controls; iOS Safari only lets the video itself go.
	function fullscreen() {
		if (document.fullscreenElement) document.exitFullscreen();
		else if (wrap?.requestFullscreen) wrap.requestFullscreen();
		else video?.webkitEnterFullscreen?.();
	}

	// A click leaves focus in the search box, as the view's own buttons do,
	// so Esc and the arrows still work there. The scrubber takes it to drag.
	const keep = (e) => e.preventDefault();

	$effect(() => () => clearTimeout(timer));
</script>

<div class="vp" class:is-idle={idle && !paused} bind:this={wrap} style:--ar={ratio} onpointermove={wake} role="group" aria-label={label || 'Video'}>
	<!-- A home video has no captions to offer. -->
	<!-- svelte-ignore a11y_media_has_caption -->
	<video
		bind:this={video}
		bind:paused
		bind:muted
		bind:currentTime={current}
		bind:duration={length}
		playsinline
		preload="metadata"
		{src}
		{poster}
		onloadedmetadata={() => video.videoWidth && (ratio = video.videoWidth / video.videoHeight)}
		onplay={wake}
		onpause={wake}
		onmousedown={keep}
		onclick={toggle}
	></video>
	{#if paused}
		<button type="button" onmousedown={keep} class="vp-big" onclick={toggle} aria-label="Play">
			<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>
		</button>
	{/if}
	<div class="vp-bar">
		<button type="button" onmousedown={keep} onclick={toggle} aria-label={paused ? 'Play' : 'Pause'}>
			{#if paused}
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>
			{:else}
				<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1.2"/><rect x="14" y="5" width="4" height="14" rx="1.2"/></svg>
			{/if}
		</button>
		<span class="vp-time">{clock(current)}</span>
		<input type="range" min="0" max={total || 0} step="0.1" value={current} oninput={seek} style:--p={total ? `${(current / total) * 100}%` : '0%'} aria-label="Seek" />
		<span class="vp-time">-{clock(total - current)}</span>
		<button type="button" onmousedown={keep} onclick={() => (muted = !muted)} aria-label={muted ? 'Unmute' : 'Mute'}>
			<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/>{#if muted}<path class="vp-line" d="m16 9.5 5 5m0-5-5 5"/>{:else}<path class="vp-line" d="M16 9a4.5 4.5 0 0 1 0 6m2.5-8.5a8 8 0 0 1 0 11"/>{/if}</svg>
		</button>
		<button type="button" onmousedown={keep} onclick={fullscreen} aria-label="Full screen">
			<svg viewBox="0 0 24 24" aria-hidden="true"><path class="vp-line" d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>
		</button>
	</div>
</div>
