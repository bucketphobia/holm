// Seerr (formerly Jellyseerr / Overseerr) integration.
//
// Surfaces:
//   - searchProviders.requests — TMDB search via Seerr. A title that is on
//     the media server opens there ("Play"); one that isn't can be requested
//     straight from the search bar.
//   - actions.request — files a request as the signed-in user
//   - details — overview, genres, runtime and backdrop for one title, for the
//     search bar's detail view
//
// Auth is a Seerr session, never an admin API key, so requests, quotas and
// approvals belong to the real user. Users who connected Jellyfin or Plex in
// Holm never see a Seerr sign-in: `linked.connect` starts Seerr's
// Jellyfin Quick Connect and approves the code with the user's own Jellyfin
// token, or hands Seerr the user's Plex token. When the 30-day session
// lapses, the same path renews it. Anyone else signs in with a code for the
// app Seerr runs on: Jellyfin Quick Connect, or a plex.tv/link PIN whose
// account token goes to Seerr once and is then dropped.

// MediaStatus from server/constants/media.ts. A result with no mediaInfo has
// never been requested.
const STATUS = { UNKNOWN: 1, PENDING: 2, PROCESSING: 3, PARTIAL: 4, AVAILABLE: 5, BLOCKLISTED: 6, DELETED: 7 };
// Pending and processing titles show as requested on the poster instead.
const STATUS_LABEL = {
	[STATUS.PARTIAL]: 'Partly available',
	[STATUS.AVAILABLE]: 'Available',
	[STATUS.BLOCKLISTED]: 'Blocklisted'
};

// MediaServerType from server/constants/server.ts.
const SERVER = { PLEX: 1, JELLYFIN: 2, EMBY: 3 };

// Permission bits from server/lib/permissions.ts. ADMIN passes every check.
const PERM = { ADMIN: 2, REQUEST: 32, REQUEST_MOVIE: 262144, REQUEST_TV: 524288 };

const PLEX_TV = 'https://plex.tv';

const MEDIA_LABEL = { movie: 'Movie', tv: 'Show' };

// TMDB poster paths look like "/abc123.jpg".
const POSTER_PATH = /^\/[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp)$/;
const POSTER_FILE = /^[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp)$/;

/** @type {import('./_types.js').IntegrationFile} */
export default ({ auth, fields, image, HttpError }) => ({
	contract: 1,
	id: 'seerr',
	name: 'Seerr',
	icon: 'di:jellyseerr',
	shortcut: 'sr',
	description: 'Media requests — play what is there, request what is not',
	auth: auth.cookie('session'),

	configSchema: [
		fields.url('Seerr'),
		// Filled in by sign-in, never typed.
		{ key: 'session', type: 'secret', label: 'Session', required: true, hidden: true },
		{ key: 'via', type: 'text', label: 'Signed in via', hidden: true },
		{ key: 'userName', type: 'text', label: 'User', hidden: true }
	],

	linked: {
		to: ['jellyfin', 'plex'],

		// Which of those can actually sign in here: the one Seerr runs on, or
		// null when Seerr didn't say.
		async via({ api, fetch }) {
			const type = await serverType(api.base, fetch);
			if (type == null) return null;
			return type === SERVER.JELLYFIN ? ['jellyfin'] : type === SERVER.PLEX ? ['plex'] : [];
		},

		async connect({ api, config, linked, fetch }) {
			return (await sessionFromLinked(api.base, config, linked, fetch)) || null;
		}
	},

	signIn: {
		// The route tries linked.connect first, so with Jellyfin or Plex
		// connected this signs in without showing a code.
		label: 'Sign in',
		help: 'Connecting Jellyfin or Plex in Holm signs you in to Seerr without a code. Otherwise, **Sign in** gives you a code for the app your Seerr uses.',

		async start({ api, fetch }) {
			const base = api.base;
			const type = await serverType(base, fetch);
			if (type == null) return { error: 'That URL didn’t answer like a Seerr server' };
			if (type === SERVER.PLEX) {
				// Any Plex user, owner or not: plex.tv hands back the account token,
				// which is what Seerr checks.
				const clientId = `holm-seerr-${crypto.randomUUID()}`;
				const res = await fetch(`${PLEX_TV}/api/v2/pins`, { method: 'POST', headers: plexHeaders(clientId) });
				if (!res.ok) return { error: `Couldn’t get a code from plex.tv (${res.status})` };
				const pin = await res.json();
				if (!pin?.id || !pin?.code) return { error: 'plex.tv sent an unexpected reply' };
				return {
					code: String(pin.code),
					help: 'This Seerr uses Plex. Go to [plex.tv/link](https://plex.tv/link), sign in to Plex if asked, and enter this code.',
					state: { kind: 'plex', pinId: pin.id, clientId }
				};
			}
			if (type !== SERVER.JELLYFIN) return { error: 'This Seerr uses Emby, which Holm can’t sign in to yet' };
			const res = await fetch(`${base}/api/v1/auth/jellyfin/quickconnect/initiate`, { method: 'POST', headers: JSON_HEADERS });
			if (!res.ok) return { error: `Couldn’t start Quick Connect (${res.status})` };
			const data = await res.json();
			if (!data?.code || !data?.secret) return { error: 'Seerr sent an unexpected reply' };
			return {
				code: String(data.code),
				help: 'This Seerr uses Jellyfin. In any Jellyfin app, open your **profile → Quick Connect** and enter this code.',
				state: { kind: 'jellyfin', secret: data.secret }
			};
		},

		async poll({ api, state, fetch }) {
			const base = api.base;
			if (state.kind === 'plex') {
				const res = await fetch(`${PLEX_TV}/api/v2/pins/${encodeURIComponent(state.pinId)}`, { headers: plexHeaders(state.clientId) });
				if (res.status === 404) return { status: 'error', error: 'The code expired — start again' };
				if (!res.ok) return { status: 'error', error: `plex.tv returned ${res.status}` };
				const authToken = (await res.json())?.authToken;
				if (!authToken) return { status: 'pending' };
				// Used once here and not kept: Holm stores only the Seerr session.
				const session = await authenticate(base, 'plex', { authToken }, fetch);
				if (session.error) return { status: 'error', error: session.error };
				return { status: 'done', config: { session: session.cookie, via: 'seerr', userName: session.userName } };
			}
			const res = await fetch(`${base}/api/v1/auth/jellyfin/quickconnect/check?secret=${encodeURIComponent(state.secret)}`, {
				headers: JSON_HEADERS
			});
			if (res.status === 404) return { status: 'error', error: 'The code expired — start again' };
			if (!res.ok) return { status: 'error', error: `Seerr returned ${res.status}` };
			if (!(await res.json())?.authenticated) return { status: 'pending' };
			const session = await authenticate(base, 'jellyfin/quickconnect/authenticate', { secret: state.secret }, fetch);
			if (session.error) return { status: 'error', error: session.error };
			return { status: 'done', config: { session: session.cookie, via: 'seerr', userName: session.userName } };
		}
	},

	async test({ api, config }) {
		if (!config?.url || !config?.session) {
			return { ok: false, message: 'Connect Jellyfin or Plex, or sign in with a code' };
		}
		try {
			const res = await api.fetch('/api/v1/auth/me', { accept: 'application/json' });
			if (!res.ok) return { ok: false, message: 'Seerr session ended — sign in again' };
			return { ok: true, message: `Signed in as ${displayName(await res.json()) || config.userName || 'Seerr user'}` };
		} catch (err) {
			return { ok: false, message: `Connection failed: ${err.message}` };
		}
	},

	searchProviders: {
		requests: {
			label: 'Seerr',
			kind: 'media',
			shelf: 'video',
			async query(ctx) {
				const { api, config, query, limit, proxyUrl } = ctx;
				if (!config?.session) return { results: [] };
				const trimmed = (query || '').trim();
				if (!trimmed) return { results: [] };

				const base = api.base;
				// Seerr's OpenAPI validator rejects any reserved character in
				// the query value, including `+` for a space, so URLSearchParams
				// won't do. encodeURIComponent leaves !'()* alone; escape those too.
				const res = await seerrFetch(ctx, `/api/v1/search?query=${strictEncode(trimmed)}&page=1`);
				if (!res.ok) throw new HttpError(res);
				const data = await res.json();
				const perms = await permissions(ctx);
				const items = (data?.results || []).filter(
					(r) => (r.mediaType === 'movie' || r.mediaType === 'tv') && Number.isInteger(r.id)
				);
				return {
					results: items.slice(0, Math.min(limit || 10, 20)).map((r) => {
						const title = r.mediaType === 'movie' ? r.title : r.name;
						const year = (r.mediaType === 'movie' ? r.releaseDate : r.firstAirDate)?.slice(0, 4);
						const status = r.mediaInfo?.status;
						const playUrl = (status === STATUS.AVAILABLE || status === STATUS.PARTIAL) && r.mediaInfo?.mediaUrl;
						// A partly available show can still get its missing seasons;
						// Seerr drops the ones it already has from a seasons: 'all' request.
						const requestable =
							(!r.mediaInfo || status === STATUS.UNKNOWN || status === STATUS.DELETED ||
								(status === STATUS.PARTIAL && r.mediaType === 'tv')) &&
							canRequest(perms, r.mediaType);
						const requested = status === STATUS.PENDING || status === STATUS.PROCESSING;
						return {
							id: `${r.mediaType}-${r.id}`,
							title: title || 'Untitled',
							subtitle: [MEDIA_LABEL[r.mediaType], year].filter(Boolean).join(' · '),
							// Proxied, so the browser only ever talks to Holm.
							thumbnail: POSTER_PATH.test(r.posterPath || '') ? proxyUrl('poster', r.posterPath.slice(1)) : undefined,
							href: playUrl || `${base}/${r.mediaType}/${r.id}`,
							// A click opens the detail view; Play (or Request) are its buttons.
							detail: { mediaType: r.mediaType, mediaId: r.id },
							openLabel: playUrl ? 'Play' : 'Open in Seerr',
							action: requestable
								? { key: 'request', label: 'Request', params: { mediaType: r.mediaType, mediaId: r.id } }
								: undefined,
							meta: {
								status: STATUS_LABEL[status] || '',
								requested,
								// Which server Play opens, for the detail view's button.
								playOn: playUrl ? (r.mediaInfo?.ratingKey ? 'Plex' : r.mediaInfo?.jellyfinMediaId ? 'Jellyfin' : '') : '',
								// Jellyfin and Plex results for the same title fold into this one.
								tmdb: `${r.mediaType}:${r.id}`,
								merge: true
							}
						};
					}),
					more: `${base}/search?${new URLSearchParams({ query: trimmed })}`
				};
			}
		}
	},

	actions: {
		request: {
			async run(ctx) {
				const { params } = ctx;
				const mediaType = params?.mediaType;
				const mediaId = params?.mediaId;
				if (!validTitle(mediaType, mediaId)) {
					return { ok: false, message: 'Invalid title' };
				}
				const body = { mediaType, mediaId, ...(mediaType === 'tv' ? { seasons: 'all' } : {}) };
				const res = await seerrFetch(ctx, '/api/v1/request', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify(body)
				});
				const data = await res.json().catch(() => null);
				// 202: every season is already there or requested.
				if (res.status === 202) return { ok: true, message: 'Requested' };
				if (!res.ok) {
					return { ok: false, message: data?.message || `Seerr returned ${res.status}` };
				}
				// Pending approval or already approved, the poster shows it as
				// requested either way.
				return { ok: true, message: 'Requested' };
			}
		}
	},

	async details(ctx) {
		const { mediaType, mediaId } = ctx.params || {};
		if (!validTitle(mediaType, mediaId)) return null;
		const res = await seerrFetch(ctx, `/api/v1/${mediaType}/${mediaId}`);
		if (!res.ok) throw new HttpError(res);
		const d = await res.json();
		const movie = mediaType === 'movie';
		const year = (movie ? d.releaseDate : d.firstAirDate)?.slice(0, 4);
		const minutes = movie ? d.runtime : d.episodeRunTime?.[0];
		const seasons = !movie && d.numberOfSeasons ? `${d.numberOfSeasons} season${d.numberOfSeasons === 1 ? '' : 's'}` : '';
		const rating = d.voteAverage ? Math.round(d.voteAverage * 10) / 10 : 0;
		return {
			title: (movie ? d.title : d.name) || 'Untitled',
			facts: [MEDIA_LABEL[mediaType], year, seasons, formatRuntime(minutes), rating && { rating }].filter(Boolean),
			chips: (d.genres || []).map((g) => g?.name).filter(Boolean).slice(0, 4),
			tagline: d.tagline || '',
			text: d.overview || '',
			cast: (d.credits?.cast || []).map((c) => c?.name).filter(Boolean).slice(0, 8),
			thumbnail: POSTER_PATH.test(d.posterPath || '') ? ctx.proxyUrl('poster', d.posterPath.slice(1)) : undefined,
			backdrop: POSTER_PATH.test(d.backdropPath || '') ? ctx.proxyUrl('backdrop', d.backdropPath.slice(1)) : undefined
		};
	},

	proxy: {
		// TMDB images, fetched server-side from a fixed host.
		poster: image({ match: POSTER_FILE, url: (file) => `https://image.tmdb.org/t/p/w185/${file}`, cacheControl: 'private, max-age=604800' }),
		backdrop: image({ match: POSTER_FILE, url: (file) => `https://image.tmdb.org/t/p/w780/${file}`, cacheControl: 'private, max-age=604800' })
	}
});

const JSON_HEADERS = { accept: 'application/json' };

function validTitle(mediaType, mediaId) {
	return (mediaType === 'movie' || mediaType === 'tv') && Number.isInteger(mediaId) && mediaId > 0;
}

function formatRuntime(minutes) {
	if (!Number.isFinite(minutes) || minutes <= 0) return '';
	const h = Math.floor(minutes / 60);
	return h ? `${h}h ${minutes % 60}m` : `${minutes}m`;
}

function plexHeaders(clientId) {
	return { accept: 'application/json', 'X-Plex-Product': 'Holm', 'X-Plex-Device-Name': 'Holm (Seerr sign-in)', 'X-Plex-Client-Identifier': clientId };
}

// A user's Seerr permissions, so Request only shows for those who can.
// Cached per session for a few minutes; a failed lookup shows Request and
// lets Seerr say no.
const PERMS_TTL_MS = 5 * 60 * 1000;
const permsCache = new Map();

async function permissions(ctx) {
	const key = ctx.config.session;
	const hit = permsCache.get(key);
	if (hit && hit.at > Date.now() - PERMS_TTL_MS) return hit.value;
	let value = null;
	try {
		const res = await seerrFetch(ctx, '/api/v1/auth/me');
		if (res.ok) value = (await res.json())?.permissions ?? null;
	} catch {
		/* unknown: treated as allowed */
	}
	if (permsCache.size > 500) permsCache.clear();
	permsCache.set(key, { at: Date.now(), value });
	return value;
}

function canRequest(perms, mediaType) {
	if (!Number.isInteger(perms)) return true;
	const kind = mediaType === 'movie' ? PERM.REQUEST_MOVIE : PERM.REQUEST_TV;
	return !!(perms & (PERM.ADMIN | PERM.REQUEST | kind));
}

function displayName(user) {
	return user?.displayName || user?.jellyfinUsername || user?.plexUsername || user?.username || '';
}

async function serverType(base, fetch) {
	const res = await fetch(`${base}/api/v1/settings/public`, { headers: JSON_HEADERS });
	if (!res.ok) return null;
	return (await res.json())?.mediaServerType ?? null;
}

// Signs in to Seerr as the user behind a linked Jellyfin or Plex connection.
// Returns the config to store, or null when no linked account fits.
async function sessionFromLinked(base, config, linked, fetch) {
	const type = await serverType(base, fetch);
	let session = null;
	let via = '';
	if (type === SERVER.JELLYFIN && linked?.jellyfin?.accessToken) {
		const jf = linked.jellyfin;
		const res = await fetch(`${base}/api/v1/auth/jellyfin/quickconnect/initiate`, { method: 'POST', headers: JSON_HEADERS });
		if (!res.ok) return null;
		const { code, secret } = (await res.json()) || {};
		if (!code || !secret) return null;
		// The user's own Jellyfin token approves the code, as if they had
		// typed it under Quick Connect themselves.
		const ok = await fetch(`${jf.url.replace(/\/+$/, '')}/QuickConnect/Authorize?code=${encodeURIComponent(code)}`, {
			method: 'POST',
			headers: jellyfinHeaders(jf)
		});
		if (!ok.ok) return null;
		session = await authenticate(base, 'jellyfin/quickconnect/authenticate', { secret }, fetch);
		// Jellyfin vouched for the user and Seerr still said no: a code would
		// end the same way, so say why instead of showing one.
		if (session.noAccount) return { error: session.error };
		via = 'jellyfin';
	} else if (type === SERVER.PLEX && linked?.plex?.accessToken) {
		// Seerr checks the token with plex.tv, so it must be an account token:
		// the one a Plex sign-in lends for its first connect (`forLinked`), or
		// the stored one, which is the account token only for the server's
		// owner. So only the owner renews this way; others get a code.
		session = await authenticate(base, 'plex', { authToken: linked.plex.accessToken }, fetch);
		via = 'plex';
	}
	if (!session || session.error) return null;
	return { ...config, session: session.cookie, via, userName: session.userName };
}

async function authenticate(base, path, body, fetch) {
	const res = await fetch(`${base}/api/v1/auth/${path}`, {
		method: 'POST',
		headers: { ...JSON_HEADERS, 'content-type': 'application/json' },
		body: JSON.stringify(body)
	});
	if (!res.ok) {
		if (res.status === 403) return { noAccount: true, error: 'Seerr has no account for you — ask the admin to import your user' };
		return { error: `Seerr sign-in failed (${res.status})` };
	}
	const cookie = (res.headers.getSetCookie?.() || [])
		.map((c) => c.split(';')[0])
		.filter(Boolean)
		.join('; ');
	if (!cookie) return { error: 'Seerr didn’t start a session' };
	return { cookie, userName: displayName(await res.json().catch(() => null)) };
}

// Calls Seerr with the stored session. If it has lapsed and the user signed
// in through a linked Jellyfin or Plex account, signs in again, saves the new
// session and retries once.
async function seerrFetch(ctx, path, init = {}) {
	const { api } = ctx;
	const call = () => api.fetch(path, { accept: 'application/json', ...init });
	const res = await call();
	if (res.status !== 401 && res.status !== 403) return res;
	// A 403 is also "not allowed"; only renew when the session itself is gone.
	const me = await api.fetch('/api/v1/auth/me', { accept: 'application/json' });
	if (me.ok) return res;
	// Also for a code sign-in: Jellyfin or Plex may have been connected since.
	let renewed = await renewOnce(api.base, ctx.config, ctx.linked, ctx.fetch);
	if (!renewed || renewed.error) throw new Error('Seerr session ended — sign in again in Settings → Integrations');
	// A code sign-in stays its own connection, not linked to the app that
	// renewed it, so disconnecting that app leaves it alone.
	if (ctx.config.via === 'seerr') renewed = { ...renewed, via: 'seerr' };
	await ctx.saveConfig?.(renewed);
	// Later calls in this request (and `api`) use the new session, not the lapsed one.
	ctx.config = renewed;
	return call();
}

// While a session is expired every keystroke's search would renew it, each
// approving another Quick Connect code. Calls holding the same lapsed session
// share one renewal instead.
const renewing = new Map();

function renewOnce(base, config, linked, fetch) {
	let p = renewing.get(config.session);
	if (!p) {
		p = sessionFromLinked(base, config, linked, fetch).finally(() => renewing.delete(config.session));
		renewing.set(config.session, p);
	}
	return p;
}

// Same header shape as the Jellyfin adapter's, for the Quick Connect approval.
function jellyfinHeaders({ deviceId, accessToken }) {
	const safe = (v) => String(v).replace(/[^A-Za-z0-9_-]/g, '');
	const parts = [`Client="Holm"`, `Device="Holm"`, `DeviceId="${safe(deviceId || 'holm')}"`, `Version="1.0"`, `Token="${safe(accessToken)}"`];
	return { Authorization: `MediaBrowser ${parts.join(', ')}`, accept: 'application/json' };
}

function strictEncode(value) {
	return encodeURIComponent(value).replace(
		/[!'()*]/g,
		(c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
	);
}

