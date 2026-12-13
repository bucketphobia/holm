// Nextcloud integration.
//
// Surfaces:
//   - searchProviders.files — searches files via OCS Unified Search API;
//     pictures come back as `image`, folders as `folder`
//   - details — a file's type, size, day and folder; an image also whole, a
//               file also as a download
//   - proxy.thumbnail — the files' thumbnails, fetched with the user's app password
//   - proxy.preview, .file — an image's large preview, and a file as a download

import { fileType, formatSize, withoutExtension } from './files.js';

const FILE_ID = /^\d{1,20}$/;
// A path as base64url, the one segment of a download's URL.
const PATH_ID = /^[A-Za-z0-9_-]{1,4000}$/;

// What a file's details need from WebDAV.
const PROPS = '<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns" xmlns:nc="http://nextcloud.org/ns"><d:prop><d:getlastmodified/><d:getcontentlength/><d:getcontenttype/><nc:has-preview/></d:prop></d:propfind>';

/** @type {import('./_types.js').IntegrationFile} */
export default ({ auth, fields, HttpError }) => {
	const basic = auth.basic('username', 'appPassword');
	return {
		contract: 1,
		id: 'nextcloud',
		name: 'Nextcloud',
		shortcut: 'f',
		description: 'File storage with search',
		// OCS endpoints answer only requests that say they are API calls.
		auth: (config) => ({ ...basic(config), 'OCS-APIRequest': 'true' }),

		configSchema: [
			fields.url('Nextcloud', { placeholder: 'https://cloud.example.com' }),
			fields.text('username', 'Username', { placeholder: 'your-username' }),
			fields.secret('appPassword', 'App Password', {
				help: '1. Open **Settings → Security**\n2. Scroll to **Devices & Sessions**\n3. Enter a name and click **Create new app password**\n4. Copy the generated password',
				helpUrl: { path: '/settings/user/security', label: 'Open security settings' }
			})
		],

		test: {
			path: '/ocs/v2.php/cloud/user?format=json',
			rejected: 'Authentication failed — check username and app password',
			ok: (data, { config }) => `Connected as ${data?.ocs?.data?.displayname || data?.ocs?.data?.['display-name'] || config.username}`
		},

		searchProviders: {
			files: {
				label: 'Files',
				kind: 'file',
				async query({ api, proxyUrl, query, limit }) {
					const trimmed = (query || '').trim();
					if (!trimmed) return { results: [] };
					const data = await api.get('/ocs/v2.php/search/providers/files/search', {
						query: { term: trimmed, limit: Math.min(limit || 10, 25), format: 'json' }
					});
					const entries = data?.ocs?.data?.entries || [];
					return {
						results: entries.map((entry, i) => {
							const { fileId, path } = entry.attributes || {};
							const kind = kindOf(entry);
							// A folder opens in Nextcloud. A picture with a preview opens
							// whole, any other file as a document: its type, never its contents.
							const image = kind === 'image' && !!entry.thumbnailUrl;
							const detail = kind !== 'folder' && FILE_ID.test(fileId || '') && cleanPath(path) ? { id: fileId, path } : null;
							// A picture shows as a tile: its preview at the tile's size.
							const thumb = entry.thumbnailUrl && (image ? tileSize(entry.thumbnailUrl) : entry.thumbnailUrl);
							return {
								id: entry.resourceUrl || String(i),
								title: entry.title || 'Untitled',
								subtitle: entry.subline || '',
								thumbnail: thumb ? proxyUrl('thumbnail', btoa(thumb)) : null,
								href: entry.resourceUrl || api.base,
								meta: { kind: image ? 'image' : kind === 'folder' ? 'folder' : detail ? 'document' : 'file' },
								...(detail ? { detail, openLabel: 'Open in Nextcloud' } : {})
							};
						})
					};
				}
			}
		},

		/**
		 * A file (`{ id, path }`, from its search entry): WebDAV gives its type,
		 * size and day. An image Nextcloud can preview shows whole.
		 */
		async details({ api, config, proxyUrl, params }) {
			const path = cleanPath(params?.path);
			if (!path || !FILE_ID.test(params?.id || '') || !config.username) return null;
			const res = await api.fetch(davPath(config, path), { method: 'PROPFIND', headers: { depth: '0', 'content-type': 'application/xml' }, body: PROPS });
			if (res.status === 404) throw new Error('This file is gone from Nextcloud');
			if (!res.ok) throw new HttpError(res);
			const xml = await res.text();
			const name = path.split('/').pop();
			const mime = prop(xml, 'getcontenttype');
			const size = Number(prop(xml, 'getcontentlength'));
			const modified = prop(xml, 'getlastmodified');
			const folder = path.split('/').slice(0, -1).join('/');
			const image = mime.startsWith('image/') && prop(xml, 'has-preview') === 'true';
			return {
				title: image ? name : withoutExtension(name),
				...(image ? { photo: proxyUrl('preview', params.id) } : {}),
				fields: [
					{ label: 'Modified', at: modified ? new Date(modified).toISOString() : '' },
					{ role: 'file', label: 'File', value: fileType(mime, name), ...(formatSize(size) ? { note: formatSize(size) } : {}) },
					{ label: 'Folder', value: folder || 'Home' }
				].filter((f) => f.value || f.at),
				download: { href: proxyUrl('file', Buffer.from(path).toString('base64url')), name }
			};
		},

		proxy: {
			// An image's preview, the size of the detail view.
			preview: {
				cacheControl: 'private, max-age=3600',
				async fetch({ api, params }) {
					const id = params.path?.[0];
					if (params.path?.length !== 1 || !FILE_ID.test(id || '')) return new Response('Invalid id', { status: 400 });
					return api.fetch(`/index.php/core/preview?${new URLSearchParams({ fileId: id, x: '1600', y: '1600', a: '1' })}`);
				}
			},
			// A file as a download, by its path: WebDAV has no URL by id.
			file: {
				download: true,
				stream: true,
				async fetch({ api, config, params }) {
					const id = params.path?.[0];
					const path = params.path?.length === 1 && PATH_ID.test(id || '') ? cleanPath(Buffer.from(id, 'base64url').toString('utf8')) : null;
					if (!path) return new Response('Invalid id', { status: 400 });
					return api.fetch(davPath(config, path));
				}
			},
			// Hand-written, not `image`: the id is a whole upstream URL, which
			// may carry the server's own subpath, so it can't be an API path.
			thumbnail: {
				cacheControl: 'private, max-age=3600',
				async fetch({ api, config, params, fetch }) {
					const id = params.path?.[0];
					if (!id) return new Response('Missing thumbnail reference', { status: 400 });
					// The ID is a base64-encoded upstream thumbnail URL
					let upstreamUrl;
					try {
						upstreamUrl = atob(id);
					} catch {
						return new Response('Invalid thumbnail reference', { status: 400 });
					}
					// Resolve relative URLs, then require the exact origin of the
					// configured server: the request carries the user's credentials.
					const base = api.base;
					if (upstreamUrl.startsWith('/') && !upstreamUrl.startsWith('//')) {
						upstreamUrl = base + upstreamUrl;
					}
					if (!sameOrigin(upstreamUrl, base)) {
						return new Response('Thumbnail URL not on configured Nextcloud host', { status: 403 });
					}
					return fetch(upstreamUrl, { method: 'GET', headers: basic(config) });
				}
			}
		}
	};
};

// A path under the user's files, '/Photos/a.jpg', or null: no '.' or '..'
// segment, no control characters.
function cleanPath(path) {
	if (typeof path !== 'string' || !path.startsWith('/') || path.length > 2000) return null;
	const parts = path.split('/').slice(1);
	if (parts.some((p) => !p || p === '.' || p === '..' || /[\u0000-\u001f\\]/.test(p))) return null;
	return path;
}

function davPath(config, path) {
	return `/remote.php/dav/files/${encodeURIComponent(config.username)}${path.split('/').map(encodeURIComponent).join('/')}`;
}

// One property's text from a PROPFIND reply, whatever its namespace prefix.
function prop(xml, name) {
	const m = new RegExp(`<(?:[\\w-]+:)?${name}(?:\\s[^>]*)?>([^<]*)</`).exec(xml);
	return m ? m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').trim() : '';
}

const IMAGE = /\.(jpe?g|png|gif|webp|heic|heif|avif|bmp|tiff?)$/i;

// Nextcloud names a folder's icon `icon-folder` and a file's by its type
// (…/filetypes/image.svg); the extension covers a server that sends neither.
export function kindOf(entry) {
	const icon = entry.icon || '';
	if (icon === 'icon-folder' || icon.includes('filetypes/folder')) return 'folder';
	if (icon.includes('filetypes/image') || IMAGE.test(entry.title || '')) return 'image';
	return 'file';
}

// Search sends a 32 px preview, enough for a row's icon but blurry on a
// 96 px tile: ask for 192, for sharp screens.
export function tileSize(url) {
	try {
		const u = new URL(url, 'http://relative.invalid');
		if (!u.searchParams.has('x')) return url;
		u.searchParams.set('x', '192');
		u.searchParams.set('y', '192');
		return u.origin === 'http://relative.invalid' ? u.pathname + u.search : u.href;
	} catch {
		return url;
	}
}

function sameOrigin(url, base) {
	try {
		return new URL(url).origin === new URL(base).origin;
	} catch {
		return false;
	}
}
