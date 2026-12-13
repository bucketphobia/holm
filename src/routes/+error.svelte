<script>
	import { page } from '$app/state';
</script>

<!-- A page that failed to load: what happened, and a way back. Errors
     outside a page (sign-in among them) get src/error.html instead. -->
<main class="w-full max-w-sm mx-4 p-6 glass-card menu-surface shadow-theme rounded-lg font-mono">
	<p class="text-sm font-medium text-content-dim">Error {page.status}</p>
	<h1 class="mt-1 mb-2 text-xl font-semibold text-content">
		{page.status === 404 ? 'This page doesn’t exist' : 'Something went wrong'}
	</h1>
	{#if page.error?.message && page.status !== 404}
		<p class="text-sm leading-relaxed text-content-muted">{page.error.message}</p>
	{/if}
	<div class="flex gap-2 mt-6">
		<a href="/" class="btn-primary border rounded-md px-4 py-2 text-sm font-medium no-underline transition-colors duration-200">Back to Holm</a>
	</div>
</main>
