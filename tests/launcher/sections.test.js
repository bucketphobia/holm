// Unit tests for how the search bar orders provider rows and folds
// video results into the Movies & TV shelf.
// Run: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrangePlainSearch, arrangeProviderSections, capSection, holdsEvery, holdsPhrase, sectionKind, selectionStops, showsAsTile, stepAlong, topHit, topHitItem } from '../../src/lib/launcher/sections.js';

const section = (id, kind, items, extra = {}) => ({ id, label: id, layout: 'poster', kind, loading: false, error: '', items, ...extra });
const title = (key, tmdb, extra = {}) => ({ key, tmdb, showDetail: () => {}, ...extra });

test('one video provider keeps its own row', () => {
	const out = arrangeProviderSections([section('p-jellyfin', 'media', [title('a', 'movie:1')], { shelf: 'video' })]);
	assert.deepEqual(out.map((s) => s.id), ['p-jellyfin']);
});

test('video providers share one shelf: playable first, then requestable, then requested, deduped', () => {
	const out = arrangeProviderSections([
		section('p-docs', 'document', [{ key: 'd' }]),
		section('p-seerr', 'media', [title('s1', 'movie:1'), title('s2', 'movie:2', { request: { done: true } }), title('s3', 'movie:3')], { shelf: 'video' }),
		section('p-plex', 'media', [title('x1', 'movie:1', { play: {} }), { key: 'album', showDetail: null }], { shelf: 'video' })
	]);
	assert.deepEqual(out.map((s) => s.id), ['p-docs', 'p-media', 'p-plex']);
	assert.deepEqual(out[1].items.map((i) => i.key), ['x1', 's3', 's2']);
	// What's left of Plex (no detail view) stays, as tracks.
	assert.equal(out[2].layout, 'tracks');
	assert.deepEqual(out[2].items.map((i) => i.key), ['album']);
});

test('sections without a shelf are only ordered by kind', () => {
	const out = arrangeProviderSections([section('photo', 'image', []), section('nav', 'music', [], { layout: 'tracks' }), section('x', 'other', [])]);
	assert.deepEqual(out.map((s) => s.id), ['x', 'nav', 'photo']);
});

test('every one of your own apps comes before Movies & TV, YouTube and articles', () => {
	const out = arrangeProviderSections([
		section('p-rss', 'article', []),
		section('p-yt', 'video', [], { layout: 'video' }),
		section('p-jf', 'media', []),
		section('p-mealie', 'recipe', []),
		section('p-gitea', 'repo', []),
		section('p-docs', 'document', [])
	]);
	assert.deepEqual(out.map((s) => s.id), ['p-docs', 'p-mealie', 'p-gitea', 'p-jf', 'p-yt', 'p-rss']);
});

test('a section is cut to its size only after the plain search has filtered it', () => {
	const more = { key: 'more', more: true };
	const art = (n, t) => ({ key: `a${n}`, title: t });
	// Newest first: the one title match is the seventh article sent.
	const items = [1, 2, 3, 4, 5, 6].map((n) => art(n, 'Something else')).concat(art(7, 'Rivian R2'));
	const out = arrangePlainSearch('rivian', [section('p-rss', 'article', items, { layout: 'list', max: 6, moreItems: [more] })]);
	assert.deepEqual(out.sections[0].items.map((i) => i.key), ['a7']);
	assert.deepEqual(out.lines.map((l) => [l.reason, l.count]), [['text', 6]]);
	const long = section('p-docs', 'document', items, { max: 6, moreItems: [more] });
	assert.deepEqual(capSection(long).items.map((i) => i.key), ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'more']);
	assert.equal(capSection({ ...long, items: items.slice(0, 6) }).items.length, 6);
});

test('plain search: an app still searching with nothing yet keeps it loading', () => {
	const jf = section('p-jf', 'media', [], { shelf: 'video', loading: true });
	const seerr = section('p-seerr', 'media', [], { shelf: 'video' });
	const docs = section('p-docs', 'document', [], { layout: 'list' });
	const out = arrangePlainSearch('harbor', [docs, jf, seerr]);
	assert.equal(out.sections.some((s) => s.loading), false);
	assert.equal(out.loading, true);
	assert.equal(arrangePlainSearch('harbor', [docs, { ...jf, loading: false }, seerr]).loading, false);
});

test('documents and files come before media and photos', () => {
	const out = arrangeProviderSections([section('photo', 'image', []), section('media', 'media', []), section('file', 'file', []), section('doc', 'document', [])]);
	assert.deepEqual(out.map((s) => s.id), ['doc', 'file', 'media', 'photo']);
});

test('the top hit is the one title of your own that holds every word typed', () => {
	const docs = section('docs', 'document', [{ key: 'a', title: 'Tax return 2025' }, { key: 'b', title: 'Book the plumber' }]);
	const videos = section('yt', 'video', [{ key: 'v', title: 'Plumber' }], { layout: 'video' });
	assert.equal(topHit('plumber', [docs, videos]).item.key, 'b');
	assert.equal(topHit('the plum', [docs, videos]).item.key, 'b');
	assert.equal(topHit('in', [docs]), null);
	assert.equal(topHit('more', [section('x', 'file', [{ key: 'm', title: 'More in Files', more: true }])]), null);
});

test('no top hit when two of your own tie', () => {
	const docs = section('docs', 'document', [{ key: 'a', title: 'Home insurance policy' }, { key: 'b', title: 'Car insurance renewal' }]);
	assert.equal(topHit('insurance', [docs]), null);
});

test('from elsewhere only an exact title, and only when nothing of yours came back', () => {
	const seerr = section('p-seerr', 'media', [title('s1', 'tv:1', { title: 'Breaking Bad' }), title('s2', 'movie:2', { title: 'El Camino: A Breaking Bad Movie' })], { shelf: 'video' });
	const videos = section('yt', 'video', [{ key: 'v', title: 'Rivian R2 review' }], { layout: 'video' });
	assert.equal(topHit('breaking bad', [seerr]).item.key, 's1');
	assert.equal(topHit('rivian', [videos]), null);
	const docs = section('docs', 'document', [{ key: 'd', title: 'Notes on a show' }]);
	assert.equal(topHit('breaking bad', [docs, seerr]), null);
	// A film you can play is your own.
	const library = section('p-jf', 'media', [title('j', 'tv:1', { title: 'Breaking Bad (2008)', play: {} })], { shelf: 'video' });
	assert.equal(topHit('breaking bad', [library]).item.key, 'j');
});

test('words in order: side by side, the last one maybe unfinished', () => {
	assert.equal(holdsPhrase('breaking bad', 'El Camino: A Breaking Bad Movie'), true);
	assert.equal(holdsPhrase('breaking ba', 'Breaking Bad'), true);
	assert.equal(holdsPhrase('breaking bad', 'Bad News Bears'), false);
	assert.equal(holdsPhrase('breaking bad', 'Breaking Really Bad'), false);
	assert.equal(holdsEvery('rivian', 'I Tested Rivian’s New Self-Driving'), true);
});

test('plain search: photos become a line, failed apps leave the order', () => {
	const out = arrangePlainSearch('rivian', [
		section('p-photos', 'image', [{ key: 'p1', title: 'IMG_1' }], { layout: 'grid', integrationId: 'immich' }),
		section('p-plane', 'card', [], { layout: 'list', error: 'Plane rejected the API key.' }),
		section('p-docs', 'document', [{ key: 'd', title: 'Rivian lease' }], { layout: 'list' })
	]);
	assert.deepEqual(out.sections.map((s) => s.id), ['p-docs']);
	assert.deepEqual(out.lines.map((l) => [l.section.id, l.reason, l.count]), [['p-photos', 'show', 1]]);
	assert.deepEqual(out.failed.map((s) => s.id), ['p-plane']);
	// No photos, or none yet, offers no line.
	assert.deepEqual(arrangePlainSearch('zzqx', [section('p-photos', 'image', [], { layout: 'grid' })]).lines, []);
	assert.deepEqual(arrangePlainSearch('rivian', [section('p-photos', 'image', [{ key: 'p1' }], { layout: 'grid', loading: true })]).lines, []);
	// Opened in place, the photos are a section again.
	const shown = arrangePlainSearch('rivian', [section('p-photos', 'image', [{ key: 'p1' }], { layout: 'grid' })], new Set(['p-photos']));
	assert.deepEqual(shown.sections.map((s) => s.id), ['p-photos']);
});

test('plain search: YouTube keeps its row only when a title holds a word typed', () => {
	const yt = (items) => section('p-yt', 'video', items, { layout: 'video' });
	assert.deepEqual(arrangePlainSearch('rivian', [yt([{ key: 'v', title: 'Rivian R2' }])]).sections.map((s) => s.id), ['p-yt']);
	const none = arrangePlainSearch('qwxzv', [yt([{ key: 'v', title: 'Something else' }, { key: 'w', title: 'Other' }])]);
	assert.deepEqual(none.sections, []);
	assert.deepEqual(none.lines.map((l) => [l.reason, l.count]), [['none', 2]]);
});

test('plain search: up to three articles with the words in the title, the rest a line', () => {
	const art = (n, t) => ({ key: `a${n}`, title: t });
	const titled = arrangePlainSearch('rivian', [section('p-rss', 'article', [art(1, 'Rivian R2'), art(2, 'Rivian D2'), art(3, 'Rivian AI'), art(4, 'Rivian FSD')], { layout: 'list' })]);
	assert.deepEqual(titled.sections[0].items.map((i) => i.key), ['a1', 'a2', 'a3']);
	assert.deepEqual(titled.lines.map((l) => [l.reason, l.count]), [['more', 1]]);
	const inText = arrangePlainSearch('groceries', [section('p-rss', 'article', [art(1, 'Rivian R2')], { layout: 'list' })]);
	assert.deepEqual(inText.sections, []);
	assert.deepEqual(inText.lines.map((l) => [l.reason, l.count]), [['text', 1]]);
});

test('plain search: Movies & TV keeps your library and only Seerr titles with the words side by side', () => {
	const out = arrangePlainSearch('breaking bad', [
		section('p-seerr', 'media', [title('s1', 'movie:1', { title: 'El Camino: A Breaking Bad Movie', integrationId: 'seerr' }), title('s2', 'movie:2', { title: 'Bad News Bears', integrationId: 'seerr' })], { shelf: 'video' }),
		section('p-jf', 'media', [title('j', 'tv:3', { title: 'Bad Boys', play: {} })], { shelf: 'video' })
	]);
	assert.deepEqual(out.sections.map((s) => s.id), ['p-media']);
	assert.deepEqual(out.sections[0].items.map((i) => i.key), ['j', 's1']);
	assert.deepEqual(out.lines.map((l) => [l.reason, l.count, l.integrationId]), [['apart', 1, 'seerr']]);
});

test('Thingport rows sit after bookmarks and before media: models, collections, tags', () => {
	const out = arrangeProviderSections([
		section('p-photos', 'image', [{ key: 'p' }]),
		section('p-tags', 'tag', [{ key: 't' }]),
		section('p-media', 'media', [{ key: 'v' }]),
		section('p-collections', 'collection', [{ key: 'c' }]),
		section('p-models', 'model', [{ key: 'm' }]),
		section('p-bookmarks', 'bookmark', [{ key: 'b' }])
	]);
	assert.deepEqual(out.map((s) => s.id), ['p-bookmarks', 'p-models', 'p-collections', 'p-tags', 'p-media', 'p-photos']);
});

test('pictures lead a files section as one row: up to six tiles, the last "+N more"', () => {
	const pic = (n) => ({ key: `i${n}`, tile: true });
	const file = (n) => ({ key: `f${n}` });
	const more = { key: 'more', more: true };
	const tilesMore = { key: 'tiles', title: 'More in Files', more: true, tile: true };
	const files = (items, extra) => section('p-files', 'file', items, { layout: 'list', max: 6, moreItems: [more], tilesMore, ...extra });
	// Sent mixed, the pictures come first.
	assert.deepEqual(capSection(files([file(1), pic(1), file(2), pic(2)])).items.map((i) => i.key), ['i1', 'i2', 'f1', 'f2']);
	// Six fit; a seventh makes the sixth tile "+2 more", which searches the app alone.
	assert.equal(capSection(files([1, 2, 3, 4, 5, 6].map(pic))).items.length, 6);
	const cut = capSection(files([1, 2, 3, 4, 5, 6, 7].map(pic).concat(file(1))));
	assert.deepEqual(cut.items.map((i) => i.key), ['i1', 'i2', 'i3', 'i4', 'i5', 'tiles', 'f1']);
	assert.deepEqual([cut.items[5].title, cut.items[5].count], ['More in Files', 2]);
	// The rows are cut apart from the tiles.
	assert.deepEqual(capSection(files([pic(1), ...[1, 2, 3, 4, 5, 6, 7].map(file)])).items.map((i) => i.key), ['i1', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'more']);
	// Scoped to the app, every picture shows.
	assert.equal(capSection(files([1, 2, 3, 4, 5, 6, 7].map(pic), { wrap: true, max: 24 })).items.length, 7);
});

test('↑↓ take a row of tiles as one stop, entered at its first; ←→ move along it', () => {
	const sections = [
		section('docs', 'document', [{ key: 'd1' }], { layout: 'list' }),
		section('files', 'file', [{ key: 'i1', tile: true }, { key: 'i2', tile: true }, { key: 'i3', tile: true }, { key: 'f1' }], { layout: 'list' }),
		section('photos', 'image', [{ key: 'p1' }, { key: 'p2' }], { layout: 'grid' })
	];
	assert.deepEqual(selectionStops(sections), [['d1'], ['i1', 'i2', 'i3'], ['f1'], ['p1'], ['p2']]);
	assert.equal(stepAlong(sections, 'i1', 1), 'i2');
	assert.equal(stepAlong(sections, 'i2', -1), 'i1');
	// Past either end, and off a row of tiles, the arrow is the caret's again.
	assert.equal(stepAlong(sections, 'i3', 1), null);
	assert.equal(stepAlong(sections, 'i1', -1), null);
	assert.equal(stepAlong(sections, 'f1', 1), null);
	assert.equal(stepAlong(sections, 'p1', 1), null);
});

test('a picture first among files leaves the section a list of files; a section of pictures is one', () => {
	assert.equal(sectionKind('file', 'image'), 'file');
	assert.equal(sectionKind('image', 'image'), 'image');
	assert.equal(sectionKind(undefined, 'image'), 'image');
	assert.equal(sectionKind('file', 'document'), 'document');
	assert.equal(sectionKind('media', undefined), 'media');
	assert.equal(sectionKind(undefined, undefined), 'other');
});

test('a picture and a folder sort with the files, above bookmarks', () => {
	const out = arrangeProviderSections([
		section('p-links', 'bookmark', [{ key: 'b' }]),
		section('p-cloud', sectionKind('file', 'image'), [{ key: 'i' }]),
		section('p-share', 'folder', [{ key: 'f' }]),
		section('p-docs', 'document', [{ key: 'd' }])
	]);
	assert.deepEqual(out.map((s) => s.id), ['p-docs', 'p-cloud', 'p-share', 'p-links']);
});

test('a picture is a tile only when its app sent a preview; without one it stays a row', () => {
	assert.equal(showsAsTile('list', 'image', '/api/integrations/nextcloud/proxy/thumbnail/x'), true);
	assert.equal(showsAsTile('list', 'image', null), false);
	assert.equal(showsAsTile('list', 'file', '/thumb'), false);
	assert.equal(showsAsTile('grid', 'image', '/thumb'), false);
});

test('a picture as the top hit keeps its preview in the icon slot; other rows keep their app icon', () => {
	const files = section('p-files', 'file', [], { layout: 'list', label: 'Files' });
	const icon = { colored: 'nextcloud.svg' };
	const pic = topHitItem({ section: files, item: { key: 'i1', tile: true, thumbnail: '/thumb', subtitle: 'in /Trips/Hills', rowIcon: icon, accessory: 'Image' } });
	assert.deepEqual([pic.key, pic.tile, pic.appIcon, pic.thumbnail, pic.subtitle, pic.accessory], ['top:i1', false, undefined, '/thumb', 'in /Trips/Hills', 'Image']);
	const doc = topHitItem({ section: files, item: { key: 'f1', rowIcon: icon, accessory: 'File' } });
	assert.deepEqual([doc.appIcon, doc.accessory], [icon, 'File']);
});
