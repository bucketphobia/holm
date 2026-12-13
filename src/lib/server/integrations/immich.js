// Immich integration.
//
// Surfaces:
//   - searchProviders.photos — POSTs to /api/search/smart, returns thumbnails
//   - details — the whole photo, or the video playing, when and where it was taken, its people, with Download
//   - proxy.thumbnail — the photos' thumbnails, fetched with the user's key
//   - proxy.video — a video's playback file, in ranges so it can seek
//   - proxy.original — the original file, as Download saves it (needs asset.download)

import { fileType, formatSize } from './files.js';

// Immich asset ids are UUIDs.
const ASSET_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIZES = new Set(['thumbnail', 'preview', 'fullsize']);
const SCOPES = 'user.read, asset.read, asset.view and asset.download';

/** @type {import('./_types.js').IntegrationFile} */
export default ({ auth, fields, image, download }) => ({
	contract: 1,
	id: 'immich',
	name: 'Immich',
	shortcut: 'photos',
	description: 'Photo library with smart search',
	auth: auth.header('x-api-key', 'apiKey'),

	configSchema: [
		fields.url('Immich'),
		fields.apiKey({
			help: '1. Open **Account Settings → API Keys**\n2. Click **New API Key** and give it a name\n3. Enable scopes: `user.read`, `asset.read`, `asset.view`, `asset.download`\n4. Copy the key and paste it here',
			helpUrl: { path: '/user-settings?isOpen=api-keys', label: 'Get your API key' }
		})
	],

	// /api/users/me confirms the key is valid AND has user.read. A key missing
	// a scope gets a 403 like "Missing required permission: user.read", shown
	// verbatim so users know which box to tick.
	test: {
		path: '/api/users/me',
		rejected: async (res) => {
			const detail = await readImmichError(res);
			if (res.status === 401) return detail || 'API key rejected by Immich';
			return detail
				? `${detail}. Re-create your API key in Immich with ${SCOPES} enabled.`
				: `API key is missing required permissions. Enable ${SCOPES} in Immich.`;
		},
		ok: (me) => `Connected as ${me?.email || me?.name || 'Immich user'}`
	},

	searchProviders: {
		photos: {
			label: 'Photos',
			kind: 'image',
			async query({ api, proxyUrl, query, limit }) {
				const trimmed = (query || '').trim();
				if (!trimmed) return { results: [] };
				const data = await api.post('/api/search/smart', { query: trimmed, size: Math.min(limit || 20, 50) });
				return {
					results: (data?.assets?.items || []).map((asset) => ({
						id: asset.id,
						title: asset.originalFileName || asset.id,
						// 256×256, ~20 KB: search results are small tiles.
						thumbnail: proxyUrl('thumbnail', asset.id, { size: 'thumbnail' }),
						href: `${api.base}/photos/${asset.id}`,
						openLabel: 'Open in Immich',
						...(ASSET_ID.test(asset.id || '') ? { detail: { id: asset.id } } : {}),
						meta: { type: 'Photo', takenAt: asset.fileCreatedAt || asset.localDateTime || null }
					})),
					more: `${api.base}/search?${new URLSearchParams({ query: JSON.stringify({ query: trimmed }) })}`
				};
			}
		}
	},

	/**
	 * A photo or video: the whole picture (the preview size, uncropped) or the
	 * video playing over it, how long ago it was taken and a video's length,
	 * where, its type, size and pixels (turned with the photo), and the people
	 * named in it. Faces would need person.read, so people
	 * show as initials. Download saves the original, which needs a key made
	 * with asset.download: keys made before Holm asked for it are refused,
	 * and the view says how to make a new one.
	 */
	async details({ api, proxyUrl, params }) {
		const id = params?.id;
		if (!ASSET_ID.test(id || '')) return null;
		const asset = await api.get(`/api/assets/${id}`);
		const exif = asset?.exifInfo || {};
		// EXIF orientations 5 to 8 turn the picture a quarter: an upright
		// phone photo is stored wide.
		const turned = ['5', '6', '7', '8'].includes(String(exif.orientation));
		const [width, height] = turned ? [exif.exifImageHeight, exif.exifImageWidth] : [exif.exifImageWidth, exif.exifImageHeight];
		const video = asset?.type === 'VIDEO';
		// localDateTime is the clock where it was taken, marked as UTC, so it
		// reads in UTC: the heading is the day, the quiet line the time.
		const local = new Date(asset?.localDateTime || asset?.fileCreatedAt || '');
		const dated = !Number.isNaN(local.getTime());
		const name = asset?.originalFileName || id;
		return {
			// Google and Apple Photos head the info with the date, not the file name.
			title: dated ? local.toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : name,
			photo: proxyUrl('thumbnail', id, { size: 'preview' }),
			...(video ? { video: proxyUrl('video', id) } : {}),
			facts: [dated ? local.toLocaleTimeString('en-US', { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' }) : '', video ? formatDuration(asset.duration) : ''].filter(Boolean),
			// Google Photos' Info rows, each with its detail under it. A note
			// is a list, so it wraps between its parts.
			fields: [
				{ label: 'Place', value: exif.city || exif.state || exif.country || '', note: [exif.city && exif.state !== exif.city ? exif.state : '', exif.city || exif.state ? exif.country : ''].filter(Boolean) },
				{ label: 'Camera', value: [exif.make, exif.model].filter(Boolean).join(' '), note: exposure(exif) },
				{
					label: 'File',
					value: dated ? name : fileType(asset?.originalMimeType, asset?.originalFileName),
					note: [width && height ? `${Math.round((width * height) / 1e6) || '<1'} MP` : '', width && height ? `${width} × ${height}` : '', formatSize(exif.fileSizeInByte)].filter(Boolean)
				}
			].filter((f) => f.value),
			chips: (asset?.people || []).map((person) => person?.name).filter(Boolean).map((text) => ({ text, initials: initialsOf(text) })),
			download: {
				href: proxyUrl('original', id),
				name: asset?.originalFileName || undefined,
				label: 'Download original',
				refused: 'Immich refused the download. Re-create the API key in Immich with asset.download turned on, then paste it in Holm’s Immich settings.'
			}
		};
	},

	proxy: {
		original: download({ match: ASSET_ID, path: (id) => `/api/assets/${encodeURIComponent(id)}/original` }),
		// Immich's playback file (a transcode when it made one, else the
		// original) answers Range requests, so the video seeks and Safari plays it.
		video: {
			stream: true,
			cacheControl: 'private, no-store',
			async fetch({ api, params, request }) {
				const id = params.path?.[0];
				if (params.path?.length !== 1 || !ASSET_ID.test(id || '')) return new Response('Invalid id', { status: 400 });
				const range = request.headers.get('range');
				return api.fetch(`/api/assets/${encodeURIComponent(id)}/video/playback`, range ? { headers: { range } } : {});
			}
		},
		thumbnail: image({
			match: ASSET_ID,
			path: (id, query) => {
				const size = SIZES.has(query.get('size')) ? query.get('size') : 'preview';
				return `/api/assets/${encodeURIComponent(id)}/thumbnail?size=${size}`;
			}
		})
	}
});

// A photo's settings as a camera app shows them: ƒ/1.6 · 1/2092 s · 4.2 mm · ISO 32.
function exposure(exif) {
	return [
		exif.fNumber ? `ƒ/${exif.fNumber}` : '',
		exif.exposureTime ? `${exif.exposureTime} s` : '',
		exif.focalLength ? `${Math.round(exif.focalLength * 10) / 10} mm` : '',
		exif.iso ? `ISO ${exif.iso}` : ''
	].filter(Boolean);
}

// A video's length, "1:05" or "1:02:05". Immich sends "H:MM:SS.ffffff";
// newer servers may send milliseconds.
function formatDuration(duration) {
	let seconds;
	if (typeof duration === 'number') seconds = duration / 1000;
	else {
		const m = /^(\d+):(\d+):(\d+(?:\.\d+)?)$/.exec(duration || '');
		if (!m) return '';
		seconds = +m[1] * 3600 + +m[2] * 60 + +m[3];
	}
	// Down, as a player counts: 43.9 s reads 0:43.
	seconds = Math.floor(seconds);
	if (!seconds) return '';
	const [h, m, s] = [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), seconds % 60];
	const pad = (n) => String(n).padStart(2, '0');
	return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

// Immich returns { message, error, statusCode } JSON for API errors.
async function readImmichError(res) {
	try {
		const body = await res.json();
		return body?.message || body?.error || '';
	} catch {
		return '';
	}
}

// A person's chip: "Maya Rao" → "MR".
function initialsOf(name) {
	return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
}
