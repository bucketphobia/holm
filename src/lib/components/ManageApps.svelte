<script>
	import { dialog } from '$lib/actions/dialog.js';
	import { portal } from '$lib/actions/portal.js';
	import { getContext } from 'svelte';
	import { quotePositionFor } from '$lib/quotePosition.js';
	import { prefs } from '$lib/stores/prefs.js';
	import { buildAppsFromConfig, resolveIcon } from '$lib/apps.js';
	import IntegrationsPanel from '$lib/components/IntegrationsPanel.svelte';
	import AppIcon from '$lib/components/AppIcon.svelte';
	import { integrations as integrationsStore } from '$lib/stores/integrations.js';
	import { getWallpaperThumbUrl } from '$lib/wallpaper.js';
	import { browser } from '$app/environment';
	import { confirmDiscardUnsaved } from '$lib/unsaved.js';
	import { DEFAULT_TIME_FORMAT, DEFAULT_TEMP_UNIT, TIME_FORMATS, TEMP_UNITS } from '$lib/units.js';
	import UnitPicker from '$lib/components/UnitPicker.svelte';
	import { SEARCH_ON_FOCUS, searchOnFocus } from '$lib/searchOnFocus.js';
	import { SEARCH_TRANSPARENCY, SEARCH_HINTS, searchTransparency, searchHints } from '$lib/searchLook.js';

	const siteConfig = getContext('config');
	const version = siteConfig?.version || '';
	// About shows Holm's version, its repo and changelog, whatever the
	// branding says. A newer release, when update_check found one and lets
	// this user see it.
	const update = siteConfig?.update || null;
	// Its red dot (here and on Settings) stays until Holm is updated.
	const updateOut = !!update;
	const REPO_URL = 'https://github.com/man15h/holm';
	// The changelog's releases, loaded the first time About opens: those
	// newer than this Holm (from the update check) above the installed one.
	// When config turns the changelog off for this user, About links to GitHub's.
	const CHANGELOG_URL = `${REPO_URL}/blob/main/CHANGELOG.md`;
	let changelog = $state(null);
	// The running version always has its row, for the Current tag, even
	// before its section is in the changelog.
	let releaseRows = $derived.by(() => {
		if (changelog?.enabled === false) return [];
		const installed = changelog?.releases || [];
		const current = installed.some((r) => r.version === version) || !version ? [] : [{ version, date: '', html: '' }];
		return [...(changelog?.newer || []), ...current, ...installed];
	});
	$effect(() => {
		if (!open || activeTab !== 'about' || changelog) return;
		changelog = { loading: true };
		fetch('/api/changelog?all')
			.then((r) => (r.ok ? r.json() : Promise.reject()))
			.then((d) => (changelog = d))
			.catch(() => (changelog = { enabled: false }));
	});
	// Off when database.enabled is false: credentials would have nowhere to live.
	const integrationsEnabled = siteConfig?.integrations?.enabled !== false;
	// Profile: the signed-in account, moved here from the old account menu.
	const authEnabled = siteConfig?.auth?.enabled ?? false;
	const passwordChangeUrl = siteConfig?.auth?.password_change_url;
	function logOut() {
		prefs.reset();
		window.location.href = '/auth/logout';
	}
	const memberSince = $derived(
		$prefs.firstLoginAt ? new Date($prefs.firstLoginAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : ''
	);
	const connectedIntegrations = $derived(
		integrationsEnabled ? $integrationsStore.integrations.filter((it) => it.userState?.connected) : []
	);
	// Manage on a connected account opens Integrations with its card open.
	let expandId = $state(null);
	function manageIntegration(id) {
		expandId = id;
		selectTab('integrations');
	}
	// Reset my settings: everything saved to the account goes back to the
	// defaults except who you are; asks once more before it happens.
	let confirmingReset = $state(false);
	function resetAccountSettings() {
		prefs.replace({ name: $prefs.name, username: $prefs.username, firstLoginAt: $prefs.firstLoginAt, onboarded: $prefs.onboarded });
		for (const k of ['holm_theme', 'holm_icon_style', 'holm_wallpaper', 'weather_cache', 'weather_location']) localStorage.removeItem(k);
		confirmingReset = false;
		loadFromPrefs();
	}
	const { apps: catalogApps } = buildAppsFromConfig(siteConfig?.apps);
	const defaultAppIds = catalogApps.filter((a) => a.default !== false).map((a) => a.id);

	let { open = $bindable(false), integration = null } = $props();

	let activeTab = $state('appearance');
	let visibleSet = $state(new Set($prefs.visibleApps || defaultAppIds));
	let iconStyle = $state($prefs.iconStyle || 'colored');
	let theme = $state($prefs.theme || 'auto');
	let wallpaperEnabled = $state($prefs.wallpaperEnabled !== false);
	let wallpaperId = $state($prefs.wallpaperId || null);
	let openInNewTab = $state($prefs.openInNewTab ?? true);
	let wallpaperPage = $state(0);
	let enabledWidgets = $state(new Set($prefs.enabledWidgets || ['weather', 'search']));
	const WALLPAPERS_PER_PAGE = 12;
	const wallpaperCount = siteConfig?.wallpapers?.count || 0;
	const totalPages = Math.max(1, Math.ceil(wallpaperCount / WALLPAPERS_PER_PAGE));

	let prevOpen = false;

	function loadFromPrefs() {
		visibleSet = new Set($prefs.visibleApps || defaultAppIds);
		iconStyle = $prefs.iconStyle || 'colored';
		theme = $prefs.theme || 'auto';
		wallpaperEnabled = $prefs.wallpaperEnabled !== false;
		wallpaperId = $prefs.wallpaperId || null;
		openInNewTab = $prefs.openInNewTab ?? true;
		wallpaperPage = wallpaperId ? Math.floor((wallpaperId - 1) / WALLPAPERS_PER_PAGE) : 0;
		enabledWidgets = new Set($prefs.enabledWidgets || ['weather', 'search']);
		healthDots = $prefs.healthDots !== false;
	}
	$effect(() => {
		if (open && !prevOpen) {
			activeTab = integration && integrationsEnabled ? 'integrations' : 'appearance';
			expandId = null;
			confirmingReset = false;
			loadFromPrefs();
		}
		prevOpen = open;
	});

	// Every close path goes through here so unsaved integration edits
	// (marked data-unsaved by IntegrationCard) aren't dropped silently.
	function requestClose() {
		if (!confirmDiscardUnsaved()) return;
		open = false;
	}

	// Switching tabs unmounts the integrations panel, so it asks too.
	function selectTab(id) {
		if (id !== activeTab && !confirmDiscardUnsaved()) return;
		activeTab = id;
	}

	// Close on Escape while the modal is open
	$effect(() => {
		if (!browser || !open) return;
		function onKey(e) {
			if (e.key === 'Escape') {
				e.preventDefault();
				requestClose();
			}
		}
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	});


	function toggle(appId) {
		const next = new Set(visibleSet);
		if (next.has(appId)) next.delete(appId);
		else next.add(appId);
		visibleSet = next;
		prefs.update(p => ({ ...p, visibleApps: [...next] }));
	}

	function setIconStyle(style) {
		iconStyle = style;
		prefs.update(p => ({ ...p, iconStyle: style }));
	}

	function setTheme(t) {
		theme = t;
		prefs.update(p => ({ ...p, theme: t }));
	}

	function toggleWallpaper() {
		wallpaperEnabled = !wallpaperEnabled;
		prefs.update(p => ({ ...p, wallpaperEnabled }));
	}

	function toggleOpenInNewTab() {
		openInNewTab = !openInNewTab;
		prefs.update(p => ({ ...p, openInNewTab }));
	}

	// App status is on unless switched off, so it has its own pref rather than
	// a place in enabledWidgets (which lists what's on).
	let healthDots = $state($prefs.healthDots !== false);
	function toggleHealthDots() {
		healthDots = !healthDots;
		prefs.update(p => ({ ...p, healthDots }));
	}

	function toggleWidget(id) {
		const next = new Set(enabledWidgets);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		enabledWidgets = next;
		prefs.update(p => ({ ...p, enabledWidgets: [...next] }));
	}

	// Connected integrations that bring widgets (Calendar, Music) get a row
	// here too, flipping the same switch as their card under Integrations.
	const integrationWidgets = $derived(
		integrationsEnabled
			? $integrationsStore.integrations.filter(
					(it) => it.userState?.connected && (it.availableSurfaces || []).includes('widgets') && it.widgets?.length > 0
				)
			: []
	);
	let widgetSaveError = $state('');
	// Integration id → the value being saved: the row flips at once, like the
	// card, and ignores clicks until the save lands.
	let widgetPending = $state({});

	$effect(() => {
		if (open && (activeTab === 'widgets' || activeTab === 'profile') && integrationsEnabled) integrationsStore.load();
	});

	async function toggleIntegrationWidgets(it) {
		if (it.id in widgetPending) return;
		const widgets = it.userState.surfaces?.widgets !== true;
		widgetPending = { ...widgetPending, [it.id]: widgets };
		widgetSaveError = '';
		try {
			await integrationsStore.save(it.id, {
				config: it.userState.config,
				surfaces: { ...it.userState.surfaces, widgets }
			});
		} catch (err) {
			widgetSaveError = err.message || 'Failed to update widgets';
		} finally {
			const { [it.id]: _, ...rest } = widgetPending;
			widgetPending = rest;
		}
	}

	function selectWallpaper(id) {
		wallpaperId = id;
		prefs.update(p => ({ ...p, wallpaperId: id }));
	}

	// Reset is appearance-only: bookmarks (customApps) and the tile layout are
	// left alone. The button offers Undo for a few seconds afterwards.
	const RESET_KEYS = ['visibleApps', 'iconStyle', 'theme', 'glass', 'wallpaperEnabled', 'wallpaperId', 'wallpaperCredit', 'openInNewTab', 'layoutPosition', 'quotePosition'];
	let resetUndo = $state(null);
	let resetUndoTimer;

	function resetDefaults() {
		resetUndo = Object.fromEntries(RESET_KEYS.map((k) => [k, $prefs[k]]));
		clearTimeout(resetUndoTimer);
		resetUndoTimer = setTimeout(() => (resetUndo = null), 8000);
		prefs.update(p => ({ ...p, visibleApps: null, iconStyle: 'colored', theme: 'auto', glass: 'frosted', wallpaperEnabled: true, wallpaperId: null, wallpaperCredit: true, openInNewTab: true, layoutPosition: 'top', quotePosition: null }));
		loadFromPrefs();
	}

	function undoResetDefaults() {
		const snapshot = resetUndo;
		resetUndo = null;
		clearTimeout(resetUndoTimer);
		if (!snapshot) return;
		prefs.update(p => ({ ...p, ...snapshot }));
		loadFromPrefs();
	}

	const iconStyles = [
		{ id: 'colored', label: 'Colored' },
		// White is one solid colour against the theme (white on dark, black
		// on light); Grayed is that, dimmed, with the page's text.
		{ id: 'white', label: 'Monochrome' },
		{ id: 'grayed', label: 'Muted' }
	];

	const glassLevels = [
		{ id: 'clear', label: 'Clear' },
		{ id: 'frosted', label: 'Frosted' },
		{ id: 'solid', label: 'Solid' }
	];

	// Each with a small page: a frame and the content's line in it.
	const layoutPositions = [
		{ id: 'top', label: 'Top', icon: 'M2.5 2.5h11v11h-11zM5 5.5h6' },
		{ id: 'center', label: 'Center', icon: 'M2.5 2.5h11v11h-11zM5 8h6' },
		{ id: 'bottom', label: 'Bottom', icon: 'M2.5 2.5h11v11h-11zM5 10.5h6' }
	];

	const quotePositions = [
		{ id: 'off', label: 'Off' },
		{ id: 'top', label: 'Top' },
		{ id: 'bottom', label: 'Bottom' }
	];

	// The title over each tab's page; Profile and About lead with their own
	// centred heading instead.
	const TAB_TITLES = { appearance: 'Appearance', widgets: 'Widgets', integrations: 'Integrations' };

	const themes = [
		{ id: 'auto', label: 'Dynamic' },
		{ id: 'dark', label: 'Dark' },
		{ id: 'light', label: 'Light' }
	];
</script>

<!-- The account's initial in a circle: the sidebar row and the Profile page. -->
{#snippet switchKnob(on)}
	<div class="w-9 h-5 rounded-full transition-colors duration-200 relative shrink-0 {on ? 'bg-surface-toggle-on' : 'bg-surface-toggle-off'}">
		<div class="absolute top-0.5 w-4 h-4 rounded-full bg-surface-toggle-knob shadow transition-transform duration-200 {on ? 'translate-x-4' : 'translate-x-0.5'}"></div>
	</div>
{/snippet}

{#snippet avatar(size)}
	<span class="{size} rounded-full bg-surface-card-strong border border-border-card flex items-center justify-center shrink-0 font-medium text-content">{($prefs.name || '?').charAt(0).toUpperCase()}</span>
{/snippet}

{#if open}
	<div
		use:portal
		use:dialog={{ label: 'Configure', onclose: requestClose }}
		class="fixed inset-0 modal-veil flex items-center justify-center z-[100] p-4"
	>
		<div
			class="glass-card menu-surface rounded-xl w-full max-w-[620px] h-[520px] max-md:max-w-full max-md:h-[75vh] max-md:rounded-xl overflow-hidden animate-modal-enter shadow-theme relative flex flex-col"
		>
			<!-- Mobile: horizontal tabs, scrolling on their own so the close
			     beside them stays on screen however wide they run. -->
			<div class="hidden max-md:flex shrink-0 px-3 pt-2 pb-1 gap-1 border-b border-border-card items-center">
				<div class="flex flex-1 min-w-0 gap-1 overflow-x-auto">
				{#each [
					{ id: 'appearance', label: 'Appearance' },
					{ id: 'widgets', label: 'Widgets' },
					{ id: 'integrations', label: 'Integrations' },
					{ id: 'profile', label: 'Profile' },
					{ id: 'about', label: 'About' }
				].filter((t) => (t.id !== 'integrations' || integrationsEnabled) && (t.id !== 'profile' || authEnabled)) as tab}
					<button
						class="flex-1 min-w-fit px-2.5 py-2.5 rounded-lg border-none cursor-pointer text-center text-xs font-medium transition-all duration-150 {activeTab === tab.id ? 'bg-surface-card-strong text-content' : 'bg-transparent text-content-dim'}"
						onclick={() => selectTab(tab.id)}
					>{tab.label}{#if tab.id === 'about' && updateOut}<span class="update-dot inline" aria-label="Update available"></span>{/if}</button>
				{/each}
				</div>
				<!-- No title bar: on phones the close sits at the tabs' end. -->
				<button class="configure-close" onclick={requestClose} aria-label="Close" title="Close">
					<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>
				</button>
			</div>

			<!-- Tabbed layout: sidebar (desktop) + content -->
			<div class="flex flex-1 min-h-0">
				<!-- Sidebar — hidden on mobile -->
				<div class="w-[160px] shrink-0 px-2.5 pt-3 pb-3 flex flex-col max-md:hidden">
					{#if authEnabled}
						<!-- As in macOS System Settings: the account heads the sidebar,
						     avatar and name, and opens Profile. -->
						<button
							class="flex items-center gap-2.5 w-full px-2 py-2 mb-2 rounded-lg border-none cursor-pointer transition-all duration-150 text-left {activeTab === 'profile' ? 'bg-surface-card-strong' : 'bg-transparent hover:bg-surface-card-hover'}"
							onclick={() => selectTab('profile')}
						>
							{@render avatar('w-8 h-8 text-sm')}
							<span class="min-w-0">
								<span class="block truncate text-sm font-medium text-content">{$prefs.name || 'Signed in'}</span>
								<span class="block truncate text-xs text-content-dim">Profile</span>
							</span>
						</button>
					{/if}
					<div class="flex flex-col gap-0.5">
						{#each [
							{ id: 'appearance', label: 'Appearance', svg: '<circle cx="12" cy="12" r="3"/><path d="M12 1v2m0 18v-2M4.22 4.22l1.42 1.42m12.72 12.72-1.42-1.42M1 12h2m18 0h-2M4.22 19.78l1.42-1.42M18.36 5.64l-1.42 1.42"/>' },
							{ id: 'widgets', label: 'Widgets', svg: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/>' },
							{ id: 'integrations', label: 'Integrations', svg: '<path d="M9 2v6"/><path d="M15 2v6"/><path d="M12 17v5"/><path d="M5 8h14a2 2 0 0 1 2 2v3a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5v-3a2 2 0 0 1 2-2z"/>' }
						].filter((t) => t.id !== 'integrations' || integrationsEnabled) as tab}
							<button
								class="flex items-center gap-2.5 w-full px-3 py-2 rounded-lg border-none cursor-pointer transition-all duration-150 text-left {activeTab === tab.id ? 'bg-surface-card-strong' : 'bg-transparent hover:bg-surface-card-hover'}"
								onclick={() => selectTab(tab.id)}
							>
								<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" class="w-4 h-4 shrink-0 {activeTab === tab.id ? 'text-content' : 'text-content-dim'}">{@html tab.svg}</svg>
								<span class="text-sm font-medium {activeTab === tab.id ? 'text-content' : 'text-content-dim'}">{tab.label}</span>
							</button>
						{/each}
					</div>
					<!-- About sits at the foot of the sidebar, apart from the settings. -->
					<button
						class="mt-auto flex items-center gap-2.5 w-full px-3 py-2 rounded-lg border-none cursor-pointer transition-all duration-150 text-left {activeTab === 'about' ? 'bg-surface-card-strong' : 'bg-transparent hover:bg-surface-card-hover'}"
						onclick={() => selectTab('about')}
					>
						<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" class="w-4 h-4 shrink-0 {activeTab === 'about' ? 'text-content' : 'text-content-dim'}"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/></svg>
						<span class="text-sm font-medium {activeTab === 'about' ? 'text-content' : 'text-content-dim'}">About</span>
						{#if updateOut}<span class="update-dot inline" aria-label="Update available"></span>{/if}
					</button>
				</div>

				<!-- Tab content: the tab's title and the close in a row that stays
				     put (macOS has no title bar either), then the scrolling page. -->
				<div class="flex-1 min-w-0 flex flex-col max-md:border-l-0 border-l border-border-card">
				<div class="max-md:hidden shrink-0 flex items-center justify-between gap-3 pl-5 pr-3 pt-3 pb-2">
					<div class="flex items-center gap-2 min-w-0">
						<span class="text-base font-semibold text-content truncate">{TAB_TITLES[activeTab] ?? ''}</span>
						{#if activeTab === 'integrations'}<span class="text-xs font-medium font-mono px-1.5 py-0.5 rounded-full bg-surface-input text-content-dim border border-border-card">Alpha</span>{/if}
					</div>
					<button class="configure-close" onclick={requestClose} aria-label="Close" title="Close">
					<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>
				</button>
				</div>
				<div class="flex-1 min-h-0 px-5 max-md:px-4 pt-1 max-md:pt-3 pb-4 overflow-y-auto">

				{#if activeTab === 'appearance'}
				<!-- ═══ APPEARANCE TAB ═══ -->

				<!-- Grouped like the widget cards: a heading, then a card of rows,
				     each a label left and its control right. -->
				<div class="profile-heading mt-0!">Look</div>
				<div class="widget-card">
					<div class="widget-setting flush"><UnitPicker key="theme" label="Theme" options={themes} value={theme} onpick={setTheme} inline /></div>
					<div class="widget-setting flush"><UnitPicker key="glass" label="Transparency" hint="How see-through cards and menus are" options={glassLevels} fallback="frosted" inline /></div>
					<div class="widget-setting flush"><UnitPicker key="iconStyle" label="Icon style" hint="Muted also dims the text" options={iconStyles} value={iconStyle} onpick={setIconStyle} inline /></div>
				</div>

				<div class="profile-heading">Layout</div>
				<div class="widget-card">
					<!-- Where the clock, search and apps sit between the corners. -->
					<div class="widget-setting flush"><UnitPicker key="layoutPosition" label="Page position" hint="Where the clock and apps sit" options={layoutPositions} fallback="top" inline /></div>
					{#if siteConfig?.quotes?.enabled}
						<div class="widget-setting flush"><UnitPicker key="quotePosition" label="Daily quote" options={quotePositions} value={quotePositionFor($prefs.quotePosition, siteConfig.quotes.position)} inline /></div>
					{/if}
					<button class="widget-setting flush setting-switch-row" role="switch" aria-checked={openInNewTab} onclick={toggleOpenInNewTab}>
						<span class="text-sm text-content-muted whitespace-nowrap">Open apps in new tab</span>
						{@render switchKnob(openInNewTab)}
					</button>
				</div>

				<div class="profile-heading">Wallpaper</div>
				<!-- Wallpaper — visible in all themes, disabled when not Dynamic -->
				<div class="mb-4 {theme !== 'auto' ? 'opacity-40 pointer-events-none' : ''}">
					<!-- One card: the switches, the picker, then the credit. -->
					<div class="widget-card">
						<button class="widget-setting flush setting-switch-row" role="switch" aria-checked={wallpaperEnabled && theme === 'auto'} aria-label="Wallpaper" onclick={toggleWallpaper}>
							<span class="switch-label text-sm text-content-muted">Photo wallpaper{theme !== 'auto' ? ' (Dynamic theme only)' : ''}</span>
							{@render switchKnob(wallpaperEnabled && theme === 'auto')}
						</button>
						{#if wallpaperEnabled && theme === 'auto'}
							<!-- On is no pick: the server's wallpaper of the day. Off keeps
							     today's photo; picking one below turns it off too. -->
							<button class="widget-setting flush setting-switch-row" role="switch" aria-checked={!wallpaperId} onclick={() => selectWallpaper(wallpaperId ? null : (siteConfig?.wallpapers?.today ?? 1))}>
								<span class="min-w-0">
									<span class="block text-sm text-content-muted whitespace-nowrap">Daily rotation</span>
									<span class="block text-xs text-content-dim mt-0.5">A new photo every day</span>
								</span>
								{@render switchKnob(!wallpaperId)}
							</button>
						{/if}

					{#if wallpaperEnabled && theme === 'auto'}
						<!-- Wallpaper grid — always visible -->
						<div class="p-3 border-t border-border-card">
						<div class="grid grid-cols-3 max-md:grid-cols-2 gap-1.5">
							{#each Array.from({length: WALLPAPERS_PER_PAGE}, (_, i) => wallpaperPage * WALLPAPERS_PER_PAGE + i + 1).filter(id => id <= wallpaperCount) as id}
								<button
									class="relative aspect-video rounded-lg overflow-hidden cursor-pointer border-2 transition-all duration-150 bg-surface-card {wallpaperId == id ? 'border-white/60 shadow-lg' : 'border-transparent hover:border-border-pill'}"
									onclick={() => selectWallpaper(id)}
								>
									<div class="absolute inset-0 shimmer"></div>
									<img
										src={getWallpaperThumbUrl(id, siteConfig?.wallpapers)}
										alt="Wallpaper {id}"
										loading="lazy"
										class="absolute inset-0 w-full h-full object-cover transition-opacity duration-300 opacity-0"
										onload={(e) => e.target.classList.replace('opacity-0', 'opacity-100')}
									/>
									{#if wallpaperId == id}
										<div class="absolute inset-0 bg-white/10 flex items-center justify-center z-10">
											<span class="text-white text-xs font-semibold drop-shadow">✓</span>
										</div>
									{/if}
								</button>
							{/each}
						</div>

						<!-- Pagination -->
						<div class="flex items-center justify-between mt-2 px-1">
							<button
								class="text-xs text-content-dim bg-transparent border-none cursor-pointer hover:text-content transition-colors font-mono disabled:opacity-30 disabled:cursor-not-allowed"
								disabled={wallpaperPage === 0}
								onclick={() => wallpaperPage--}
							>← Prev</button>
							<span class="text-xs text-content-dim font-mono">{wallpaperPage + 1} / {totalPages}</span>
							<button
								class="text-xs text-content-dim bg-transparent border-none cursor-pointer hover:text-content transition-colors font-mono disabled:opacity-30 disabled:cursor-not-allowed"
								disabled={wallpaperPage >= totalPages - 1}
								onclick={() => wallpaperPage++}
							>Next →</button>
						</div>
						</div>

						<!-- The photographer's credit at the foot of the page; on unless
						     switched off. A detail of the photo, so it sits under the
						     picker. -->
						{@const creditOn = $prefs.wallpaperCredit !== false}
						<button class="widget-setting flush setting-switch-row" role="switch" aria-checked={creditOn} aria-label="Show photo credit" onclick={() => prefs.update((p) => ({ ...p, wallpaperCredit: !creditOn }))}>
							<span class="text-sm text-content-muted whitespace-nowrap">Show photo credit</span>
							{@render switchKnob(creditOn)}
						</button>
					{/if}
					</div>
				</div>

				<!-- Resets only what this tab sets; Profile resets everything. -->
				<div class="flex items-center justify-between gap-4 mt-6 pt-4 border-t border-border-card">
					<span class="text-xs text-content-dim">Theme, wallpaper, icons, position and which apps show. Bookmarks and the layout stay.</span>
					{#if resetUndo}
						<button class="shrink-0 bg-transparent border-none cursor-pointer p-0 text-sm font-medium text-content font-mono underline underline-offset-4" onclick={undoResetDefaults}>Undo reset</button>
					{:else}
						<button class="shrink-0 bg-transparent border-none cursor-pointer p-0 text-sm font-medium text-content-muted font-mono whitespace-nowrap hover:text-content transition-colors" onclick={resetDefaults}>Reset appearance</button>
					{/if}
				</div>

				{:else if activeTab === 'widgets'}
				<!-- ═══ WIDGETS TAB ═══ -->
				<div class="mb-4">
					<div class="text-xs text-content-dim">Turn parts of your page on or off. To add or move apps, use Edit on the dashboard.</div>
				</div>
				{@const widgets = [
					{ id: 'clock', name: 'Clock', desc: 'Time and date, top of page', icon: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2', fixed: true,
						settings: [{ key: 'timeFormat', label: 'Time format', options: TIME_FORMATS, fallback: DEFAULT_TIME_FORMAT }, { key: 'greeting', label: 'Greeting text', switch: true }] },
					{ id: 'weather', name: 'Weather', desc: 'Conditions where you are', icon: 'M12 3v2M12 19v2M5.6 5.6 7 7M17 17l1.4 1.4M3 12h2M19 12h2M5.6 18.4 7 17M17 7l1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
						settings: [{ key: 'tempUnit', label: 'Temperature', options: TEMP_UNITS, fallback: DEFAULT_TEMP_UNIT }] },
					{ id: 'search', name: 'Search', desc: 'Apps and files, mid-page', icon: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
						settings: [
							{ key: 'searchOnFocus', label: 'On focus', options: SEARCH_ON_FOCUS, fallback: searchOnFocus(undefined, siteConfig?.search?.on_focus) },
							{ key: 'searchTransparency', label: 'Transparency', options: SEARCH_TRANSPARENCY, fallback: searchTransparency(undefined, siteConfig?.search?.transparency) },
							{ key: 'searchHints', label: 'Hints', options: SEARCH_HINTS, fallback: searchHints(undefined, siteConfig?.search?.hints) }
						] },
					...(siteConfig?.health?.enabled ? [{ id: 'health', name: 'App status', desc: 'A dot on tiles whose app is down or slow', icon: 'M3 12h4l3-8 4 16 3-8h4', on: healthDots, toggle: toggleHealthDots }] : [])
				]}
				{#snippet cardHead(icon, name, desc)}
					<span class="w-8 h-8 rounded-lg bg-surface-input border border-border-card flex items-center justify-center shrink-0 text-content-muted">{@render icon()}</span>
					<div class="flex-1 min-w-0">
						<div class="text-sm text-content font-medium">{name}</div>
						<div class="text-xs text-content-dim truncate" title={desc}>{desc}</div>
					</div>
				{/snippet}
				<!-- One card per widget: the same head on every card, and each
				     setting it has as a row of the same height below. -->
				<div class="flex flex-col gap-2">
					{#each widgets as widget}
						{@const on = widget.fixed || (widget.toggle ? widget.on : enabledWidgets.has(widget.id))}
						{#snippet icon()}
							<svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={widget.icon} /></svg>
						{/snippet}
						<div class="widget-card">
							{#if widget.fixed}
								<div class="widget-head">{@render cardHead(icon, widget.name, widget.desc)}</div>
							{:else}
								<button class="widget-head" role="switch" aria-checked={on} onclick={() => (widget.toggle ? widget.toggle() : toggleWidget(widget.id))}>
									{@render cardHead(icon, widget.name, widget.desc)}
									{@render switchKnob(on)}
								</button>
							{/if}
							{#if widget.settings && on}
								{#each widget.settings as setting}
									{#if setting.switch}
										<!-- An on/off setting, laid out like UnitPicker's inline row;
										     on unless switched off. -->
										{@const sOn = $prefs[setting.key] !== false}
										<button class="widget-setting setting-switch-row" role="switch" aria-checked={sOn} onclick={() => prefs.update((p) => ({ ...p, [setting.key]: !sOn }))}>
											<span class="text-sm text-content-muted whitespace-nowrap">{setting.label}</span>
											{@render switchKnob(sOn)}
										</button>
									{:else}
										<div class="widget-setting"><UnitPicker {...setting} inline /></div>
									{/if}
								{/each}
							{/if}
						</div>
					{/each}
					{#each integrationWidgets as it (it.id)}
						{@const on = widgetPending[it.id] ?? it.userState.surfaces?.widgets === true}
						{#snippet icon()}
							<AppIcon icon={resolveIcon(it.icon)} name={it.name} size="w-4 h-4" iconStyle="white" />
						{/snippet}
						<div class="widget-card">
							<button class="widget-head" role="switch" aria-checked={on} aria-busy={it.id in widgetPending} onclick={() => toggleIntegrationWidgets(it)}>
								{@render cardHead(icon, it.name, it.widgets.map((w) => w.label).join(', '))}
								{@render switchKnob(on)}
							</button>
						</div>
					{/each}
				</div>
				{#if widgetSaveError}
					<div class="px-2 pt-2 text-xs text-warn">{widgetSaveError}</div>
				{/if}

				{:else if activeTab === 'integrations'}
				<!-- ═══ INTEGRATIONS TAB ═══ -->
				<IntegrationsPanel {iconStyle} expand={expandId ?? integration} />

				{:else if activeTab === 'profile'}
				<!-- ═══ PROFILE TAB ═══ -->
				<!-- Laid out like macOS's account page: the person centred on top
				     with Log out under them, then grouped rows. -->
				<div class="flex flex-col items-center text-center pt-2 pb-6">
					{@render avatar('w-16 h-16 text-2xl')}
					<div class="mt-3 text-lg font-semibold text-content">{$prefs.name || 'Signed in'}</div>
					{#if $prefs.username && $prefs.username !== $prefs.name}<div class="text-sm text-content-dim">{$prefs.username}</div>{/if}
					{#if memberSince}<div class="mt-1 text-xs text-content-dim">Member since {memberSince}</div>{/if}
					<!-- Red text, no box: the one action here that leaves Holm. -->
					<button class="mt-3 bg-transparent border-none rounded-sm px-0 py-1 text-sm font-medium text-warn font-mono whitespace-nowrap cursor-pointer hover:underline underline-offset-4" onclick={logOut}>Log out</button>
				</div>
				{#if passwordChangeUrl}
					<div class="widget-card">
						<a href={passwordChangeUrl} target="_blank" rel="noopener noreferrer" class="profile-row">
							<span class="w-7 h-7 rounded-md bg-surface-input border border-border-card flex items-center justify-center shrink-0 text-content-muted">
								<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
							</span>
							<span class="flex-1 text-sm text-content">Change password</span>
							<svg class="w-4 h-4 text-content-dim" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8"/></svg>
						</a>
					</div>
				{/if}
				{#if connectedIntegrations.length}
					<div class="profile-heading">{connectedIntegrations.length} connected {connectedIntegrations.length === 1 ? 'account' : 'accounts'}</div>
					<div class="widget-card">
						{#each connectedIntegrations as it (it.id)}
							<button class="profile-row w-full bg-transparent border-none cursor-pointer text-left font-mono" onclick={() => manageIntegration(it.id)}>
								<!-- The app's icon as on the dashboard and in Integrations: the chosen icon style. -->
								<AppIcon icon={resolveIcon(it.icon)} name={it.name} size="w-4 h-4" wrapSize="w-7 h-7" {iconStyle} wrap />
								<span class="flex-1 min-w-0">
									<span class="block truncate text-sm text-content">{it.name}</span>
									{#if it.userState?.config?.userName}<span class="block truncate text-xs text-content-dim">{it.userState.config.userName}</span>{/if}
								</span>
								<span class="text-xs text-content-muted">Manage</span>
								<svg class="w-4 h-4 text-content-dim" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>
							</button>
						{/each}
					</div>
				{/if}
				<div class="profile-heading">Settings</div>
				<div class="widget-card">
					<div class="profile-row">
						<span class="w-7 h-7 rounded-md bg-surface-input border border-border-card flex items-center justify-center shrink-0 text-content-muted">
							<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 0 1-15.5 6.2M3 12a9 9 0 0 1 15.5-6.2"/><path d="M18 2v4h-4M6 22v-4h4"/></svg>
						</span>
						<span class="flex-1 min-w-0">
							<span class="block text-sm text-content">Synced to your account</span>
							<span class="block text-xs text-content-dim">Your layout and settings follow you to every device.</span>
						</span>
					</div>
					<div class="profile-row border-t border-border-card">
						{#if confirmingReset}
							<span class="flex-1 text-sm text-content">Reset all your settings to the defaults?</span>
							<button class="bg-transparent border-none px-1 py-1 text-sm text-content-muted font-mono cursor-pointer hover:text-content" onclick={() => (confirmingReset = false)}>Cancel</button>
							<button class="bg-transparent border-none px-1 py-1 text-sm font-medium text-warn font-mono whitespace-nowrap cursor-pointer hover:underline underline-offset-4" onclick={resetAccountSettings}>Reset</button>
						{:else}
							<span class="w-7 h-7 rounded-md bg-surface-input border border-border-card flex items-center justify-center shrink-0 text-content-muted">
								<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>
							</span>
							<span class="flex-1 min-w-0">
								<span class="block text-sm text-content">Reset my settings</span>
								<span class="block text-xs text-content-dim">Apps, layout, look and widgets back to the defaults.</span>
							</span>
							<button class="bg-transparent border-none px-1 py-1 text-sm font-medium text-warn font-mono whitespace-nowrap cursor-pointer hover:underline underline-offset-4" onclick={() => (confirmingReset = true)}>Reset…</button>
						{/if}
					</div>
				</div>

				{:else if activeTab === 'about'}
				<!-- ═══ ABOUT TAB ═══ -->
				<div class="flex flex-col items-center text-center pt-2 pb-6">
					<svg class="w-12 h-12 text-content" viewBox="4 4 24 24" aria-hidden="true"><circle cx="16" cy="16" r="9" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="16" cy="16" r="3" fill="currentColor"/></svg>
					<div class="mt-3 text-lg font-semibold text-content">Holm</div>
					{#if version}<div class="text-sm text-content-dim tabular-nums">Version {version}</div>{/if}
					{#if update}
						<a class="mt-3 text-sm font-medium text-content no-underline hover:underline underline-offset-4" href={update.url} target="_blank" rel="noopener noreferrer">Version {update.latest} is available</a>
					{/if}
				</div>
				<div class="widget-card">
					{#each [
						...(changelog?.enabled === false ? [{ href: CHANGELOG_URL, label: 'Changelog', svg: '<path d="M14 3v4a1 1 0 0 0 1 1h4"/><path d="M17 21H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2z"/><path d="M9 13h6M9 17h4"/>' }] : []),
						{ href: REPO_URL, label: 'Source code on GitHub', svg: '<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>' }
					] as row}
						<a href={row.href} target="_blank" rel="noopener noreferrer" class="profile-row">
							<span class="w-7 h-7 rounded-md bg-surface-input border border-border-card flex items-center justify-center shrink-0 text-content-muted">
								<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{@html row.svg}</svg>
							</span>
							<span class="flex-1 text-sm text-content">{row.label}</span>
							<svg class="w-4 h-4 text-content-dim" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8"/></svg>
						</a>
					{/each}
				</div>
				{#if changelog?.releases?.length || changelog?.newer?.length}
					<!-- The changelog in place: one row per release, the newest open. -->
					<div class="profile-heading">Changelog</div>
					<div class="widget-card">
						{#each releaseRows as r, i (r.version)}
							<details class="release" open={i === 0}>
								<summary class="profile-row cursor-pointer">
									<span class="flex-1 flex items-center gap-2 text-sm text-content tabular-nums">
										Version {r.version}
										{#if r.version === version}<span class="release-tag">Current</span>{/if}
									</span>
									{#if r.date}<span class="text-xs text-content-dim">{r.date}</span>{/if}
									{#if r.html}<svg class="release-chevron w-4 h-4 text-content-dim" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>{/if}
								</summary>
								{#if r.html}<div class="release-notes">{@html r.html}</div>{/if}
							</details>
						{/each}
					</div>
				{:else if changelog?.loading}
					<div class="mt-4 text-xs text-content-dim text-center">Loading the changelog…</div>
				{/if}

				{/if}
				</div>
				</div>
			</div>

		</div>
	</div>
{/if}

<style>
	.widget-card {
		border: 1px solid var(--glass-border);
		border-radius: var(--radius-md);
		background: var(--input-bg);
		overflow: hidden;
	}
	.widget-head {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		width: 100%;
		min-height: 3.5rem;
		padding: 0.6rem 0.75rem;
		background: transparent;
		border: none;
		text-align: left;
		font-family: var(--font-mono);
	}
	button.widget-head { cursor: pointer; transition: background 0.15s; }
	button.widget-head:hover { background: var(--input-bg); }
	button.widget-head:focus-visible { outline: 2px solid var(--text-muted); outline-offset: -2px; border-radius: var(--radius-md); }
	.widget-setting {
		display: flex;
		align-items: center;
		min-height: 2.75rem;
		padding: 0.4rem 0.75rem 0.4rem 3.5rem;
		border-top: 1px solid var(--glass-border);
	}
	.widget-setting + .widget-setting { border-top: none; }
	/* A card that is only settings rows: no head above them to indent under
	   or to divide from. */
	.widget-setting.flush { padding-left: 0.75rem; }
	.widget-card > .widget-setting.flush:first-child { border-top: none; }
	/* A Profile row, macOS style: icon tile, label, and a trailing mark. */
	.profile-row { display: flex; align-items: center; gap: 0.75rem; padding: 0.6rem 0.75rem; text-decoration: none; transition: background 0.15s; }
	a.profile-row:hover, button.profile-row:hover, summary.profile-row:hover { background: var(--input-bg); }
	.profile-heading { margin: 1.25rem 0 0.5rem; padding-left: 0.25rem; font-size: var(--text-xs); font-weight: 500; color: var(--color-content-dim); }
	.profile-row:focus-visible { outline: 2px solid var(--text-muted); outline-offset: -2px; border-radius: var(--radius-md); }
	/* About's changelog: a release per row; the notes as in What's new. */
	.release + .release { border-top: 1px solid var(--glass-border); }
	.release-tag { padding: 0.0625rem 0.375rem; border-radius: 9999px; border: 1px solid var(--glass-border); background: var(--input-bg); font-size: var(--text-xs); font-weight: 500; color: var(--color-content); }
	.release summary { list-style: none; }
	.release summary::-webkit-details-marker { display: none; }
	.release-chevron { transition: transform 0.15s; }
	.release[open] .release-chevron { transform: rotate(90deg); }
	.release-notes { padding: 0 0.75rem 0.75rem; font-size: var(--text-sm); line-height: 1.6; color: var(--color-content-muted); }
	.release-notes :global(ul) { padding-left: 1.1rem; margin: 0.25rem 0; list-style: disc; }
	.release-notes :global(li) { margin-bottom: 0.4rem; }
	.release-notes :global(li::marker) { color: var(--color-content-dim); }
	.release-notes :global(p) { margin: 0.5rem 0; }
	.release-notes :global(strong) { color: var(--color-content); font-weight: 600; }
	.release-notes :global(code) { font-size: var(--text-xs); }
	.release-notes :global(a) { color: var(--color-content-muted); text-decoration: underline; }
	/* The close: a bare icon with the corner buttons' hover box. */
	.configure-close { display: flex; align-items: center; justify-content: center; width: 2rem; height: 2rem; flex-shrink: 0; margin-left: auto; padding: 0; border: 1px solid transparent; border-radius: var(--radius-md); background: transparent; color: var(--color-content-muted); cursor: pointer; transition: background 0.15s, border-color 0.15s, color 0.15s; }
	.configure-close:hover { background: var(--input-bg); border-color: var(--glass-border); color: var(--color-content); }
	.configure-close:focus-visible { outline: 2px solid var(--text-muted); outline-offset: 2px; }
	.configure-close svg { width: 1.1rem; height: 1.1rem; }
		/* An on/off row: the label left, the switch right. */
	.setting-switch-row { justify-content: space-between; gap: 0.75rem; width: 100%; background: transparent; border-left: none; border-right: none; border-bottom: none; cursor: pointer; text-align: left; font: inherit; }
	.widget-setting.setting-switch-row > :global(*) { flex: none; }
	/* The one label long enough to meet its switch on a narrow phone wraps instead. */
	.widget-setting.setting-switch-row > .switch-label { flex: 0 1 auto; min-width: 0; }
	.widget-setting > :global(*) { flex: 1; min-width: 0; }
	@media (max-width: 767px) {
		.widget-setting { padding-left: 0.75rem; }
	}
</style>
