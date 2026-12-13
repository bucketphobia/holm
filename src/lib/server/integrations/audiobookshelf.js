// Audiobookshelf integration.
//
// Surfaces:
//   - searchProviders.books — searches audiobooks and podcasts in every
//     library the user can see
//   - details — a book's cover beside its length, progress, author, narrator
//     and series, and its description; a podcast's with its episodes
//
// Auth is an API key sent as a bearer token. Audiobookshelf applies that
// user's library access to every call.

// A server with many libraries would fan out one search per library; past
// this many, the extra ones are skipped.
const MAX_LIBRARIES = 6;

// Covers render 174 CSS px tall; 3x covers phone screens.
const COVER_SIZE = 520;

const ITEM_ID = /^[A-Za-z0-9-]+$/;

/** @type {import('./_types.js').IntegrationFile} */
export default ({ auth, fields, image }) => ({
	contract: 1,
	id: 'audiobookshelf',
	name: 'Audiobookshelf',
	shortcut: 'abs',
	description: 'Audiobooks and podcasts — search your libraries',
	auth: auth.bearer('apiKey'),

	configSchema: [
		fields.url('Audiobookshelf', { placeholder: 'https://audiobooks.example.com' }),
		fields.apiKey({
			help: '1. An admin opens **Settings → API Keys** and clicks **Add API Key**\n2. Under **Act on behalf of**, pick your user\n3. Copy the key — it is shown once\n\nOn versions before 2.26, copy the **API token** from your account page instead.',
			helpUrl: { path: '/config/api-keys', label: 'Open Audiobookshelf API keys' }
		})
	],

	test: {
		path: '/api/me',
		rejected: 'API key rejected — check that it is valid',
		ok: (me) => `Signed in as ${me?.username || 'Audiobookshelf user'}`
	},

	searchProviders: {
		books: {
			label: 'Books',
			kind: 'media',
			async query({ api, proxyUrl, query, limit }) {
				const trimmed = (query || '').trim();
				if (!trimmed) return { results: [] };

				const max = Math.min(limit || 10, 25);
				const libraries = ((await api.get('/api/libraries'))?.libraries || []).slice(0, MAX_LIBRARIES);
				const perLibrary = await Promise.all(
					libraries.map(async (lib) => {
						const res = await api.fetch(`/api/libraries/${encodeURIComponent(lib.id)}/search`, {
							query: { q: trimmed, limit: max },
							accept: 'application/json'
						});
						if (!res.ok) return [];
						const found = await res.json();
						return [...(found?.book || []), ...(found?.podcast || [])].map((m) => m.libraryItem);
					})
				);
				const items = perLibrary.flat().filter((item) => item?.id && ITEM_ID.test(item.id));
				return {
					results: items.slice(0, max).map((item) => {
						const meta = item.media?.metadata || {};
						const isPodcast = item.mediaType === 'podcast';
						return {
							id: item.id,
							title: meta.title || 'Untitled',
							subtitle: [isPodcast ? 'Podcast' : 'Audiobook', isPodcast ? meta.author : meta.authorName]
								.filter(Boolean)
								.join(' · '),
							thumbnail: item.media?.coverPath ? proxyUrl('cover', item.id, { ts: item.updatedAt || '' }) : undefined,
							href: `${api.base}/item/${item.id}`,
							openLabel: 'Open in Audiobookshelf',
							detail: { id: item.id },
							meta: { square: true, type: isPodcast ? 'Podcast' : 'Audiobook' }
						};
					})
				};
			}
		}
	},

	/**
	 * An audiobook or a podcast as Audiobookshelf shows it, with how far the
	 * user has listened. The description is HTML, sanitized in the browser.
	 */
	async details({ api, params }) {
		if (!ITEM_ID.test(params?.id || '')) return null;
		const item = await api.get(`/api/items/${params.id}`, { query: { expanded: 1, include: 'progress' } });
		if (!item?.id) return null;
		const meta = item.media?.metadata || {};
		const isPodcast = item.mediaType === 'podcast';
		const episodes = item.media?.episodes?.length || 0;
		const progress = item.userMediaProgress;
		const series = (meta.series || []).filter((s) => s?.name).map((s) => (s.sequence ? `${s.name} #${s.sequence}` : s.name));
		return {
			title: meta.title || 'Untitled',
			facts: [
				isPodcast ? 'Podcast' : 'Audiobook',
				String(meta.publishedYear || meta.releaseDate?.slice(0, 4) || ''),
				isPodcast ? (episodes ? `${episodes} episode${episodes === 1 ? '' : 's'}` : '') : formatHours(item.media?.duration),
				progress?.isFinished ? 'Finished' : progress?.progress > 0 ? { text: `${Math.round(progress.progress * 100)}% listened`, progress: progress.progress } : ''
			].filter(Boolean),
			chips: (meta.genres || []).slice(0, 4),
			fields: [
				{ label: 'Author', value: isPodcast ? meta.author || '' : (meta.authors || []).map((a) => a?.name).filter(Boolean).join(', ') || meta.authorName || '' },
				{ label: 'Narrated by', value: (meta.narrators || []).filter(Boolean).join(', ') || meta.narratorName || '' },
				{ label: 'Series', value: series.join(', ') },
				{ label: 'Publisher', value: meta.publisher || '' }
			].filter((f) => f.value),
			html: meta.description || ''
		};
	},

	proxy: {
		cover: image({ match: ITEM_ID, path: (id) => `/api/items/${id}/cover?width=${COVER_SIZE}`, cacheControl: 'private, max-age=86400' })
	}
});

// 45000 → "12h 30m"; under an hour, "45m".
function formatHours(seconds) {
	const minutes = Math.round((Number(seconds) || 0) / 60);
	if (!minutes) return '';
	const h = Math.floor(minutes / 60);
	return h ? `${h}h ${minutes % 60}m` : `${minutes}m`;
}
