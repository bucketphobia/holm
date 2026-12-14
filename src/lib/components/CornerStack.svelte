<script>
	// The bottom-right corner, shared by the small cards that come and go
	// (calendar reminders). Each renders its cards in here, in
	// flow, so they stack on their own: a new card pushes the ones above it
	// up instead of covering them. The last child sits nearest the corner.
	let { children } = $props();
</script>

<div class="corner-stack">{@render children()}</div>

<style>
	.corner-stack {
		position: fixed;
		/* Under the account menu (60), whose phone sheet covers the corner. */
		z-index: 59;
		right: 16px;
		bottom: calc(env(safe-area-inset-bottom, 0px) + 16px);
		width: min(340px, calc(100vw - 24px));
		display: flex;
		flex-direction: column;
		gap: 8px;
		/* The gaps between cards stay clickable through to the page. */
		pointer-events: none;
	}
	.corner-stack > :global(*) { pointer-events: auto; }
	/* Phones: clear of the footer's two lines (the wallpaper credit over brand and Edit). */
	@media (max-width: 767px) {
		.corner-stack { right: 12px; bottom: calc(env(safe-area-inset-bottom, 0px) + 12px + 50px + 10px); }
	}
	/* Below 1024px the 300px player in the middle reaches the corner, so
	   while it plays the cards sit on top of it: its 48px plus an 8px gap,
	   or the open card's 136px plus 8px. */
	@media (max-width: 1023px) {
		:global(body:has(.mini-player-wrap)) .corner-stack { bottom: calc(env(safe-area-inset-bottom, 0px) + 16px + 56px); }
		:global(body:has(.mini-player-wrap.is-open)) .corner-stack { bottom: calc(env(safe-area-inset-bottom, 0px) + 16px + 144px); }
	}
	@media (max-width: 767px) {
		:global(body:has(.mini-player-wrap)) .corner-stack { bottom: calc(env(safe-area-inset-bottom, 0px) + 12px + 50px + 10px + 56px); }
		:global(body:has(.mini-player-wrap.is-open)) .corner-stack { bottom: calc(env(safe-area-inset-bottom, 0px) + 12px + 50px + 10px + 144px); }
	}
</style>
