// Unit tests for src/lib/server/integrations/plane.js: a work item opens
// with its key and update time under the title, and the rest as rows.
// Run: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prepare } from '../../src/lib/server/integrations/contract.js';

// The adapter reads `integrations.plane` (the cache ttl) from config.yml,
// which CONFIG_PATH points at: here a fixture with none.
const dir = mkdtempSync(join(tmpdir(), 'plane-'));
writeFileSync(join(dir, 'config.yml'), 'apps: []\n', 'utf8');
process.env.CONFIG_PATH = join(dir, 'config.yml');

const plane = prepare((await import('../../src/lib/server/integrations/plane.js')).default);

const PROJECT = '11111111-1111-4111-8111-111111111111';
const ITEM = '22222222-2222-4222-8222-222222222222';
const PARENT = '33333333-3333-4333-8333-333333333333';
const config = { url: 'https://plane.example.com/', workspace: 'home', apiKey: 'k' };

// A date `offset` days from today, as Plane's target_date.
function dateIn(offset) {
	const d = new Date();
	d.setDate(d.getDate() + offset);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function fullDate(date) {
	return new Date(`${date}T00:00:00`).toLocaleDateString('en', { dateStyle: 'full' });
}

// A fake Plane answering the work item and, when it has one, its parent.
function fakePlane(item, parent = null) {
	const calls = [];
	const fetch = async (url) => {
		const u = new URL(url);
		calls.push(u.pathname);
		const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
		if (u.pathname.endsWith(`/work-items/${ITEM}/`)) return json(item);
		if (parent && u.pathname.endsWith(`/work-items/${PARENT}/`)) return json(parent);
		return new Response('', { status: 404 });
	};
	return { fetch, calls };
}

const item = (extra = {}) => ({
	id: ITEM,
	name: 'Redesign the pricing page',
	sequence_id: 42,
	project: { name: 'Website', identifier: 'WEB' },
	state: { name: 'In Progress', color: '#f59e0b' },
	priority: 'high',
	target_date: dateIn(5),
	updated_at: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(),
	labels: [{ name: 'Design', color: '#a855f7' }, { name: 'Odd', color: 'red' }],
	assignees: [{ first_name: 'Maya', last_name: 'Rao' }, { display_name: 'leo' }],
	description_html: '<p>Split it into three cards.</p>',
	...extra
});

test('a work item opens with its key and update time as facts, the rest as rows', async () => {
	const it = item({ parent: { id: PARENT, project_id: PROJECT } });
	const p = fakePlane(it, { id: PARENT, name: 'Site relaunch', sequence_id: 40, project: { identifier: 'WEB' } });
	const d = await plane.details({ config, params: { project: PROJECT, item: ITEM }, fetch: p.fetch });
	assert.equal(d.title, 'Redesign the pricing page');
	assert.deepEqual(d.facts, ['WEB-42', { label: 'Updated', at: it.updated_at }]);
	assert.deepEqual(d.fields, [
		{ label: 'Project', value: 'Website (WEB)' },
		{ label: 'State', value: 'In Progress', color: '#f59e0b' },
		{ label: 'Priority', value: 'High', color: '#f97316' },
		{ label: 'Assignees', chips: [{ text: 'Maya Rao', initials: 'MR' }, { text: 'leo', initials: 'L' }] },
		{ label: 'Labels', chips: [{ text: 'Design', color: '#a855f7' }, { text: 'Odd', color: null }] },
		{ label: 'Due', value: 'In 5 days', title: fullDate(dateIn(5)), warn: false },
		{ label: 'Parent', value: 'WEB-40 · Site relaunch' }
	]);
	assert.equal(d.chips, undefined);
	assert.equal(d.html, '<p>Split it into three cards.</p>');
	// The fake has no comments to give: the view opens without them.
	assert.deepEqual(d.comments, []);
});

test('an overdue date reads in red with how late it is; an item with nothing optional has no rows', async () => {
	const late = fakePlane(item({ target_date: dateIn(-3) }));
	const d = await plane.details({ config, params: { project: PROJECT, item: ITEM }, fetch: late.fetch });
	assert.deepEqual(d.fields.find((f) => f.label === 'Due'), { label: 'Due', value: '3 days ago', title: fullDate(dateIn(-3)), warn: true });

	const bare = fakePlane({ id: ITEM, name: 'x', project: {}, description_html: '<p></p>' });
	const d2 = await plane.details({ config, params: { project: PROJECT, item: ITEM }, fetch: bare.fetch });
	assert.deepEqual(d2.facts, []);
	assert.deepEqual(d2.fields, []);
	assert.equal(d2.html, '');
});

test('a detail request with anything but ids reads as nothing', async () => {
	const p = fakePlane(item());
	assert.equal(await plane.details({ config, params: { project: 'x', item: ITEM }, fetch: p.fetch }), null);
	assert.equal(await plane.details({ config: {}, params: { project: PROJECT, item: ITEM }, fetch: p.fetch }), null);
	assert.deepEqual(p.calls, []);
});
