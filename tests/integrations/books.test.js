// Unit tests for the detail views of src/lib/server/integrations/
// audiobookshelf.js, kavita.js and komga.js: a book or series opens with its
// facts, genres, people and summary, and a bad id is refused before a request.
// Run: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { prepare } from '../../src/lib/server/integrations/contract.js';
import absFile from '../../src/lib/server/integrations/audiobookshelf.js';
import kavitaFile from '../../src/lib/server/integrations/kavita.js';
import komgaFile from '../../src/lib/server/integrations/komga.js';

const abs = prepare(absFile);
const kavita = prepare(kavitaFile);
const komga = prepare(komgaFile);

// Answers by path; anything else is a 404.
function fakeFetch(routes) {
	const calls = [];
	const fetch = async (url, init) => {
		const u = new URL(url);
		calls.push(u);
		const body = routes[u.pathname];
		return body === undefined
			? new Response('{}', { status: 404 })
			: new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
	};
	return { fetch, calls };
}

const book = {
	id: 'li-1', mediaType: 'book',
	media: {
		duration: 45240,
		metadata: {
			title: 'The Monsoon Ledger', authors: [{ name: 'Asha Kelkar' }], narrators: ['Rohan Dutt'],
			series: [{ name: 'Deccan Chronicles', sequence: '2' }], genres: ['Mystery'], publishedYear: '2024',
			publisher: 'Konkan House', description: '<p>A ledger that does not add up.</p>'
		}
	},
	userMediaProgress: { progress: 0.42, isFinished: false }
};

test('Audiobookshelf: a book opens with its length, progress, people and description', async () => {
	const { fetch, calls } = fakeFetch({ '/api/items/li-1': book });
	const d = await abs.details({ config: { url: 'https://abs.example.com', apiKey: 'k' }, fetch, params: { id: 'li-1' } });
	assert.equal(calls[0].searchParams.get('include'), 'progress');
	assert.equal(d.title, 'The Monsoon Ledger');
	assert.deepEqual(d.facts, ['Audiobook', '2024', '12h 34m', { text: '42% listened', progress: 0.42 }]);
	assert.deepEqual(d.chips, ['Mystery']);
	assert.deepEqual(d.fields, [
		{ label: 'Author', value: 'Asha Kelkar' },
		{ label: 'Narrated by', value: 'Rohan Dutt' },
		{ label: 'Series', value: 'Deccan Chronicles #2' },
		{ label: 'Publisher', value: 'Konkan House' }
	]);
	assert.equal(d.html, '<p>A ledger that does not add up.</p>');
});

test('Audiobookshelf: a podcast counts its episodes; a finished book says so', async () => {
	const podcast = { id: 'p-1', mediaType: 'podcast', media: { episodes: [{}, {}], metadata: { title: 'Fort Stories', author: 'Trail Notes', releaseDate: '2023-06-01' } } };
	const { fetch } = fakeFetch({ '/api/items/p-1': podcast, '/api/items/li-1': { ...book, userMediaProgress: { isFinished: true } } });
	const config = { url: 'https://abs.example.com', apiKey: 'k' };
	const p = await abs.details({ config, fetch, params: { id: 'p-1' } });
	assert.deepEqual(p.facts, ['Podcast', '2023', '2 episodes']);
	assert.deepEqual(p.fields, [{ label: 'Author', value: 'Trail Notes' }]);
	assert.equal((await abs.details({ config, fetch, params: { id: 'li-1' } })).facts.at(-1), 'Finished');
});

test('Kavita: a series opens with its pages, status, progress, writers and summary', async () => {
	const { fetch } = fakeFetch({
		'/api/series/1': { id: 1, name: 'Deccan Riders', libraryName: 'Comics', pages: 1240, pagesRead: 310 },
		'/api/series/metadata': { releaseYear: 2019, publicationStatus: 2, genres: [{ title: 'Adventure' }], writers: [{ name: 'Neel Apte' }], publishers: [], summary: 'Six riders.' }
	});
	const d = await kavita.details({ config: { url: 'https://kavita.example.com', apiKey: 'k' }, fetch, params: { id: '1' } });
	assert.deepEqual(d.facts, ['Comics', '2019', '1,240 pages', 'Completed', { text: '25% read', progress: 0.25 }]);
	assert.deepEqual(d.chips, ['Adventure']);
	assert.deepEqual(d.fields, [{ label: 'Writer', value: 'Neel Apte' }]);
	assert.equal(d.html, 'Six riders.');
});

test('Komga: a series opens with its books, status, how many are read, writers and summary', async () => {
	const { fetch } = fakeFetch({
		'/api/v1/series/A1B2': {
			id: 'A1B2', name: 'salt', booksCount: 7, booksReadCount: 3,
			metadata: { title: 'Salt & Stone', status: 'ONGOING', summary: 'Salt pans.', publisher: 'Tidewater Press', genres: ['Drama'] },
			booksMetadata: { authors: [{ name: 'Mira Joshi', role: 'writer' }, { name: 'Dev Rao', role: 'penciller' }], releaseDate: '2021-03-01' }
		}
	});
	const d = await komga.details({ config: { url: 'https://komga.example.com', apiKey: 'k' }, fetch, params: { id: 'A1B2' } });
	assert.deepEqual(d.facts, ['7 books', '2021', 'Ongoing', '3 of 7 read']);
	assert.deepEqual(d.fields, [{ label: 'Writer', value: 'Mira Joshi' }, { label: 'Publisher', value: 'Tidewater Press' }]);
	assert.equal(d.text, 'Salt pans.');
});

test('a bad id is refused before a request', async () => {
	const { fetch, calls } = fakeFetch({});
	assert.equal(await abs.details({ config: { url: 'https://abs.example.com', apiKey: 'k' }, fetch, params: { id: '../me' } }), null);
	assert.equal(await kavita.details({ config: { url: 'https://kavita.example.com', apiKey: 'k' }, fetch, params: { id: '1/../2' } }), null);
	assert.equal(await komga.details({ config: { url: 'https://komga.example.com', apiKey: 'k' }, fetch, params: { id: 'a-b' } }), null);
	assert.equal(calls.length, 0);
});
