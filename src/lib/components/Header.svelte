<script>
	import { onMount } from 'svelte';
	import { browser } from '$app/environment';
	import Weather from './Weather.svelte';
	import { DAYS, MONTHS } from '$lib/constants.js';
	import { fetchWeather, reverseGeocode } from '$lib/weather.js';
	import { prefs } from '$lib/stores/prefs.js';
	import { clockParts, TIME_FORMATS, DEFAULT_TIME_FORMAT } from '$lib/units.js';
	import UnitPicker from './UnitPicker.svelte';
	import { getGreeting } from '$lib/greetings.js';
	// lat/lon are the user's chosen location (device or a searched place);
	// without one, the weather pill offers to set it. placeName is set for a
	// searched place, which needs no reverse lookup.
	let { lat, lon, placeName = '', locationSource = null, showWeather = true, actions = null, photoLocation = null } = $props();

	let weatherData = $state(null);
	let weatherLoaded = $state(false);
	let locationName = $state('');
	let now = $state(new Date());

	const clock = $derived(clockParts(now, $prefs.timeFormat));

	// The clock opens a small menu for its time format.
	let clockOpen = $state(false);
	let clockEl = $state();
	$effect(() => {
		if (!clockOpen) return;
		const onDown = (e) => { if (!clockEl?.contains(e.target)) clockOpen = false; };
		const onKey = (e) => {
			if (e.key !== 'Escape') return;
			clockOpen = false;
			clockEl?.querySelector('button')?.focus();
		};
		document.addEventListener('pointerdown', onDown);
		document.addEventListener('keydown', onKey);
		return () => {
			document.removeEventListener('pointerdown', onDown);
			document.removeEventListener('keydown', onKey);
		};
	});

	// The clock menu's info row: the zone's name, and its offset under it.
	const zonePart = (style) => browser ? new Intl.DateTimeFormat(undefined, { timeZoneName: style }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value || '' : '';
	const zoneName = zonePart('long');
	const zoneOffset = zonePart('longOffset');

	function formatDate() {
		const d = now;
		return `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
	}

	$effect(() => {
		weatherData = null;
		weatherLoaded = false;
		locationName = '';
		if (!browser || !showWeather || !(lat && lon)) return;
		let stale = false;
		if (placeName) locationName = placeName;
		else reverseGeocode(lat, lon).then((n) => { if (!stale) locationName = n; });
		fetchWeather(lat, lon).then((d) => { if (!stale) { weatherData = d; weatherLoaded = true; } });
		return () => { stale = true; };
	});

	onMount(() => {
		const timer = setInterval(() => { now = new Date(); }, 60000);
		return () => clearInterval(timer);
	});
</script>

<!-- Two parts in the page's column: a corner row on the page's inset
     (where the wallpaper was taken on the left, the page's actions, Settings,
     on the right), and the hero below it:
     the weather and the date, the clock and a greeting, centred. Both sit above the search bar (z-30), so their menus drop
     down over it; fill mode backwards, not both, or the held fade keeps
     them backdrop roots and the weather menu's glass stops blurring the
     bar. -->
<div class="dashboard-header corner-row relative z-30 animate-fade-in [animation-fill-mode:backwards] flex items-center gap-3 text-sm max-md:text-xs font-medium font-mono">
	{#if photoLocation}
		<p class="photo-location m-0 flex items-center gap-1 min-w-0 font-normal text-content-dim" title={photoLocation}>
			<svg class="header-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/></svg>
			<span class="sr-only">Photo location:</span>
			<span class="truncate">{photoLocation}</span>
		</p>
	{/if}
	<div class="flex items-center gap-4 shrink-0 ml-auto">
		{#if actions}{@render actions()}{/if}
	</div>
</div>
<div class="hero-top-space shrink-0 h-4 md:h-8 lg:h-10" aria-hidden="true"></div>
<!-- On Tailwind's type and spacing scales: the date, then
     the clock large and semibold under it. -->
<div class="dashboard-header hero-clock relative z-30 animate-fade-in [animation-fill-mode:backwards] flex flex-col items-center text-center font-mono">
	<!-- The weather leads the date, in its size: one line above the clock. -->
	<div class="mb-2 flex items-center justify-center gap-3 text-base md:text-lg font-medium text-content">
		{#if showWeather}<Weather {weatherData} {weatherLoaded} {locationName} hasLocation={!!(lat && lon)} source={locationSource === 'manual' ? 'manual' : 'device'} /><span class="text-content-muted" aria-hidden="true">&middot;</span>{/if}
		<p class="m-0 tabular-nums">{formatDate()}</p>
	</div>
	<div class="relative" bind:this={clockEl}>
		<button
			type="button"
			class="group header-trigger hero-clock-trigger items-baseline {clock.dayPeriod ? 'has-period' : ''} bg-transparent cursor-pointer font-mono"
			aria-haspopup="dialog"
			aria-expanded={clockOpen}
			onclick={() => (clockOpen = !clockOpen)}
		>
			<!-- A text colon sits at x-height, low against the digits; raised
			     0.1em it centres on the cap height in common sans fonts. AM/PM
			     hangs off the digits' right edge from a zero-width box, so the
			     digits alone are centred and AM/PM shares their baseline. -->
			<span class="text-8xl md:text-9xl font-semibold leading-none tracking-tight tabular-nums text-content">{clock.time.split(':')[0]}<span class="relative -top-[0.1em]">:</span>{clock.time.split(':')[1]}{#if clock.dayPeriod}<span class="inline-block w-0 whitespace-nowrap"><span class="ml-2 text-lg md:text-xl font-medium tracking-normal text-content-muted">{clock.dayPeriod}</span></span>{/if}</span>
		</button>
		{#if clockOpen}
			<div
				class="absolute left-1/2 -translate-x-1/2 top-full mt-2 z-[70] w-[18rem] max-w-[calc(100vw-2rem)] glass-card menu-surface rounded-xl shadow-lift animate-menu-up text-sm font-mono text-content text-left overflow-hidden"
				role="dialog"
				aria-label="Date and time"
			>
				<!-- Laid out like the weather menu: an info row, then the setting. -->
				<div class="flex items-start gap-2.5 px-4 py-3">
					<svg class="w-4 h-4 shrink-0 mt-0.5 text-content-muted" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
					<div class="min-w-0">
						<div class="truncate">{zoneName}</div>
						<div class="text-xs text-content-dim truncate tabular-nums">{zoneOffset}</div>
					</div>
				</div>
				<div class="px-4 pt-2.5 pb-3 border-t border-border-card">
					<UnitPicker key="timeFormat" label="Time format" options={TIME_FORMATS} fallback={DEFAULT_TIME_FORMAT} compact />
				</div>
			</div>
		{/if}
	</div>
	{#if $prefs.greeting !== false}
		<p class="mt-4 text-sm md:text-base font-medium text-content">{getGreeting($prefs.name, weatherData?.code, weatherData?.temp)}</p>
	{/if}
</div>

<style>
	/* The footer credit's size. */
	.photo-location { font-size: 0.6875rem; }
	/* The clock takes the header's hover box (see .header-trigger), reaching
	   past the digits by its padding. With AM/PM the padding grows on both
	   sides, so the box covers it and the digits stay centred. */
	.hero-clock-trigger { padding: 0.25rem 1rem; margin: -0.25rem -1rem; border-radius: var(--radius-xl); }
	.hero-clock-trigger.has-period { padding-inline: 3.5rem; margin-inline: -3.5rem; }
	@media (max-width: 767px) { .hero-clock-trigger.has-period { padding-inline: 3rem; margin-inline: -3rem; } }
</style>
