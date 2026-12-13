// Unit tests for src/lib/server/integrations/miniflux.js: an article opens in
// place and is marked read, and Star and Read save only when they change.
// Run: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';

import minifluxModule from '../../src/lib/server/integrations/miniflux.js';
import { prepare } from '../../src/lib/server/integrations/contract.js';

const miniflux = prepare(minifluxModule);

const entry = () => ({
	id: 51,
	title: 'Announcing Rust 1.99.0',
	url: 'https://blog.rust-lang.org/2026/10/01/Rust-1.99.0/',
	author: 'The Rust Release Team',
	published_at: '2026-10-01T00:00:00Z',
	reading_time: 4,
	status: 'unread',
	starred: false,
	content: '<p>The Rust team is happy…</p>',
	feed: { title: 'Rust Blog', icon: { icon_id: 4 } }
});

function fakeMiniflux({ stored = entry(), putStatus = 204 } = {}) {
	const calls = [];
	const fetch = async (url, init = {}) => {
		const u = new URL(url);
		const method = init.method || 'GET';
		calls.push({ method, path: u.pathname, body: init.body && JSON.parse(init.body) });
		const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
		if (method === 'PUT') {
			if (putStatus !== 204) return new Response('', { status: putStatus });
			if (u.pathname === '/v1/entries') stored.status = JSON.parse(init.body).status;
			if (u.pathname === '/v1/entries/51/bookmark') stored.starred = !stored.starred;
			return new Response(null, { status: 204 });
		}
		if (u.pathname === '/v1/entries') return json({ entries: [stored] });
		if (u.pathname === '/v1/entries/51') return json(stored);
		return new Response('', { status: 404 });
	};
	return { fetch, calls, stored };
}

const config = { url: 'https://rss.example.com/', apiKey: 'k' };
const puts = (calls) => calls.filter((c) => c.method === 'PUT');

test('a result opens in place, and its open button goes to the original', async () => {
	const { fetch } = fakeMiniflux();
	const { results } = await miniflux.searchProviders.articles.query({ config, query: 'rust', limit: 10, fetch });
	assert.deepEqual(results[0].detail, { id: '51' });
	assert.equal(results[0].href, 'https://blog.rust-lang.org/2026/10/01/Rust-1.99.0/');
	assert.equal(results[0].openLabel, 'Open original');
});

test('details: the article in full, marked read on opening', async () => {
	const { fetch, calls, stored } = fakeMiniflux();
	const d = await miniflux.details({ config, params: { id: '51' }, fetch });
	assert.equal(d.title, 'Announcing Rust 1.99.0');
	assert.match(d.thumbnail, /\/proxy\/icon\/4/);
	assert.deepEqual(d.facts, ['Rust Blog', 'by The Rust Release Team', { at: '2026-10-01T00:00:00Z' }, '4 min read']);
	assert.equal(d.html, '<p>The Rust team is happy…</p>');
	assert.deepEqual(d.toggles.map((t) => [t.key, t.on]), [['star', false], ['read', true]]);
	assert.deepEqual(puts(calls), [{ method: 'PUT', path: '/v1/entries', body: { entry_ids: [51], status: 'read' } }]);
	assert.equal(stored.status, 'read');

	// Already read: nothing to save.
	await miniflux.details({ config, params: { id: '51' }, fetch });
	assert.equal(puts(calls).length, 1);
	assert.equal(await miniflux.details({ config, params: { id: '51/x' }, fetch }), null);
});

test('star flips only when it differs, read sets the status', async () => {
	const { fetch, calls, stored } = fakeMiniflux();
	const run = (key, params) => miniflux.actions[key].run({ config, params, fetch });

	assert.deepEqual(await run('star', { id: '51', on: true }), { ok: true, message: 'Saved' });
	assert.equal(stored.starred, true);
	await run('star', { id: '51', on: true });
	assert.equal(puts(calls).length, 1);

	assert.deepEqual(await run('read', { id: '51', on: false }), { ok: true, message: 'Saved' });
	assert.equal(stored.status, 'unread');
	assert.equal((await run('read', { id: '51', on: 'yes' })).message, 'Invalid article');
	assert.equal((await run('star', { id: '../me', on: true })).message, 'Invalid article');
});

test('a refused key says so', async () => {
	const { fetch } = fakeMiniflux({ putStatus: 401 });
	const res = await miniflux.actions.read.run({ config, params: { id: '51', on: true }, fetch });
	assert.deepEqual(res, { ok: false, message: 'Miniflux refused the change. Check the API key.' });
});
