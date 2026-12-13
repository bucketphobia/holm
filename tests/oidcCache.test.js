// Unit tests for src/lib/server/oidcCache.js (issue #144).
// Run: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createConfigCache } from '../src/lib/server/oidcCache.js';

// A fake provider whose settings change between lookups, and a clock the
// tests move by hand.
function setup(minAgeMs = 60_000) {
	let lookups = 0;
	let clock = 1_000_000;
	const cache = createConfigCache(async () => ({ alg: ++lookups === 1 ? 'RS256' : 'HS256' }), {
		minAgeMs,
		now: () => clock
	});
	return { cache, lookups: () => lookups, tick: (ms) => (clock += ms) };
}

test('settings are looked up once and kept', async () => {
	const { cache, lookups } = setup();
	await cache.get();
	await cache.get();
	assert.equal(lookups(), 1);
});

test('a failed login after the settings changed makes the next login look them up again', async () => {
	const { cache, lookups, tick } = setup();
	assert.equal((await cache.get()).alg, 'RS256');
	tick(4 * 7 * 24 * 3600 * 1000);
	assert.equal(cache.forget(), true);
	assert.equal((await cache.get()).alg, 'HS256');
	assert.equal(lookups(), 2);
});

test('failed logins cannot make Holm look the settings up more than once per minAgeMs', async () => {
	const { cache, lookups, tick } = setup();
	await cache.get();
	tick(60_000);
	assert.equal(cache.forget(), true);
	await cache.get();
	for (let i = 0; i < 1000; i++) {
		assert.equal(cache.forget(), false);
		await cache.get();
		tick(10);
	}
	assert.equal(lookups(), 2);
	tick(60_000);
	assert.equal(cache.forget(), true);
	await cache.get();
	assert.equal(lookups(), 3);
});

test('nothing is dropped while a lookup is still running', async () => {
	const { cache, lookups } = setup(0);
	const first = cache.get();
	assert.equal(cache.forget(), false);
	await Promise.all([first, cache.get(), cache.get()]);
	assert.equal(lookups(), 1);
});

test('a failed lookup is not kept', async () => {
	let calls = 0;
	const cache = createConfigCache(async () => {
		if (++calls === 1) throw new Error('provider down');
		return { ok: true };
	});
	await assert.rejects(cache.get(), /provider down/);
	assert.deepEqual(await cache.get(), { ok: true });
	assert.equal(calls, 2);
});
