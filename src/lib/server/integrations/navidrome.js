// Navidrome integration (Subsonic API).
//
// Surfaces:
//   - searchProviders.music — searches artists, albums, playlists and songs
//   - details — an album or playlist: its cover, facts, genres and tracks
//   - widgets.player — plays a song, album or playlist from search in Holm,
//     through proxy.stream; `queue` lists an album's or playlist's tracks
//
// Auth is Subsonic token auth: every call sends t = md5(password + salt) and
// the salt. Holm takes the password once, computes the token with a random
// salt in `prepareConfig`, and stores only the username, salt and token, so
// the password itself never reaches the database. The token is encrypted at
// rest like any secret, but it works for the Subsonic API until the password
// changes, and with the salt beside it a weak password can be brute-forced.
// The token goes in the query string, so there is no `auth`: every call goes
// through `subsonic()` on `ctx.api`.

import { createHash, randomBytes } from 'node:crypto';

const API_VERSION = '1.16.1';

// Song results are capped lower than albums: a title search matches many
// tracks and buries the album.
const SONG_SHARE = 0.4;

// Covers render 174 CSS px tall; 3x covers phone screens.
const COVER_SIZE = 520;

const COVER_ID = /^[A-Za-z0-9_-]+$/;

/** @type {import('./_types.js').IntegrationFile} */
export default ({ fields, HttpError }) => ({
	contract: 1,
	id: 'navidrome',
	name: 'Navidrome',
	shortcut: 'nd',
	description: 'Music server — search artists, albums, playlists and songs',

	configSchema: [
		fields.url('Navidrome', { placeholder: 'https://music.example.com' }),
		fields.text('username', 'Username'),
		{
			key: 'password',
			type: 'secret',
			label: 'Password',
			help: 'Your Navidrome password. Holm uses it once to compute a Subsonic token and doesn’t store it. Leave empty to keep the current token.',
			// Spaces at either end are part of the password.
			trim: false
		},
		// Computed from the password in prepareConfig, never typed. The token
		// is labelled Password so a save without one reads "Missing required
		// field: Password".
		{ key: 'salt', type: 'text', label: 'Salt', hidden: true },
		{ key: 'token', type: 'secret', label: 'Password', required: true, hidden: true },
		{ key: 'tokenUser', type: 'text', label: 'Token user', hidden: true }
	],

	// Swaps a submitted password for a salted token before saving. Without a
	// new password the stored token is kept, so editing the URL alone works,
	// unless the username changed: that token belongs to the old user, so it
	// is dropped and the save asks for the password.
	prepareConfig({ config }) {
		const { password, ...rest } = config;
		if (password) return { ...rest, ...tokenFor(password), tokenUser: rest.username };
		if (rest.tokenUser !== rest.username) {
			const { token, salt, tokenUser, ...keep } = rest;
			return keep;
		}
		return rest;
	},

	async test({ api, config }) {
		if (!config?.url || !config?.username || !(config.password || config.token)) {
			return { ok: false, message: 'URL, username and password are required' };
		}
		try {
			const res = await subsonic(api, config, 'ping');
			if (!res.ok) return { ok: false, message: new HttpError(res).message };
			const body = (await res.json())?.['subsonic-response'];
			if (body?.status === 'ok') return { ok: true, message: `Signed in as ${config.username}` };
			// 40 is Subsonic's "wrong username or password".
			if (body?.error?.code === 40) return { ok: false, message: 'Wrong username or password' };
			return { ok: false, message: body?.error?.message || 'Navidrome sent an unexpected reply' };
		} catch (err) {
			return { ok: false, message: `Connection failed: ${err.message}` };
		}
	},

	searchProviders: {
		music: {
			label: 'Music',
			kind: 'music',
			async query({ api, proxyUrl, config, query, limit }) {
				if (!config?.token) return { results: [] };
				const trimmed = (query || '').trim();
				if (!trimmed) return { results: [] };

				const max = Math.min(limit || 10, 25);
				const songs = Math.max(1, Math.floor(max * SONG_SHARE));
				const [res, playlists] = await Promise.all([
					subsonic(api, config, 'search3', { query: trimmed, artistCount: String(max), albumCount: String(max), songCount: String(songs) }),
					matchingPlaylists(api, config, trimmed)
				]);
				if (!res.ok) throw new HttpError(res);
				const body = (await res.json())?.['subsonic-response'];
				if (body?.status !== 'ok') {
					throw new Error(`Navidrome search failed: ${body?.error?.message || 'unexpected reply'}`);
				}
				const found = body.searchResult3 || {};
				const base = api.base;
				const items = [
					...(found.artist || []).map((a) => ({
						id: a.id,
						title: a.name,
						subtitle: 'Artist',
						cover: a.coverArt,
						href: `${base}/app/#/artist/${encodeURIComponent(a.id)}/show`
					})),
					...(found.album || []).map((a) => ({
						id: a.id,
						title: a.name || a.title,
						subtitle: ['Album', a.artist, a.year].filter(Boolean).join(' · '),
						cover: a.coverArt,
						href: `${base}/app/#/album/${encodeURIComponent(a.id)}/show`,
						type: 'Album',
						queue: { type: 'album', id: a.id }
					})),
					...playlists.map((p) => ({
						id: p.id,
						title: p.name,
						subtitle: `Playlist · ${p.songCount} ${p.songCount === 1 ? 'song' : 'songs'}`,
						cover: p.coverArt,
						href: `${base}/app/#/playlist/${encodeURIComponent(p.id)}/show`,
						type: 'Playlist',
						queue: { type: 'playlist', id: p.id }
					})),
					...(found.song || []).map((s) => ({
						id: s.id,
						title: s.title,
						subtitle: ['Song', s.artist, s.album].filter(Boolean).join(' · '),
						cover: s.coverArt,
						href: s.albumId ? `${base}/app/#/album/${encodeURIComponent(s.albumId)}/show` : `${base}/app/`,
						song: s
					}))
				];
				return {
					results: items.slice(0, max).map((item) => {
						const thumbnail = item.cover && COVER_ID.test(item.cover) ? proxyUrl('cover', item.cover) : undefined;
						// A song plays in Holm's own player, through the stream proxy;
						// an album or playlist opens its details, its tracks listed,
						// and plays them in turn, fetched on play.
						const track = item.song ? trackFor(item.song, proxyUrl) : null;
						const queue = item.queue && COVER_ID.test(item.queue.id) ? item.queue : null;
						return {
							id: String(item.id),
							title: item.title || 'Untitled',
							subtitle: item.subtitle,
							thumbnail,
							href: item.href,
							...(queue && { detail: queue }),
							meta: track ? { track } : queue ? { queue, type: item.type, square: true } : {}
						};
					})
				};
			}
		}
	},

	// An album's tracks in disc and track order, or a playlist's in its own.
	async queue({ api, proxyUrl, config, params }) {
		const list = await listFor(api, config, params);
		return list && list.songs.map((song) => trackFor(song, proxyUrl)).filter(Boolean);
	},

	// An album or playlist: its artist or owner, year, length and genres
	// over its tracks, which play from the one picked.
	async details({ api, proxyUrl, config, params }) {
		const list = await listFor(api, config, params);
		if (!list) return null;
		const { item, songs } = list;
		const tracks = songs.map((song) => trackFor(song, proxyUrl)).filter(Boolean);
		const seconds = tracks.reduce((sum, t) => sum + t.duration, 0);
		const count = `${tracks.length} ${tracks.length === 1 ? 'song' : 'songs'}`;
		const artists = new Set(tracks.map((t) => t.artist).filter(Boolean)).size;
		const facts = params.type === 'album'
			? [item.artist || '', String(item.year || ''), count, formatLength(seconds)]
			: [item.owner ? `by ${item.owner}` : '', count, formatLength(seconds), artists > 1 ? `${artists} artists` : '', item.changed ? { label: 'Updated', at: item.changed } : ''];
		const genres = (item.genres || []).map((g) => g?.name).filter(Boolean);
		return {
			title: item.name || 'Untitled',
			thumbnail: item.coverArt && COVER_ID.test(item.coverArt) ? proxyUrl('cover', item.coverArt) : undefined,
			facts: facts.filter(Boolean),
			chips: genres.length ? genres : item.genre ? [item.genre] : [],
			tracks
		};
	},

	proxy: {
		cover: {
			cacheControl: 'private, max-age=86400',
			async fetch({ api, config, params }) {
				const id = params.path?.[0];
				if (!id || !COVER_ID.test(id)) {
					return new Response('Invalid cover id', { status: 400 });
				}
				return subsonic(api, config, 'getCoverArt', { id, size: String(COVER_SIZE) }, {});
			}
		},
		// The original file, not a transcode, so Navidrome answers Range
		// requests: Safari won't play audio from a server that doesn't.
		stream: {
			stream: true,
			cacheControl: 'private, no-store',
			async fetch({ api, config, params, request }) {
				const id = params.path?.[0];
				if (!id || !COVER_ID.test(id)) {
					return new Response('Invalid song id', { status: 400 });
				}
				const range = request.headers.get('range');
				return subsonic(api, config, 'stream', { id, format: 'raw' }, range ? { range } : {});
			}
		}
	},

	// Off unless the operator sets `surfaces.widgets: true` and the user turns
	// it on; without it a song opens in Navidrome like any other result.
	widgets: {
		player: { label: 'Player', description: 'Play songs from search in a corner player' }
	}
});

// A song as the corner player plays it, or null without a usable id.
function trackFor(song, proxyUrl) {
	if (!song?.id || !COVER_ID.test(song.id)) return null;
	return {
		title: song.title || 'Untitled',
		artist: song.artist || '',
		album: song.album || '',
		duration: Number(song.duration) || 0,
		stream: proxyUrl('stream', song.id),
		cover: song.coverArt && COVER_ID.test(song.coverArt) ? proxyUrl('cover', song.coverArt) : undefined
	};
}

// An album or a playlist and its songs, from the browser's params, or null
// when they're invalid.
async function listFor(api, config, params) {
	const { type, id } = params || {};
	if (!['album', 'playlist'].includes(type) || typeof id !== 'string' || !COVER_ID.test(id)) return null;
	const res = await subsonic(api, config, type === 'album' ? 'getAlbum' : 'getPlaylist', { id });
	if (!res.ok) throw new HttpError(res);
	const body = (await res.json())?.['subsonic-response'];
	if (body?.status !== 'ok') throw new Error(body?.error?.message || 'Navidrome sent an unexpected reply');
	const item = (type === 'album' ? body.album : body.playlist) || {};
	return { item, songs: (type === 'album' ? item.song : item.entry) || [] };
}

// "36 min", "1 h 32 min"; nothing for an empty list.
function formatLength(seconds) {
	const min = Math.round(seconds / 60);
	if (!min) return '';
	if (min < 60) return `${min} min`;
	return min % 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min / 60} h`;
}

// The user's playlists whose name contains the query. Subsonic's search
// skips playlists, and getPlaylists is one call for all of them. A failure
// here leaves the rest of the search standing.
async function matchingPlaylists(api, config, query) {
	try {
		const res = await subsonic(api, config, 'getPlaylists');
		if (!res.ok) return [];
		const body = (await res.json())?.['subsonic-response'];
		const needle = query.toLowerCase();
		return (body?.playlists?.playlist || []).filter((p) => p.id && String(p.name || '').toLowerCase().includes(needle))
			.map((p) => ({ ...p, songCount: Number(p.songCount) || 0 }));
	} catch {
		return [];
	}
}

function tokenFor(password) {
	const salt = randomBytes(8).toString('hex');
	return { salt, token: createHash('md5').update(password + salt).digest('hex') };
}

// A test before Connect still has the typed password; afterwards only the
// stored salt and token exist.
function subsonic(api, config, method, extra = {}, headers = { accept: 'application/json' }) {
	const auth = config.password ? tokenFor(config.password) : { salt: config.salt, token: config.token };
	const params = new URLSearchParams({
		u: config.username,
		t: auth.token || '',
		s: auth.salt || '',
		v: API_VERSION,
		c: 'Holm',
		f: 'json',
		...extra
	});
	return api.fetch(`/rest/${method}?${params}`, { headers });
}

