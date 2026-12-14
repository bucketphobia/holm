<script module>
	// The shape each app's kind of detail view had last (see `guess`). Kept
	// for the page's life, not the search's: the search mounts this anew
	// each time it opens.
	const shapes = new Map();
</script>

<script>
	import { marked } from 'marked';
	import AppIcon from './AppIcon.svelte';
	import Keys from './Keys.svelte';
	import VideoPlayer from './VideoPlayer.svelte';
	import { resultType, resultIcon, DETAIL_BLOCKS } from '$lib/integrations/resultTypes.js';

	// Raycast-style result list. SearchBar owns the data, the selection and
	// the keyboard; this only renders. Focus never leaves the input: the
	// selected row is announced through aria-activedescendant.
	//
	// sections: [{ id, label, layout: 'list'|'grid'|'poster'|'tracks', loading, error, items, icon?, iconStyle?,
	//             wrap?, note?, failed?: [{ id, appName, icon, iconStyle, error, configure? }] }]
	// item:     { key, title, subtitle?, accessory?, appIcon?, svg?, thumbnail?, kind?, color?, badge?, play?, tile?,
	//             iconStyle?, play?: { run }, request?: { label, busy, run }, actions: [{ label, hint?, run }],
	//             answer?: { from: { value, label }, to: { value, label }, also?: [{ value, label }] } }
	let {
		sections = [],
		selectedKey = null,
		panelOpen = false,
		panelIndex = $bindable(0),
		listId = 'launcher-list',
		emptyText = '',
		detail = null,
		ondetailclose = () => {},
		onclose = () => {},
		ontaskcheck = () => {},
		onselect = () => {},
		onrun = () => {},
		onaction = () => {},
		onpanel = () => {},
		answerCopied = -1,
		oncopyanswer = () => {}
	} = $props();

	const flat = $derived(sections.flatMap((s) => s.items));
	// The ⌘K panel floats over the list, so a short list (one web result) would
	// cut it off at the top: the launcher grows to fit it while it's open. 54px
	// is its offset above the footer (46px) plus a gap above it.
	let actionsHeight = $state(0);
	const selected = $derived(flat.find((i) => i.key === selectedKey) || null);
	$effect(() => {
		if (panelOpen) panelIndex = 0;
	});

	export function panelKey(e) {
		if (!panelOpen || !panelActions.length) return false;
		const n = panelActions.length;
		if (e.key === 'ArrowDown') panelIndex = (panelIndex + 1) % n;
		else if (e.key === 'ArrowUp') panelIndex = (panelIndex - 1 + n) % n;
		else if (e.key === 'Enter') onaction(panelItem, panelActions[panelIndex]);
		else return false;
		e.preventDefault();
		return true;
	}

	// Text with its https links split out, so a description's links can be
	// clicked (a meeting's join link, an agenda).
	// A fact with a time: "Edited 2 days ago" for the last week, a date
	// before that (with its year only when it isn't this one), and the full
	// date and time on hover. Every date in a detail view goes through here,
	// a row's too. A day with no time ("2026-10-28") is that day here, not
	// midnight UTC, and counts in days.
	const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
	// A fact that says what the breadcrumb or a row already says ("Audiobook"
	// under "… / Audiobook") is left out of the facts line.
	const same = (a, b) => !!a && !!b && String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
	const repeats = (f, d) => same(f.text, detail?.crumb?.section) || (d.fields || []).some((r) => same(f.text, r.value));

	function factOf(f) {
		if (typeof f === 'string') return { text: f };
		if (!f.at) return f;
		const day = /^\d{4}-\d{2}-\d{2}$/.test(f.at);
		const at = new Date(day ? `${f.at}T00:00` : f.at);
		if (Number.isNaN(at.getTime())) return { text: f.label || '' };
		const s = (at.getTime() - (day ? new Date().setHours(0, 0, 0, 0) : Date.now())) / 1000;
		const a = Math.abs(s);
		const ago = day && a < 7 * 86400 ? relative.format(Math.round(s / 86400), 'day')
			: a < 60 ? 'just now'
			: a < 3600 ? relative.format(Math.round(s / 60), 'minute')
			: a < 86400 ? relative.format(Math.round(s / 3600), 'hour')
			: a < 7 * 86400 ? relative.format(Math.round(s / 86400), 'day')
			: at.toLocaleDateString('en', { day: 'numeric', month: 'short', ...(at.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
		return { text: f.label ? `${f.label} ${ago}` : ago, title: day ? at.toLocaleDateString('en', { dateStyle: 'full' }) : at.toLocaleString('en', { dateStyle: 'full', timeStyle: 'short' }) };
	}
	// A row's date stands alone, so it starts with a capital: "Yesterday".
	function whenOf(at) {
		const t = factOf({ at });
		// One it can't read falls back to the row's value.
		return t.text && { ...t, text: t.text.charAt(0).toUpperCase() + t.text.slice(1) };
	}

	function linkParts(text) {
		const parts = [];
		let last = 0;
		for (const m of text.matchAll(/https:\/\/[^\s<>"]+/g)) {
			const href = m[0].replace(/[).,;:!?]+$/, '');
			if (m.index > last) parts.push({ text: text.slice(last, m.index) });
			parts.push({ href });
			last = m.index + href.length;
		}
		if (last < text.length) parts.push({ text: text.slice(last) });
		return parts;
	}

	// A song's length in a track list: 252 → "4:12".
	function songLength(s) {
		if (!(s > 0)) return '';
		return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
	}

	// A person's chip in the detail view: "Maya Rao" → "MR".
	function initialsOf(name) {
		return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
	}

	function thumbFailed(e) {
		e.currentTarget.classList.remove('is-loading');
		e.currentTarget.style.display = 'none';
	}

	// In the white and grey styles the source icon is the app's flat mark; an
	// app without one shows its colour icon as a silhouette (same filter). A
	// failed icon hides.
	function sourceIconFailed(e, fallback) {
		const img = e.currentTarget;
		if (fallback && img.getAttribute('src') !== fallback) img.src = fallback;
		else img.parentElement.style.display = 'none';
	}

	// Thumbnails start hidden behind a shimmer and fade in once decoded. A
	// cached image can finish before the handler is attached, so check
	// `complete` on mount too.
	function thumbLoading(node) {
		const done = () => node.classList.remove('is-loading');
		if (node.complete && node.naturalWidth) done();
		else node.addEventListener('load', done, { once: true });
	}

	// Rows ease in as they arrive, and the list slides back in when a title's
	// details close. Closing remounts the list, so `back` keeps its rows from
	// replaying; it lasts only for the render that remounts them.
	let back = false;
	let hadDetail = false;
	$effect.pre(() => {
		back = hadDetail && !detail;
		hadDetail = !!detail;
		if (back) queueMicrotask(() => (back = false));
	});
	function enter(node, cls) {
		if (!cls) return;
		node.classList.add(cls);
		const done = (e) => {
			if (e.target !== node) return;
			node.classList.remove(cls);
			node.removeEventListener('animationend', done);
		};
		node.addEventListener('animationend', done);
	}

	// The detail view's art (resultTypes.js). Compact shows the icon, not a
	// poster, also while loading; icon does too, with the thumbnail in it (a
	// feed's); hero wears the photo as a dish and has no poster.
	const look = $derived(resultType(detail?.r?.meta?.kind).art);
	// The view's shape (resultTypes.js): task, cover, viewer, column, reader or event.
	const view = $derived(resultType(detail?.r?.meta?.kind).view);
	// An article's full view is the reader: one readable column.
	const reader = $derived(view === 'reader');
	const compact = $derived(look === 'compact' || look === 'icon');
	const iconOnly = $derived(look === 'icon' || (compact && !detail?.thumbnail));
	// A photo, and a document, take the photo's look: whole, across the
	// column. A document's stage shows its file type, never the file: it may
	// be private.
	const doc = $derived(look === 'file');
	const page = $derived(doc || (!!detail?.data?.photo && look !== 'hero'));
	const inBody = (f) => f.role === 'body';
	// The art under the title: a photo whole, a document's file type ("PDF"
	// from its File row), a recipe's dish, or a poster. An icon-only view, or
	// one without a picture, has none: the breadcrumb names the app.
	const art = $derived(
		!detail ? null
			: doc ? { file: detail.data?.fields?.find((f) => f.role === 'file')?.value || '', cls: 'is-photo', alt: '' }
			: page ? { src: detail.data.photo, cls: 'is-photo', alt: detail.title }
			: view === 'viewer' && pending && detail.thumbnail ? { src: detail.thumbnail, cls: 'is-photo is-thumb', alt: detail.title }
			// A bookmark's or a model's thumbnail is most often its photo
			// small: it stands in as one, unless this app's last had none.
			: look === 'compact' && pending && detail.thumbnail && guess?.photo ? { src: detail.thumbnail, cls: 'is-photo is-thumb', alt: detail.title }
			: look === 'hero' ? (detail.data?.photo ? { src: detail.data.photo, cls: 'is-dish', alt: '' } : guess?.dish ? { cls: 'is-dish is-pending', alt: '' } : null)
			: iconOnly || !detail.thumbnail ? null
			: { src: detail.thumbnail, cls: compact ? 'is-page' : detail.r?.meta?.square ? `is-poster is-square${detail.r.meta.queue ? ' is-album' : ''}` : 'is-poster', alt: '' }
	);

	// A film or show's backdrop, wide behind the breadcrumb and the head,
	// with the poster over its foot.
	// One that fails to load takes its band with it.
	let backdropFailed = $state('');
	const backdrop = $derived(view === 'cover' && look === 'poster' && detail?.data?.backdrop !== backdropFailed ? detail?.data?.backdrop || null : null);
	// Its buttons sit under its chips, beside the poster, and a recipe's
	// under its source, beside the dish, and an article's on their own row
	// under its source, clear of a long title; a model's at the head's
	// right, as every other view's.
	const posterButtons = $derived(view === 'cover' && (look === 'poster' || look === 'hero') || look === 'icon');
	// A poster cover needs three rows for a pane; fewer sit under its chips.
	const posterRows = $derived(view === 'cover' && look === 'poster');
	// A recipe's head scrolls away with its steps, so a short window keeps
	// its height for the text.
	const headScrolls = $derived(look === 'hero');

	// Text under the title: a description, comments, a recipe, a film's
	// overview or your own note.
	const hasBody = (d) => !!(d.markdown || d.html || d.comments?.length || d.recipe?.ingredients?.length || d.recipe?.steps?.length || d.tagline || d.text || d.cast?.length || d.tracks?.length || d.fields?.some(inBody));
	// While its details load, a view takes the shape the last one from the
	// same app and kind had: its pane and rows, chips, backdrop or dish, and
	// whether it had text. So nothing moves when they land. The first of
	// each guesses from its type: a task's pane of rows (an audiobook's or a model's too; an album's songs need no pane), a cover's
	// chips, no text under a photo, a photo's height, and a thumbnail that
	// becomes a photo.
	const shapeKey = $derived(detail ? `${detail.crumb?.app}|${detail.r?.meta?.kind}` : '');
	const pending = $derived(!!detail && !detail.data && !detail.error);
	const guess = $derived(
		!pending ? null
			: shapes.get(shapeKey) ?? {
				rows: view === 'task' || resultType(detail.r?.meta?.kind).pane || (view === 'cover' && (look === 'compact' || (detail.r?.meta?.square && !detail.r.meta.queue))) ? 4 : 0,
				chips: view === 'cover',
				backdrop: false,
				dish: look === 'hero',
				photo: true,
				body: view !== 'viewer'
			}
	);
	$effect(() => {
		const d = detail?.data;
		if (!d || !shapeKey || reader) return;
		shapes.set(shapeKey, {
			rows: (d.fields || []).filter((f) => !inBody(f)).length,
			chips: !!d.chips?.some((c) => typeof c === 'string' || c?.initials),
			backdrop: view === 'cover' && look === 'poster' && !!d.backdrop,
			dish: look === 'hero' && !!d.photo,
			photo: !!d.photo,
			body: hasBody(d),
			// A viewer's picture fills the height its pane gives it.
			height: view === 'viewer' ? mainEl?.offsetHeight || 0 : 0
		});
	});

	// ⌘K in the detail view lists the shown result's actions, less the one
	// that opened it. A detail opened from the top hit finds its row under
	// the top hit's key.
	const panelItem = $derived(detail ? flat.find((i) => i.key === detail.key || i.key === `top:${detail.key}`) || null : selected);
	const panelActions = $derived(panelItem ? (detail ? panelItem.actions.filter((a) => a.label !== 'Show details') : panelItem.actions) : []);

	// ↑ and ↓ scroll the detail view's text side, unless that doesn't scroll
	// (a phone, where the whole view does). The footer offers them only when
	// there is something to scroll.
	let detailEl = $state();
	let mainEl = $state();
	let scrolls = $state(false);
	export function scrollDetail(dir) {
		const el = mainEl && mainEl.scrollHeight > mainEl.clientHeight ? mainEl : detailEl;
		el?.scrollBy({ top: dir * 80, behavior: 'smooth' });
	}
	$effect(() => {
		void detail?.key, detail?.data, detail?.loading;
		const els = [detailEl, mainEl].filter(Boolean);
		if (!els.length) return void (scrolls = false);
		const measure = () => (scrolls = els.some((el) => el.scrollHeight > el.clientHeight + 1));
		const ro = new ResizeObserver(measure);
		for (const el of els) {
			ro.observe(el);
			for (const child of el.children) ro.observe(child);
		}
		measure();
		return () => ro.disconnect();
	});

	// A memo's Markdown or a work item's HTML, sanitized in the browser (on the
	// server, DOMPurify runs on jsdom, which leaks per call). Links open in a
	// new tab; images without an absolute address (Plane's own assets) go.
	// With `checklist`, the boxes are live: a change asks `ontoggle`, the box
	// stays as saved until the Markdown says otherwise, and `states` marks a
	// box saving (a spinner in its place) or failed (an error with Retry).
	function richText(node, opts) {
		let o = opts;
		let purify;
		let shown;
		const boxes = () => [...node.querySelectorAll('input[type=checkbox]')];
		const textOf = (li) => {
			const copy = li.cloneNode(true);
			copy.querySelectorAll('ul, ol, .launcher-check-error').forEach((n) => n.remove());
			return copy.textContent.trim();
		};
		function paint() {
			if (!purify) return;
			const source = o.markdown != null ? marked.parse(o.markdown, { gfm: true, breaks: true }) : o.html || '';
			if (source !== shown) {
				shown = source;
				node.innerHTML = purify.sanitize(source);
				node.querySelectorAll('a[href]').forEach((a) => { a.target = '_blank'; a.rel = 'noopener noreferrer'; });
				node.querySelectorAll('img').forEach((img) => { if (!/^https?:\/\//.test(img.getAttribute('src') || '')) img.remove(); else img.referrerPolicy = 'no-referrer'; });
			}
			node.querySelectorAll('.launcher-check-spin, .launcher-check-error').forEach((n) => n.remove());
			boxes().forEach((box, i) => {
				const li = box.closest('li');
				box.disabled = !o.checklist;
				box.classList.add('glass-check');
				if (!li) return;
				li.classList.remove('is-saving', 'is-error');
				box.setAttribute('aria-label', textOf(li));
				const st = o.states?.[i];
				if (st === 'saving') {
					li.classList.add('is-saving');
					box.insertAdjacentHTML('beforebegin', '<span class="launcher-check-spin" role="status" aria-label="Saving"></span>');
				} else if (st?.error) {
					li.classList.add('is-error');
					const err = document.createElement('span');
					err.className = 'launcher-check-error';
					err.setAttribute('role', 'alert');
					err.textContent = `Couldn’t save. ${st.error} `;
					const retry = document.createElement('button');
					retry.type = 'button';
					retry.textContent = 'Retry';
					retry.dataset.retry = String(i);
					err.append(retry);
					li.append(err);
				}
			});
		}
		function onchange(e) {
			const box = e.target;
			const i = boxes().indexOf(box);
			if (i < 0 || !o.checklist) return;
			const checked = box.checked;
			box.checked = !checked; // stays as saved until the save lands
			o.ontoggle(i, checked, textOf(box.closest('li')));
		}
		function onclick(e) {
			const retry = e.target.closest?.('[data-retry]');
			const st = retry && o.states?.[Number(retry.dataset.retry)];
			if (st?.error) o.ontoggle(Number(retry.dataset.retry), st.checked, st.text);
		}
		// Focus stays in the search input, as for every other button here.
		const keepFocus = (e) => { if (e.target.closest?.('input, button')) e.preventDefault(); };
		node.addEventListener('change', onchange);
		node.addEventListener('click', onclick);
		node.addEventListener('mousedown', keepFocus);
		import('isomorphic-dompurify').then(({ default: DOMPurify }) => { purify = DOMPurify; paint(); });
		return {
			update(next) { o = next; paint(); },
			destroy() {
				node.removeEventListener('change', onchange);
				node.removeEventListener('click', onclick);
				node.removeEventListener('mousedown', keepFocus);
			}
		};
	}

	// Request → Requested pops once, when the request lands; a title that was
	// already requested opens without it.
	function landed(node, done) {
		return {
			update(now) {
				if (now && !done) enter(node, 'is-landed');
				done = now;
			}
		};
	}

	// Where the scroll going on now began: a wheel turn or a trackpad swipe,
	// with its momentum, comes as events less than 200ms apart.
	let wheelFrom = null;
	let wheelAt = -Infinity;
	function trackWheel(e) {
		if (e.timeStamp - wheelAt > 200) wheelFrom = e.target instanceof Element ? e.target.closest('.is-sideways') : null;
		wheelAt = e.timeStamp;
	}

	// The mouse wheel over a sideways row scrolls it sideways; at the row's
	// end, the list scrolls on. Only a scroll that began on the row: one that
	// began on the list passes over it. A trackpad's own sideways swipe is
	// left alone.
	function sideways(node) {
		const onwheel = (e) => {
			if (wheelFrom !== node || e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
			const max = node.scrollWidth - node.clientWidth;
			if (max <= 0) return;
			if (e.deltaY > 0 ? node.scrollLeft >= max - 1 : node.scrollLeft <= 0) return;
			e.preventDefault();
			// Firefox counts a mouse wheel's steps in lines.
			node.scrollLeft += e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
		};
		node.addEventListener('wheel', onwheel, { passive: false });
		return { destroy: () => node.removeEventListener('wheel', onwheel) };
	}

	function scrollIntoView(node, isSelected) {
		const run = (sel) => { if (sel) node.scrollIntoView({ block: 'nearest' }); };
		run(isSelected);
		return { update: run };
	}
</script>

<!-- The detail view's blocks (DETAIL_BLOCKS in resultTypes.js), each given the details reply. -->
{#snippet factsBlock(d)}
	<div class="launcher-detail-facts" hidden={!d.facts?.length}>
		{#each (d.facts || []).map(factOf).filter((f) => !repeats(f, d)) as fact}
			{#if fact.rating && fact.outOf === 5}
				<!-- Out of five: five stars, its own filled. -->
				<span class="launcher-detail-rating is-stars" aria-label="{fact.rating} of 5">
					{#each [1, 2, 3, 4, 5] as n}<svg class:is-off={n > Math.round(fact.rating)} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z"/></svg>{/each}
					<span aria-hidden="true">{fact.rating} of 5</span>
				</span>
			{:else if fact.rating}
				<span class="launcher-detail-rating">
					<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z"/></svg>
					{fact.rating}
				</span>
			{:else if fact.icon === 'pin'}<span class="launcher-detail-pinned"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>{fact.text}</span>
			{:else}<span class="launcher-fact" class:is-warn={fact.warn} title={fact.title}>{#if fact.color}<i style:background={fact.color}></i>{/if}{#if fact.progress != null}<span class="launcher-fact-bar" aria-hidden="true"><span style:width="{Math.round(Math.min(1, Math.max(0, fact.progress)) * 100)}%"></span></span>{/if}{#if fact.href}<a href={fact.href} target="_blank" rel="noopener noreferrer" onmousedown={(e) => e.preventDefault()}>{fact.text}</a>{:else}{fact.text}{/if}</span>{/if}
		{/each}
	</div>
{/snippet}

{#snippet chipsBlock(d)}
	{@const chips = (d.chips || []).filter(Boolean)}
	{@const labels = chips.filter((c) => typeof c !== 'string' && !c.initials)}
	{@const people = chips.filter((c) => typeof c !== 'string' && c.initials)}
	{@const plain = chips.filter((c) => typeof c === 'string')}
	{#if labels.length}
		<div class="launcher-detail-chips">{#each labels as c}<span class="launcher-field-chip" title={c.label ? `${c.label} ${c.text}` : c.text}>{#if c.color}<i style:background={c.color}></i>{/if}<span>{#if c.label}<em>{c.label}</em>{/if}{c.text}</span></span>{/each}</div>
	{/if}
	{#if people.length}
		<div class="launcher-detail-people">{#each people as c}<span class="launcher-field-chip" title={c.text}><b aria-hidden="true">{c.initials}</b><span>{c.text}</span></span>{/each}</div>
	{/if}
	{#if plain.length}
		<!-- Six at most, so a recipe's dozen tags don't push it down; the rest named on hover. -->
		<div class="launcher-tags">{#each plain.slice(0, 6) as g}<span class="launcher-field-chip" title={g}><span>{g}</span></span>{/each}{#if plain.length > 6}<span class="launcher-field-chip" title={plain.slice(6).join(', ')}><span>+{plain.length - 6}</span></span>{/if}</div>
	{/if}
{/snippet}

{#snippet statsBlock(d)}
	{#if d.stats?.length}
		<dl class="launcher-detail-stats surface-0 rounded-md">{#each d.stats as s}<div><dt>{s.label}</dt><dd>{s.value}</dd></div>{/each}</dl>
	{/if}
{/snippet}

{#snippet fieldsBlock(d)}
	{#if d.fields?.length}
		<dl class="launcher-detail-fields">
			{#each d.fields as f}
				{@const when = f.at ? whenOf(f.at) : null}
				<dt>{f.label}</dt>
				<dd>
					{#if f.chips}
						{#each f.chips as c}<span class="launcher-field-chip" title={c.text}>{#if c.color}<i style:background={c.color}></i>{/if}{#if c.initials}<b>{c.initials}</b>{/if}<span>{c.text}</span></span>{/each}
					{:else}
						<span class="launcher-field-value" class:is-warn={f.warn} title={when?.title ?? f.title}>{#if f.color}<i style:background={f.color}></i>{/if}{when ? when.text : f.value}</span>
						<!-- A list note wraps between its parts, never inside one. -->
						{#if Array.isArray(f.note)}{#if f.note.length}<span class="launcher-field-note launcher-field-parts">{#each f.note as part}<span>{part}</span>{/each}</span>{/if}
						{:else if f.note}<span class="launcher-field-note">{f.note}</span>{/if}
					{/if}
				</dd>
			{/each}
		</dl>
	{/if}
{/snippet}

{#snippet richBlock(d)}
	{#if d.markdown || d.html}
		<div
			class="launcher-detail-md"
			use:richText={{ markdown: d.markdown ?? null, html: d.html, checklist: !!d.checklist, states: detail.taskStates, ontoggle: ontaskcheck }}
		></div>
	{/if}
{/snippet}

{#snippet commentsBlock(d)}
	{#if d.comments?.length}
		<section class="launcher-detail-comments" aria-label="Comments">
			<h4>Comments <span>{d.comments.length}</span></h4>
			{#each d.comments as c}
				<article>
					<header><b aria-hidden="true">{initialsOf(c.author)}</b><span>{c.author}</span>{#if c.at}{@const t = factOf({ at: c.at })}<time datetime={c.at} title={t.title}>{t.text}</time>{/if}</header>
					<div class="launcher-detail-md" use:richText={{ markdown: null, html: c.html, checklist: false }}></div>
				</article>
			{/each}
		</section>
	{/if}
{/snippet}

{#snippet recipeBlock(d)}
	{#if d.recipe?.ingredients?.length || d.recipe?.steps?.length}
		<!-- Each heading carries a count on its right: who the ingredients serve, how many steps. -->
		{@const count = (d.recipe.steps || []).filter((s) => !s.section).length}
		<div class="launcher-detail-recipe">
			{#if d.recipe.ingredients?.length}<section>
				<h4>Ingredients{#if d.recipe.servings || d.recipe.makes}<span class="launcher-detail-serves"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>{d.recipe.servings ? `Serves ${d.recipe.servings}` : `Makes ${d.recipe.makes}`}</span>{/if}</h4>
				<ul>{#each d.recipe.ingredients as ing}<li class:is-section={ing.section}>{#if ing.section}{ing.section}{:else}{#if ing.qty}<b>{ing.qty}</b>{' '}{/if}{ing.text}{/if}</li>{/each}</ul>
			</section>{/if}
			{#if count}<section>
				<h4>Steps<span>{count} {count === 1 ? 'step' : 'steps'}</span></h4>
				<ol>{#each d.recipe.steps as step}{#if step.section}<li class="is-section">{step.section}</li>{:else}<li>{#if step.title}<b>{step.title}</b>{' '}{/if}{step.text}</li>{/if}{/each}</ol>
			</section>{/if}
		</div>
	{/if}
{/snippet}

{#snippet aboutBlock(d)}
	<!-- Nothing to say, no block: its margin alone would push a viewer's picture into a scrollbar. -->
	{#if d.tagline || d.text || d.cast?.length}
		<div class="launcher-detail-text">
			{#if d.tagline}<p class="launcher-detail-tagline">{d.tagline}</p>{/if}
			{#if d.text}<p>{#each linkParts(d.text) as part}{#if part.href}<a href={part.href} target="_blank" rel="noopener noreferrer">{part.href}</a>{:else}{part.text}{/if}{/each}</p>{/if}
			{#if d.cast?.length}
				<p class="launcher-detail-cast"><span>Cast</span> {d.cast.join(' · ')}</p>
			{/if}
		</div>
	{/if}
{/snippet}

{#snippet tracksBlock(d)}
	{#if d.tracks?.length}
		<!-- With the player on, a song plays from there to the end of the list. -->
		<section class="launcher-detail-tracks" aria-label="Songs">
			<ol>
				{#each d.tracks as t, i}
					<li>
						<svelte:element this={detail.playFrom ? 'button' : 'div'} class="launcher-detail-track" type={detail.playFrom ? 'button' : undefined} aria-label={detail.playFrom ? `Play ${t.title}` : undefined} onmousedown={detail.playFrom ? (e) => e.preventDefault() : undefined} onclick={detail.playFrom ? () => detail.playFrom(i) : undefined}>
							<span class="launcher-detail-track-no">{i + 1}</span>
							<span class="launcher-detail-track-title">{t.title}</span>
							<span class="launcher-detail-track-artist">{t.artist}</span>
							<span class="launcher-detail-track-time">{songLength(t.duration)}</span>
						</svelte:element>
					</li>
				{/each}
			</ol>
		</section>
	{/if}
{/snippet}

{#snippet actionButtons(v)}
	<!-- One block, one look, in one place: Play or Open first, then the
	     rest. Only a request, or the first of them, is a filled button. -->
	<div class="launcher-detail-buttons">
		{#if v.request}
			<button
				type="button"
				class="launcher-detail-btn is-primary"
				class:is-done={v.request.done}
				use:landed={v.request.done}
				disabled={v.request.busy || v.request.done}
				onmousedown={(e) => e.preventDefault()}
				onclick={() => v.request.run?.()}
			>
				{#if v.request.done}<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>{/if}
				{v.request.busy ? `${v.request.label}…` : v.request.label}
			</button>
		{/if}
		{#if v.play}
			<button type="button" class="launcher-detail-btn is-play" onmousedown={(e) => e.preventDefault()} onclick={v.play.run}>
				<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z"/></svg>
				<span>{v.play.label}</span>
			</button>
		{/if}
		{#if v.open}
			<!-- Open in the app is a quiet link button; Enter does the same. Play stays filled. -->
			<button type="button" class="launcher-detail-btn" class:is-play={v.open.label.startsWith('Play')} onmousedown={(e) => e.preventDefault()} onclick={v.open.run}>
				{#if v.open.label.startsWith('Play')}<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z"/></svg>{:else}<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7"/><path d="M8 7h9v9"/></svg>{/if}
				<span>{v.open.label}</span>
			</button>
		{/if}
		{#if v.original}
			<!-- The bookmarked page itself, beside the app's copy: a globe, so the two don't read the same. -->
			<button type="button" class="launcher-detail-btn" onmousedown={(e) => e.preventDefault()} onclick={v.original.run}>
				<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18"/></svg>
				<span>{v.original.label}</span>
			</button>
		{/if}
		{#if v.call}
			<!-- An event's only action, Join call is the filled one. -->
			<button type="button" class="launcher-detail-btn" class:is-primary={!v.request && !v.play && !v.open} onmousedown={(e) => e.preventDefault()} onclick={v.call.run}>
				<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="6" width="13" height="12" rx="2"/><path d="m15.5 10.5 6-3.5v10l-6-3.5"/></svg>
				{v.call.label}
			</button>
		{/if}
		<!-- A key the app refuses greys Download out where it is, with one quiet line under the row. -->
		{#if v.download}
			<button type="button" class="launcher-detail-btn" class:is-busy={v.download.busy} disabled={v.download.busy || !!v.download.error} onmousedown={(e) => e.preventDefault()} onclick={v.download.run}>
				{#if v.download.busy}<span class="launcher-spinner" aria-hidden="true"></span>{:else}<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/></svg>{/if}
				{v.download.label}
			</button>
		{/if}
		{#each v.toggles || [] as t (t.key)}
			<!-- The label never changes: on fills the icon and tints the button. -->
			<button type="button" class="launcher-detail-btn is-toggle" class:is-star={t.key === 'star'} class:is-on={t.on} aria-pressed={t.on} disabled={t.busy} onmousedown={(e) => e.preventDefault()} onclick={t.run}>
				{#if t.key === 'star'}
					<svg viewBox="0 0 24 24" fill={t.on ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z"/></svg>
				{:else}
					<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{#if t.on}<path d="M4 12.5 9 17.5 20 6.5"/>{:else}<circle cx="12" cy="12" r="8"/>{/if}</svg>
				{/if}
				{t.label}
			</button>
		{/each}
	</div>
	{#if v.download?.error}<p class="launcher-detail-refused" role="alert">{v.download.error}</p>{/if}
{/snippet}

<!-- Rows while the details load: a label and a value bar for each. -->
{#snippet pendingRows(n)}
	{#if n}
		<dl class="launcher-detail-fields launcher-detail-pending" role="status" aria-label="Loading details">
			{#each { length: Math.min(n, 8) } as _, i}<dt><span class="launcher-skeleton-line"></span></dt><dd><span class="launcher-skeleton-line" style:width="{[70, 50, 60, 40][i % 4]}%"></span></dd>{/each}
		</dl>
	{/if}
{/snippet}

{#snippet stage()}
	{#if art}
		<div class="launcher-detail-art launcher-thumb-wrap {art.cls}" class:is-doc={doc} style:color={detail.r?.meta?.color}>
			<!-- A video plays in place of its photo, which shows until it starts. -->
			{#if detail.data?.video}
				<VideoPlayer src={detail.data.video} poster={art.src} label={art.alt} />
			{:else if doc}
				<!-- A Finder-style page: folded corner, its type printed on it. -->
				<svg class="launcher-detail-filetype" data-type={art.file.toLowerCase()} viewBox="0 0 80 100" role="img" aria-label={art.file || 'File'}>
					<defs><linearGradient id="filetype-page" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#e6e6eb"/></linearGradient></defs>
					<path class="page" d="M10 2h44l24 24v66a6 6 0 0 1-6 6H10a6 6 0 0 1-6-6V8a6 6 0 0 1 6-6z" fill="url(#filetype-page)"/>
					<path class="fold" d="M54 2v18a6 6 0 0 0 6 6h18z"/>
					{#if art.file}<text x="41" y="82" text-anchor="middle">{art.file}</text>{/if}
				</svg>
			{:else if art.src}
				<!-- A new image is a new element: a failed thumbnail's hiding doesn't carry over to the photo that replaces it. -->
				{#key art.src}<img class="is-loading" use:thumbLoading src={art.src} alt={art.alt} referrerpolicy="no-referrer" onerror={thumbFailed} />{/key}
			{/if}
			{#if !page}<svg class="launcher-thumb-fallback" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">{@html resultIcon(detail.r?.meta?.kind, detail.r?.meta?.status)}</svg>{/if}
		</div>
	{/if}
{/snippet}

{#snippet lead(blocks, rows, side)}
	<div class="launcher-detail-lead">
		<h3 class="launcher-detail-title">
			<!-- A feed's icon before an article's title. -->
			{#if look === 'icon' && detail.thumbnail}<img class="launcher-detail-feed" src={detail.thumbnail} alt="" referrerpolicy="no-referrer" onerror={thumbFailed} />{/if}
			<span>{detail.title}</span>
		</h3>
		{#if detail.data}
			{@render blocks.facts(detail.data)}
			<div class="launcher-detail-chips">{@render blocks.chips(detail.data)}</div>
			{@render blocks.stats(detail.data)}
			{#if !side}{@render blocks.fields({ fields: rows })}{/if}
		{:else}
			{#if detail.r?.subtitle}<div class="launcher-detail-facts"><span>{detail.r.subtitle}</span></div>{/if}
			{#if guess?.chips}<div class="launcher-detail-chips" aria-hidden="true"><span class="launcher-skeleton-line is-chips"></span></div>{/if}
			{#if !side && guess?.rows}{@render pendingRows(guess.rows)}{/if}
		{/if}
		{#if detail.badge}<div class="launcher-error launcher-detail-error">{detail.badge}</div>{/if}
		<!-- A film or show without a pane keeps its actions with its poster, under the chips. -->
		{#if posterButtons && !side}{@render actionButtons(detail)}{/if}
	</div>
{/snippet}

<svelte:window onwheelcapture={trackWheel} />

<div class="launcher-panel hero-search-results" style:min-height={panelOpen && actionsHeight ? `${actionsHeight + 54}px` : null}>
	{#if detail}
		{@const blocks = { facts: factsBlock, chips: chipsBlock, stats: statsBlock, fields: fieldsBlock, recipe: recipeBlock, rich: richBlock, comments: commentsBlock, about: aboutBlock, tracks: tracksBlock }}
		{@const rows = detail.data && !reader ? detail.data.fields?.filter((f) => !inBody(f)) || [] : []}
		<!-- A viewer always has a pane, with its title on top, so the picture
		     gets the view's full height. A task, a cover, or a kind whose type
		     has a pane (a repository) has one once its rows are in, two or more
		     (a poster needs three). The pane
		     holds rows only, so nothing waits on an empty one while it loads.
		     Anywhere else the rows sit under the title. -->
		{@const side = view === 'viewer' || (view === 'task' || view === 'cover' || resultType(detail.r?.meta?.kind).pane) && (detail.data ? rows.length : guess?.rows || 0) > (posterRows ? 2 : 1)}
		<!-- Detail view, in place of the list: the breadcrumb line, then a
		     shape that says what was opened (resultTypes.js `view`). -->
		<div class="launcher-scroll launcher-detail is-{view}" class:has-backdrop={backdrop || guess?.backdrop} role="region" aria-label="Details for {detail.title}" bind:this={detailEl}>
			{#if backdrop}<img class="launcher-detail-backdrop is-loading" use:thumbLoading src={backdrop} alt="" referrerpolicy="no-referrer" onerror={() => (backdropFailed = backdrop)} />
			{:else if guess?.backdrop}<div class="launcher-detail-backdrop launcher-skeleton-line" aria-hidden="true"></div>{/if}
			<div class="launcher-detail-bar">
				<button type="button" class="launcher-detail-back" aria-label="Back to results" onmousedown={(e) => e.preventDefault()} onclick={ondetailclose}>
					<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
				</button>
				<span class="launcher-detail-crumb">
					{#if detail.crumb?.icon}<span class="launcher-detail-crumb-icon"><img src={detail.crumb.icon} alt="" onerror={(e) => sourceIconFailed(e, detail.crumb.fallback)} /></span>{/if}
					<span>{detail.crumb?.app}</span>
					{#if detail.crumb?.section && detail.crumb.section !== detail.crumb.app}<span aria-hidden="true">/</span><span>{detail.crumb.section}</span>{/if}
				</span>
				<!-- On a phone only: close the search, as Escape does on a keyboard. -->
				<button type="button" class="launcher-detail-close" aria-label="Close search" onmousedown={(e) => e.preventDefault()} onclick={onclose}>
					<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
				</button>
			</div>
			<!-- The head: the title, its facts and chips, across the view (a
			     viewer's sit on top of its pane instead). A cover has its art
			     beside them, an event its day tile, and without a pane the
			     rows follow the chips. Under it the body:
			     the art and the text, with a pane of rows on the right. With a
			     pane the actions sit at its foot, under the rows; without one at
			     the head's right, or under a poster's or a recipe's chips.
			     Only the body's left side scrolls, with a recipe's head in it. -->
			{#snippet head()}
				<div class="launcher-detail-head" class:is-beside={view === 'cover' && art || view === 'event' && detail.data?.day} class:has-pane={side}>
					{#if view === 'cover'}{@render stage()}{/if}
					{#if view === 'event' && detail.data?.day}
						<div class="launcher-detail-day surface-1 rounded-lg" aria-hidden="true"><span>{detail.data.day.month}</span><b>{detail.data.day.date}</b><span>{detail.data.day.weekday}</span></div>
					{/if}
					{@render lead(blocks, rows, side)}
					{#if !posterButtons && !side}{@render actionButtons(detail)}{/if}
				</div>
			{/snippet}
			{#if view !== 'viewer' && !headScrolls}{@render head()}{/if}
			<div class="launcher-detail-split" class:is-solo={!side} style:min-height={guess && view === 'viewer' ? `${guess.height || 340}px` : null}>
				<div class="launcher-detail-main" bind:this={mainEl}>
					{#if headScrolls}{@render head()}{/if}
					{#if view !== 'cover'}{@render stage()}{/if}
					<div class="launcher-detail-prose">
						{#if detail.loading && guess && !guess.body}
							{#if side && view !== 'viewer'}
								<p class="launcher-detail-none launcher-skeleton-line" role="status" aria-label="Loading details"></p>
							{/if}
						{:else if detail.loading}
							<div class="launcher-detail-text launcher-detail-placeholder" role="status" aria-label="Loading details"><span class="launcher-skeleton-line"></span><span class="launcher-skeleton-line"></span><span class="launcher-skeleton-line is-short"></span></div>
						{:else if detail.error}
							<div class="launcher-error"><span>{detail.error}</span><button type="button" class="launcher-detail-btn" onmousedown={(e) => e.preventDefault()} onclick={detail.retry}>Retry</button></div>
						{:else if detail.data}
							<!-- Your own note on a bookmark reads with the text, not the rows. -->
							{@render blocks.fields({ fields: detail.data.fields?.filter(inBody) })}
							{#each DETAIL_BLOCKS.body.filter((name) => name !== 'fields') as name}{@render blocks[name](detail.data)}{/each}
							<!-- A card with rows on the right and no text would leave the left half blank. -->
							{#if side && !(art && view !== 'cover') && !hasBody(detail.data)}
								<p class="launcher-detail-none">No description</p>
							{/if}
						{/if}
					</div>
				</div>
				{#if side}
					<aside class="launcher-detail-side">
						{#if view === 'viewer'}{@render lead(blocks, rows, side)}{/if}
						{#if pending}{@render pendingRows(guess.rows || (view === 'viewer' ? 3 : 0))}{:else}{@render blocks.fields({ fields: rows })}{/if}
						{@render actionButtons(detail)}
					</aside>
				{/if}
			</div>
		</div>
	{:else}
	<div class="launcher-scroll" id={listId} role="listbox" aria-label="Results" use:enter={back && 'is-back'}>
		{#each sections as section (section.id)}
			{#if section.failed}
				<!-- Apps that couldn't search: one dim line each, below everything. -->
				<div class="launcher-section" role="group" aria-label="Apps that couldn’t search">
					{#each section.failed as f (f.id)}
						<div class="launcher-failed">
							<AppIcon icon={f.icon} name={f.appName} size="w-[18px] h-[18px]" wrapSize="w-7 h-7" iconStyle="grayed" wrap />
							<span class="launcher-failed-text">{f.configure ? f.error : `${f.appName}: ${f.error}`}</span>
							{#if f.configure}
								<button type="button" class="launcher-detail-btn" onmousedown={(e) => e.preventDefault()} onclick={f.configure}>Configure</button>
							{/if}
						</div>
					{/each}
				</div>
			{:else if section.items.length || section.error || section.skeleton || section.note}
				<!-- An app's list of rows has no heading: each row names its app with
				     the icon and its type on the right, as Spotlight does. -->
				{@const bare = !!section.integrationId && section.layout === 'list' && !section.error}
				<div class="launcher-section" class:is-bare={bare} role="group" aria-labelledby={section.label && !bare ? `${listId}-${section.id}` : undefined} aria-label={section.label && !bare ? undefined : section.label || section.note}>
					{#if section.label && !bare}
						<div class="launcher-section-label" id="{listId}-{section.id}">
							{#if section.icon && section.layout !== 'list'}<AppIcon icon={section.icon} name={section.appName} size="w-3.5 h-3.5" iconStyle={section.iconStyle} />{/if}
							<span>{section.label}</span>
						</div>
					{/if}
					{#if section.error}
						<div class="launcher-error">
							<span>{section.error}</span>
							{#if section.configure}
								<button type="button" class="launcher-detail-btn" onmousedown={(e) => e.preventDefault()} onclick={section.configure}>Configure</button>
							{/if}
						</div>
					{:else if section.note}
						<div class="launcher-empty">{section.note}</div>
					{/if}
					<!-- A list section's pictures lead as one row of tiles (capSection). -->
					{#each section.layout === 'list' && section.items.some((i) => i.tile) ? [{ layout: 'grid', items: section.items.filter((i) => i.tile) }, { layout: 'list', items: section.items.filter((i) => !i.tile) }].filter((g) => g.items.length) : [{ layout: section.layout, items: section.items }] as group}
					{@const layout = group.layout}
						<div class={layout === 'grid' ? 'launcher-grid' : layout === 'poster' ? 'launcher-posters' : layout === 'tracks' ? 'launcher-tracks' : layout === 'video' ? 'launcher-videos' : layout === 'answer' ? 'launcher-answers' : 'launcher-rows'} class:is-wrapped={section.wrap} class:is-sideways={['poster', 'video', 'grid'].includes(layout) && !section.wrap} use:sideways>
							{#if section.skeleton && layout === 'list'}
								<!-- A list app holds its place with three grey rows: an icon, a title and a subtitle. -->
								{#each [0, 1, 2] as n}
									<div class="launcher-item is-row is-skeleton" aria-hidden="true">
										<span class="launcher-icon-box launcher-skeleton-block"></span>
										<span class="launcher-skeleton-line" style:width="40%"></span>
										<span class="launcher-skeleton-line" style:width="25%"></span>
									</div>
								{/each}
							{:else if section.skeleton}
								{#each [0, 1, 2] as n}
									<div class="launcher-item is-video is-skeleton" aria-hidden="true">
										<div class="launcher-thumb-wrap launcher-skeleton-block"></div>
										<span class="launcher-skeleton-line"></span>
										<span class="launcher-skeleton-line is-short"></span>
									</div>
								{/each}
							{/if}
							{#each group.items as item, i (item.key)}
								{@const isSel = item.key === selectedKey}
								<!-- Keyboard lives on the search input (combobox + aria-activedescendant). -->
								<!-- svelte-ignore a11y_click_events_have_key_events -->
								<div
									id="{listId}-{item.key}"
									role="option"
									aria-selected={isSel}
									aria-label={layout === 'list' ? undefined : item.answer ? `${item.answer.from.value} = ${[item.answer.to, ...(item.answer.also || [])].map((r) => r.value).join(' = ')}` : [item.title, item.subtitle, item.badge].filter(Boolean).join(', ')}
									tabindex="-1"
									class="launcher-item {layout === 'grid' ? 'is-tile' : layout === 'poster' ? 'is-poster' : layout === 'tracks' ? 'is-track' : layout === 'video' ? 'is-video' : layout === 'answer' ? 'is-answer' : 'is-row'}"
									class:is-selected={isSel}
									use:scrollIntoView={isSel}
									use:enter={!back && 'is-rising'}
									style:--i={Math.min(i, 5)}
									onpointermove={() => { if (!isSel) onselect(item.key); }}
									onmousedown={(e) => e.preventDefault()}
									onclick={(e) => onrun(item, e)}
									onauxclick={(e) => { if (e.button === 1) { e.preventDefault(); onrun(item, e); } }}
								>
									{#if item.answer}
										<!-- Instant answer: the question on the left, the answer on the right. -->
										<div class="launcher-answer-side">
											<span class="launcher-answer-value">{item.answer.from.value}</span>
											<span class="launcher-answer-label">{item.answer.from.label}</span>
										</div>
										<svg class="launcher-answer-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg>
										<div class="launcher-answer-results">
											{#each [item.answer.to, ...(item.answer.also || [])] as result, j}
												<!-- Each value copies itself; the card copies the first. -->
												<button
													type="button"
													tabindex="-1"
													class="launcher-answer-side launcher-answer-copy"
													class:is-copied={answerCopied === j}
													title="Copy {result.value}"
													onclick={(e) => { e.stopPropagation(); oncopyanswer(item, j); }}
												>
													<span class="launcher-answer-value is-result">{result.value}</span>
													<span class="launcher-answer-label">{answerCopied === j ? '✓ Copied' : result.label}</span>
												</button>
											{/each}
										</div>
									{:else if layout === 'tracks'}
										<!-- Music: small square cover, title over details. -->
										<div class="launcher-icon-box launcher-track-art">
											{#if item.more}
												<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">{@html item.svg}</svg>
											{:else}
												<svg class="launcher-thumb-fallback" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">{@html resultIcon(item.kind, item.status)}</svg>
												{#if item.thumbnail}
													<img class="is-loading" use:thumbLoading src={item.thumbnail} alt="" loading="lazy" referrerpolicy="no-referrer" onerror={thumbFailed} />
												{/if}
												{#if item.play}
													<button
														type="button"
														class="launcher-art-action"
														tabindex="-1"
														aria-label="Play {item.title}"
														onmousedown={(e) => e.preventDefault()}
														onclick={(e) => { e.stopPropagation(); item.play.run(); }}
													>
														<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z"/></svg>
													</button>
												{/if}
											{/if}
										</div>
										<span class="launcher-text">
											<span class="launcher-title">{item.title}</span>
											<!-- An album or playlist that couldn't load says so in place of its details. -->
											{#if item.badge}<span class="launcher-subtitle is-error">{item.badge}</span>
											{:else if item.subtitle}<span class="launcher-subtitle">{item.subtitle}</span>{/if}
										</span>
									{:else if item.more && layout !== 'list'}
										<!-- A row of tiles ends on "+3 more", named under it like the rest. -->
										<div class="launcher-thumb-wrap launcher-more">{item.count ? `+${item.count} more` : item.title}</div>
										{#if item.count}
											<div class="launcher-poster-title">{item.title}</div>
											{#if item.subtitle}<div class="launcher-poster-sub">{item.subtitle}</div>{/if}
										{/if}
									{:else if layout === 'video'}
										<!-- Video: 16:9 thumbnail with its length, title, channel, then views and age. -->
										<div class="launcher-thumb-wrap">
											<svg class="launcher-thumb-fallback" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="m10 9 5 3-5 3z"/></svg>
											{#if item.thumbnail}
												<img class="is-loading" use:thumbLoading src={item.thumbnail} alt="" loading="lazy" referrerpolicy="no-referrer" onerror={thumbFailed} />
											{/if}
											{#if item.duration}<span class="launcher-duration">{item.duration}</span>{/if}
										</div>
										<div class="launcher-poster-title">{item.title}</div>
										{#if item.subtitle}<div class="launcher-poster-sub">{item.subtitle}</div>{/if}
										{#if item.info}<div class="launcher-poster-sub">{item.info}</div>{/if}
									{:else if layout === 'grid' || layout === 'poster'}
										<div class="launcher-thumb-wrap">
											{#if item.thumbnail}
												<img class="is-loading" use:thumbLoading src={item.thumbnail} alt="" loading="lazy" referrerpolicy="no-referrer" onerror={thumbFailed} />
											{/if}
											<svg class="launcher-thumb-fallback" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">{@html resultIcon(item.kind, item.status)}</svg>
											<!-- A poster with no art names its title on the tile, as a cover would. -->
											{#if layout === 'poster' && !item.thumbnail}<span class="launcher-poster-blank" aria-hidden="true">{item.title}</span>{/if}
											{#if item.play}
												<button
													type="button"
													class="launcher-art-action"
													tabindex="-1"
													aria-label="Play {item.title}"
													onmousedown={(e) => e.preventDefault()}
													onclick={(e) => { e.stopPropagation(); item.play.run(); }}
												>
													<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z"/></svg>
												</button>
											{:else if item.request}
												<button
													type="button"
													class="launcher-request"
													class:is-busy={item.request.busy}
													class:is-done={item.request.done}
													use:landed={item.request.done}
													tabindex="-1"
													disabled={item.request.busy || item.request.done}
													onmousedown={(e) => e.preventDefault()}
													onclick={(e) => { e.stopPropagation(); item.request.run?.(); }}
												>
													{#if item.request.busy}
														<span class="launcher-spinner" aria-hidden="true"></span>
													{:else if item.request.done}
														<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
													{:else}
														<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
													{/if}
													{item.request.busy ? 'Requesting' : item.request.label}
												</button>
											{/if}
											{#if item.badge}<span class="launcher-badge">{item.badge}</span>{/if}
											{#if item.source}<span class="launcher-source is-{item.source.style}" title={item.source.name}><img src={item.source.icon} alt={item.source.name} onerror={(e) => sourceIconFailed(e, item.source.fallback)} /></span>{/if}
										</div>
										{#if layout === 'poster' || item.tile}
											<div class="launcher-poster-title">{item.title}</div>
											{#if item.subtitle}<div class="launcher-poster-sub">{item.subtitle}</div>{/if}
										{/if}
									{:else}
										<span class="launcher-icon">
											{#if item.appIcon !== undefined}
												<AppIcon icon={item.appIcon} name={item.appName || item.title} size="w-[18px] h-[18px]" wrapSize="w-7 h-7" iconStyle={item.iconStyle || 'colored'} wrap />
											{:else if item.thumbnail}
												<span class="launcher-icon-box">
													<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">{@html resultIcon(item.kind, item.status)}</svg>
													<img class="is-loading" use:thumbLoading src={item.thumbnail} alt="" loading="lazy" referrerpolicy="no-referrer" onerror={thumbFailed} />
												</span>
											{:else}
												<span class="launcher-icon-box" style:color={item.color}>
													<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">{@html item.svg || resultIcon(item.kind, item.status)}</svg>
												</span>
											{/if}
										</span>
										<span class="launcher-text">
											<span class="launcher-title">{item.title}</span>
											{#if item.subtitle}<span class="launcher-subtitle">{item.subtitle}</span>{/if}
										</span>
										{#if item.progress}<span class="launcher-progress" class:is-done={item.progress.done === item.progress.total}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="m8 12 3 3 5-6"/></svg>{item.progress.done}/{item.progress.total} done</span>{/if}
										{#if item.tags?.length}
											<span class="launcher-tags">
												{#each item.tags.slice(0, 2) as tag}<span class="launcher-tag">{tag}</span>{/each}
											</span>
										{/if}
										<!-- Outside .launcher-tags so it still shows on phones. -->
										{#if item.badge}<span class="launcher-tag">{item.badge}</span>{/if}
										{#if item.accessory}<span class="launcher-accessory">{item.accessory}</span>{/if}
									{/if}
								</div>
							{/each}
						</div>
					{/each}
				</div>
			{/if}
		{/each}
		{#if !flat.length && emptyText && !sections.some((s) => s.loading)}
			<div class="launcher-empty">{emptyText}</div>
		{/if}
	</div>
	{/if}

	<!-- Footer bar: what Enter does, and where the rest of the actions live. -->
	<div class="launcher-footer">
		<!-- Enter still runs the detail view's first button, Play or Open; neither it nor the footer shows the ↵. -->
		{#if detail}
			<span class="launcher-footer-hint">
				<Keys keys="esc" /> Back{#if scrolls}{' '}<Keys keys="↑ ↓" /> Scroll{/if}
			</span>
			{#if panelActions.length}
				<button type="button" class="launcher-footer-btn" aria-expanded={panelOpen} onmousedown={(e) => e.preventDefault()} onclick={onpanel}>
					Actions <Keys keys="⌘ K" />
				</button>
			{/if}
		{:else}
		<span class="launcher-footer-hint">
			<Keys keys="↑ ↓" /> to move
		</span>
		{#if selected}
			<button type="button" class="launcher-footer-btn" onmousedown={(e) => e.preventDefault()} onclick={(e) => onrun(selected, e)}>
				{selected.actions[0]?.label || 'Open'} <Keys keys="↵" />
			</button>
			{#if selected.actions.length > 1}
				<span class="launcher-footer-sep"></span>
				<button type="button" class="launcher-footer-btn" aria-expanded={panelOpen} onmousedown={(e) => e.preventDefault()} onclick={onpanel}>
					Actions <Keys keys="⌘ K" />
				</button>
			{/if}
		{/if}
		{/if}
	</div>

	{#if panelOpen && panelActions.length}
		<div class="launcher-actions" role="menu" aria-label="Actions for {panelItem.title}" bind:offsetHeight={actionsHeight}>
			<div class="launcher-actions-title">{panelItem.title}</div>
			{#each panelActions as action, i}
				<button
					type="button"
					id="{listId}-action-{i}"
						role="menuitem"
					class="launcher-action"
					class:is-selected={i === panelIndex}
					onpointermove={() => (panelIndex = i)}
					onmousedown={(e) => e.preventDefault()}
					onclick={() => onaction(panelItem, action)}
				>
					<span>{action.label}</span>
					{#if action.hint}<span class="launcher-action-hint"><Keys keys={action.hint} /></span>{/if}
				</button>
			{/each}
		</div>
	{/if}
</div>
