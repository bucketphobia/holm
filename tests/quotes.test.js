// Unit tests for config.yml's quotes: block: what is rejected at load, and
// which quote a day gets, including across the server's midnight.
// Run: npm test

import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { quotesError, clientQuotes } from '../src/lib/server/quotes.js';
import { serverDay, serverTimeZone } from '../src/lib/server/wallpapers.js';
import { QUOTES, quoteFor } from '../src/lib/quoteSet.js';
import { dayIn, followServerDay } from '../src/lib/serverDay.js';
import { quotePositionFor } from '../src/lib/quotePosition.js';

// Runs fn with the process in a time zone, as a server started with TZ.
function withTZ(tz, fn) {
	const before = process.env.TZ;
	process.env.TZ = tz;
	try {
		return fn();
	} finally {
		if (before === undefined) delete process.env.TZ;
		else process.env.TZ = before;
	}
}

test('quotes: is optional, and takes enabled and position', () => {
	for (const q of [undefined, null, {}, { enabled: false }, { enabled: true, position: 'top' }, { enabled: true, position: 'bottom' }]) {
		assert.equal(quotesError(q), null, JSON.stringify(q));
	}
	for (const q of [true, 'top', [], { enabled: 'yes' }, { position: 'center' }, { position: null }]) {
		assert.match(quotesError(q), /^quotes/, JSON.stringify(q));
	}
});

test('off unless the config turns it on; top unless it says bottom', () => {
	for (const q of [undefined, {}, { enabled: false, position: 'bottom' }]) {
		assert.deepEqual(clientQuotes(q), { enabled: false });
	}
	assert.equal(clientQuotes({ enabled: true }).position, 'top');
	assert.equal(clientQuotes({ enabled: true, position: 'bottom' }).position, 'bottom');
});

test("one quote all day, the next at the server's midnight", () => {
	const q = { enabled: true };
	const morning = clientQuotes(q, new Date(2026, 2, 10, 0, 0, 0));
	const night = clientQuotes(q, new Date(2026, 2, 10, 23, 59, 59));
	const next = clientQuotes(q, new Date(2026, 2, 11, 0, 0, 0));
	assert.deepEqual(night.today, morning.today);
	assert.equal(night.day, morning.day);
	assert.equal(night.now, new Date(2026, 2, 10, 23, 59, 59).getTime());
	assert.equal(night.timeZone, serverTimeZone());
	assert.equal(next.day, night.day + 1);
	assert.deepEqual(next.today, quoteFor(night.day + 1));
	assert.notDeepEqual(next.today, night.today);
});

test('the day counts through the whole list and starts over', () => {
	assert.equal(QUOTES.length, 366);
	assert.ok(QUOTES.every((row) => row.length === 2 && row.every((s) => typeof s === 'string' && s.trim())));
	assert.equal(quoteFor(0), QUOTES[0]);
	assert.equal(quoteFor(365), QUOTES[365]);
	assert.equal(quoteFor(366), QUOTES[0]);
});

test('a saved position counts only when it is one the picker offers', () => {
	for (const pref of ['off', 'top', 'bottom']) assert.equal(quotePositionFor(pref, 'top'), pref);
	for (const pref of [undefined, null, '', 'center', true, 1, {}]) assert.equal(quotePositionFor(pref, 'bottom'), 'bottom');
});

// The midnights are in UTC: each starts a day in the zone, those around
// London's clock changes (29 March and 25 October 2026) included.
for (const [zone, midnights] of [
	['Europe/London', ['2026-03-29T00:00:00Z', '2026-03-29T23:00:00Z', '2026-10-24T23:00:00Z', '2026-10-26T00:00:00Z']],
	['Asia/Riyadh', ['2026-03-28T21:00:00Z', '2026-10-24T21:00:00Z']]
]) {
	test(`the browser counts the day as the server does, ${zone}`, () => {
		for (const midnight of midnights) {
			const [before, after] = [-1000, 0].map((ms) => new Date(Date.parse(midnight) + ms));
			const server = withTZ(zone, () => [serverDay(before), serverDay(after)]);
			// The browser is somewhere else; only the zone it is sent counts.
			const client = withTZ('Pacific/Auckland', () => [dayIn(zone, before), dayIn(zone, after)]);
			assert.deepEqual(client, server, midnight);
			assert.equal(server[1], server[0] + 1, midnight);
		}
	});
}

// A POSIX TZ such as UTC-3 has no name in Node, and GMT-3 gets one with the
// sign the other way round, so those are sent as minutes east of UTC.
for (const [tz, sent] of [['UTC-3', 180], ['GMT-3', 180], ['Europe/London', 'Europe/London'], ['Asia/Riyadh', 'Asia/Riyadh']]) {
	test(`the browser gets the server's day from what it is sent, TZ=${tz}`, () => {
		const { instants, zone, server } = withTZ(tz, () => {
			const midnight = new Date(2026, 11, 16).getTime();
			const instants = [-1000, 0].map((ms) => midnight + ms);
			return { instants, zone: serverTimeZone(new Date(instants[0])), server: instants.map((at) => serverDay(new Date(at))) };
		});
		assert.equal(zone, sent);
		assert.deepEqual(withTZ('Pacific/Auckland', () => instants.map((at) => dayIn(zone, at))), server);
		assert.equal(server[1], server[0] + 1);
	});
}

test('a TZ the server cannot use is sent as no offset, and the page still follows it', (t) => {
	for (const tz of ['', 'Nope/Nope']) assert.equal(withTZ(tz, serverTimeZone), 0, JSON.stringify(tz));
	t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: Date.now() });
	globalThis.document = { addEventListener: mock.fn(), removeEventListener: mock.fn() };
	t.after(() => delete globalThis.document);
	let seen;
	const stop = followServerDay({ now: Date.parse('2026-12-15T12:00:00Z'), timeZone: 0 }, (d) => (seen = d));
	assert.equal(seen, Date.UTC(2026, 11, 15) / 86400000);
	t.mock.timers.tick(12 * 3600000 + 60000);
	assert.equal(seen, Date.UTC(2026, 11, 16) / 86400000);
	stop();
});

test("an open page is on the right day at once, and changes at the server's midnight", (t) => {
	t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: Date.now() });
	globalThis.document = { addEventListener: mock.fn(), removeEventListener: mock.fn() };
	t.after(() => delete globalThis.document);
	// Loaded in the last two minutes of 24 October; 25 October lasts 25 hours.
	const now = Date.parse('2026-10-24T22:58:00Z');
	const day = withTZ('Europe/London', () => serverDay(new Date(now)));
	let seen;
	const stop = followServerDay({ now, timeZone: 'Europe/London' }, (d) => (seen = d));
	assert.equal(seen, day);
	t.mock.timers.tick(3 * 60000);
	assert.equal(seen, day + 1);
	t.mock.timers.tick(24 * 3600000);
	assert.equal(seen, day + 1, '23:01 on the 25th');
	t.mock.timers.tick(3600000);
	assert.equal(seen, day + 2);
	stop();
	assert.equal(followServerDay({ now, timeZone: 'Not/AZone' }, () => assert.fail()), undefined);
});
