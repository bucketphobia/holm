<script>
	import { prefs } from '$lib/stores/prefs.js';
	import { quotePositionFor } from '$lib/quotePosition.js';
	import Header from '$lib/components/Header.svelte';
	import WidgetGrid from '$lib/components/WidgetGrid.svelte';

	import Footer from '$lib/components/Footer.svelte';
	import PrivacyTerms from '$lib/components/PrivacyTerms.svelte';
	import OnboardingModal from '$lib/components/OnboardingModal.svelte';
	import SettingsButton from '$lib/components/SettingsButton.svelte';
	import InstallPrompt from '$lib/components/InstallPrompt.svelte';
	import MiniPlayer from '$lib/components/MiniPlayer.svelte';
	import Reminders from '$lib/components/Reminders.svelte';
	import CornerStack from '$lib/components/CornerStack.svelte';
	import Changelog from '$lib/components/Changelog.svelte';
	import WallpaperBackground from '$lib/components/WallpaperBackground.svelte';
	import DailyQuote from '$lib/components/DailyQuote.svelte';

	import DynamicFavicon from '$lib/components/DynamicFavicon.svelte';
	import InlineTip from '$lib/components/InlineTip.svelte';
	import ManageApps from '$lib/components/ManageApps.svelte';
	import PasswordChangePrompt from '$lib/components/PasswordChangePrompt.svelte';

	import { browser } from '$app/environment';
	import { get } from 'svelte/store';

	let { data } = $props();
	let privacyOpen = $state(false);
	let onboarded = $state(false);
	let guideApp = $state(null);
	let menuOpen = $state(false);
	let manageAppsOpen = $state(false);
	// Set when a search section's Configure opens it on that app's card.
	let manageAppsIntegration = $state(null);
	function openConfigure(integrationId = null) {
		manageAppsIntegration = integrationId;
		manageAppsOpen = true;
	}
	let editMode = $state(false);

	import { buildAppsFromConfig } from '$lib/apps.js';
	import { getContext } from 'svelte';

	const siteConfig = getContext('config');
	const authEnabled = siteConfig?.auth?.enabled ?? false;
	const customizationEnabled = siteConfig?.customization?.enabled ?? false;
	const onboardingEnabled = siteConfig?.onboarding?.enabled ?? false;
	const wallpapersEnabled = siteConfig?.wallpapers?.enabled ?? false;
	const weatherConfigEnabled = siteConfig?.weather?.enabled ?? false;
	const tipsEnabled = siteConfig?.tips?.enabled ?? false;
	const privacyEnabled = siteConfig?.privacy?.enabled ?? false;
	const footerEnabled = siteConfig?.branding?.show_footer !== false;
	// The built-in set credits each photo's photographer. The list loads on
	// its own, only for that set, so it stays out of the page's first bundle.
	let wallpaperSet = $state(null);
	if (browser && siteConfig?.wallpapers?.builtin) {
		import('$lib/wallpaperSet.js').then((m) => (wallpaperSet = m.WALLPAPERS));
	}
	function creditFor(set, wallpaperId, w) {
		if (!set) return null;
		const id = Number(wallpaperId);
		const photo = set[(Number.isInteger(id) && id >= 1 && id <= set.length ? id : w?.today) - 1];
		if (!photo) return null;
		const [, author, slug] = photo;
		return { text: `Photo by ${author} on Unsplash`, href: slug ? `https://unsplash.com/photos/${slug}` : 'https://unsplash.com' };
	}

	const searchConfigEnabled = siteConfig?.search?.enabled ?? false;

	// Widget visibility: config enables feature, user prefs toggle per-user
	const userWidgets = $derived(new Set($prefs.enabledWidgets || ['weather', 'search']));
	const weatherEnabled = $derived(weatherConfigEnabled && userWidgets.has('weather'));
	const searchEnabled = $derived(searchConfigEnabled && userWidgets.has('search'));

	const { apps: allApps, setupGuides } = buildAppsFromConfig(siteConfig?.apps);
	const tipApps = Object.fromEntries(
		allApps.filter(app => setupGuides[app.name]).map(app => [app.name, app])
	);

	const loggedIn = !!(data.authName);
	// No auth = always show dashboard (no login gate)
	const showDashboard = !authEnabled || loggedIn;

	// Dev mode: reset onboarding on every fresh load (no ?user param)
	if (browser && data.devMode && !loggedIn) {
		prefs.reset();
	}

	// Signed in: prefs come from the server with the page data, so this is
	// synchronous and the server-rendered dashboard stays on screen through
	// hydration. With auth off there is no account, so prefs stay local.
	if (browser && loggedIn) {
		if (data.prefs) {
			prefs.applyServerPrefs(data.prefs, { name: data.authName, username: data.authUsername });
		} else {
			prefs.update((p) => ({ ...p, name: data.authName, username: data.authUsername, firstLoginAt: p.firstLoginAt || new Date().toISOString() }));
		}
	}

	// Also decided at top level (not only in the effect) so the server render
	// doesn't include the onboarding modal for users who already finished it.
	if (!onboardingEnabled || !authEnabled || data.prefs?.onboarded) onboarded = true;
	$effect(() => {
		if ($prefs.onboarded) onboarded = true;
	});

	// First-login screens show one at a time: onboarding (with its password
	// slide, if listed), then the password gate for anyone who still needs it,
	// then the install bar. Mirrors PasswordChangePrompt's own `blocked` check.
	const passwordGate = $derived(
		authEnabled &&
		onboarded &&
		!!siteConfig?.onboarding?.slides?.some((s) => s.type === 'password') &&
		!!siteConfig?.auth?.password_change_url &&
		!$prefs.passwordVerified &&
		!!$prefs.firstLoginAt
	);

	// Apply theme class to body
	// The prefs store is a module singleton and stays empty on the server, so
	// the server render reads this request's prefs from page data instead;
	// otherwise SSR picks the default theme and today's wallpaper, and the
	// browser downloads the wrong background before hydration swaps it.
	const viewPrefs = $derived(browser ? $prefs : data.prefs || {});
	const theme = $derived(viewPrefs.theme || 'auto');
	const wallpaperShown = $derived(wallpapersEnabled && theme === 'auto' && viewPrefs.wallpaperEnabled !== false);
	const wallpaperCredit = $derived(creditFor(wallpaperSet, viewPrefs.wallpaperId, siteConfig?.wallpapers));
	// Off when config.yml's quotes: is; else the user's pick, else the admin's.
	const quotePosition = $derived(siteConfig?.quotes?.enabled ? quotePositionFor(viewPrefs.quotePosition, siteConfig.quotes.position) : 'off');
	$effect(() => {
		if (!browser) return;
		document.body.classList.remove('theme-light', 'theme-dark');
		if (theme === 'light') document.body.classList.add('theme-light');
		else if (theme === 'dark') document.body.classList.add('theme-dark');
	});
	$effect(() => {
		if (!browser) return;
		document.documentElement.dataset.glass = viewPrefs.glass || 'frosted';
	});


	// Weather shows only for a location the user chose from the weather
	// menu in the header. When that choice is "my device", keep it
	// current: refresh on load and whenever the browser permission flips to
	// granted, and drop the coordinates if the permission is revoked so the
	// widget hides instead of showing a stale place. Manually chosen places
	// are never overwritten.
	const followDevice = $derived(
		weatherEnabled && !!($prefs.lat && $prefs.lon) && $prefs.locationSource !== 'manual'
	);
	$effect(() => {
		if (!browser || !followDevice) return;
		let permStatus = null;
		let cancelled = false;

		function fetchAndStore() {
			navigator.geolocation?.getCurrentPosition(
				(pos) => {
					if (cancelled) return;
					const cur = get(prefs);
					if (Math.abs(pos.coords.latitude - cur.lat) > 0.01 || Math.abs(pos.coords.longitude - cur.lon) > 0.01) {
						prefs.update((p) => ({
							...p,
							lat: pos.coords.latitude,
							lon: pos.coords.longitude,
							locationSource: 'device'
						}));
					}
				},
				() => {}
			);
		}

		function forgetLocation() {
			prefs.update((p) => ({ ...p, lat: null, lon: null, locationSource: null, locationName: null }));
		}

		function onPermState(state) {
			if (state === 'granted') fetchAndStore();
			else if (state === 'denied') forgetLocation();
		}
		const onPermChange = () => onPermState(permStatus?.state);

		if (navigator.permissions?.query) {
			navigator.permissions
				.query({ name: 'geolocation' })
				.then((status) => {
					if (cancelled) return;
					permStatus = status;
					onPermState(status.state);
					status.addEventListener('change', onPermChange);
				})
				.catch(fetchAndStore);
		} else {
			fetchAndStore();
		}

		return () => {
			cancelled = true;
			permStatus?.removeEventListener('change', onPermChange);
		};
	});

	function onOnboardingComplete() {
		onboarded = true;
	}
</script>

{#if authEnabled && !loggedIn}
	<!-- Login screen (only when auth is enabled) -->
	<OnboardingModal oncomplete={onOnboardingComplete} authName={data.authName} authUsername={data.authUsername} devMode={data.devMode} />
{:else if showDashboard}
	<!-- Password change gate (only when auth + password_change_url configured) -->
	{#if authEnabled}
		<PasswordChangePrompt ready={onboarded} />
	{/if}
	<!-- Dashboard -->
	{#if wallpaperShown}
		<WallpaperBackground wallpaperId={viewPrefs.wallpaperId || null} />
	{/if}
<DynamicFavicon />
	<!-- Full width, so the corner row and the footer sit on the screen's
	     corners at one inset. The clock sits at the top (from the header),
	     with the search bar and the apps under it (from the launcher). -->
	<div class="w-full min-h-dvh flex flex-col px-6 pt-[calc(1.5rem+env(safe-area-inset-top,0px))] pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] max-md:px-4 max-md:pt-[calc(1rem+env(safe-area-inset-top,0px))] max-md:pb-[calc(1rem+env(safe-area-inset-bottom,0px))] {viewPrefs.iconStyle === 'grayed' ? 'grayed-widgets' : ''} {wallpaperShown ? 'wallpaper-active' : ''} position-{viewPrefs.layoutPosition || 'top'}">
		<Header lat={$prefs.lat} lon={$prefs.lon} placeName={$prefs.locationSource === 'manual' ? $prefs.locationName : ''} locationSource={$prefs.locationSource} showWeather={weatherEnabled} showQuote={quotePosition === 'top'}>
			{#snippet actions()}
				<SettingsButton bind:open={menuOpen} onmanageapps={customizationEnabled ? () => openConfigure() : null} showAuth={authEnabled} />
			{/snippet}
		</Header>
		<!-- Backwards fill only: a fade held at its end keeps the host a backdrop
		     root, and the palette's blur then stops at it (the clock showed through).
		     Its width and side padding are the old page column's, so the app
		     grid's cells keep their size. -->
		<div class="launcher-host w-full max-w-[1152px] mx-auto px-10 max-lg:px-6 max-md:px-1 max-xs:px-0 animate-fade-in-up [animation-fill-mode:backwards] [animation-delay:75ms] relative z-20">
			<WidgetGrid bind:guideApp bind:editMode {searchEnabled} {customizationEnabled} onSettingsOpen={openConfigure} />
		</div>
		<!-- Inline help tips disabled for now — revisit once the palette
		     layout is settled and we decide where tips fit in. -->
		{#if false && tipsEnabled}
			<div class="opacity-0 animate-fade-in [animation-fill-mode:both] [animation-delay:250ms]">
				<InlineTip onsetup={(appName) => { guideApp = tipApps[appName] || null; }} />
			</div>
		{/if}
		<div class="page-end-space flex-1"></div>
		{#if quotePosition === 'bottom'}
			<!-- In the page's flow above the footer, so it never covers the
			     search bar, the apps or the photo's credit. -->
			<div class="quote-bottom flex justify-center pt-6">
				<DailyQuote />
			</div>
		{/if}
		{#if footerEnabled || customizationEnabled || (wallpaperShown && wallpaperCredit)}
			<div class="opacity-0 animate-fade-in [animation-fill-mode:both] [animation-delay:300ms]">
				<Footer
					brand={footerEnabled}
					onOpenPrivacy={footerEnabled && privacyEnabled ? () => privacyOpen = true : null}
					credit={wallpaperShown && viewPrefs.wallpaperCredit !== false ? wallpaperCredit : null}
					onEdit={customizationEnabled && !editMode ? () => (editMode = true) : null}
				/>
			</div>
		{/if}
	</div>
	{#if privacyEnabled}
		<PrivacyTerms bind:open={privacyOpen} standalone />
	{/if}
	{#if customizationEnabled}
		<ManageApps bind:open={manageAppsOpen} integration={manageAppsIntegration} />
	{/if}
	<InstallPrompt devMode={data.devMode} ready={onboarded && !passwordGate} />
	<CornerStack>
		<Reminders />
	</CornerStack>
	<MiniPlayer />
	<Changelog ready={onboarded && !passwordGate} />

	<!-- Post-login onboarding (only when auth + onboarding enabled) -->
	{#if authEnabled && onboardingEnabled && !onboarded}
		<OnboardingModal oncomplete={onOnboardingComplete} authName={data.authName} authUsername={data.authUsername} devMode={data.devMode} />
	{/if}
{/if}
