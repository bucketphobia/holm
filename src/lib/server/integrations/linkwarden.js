// Linkwarden integration.
//
// Surfaces:
//   - searchProviders.links — searches links by name, URL, description and
//     tags (full text when the server runs Meilisearch)
//   - details — a link's preview beside its site, collection and date, with
//     its tags and description


const LINK_ID = /^\d+$/;

/** @type {import('./_types.js').IntegrationFile} */
export default ({ auth, fields, image }) => ({
	contract: 1,
	id: 'linkwarden',
	name: 'Linkwarden',
	// Dashboard Icons has Linkwarden only as PNG/WebP, and `di:` loads SVG;
	// its logo is a filled square, which the flat marks turn into a blank one.
	icon: '/api/icon/lucide/link',
	shortcut: 'lw',
	description: 'Collaborative bookmark manager with page archives',
	auth: auth.bearer('apiKey'),

	configSchema: [
		fields.url('Linkwarden'),
		fields.secret('apiKey', 'Access Token', {
			help: '1. Open **Settings** → **Access Tokens**\n2. Click **New Access Token**, name it and pick an expiry (or **No Expiration**)\n3. Copy the token',
			helpUrl: { path: '/settings/access-tokens', label: 'Open Linkwarden settings' }
		})
	],

	test: {
		path: '/api/v1/users/me',
		rejected: 'Access token rejected — check that it is valid and not expired',
		ok: (data) => (data?.response?.username ? `Connected as ${data.response.username}` : 'Connected')
	},

	searchProviders: {
		links: {
			label: 'Links',
			kind: 'bookmark',
			async query({ api, proxyUrl, query, limit }) {
				const trimmed = (query || '').trim();
				if (!trimmed) return { results: [] };
				const data = await api.get('/api/v1/search', { query: { searchQueryString: trimmed } });
				// The server pages at 50 and has no size parameter.
				const items = (data?.data?.links || []).slice(0, Math.min(limit || 10, 25));
				return {
					results: items.map((link) => {
						const tags = (link.tags || []).map((t) => t.name).filter(Boolean);
						const subtitle = [link.collection?.name, tags.join(', ')].filter(Boolean).join(' · ')
							|| link.description || '';
						const hasPreview = link.preview && link.preview !== 'unavailable';
						return {
							id: String(link.id),
							title: link.name || link.url || 'Untitled',
							subtitle: subtitle.slice(0, 120),
							thumbnail: hasPreview ? proxyUrl('preview', String(link.id)) : undefined,
							href: `${api.base}/links/${link.id}`,
							openLabel: 'Open in Linkwarden',
							original: hostOf(link.url) ? link.url : undefined,
							detail: LINK_ID.test(String(link.id)) ? { id: String(link.id) } : undefined
						};
					}),
					more: `${api.base}/search?${new URLSearchParams({ q: trimmed })}`
				};
			}
		}
	},

	/**
	 * A link as Linkwarden keeps it: the preview, the site, its collection and
	 * when it was saved, the tags and the description.
	 */
	async details({ api, proxyUrl, params }) {
		if (!LINK_ID.test(params?.id || '')) return null;
		const { response: link } = await api.get(`/api/v1/links/${params.id}`);
		if (!link?.id) return null;
		const site = hostOf(link.url);
		// The page's screenshot at full size, else the small preview.
		const photo = archived(link.image) ? proxyUrl('image', params.id) : archived(link.preview) ? proxyUrl('preview', params.id) : null;
		return {
			title: link.name || site || 'Untitled',
			...(photo ? { photo } : {}),
			fields: [
				{ label: 'Site', value: site },
				{ label: 'Collection', value: link.collection?.name || '' },
				{ label: 'Added', at: link.importDate || link.createdAt || '' }
			].filter((f) => f.value || f.at),
			chips: (link.tags || []).filter((t) => t?.name).map((t) => ({ text: t.name })),
			text: link.description || undefined
		};
	},

	proxy: {
		// format=1 is JPEG; preview=true asks for the small card image.
		preview: image({ match: LINK_ID, path: (id) => `/api/v1/archives/${id}?format=1&preview=true` }),
		image: image({ match: LINK_ID, path: (id) => `/api/v1/archives/${id}?format=1` })
	}
});

function hostOf(url) {
	try {
		const u = new URL(url);
		return /^https?:$/.test(u.protocol) ? u.hostname.replace(/^www\./, '') : '';
	} catch {
		return '';
	}
}

// Linkwarden names an archive's path, or 'unavailable' when it has none.
function archived(path) {
	return !!path && path !== 'unavailable';
}
