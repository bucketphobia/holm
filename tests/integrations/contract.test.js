// Unit tests for the contract check Holm runs on every integration at start:
// a key the contract doesn't name fails, with the key in the reason.
// Run: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { prepare } from '../../src/lib/server/integrations/contract.js';
import { resultType, DEFAULTS } from '../../src/lib/integrations/resultTypes.js';

const minimal = () => ({
	contract: 1,
	id: 'example',
	name: 'Example',
	description: 'An example',
	configSchema: [{ key: 'url', type: 'url', label: 'URL' }],
	test: { path: '/api/me' },
	searchProviders: { items: { label: 'Items', async query() { return { results: [] }; } } }
});

test('a file that fits the contract is readied', () => {
	const ready = prepare(minimal);
	assert.equal(ready.id, 'example');
});

test('a top-level key outside the contract fails with the key named', () => {
	const { searchProviders, ...rest } = minimal();
	assert.throws(() => prepare({ ...rest, searchProvider: searchProviders }), /sets searchProvider, which is not part of the contract/);
});

test('a search option outside the list fails with the option named', () => {
	const a = minimal();
	a.searchProviders.items.kinds = 'document';
	assert.throws(() => prepare(a), /search section items sets kinds, which is not a search option/);
});

test('only takes scoped or plain, and the old scoped and plainOnly names fail', () => {
	for (const only of ['scoped', 'plain']) {
		const a = minimal();
		a.searchProviders.items.only = only;
		assert.equal(prepare(a).searchProviders.items.only, only);
	}
	const bad = minimal();
	bad.searchProviders.items.only = 'everywhere';
	assert.throws(() => prepare(bad), /search section items has only everywhere, which is not scoped or plain/);
	for (const old of ['scoped', 'plainOnly']) {
		const a = minimal();
		a.searchProviders.items[old] = true;
		assert.throws(() => prepare(a), new RegExp(`search section items sets ${old}, which is not a search option`));
	}
});

test('a result without meta.kind takes its section\'s kind, and one that sets it keeps it', async () => {
	const a = minimal();
	a.searchProviders.items.kind = 'document';
	a.searchProviders.items.query = async () => ({ results: [{ id: '1' }, { id: '2', meta: { status: 'Open' } }, { id: '3', meta: { kind: 'file' } }], more: 'm' });
	const out = await prepare(a).searchProviders.items.query({});
	assert.deepEqual(out.results.map((r) => r.meta), [{ kind: 'document' }, { status: 'Open', kind: 'document' }, { kind: 'file' }]);
	assert.equal(out.more, 'm');
	const bare = await prepare(minimal()).searchProviders.items.query({});
	assert.deepEqual(bare, { results: [] });
});

test('icon defaults to the Dashboard Icons entry named like the id; null stays none', () => {
	assert.equal(prepare(minimal()).icon, 'di:example');
	assert.equal(prepare({ ...minimal(), icon: null }).icon, null);
	assert.equal(prepare({ ...minimal(), icon: 'di:other' }).icon, 'di:other');
});

test('linked groups to, connect and via, and the old three names fail', async () => {
	const a = { ...minimal(), linked: { to: ['other'], async connect(ctx) { return { base: ctx.api.base }; }, async via() { return ['other']; } } };
	const ready = prepare(a);
	assert.deepEqual(ready.linked.to, ['other']);
	assert.deepEqual(await ready.linked.connect({ config: { url: 'http://x' }, linked: {}, fetch }), { base: 'http://x' });
	assert.deepEqual(await ready.linked.via({ config: { url: 'http://x' }, fetch }), ['other']);
	assert.throws(() => prepare({ ...minimal(), linked: { connect: a.linked.connect } }), /`linked` needs a `to` list/);
	assert.throws(() => prepare({ ...minimal(), linked: { to: ['other'], connectFromLinked() {} } }), /`linked` sets connectFromLinked/);
	for (const old of ['linkedTo', 'connectFromLinked', 'linkedVia']) {
		assert.throws(() => prepare({ ...minimal(), [old]: [] }), new RegExp(`sets ${old}, which is not part of the contract`));
	}
});

test('a result type is its row over the defaults, and an unknown kind is the defaults', () => {
	assert.deepEqual(resultType('other'), DEFAULTS);
	assert.deepEqual(resultType('nope'), DEFAULTS);
	assert.deepEqual(resultType(undefined), DEFAULTS);
	assert.deepEqual(resultType('file'), { ...DEFAULTS, name: 'File', order: 1, view: 'viewer' });
	assert.equal(resultType('music').layout, 'tracks');
	assert.equal(resultType('music').art, 'poster');
});

test('another contract version is refused', () => {
	assert.throws(() => prepare({ ...minimal(), contract: 2 }), /written for contract 2/);
});

// One per object the file writes: a typo there would otherwise do nothing.
const typo = {
	field: (a) => (a.configSchema[0].helpURL = { path: '/settings', label: 'Settings' }),
	helpUrl: (a) => (a.configSchema[0].helpUrl = { path: '/settings', label: 'Settings', baseKey: 'url' }),
	option: (a) => a.configSchema.push({ key: 'color', type: 'color', label: 'Colour', options: [{ value: 'red', label: 'Red', color: '#f00' }] }),
	test: (a) => (a.test.rejectd = 'Wrong key'),
	signIn: (a) => (a.signIn = { label: 'Sign in', async start() {}, async poll() {}, pol() {} }),
	actions: (a) => (a.actions = { save: { async run() {}, label: 'Save' } }),
	proxy: (a) => (a.proxy = { thumbnail: { async fetch() {}, defaultCacheControl: 'max-age=60' } }),
	widgets: (a) => (a.widgets = { player: { label: 'Player', descripton: 'Plays' } })
};
const named = {
	field: /field url sets helpURL/,
	helpUrl: /field url helpUrl sets baseKey/,
	option: /field color option red sets color/,
	test: /`test` sets rejectd/,
	signIn: /`signIn` sets pol/,
	actions: /actions\.save sets label/,
	proxy: /proxy\.thumbnail sets defaultCacheControl/,
	widgets: /widgets\.player sets descripton/
};
for (const [list, write] of Object.entries(typo)) {
	test(`an unknown key in a ${list} entry fails with the place and the key named`, () => {
		const a = minimal();
		write(a);
		assert.throws(() => prepare(a), named[list]);
	});
}

test('an unknown key in image() fails the file with the key named', () => {
	const file = ({ image }) => ({ ...minimal(), proxy: { thumbnail: image({ mach: /^\d+$/, path: (id) => `/img/${id}` }) } });
	assert.throws(() => prepare(file), /image\(\) sets mach, which is not one of match, path, url, cacheControl/);
});

test('an unknown key in download() fails the file with the key named', () => {
	const file = ({ download }) => ({ ...minimal(), proxy: { file: download({ match: /^\d+$/, path: (id) => `/file/${id}`, cacheControl: 'no-store' }) } });
	assert.throws(() => prepare(file), /download\(\) sets cacheControl, which is not one of match, path/);
});
