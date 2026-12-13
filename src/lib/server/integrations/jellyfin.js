// Jellyfin integration.
//
// Surfaces:
//   - searchProviders.media — searches movies, shows, episodes, albums and artists
//
// Auth is Quick Connect: Holm shows a code, the user approves it in their
// own Jellyfin session, and Holm keeps that user's access token. No API key
// (those are server-wide and see every library) and no password (Jellyfin
// signs in with the LLDAP password, which unlocks every other app too).
// Tokens go in `Authorization: MediaBrowser …, Token="..."`; the X-Emby-Token
// header and api_key query param are legacy and off by default in 12.0.

// Item kinds searched, and how each one reads in the subtitle. Episodes are
// left out: a title search matches dozens of them and buries the show.
const ITEM_TYPES = {
	Movie: 'Movie',
	Series: 'Show',
	MusicAlbum: 'Album',
	MusicArtist: 'Artist'
};

const VIDEO_TYPES = new Set(['Movie', 'Series']);

// Posters render 174 CSS px tall; 3x covers phone screens.
const POSTER_HEIGHT = 520;

// Jellyfin item ids are GUIDs, serialised as 32 hex chars (or dashed).
const ITEM_ID = /^(?:[0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/** @type {import('./_types.js').IntegrationFile} */
export default ({ fields, image, HttpError }) => ({
	contract: 1,
	id: 'jellyfin',
	name: 'Jellyfin',
	shortcut: 'jf',
	description: 'Media server — search movies, shows and music',
	auth: (config) => authHeaders(config),

	configSchema: [
		fields.url('Jellyfin'),
		// Filled in by Quick Connect, never typed.
		{ key: 'accessToken', type: 'secret', label: 'Access token', required: true, hidden: true },
		{ key: 'userId', type: 'text', label: 'User id', hidden: true },
		{ key: 'userName', type: 'text', label: 'User', hidden: true },
		{ key: 'deviceId', type: 'text', label: 'Device id', hidden: true }
	],

	signIn: {
		label: 'Sign in with Quick Connect',
		help: 'In Jellyfin, open your **profile → Quick Connect** and enter this code.',

		async start({ api, fetch }) {
			const base = api.base;
			// One device id per sign-in: Jellyfin keeps one session per device,
			// so this shows up as its own "Holm" entry under Devices.
			const deviceId = `holm-${crypto.randomUUID()}`;
			const headers = { ...authHeaders({ deviceId }), accept: 'application/json' };
			const enabled = await fetch(`${base}/QuickConnect/Enabled`, { headers });
			if (!enabled.ok) return { error: `Jellyfin returned ${enabled.status} — is the URL right?` };
			if ((await enabled.json()) !== true) {
				return { error: 'Quick Connect is turned off on this server (Dashboard → General → Quick Connect)' };
			}
			const res = await fetch(`${base}/QuickConnect/Initiate`, { method: 'POST', headers });
			if (!res.ok) return { error: `Couldn’t start Quick Connect (${res.status})` };
			const data = await res.json();
			if (!data?.Secret || !data?.Code) return { error: 'Jellyfin sent an unexpected reply' };
			return { code: String(data.Code), link: `${base}/web/#/quickconnect`, state: { secret: data.Secret, deviceId } };
		},

		async poll({ api, state, fetch }) {
			const base = api.base;
			const headers = { ...authHeaders({ deviceId: state.deviceId }), accept: 'application/json' };
			const res = await fetch(`${base}/QuickConnect/Connect?secret=${encodeURIComponent(state.secret)}`, { headers });
			// Jellyfin forgets a code after ~10 minutes and then 404s it.
			if (res.status === 404) return { status: 'error', error: 'The code expired — start again' };
			if (!res.ok) return { status: 'error', error: `Jellyfin returned ${res.status}` };
			if (!(await res.json())?.Authenticated) return { status: 'pending' };

			const auth = await fetch(`${base}/Users/AuthenticateWithQuickConnect`, {
				method: 'POST',
				headers: { ...headers, 'content-type': 'application/json' },
				body: JSON.stringify({ Secret: state.secret })
			});
			if (!auth.ok) return { status: 'error', error: `Sign-in failed (${auth.status})` };
			const session = await auth.json();
			if (!session?.AccessToken || !session?.User?.Id) {
				return { status: 'error', error: 'Jellyfin sent an unexpected reply' };
			}
			return {
				status: 'done',
				config: {
					accessToken: session.AccessToken,
					userId: session.User.Id,
					userName: session.User.Name || '',
					deviceId: state.deviceId
				}
			};
		}
	},

	// Ends the Holm session in Jellyfin, so the token stops working.
	async signOut({ api, config }) {
		if (!config?.url || !config?.accessToken) return;
		await api.fetch('/Sessions/Logout', { method: 'POST', accept: 'application/json' });
	},

	async test({ api, config }) {
		if (!config?.url || !config?.accessToken) {
			return { ok: false, message: 'Sign in with Quick Connect first' };
		}
		try {
			const res = await api.fetch('/Users/Me', { accept: 'application/json' });
			if (!res.ok) {
				if (res.status === 401 || res.status === 403) {
					return { ok: false, message: 'Session ended in Jellyfin — sign in again' };
				}
				return { ok: false, message: new HttpError(res).message };
			}
			const me = await res.json();
			return { ok: true, message: `Signed in as ${me?.Name || config.userName || 'Jellyfin user'}` };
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
				// /Items with userId applies that user's library access and
				// parental rating. Everything else we read (year, album artist,
				// image tags, ServerId) is in the default DTO.
				const params = new URLSearchParams({
					userId: config.userId || '',
					searchTerm: trimmed,
					Recursive: 'true',
					IncludeItemTypes: Object.keys(ITEM_TYPES).join(','),
					Limit: String(Math.min(limit || 10, 25)),
					EnableTotalRecordCount: 'false',
					Fields: 'ProviderIds',
					EnableImageTypes: 'Primary',
					ImageTypeLimit: '1'
				});
				const data = await api.get(`/Items?${params}`);
				const items = data?.Items || [];
				return {
					results: items.map((item) => {
						const imageId = primaryImageId(item);
						const server = item.ServerId ? `&serverId=${encodeURIComponent(item.ServerId)}` : '';
						return {
							id: item.Id,
							title: item.Name || 'Untitled',
							subtitle: subtitleFor(item),
							thumbnail: imageId ? proxyUrl('image', imageId, { maxHeight: POSTER_HEIGHT }) : undefined,
							href: `${base}/web/#/details?id=${encodeURIComponent(item.Id)}${server}`,
							// Movies and shows open a detail view; Play is its button.
							...(VIDEO_TYPES.has(item.Type) ? { openLabel: 'Play', detail: { id: item.Id } } : {}),
							meta: { tmdb: tmdbKey(item) }
						};
					})
				};
			}
		}
	},

	async details({ api, proxyUrl, config, params }) {
		const id = params?.id;
		if (typeof id !== 'string' || !ITEM_ID.test(id)) return null;
		// userId applies the user's library access, as in search.
		const item = await api.get(`/Items/${id}?userId=${encodeURIComponent(config.userId || '')}`);
		if (!VIDEO_TYPES.has(item?.Type)) return null;
		const minutes = item.RunTimeTicks ? Math.round(item.RunTimeTicks / 600000000) : 0;
		const seasons = item.Type === 'Series' && item.ChildCount ? `${item.ChildCount} season${item.ChildCount === 1 ? '' : 's'}` : '';
		const imageId = primaryImageId(item);
		const rating = item.CommunityRating ? Math.round(item.CommunityRating * 10) / 10 : 0;
		return {
			title: item.Name || 'Untitled',
			facts: [ITEM_TYPES[item.Type], item.ProductionYear && String(item.ProductionYear), seasons, formatRuntime(minutes), rating && { rating }].filter(Boolean),
			chips: (item.Genres || []).slice(0, 4),
			tagline: item.Taglines?.[0] || '',
			text: item.Overview || '',
			cast: (item.People || []).filter((p) => p?.Type === 'Actor').map((p) => p.Name).filter(Boolean).slice(0, 8),
			thumbnail: imageId ? proxyUrl('image', imageId, { maxHeight: POSTER_HEIGHT }) : undefined,
			backdrop: item.BackdropImageTags?.length ? proxyUrl('backdrop', item.Id) : undefined
		};
	},

	proxy: {
		// Backdrop for the detail view, scaled down server-side.
		backdrop: image({
			match: ITEM_ID,
			cacheControl: 'private, max-age=86400',
			path: (id) => `/Items/${id}/Images/Backdrop?maxWidth=780&quality=85`
		}),
		// Primary image (poster / cover) for an item, scaled down server-side.
		image: image({
			match: ITEM_ID,
			cacheControl: 'private, max-age=86400',
			path: (id, query) => {
				const requested = parseInt(query.get('maxHeight') ?? '', 10);
				const maxHeight = Number.isNaN(requested) ? POSTER_HEIGHT : Math.min(Math.max(requested, 32), 600);
				return `/Items/${id}/Images/Primary?maxHeight=${maxHeight}&quality=90`;
			}
		})
	}
});

function formatRuntime(minutes) {
	if (!minutes) return '';
	const h = Math.floor(minutes / 60);
	return h ? `${h}h ${minutes % 60}m` : `${minutes}m`;
}

// Jellyfin wants client details on every call, signed in or not.
function authHeaders({ deviceId, accessToken }) {
	const parts = [`Client="Holm"`, `Device="Holm"`, `DeviceId="${quoteSafe(deviceId || 'holm')}"`, `Version="1.0"`];
	if (accessToken) parts.push(`Token="${quoteSafe(accessToken)}"`);
	return { Authorization: `MediaBrowser ${parts.join(', ')}` };
}

// Tokens are hex and device ids are ours; drop anything that could break out
// of the quoted value.
function quoteSafe(value) {
	return String(value).replace(/[^A-Za-z0-9_-]/g, '');
}

// "Movie · 2019", "Album · Artist · 2020"
function subtitleFor(item) {
	const parts = [ITEM_TYPES[item.Type] || item.Type];
	if (item.Type === 'MusicAlbum' && item.AlbumArtist) parts.push(item.AlbumArtist);
	if (item.ProductionYear) parts.push(String(item.ProductionYear));
	return parts.filter(Boolean).join(' · ');
}

// Lets a Seerr result for the same title stand in for this one.
function tmdbKey(item) {
	const id = item.ProviderIds?.Tmdb;
	const type = item.Type === 'Movie' ? 'movie' : item.Type === 'Series' ? 'tv' : null;
	return id && type && /^\d+$/.test(id) ? `${type}:${id}` : undefined;
}

function primaryImageId(item) {
	return item.ImageTags?.Primary ? item.Id : null;
}

