// Paperless-ngx integration.
//
// Surfaces:
//   - searchProviders.documents — searches documents via full-text query API
//   - details — a document's file-type icon beside its facts, tags and notes,
//     with Download
//   - proxy.file — the document itself, as Download saves it

import { fileType } from './files.js';

// Paperless document ids are integers.
const DOC_ID = /^\d+$/;

// Paperless gives a document's correspondent, type and tags as ids. Their
// names (and a tag's colour) are looked up per token and kept for a few
// minutes, so opening one document after another asks for each once.
const nameCache = new Map();
const NAME_CACHE_TTL_MS = 5 * 60_000; // 5 minutes
const NAME_CACHE_MAX = 2000;

/** @type {import('./_types.js').IntegrationFile} */
export default ({ auth, fields, image, download }) => ({
	contract: 1,
	id: 'paperless',
	name: 'Paperless-ngx',
	icon: 'di:paperless-ngx',
	shortcut: 'd',
	description: 'Document management with full-text search',
	auth: auth.token('token'),

	configSchema: [
		fields.url('Paperless', { help: 'Base URL of your Paperless-ngx server' }),
		fields.secret('token', 'API Token', {
			help: '1. Open **Settings → Administration**\n2. Scroll to **Auth Tokens**\n3. Click **Add Token** and copy the value',
			helpUrl: { path: '/dashboard', label: 'Open Paperless settings' }
		})
	],

	test: {
		path: '/api/documents/?page=1&page_size=1',
		rejected: 'Token rejected — check that it is a valid API token',
		ok: (data) => {
			const count = data?.count ?? 0;
			return `Connected — ${count} document${count !== 1 ? 's' : ''} in library`;
		}
	},

	searchProviders: {
		documents: {
			label: 'Documents',
			kind: 'document',
			async query({ api, proxyUrl, query, limit }) {
				const trimmed = (query || '').trim();
				if (!trimmed) return { results: [] };
				const data = await api.get('/api/documents/', {
					query: { query: trimmed, page_size: Math.min(limit || 10, 25) }
				});
				return {
					results: (data?.results || []).map((doc) => ({
						id: String(doc.id),
						title: doc.title || `Document #${doc.id}`,
						subtitle: doc.__search_hit__?.highlights
							? stripHighlightTags(doc.__search_hit__.highlights)
							: doc.correspondent_name || '',
						thumbnail: proxyUrl('thumbnail', String(doc.id)),
						href: `${api.base}/documents/${doc.id}/details`,
						openLabel: 'Open in Paperless',
						// Opens in the viewer, with Open and Download in its pane.
						detail: { id: String(doc.id) }
					})),
					more: `${api.base}/documents?${new URLSearchParams({ query: trimmed })}`
				};
			}
		}
	},

	/**
	 * A document: who sent it, its type, date, pages and file type, its tags
	 * in their colours and its notes. `page_count` is null before Paperless
	 * 2.13, so pages drop out there; `notes` came in 1.16. Download saves the archived PDF when Paperless made one, else the
	 * original, the same file Paperless's own Download gives.
	 */
	async details({ api, config, proxyUrl, params }) {
		const id = String(params?.id ?? '');
		if (!DOC_ID.test(id)) return null;
		const doc = await api.get(`/api/documents/${id}/`);
		const [correspondent, type, ...tags] = await Promise.all([
			nameOf(api, config, 'correspondents', doc.correspondent).then((c) => c.name),
			nameOf(api, config, 'document_types', doc.document_type).then((t) => t.name),
			...(doc.tags || []).map((tag) => nameOf(api, config, 'tags', tag))
		]);
		const pages = doc.page_count;
		const file = doc.archived_file_name || doc.original_file_name || '';
		return {
			title: doc.title || `Document #${id}`,
			// The viewer's rows, in its pane under the title.
			fields: [
				{ label: 'From', value: correspondent },
				{ label: 'Type', value: type },
				{ label: 'Created', at: String(doc.created || '').slice(0, 10) },
				{ role: 'file', label: 'File', value: doc.archived_file_name ? 'PDF' : fileType(doc.mime_type, file), ...(pages ? { note: `${pages} ${pages === 1 ? 'page' : 'pages'}` } : {}) }
			].filter((f) => f.value || f.at),
			chips: tags.filter((tag) => tag.name).map((tag) => ({ text: tag.name, color: safeColor(tag.color) })),
			comments: (Array.isArray(doc.notes) ? doc.notes : [])
				.filter((n) => n?.note)
				.sort((a, b) => String(b.created || '').localeCompare(String(a.created || '')))
				.map((n) => ({ author: authorOf(n.user), at: n.created || undefined, html: escapeHtml(n.note).replace(/\n/g, '<br>') })),
			download: { href: proxyUrl('file', id), name: file || undefined }
		};
	},

	proxy: {
		thumbnail: image({ match: DOC_ID, path: (id) => `/api/documents/${id}/thumb/` }),
		file: download({ match: DOC_ID, path: (id) => `/api/documents/${id}/download/` })
	}
});

// The name of a correspondent, document type or tag, with a tag's colour;
// name '' when it has none or this token can't read it: a missing name
// leaves the document's view whole.
async function nameOf(api, config, kind, id) {
	if (!Number.isInteger(id)) return { name: '' };
	const key = `${config.url}:${config.token}:${kind}:${id}`;
	const cached = nameCache.get(key);
	if (cached && Date.now() < cached.expiresAt) return cached.item;
	const item = await api.get(`/api/${kind}/${id}/`).catch(() => null);
	if (!item) return { name: '' };
	const named = { name: item.name || '', color: item.color || undefined };
	if (nameCache.size >= NAME_CACHE_MAX) nameCache.clear();
	nameCache.set(key, { item: named, expiresAt: Date.now() + NAME_CACHE_TTL_MS });
	return named;
}

// A note's author: Paperless 2 gives the user, 1.x only their id.
function authorOf(user) {
	if (!user || typeof user !== 'object') return 'Note';
	return [user.first_name, user.last_name].filter(Boolean).join(' ') || user.username || 'Note';
}

function escapeHtml(text) {
	return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// Strip <span> highlight tags from Paperless search hit highlights
function stripHighlightTags(highlights) {
	if (!highlights) return '';
	return highlights.replace(/<\/?span[^>]*>/g, '').trim().slice(0, 120);
}

// Tag colours are hex; anything else isn't put in a style attribute.
function safeColor(c) {
	return /^#[0-9a-f]{3,8}$/i.test(c || '') ? c : null;
}
