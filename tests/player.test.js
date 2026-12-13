// Unit tests for the corner player's queue: an album or playlist plays in
// turn, and Shuffle reorders only what comes after the current track.
// Run: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { get } from 'svelte/store';
import { nowPlaying, queue, shuffleAfter, playTrack, playQueue, playAt, readVolume, writeVolume } from '../src/lib/stores/player.js';

const tracks = ['a', 'b', 'c', 'd', 'e'].map((title) => ({ title, stream: `/s/${title}` }));

test('Shuffle keeps the tracks so far and reorders every one after', () => {
	// random() = 0 always swaps with the first of the rest.
	const shuffled = shuffleAfter({ type: 'playlist', tracks, index: 1 }, () => 0);
	assert.deepEqual(shuffled.tracks.map((t) => t.title), ['a', 'b', 'd', 'e', 'c']);
	assert.equal(shuffled.index, 1);
	assert.deepEqual(tracks.map((t) => t.title), ['a', 'b', 'c', 'd', 'e']);
});

test('a shuffle holds the same tracks', () => {
	const shuffled = shuffleAfter({ type: 'playlist', tracks, index: 0 });
	assert.deepEqual(shuffled.tracks.map((t) => t.title).sort(), ['a', 'b', 'c', 'd', 'e']);
	assert.equal(shuffled.tracks[0].title, 'a');
});

test('a queue starts at its first track and moves through to the last', () => {
	playQueue('album', tracks);
	assert.equal(get(nowPlaying).title, 'a');
	assert.equal(playAt(get(queue), 4), true);
	assert.equal(get(nowPlaying).title, 'e');
	assert.equal(get(queue).index, 4);
	assert.equal(playAt(get(queue), 5), false);
	assert.equal(get(nowPlaying).title, 'e');
});

test('a queue started from a song picked in its list plays on from there', () => {
	playQueue('album', tracks, 2);
	assert.equal(get(queue).index, 2);
	assert.equal(get(nowPlaying).title, 'c');
	assert.equal(playAt(get(queue), 3), true);
	assert.equal(get(nowPlaying).title, 'd');
});

test('a single song drops the queue', () => {
	playQueue('playlist', tracks);
	playTrack(tracks[2]);
	assert.equal(get(queue), null);
	assert.equal(get(nowPlaying).title, 'c');
	assert.notEqual(get(nowPlaying), tracks[2]);
});

// A Map in place of localStorage.
function storage(init = {}) {
	const m = new Map(Object.entries(init));
	return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
}

test('a volume or mute set before a reload comes back after it', () => {
	const s = storage();
	writeVolume(0.3, false, s);
	assert.deepEqual(readVolume(s), { volume: 0.3, muted: false });
	writeVolume(0.3, true, s);
	assert.deepEqual(readVolume(s), { volume: 0.3, muted: true });
});

test('full volume when nothing is saved or the saved value is bad', () => {
	assert.deepEqual(readVolume(storage()), { volume: 1, muted: false });
	assert.deepEqual(readVolume(storage({ holm_player_volume: '{"volume":7}' })), { volume: 1, muted: false });
	assert.deepEqual(readVolume(storage({ holm_player_volume: 'not json' })), { volume: 1, muted: false });
	assert.deepEqual(readVolume({ getItem() { throw new Error('private mode'); } }), { volume: 1, muted: false });
});
