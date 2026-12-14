<script>
	import { onMount, tick } from 'svelte';
	import { get } from 'svelte/store';
	import { nowPlaying, queue, shuffleAfter, playAt, readVolume, writeVolume } from '$lib/stores/player.js';
	import { integrations as integrationsStore } from '$lib/stores/integrations.js';

	// Bottom-centre player for a song, album or playlist picked in search.
	// At rest a small pill: play or pause, stop, volume, and how far along it
	// is. Hover, keyboard focus or a tap grows it into a card with the album,
	// a seek bar, Previous and Next. An album or playlist plays in turn; a
	// playlist adds Shuffle.
	let audio = $state(null);
	let paused = $state(true);
	let muted = $state(false);
	let volume = $state(1);
	let volumeOpen = $state(false);
	let wrap = $state(null);
	// Speaker icon: 0 muted, 1 quiet, 2 loud.
	const level = $derived(muted || volume === 0 ? 0 : volume < 0.5 ? 1 : 2);
	let current = $state(0);
	let length = $state(0);
	let failed = $state(false);
	// A song that fails inside an album or playlist is skipped; its title
	// shows on the pill for a moment.
	let skipped = $state('');
	let skippedTimer;
	// iPhone Safari ignores a page's volume, so Volume is just Mute there.
	let volumeFixed = $state(false);

	// The card: open on hover (a beat after the pointer arrives, so crossing
	// the bottom of the page doesn't pop it), on keyboard focus, or on a tap.
	// A tap opens it over a scrim; a tap outside closes it.
	let open = $state(false);
	let byTouch = $state(false);
	let grown = $state(false);
	let hoverTimer;
	// Set when the pointer leaves mid-drag; the card closes on the release.
	let closeOnRelease = false;
	let lastPointer = 'mouse';
	let card = $state(null);
	let opener = $state(null);
	// Set while Escape hands focus back to the pill, so that doesn't reopen it.
	let refocusing = false;

	const track = $derived($nowPlaying);
	const q = $derived($queue);
	// Shuffle needs a track after this one to shuffle and jump to.
	const canShuffle = $derived(q?.type === 'playlist' && q.index < q.tracks.length - 1);
	// Navidrome knows the length; the element may not (Infinity until the
	// whole file is in, for some formats), so it's only the fallback.
	const total = $derived(track?.duration || (Number.isFinite(length) ? length : 0));
	const progress = $derived(total ? Math.min(current / total, 1) : 0);
	// Previous goes back to the start first, like every player; a second
	// press within 3 s goes to the song before.
	const canPrev = $derived(!failed && (current > 3 || (q?.index ?? 0) > 0));
	const canNext = $derived(!!q && q.index < q.tracks.length - 1);

	// A reload brings the song back where it was, paused: browsers don't let
	// a page start sound on its own before it's been clicked. Kept per tab.
	const SAVED_KEY = 'holm_player';
	let resumeAt = null;

	function save() {
		if (!track || failed || !audio) return;
		try { sessionStorage.setItem(SAVED_KEY, JSON.stringify({ track, at: audio.currentTime || 0, queue: get(queue) })); } catch { /* private mode */ }
	}

	function forget() {
		try { sessionStorage.removeItem(SAVED_KEY); } catch { /* private mode */ }
	}

	// Only while that integration's Player switch is still on.
	async function restore() {
		let saved;
		try { saved = JSON.parse(sessionStorage.getItem(SAVED_KEY) || 'null'); } catch { return; }
		const id = /^\/api\/integrations\/([^/]+)\//.exec(saved?.track?.stream || '')?.[1];
		if (!id) return forget();
		await integrationsStore.load();
		const it = get(integrationsStore).integrations.find((x) => x.id === id);
		const on = it?.userState?.connected && it.userState.surfaces?.widgets === true && (it.availableSurfaces || []).includes('widgets');
		if (!on) return forget();
		if (get(nowPlaying)) return;
		resumeAt = Number(saved.at) || 0;
		const sq = saved.queue;
		if (Array.isArray(sq?.tracks) && Number.isInteger(sq.index) && sq.tracks[sq.index]) queue.set(sq);
		nowPlaying.set(saved.track);
	}

	onMount(() => {
		({ volume, muted } = readVolume());
		const probe = new Audio();
		probe.volume = 0.5;
		volumeFixed = probe.volume !== 0.5;
		restore();
		const onHide = () => { if (document.visibilityState === 'hidden') save(); };
		window.addEventListener('pagehide', save);
		document.addEventListener('visibilitychange', onHide);
		return () => {
			window.removeEventListener('pagehide', save);
			document.removeEventListener('visibilitychange', onHide);
		};
	});

	// A new track (a fresh object each pick, even the same song) starts over.
	$effect(() => {
		if (!audio || !track) return;
		failed = false;
		current = 0;
		audio.src = track.stream;
		if (resumeAt == null) {
			audio.play().catch(() => {});
			return;
		}
		// Restored: load just enough to show the time and seek, then wait.
		const at = resumeAt;
		resumeAt = null;
		current = at;
		audio.preload = 'metadata';
		audio.addEventListener('loadedmetadata', () => { audio.currentTime = at; }, { once: true });
	});

	// The phone's lock screen and the keyboard's media keys: the song, its
	// cover, and the same Play, Pause, Previous, Next and seek as the card.
	$effect(() => {
		const session = navigator.mediaSession;
		if (!session) return;
		session.metadata = track && typeof MediaMetadata === 'function'
			? new MediaMetadata({ title: track.title, artist: track.artist, album: track.album || '', artwork: track.cover ? [{ src: new URL(track.cover, location.href).href }] : [] })
			: null;
		const actions = {
			play: track && !failed ? () => audio?.play().catch(() => {}) : null,
			pause: track ? () => audio?.pause() : null,
			stop: track ? stop : null,
			previoustrack: track && !failed ? previous : null,
			nexttrack: canNext ? next : null,
			seekto: track && !failed ? (d) => seek(d.seekTime) : null
		};
		for (const [action, handler] of Object.entries(actions)) {
			try { session.setActionHandler(action, handler); } catch { /* not supported here */ }
		}
	});

	$effect(() => {
		const session = navigator.mediaSession;
		if (session) session.playbackState = !track ? 'none' : paused ? 'paused' : 'playing';
	});

	// Where the song is, for the lock screen's own seek bar. Sent on play,
	// pause and seek; it runs on from there by itself.
	function syncPosition() {
		const session = navigator.mediaSession;
		if (!session?.setPositionState || !audio || !total) return;
		try { session.setPositionState({ duration: total, position: Math.min(audio.currentTime || 0, total), playbackRate: audio.playbackRate || 1 }); } catch { /* bad numbers mid-load */ }
	}

	function toggle() {
		if (!audio) return;
		if (audio.paused) audio.play().catch(() => {});
		else audio.pause();
	}

	function stop() {
		hide();
		grown = false;
		skipped = '';
		audio?.pause();
		audio?.removeAttribute('src');
		audio?.load();
		forget();
		queue.set(null);
		nowPlaying.set(null);
	}

	// The next track in the album or playlist; after the last, or for a
	// single song, the player stops.
	function next() {
		const cur = get(queue);
		if (!playAt(cur, (cur?.index ?? 0) + 1)) stop();
	}

	function previous() {
		if (!audio) return;
		const cur = get(queue);
		if (audio.currentTime > 3 || !cur || cur.index === 0) audio.currentTime = 0;
		else playAt(cur, cur.index - 1);
	}

	function seek(at) {
		if (audio && total && Number.isFinite(at)) audio.currentTime = Math.min(Math.max(at, 0), total);
	}

	// Skips to the next song when there is one; the card says "Couldn't
	// play" only when there's nothing left to skip to.
	function fail() {
		if (!track) return;
		const cur = get(queue);
		// Read before playAt: it moves `track` on to the next song.
		const title = track.title;
		if (cur && playAt(cur, cur.index + 1)) {
			skipped = title;
			clearTimeout(skippedTimer);
			skippedTimer = setTimeout(() => (skipped = ''), 4000);
			return;
		}
		failed = true;
		forget();
	}

	function show(touch) {
		clearTimeout(hoverTimer);
		byTouch = touch;
		open = grown = true;
	}

	function hide() {
		clearTimeout(hoverTimer);
		open = byTouch = volumeOpen = closeOnRelease = false;
	}

	function enter(e) {
		if (e.pointerType !== 'mouse') return;
		clearTimeout(hoverTimer);
		closeOnRelease = false;
		if (!open) hoverTimer = setTimeout(() => show(false), 150);
	}

	// Closes a beat after the pointer leaves, so slipping off the edge doesn't
	// snap it shut; not while a keyboard user is inside it, and not in the
	// middle of a drag on the seek bar or the volume slider.
	function leave(e) {
		clearTimeout(hoverTimer);
		if (e.pointerType !== 'mouse' || !open || byTouch || wrap?.querySelector(':focus-visible')) return;
		if (e.buttons) return void (closeOnRelease = true);
		hoverTimer = setTimeout(hide, 300);
	}

	function release() {
		if (!closeOnRelease) return;
		closeOnRelease = false;
		if (open && !wrap?.matches(':hover')) hoverTimer = setTimeout(hide, 300);
	}

	// Tab onto the pill opens the card with Play focused; Tab or Shift+Tab out
	// of the card closes it. A click focuses nothing visible, so only the
	// keyboard opens it this way.
	async function focusOpen(e) {
		if (refocusing || !e.currentTarget.matches(':focus-visible')) return;
		show(false);
		await tick();
		(card?.querySelector('.is-main:not(:disabled)') || card?.querySelector('button:not(:disabled)'))?.focus();
	}

	function focusOut(e) {
		if (open && e.relatedTarget && !wrap?.contains(e.relatedTarget)) hide();
	}

	// Shuffles every track after this one and jumps to the first of the new
	// order, so Shuffle right after Play gives a random song.
	function shuffle() {
		if (!canShuffle) return;
		const shuffled = shuffleAfter(q);
		playAt(shuffled, shuffled.index + 1);
	}

	function setVolume(v) {
		volume = v;
		muted = v === 0;
		writeVolume(volume, muted);
	}

	function toggleMute() {
		if (muted && volume === 0) volume = 0.5;
		muted = !muted;
		writeVolume(volume, muted);
	}

	// A tap outside closes the volume slider and the card.
	function pointerOutside(e) {
		if (!wrap?.contains(e.target)) hide();
	}

	// Escape closes the volume slider first, then the card, and puts focus
	// back on the pill if it was in the card.
	async function onEscape(e) {
		if (e.key !== 'Escape') return;
		if (volumeOpen) return void (volumeOpen = false);
		if (!open) return;
		const inside = wrap?.contains(document.activeElement);
		hide();
		if (!inside) return;
		await tick();
		refocusing = true;
		opener?.focus();
		refocusing = false;
	}

	function time(s) {
		if (!Number.isFinite(s) || s < 0) s = 0;
		const m = Math.floor(s / 60);
		return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
	}
</script>

<svelte:window onpointerdown={pointerOutside} onpointerup={release} onkeydown={onEscape} />

<audio
	bind:this={audio}
	bind:paused
	bind:muted
	bind:volume
	bind:currentTime={current}
	bind:duration={length}
	onended={next}
	onerror={fail}
	onloadedmetadata={syncPosition}
	onplay={syncPosition}
	onpause={syncPosition}
	onseeked={syncPosition}
	preload="none"
></audio>

{#snippet speaker()}
	<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
		<path d="M11 5 6 9H3v6h3l5 4V5Z"/>
		{#if level === 0}<path d="m22 9-6 6M16 9l6 6"/>{:else}<path d="M15.5 8.5a5 5 0 0 1 0 7"/>{#if level === 2}<path d="M18.5 5.5a9 9 0 0 1 0 13"/>{/if}{/if}
	</svg>
{/snippet}

<!-- Volume opens the slider; on iPhone, where it can't be set, it mutes. -->
{#snippet volumeButton(cls)}
	{#if volumeFixed}
		<button type="button" class="mini-player-btn {cls}" aria-label={muted ? 'Unmute' : 'Mute'} aria-pressed={muted} onclick={toggleMute}>
			{@render speaker()}
		</button>
	{:else}
		<button type="button" class="mini-player-btn {cls}" class:is-on={volumeOpen} aria-label="Volume" aria-expanded={volumeOpen} onclick={() => (volumeOpen = !volumeOpen)}>
			{@render speaker()}
		</button>
	{/if}
{/snippet}

{#snippet shuffleButton(cls)}
	<!-- An action, not a switch: each tap reshuffles, so no pressed state. -->
	<button type="button" class="mini-player-btn {cls}" aria-label="Shuffle" onclick={shuffle} disabled={!canShuffle}>
		<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m18 14 4 4-4 4"/><path d="m18 2 4 4-4 4"/><path d="M2 18h1.4c1.3 0 2.5-.6 3.3-1.7l6.1-8.6c.7-1.1 2-1.7 3.3-1.7H22"/><path d="M2 6h1.9c1.5 0 2.9.9 3.6 2.2"/><path d="M22 18h-5.9c-1.3 0-2.6-.7-3.3-1.8l-.5-.8"/></svg>
	</button>
{/snippet}

{#snippet playIcon()}
	{#if paused}
		<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z"/></svg>
	{:else}
		<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>
	{/if}
{/snippet}

{#snippet stopIcon()}
	<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>
{/snippet}

{#snippet noteIcon()}
	<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>
{/snippet}

{#if track}
	<div class="mini-player-wrap" class:is-open={open} bind:this={wrap} onpointerdown={(e) => (lastPointer = e.pointerType)} onpointerenter={enter} onpointerleave={leave} onfocusout={focusOut}>
	{#if open}
		{#if byTouch}
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions (Escape closes it too) -->
			<div class="mini-player-scrim" aria-hidden="true" onclick={hide}></div>
		{/if}
		<div class="mini-player-card glass-card menu-surface" role="region" aria-label="Now playing" bind:this={card}>
			<div class="mini-player-card-top">
				<div class="mini-player-card-cover">
					{@render noteIcon()}
					{#if track.cover && !failed}<img src={track.cover} alt="" />{/if}
				</div>
				<div class="mini-player-card-text">
					<div class="mini-player-card-title" title={track.title}>{track.title}</div>
					{#if track.artist}<div class="mini-player-card-sub" title={track.artist}>{track.artist}</div>{/if}
					{#if track.album}<div class="mini-player-card-sub" title={track.album}>{track.album}</div>{/if}
				</div>
				{#if q?.type === 'playlist'}{@render shuffleButton('is-side')}{/if}
			</div>
			{#if failed}
				<div class="mini-player-card-error" role="status">
					<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/></svg>
					Couldn’t play this song
				</div>
			{:else}
				<div class="mini-player-seek">
					<span>{time(current)}</span>
					<input type="range" min="0" max={total || 1} step="1" aria-label="Seek" aria-valuetext="{time(current)} of {time(total)}" value={current} disabled={!total} style="--fill: {progress * 100}%" oninput={(e) => seek(+e.currentTarget.value)} />
					<span>−{time(total - current)}</span>
				</div>
			{/if}
			<div class="mini-player-transport">
				<button type="button" class="mini-player-btn is-side" aria-label="Stop" onclick={stop}>
					{@render stopIcon()}
				</button>
				<button type="button" class="mini-player-btn is-skip" aria-label="Previous" onclick={previous} disabled={!canPrev}>
					<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18 6.5v11a1 1 0 0 1-1.5.86L9 13.4a1.6 1.6 0 0 1 0-2.8l7.5-4.96A1 1 0 0 1 18 6.5Z"/><rect x="5" y="5.5" width="2.6" height="13" rx="1"/></svg>
				</button>
				<button type="button" class="mini-player-btn is-main" aria-label={paused ? 'Play' : 'Pause'} onclick={toggle} disabled={failed}>
					{@render playIcon()}
				</button>
				<button type="button" class="mini-player-btn is-skip" aria-label="Next" onclick={next} disabled={!canNext}>
					<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 6.5v11a1 1 0 0 0 1.5.86L15 13.4a1.6 1.6 0 0 0 0-2.8L7.5 5.64A1 1 0 0 0 6 6.5Z"/><rect x="16.4" y="5.5" width="2.6" height="13" rx="1"/></svg>
				</button>
				{@render volumeButton('is-side')}
			</div>
		</div>
	{:else}
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions (keyboard opens it by focus) -->
		<div class="mini-player glass-card menu-surface" class:animate-slide-up={!grown} role="region" aria-label="Now playing" onclick={(e) => { if (!e.target.closest('button')) show(lastPointer !== 'mouse'); }}>
			<!-- The pill's own focus stop: Tab onto it and the card opens. -->
			<button type="button" class="mini-player-open" aria-label="Open player: {track.title}" bind:this={opener} onfocus={focusOpen}></button>
			<div class="mini-player-art">
				<div class="mini-player-cover">
					{@render noteIcon()}
					{#if track.cover}<img src={track.cover} alt="" />{/if}
				</div>
				<!-- How far along, display only: a ring round the cover. -->
				{#if !failed}
					<svg class="mini-player-ring" viewBox="0 0 40 40" aria-hidden="true">
						<circle cx="20" cy="20" r="19" pathLength="100" />
						<circle class="is-done" cx="20" cy="20" r="19" pathLength="100" stroke-dasharray="{progress * 100} 100" />
					</svg>
				{/if}
			</div>
			<div class="mini-player-text">
				<div class="mini-player-title" title={track.title}>{track.title}</div>
				{#if failed}
					<div class="mini-player-sub is-error">Couldn’t play this song</div>
				{:else if skipped}
					<div class="mini-player-sub is-error" role="status" title="Skipped: {skipped}">Skipped: {skipped}</div>
				{:else}
					<div class="mini-player-sub">{#if track.artist}<span class="mini-player-artist" title={track.artist}>{track.artist}</span><span aria-hidden="true">·</span>{/if}<span class="mini-player-time">{time(current)} / {time(total)}</span></div>
				{/if}
			</div>
			<div class="mini-player-buttons">
				{#if q?.type === 'playlist'}{@render shuffleButton('')}{/if}
				<button type="button" class="mini-player-btn" aria-label={paused ? 'Play' : 'Pause'} onclick={toggle} disabled={failed}>
					{@render playIcon()}
				</button>
				<button type="button" class="mini-player-btn" aria-label="Stop" onclick={stop}>
					{@render stopIcon()}
				</button>
				{@render volumeButton('')}
			</div>
		</div>
	{/if}
	<!-- After the player, so Tab reaches the slider from the Volume button. -->
	{#if volumeOpen}
		<div class="mini-player-volume glass-card menu-surface" role="group" aria-label="Volume">
			<span class="mini-player-volume-num">{Math.round((muted ? 0 : volume) * 100)}</span>
			<input type="range" min="0" max="1" step="0.01" aria-label="Volume" value={muted ? 0 : volume} style="--fill: {(muted ? 0 : volume) * 100}%" oninput={(e) => setVolume(+e.currentTarget.value)} />
			<button type="button" class="mini-player-btn" aria-label={muted ? 'Unmute' : 'Mute'} aria-pressed={muted} onclick={toggleMute}>
				{@render speaker()}
			</button>
		</div>
	{/if}
	</div>
{/if}

<style>
	.mini-player {
		display: flex;
		align-items: center;
		gap: 10px;
		height: 48px;
		padding: 0 6px 0 4px;
		box-sizing: border-box;
		border-radius: var(--radius-pill);
		box-shadow: 0 12px 32px -8px rgba(0, 0, 0, 0.45);
	}
	/* A pill at the bottom middle. Centred with margins, not a transform:
	   slide-up animates transform. Under the account menu (60), like the
	   corner cards; CornerStack lifts those above it on narrow screens. */
	.mini-player-wrap {
		position: fixed;
		z-index: 59;
		left: 0;
		right: 0;
		margin: 0 auto;
		bottom: calc(env(safe-area-inset-bottom, 0px) + 16px);
		width: min(300px, calc(100vw - 24px));
	}
	/* Phones: level with the corner cards, clear of the footer's two lines. */
	@media (max-width: 767px) {
		.mini-player-wrap { bottom: calc(env(safe-area-inset-bottom, 0px) + 12px + 50px + 10px); }
	}
	/* Upright pill over the Volume button: pill padding 6px + half a 30px button - half the pill. */
	.mini-player-volume {
		position: absolute;
		z-index: 1;
		right: calc(6px + 15px - 22px);
		bottom: calc(100% + 8px);
		width: 44px;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 10px;
		padding: 10px 0 6px;
		border-radius: var(--radius-pill);
		box-shadow: 0 12px 32px -8px rgba(0, 0, 0, 0.45);
	}
	.mini-player-volume input {
		writing-mode: vertical-lr;
		direction: rtl;
		width: 4px;
		height: 60px;
		margin: 4px 0;
		appearance: none;
		border-radius: var(--radius-pill);
		background: linear-gradient(to top, var(--color-content) var(--fill), color-mix(in srgb, var(--color-content) 18%, transparent) var(--fill));
		cursor: pointer;
	}
	.mini-player-volume input::-webkit-slider-thumb {
		appearance: none;
		width: 14px;
		height: 14px;
		border-radius: var(--radius-pill);
		background: var(--color-content);
	}
	.mini-player-volume input::-moz-range-track { background: transparent; }
	.mini-player-volume input::-moz-range-thumb {
		width: 14px;
		height: 14px;
		border: none;
		border-radius: var(--radius-pill);
		background: var(--color-content);
	}
	.mini-player-volume-num { font-size: var(--text-xs); color: var(--color-content-dim); font-variant-numeric: tabular-nums; }
	.mini-player-art { position: relative; width: 40px; height: 40px; flex-shrink: 0; display: grid; place-items: center; }
	.mini-player-cover {
		position: relative;
		width: 34px;
		height: 34px;
		border-radius: var(--radius-pill);
		overflow: hidden;
		display: grid;
		place-items: center;
		background: color-mix(in srgb, var(--color-content) 8%, transparent);
		color: var(--color-content-dim);
	}
	.mini-player-cover svg { width: 16px; height: 16px; }
	.mini-player-cover img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
	/* Starts at 12 o'clock and runs clockwise. */
	.mini-player-ring { position: absolute; inset: 0; width: 100%; height: 100%; transform: rotate(-90deg); fill: none; stroke-width: 2; }
	.mini-player-ring circle { stroke: color-mix(in srgb, var(--color-content) 12%, transparent); }
	.mini-player-ring circle.is-done { stroke: var(--color-content); stroke-linecap: round; }
	.mini-player-text { flex: 1; min-width: 0; }
	.mini-player-title,
	.mini-player-sub,
	.mini-player-artist { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.mini-player-title { font-size: var(--text-sm); font-weight: 600; color: var(--color-content); }
	.mini-player-sub { font-size: var(--text-xs); color: var(--color-content-dim); margin-top: 1px; }
	/* Artist · time on one line: the artist gives way, the time doesn't. */
	.mini-player-sub:not(.is-error) { display: flex; gap: 5px; }
	.mini-player-sub.is-error { color: var(--color-content-muted); }
	.mini-player-time { flex-shrink: 0; font-variant-numeric: tabular-nums; }
	.mini-player-buttons { display: flex; gap: 0; flex-shrink: 0; }
	.mini-player-btn {
		width: 30px;
		height: 30px;
		display: grid;
		place-items: center;
		border: none;
		border-radius: var(--radius-pill);
		background: transparent;
		color: var(--color-content);
		cursor: pointer;
	}
	.mini-player-btn:hover:not(:disabled) { background: color-mix(in srgb, var(--color-content) 10%, transparent); }
	.mini-player-btn:disabled { opacity: 0.4; cursor: default; }
	.mini-player-btn:focus-visible { outline: 2px solid var(--color-content-muted); outline-offset: 1px; }
	.mini-player-btn svg { width: 16px; height: 16px; }
	.mini-player-btn.is-on { background: color-mix(in srgb, var(--color-content) 10%, transparent); }
	/* The pill's own focus stop, under its buttons and never under the pointer. */
	.mini-player { position: relative; }
	.mini-player-open { position: absolute; inset: 0; opacity: 0; border: none; background: none; pointer-events: none; }
	/* Behind the card on a phone: a tap on it only closes the card. */
	.mini-player-scrim { position: fixed; inset: 0; z-index: -1; background: rgba(0, 0, 0, 0.32); }
	/* The card grows up out of the pill: same width, same corner curve,
	   about 2.8 times its height. Solid, unlike the pill: three rows over
	   the page would be hard to read. */
	/* Under .mini-player-wrap so it beats .glass-card.menu-surface (app.css)
	   on specificity, not on stylesheet order. A set height: CornerStack and
	   InstallPrompt sit 8px above it while it's open. */
	.mini-player-wrap .mini-player-card {
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		height: 136px;
		padding: 10px 12px 8px;
		border-radius: 24px;
		background: var(--color-surface-modal);
		box-shadow: 0 16px 40px -8px rgba(0, 0, 0, 0.5);
		transform-origin: 50% 100%;
		animation: mini-player-grow 200ms cubic-bezier(0.2, 0.9, 0.3, 1.1);
	}
	@keyframes mini-player-grow { from { transform: scaleY(0.36); opacity: 0.5; } }
	@media (prefers-reduced-motion: reduce) { .mini-player-wrap .mini-player-card { animation: none; } }
	/* Over the card's Volume button: card padding 12px + row padding 8px + half a 30px button - half the pill. */
	.mini-player-wrap.is-open .mini-player-volume { right: calc(12px + 8px + 15px - 22px); }
	.mini-player-card-top { display: flex; align-items: center; gap: 10px; }
	.mini-player-card-cover {
		position: relative;
		width: 52px;
		height: 52px;
		flex-shrink: 0;
		border-radius: 12px;
		overflow: hidden;
		display: grid;
		place-items: center;
		background: color-mix(in srgb, var(--color-content) 8%, transparent);
		color: var(--color-content-dim);
	}
	.mini-player-card-cover svg { width: 22px; height: 22px; }
	.mini-player-card-cover img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
	.mini-player-card-text { flex: 1; min-width: 0; }
	.mini-player-card-title,
	.mini-player-card-sub { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.mini-player-card-title { font-size: var(--text-sm); font-weight: 600; color: var(--color-content); }
	.mini-player-card-sub { font-size: var(--text-xs); color: var(--color-content-dim); margin-top: 1px; }
	.mini-player-card-error {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		height: 16px;
		font-size: var(--text-xs);
		color: var(--color-content);
	}
	.mini-player-card-error svg { width: 14px; height: 14px; color: var(--color-warn); flex-shrink: 0; }
	/* Time played on the left, time left on the right. */
	.mini-player-seek {
		display: flex;
		align-items: center;
		gap: 8px;
		height: 16px;
		font-size: 11px;
		color: var(--color-content-dim);
		font-variant-numeric: tabular-nums;
	}
	.mini-player-seek span { width: 34px; flex-shrink: 0; }
	.mini-player-seek span:last-child { text-align: right; }
	.mini-player-seek input {
		flex: 1;
		min-width: 0;
		height: 3px;
		margin: 0;
		appearance: none;
		border-radius: var(--radius-pill);
		background: linear-gradient(to right, var(--color-content) var(--fill), color-mix(in srgb, var(--color-content) 18%, transparent) var(--fill));
		cursor: pointer;
	}
	.mini-player-seek input:disabled { cursor: default; }
	.mini-player-seek input:focus-visible { outline: 2px solid var(--color-content-muted); outline-offset: 4px; }
	.mini-player-seek input::-webkit-slider-thumb {
		appearance: none;
		width: 11px;
		height: 11px;
		border-radius: var(--radius-pill);
		background: var(--color-content);
	}
	.mini-player-seek input::-moz-range-track { background: transparent; }
	.mini-player-seek input::-moz-range-thumb {
		width: 11px;
		height: 11px;
		border: none;
		border-radius: var(--radius-pill);
		background: var(--color-content);
	}
	/* Play in the middle, Previous and Next beside it; Stop and Volume
	   dimmer at the ends. */
	.mini-player-transport { display: flex; align-items: center; justify-content: space-between; padding: 0 8px; }
	.mini-player-btn.is-side { color: var(--color-content-dim); }
	.mini-player-btn.is-skip { width: 34px; height: 34px; }
	.mini-player-btn.is-skip svg { width: 18px; height: 18px; }
	.mini-player-btn.is-main { width: 34px; height: 34px; background: var(--color-content); color: var(--color-surface); }
	.mini-player-btn.is-main:hover:not(:disabled) { background: color-mix(in srgb, var(--color-content) 85%, transparent); }
	.mini-player-btn.is-main:focus-visible { outline-offset: 2px; }
</style>
