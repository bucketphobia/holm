// `groups:` on an integration, through the real routes: someone outside the
// groups doesn't get it listed, and every route that takes its id refuses
// them, as do search, the widget feed and a linked sign-in.
// Run: npm test

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

register('../helpers/kitAlias.js', import.meta.url);

// Photos and the calendar are for admins (one word, not a list), Jellyfin
// for media; Paperless and Seerr are everyone's.
const dir = mkdtempSync(join(tmpdir(), 'holm-groups-'));
writeFileSync(
	join(dir, 'config.yml'),
	`auth:
  enabled: true
integrations:
  immich:
    default_url: "https://photos.example"
    groups: admins
  caldav:
    default_url: "https://cal.example"
    groups: ["admins"]
    surfaces: { widgets: true }
  jellyfin:
    default_url: "https://jf.example"
    groups: ["media"]
  seerr:
    default_url: "https://seerr.example"
  paperless:
    default_url: "https://docs.example"
`
);
process.env.CONFIG_PATH = join(dir, 'config.yml');
process.env.DATABASE_PATH = join(dir, 'holm.db');
process.env.HOLM_SECRET_KEY = 'a'.repeat(64);

let routes, store, registry;
before(async () => {
	routes = {
		list: await import('../../src/routes/api/integrations/+server.js'),
		one: await import('../../src/routes/api/integrations/[id]/+server.js'),
		action: await import('../../src/routes/api/integrations/[id]/action/[key]/+server.js'),
		details: await import('../../src/routes/api/integrations/[id]/details/+server.js'),
		proxy: await import('../../src/routes/api/integrations/[id]/proxy/[key]/[...path]/+server.js'),
		queue: await import('../../src/routes/api/integrations/[id]/queue/+server.js'),
		signin: await import('../../src/routes/api/integrations/[id]/signin/+server.js'),
		test: await import('../../src/routes/api/integrations/[id]/test/+server.js'),
		search: await import('../../src/routes/api/search/+server.js'),
		reminders: await import('../../src/routes/api/reminders/+server.js')
	};
	store = await import('../../src/lib/server/integrations/store.js');
	registry = await import('../../src/lib/server/integrations/index.js');

	// Bob saved Photos, the calendar and Jellyfin before they got groups.
	await store.upsertConnection('bob', 'immich', { config: { url: 'https://photos.example', apiKey: 'bob-key' }, surfaces: { search: true } });
	await store.upsertConnection('bob', 'caldav', { config: { url: 'https://cal.example', username: 'bob', password: 'pw' }, surfaces: { widgets: true } });
	await store.upsertConnection('bob', 'jellyfin', { config: { url: 'https://jf.example', accessToken: 'jf-token', userId: 'u1' }, surfaces: { search: true } });
});

// Every upstream request is recorded; Seerr says it runs on Jellyfin, so a
// linked sign-in would go on to ask for a Quick Connect code.
let calls = [];
async function fetchSpy(input) {
	const href = String(input?.url || input);
	calls.push(href);
	if (href === 'https://seerr.example/api/v1/settings/public') return Response.json({ mediaServerType: 2 });
	return new Response('nope', { status: 500 });
}

function event(path, user, groups, { method = 'GET', body, params = {} } = {}) {
	calls = [];
	const url = new URL(`https://holm.test${path}`);
	url.searchParams.set('user', user);
	url.searchParams.set('groups', groups.join(','));
	return {
		url,
		params,
		cookies: { get: () => undefined },
		request: new Request(url, body === undefined ? { method } : { method, body: JSON.stringify(body) }),
		fetch: fetchSpy
	};
}

const bob = (path, opts) => event(path, 'bob', [], opts);
const alice = (path, opts) => event(path, 'alice', ['admins'], opts);

// Refused, before any request to the integration's server.
async function refused(res) {
	assert.equal(res.status, 404);
	assert.equal((await res.json()).error, 'Unknown integration');
	assert.deepEqual(calls, []);
}

test('the list leaves out what the user is outside the groups of', async () => {
	const ids = async (e) => (await (await routes.list.GET(e)).json()).integrations.map((i) => i.id);
	const forBob = await ids(bob('/api/integrations'));
	assert.ok(forBob.includes('paperless'));
	assert.ok(forBob.includes('seerr'));
	for (const id of ['immich', 'caldav', 'jellyfin']) assert.ok(!forBob.includes(id), id);
	const forAlice = await ids(alice('/api/integrations'));
	assert.ok(forAlice.includes('immich'));
	assert.ok(forAlice.includes('caldav'));
	assert.ok(!forAlice.includes('jellyfin'));
});

test('every route that takes the id refuses someone outside the groups', async () => {
	const params = { id: 'immich' };
	await refused(await routes.one.PUT(bob('/api/integrations/immich', { method: 'PUT', params, body: { config: { url: 'https://photos.example', apiKey: 'x' } } })));
	await refused(await routes.one.DELETE(bob('/api/integrations/immich', { method: 'DELETE', params })));
	await refused(await routes.test.POST(bob('/api/integrations/immich/test', { method: 'POST', params, body: {} })));
	await refused(await routes.signin.POST(bob('/api/integrations/immich/signin', { method: 'POST', params, body: { action: 'start' } })));
	await refused(await routes.action.POST(bob('/api/integrations/immich/action/x', { method: 'POST', params: { ...params, key: 'x' }, body: {} })));
	await refused(await routes.details.POST(bob('/api/integrations/immich/details', { method: 'POST', params, body: { id: 'a1' } })));
	await refused(await routes.queue.POST(bob('/api/integrations/immich/queue', { method: 'POST', params, body: {} })));
	await assert.rejects(
		routes.proxy.GET(bob('/api/integrations/immich/proxy/original/a1', { params: { ...params, key: 'original', path: 'a1' } })),
		(err) => err.status === 404 && err.body?.message === 'Unknown integration'
	);
	assert.deepEqual(calls, []);
});

test('search refuses it too', async () => {
	await refused(await routes.search.POST(bob('/api/search', { method: 'POST', body: { provider: 'immich:photos', query: 'cat' } })));
	// Someone in the group gets past the gate (to "not connected").
	const res = await routes.search.POST(alice('/api/search', { method: 'POST', body: { provider: 'immich:photos', query: 'cat' } }));
	assert.notEqual(res.status, 404);
});

test('the widget feed skips it, so its server is never asked', async () => {
	const body = await (await routes.reminders.GET(bob('/api/reminders'))).json();
	assert.deepEqual(body.reminders, []);
	assert.deepEqual(calls, []);
});

test('a linked integration outside the groups counts as not connected', async () => {
	// Seerr is Carol's, Jellyfin isn't: listing must not sign her in to Seerr
	// with the Jellyfin login she saved. Her own user, so no earlier failed
	// attempt is waiting out its retry.
	await store.upsertConnection('carol', 'jellyfin', { config: { url: 'https://jf.example', accessToken: 'jf-token', userId: 'u2' }, surfaces: { search: true } });
	await routes.list.GET(event('/api/integrations', 'carol', []));
	assert.ok(!calls.some((href) => href.includes('quickconnect')), calls.join('\n'));
	assert.equal(await store.getConnection('carol', 'seerr'), null);
});

test('a saved connection outside the groups stays as it was', async () => {
	const photos = await store.getConnection('bob', 'immich');
	assert.equal(photos.connected, true);
	assert.equal(photos.config.apiKey, 'bob-key');
	assert.equal((await store.getConnection('bob', 'jellyfin')).config.accessToken, 'jf-token');
});

test('with auth off the guest has no groups, so one with groups is hidden', () => {
	const ids = registry.getRegistry({ username: 'guest', groups: [] }).map((e) => e.adapter.id);
	assert.deepEqual(ids.sort(), ['paperless', 'seerr']);
	assert.equal(registry.getAdapter('immich', null), null);
	assert.ok(registry.getAdapter('immich', { username: 'alice', groups: ['admins'] }));
});
