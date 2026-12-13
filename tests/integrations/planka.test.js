// Unit tests for the detail view of src/lib/server/integrations/planka.js: a
// card opens with its board, list, people, labels in Planka's colours, due
// date, task lists and comments, and a bad id is refused before a request.
// Run: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prepare } from '../../src/lib/server/integrations/contract.js';

// The search reads `integrations.planka` (the cache ttl) from config.yml,
// which CONFIG_PATH points at: here a fixture with none.
const dir = mkdtempSync(join(tmpdir(), 'planka-'));
writeFileSync(join(dir, 'config.yml'), 'apps: []\n', 'utf8');
process.env.CONFIG_PATH = join(dir, 'config.yml');

const planka = prepare((await import('../../src/lib/server/integrations/planka.js')).default);
const config = { url: 'https://planka.example.com', apiKey: 'k' };

function fakeFetch(routes) {
	const calls = [];
	const fetch = async (url) => {
		const u = new URL(url);
		calls.push(u.pathname);
		const body = routes[u.pathname];
		return body === undefined
			? new Response('{}', { status: 404 })
			: new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
	};
	return { fetch, calls };
}

const routes = {
	'/api/cards/101': {
		item: { id: '101', boardId: '20', listId: '30', name: 'Fix the gate latch', description: 'It sticks in the rain.', dueDate: '2020-01-05T00:00:00.000Z', isDueCompleted: false, creatorUserId: '1', createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-03T00:00:00.000Z' },
		included: {
			cardMemberships: [{ cardId: '101', userId: '2' }],
			cardLabels: [{ cardId: '101', labelId: '40' }, { cardId: '101', labelId: '41' }],
			taskLists: [{ id: '51', name: 'Later', position: 2 }, { id: '50', name: 'Parts', position: 1 }],
			tasks: [
				{ id: '61', taskListId: '50', name: 'New spring', isCompleted: true, position: 2 },
				{ id: '60', taskListId: '50', name: 'Oil', isCompleted: false, position: 1 },
				{ id: '62', taskListId: '51', name: 'Paint\nit', isCompleted: false, position: 1 }
			],
			users: [{ id: '1', name: 'Sam Rivera' }]
		}
	},
	'/api/boards/20': {
		item: { id: '20', name: 'Garden' },
		included: {
			lists: [{ id: '30', name: 'Doing', type: 'active' }],
			labels: [{ id: '40', name: 'outdoor', color: 'berry-red' }, { id: '41', name: 'odd', color: 'not-a-colour' }],
			users: [{ id: '2', name: '', username: 'ana' }],
			projects: [{ id: '9', name: 'Home' }]
		}
	},
	'/api/cards/101/comments': {
		items: [{ id: '72', userId: '2', text: 'Bought <b>oil</b>', createdAt: '2026-11-03T00:00:00.000Z' }, { id: '71', userId: '1', text: 'On it', createdAt: '2026-11-02T00:00:00.000Z' }],
		included: { users: [] }
	}
};

test('a card opens with its board, list, people, labels, due date, tasks and comments', async () => {
	const { fetch } = fakeFetch(routes);
	const d = await planka.details({ config, fetch, params: { id: '101' } });
	assert.equal(d.title, 'Fix the gate latch');
	assert.deepEqual(d.facts, [{ label: 'Updated', at: '2026-11-03T00:00:00.000Z' }]);
	assert.deepEqual(d.fields, [
		{ label: 'Board', value: 'Garden', note: 'Home' },
		{ label: 'List', value: 'Doing' },
		{ label: 'Members', chips: [{ text: 'ana', initials: 'A' }] },
		{ label: 'Labels', chips: [{ text: 'outdoor', color: '#e83855' }, { text: 'odd', color: null }] },
		{ label: 'Due', at: '2020-01-05T00:00:00.000Z', warn: true },
		{ label: 'Tasks', value: '1 of 3 done' },
		{ label: 'Created by', value: 'Sam Rivera' }
	]);
	assert.equal(d.markdown, 'It sticks in the rain.\n\n**Parts**\n\n- [ ] Oil\n- [x] New spring\n\n**Later**\n\n- [ ] Paint it');
	assert.deepEqual(d.comments.map((c) => [c.author, c.html]), [['ana', 'Bought &lt;b&gt;oil&lt;/b&gt;'], ['Sam Rivera', 'On it']]);
});

test('a card search row opens its detail view', async () => {
	const { fetch } = fakeFetch({
		'/api/projects': { items: [{ id: '9', name: 'Home' }] },
		'/api/projects/9': { included: { boards: [{ id: '20', name: 'Garden' }] } },
		'/api/boards/20': { included: { cards: [{ id: '101', name: 'Fix the gate latch', listId: '30', isClosed: false }], lists: [{ id: '30', name: 'Doing', type: 'active' }] } }
	});
	const { results } = await planka.searchProviders.cards.query({ config: { ...config, apiKey: `row-${Date.now()}` }, query: 'gate', limit: 10, fetch });
	assert.deepEqual(results[0].detail, { id: '101' });
	assert.equal(results[0].openLabel, 'Open in Planka');
});

test('a bad id is refused before a request', async () => {
	const { fetch, calls } = fakeFetch(routes);
	for (const id of ['../1', '1a', '', undefined]) assert.equal(await planka.details({ config, fetch, params: { id } }), null);
	assert.equal(calls.length, 0);
});
