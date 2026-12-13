// Plex integration.
//
// Surfaces:
//   - searchProviders.media — searches movies, shows, artists and albums
//
// Auth is Plex's PIN flow: Holm shows a code, the user enters it at
// plex.tv/link while signed in to Plex, and Holm receives that account's
// token. Holm trades it straight away for the access token of the one server
// at the configured URL and keeps only that. For a server shared with the
// user, that is a server-only token. For a server the user owns, Plex hands
// back the account token itself, so the stored row is as sensitive as the
// Plex account. Revoking means removing the "Holm" device in Plex.

const PLEX_TV = 'https://plex.tv';

// Hub types searched, and how each one reads in the subtitle. Episodes and
// tracks are left out: a title search matches dozens of them.
const ITEM_TYPES = {
	movie: 'Movie',
	show: 'Show',
	artist: 'Artist',
	album: 'Album'
};

// Posters render 174 CSS px tall; 3x covers phone screens.
const POSTER_HEIGHT = 520;

const THUMB = /^\/library\/metadata\/(\d+)\/thumb\/(\d+)$/;
const ART = /^\/library\/metadata\/(\d+)\/art\/(\d+)$/;
const VIDEO_TYPES = new Set(['movie', 'show']);
const DIGITS = /^\d+$/;
// A proxied image: "<ratingKey>-<version>".
const IMAGE_ID = /^\d+-\d+$/;

/** @type {import('./_types.js').IntegrationFile} */
export default ({ fields, image, HttpError }) => ({
	contract: 1,
	id: 'plex',
	name: 'Plex',
	shortcut: 'plex',
	description: 'Media server — search movies, shows and music',
	auth: (config) => plexHeaders({ ...config, token: config.accessToken }),

	configSchema: [
		fields.url('Plex'),
		// Filled in by the PIN flow, never typed.
		{ key: 'accessToken', type: 'secret', label: 'Access token', required: true, hidden: true },
		{ key: 'machineId', type: 'text', label: 'Server id', hidden: true },
		{ key: 'clientId', type: 'text', label: 'Client id', hidden: true },
		{ key: 'userName', type: 'text', label: 'User', hidden: true }
	],

	signIn: {
		label: 'Sign in with Plex',
		help: 'Go to [plex.tv/link](https://plex.tv/link), sign in to Plex if asked, and enter this code.',

		async start({ api, fetch }) {
			const base = api.base;
			// One client id per sign-in, so it shows as its own "Holm" entry
			// under Authorized Devices in Plex.
			const clientId = `holm-${crypto.randomUUID()}`;
			const identity = await fetch(`${base}/identity`, { headers: withJson(plexHeaders({ clientId })) });
			if (!identity.ok) return { error: `Plex returned ${identity.status} — is the URL right?` };
			const machineId = (await identity.json())?.MediaContainer?.machineIdentifier;
			if (!machineId) return { error: 'That URL didn’t answer like a Plex server' };

			const res = await fetch(`${PLEX_TV}/api/v2/pins`, { method: 'POST', headers: withJson(plexHeaders({ clientId })) });
			if (!res.ok) return { error: `Couldn’t get a code from plex.tv (${res.status})` };
			const pin = await res.json();
			if (!pin?.id || !pin?.code) return { error: 'plex.tv sent an unexpected reply' };
			return { code: String(pin.code), link: `${PLEX_TV}/link`, state: { pinId: pin.id, clientId, machineId } };
		},

		async poll({ state, fetch }) {
			const headers = withJson(plexHeaders({ clientId: state.clientId }));
			const res = await fetch(`${PLEX_TV}/api/v2/pins/${encodeURIComponent(state.pinId)}`, { headers });
			if (res.status === 404) return { status: 'error', error: 'The code expired — start again' };
			if (!res.ok) return { status: 'error', error: `plex.tv returned ${res.status}` };
			const accountToken = (await res.json())?.authToken;
			if (!accountToken) return { status: 'pending' };

			const signedIn = withJson(plexHeaders({ clientId: state.clientId, token: accountToken }));
			const resources = await fetch(`${PLEX_TV}/api/v2/resources?includeHttps=1`, { headers: signedIn });
			if (!resources.ok) return { status: 'error', error: `Couldn’t list your Plex servers (${resources.status})` };
			const server = ((await resources.json()) || []).find((r) => r?.clientIdentifier === state.machineId);
			if (!server?.accessToken) {
				return { status: 'error', error: 'This Plex account has no access to that server' };
			}
			const user = await fetch(`${PLEX_TV}/api/v2/user`, { headers: signedIn });
			const me = user.ok ? await user.json() : null;
			return {
				status: 'done',
				// Seerr checks the account token with plex.tv, and for a shared
				// server the stored token is server-only, so lend it the account
				// token for this one connect.
				forLinked: { accessToken: accountToken },
				config: {
					accessToken: server.accessToken,
					machineId: state.machineId,
					clientId: state.clientId,
					userName: me?.username || me?.title || ''
				}
			};
		}
	},

	async test({ api, config }) {
		if (!config?.url || !config?.accessToken) {
			return { ok: false, message: 'Sign in with Plex first' };
		}
		try {
			const res = await api.fetch('/library/sections', { accept: 'application/json' });
			if (!res.ok) {
				if (res.status === 401 || res.status === 403) {
					return { ok: false, message: 'Plex no longer accepts this sign-in — sign in again' };
				}
				return { ok: false, message: new HttpError(res).message };
			}
			return { ok: true, message: `Signed in as ${config.userName || 'Plex user'}` };
		} catch (err) {
			return { ok: false, message: `Connection failed: ${err.message}` };
		}
	},

	searchProviders: {
		media: {
			label: 'Media',
			kind: 'media',
			shelf: 'video',
			async query({ api, proxyUrl, config, query, limit }) {
				if (!config?.accessToken) return { results: [] };
				const trimmed = (query || '').trim();
				if (!trimmed) return { results: [] };

				const base = api.base;
				const max = Math.min(limit || 10, 25);
				// Results come back grouped into hubs, one per type; limit is per hub.
				const data = await api.get('/hubs/search', { query: { query: trimmed, limit: max, includeGuids: 1 } });
				const items = (data?.MediaContainer?.Hub || [])
					.filter((hub) => ITEM_TYPES[hub.type])
					.flatMap((hub) => hub.Metadata || [])
					.filter((item) => ITEM_TYPES[item.type] && DIGITS.test(String(item.ratingKey)))
					.slice(0, max);
				return {
					results: items.map((item) => {
						const thumb = THUMB.exec(item.thumb || '');
						const key = encodeURIComponent(`/library/metadata/${item.ratingKey}`);
						return {
							id: String(item.ratingKey),
							title: item.title || 'Untitled',
							subtitle: subtitleFor(item),
							thumbnail: thumb ? proxyUrl('image', `${thumb[1]}-${thumb[2]}`) : undefined,
							href: `${base}/web/index.html#!/server/${encodeURIComponent(config.machineId || '')}/details?key=${key}`,
							// Movies and shows open a detail view; Play is its button.
							...(VIDEO_TYPES.has(item.type) ? { openLabel: 'Play', detail: { ratingKey: String(item.ratingKey) } } : {}),
							meta: { tmdb: tmdbKey(item) }
						};
					})
				};
			}
		}
	},

	async details({ api, proxyUrl, params }) {
		const ratingKey = params?.ratingKey;
		if (typeof ratingKey !== 'string' || !DIGITS.test(ratingKey)) return null;
		const item = (await api.get(`/library/metadata/${ratingKey}`))?.MediaContainer?.Metadata?.[0];
		if (!VIDEO_TYPES.has(item?.type)) return null;
		const minutes = item.duration ? Math.round(item.duration / 60000) : 0;
		const seasons = item.type === 'show' && item.childCount ? `${item.childCount} season${item.childCount === 1 ? '' : 's'}` : '';
		const thumb = THUMB.exec(item.thumb || '');
		const art = ART.exec(item.art || '');
		const rating = Math.round((item.audienceRating || item.rating || 0) * 10) / 10;
		return {
			title: item.title || 'Untitled',
			facts: [ITEM_TYPES[item.type], item.year && String(item.year), seasons, formatRuntime(minutes), rating && { rating }].filter(Boolean),
			chips: (item.Genre || []).map((g) => g?.tag).filter(Boolean).slice(0, 4),
			tagline: item.tagline || '',
			text: item.summary || '',
			cast: (item.Role || []).map((r) => r?.tag).filter(Boolean).slice(0, 8),
			thumbnail: thumb ? proxyUrl('image', `${thumb[1]}-${thumb[2]}`) : undefined,
			backdrop: art ? proxyUrl('art', `${art[1]}-${art[2]}`) : undefined
		};
	},

	proxy: {
		// Background art for the detail view.
		art: image({ match: IMAGE_ID, cacheControl: 'private, max-age=86400', path: (id) => transcode(id, 'art', 780, 439) }),
		// Poster / cover for an item, scaled down by Plex's transcoder.
		image: image({
			match: IMAGE_ID,
			cacheControl: 'private, max-age=86400',
			path: (id) => transcode(id, 'thumb', Math.round((POSTER_HEIGHT * 2) / 3), POSTER_HEIGHT)
		})
	}
});

// The path of Plex's image transcoder for "<ratingKey>-<version>".
function transcode(id, kind, width, height) {
	const [ratingKey, version] = id.split('-');
	const qs = new URLSearchParams({
		url: `/library/metadata/${ratingKey}/${kind}/${version}`,
		width: String(width),
		height: String(height),
		minSize: '1'
	});
	return `/photo/:/transcode?${qs}`;
}

function formatRuntime(minutes) {
	if (!minutes) return '';
	const h = Math.floor(minutes / 60);
	return h ? `${h}h ${minutes % 60}m` : `${minutes}m`;
}

// plex.tv and the server both want client details on every call.
function plexHeaders({ clientId, token }) {
	const headers = {
		'X-Plex-Product': 'Holm',
		'X-Plex-Device-Name': 'Holm',
		'X-Plex-Client-Identifier': clientId || 'holm'
	};
	if (token) headers['X-Plex-Token'] = token;
	return headers;
}

function withJson(headers) {
	return { ...headers, accept: 'application/json' };
}

// Lets a Seerr result for the same title stand in for this one.
function tmdbKey(item) {
	const type = item.type === 'movie' ? 'movie' : item.type === 'show' ? 'tv' : null;
	const guid = (item.Guid || []).map((g) => /^tmdb:\/\/(\d+)$/.exec(g?.id || '')).find(Boolean);
	return type && guid ? `${type}:${guid[1]}` : undefined;
}

// "Movie · 2019", "Album · Artist · 2020"
function subtitleFor(item) {
	const parts = [ITEM_TYPES[item.type]];
	if (item.type === 'album' && item.parentTitle) parts.push(item.parentTitle);
	if (item.year) parts.push(String(item.year));
	return parts.filter(Boolean).join(' · ');
}

