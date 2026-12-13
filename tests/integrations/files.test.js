// Unit tests for opening Paperless, Papra and Immich results in place: each
// detail reply, the download handlers, and how the proxy names a download.
// Run: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { prepare } from '../../src/lib/server/integrations/contract.js';
import { attachment } from '../../src/lib/server/integrations/proxyMedia.js';
import { fileType, formatSize } from '../../src/lib/server/integrations/files.js';
import paperlessFile from '../../src/lib/server/integrations/paperless.js';
import papraFile from '../../src/lib/server/integrations/papra.js';
import immichFile from '../../src/lib/server/integrations/immich.js';

const paperless = prepare(paperlessFile);
const papra = prepare(papraFile);
const immich = prepare(immichFile);

// A fake app: `routes` maps a path to its JSON; anything else 404s.
function fakeApp(routes) {
	const calls = [];
	const fetch = async (url, init = {}) => {
		const u = new URL(url);
		calls.push({ path: u.pathname, headers: init.headers || {} });
		const body = routes[u.pathname];
		if (body === undefined) return new Response('', { status: 404 });
		return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
	};
	return { fetch, calls };
}

test('a download keeps the app’s file name but is always an attachment', () => {
	assert.equal(attachment('inline; filename="a.pdf"'), 'attachment; filename="a.pdf"');
	assert.equal(attachment("attachment; filename*=UTF-8''r%C3%A9sum%C3%A9.pdf"), "attachment; filename*=UTF-8''r%C3%A9sum%C3%A9.pdf");
	assert.equal(attachment(null), 'attachment');
	assert.equal(attachment('inline'), 'attachment');
	assert.equal(attachment('form-data; name="x"'), 'attachment');
});

test('file facts read like a file manager', () => {
	assert.equal(fileType('application/pdf'), 'PDF');
	assert.equal(fileType('image/jpeg'), 'JPEG');
	assert.equal(fileType('application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'Offer.docx'), 'DOCX');
	assert.equal(fileType('application/octet-stream', 'IMG_1.HEIC'), 'HEIC');
	assert.equal(fileType('text/plain', 'Wi-Fi notes.txt'), 'TXT');
	assert.equal(fileType('text/plain'), 'TXT');
	assert.equal(formatSize(312_000), '312 KB');
	assert.equal(formatSize(4_100_000), '4.1 MB');
	assert.equal(formatSize(0), '');
});

test('paperless: a document opens with its names, pages and Download', async () => {
	const { fetch, calls } = fakeApp({
		'/api/documents/7/': {
			id: 7, title: 'Car insurance renewal 2027', correspondent: 3, document_type: 4, tags: [1, 2, 3], created: '2026-11-02', page_count: 2, mime_type: 'application/pdf', archived_file_name: 'renewal.pdf',
			notes: [
				{ note: 'Paid by card', created: '2026-11-03T09:00:00Z', user: { username: 'sam', first_name: '', last_name: '' } },
				{ note: 'Ask about <no-claims>', created: '2026-11-04T09:00:00Z', user: 5 }
			]
		},
		'/api/correspondents/3/': { name: 'Northstar Insurance' },
		'/api/document_types/4/': { name: 'Invoice' },
		'/api/tags/1/': { name: 'insurance', color: '#a6cee3' },
		'/api/tags/2/': { name: 'car', color: '#b2df8a' },
		'/api/tags/3/': { name: 'old', color: 'red;background:url(x)' }
	});
	const config = { url: 'https://paper.example', token: 'paperless-test-1' };
	const d = await paperless.details({ config, params: { id: '7' }, fetch });
	assert.equal(d.title, 'Car insurance renewal 2027');
	assert.deepEqual(d.fields, [
		{ label: 'From', value: 'Northstar Insurance' },
		{ label: 'Type', value: 'Invoice' },
		{ label: 'Created', at: '2026-11-02' },
		{ role: 'file', label: 'File', value: 'PDF', note: '2 pages' }
	]);
	// A colour that isn't hex never reaches a style attribute.
	assert.deepEqual(d.chips, [{ text: 'insurance', color: '#a6cee3' }, { text: 'car', color: '#b2df8a' }, { text: 'old', color: null }]);
	assert.equal(d.photo, undefined);
	// Notes newest first, escaped, by name.
	assert.deepEqual(d.comments, [
		{ author: 'Note', at: '2026-11-04T09:00:00Z', html: 'Ask about &lt;no-claims&gt;' },
		{ author: 'sam', at: '2026-11-03T09:00:00Z', html: 'Paid by card' }
	]);
	// Its stage shows the file type, never the file: it may be private.
	assert.equal(d.thumbnail, undefined);
	assert.deepEqual(d.download, { href: '/api/integrations/paperless/proxy/file/7', name: 'renewal.pdf' });

	// The names are cached for this token: a second open asks only for the document.
	calls.length = 0;
	await paperless.details({ config, params: { id: '7' }, fetch });
	assert.deepEqual(calls.map((c) => c.path), ['/api/documents/7/']);
});

test('paperless: no page count before 2.13, and a name it can’t read drops out', async () => {
	const { fetch } = fakeApp({ '/api/documents/8/': { id: 8, title: 'Scan', correspondent: 9, tags: [], created: '2026-01-05T00:00:00Z', page_count: null, mime_type: 'image/png', original_file_name: 'scan.png' } });
	const d = await paperless.details({ config: { url: 'https://paper.example', token: 'paperless-test-2' }, params: { id: '8' }, fetch });
	assert.deepEqual(d.fields, [
		{ label: 'Created', at: '2026-01-05' },
		{ role: 'file', label: 'File', value: 'PNG' }
	]);
});

test('paperless: anything but a numeric id is refused before a request', async () => {
	const { fetch, calls } = fakeApp({});
	assert.equal(await paperless.details({ config: { url: 'https://paper.example', token: 't' }, params: { id: '../users' }, fetch }), null);
	assert.equal(calls.length, 0);
});

test('papra: a document opens with its dates, type, size and tags', async () => {
	const { fetch } = fakeApp({
		'/api/organizations/org_abc/documents/doc_xyz': {
			document: {
				id: 'doc_xyz', name: 'Travel insurance — Lisbon trip.pdf', mimeType: 'application/pdf', originalSize: 312_000, createdAt: '2026-09-18T10:00:00.000Z', documentDate: '2026-09-01T00:00:00.000Z',
				tags: [{ name: 'travel', color: '#2D9CDB' }, { name: 'insurance', color: '#EB5757' }, { name: 'old', color: 'url(x)' }], content: 'Policy 42', notes: 'Covers **baggage**'
			}
		}
	});
	const d = await papra.details({ config: { url: 'https://papra.example', token: 't', organization: 'org_abc' }, params: { id: 'doc_xyz' }, fetch });
	assert.equal(d.title, 'Travel insurance — Lisbon trip');
	assert.deepEqual(d.fields, [
		{ label: 'Dated', at: '2026-09-01' },
		{ label: 'Added', at: '2026-09-18T10:00:00.000Z' },
		{ role: 'file', label: 'File', value: 'PDF', note: '312 KB' }
	]);
	assert.deepEqual(d.chips, [{ text: 'travel', color: '#2D9CDB' }, { text: 'insurance', color: '#EB5757' }, { text: 'old', color: null }]);
	assert.equal(d.markdown, 'Covers **baggage**');
	// Neither the file nor its text shows in Holm: a document may be private.
	assert.equal(d.pdf, undefined);
	assert.equal(d.photo, undefined);
	assert.equal(d.text, undefined);

	assert.equal(d.thumbnail, undefined);
	assert.equal(d.download.href, '/api/integrations/papra/proxy/file/doc_xyz');
});

test('papra: the file is fetched from the user’s own organization', async () => {
	const { fetch, calls } = fakeApp({});
	const ctx = (id) => ({ config: { url: 'https://papra.example', token: 't', organization: 'org_abc' }, params: { path: [id] }, request: new Request('https://holm.example/x'), fetch });
	await papra.proxy.file.fetch(ctx('doc_xyz'));
	assert.equal(calls[0].path, '/api/organizations/org_abc/documents/doc_xyz/file');
	assert.equal(calls[0].headers.authorization, 'Bearer t');
	const bad = await papra.proxy.file.fetch(ctx('doc_xyz%2F..'));
	assert.equal(bad.status, 400);
	assert.equal(calls.length, 1);
	assert.equal(papra.proxy.file.download, true);
});

test('immich: a photo opens whole, with place, people and Download original', async () => {
	const id = '11111111-2222-3333-4444-555555555555';
	const { fetch } = fakeApp({
		[`/api/assets/${id}`]: {
			id,
			originalFileName: 'IMG_4012.jpg',
			originalMimeType: 'image/jpeg',
			localDateTime: '2025-07-14T07:42:10.000Z',
			exifInfo: { city: 'Lauterbrunnen', country: 'Switzerland', fileSizeInByte: 4_100_000, exifImageWidth: 4032, exifImageHeight: 3024 },
			people: [{ name: 'Maya Rao' }, { name: '' }, { name: 'Leo Rao' }]
		}
	});
	const d = await immich.details({ config: { url: 'https://photos.example', apiKey: 'k' }, params: { id }, fetch });
	assert.equal(d.photo, `/api/integrations/immich/proxy/thumbnail/${id}?size=preview`);
	assert.equal(d.video, undefined);
	// Headed by the day it was taken, in the clock where it was taken, as Photos apps do.
	assert.equal(d.title, 'Mon, Jul 14, 2025');
	assert.deepEqual(d.facts, ['7:42 AM']);
	assert.deepEqual(d.fields.map((f) => [f.label, f.value, f.note.map((n) => n.replace(/\s/g, ' '))]), [
		['Place', 'Lauterbrunnen', ['Switzerland']],
		['File', 'IMG_4012.jpg', ['12 MP', '4032 × 3024', '4.1 MB']]
	]);
	assert.deepEqual(d.fields.map((f) => f.label), ['Place', 'File']);
	assert.deepEqual(d.chips, [{ text: 'Maya Rao', initials: 'MR' }, { text: 'Leo Rao', initials: 'LR' }]);
	assert.equal(d.download.href, `/api/integrations/immich/proxy/original/${id}`);
	assert.equal(d.download.label, 'Download original');
	assert.match(d.download.refused, /asset\.download/);
});

test('immich: a video plays, with its length, and an upright one reads tall', async () => {
	const id = '11111111-2222-3333-4444-666666666666';
	const { fetch } = fakeApp({
		[`/api/assets/${id}`]: {
			id,
			type: 'VIDEO',
			originalFileName: 'VID_0001.mp4',
			originalMimeType: 'video/mp4',
			fileCreatedAt: '2025-07-14T05:42:10.000Z',
			localDateTime: '2025-07-14T07:42:10.000Z',
			duration: '0:01:05.40000',
			exifInfo: { exifImageWidth: 1920, exifImageHeight: 1080, orientation: '6' }
		}
	});
	const d = await immich.details({ config: { url: 'https://photos.example', apiKey: 'k' }, params: { id }, fetch });
	assert.equal(d.video, `/api/integrations/immich/proxy/video/${id}`);
	assert.deepEqual(d.facts, ['7:42 AM', '1:05']);
	assert.ok(d.fields.find((f) => f.label === 'File').note.includes('1080 × 1920'));
});

test('immich: the video proxy passes Range on to the playback file', async () => {
	const id = '11111111-2222-3333-4444-666666666666';
	const calls = [];
	const fetch = async (url, init) => {
		calls.push({ url: String(url), range: init?.headers?.range });
		return new Response('x', { status: 206, headers: { 'content-type': 'video/mp4' } });
	};
	const handler = immich.proxy.video;
	assert.equal(handler.stream, true);
	const request = new Request('https://holm.example/x', { headers: { range: 'bytes=0-99' } });
	const res = await handler.fetch({ config: { url: 'https://photos.example', apiKey: 'k' }, params: { path: [id] }, request, fetch });
	assert.equal(res.status, 206);
	assert.deepEqual(calls, [{ url: `https://photos.example/api/assets/${id}/video/playback`, range: 'bytes=0-99' }]);
	const bad = await handler.fetch({ config: { url: 'https://photos.example', apiKey: 'k' }, params: { path: ['nope'] }, request, fetch });
	assert.equal(bad.status, 400);
});

test('immich: the setup guide asks for asset.download', () => {
	assert.match(immich.configSchema.find((f) => f.key === 'apiKey').help, /asset\.download/);
});
