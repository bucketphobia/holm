<script>
	import { dialog } from '$lib/actions/dialog.js';
	import { portal } from '$lib/actions/portal.js';
	import { getContext } from 'svelte';
	import { browser } from '$app/environment';

	// "What's new in vX.Y.Z": opens once after the version changes, with every
	// release since the one the user last closed it on.
	const SEEN_KEY = 'holm_changelog_seen';
	const siteConfig = getContext('config');

	// Waits until onboarding and the password gate are out of the way.
	let { ready = true } = $props();

	let releases = $state([]);
	let version = $state('');
	let open = $state(false);
	// Where Close records the version: 'server' or 'local' (guest, or no
	// database).
	let store = $state(null);
	let checked = false;

	function readSeen() {
		try {
			return localStorage.getItem(SEEN_KEY);
		} catch {
			return null;
		}
	}

	function writeSeen(v) {
		try {
			localStorage.setItem(SEEN_KEY, v);
		} catch {
			/* private mode: it shows again next time */
		}
	}

	// Asked on arrival, before onboarding saves anything, so a new user is
	// still new to the server and gets no history; shown once `ready`.
	let pending = $state(null);
	async function check() {
		const seen = readSeen();
		const res = await fetch(`/api/changelog${seen ? `?seen=${encodeURIComponent(seen)}` : ''}`);
		if (!res.ok) return;
		const data = await res.json();
		if (data.store === 'local' && data.record) writeSeen(data.version);
		if (data.show) pending = data;
	}

	function close() {
		open = false;
		if (store === 'server') fetch('/api/changelog/seen', { method: 'POST' }).catch(() => {});
		else if (store === 'local') writeSeen(version);
		store = null;
	}

	$effect(() => {
		if (!browser || checked || siteConfig?.changelog?.enabled === false) return;
		checked = true;
		check().catch(() => {});
	});

	$effect(() => {
		if (!ready || !pending) return;
		({ version, releases, store } = pending);
		pending = null;
		open = true;
	});

	$effect(() => {
		if (!open) return;
		const onKey = (e) => {
			if (e.key !== 'Escape') return;
			e.preventDefault();
			close();
		};
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	});
</script>

{#if open}
	<div
		use:portal
		use:dialog={{ label: `What's new in Holm ${version}`, onclose: close }}
		class="fixed inset-0 modal-veil flex items-center justify-center z-[100] p-4"
	>
		<div class="glass-card menu-surface rounded-xl w-full max-w-[480px] max-h-[80vh] overflow-hidden shadow-theme animate-modal-enter flex flex-col relative">
			<div class="shrink-0 flex items-center justify-between px-4 py-3 border-b border-border-card">
				<span class="text-sm font-semibold text-content">What's new in Holm <span class="font-mono">v{version}</span></span>
				<button
					class="bg-transparent border-none text-content-dim text-2xl cursor-pointer leading-none hover:text-content w-6 h-6 flex items-center justify-center"
					onclick={close}
					aria-label="Close"
				>&times;</button>
			</div>
			<div class="px-4 py-4 overflow-y-auto text-content-muted text-sm leading-relaxed">
				{#each releases as r, i (r.version)}
					<h3 class="text-xs font-medium font-mono text-content-dim {i ? 'mt-5' : 'mt-0'} mb-1">v{r.version}{#if r.date}{' · '}{r.date}{/if}</h3>
					<div class="notes">{@html r.html}</div>
				{/each}
			</div>
			<div class="shrink-0 flex justify-end px-4 py-3 border-t border-border-card">
				<button
					class="py-1.5 px-4 rounded-lg text-sm font-medium font-mono bg-surface-card-strong text-content border border-border-card cursor-pointer hover:bg-surface-card-hover transition-colors"
					onclick={close}
				>Close</button>
			</div>
		</div>
	</div>
{/if}

<style>
	.notes :global(ul) { padding-left: 1.1rem; margin: 0.25rem 0; list-style: disc; }
	.notes :global(li) { margin-bottom: 0.4rem; }
	.notes :global(li::marker) { color: var(--color-content-dim); }
	.notes :global(p) { margin: 0.5rem 0; }
	.notes :global(strong) { color: var(--color-content); font-weight: 600; }
	.notes :global(code) { font-size: var(--text-xs); }
	.notes :global(a) { color: var(--color-content-muted); text-decoration: underline; }
</style>
