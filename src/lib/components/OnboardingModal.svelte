<script>
	import { watchImage } from '$lib/imageLoad.js';
	import { dialog } from '$lib/actions/dialog.js';
	import { browser } from '$app/environment';
	import { getContext } from 'svelte';
	import { prefs } from '$lib/stores/prefs.js';
	import { getWallpaperUrl } from '$lib/wallpaper.js';
	import { resolveIcon } from '$lib/apps.js';
	import { getIconSrc, getIconClass, handleIconError } from '$lib/iconHelpers.js';
	import AppIcon from '$lib/components/AppIcon.svelte';

	const siteConfig = getContext('config');
	const brandName = siteConfig?.branding?.name || 'Holm';
	const brandLogo = siteConfig?.branding?.logo;
	// A logo that fails to load gives way to Holm's own mark.
	let logoBroken = $state(false);

	const iconStyle = $derived($prefs.iconStyle || 'colored');
	const onboardingConfig = siteConfig?.onboarding || {};
	const welcomeText = onboardingConfig.welcome_text || 'Your data stays on your hardware — no third-party clouds, no tracking, no ads.';
	const slideHeight = onboardingConfig.slide_height || null;
	const registrationConfig = siteConfig?.auth?.registration;
	const passwordChangeUrl = siteConfig?.auth?.password_change_url;
	const privacyConfig = siteConfig?.privacy || {};
	const privacyHtml = privacyConfig.html || null;
	// Only someone who can open the privacy notice is asked to agree to it.
	const termsGate = !!privacyConfig.enabled;

	let { oncomplete, authName = null, authUsername = null, devMode = false } = $props();

	let step = $state(authName ? 'onboarding' : 'welcome');
	let slide = $state(0);
	let acceptedTerms = $state(!termsGate);
	let showTerms = $state(false);
	let deferredPrompt = $state(null);
	let isMobile = $state(false);
	let isIOS = $state(false);
	let isStandalone = $state(false);
	let wallpaperUrl = $state('');
	let wallpaperLoaded = $state(false);
	let wallpaperImg = $state(null);
	$effect(() => {
		if (wallpaperImg) return watchImage(wallpaperImg, { onload: () => wallpaperLoaded = true });
	});
	const showWallpaper = $derived(($prefs.theme || 'auto') === 'auto');

	$effect(() => {
		if (!browser) return;
		wallpaperUrl = showWallpaper ? getWallpaperUrl() : '';
	});

	$effect(() => {
		if (!browser) return;
		isMobile = window.matchMedia('(max-width: 768px)').matches;
		isStandalone = window.matchMedia('(display-mode: standalone)').matches;
		isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;

		const handler = (e) => {
			e.preventDefault();
			deferredPrompt = e;
		};
		window.addEventListener('beforeinstallprompt', handler);
		return () => window.removeEventListener('beforeinstallprompt', handler);
	});

	async function installApp() {
		if (deferredPrompt) {
			deferredPrompt.prompt();
			await deferredPrompt.userChoice;
			deferredPrompt = null;
		}
	}

	function next() {
		if (slide < totalSlides - 1) slide++;
	}

	function back() {
		if (slide > 0) slide--;
	}

	function finish() {
		step = 'done';
		prefs.update((p) => ({ ...p, name: authName, username: authUsername, onboarded: true, firstLoginAt: p.firstLoginAt || new Date().toISOString() }));
		oncomplete();
	}

	// The password slide's link opens in a new tab; "Done, continue" unlocks
	// once it has been opened, then records the change and moves on.
	let passwordOpened = $state(false);
	function passwordDone() {
		prefs.update((p) => ({ ...p, passwordVerified: true }));
		if (slide < totalSlides - 1) next();
		else finish();
	}


	// Lock body scroll when any modal step is active
	$effect(() => {
		if (!browser) return;
		if (step === 'welcome' || step === 'onboarding') {
			document.body.style.overflow = 'hidden';
			return () => { document.body.style.overflow = ''; };
		}
	});

	// Derive services from apps config — use onboarding.services IDs if defined, otherwise auto-derive
	const allApps = siteConfig?.apps || [];
	const serviceConfig = onboardingConfig.services;
	const services = serviceConfig?.length
		? serviceConfig
			.map(s => {
				const app = allApps.find(a => a.id === s.id);
				if (!app) return null;
				return {
					name: app.name,
					desc: s.desc || app.setup_guide?.subtitle || '',
					icon: resolveIcon(app.icon, app.icon_mono, app.brandColor, app.brandFg, app.brandExplicit)
				};
			})
			.filter(Boolean)
		: allApps
			.filter(item => item.self_hosted)
			.map(item => ({
				name: item.name,
				desc: item.setup_guide?.subtitle || '',
				icon: resolveIcon(item.icon, item.icon_mono, item.brandColor, item.brandFg, item.brandExplicit)
			}));

	function renderBold(text) {
		return text.replace(/\*\*(.*?)\*\*/g, '<strong class="text-content-muted">$1</strong>');
	}

	// Resolve icon string to an icon URL
	// Supports: "lucide:icon-name", direct URLs, or bare names (treated as lucide)
	function resolveSlideIcon(icon) {
		if (!icon) return null;
		if (icon.startsWith('http')) return icon;
		if (icon.startsWith('lucide:')) return `/api/icon/lucide/${icon.slice(7)}`;
		return `/api/icon/lucide/${icon}`;
	}


	// Per-type defaults for list-based slides
	const slideDefaults = {
		privacy: {
			icon: 'shield-check',
			title: 'Private by Design',
			subtitle: 'How we handle your data',
			items: [
				{ text: 'Your data lives on **our hardware** — never on third-party clouds' },
				{ text: '**Encrypted** storage with daily off-site backups' },
				{ text: '**No tracking**, no ads, no data selling — ever' },
				{ text: '**One login** for everything — secured with **two-factor authentication**' }
			]
		},
		security: {
			icon: 'lock',
			title: 'Stay Safe Online',
			subtitle: 'Tips to protect your accounts',
			items: [
				{ title: 'Use strong passwords', desc: 'Use a password manager and never reuse passwords across sites' },
				{ title: 'Enable 2FA', desc: 'Use a TOTP app like Aegis or Google Authenticator for all your accounts' },
				{ title: 'Watch for phishing', desc: 'Only enter credentials at your auth provider' }
			]
		},
		password: {
			icon: 'key-round',
			title: 'Change password',
			subtitle: 'Replace the one you were given',
			items: [
				{ text: 'Pick something **only you** know' },
				{ text: 'Save it in your **password manager**' },
				{ text: 'It opens in a **new tab**; come back here when you are done' }
			]
		}
	};

	// Build slides from config — merge with type defaults for list-based slides
	const listTypes = new Set(['privacy', 'security', 'list', 'password']);
	// The old 'weather' slide asked for location up front; the location is
	// now set from the weather pill itself, so the type is skipped even when
	// an existing config still lists it.
	// The password slide asks only while there is a password to change.
	const configSlides = (onboardingConfig.slides || [{ type: 'welcome' }, { type: 'services' }])
		.filter(s => s.type !== 'weather')
		.filter(s => s.type !== 'password' || (passwordChangeUrl && !$prefs.passwordVerified));
	const slides = configSlides.map(s => {
		if (listTypes.has(s.type)) {
			const defaults = slideDefaults[s.type] || {};
			return { ...defaults, ...s, items: s.items || defaults.items || [] };
		}
		return s;
	});

	const totalSlides = slides.length;

	function currentSlideType() {
		return slides[slide]?.type;
	}
	const navType = $derived(currentSlideType());
	const lastSlide = $derived(slide === totalSlides - 1);

	// The services list keeps every blurb whole and scrolls inside the slide.
	// When they don't all fit, the list stops partway through a row, so one is
	// plainly cut off, the bottom edge fades, and a "N more" button under it
	// counts the rows not yet in full view and scrolls to them.
	const MORE_BUTTON_ROOM = 34; // .services-more: its height and margin
	let servicesFrame = $state();
	let servicesEl = $state();
	let servicesPeek = $state(null);
	let servicesHidden = $state(0);
	function checkServices() {
		if (!servicesEl) return;
		const bottom = servicesEl.scrollTop + servicesEl.clientHeight;
		servicesHidden = [...servicesEl.children].filter((row) => row.offsetTop + row.offsetHeight > bottom + 1).length;
	}
	function fitServices() {
		if (!servicesFrame || !servicesEl) return;
		const room = servicesFrame.clientHeight;
		const rows = [...servicesEl.children];
		const last = rows.at(-1);
		if (!last || last.offsetTop + last.offsetHeight <= room) {
			servicesPeek = null;
		} else {
			// The list fills the room above the button. If its edge then shows
			// too little or too much of a row to read as cut off, it ends at the
			// middle of the last row that fits by half instead.
			const space = room - MORE_BUTTON_ROOM;
			const edge = rows.find((row) => row.offsetTop + row.offsetHeight > space);
			const shown = edge ? (space - edge.offsetTop) / edge.offsetHeight : 1;
			if (shown >= 0.25 && shown <= 0.75) {
				servicesPeek = space;
			} else {
				const mids = rows.map((row) => row.offsetTop + row.offsetHeight / 2).filter((mid) => mid <= space);
				servicesPeek = mids.length ? Math.floor(mids.at(-1)) : space;
			}
		}
		requestAnimationFrame(checkServices);
	}
	function scrollOn(el) {
		const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
		el?.scrollBy({ top: el.clientHeight * 0.75, behavior: smooth ? 'smooth' : 'auto' });
	}

	// Any other slide too long for the card (house rules on a short screen)
	// gets the same cue: its bottom edge fades and a button under it counts
	// the rows not yet in full view, or says "More" when only text is left.
	let slideEl = $state();
	let slideMore = $state('');
	function checkSlide() {
		if (!slideEl) return;
		const bottom = slideEl.scrollTop + slideEl.clientHeight;
		if (slideEl.scrollHeight <= bottom + 1) {
			slideMore = '';
			return;
		}
		const edge = slideEl.getBoundingClientRect().bottom;
		const hidden = [...slideEl.querySelectorAll('[data-row]')].filter((row) => row.getBoundingClientRect().bottom > edge + 1).length;
		slideMore = hidden ? `${hidden} more` : 'More';
	}
	$effect(() => {
		if (!slideEl) return;
		const ro = new ResizeObserver(checkSlide);
		ro.observe(slideEl);
		checkSlide();
		return () => ro.disconnect();
	});
	$effect(() => {
		if (!servicesFrame) return;
		const ro = new ResizeObserver(fitServices);
		ro.observe(servicesFrame);
		fitServices();
		return () => ro.disconnect();
	});
</script>

{#if step === 'welcome'}
	<div use:dialog class="fixed inset-0 flex flex-col items-center justify-center z-[100] p-4">
		<!-- Wallpaper background -->
		<div class="fixed inset-0 -z-20 bg-surface">
			{#if wallpaperUrl}
				<img src={wallpaperUrl} alt="" loading="lazy" decoding="async" class="w-full h-full object-cover transition-opacity duration-700 {wallpaperLoaded ? 'opacity-100' : 'opacity-0'}" bind:this={wallpaperImg} />
			{/if}
		</div>
		<div class="fixed inset-0 -z-10 pointer-events-none backdrop-blur-[6px] login-overlay"></div>
		<div class="glass-card menu-surface rounded-xl p-8 w-full max-w-[360px] text-center shadow-theme animate-modal-enter">
			{#if brandLogo && !logoBroken}
				<img src={brandLogo} alt="" class="w-12 h-12 mx-auto mb-4" onerror={() => (logoBroken = true)} />
			{:else}
				<svg viewBox="4 4 24 24" class="w-12 h-12 mx-auto mb-4" xmlns="http://www.w3.org/2000/svg">
					<circle cx="16" cy="16" r="9" fill="none" stroke="currentColor" stroke-width="1.5"/>
					<circle cx="16" cy="16" r="3" fill="currentColor"/>
				</svg>
			{/if}
			<span class="text-sm font-medium text-content-muted mb-3 block">{brandName}</span>
			<h2 class="text-2xl font-semibold mb-2">Welcome</h2>
			<p class="text-content-muted text-sm mb-6">Sign in to continue.</p>
			{#if termsGate}
				<label class="inline-flex items-center gap-2.5 text-xs text-content-muted mb-5 cursor-pointer">
					<input type="checkbox" bind:checked={acceptedTerms} class="glass-check shrink-0 cursor-pointer">
					<span>I agree to the <button type="button" class="bg-transparent border-none text-content font-mono text-xs cursor-pointer underline underline-offset-2 p-0 hover:text-content-dim" onclick={() => showTerms = !showTerms}>Privacy & Terms</button></span>
				</label>
				<!-- Why Sign in waits, on screen: a phone shows no tooltip. -->
				{#if !acceptedTerms}<p class="-mt-3 mb-5 text-xs text-content-dim">Tick the box to sign in.</p>{/if}
				{#if showTerms}
					<div class="bg-surface-input border border-border-card rounded-md p-4 mb-5 text-left max-h-[200px] overflow-y-auto">
						{#if privacyHtml}
							<div class="onboarding-privacy-md text-xs text-content-muted leading-relaxed">{@html privacyHtml}</div>
						{:else if privacyConfig.sections?.length}
							{#each privacyConfig.sections as section, i}
								<p class="text-xs text-content-muted leading-relaxed {i < privacyConfig.sections.length - 1 ? 'mb-2' : 'mb-0'}"><strong class="text-content">{section.title}:</strong> {section.items.join('. ')}.</p>
							{/each}
						{:else}
							<p class="text-xs text-content-muted mb-0 leading-relaxed">Your data stays on our hardware. No tracking, no ads, no data selling.</p>
						{/if}
					</div>
				{/if}
			{/if}
			<button
				class="w-full py-3 px-4 border-none rounded-md text-sm font-medium font-mono cursor-pointer transition-[opacity,background] duration-200 login-btn mb-2 disabled:opacity-30 disabled:cursor-not-allowed"
				disabled={!acceptedTerms}
				title={acceptedTerms ? undefined : 'Agree to the Privacy & Terms first'}
				onclick={() => window.location.href = devMode ? '/?user=demo' : '/auth/login'}
			>Sign in</button>
			{#if registrationConfig?.enabled && registrationConfig?.url}
				<p class="text-xs text-content-dim mt-4 mb-0">Don't have an account? <a href={registrationConfig.url} class="text-content hover:text-content-muted underline underline-offset-2 font-mono text-xs">Register</a></p>
			{/if}
			{#if isMobile && !isStandalone}
				{#if isIOS}
					<p class="text-xs text-content-dim mt-4">Tap <strong class="text-content-dim">Share</strong> then <strong class="text-content-dim">Add to Home Screen</strong> to install as an app</p>
				{:else if deferredPrompt}
					<button
						class="w-full py-3 px-4 rounded-md text-sm font-medium font-mono cursor-pointer transition-[opacity,background] duration-200 bg-transparent text-content-dim border border-border-card mt-3 hover:text-content"
						onclick={installApp}
					>Add to Home Screen</button>
				{/if}
			{/if}
		</div>
	</div>

{:else if step === 'onboarding'}
	<div use:dialog={{ label: 'Welcome' }} class="fixed inset-0 modal-veil flex items-center justify-center z-[100] p-4">
		<div class="glass-card menu-surface rounded-xl w-full max-w-[480px] max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden animate-modal-enter shadow-theme">

			<!-- Slide content: one fixed height for every slide so the card doesn't
			     jump; on short screens it shrinks and scrolls, keeping the nav bar
			     on-screen. -->
			<div class="p-8 pb-0 flex flex-col overflow-x-hidden min-h-0 {slideHeight ? '' : 'h-[27rem] max-md:h-[33.5rem]'}" style={slideHeight ? `height: ${slideHeight}px` : ''}>
				{#key slide}
				<div class="flex-1 flex flex-col items-center justify-center-safe animate-slide-in overflow-y-auto min-h-0 slide-scroll" class:more={slideMore} bind:this={slideEl} onscroll={checkSlide}>
				{#if currentSlideType() === 'welcome'}
					<div class="flex flex-col w-full">
						<div class="flex items-center justify-center mb-4">
						{#if brandLogo && !logoBroken}
							<img src={brandLogo} alt="" class="w-9 h-9" onerror={() => (logoBroken = true)} />
						{:else}
							<svg viewBox="4 4 24 24" class="w-9 h-9 text-content" xmlns="http://www.w3.org/2000/svg">
								<circle cx="16" cy="16" r="9" fill="none" stroke="currentColor" stroke-width="1.5"/>
								<circle cx="16" cy="16" r="3" fill="currentColor"/>
							</svg>
						{/if}
						</div>
						<h2 class="text-2xl font-semibold mb-1 text-center">Welcome, {authName}</h2>
						<p class="text-content-dim text-xs mb-5 text-center">{brandName}</p>
						<p class="text-content-muted text-sm leading-relaxed text-center px-4">
							{welcomeText}
						</p>
					</div>

				{:else if currentSlideType() === 'services'}
					<div class="flex flex-col w-full h-full min-h-0">
						<h2 class="text-2xl font-semibold mb-1 text-center">What you get</h2>
						<p class="text-content-dim text-xs mb-5 text-center">Included with your account — no extra cost</p>
						<div class="min-h-0 flex-1 flex flex-col" bind:this={servicesFrame}>
						<div class="services-list relative min-h-0 overflow-y-auto overscroll-contain space-y-0.5" class:more={servicesHidden > 0} style:max-height={servicesPeek != null ? `${servicesPeek}px` : null} bind:this={servicesEl} onscroll={checkServices}>
							{#each services as svc, i}
								<div class="flex items-center gap-3 px-2 py-2 min-w-0">
									<AppIcon icon={svc.icon} name={svc.name} size="w-4 h-4" wrapSize="w-6 h-6" wrap />
									<div class="flex flex-col min-w-0">
										<span class="text-sm text-content font-medium">{svc.name}</span>
										{#if svc.desc}<span class="text-xs text-content-dim leading-snug">{svc.desc}</span>{/if}
									</div>
								</div>
							{/each}
						</div>
						{#if servicesHidden > 0}
							<button type="button" class="services-more" onclick={() => scrollOn(servicesEl)}>
								{servicesHidden} more
								<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
							</button>
						{/if}
						</div>
						<p class="text-content-dim text-xs mt-auto pt-4 text-center">All self-hosted on our hardware. Your data never leaves.</p>
					</div>

				{:else if listTypes.has(currentSlideType())}
					{@const s = slides[slide]}
					{@const defaultListIcon = resolveSlideIcon(s.list_icon || 'check')}
					<div class="flex flex-col w-full">
						{#if s.icon}
							<div class="flex items-center justify-center mb-4">
								<img src={resolveSlideIcon(s.icon)} alt="" class="w-9 h-9 slide-icon" onerror={(e) => e.target.style.display = 'none'} />
							</div>
						{/if}
						{#if s.title}<h2 class="text-2xl font-semibold mb-1 text-center">{s.title}</h2>{/if}
						{#if s.subtitle}
							<p class="text-content-dim text-xs mb-5 text-center">{s.subtitle}</p>
						{/if}
						<div class="space-y-1">
							{#each s.items || [] as item}
								<div class="flex gap-3 items-start px-2 py-2.5" data-row>
									<img src={item.icon ? resolveSlideIcon(item.icon) : defaultListIcon} alt="" class="w-3.5 h-3.5 mt-0.5 shrink-0 list-icon" onerror={(e) => e.target.style.display = 'none'} />
									{#if item.title}
										<p class="text-content-muted text-sm leading-relaxed m-0"><strong class="text-content">{item.title}</strong> — {item.desc}</p>
									{:else}
										<p class="text-content-muted text-sm leading-relaxed m-0">{@html renderBold(item.text)}</p>
									{/if}
								</div>
							{/each}
						</div>
						{#if s.type === 'password'}
							<a
								href={passwordChangeUrl}
								target="_blank"
								rel="noopener noreferrer"
								onclick={() => passwordOpened = true}
								class="self-center mt-5 py-2 px-5 rounded-lg text-sm font-medium font-mono no-underline cursor-pointer border transition-colors duration-150 {passwordOpened ? 'bg-transparent text-content-muted border-border-card hover:text-content' : 'login-btn'}"
							>Change password</a>
						{/if}
						{#if s.footer}
							<p class="text-content-dim text-xs mt-auto pt-4 text-center">{s.footer}</p>
						{/if}
					</div>

				{/if}
				</div>
				{#if slideMore}
					<button type="button" class="services-more" onclick={() => scrollOn(slideEl)}>
						{slideMore}
						<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
					</button>
				{/if}
				{/key}
			</div>

			<!-- Bottom bar: dots + navigation -->
			<!-- On a phone the dots sit above the buttons, which share the width. -->
			<div class="p-6 pt-4 flex items-center justify-between shrink-0 max-md:flex-col max-md:items-stretch max-md:gap-4">
				<!-- Dot indicators: a pointer shortcut; Tab goes to the buttons. -->
				<div class="flex gap-3 max-md:justify-center">
					{#each Array(totalSlides) as _, i}
						<!-- 8px dot, ~20x32px tap area via ::before -->
						<button
							class="relative w-2 h-2 rounded-full border-none cursor-pointer transition-all duration-200 p-0 before:absolute before:content-[''] before:-inset-x-1.5 before:-inset-y-3 {i === slide ? 'dot-active w-5' : 'dot-inactive'}"
							aria-label="Slide {i + 1} of {totalSlides}"
							aria-current={i === slide ? 'step' : undefined}
							tabindex="-1"
							onclick={() => slide = i}
						></button>
					{/each}
				</div>

				<!-- Navigation buttons. Next is one button whose label and action
				     change, so focus stays on it from slide to slide. -->
				<div class="flex gap-2 max-md:*:flex-1">
					<button
						class="py-2 px-5 rounded-lg text-sm font-medium font-mono whitespace-nowrap cursor-pointer transition-colors duration-150 bg-transparent text-content-dim border border-border-pill hover:text-content disabled:opacity-0 disabled:cursor-default"
						disabled={slide === 0}
						onclick={back}
					>Back</button>
					<!-- svelte-ignore a11y_autofocus -->
					<button
						autofocus
						class="py-2 px-5 rounded-lg text-sm font-medium font-mono whitespace-nowrap cursor-pointer transition-colors duration-150 border disabled:cursor-default {navType === 'password' ? (passwordOpened ? 'login-btn' : 'bg-transparent text-content-dim border-border-card') : lastSlide ? 'login-btn' : 'btn-primary'}"
						disabled={navType === 'password' && !passwordOpened}
						onclick={navType === 'password' ? passwordDone : lastSlide ? finish : next}
					>{navType === 'password' ? 'Done, continue' : lastSlide ? 'Get started' : 'Next'}</button>
				</div>
			</div>
		</div>
	</div>
{/if}

<style>
	/* A slide scrolls without a bar: on the card's padding it floated in from
	   the edge. The services list's fade says when there is more. */
	.slide-scroll,
	.services-list { scrollbar-width: none; }
	.slide-scroll::-webkit-scrollbar,
	.services-list::-webkit-scrollbar { display: none; }
	/* Under the cut-off row, centred: a quiet pill that scrolls the list on. */
	.services-more {
		align-self: center;
		flex-shrink: 0;
		display: inline-flex;
		align-items: center;
		gap: 4px;
		margin-top: 6px;
		padding: 3px 10px 3px 12px;
		border: 1px solid var(--color-border-pill);
		border-radius: 999px;
		background: var(--color-surface-input);
		color: var(--color-content-muted);
		font-size: var(--text-xs);
		cursor: pointer;
	}
	.services-more:hover { color: var(--color-content); }
	.services-more svg { width: 14px; height: 14px; }
	.slide-scroll.more,
	.services-list.more {
		mask-image: linear-gradient(to bottom, #000 calc(100% - 2.5rem), transparent);
		-webkit-mask-image: linear-gradient(to bottom, #000 calc(100% - 2.5rem), transparent);
	}
	.onboarding-privacy-md :global(h1),
	.onboarding-privacy-md :global(h2),
	.onboarding-privacy-md :global(h3) {
		color: var(--text);
		font-weight: 600;
		margin-top: 0.5rem;
		margin-bottom: 0.125rem;
		font-size: var(--text-xs);
	}
	.onboarding-privacy-md :global(p) { margin: 0.25rem 0; }
	.onboarding-privacy-md :global(ul) { padding-left: 1rem; margin: 0.125rem 0; }
	.onboarding-privacy-md :global(li) { margin-bottom: 0.0625rem; }
	.onboarding-privacy-md :global(strong) { color: var(--text); }
	@keyframes slide-in {
		from { opacity: 0; transform: translateY(8px); }
		to { opacity: 1; transform: translateY(0); }
	}
	:global(.animate-slide-in) {
		animation: slide-in 0.25s ease-out both;
	}
</style>
