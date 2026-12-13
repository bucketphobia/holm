// Miniflux integration.
//
// Surfaces:
//   - searchProviders.articles — full-text search over the user's feed entries
//   - details — an article in full, marked read on opening, as Miniflux's own
//     reader does
//   - actions.star, actions.read — star or unstar it, mark it read or unread

// Entry IDs are Miniflux's row numbers.
const ENTRY_ID = /^\d{1,18}$/;

/** @type {import('./_types.js').IntegrationFile} */
export default ({ auth, fields }) => ({
	contract: 1,
	id: 'miniflux',
	name: 'Miniflux',
	shortcut: 'rss',
	description: 'Minimalist feed reader',
	auth: auth.header('X-Auth-Token', 'apiKey'),

	configSchema: [
		fields.url('Miniflux'),
		fields.apiKey({
			help: '1. Open **Settings** → **API Keys**\n2. Click **Create a new API key**, name it and save\n3. Copy the token',
			helpUrl: { path: '/keys', label: 'Open Miniflux API keys' }
		})
	],

	test: {
		path: '/v1/me',
		rejected: 'API key rejected — check that it is valid',
		ok: (data) => (data?.username ? `Connected as ${data.username}` : 'Connected')
	},

	searchProviders: {
		articles: {
			label: 'Articles',
			kind: 'article',
			async query({ api, proxyUrl, query, limit }) {
				const trimmed = (query || '').trim();
				if (!trimmed) return { results: [] };
				// The API sorts by date before rank, so the newest matches come first.
				const data = await api.get('/v1/entries', {
					query: { search: trimmed, limit: Math.min(limit || 10, 25), order: 'published_at', direction: 'desc' }
				});
				return {
					results: (data?.entries || []).map((entry) => {
						const iconId = entry.feed?.icon?.icon_id;
						const date = formatDate(entry.published_at);
						return {
							id: String(entry.id),
							title: entry.title || entry.url || 'Untitled',
							subtitle: [entry.feed?.title, date].filter(Boolean).join(' · ').slice(0, 120),
							thumbnail: iconId ? proxyUrl('icon', String(iconId)) : undefined,
							// The article itself; a click opens it in place.
							href: /^https?:\/\//.test(entry.url || '') ? entry.url : `${api.base}/search/entry/${entry.id}?${new URLSearchParams({ q: trimmed })}`,
							openLabel: /^https?:\/\//.test(entry.url || '') ? 'Open original' : 'Open in Miniflux',
							detail: { id: String(entry.id) }
						};
					}),
					more: `${api.base}/search?${new URLSearchParams({ q: trimmed })}`
				};
			}
		}
	},

	/**
	 * An article in full: its feed, author, date and reading time, then the
	 * text. Opening it marks it read, and the Read button marks it unread again.
	 */
	async details({ api, proxyUrl, params }) {
		if (!ENTRY_ID.test(params?.id || '')) return null;
		const entry = await api.get(`/v1/entries/${params.id}`);
		if (entry.status === 'unread') await setStatus(api, params.id, 'read');
		const iconId = entry.feed?.icon?.icon_id;
		return {
			title: entry.title || entry.url || 'Untitled',
			thumbnail: iconId ? proxyUrl('icon', String(iconId)) : undefined,
			facts: [
				entry.feed?.title || '',
				entry.author ? `by ${entry.author}` : '',
				entry.published_at ? { at: entry.published_at } : '',
				entry.reading_time > 0 ? `${entry.reading_time} min read` : ''
			].filter(Boolean),
			html: entry.content || '',
			toggles: [
				{ key: 'star', label: 'Star', on: !!entry.starred, params: { id: params.id } },
				{ key: 'read', label: 'Read', on: true, params: { id: params.id } }
			]
		};
	},

	actions: {
		// Miniflux only flips the star, so it is read first and flipped only
		// when it isn't already as asked.
		star: {
			async run({ api, params }) {
				const { id, on } = params || {};
				if (!ENTRY_ID.test(id || '') || typeof on !== 'boolean') return { ok: false, message: 'Invalid article' };
				return saved(async () => {
					const entry = await api.get(`/v1/entries/${id}`);
					if (!!entry.starred !== on) await api.put(`/v1/entries/${id}/bookmark`);
				});
			}
		},
		read: {
			async run({ api, params }) {
				const { id, on } = params || {};
				if (!ENTRY_ID.test(id || '') || typeof on !== 'boolean') return { ok: false, message: 'Invalid article' };
				return saved(() => setStatus(api, id, on ? 'read' : 'unread'));
			}
		}
	},

	proxy: {
		// Not the toolkit's `image`: the API returns the icon as JSON with a
		// data URL, not as an image.
		icon: {
			cacheControl: 'private, max-age=86400',
			async fetch({ api, params }) {
				const id = params.path?.[0];
				if (!id || !/^\d+$/.test(id)) {
					return new Response('Invalid icon id', { status: 400 });
				}
				const res = await api.fetch(`/v1/icons/${id}`, { accept: 'application/json' });
				if (!res.ok) return new Response(null, { status: res.status });
				const icon = await res.json();
				const match = /^(?:data:)?([\w.+-]+\/[\w.+-]+);base64,(.*)$/s.exec(icon?.data || '');
				if (!match) return new Response('Unexpected icon format', { status: 502 });
				return new Response(Buffer.from(match[2], 'base64'), {
					status: 200,
					headers: { 'content-type': match[1] }
				});
			}
		}
	}
});

function setStatus(api, id, status) {
	return api.put('/v1/entries', { entry_ids: [Number(id)], status });
}

// A write's result: no answer at all reads as a connection error, a refused
// key as one, and any other answer keeps its status.
async function saved(write) {
	try {
		await write();
		return { ok: true, message: 'Saved' };
	} catch (err) {
		if (err?.status === 401 || err?.status === 403) return { ok: false, message: 'Miniflux refused the change. Check the API key.' };
		if (err?.status === 404) return { ok: false, message: 'This article is gone from Miniflux' };
		if (err?.status) return { ok: false, message: `Miniflux answered ${err.status}` };
		return { ok: false, message: 'Can’t reach Miniflux. Check the connection.' };
	}
}

function formatDate(iso) {
	const d = iso ? new Date(iso) : null;
	if (!d || Number.isNaN(d.getTime())) return '';
	return d.toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' });
}
