// Unit tests for src/lib/server/integrations/linkwarden.js: a link opens with
// its screenshot, site, collection, date, tags and description, and an id
// that isn't a number is refused before a request.
// Run: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { prepare } from '../../src/lib/server/integrations/contract.js';
import linkwardenFile from '../../src/lib/server/integrations/linkwarden.js';

const linkwarden = prepare(linkwardenFile);

const config = { url: 'https://lw.example.com/', apiKey: 'key' };

function fakeFetch(body) {
	const calls = [];
	const fetch = async (url, init) => {
		calls.push({ url: new URL(url), init });
		return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
	};
	return { fetch, calls };
}

const link = {
	id: 7, name: 'Pasta aglio e olio', url: 'https://www.food.example.com/pasta', description: 'A late-night pasta',
	createdAt: '2026-11-02T09:00:00.000Z', collection: { name: 'Recipes' }, tags: [{ name: 'pasta' }, { name: 'quick' }],
	image: 'archives/1/7.jpeg', preview: 'archives/preview/1/7.jpeg'
};

test('a link opens with its screenshot, site, collection, date, tags and description', async () => {
	const { fetch, calls } = fakeFetch({ response: link });
	const d = await linkwarden.details({ config, fetch, params: { id: '7' } });
	assert.equal(calls[0].url.pathname, '/api/v1/links/7');
	assert.equal(d.title, 'Pasta aglio e olio');
	assert.equal(d.photo, '/api/integrations/linkwarden/proxy/image/7');
	assert.deepEqual(d.fields, [
		{ label: 'Site', value: 'food.example.com' },
		{ label: 'Collection', value: 'Recipes' },
		{ label: 'Added', at: '2026-11-02T09:00:00.000Z' }
	]);
	assert.deepEqual(d.chips, [{ text: 'pasta' }, { text: 'quick' }]);
	assert.equal(d.text, 'A late-night pasta');
});

test('without a screenshot the preview shows, and without either no photo', async () => {
	const preview = fakeFetch({ response: { ...link, image: 'unavailable' } });
	assert.equal((await linkwarden.details({ config, fetch: preview.fetch, params: { id: '7' } })).photo, '/api/integrations/linkwarden/proxy/preview/7');
	const none = fakeFetch({ response: { ...link, image: 'unavailable', preview: 'unavailable' } });
	assert.equal((await linkwarden.details({ config, fetch: none.fetch, params: { id: '7' } })).photo, undefined);
});

test('an id that is not a number is refused before a request', async () => {
	const { fetch, calls } = fakeFetch({ response: link });
	assert.equal(await linkwarden.details({ config, fetch, params: { id: '../users' } }), null);
	assert.equal(calls.length, 0);
});

test('a search result opens its details', async () => {
	const { fetch } = fakeFetch({ data: { links: [link] } });
	const res = await linkwarden.searchProviders.links.query({ config, query: 'pasta', limit: 24, fetch });
	assert.deepEqual(res.results[0].detail, { id: '7' });
	assert.equal(res.results[0].href, 'https://lw.example.com/links/7');
});

test('a link keeps its page as the original; an upload has none', async () => {
	const upload = { ...link, id: 8, name: 'Lease', url: null, type: 'pdf' };
	const { fetch } = fakeFetch({ data: { links: [link, upload] } });
	const res = await linkwarden.searchProviders.links.query({ config, query: 'x', limit: 24, fetch });
	assert.deepEqual(res.results.map((r) => r.original), ['https://www.food.example.com/pasta', undefined]);
});
