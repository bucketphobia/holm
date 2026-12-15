// Unit tests for the wallpaper source set by config.yml's wallpapers: block:
// the built-in set, a folder, a URL pattern, the resizer and its fallback,
// and the values rejected at load.
// Run: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, symlinkSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
	wallpapersError,
	wallpaperCount,
	parseIndex,
	originalFor,
	resizedUrl,
	loadWallpaper,
	wallpaperResponse,
	wallpaperVersion,
	hasResizer,
	serverDay,
	msToNextDay,
	todayIndex,
	rotationInfo,
	rotationPeriod,
	FULL_WIDTH,
	THUMB_WIDTH,
	MAX_BYTES
} from '../src/lib/server/wallpapers.js';
import { getWallpaperUrl, getWallpaperOriginalUrl, getWallpaperThumbUrl, rotatingWallpaperIndex, wallpaperVisitIndex } from '../src/lib/wallpaper.js';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

function folder(names) {
	const dir = mkdtempSync(join(tmpdir(), 'holm-wall-'));
	for (const name of names) writeFileSync(join(dir, name), JPEG);
	return dir;
}

const read = async (image) => Buffer.from(await new Response(image.body).arrayBuffer());

// A fetch stand-in: answers from a map of URL → Response, records each call.
function fakeFetch(answers) {
	const calls = [];
	const fn = async (url) => {
		calls.push(url);
		const make = answers[url];
		return make ? make() : null;
	};
	fn.calls = calls;
	return fn;
}
const image = (type = 'image/jpeg', body = JPEG, headers = {}) => () =>
	new Response(body, { headers: { 'Content-Type': type, ...headers } });

test('rotation accepts daily, load and whole durations from 15 minutes to 24 hours', () => {
	for (const rotate of [undefined, 'daily', 'load', '15m', '30m', '1h', '6h', '24h', '1440m']) {
		assert.equal(wallpapersError({ rotate }), null, String(rotate));
	}
	for (const rotate of [null, 60, '', '5m', '14m', '0h', '25h', '1441m', '1.5h', '-1h', '6H', ' 6h']) {
		assert.match(wallpapersError({ rotate }), /^wallpapers\.rotate must be daily, load, or a duration from 15m to 24h/, String(rotate));
	}
	assert.match(wallpapersError({ rotate: '5m' }), /not "5m"/);
});

test('interval rotation uses epoch periods and a boundary countdown', () => {
	const start = Date.UTC(2026, 0, 1, 6);
	const first = rotationInfo('6h', 100, new Date(start));
	const later = rotationInfo('6h', 100, new Date(start + 60000));
	const next = rotationInfo('6h', 100, new Date(start + 21600000));
	assert.equal(rotationPeriod('6h'), 21600000);
	assert.equal(first.day, Math.floor(start / 21600000));
	assert.equal(first.today, first.day % 100 + 1);
	assert.equal(first.today, later.today);
	assert.equal(later.nextDayIn, 21600000 - 60000);
	assert.equal(next.day, first.day + 1);
	assert.equal(next.today, first.today % 100 + 1);
	assert.equal(parseIndex('today', 100, new Date(start), '6h'), first.today);
	assert.equal(rotatingWallpaperIndex({ count: 100, rotate: '6h' }, next.day), next.today);
});

test('interval rotation advances one period across a daylight-saving change', () => {
	const tz = process.env.TZ;
	process.env.TZ = 'Europe/London';
	try {
		const before = rotationInfo('1h', 10000, new Date('2026-03-29T00:30:00Z'));
		const after = rotationInfo('1h', 10000, new Date('2026-03-29T01:30:00Z'));
		assert.equal(after.day, before.day + 1);
		assert.equal(after.today, before.today % 10000 + 1);
	} finally {
		if (tz === undefined) delete process.env.TZ;
		else process.env.TZ = tz;
	}
});

test('daily rotation keeps the old local day, including at the new year', () => {
	for (const now of [new Date(2026, 11, 31, 23, 59), new Date(2027, 0, 1, 0, 1)]) {
		for (const rotate of [undefined, 'daily', 'load']) {
			const info = rotationInfo(rotate, 375, now);
			assert.equal(info.today, todayIndex(375, now));
			assert.equal(info.day, serverDay(now));
			assert.equal(info.nextDayIn, msToNextDay(now));
			assert.equal(rotatingWallpaperIndex({ count: 375, rotate }, info.day), info.today);
		}
	}
});

test('load keeps the public today route on the daily pick', async () => {
	const count = 100;
	const expected = todayIndex(count);
	const url = `https://img.example/${expected}.jpg`;
	const fetch = fakeFetch({ [url]: image() });
	const response = await wallpaperResponse({ url: 'https://img.example/{id}.jpg', count, rotate: 'load' }, 'today', 'full', { signedIn: false, fetchFn: fetch });
	assert.equal(response.status, 200);
	assert.deepEqual(fetch.calls, [url]);
	assert.equal(response.headers.get('Cache-Control'), 'public, max-age=3600');
});

test('interval today responses expire by the next boundary', async () => {
	const count = 1;
	const url = 'https://img.example/1.jpg';
	const response = await wallpaperResponse({ url: 'https://img.example/{id}.jpg', count, rotate: '15m' }, 'today', 'full', { signedIn: false, fetchFn: fakeFetch({ [url]: image() }) });
	assert.equal(response.status, 200);
	const maxAge = Number(response.headers.get('Cache-Control').match(/^public, max-age=(\d+)$/)[1]);
	assert.ok(maxAge >= 0 && maxAge <= 900);
});

test('load picks one browser index for the page', () => {
	const random = Math.random;
	try {
		Math.random = () => 0.4;
		assert.equal(wallpaperVisitIndex(10), 5);
		Math.random = () => 0.9;
		assert.equal(wallpaperVisitIndex(10), 5);
	} finally {
		Math.random = random;
	}
});

test('with no path, url or resize, the source is the built-in set through wsrv.nl, as before', () => {
	for (const w of [undefined, {}, { enabled: true }]) assert.equal(wallpapersError(w), null);
	assert.equal(wallpaperCount({ enabled: true }), 375);
	// The shape older configs and config.demo.yml carry: still the built-in set.
	const legacy = { enabled: true, source: 'gitlab', count: 326 };
	assert.equal(wallpapersError(legacy), null);
	assert.equal(wallpaperCount(legacy), 375);
	assert.equal(resizedUrl(legacy, originalFor(legacy, 1), FULL_WIDTH).startsWith('https://wsrv.nl/'), true);
	const original = originalFor({}, 7);
	assert.deepEqual(original, { url: 'https://images.unsplash.com/photo-1663572354532-db7fbde50cd0?w=3840&fit=max&q=85' });
	const src = encodeURIComponent(original.url);
	assert.equal(resizedUrl({}, original, FULL_WIDTH), `https://wsrv.nl/?url=${src}&w=1920&we&output=webp&q=80`);
	assert.equal(resizedUrl({}, original, THUMB_WIDTH), `https://wsrv.nl/?url=${src}&w=200&q=75`);
});

test('a request picks by number from 1 to the count, never by name', () => {
	assert.equal(parseIndex('0001', 326), 1);
	assert.equal(parseIndex('326', 326), 326);
	for (const id of ['0', '327', '-1', '1.5', '1e2', 'a.jpg', '../etc/passwd', '%2e%2e', ' 1', '']) {
		assert.equal(parseIndex(id, 326), null, id);
	}
	assert.equal(parseIndex('today', 10, new Date(2026, 0, 1)), 2);
	assert.equal(parseIndex('today', 0), null);
});

test('a folder serves its images sorted by name and counts them itself', async () => {
	const dir = folder(['b.png', 'a.jpg', 'notes.txt', '.hidden.jpg', 'img10.webp', 'img9.avif', 'photo.JPEG', 'icon.svg']);
	mkdirSync(join(dir, 'sub.jpg'));
	symlinkSync('/etc/hostname', join(dir, 'link.jpg'));
	utimesSync(dir, new Date(), new Date(Date.now() + 1000));
	const w = { path: dir };
	assert.equal(wallpapersError(w), null);
	assert.equal(wallpaperCount(w), 5);
	assert.deepEqual([1, 2, 3, 4, 5].map((n) => originalFor(w, n).name), ['a.jpg', 'b.png', 'img9.avif', 'img10.webp', 'photo.JPEG']);
	assert.equal(originalFor(w, 6), null);

	// No resize set: the original, straight from disk, with its type.
	const fetch = fakeFetch({});
	const served = await loadWallpaper(w, 2, FULL_WIDTH, fetch);
	assert.equal(served.type, 'image/png');
	assert.deepEqual(await read(served), JPEG);
	assert.equal(fetch.calls.length, 0);
});

test('a folder notices added images', () => {
	const dir = folder(['a.jpg']);
	assert.equal(wallpaperCount({ path: dir }), 1);
	writeFileSync(join(dir, 'b.jpg'), JPEG);
	utimesSync(dir, new Date(), new Date(Date.now() + 5000));
	assert.equal(wallpaperCount({ path: dir }), 2);
});

test('a folder file over the size cap is not served', async () => {
	const dir = folder([]);
	writeFileSync(join(dir, 'big.jpg'), Buffer.alloc(MAX_BYTES + 1));
	assert.equal(await loadWallpaper({ path: dir }, 1, FULL_WIDTH, fakeFetch({})), null);
});

test('a url pattern numbers from start, zero-padded to pad', () => {
	const w = { url: 'https://img.example/walls/{id}.webp', count: 20, pad: 3, start: 0 };
	assert.equal(wallpapersError(w), null);
	assert.equal(wallpaperCount(w), 20);
	assert.equal(originalFor(w, 1).url, 'https://img.example/walls/000.webp');
	assert.equal(originalFor(w, 20).url, 'https://img.example/walls/019.webp');
	assert.equal(originalFor({ url: 'https://img.example/{id}.jpg', count: 3 }, 1).url, 'https://img.example/1.jpg');
	// No resize set with a url: originals.
	assert.equal(resizedUrl(w, originalFor(w, 1), FULL_WIDTH), null);
});

test('a resizer gets the original and the width', () => {
	const w = { url: 'https://img.example/{id}.jpg', count: 3, resize: 'http://weserv/?url={url}&w={width}&output=webp' };
	assert.equal(resizedUrl(w, originalFor(w, 2), 200), `http://weserv/?url=${encodeURIComponent('https://img.example/2.jpg')}&w=200&output=webp`);
	const dir = folder(['my photo.jpg']);
	const f = { path: dir, resize: 'http://imgproxy:8080/insecure/rs:fit:{width}/plain/local:///{file}@webp' };
	assert.equal(wallpapersError(f), null);
	assert.equal(resizedUrl(f, originalFor(f, 1), 1920), 'http://imgproxy:8080/insecure/rs:fit:1920/plain/local:///my%20photo.jpg@webp');
	assert.equal(resizedUrl({ resize: 'none' }, originalFor({}, 1), 1920), null);
	// "wsrv": the public wsrv.nl, the same URLs the built-in set uses.
	const pub = { url: 'https://img.example/{id}.jpg', count: 3, resize: 'wsrv' };
	assert.equal(wallpapersError(pub), null);
	const src = encodeURIComponent('https://img.example/1.jpg');
	assert.equal(resizedUrl(pub, originalFor(pub, 1), 1920), `https://wsrv.nl/?url=${src}&w=1920&we&output=webp&q=80`);
	assert.equal(resizedUrl(pub, originalFor(pub, 1), 200), `https://wsrv.nl/?url=${src}&w=200&q=75`);
});

test('when the resizer fails, Holm serves the original', async () => {
	const w = { url: 'https://img.example/{id}.jpg', count: 3, resize: 'http://resizer/?url={url}&w={width}' };
	const original = 'https://img.example/1.jpg';
	const resized = resizedUrl(w, originalFor(w, 1), FULL_WIDTH);
	const cases = {
		down: () => null,
		error: () => new Response('boom', { status: 502 }),
		'not an image': () => new Response('<html>', { headers: { 'Content-Type': 'text/html' } }),
		svg: () => new Response('<svg/>', { headers: { 'Content-Type': 'image/svg+xml' } }),
		'too big': image('image/webp', 'x', { 'Content-Length': String(MAX_BYTES + 1) })
	};
	for (const [name, make] of Object.entries(cases)) {
		const fetch = fakeFetch({ [resized]: make, [original]: image() });
		const served = await loadWallpaper(w, 1, FULL_WIDTH, fetch);
		assert.equal(served?.type, 'image/jpeg', name);
		assert.deepEqual(fetch.calls, [resized, original], name);
	}
	// It works: the resized image, and the original isn't fetched.
	const fetch = fakeFetch({ [resized]: image('image/webp') });
	assert.equal((await loadWallpaper(w, 1, FULL_WIDTH, fetch)).type, 'image/webp');
	assert.deepEqual(fetch.calls, [resized]);
});

test('a folder whose resizer fails falls back to the file', async () => {
	const dir = folder(['a.jpg']);
	const w = { path: dir, resize: 'http://imgproxy/rs:fit:{width}/plain/local:///{file}' };
	const served = await loadWallpaper(w, 1, THUMB_WIDTH, fakeFetch({}));
	assert.equal(served.type, 'image/jpeg');
	assert.deepEqual(await read(served), JPEG);
});

test('an original that is not an image, or is over the cap, is not served', async () => {
	const w = { url: 'https://img.example/{id}.jpg', count: 1 };
	const url = 'https://img.example/1.jpg';
	assert.equal(await loadWallpaper(w, 1, FULL_WIDTH, fakeFetch({ [url]: () => new Response('hi', { headers: { 'Content-Type': 'text/plain' } }) })), null);
	assert.equal(await loadWallpaper(w, 1, FULL_WIDTH, fakeFetch({ [url]: image('image/jpeg', 'x', { 'Content-Length': String(MAX_BYTES + 1) }) })), null);
	// No Content-Length, but the body runs past the cap: the stream errors.
	const big = await loadWallpaper(w, 1, FULL_WIDTH, fakeFetch({ [url]: image('image/jpeg', new Uint8Array(MAX_BYTES + 10)) }));
	await assert.rejects(read(big), /size cap/);
});

test('bad values are rejected at load with the reason', () => {
	const dir = folder(['a.jpg']);
	const file = join(dir, 'a.jpg');
	const cases = [
		[{ path: dir, url: 'https://x/{id}.jpg', count: 1 }, /path or url, not both/],
		[{ path: 'walls' }, /path must be an absolute folder path/],
		[{ path: 5 }, /path must be an absolute folder path/],
		[{ path: '/no/such/holm/folder' }, /can't be read \(ENOENT\)/],
		[{ path: file }, /is not a folder/],
		[{ path: dir, count: 3 }, /count is for url/],
		[{ url: 'https://x/{id}.jpg' }, /count must be a whole number from 1/],
		[{ url: 'https://x/{id}.jpg', count: 0 }, /count must be/],
		[{ url: 'https://x/{id}.jpg', count: '10' }, /count must be/],
		[{ url: 'https://x/{id}.jpg', count: 2.5 }, /count must be/],
		[{ url: 'https://x/walls.jpg', count: 1 }, /with \{id\} in it/],
		[{ url: 'ftp://x/{id}.jpg', count: 1 }, /http\(s\) URL/],
		[{ url: 'file:///walls/{id}.jpg', count: 1 }, /http\(s\) URL/],
		[{ url: 'https://x/{id}.gif', count: 1 }, /must end in \.jpg/],
		[{ url: 'https://x/{id}.svg', count: 1 }, /must end in \.jpg/],
		[{ url: 'https://x/{id}.jpg', count: 1, pad: 9 }, /pad must be/],
		[{ url: 'https://x/{id}.jpg', count: 1, start: -1 }, /start must be/],
		[{ pad: 2 }, /pad needs wallpapers\.url/],
		[{ start: 0 }, /start needs wallpapers\.url/],
		[{ resize: 'yes' }, /resize must be "none", "wsrv" or an http\(s\) URL with \{url\} and \{width\}/],
		[{ path: dir, resize: 'wsrv' }, /"wsrv" can't reach a folder/],
		[{ resize: 'http://weserv/?url={url}' }, /\{width\}/],
		[{ path: dir, resize: 'http://weserv/?url={url}&w={width}' }, /with \{file\} and \{width\}/],
		[{ resize: false }, /resize must be/],
		['gitlab', /must be a mapping/]
	];
	for (const [w, reason] of cases) {
		assert.match(wallpapersError(w) || '', reason, JSON.stringify(w));
	}
});

test('only today at full size is public; numbered ids, thumbs and originals need sign-in', async () => {
	const dir = folder(['a.jpg', 'b.jpg']);
	const w = { path: dir };
	for (const [id, size] of [['1', 'full'], ['0002', 'full'], ['1', 'thumb'], ['today', 'thumb'], ['1', 'original'], ['today', 'original'], ['99', 'full']]) {
		const res = await wallpaperResponse(w, id, size, { signedIn: false, fetchFn: fakeFetch({}) });
		assert.equal(res.status, 401, `${id} ${size}`);
	}
	const today = await wallpaperResponse(w, 'today', 'full', { signedIn: false, fetchFn: fakeFetch({}) });
	assert.equal(today.status, 200);
	assert.equal(today.headers.get('Cache-Control'), 'public, max-age=3600');
	assert.equal(today.headers.get('X-Content-Type-Options'), 'nosniff');
});

test('signed in, today at every size is kept an hour, since it changes at midnight', async () => {
	const dir = folder(['a.jpg']);
	for (const size of ['full', 'thumb', 'original']) {
		const res = await wallpaperResponse({ path: dir }, 'today', size, { signedIn: true, fetchFn: fakeFetch({}) });
		assert.equal(res.status, 200, size);
		assert.match(res.headers.get('Cache-Control'), /max-age=3600$/, size);
	}
});

test('serverDay ticks over at local midnight, msToNextDay counts down to it', () => {
	const evening = new Date(2026, 11, 2, 23, 59, 0);
	const morning = new Date(2026, 11, 3, 0, 1, 0);
	assert.equal(serverDay(morning), serverDay(evening) + 1);
	assert.equal(serverDay(new Date(2026, 11, 3, 23, 0, 0)), serverDay(morning));
	assert.equal(msToNextDay(evening), 60000);
});

test('in summer time, the pick of the day changes at the same midnight as serverDay', () => {
	const tz = process.env.TZ;
	process.env.TZ = 'Europe/London';
	try {
		const before = new Date(2026, 6, 1, 23, 59, 30);
		const after = new Date(2026, 6, 2, 0, 0, 30);
		assert.equal(serverDay(after), serverDay(before) + 1);
		assert.equal(todayIndex(1000, after), todayIndex(1000, before) + 1);
		assert.equal(todayIndex(1000, new Date(2026, 6, 2, 1, 0, 30)), todayIndex(1000, after));
	} finally {
		if (tz === undefined) delete process.env.TZ;
		else process.env.TZ = tz;
	}
});

test('the wallpaper of the day carries the day; a picked one does not', () => {
	const w = { count: 3, v: 'abc', day: 20424 };
	assert.equal(getWallpaperUrl(null, w), '/api/wallpaper/today?v=abc&day=20424');
	assert.equal(getWallpaperOriginalUrl(null, w), '/api/wallpaper/today/original?v=abc&day=20424');
	assert.equal(getWallpaperThumbUrl(4, w), '/api/wallpaper/today/thumb?v=abc&day=20424');
	assert.equal(getWallpaperUrl(2, w), '/api/wallpaper/0002?v=abc');
	assert.equal(getWallpaperUrl(null, { count: 3 }), '/api/wallpaper/today');
	assert.equal(getWallpaperUrl(), '/api/wallpaper/today');
});

test('signed in, numbered images are private, kept a week', async () => {
	const dir = folder(['a.jpg']);
	const res = await wallpaperResponse({ path: dir }, '1', 'full', { signedIn: true, fetchFn: fakeFetch({}) });
	assert.equal(res.status, 200);
	assert.equal(res.headers.get('Cache-Control'), 'private, max-age=604800, stale-while-revalidate=86400');
	assert.equal(res.headers.get('Content-Type'), 'image/jpeg');
	assert.equal((await wallpaperResponse({ path: dir }, '2', 'full', { signedIn: true, fetchFn: fakeFetch({}) })).status, 404);

	const w = { url: 'https://img.example/{id}.jpg', count: 2 };
	const remote = await wallpaperResponse(w, '1', 'thumb', { signedIn: true, fetchFn: fakeFetch({ 'https://img.example/1.jpg': image() }) });
	assert.equal(remote.headers.get('Cache-Control'), 'private, max-age=604800, stale-while-revalidate=86400');
});

test('original skips the resizer', async () => {
	const w = { url: 'https://img.example/{id}.jpg', count: 2, resize: 'http://resizer/?url={url}&w={width}' };
	assert.equal(hasResizer(w), true);
	assert.equal(hasResizer({ url: w.url, count: 2 }), false);
	assert.equal(hasResizer({}), true);
	const fetch = fakeFetch({ 'https://img.example/2.jpg': image('image/png') });
	const res = await wallpaperResponse(w, '2', 'original', { signedIn: true, fetchFn: fetch });
	assert.equal(res.headers.get('Content-Type'), 'image/png');
	assert.deepEqual(fetch.calls, ['https://img.example/2.jpg']);
});

test('the version changes with the source and with a folder\'s files', () => {
	const dir = folder(['a.jpg']);
	const before = wallpaperVersion({ path: dir });
	assert.equal(wallpaperVersion({ path: dir }), before);
	writeFileSync(join(dir, 'b.jpg'), JPEG);
	utimesSync(dir, new Date(), new Date(Date.now() + 9000));
	assert.notEqual(wallpaperVersion({ path: dir }), before);
	assert.notEqual(wallpaperVersion({}), wallpaperVersion({ url: 'https://x/{id}.jpg', count: 2 }));
	assert.notEqual(wallpaperVersion({ url: 'https://x/{id}.jpg', count: 2 }), wallpaperVersion({ url: 'https://x/{id}.jpg', count: 3 }));
	assert.notEqual(wallpaperVersion({}), wallpaperVersion({ resize: 'none' }));
	assert.match(wallpaperVersion({}), /^[\w-]{10}$/);
});
