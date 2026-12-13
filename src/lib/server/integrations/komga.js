// Komga integration.
//
// Surfaces:
//   - searchProviders.series — full-text search over comics, manga and book
//     series, with their covers
//   - details — a series' cover beside its books, year, status and how many
//     the user has read, its writers, publisher, genres and summary
//
// Needs Komga 1.20 or later: that is when the REST API took X-API-Key.

// Komga ids are TSIDs: letters and digits only.
const SERIES_ID = /^[A-Za-z0-9]{1,32}$/;

const STATUS = { ONGOING: 'Ongoing', ENDED: 'Ended', ABANDONED: 'Abandoned', HIATUS: 'On hiatus' };

/** @type {import('./_types.js').IntegrationFile} */
export default ({ auth, fields, image }) => ({
	contract: 1,
	id: 'komga',
	name: 'Komga',
	shortcut: 'komga',
	description: 'Comics, manga and ebook server',
	auth: auth.header('X-API-Key', 'apiKey'),

	configSchema: [
		fields.url('Komga'),
		fields.apiKey({
			help: '1. Open **Account Settings** → **API Keys**\n2. Click **Generate API key**, name it\n3. Copy the key — Komga shows it only once',
			helpUrl: { path: '/account/api-keys', label: 'Open Komga API keys' }
		})
	],

	test: {
		path: '/api/v2/users/me',
		rejected: 'API key rejected — check that it is valid',
		ok: (me) => (me?.email ? `Connected as ${me.email}` : 'Connected')
	},

	searchProviders: {
		series: {
			label: 'Series',
			kind: 'media',
			async query({ api, proxyUrl, query, limit }) {
				const trimmed = (query || '').trim();
				if (!trimmed) return { results: [] };
				// A full-text search is sorted by relevance unless a sort is given.
				const data = await api.post('/api/v1/series/list', { fullTextSearch: trimmed }, {
					query: { size: Math.min(limit || 10, 25) }
				});
				return {
					results: (data?.content || []).filter((s) => SERIES_ID.test(String(s?.id))).map((series) => ({
						id: series.id,
						title: series.metadata?.title || series.name || 'Untitled',
						subtitle: subtitleFor(series),
						thumbnail: proxyUrl('thumbnail', series.id),
						href: `${api.base}/series/${series.id}`,
						openLabel: 'Open in Komga',
						detail: { id: series.id }
					})),
					more: `${api.base}/search?${new URLSearchParams({ q: trimmed })}`
				};
			}
		}
	},

	/** A series as Komga shows it; the summary is plain text. */
	async details({ api, params }) {
		if (!SERIES_ID.test(params?.id || '')) return null;
		const series = await api.get(`/api/v1/series/${params.id}`);
		if (!series?.id) return null;
		const meta = series.metadata || {};
		const count = series.booksCount || 0;
		const read = series.booksReadCount || 0;
		const writers = (series.booksMetadata?.authors || []).filter((a) => a?.role === 'writer').map((a) => a.name);
		return {
			title: meta.title || series.name || 'Untitled',
			facts: [
				count ? `${count} book${count === 1 ? '' : 's'}` : '',
				series.booksMetadata?.releaseDate?.slice(0, 4) || '',
				STATUS[meta.status] || '',
				!count || !read ? '' : read === count ? 'Read' : `${read} of ${count} read`
			].filter(Boolean),
			chips: (meta.genres || []).slice(0, 4),
			fields: [
				{ label: 'Writer', value: [...new Set(writers.filter(Boolean))].join(', ') },
				{ label: 'Publisher', value: meta.publisher || '' }
			].filter((f) => f.value),
			text: meta.summary || series.booksMetadata?.summary || ''
		};
	},

	proxy: {
		thumbnail: image({
			match: SERIES_ID,
			path: (id) => `/api/v1/series/${id}/thumbnail`,
			cacheControl: 'private, max-age=86400'
		})
	}
});

// "12 books · Author · 2019"
function subtitleFor(series) {
	const count = series.booksCount;
	const books = count ? `${count} book${count === 1 ? '' : 's'}` : '';
	const author = series.booksMetadata?.authors?.find((a) => a?.role === 'writer')?.name
		|| series.booksMetadata?.authors?.[0]?.name;
	const year = series.booksMetadata?.releaseDate?.slice(0, 4);
	return [books, author, year].filter(Boolean).join(' · ');
}
