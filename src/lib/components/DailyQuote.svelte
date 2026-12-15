<script>
	import { getContext } from 'svelte';
	import { followServerDay } from '$lib/serverDay.js';

	const config = getContext('config')?.quotes;
	// Today's comes with the page. Past the server's midnight the list loads
	// and the open dashboard moves to the new day's.
	let quote = $state(config?.today);
	$effect(() =>
		followServerDay(config, (day) => {
			if (day !== config.day) import('$lib/quoteSet.js').then((m) => (quote = m.quoteFor(day)));
		})
	);
</script>

{#if quote}
	<p class="daily-quote m-0 max-w-xl text-balance text-center text-sm text-content-muted font-mono">
		{quote[0]} <span class="whitespace-nowrap">— {quote[1]}</span>
	</p>
{/if}
