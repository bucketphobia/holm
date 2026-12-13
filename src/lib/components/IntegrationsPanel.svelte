<script>
	import { onMount } from 'svelte';
	import { integrations as integrationsStore } from '$lib/stores/integrations.js';
	import IntegrationCard from './IntegrationCard.svelte';
	import { confirmDiscardUnsaved } from '$lib/unsaved.js';

	let { iconStyle = 'colored', expand = null } = $props();

	let expandedId = $state(expand);

	onMount(() => {
		integrationsStore.load();
	});
</script>

<div>
	<!-- The title and its Alpha badge sit in Configure's title row. -->
	<div class="mb-3">
		<div class="text-xs text-content-dim">Connect your apps to search and interact with them from Holm.</div>
		<div class="text-xs text-content-dim mt-1.5">Still early: after an update you may need to connect an app again.</div>
	</div>

	{#if $integrationsStore.loading && !$integrationsStore.loaded}
		<!-- Rows in the shape of the cards to come, so the list doesn't jump. -->
		<div class="flex flex-col gap-1" aria-busy="true" aria-label="Loading integrations">
			{#each { length: 3 } as _, i}
				<div class="flex items-center gap-3 px-3 py-2.5 rounded-md bg-surface-card animate-pulse">
					<span class="w-8 h-8 rounded-md bg-surface-card-strong shrink-0"></span>
					<span class="h-3 rounded-sm bg-surface-card-strong" style:width="{[40, 55, 30][i]}%"></span>
				</div>
			{/each}
		</div>
	{:else if $integrationsStore.error}
		<div class="flex flex-col items-start gap-3 px-4 py-4 rounded-md border border-border-card">
			<div>
				<p class="text-sm font-medium text-content">Couldn’t load integrations</p>
				<p class="mt-1 text-xs text-content-dim">Holm’s server didn’t answer. Check that it’s running, then try again.</p>
			</div>
			<button class="bg-transparent border border-border-card rounded-md px-3 py-1.5 text-sm font-medium font-mono text-content-muted cursor-pointer hover:text-content transition-colors duration-200" onclick={() => integrationsStore.load()}>Try again</button>
		</div>
	{:else if $integrationsStore.integrations.length === 0}
		<div class="flex flex-col items-center gap-2 px-4 py-8 rounded-md border border-dashed border-border-card text-center">
			<svg class="w-6 h-6 text-content-dim" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 7V3M15 7V3M7 7h10v4a5 5 0 0 1-10 0V7ZM12 16v5"/></svg>
			<p class="text-sm font-medium text-content">No integrations yet</p>
			<p class="max-w-xs text-xs leading-relaxed text-content-dim">Your administrator turns them on in <code class="text-content-muted">config.yml</code>, under <code class="text-content-muted">integrations:</code>. Then you can connect your apps here and search inside them.</p>
		</div>
	{:else}
		<div class="flex flex-col gap-1">
			{#each $integrationsStore.integrations as integration (integration.id)}
				<IntegrationCard
					{integration}
					{iconStyle}
					expanded={expandedId === integration.id}
					onExpandRequest={() => { if (expandedId !== integration.id && !confirmDiscardUnsaved()) return; expandedId = integration.id; }}
					onCollapseRequest={() => { if (expandedId === integration.id) expandedId = null; }}
				/>
			{/each}
		</div>
	{/if}
</div>
