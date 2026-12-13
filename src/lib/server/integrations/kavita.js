// Kavita integration.
//
// Surfaces:
//   - searchProviders.series — searches manga, comics and book series, with
//     their covers
//   - details — a series' cover beside its year, pages, status and how far
//     the user has read, its writers, genres and summary
//
// Auth is an Auth Key in the x-api-key header (Kavita 0.8.9 or later).
// Kavita 0.9.0's image routes reject a header-only key with a 400, so the
// cover request repeats it as ?apiKey=; that URL is built and fetched here,
// server-side, and never reaches the browser.

const SERIES_ID = /^\d{1,10}$/;

// Kavita's PublicationStatus, by number.
const STATUS = ['Ongoing', 'On hiatus', 'Completed', 'Cancelled', 'Ended'];

/** @type {import('./_types.js').IntegrationFile} */
export default ({ auth, fields, HttpError }) => ({
	contract: 1,
	id: 'kavita',
	name: 'Kavita',
	shortcut: 'kavita',
	description: 'Manga, comics and ebook reader',
	auth: auth.header('x-api-key', 'apiKey'),

	configSchema: [
		fields.url('Kavita'),
		fields.secret('apiKey', 'Auth Key', {
			help: '1. Open **Settings** → **Auth Keys / OPDS**\n2. Click **New**, name the key and pick an expiration\n3. Copy the key',
			helpUrl: { path: '/settings#clients', label: 'Open Kavita auth keys' }
		})
	],

	test: {
		path: '/api/plugin/authkey-expires',
		rejected: 'Auth Key rejected — check that it is valid and not expired',
		ok: (data) => {
			const expires = new Date(data?.expiresAt ?? NaN);
			return Number.isNaN(expires.getTime())
				? 'Connected'
				: `Connected — the key expires ${expires.toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' })}`;
		}
	},

	searchProviders: {
		series: {
			label: 'Series',
			kind: 'media',
			async query({ api, proxyUrl, query, limit }) {
				const trimmed = (query || '').trim();
				if (!trimmed) return { results: [] };
				// Kavita searches the user's libraries only; files and chapters
				// are left out, so only series come back.
				const res = await api.fetch('/api/search/search', {
					query: { queryString: trimmed, includeChapterAndFiles: 'false' },
					accept: 'application/json'
				});
				// A user with no libraries gets a 400 ("libraries-restricted").
				if (res.status === 400) return { results: [] };
				if (!res.ok) throw new HttpError(res);
				const data = await res.json();
				const series = (data?.series || [])
					.filter((s) => Number.isInteger(s?.seriesId) && Number.isInteger(s?.libraryId))
					.slice(0, Math.min(limit || 10, 25));
				return {
					results: series.map((s) => ({
						id: String(s.seriesId),
						title: s.localizedName || s.name || 'Untitled',
						subtitle: [s.libraryName, s.releaseYear > 0 ? String(s.releaseYear) : ''].filter(Boolean).join(' · '),
						thumbnail: proxyUrl('cover', String(s.seriesId)),
						href: `${api.base}/library/${s.libraryId}/series/${s.seriesId}`,
						openLabel: 'Open in Kavita',
						detail: { id: String(s.seriesId) }
					}))
				};
			}
		}
	},

	/**
	 * A series as Kavita shows it: the series and its metadata are two calls.
	 * The summary may be HTML (from an EPUB), sanitized in the browser.
	 */
	async details({ api, params }) {
		if (!SERIES_ID.test(params?.id || '')) return null;
		const [series, meta] = await Promise.all([
			api.get(`/api/series/${params.id}`),
			api.get('/api/series/metadata', { query: { seriesId: params.id } })
		]);
		if (!Number.isInteger(series?.id)) return null;
		const pages = series.pages || 0;
		const read = Math.min(series.pagesRead || 0, pages);
		return {
			title: series.localizedName || series.name || 'Untitled',
			facts: [
				series.libraryName || '',
				meta?.releaseYear > 0 ? String(meta.releaseYear) : '',
				pages ? `${pages.toLocaleString('en-US')} pages` : '',
				STATUS[meta?.publicationStatus] || '',
				!pages || !read ? '' : read === pages ? 'Read' : { text: `${Math.round((read / pages) * 100)}% read`, progress: read / pages }
			].filter(Boolean),
			chips: (meta?.genres || []).map((g) => g?.title).filter(Boolean).slice(0, 4),
			fields: [
				{ label: 'Writer', value: (meta?.writers || []).map((w) => w?.name).filter(Boolean).join(', ') },
				{ label: 'Publisher', value: (meta?.publishers || []).map((w) => w?.name).filter(Boolean).join(', ') }
			].filter((f) => f.value),
			html: meta?.summary || ''
		};
	},

	proxy: {
		// Not the toolkit's `image`: the key also goes in the query (see top).
		cover: {
			cacheControl: 'private, max-age=86400',
			async fetch({ api, config, params }) {
				const id = params.path?.[0];
				if (params.path?.length !== 1 || !SERIES_ID.test(id || '')) {
					return new Response('Invalid series id', { status: 400 });
				}
				return api.fetch('/api/image/series-cover', { query: { seriesId: id, apiKey: config.apiKey } });
			}
		}
	}
});
