// Unit tests for src/lib/server/integrations/gitea.js and the shared shape
// of GitHub's sections: one issue search per query feeds the summary and
// both issue sections, rows carry the same status chips, and the summary is
// the best repo plus the latest issues and PRs.
// Run: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';

import giteaModule from '../../src/lib/server/integrations/gitea.js';
import githubModule from '../../src/lib/server/integrations/github.js';
import { prepare } from '../../src/lib/server/integrations/contract.js';
import { resultIcon } from '../../src/lib/integrations/resultTypes.js';

const gitea = prepare(giteaModule);
const github = prepare(githubModule);

const json = (body, headers = {}) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json', ...headers } });

const giteaRepos = [
	{ id: 1, name: 'garden-notes', full_name: 'sam-rivera/garden-notes', description: 'Planting log', html_url: 'https://gitea.example.com/sam-rivera/garden-notes', private: false, archived: true },
	{ id: 2, name: 'garden', full_name: 'sam-rivera/garden', description: 'Sensors in the garden', html_url: 'https://gitea.example.com/sam-rivera/garden', private: true, stars_count: 3 }
];
const giteaIssues = [
	{ id: 10, number: 4, title: 'Garden: water the beans', state: 'open', updated_at: '2026-10-01T00:00:00Z', html_url: 'https://gitea.example.com/sam-rivera/garden/issues/4', repository: { full_name: 'sam-rivera/garden' } },
	{ id: 11, number: 5, title: 'Garden: add a rain gauge', state: 'closed', updated_at: '2026-11-01T00:00:00Z', html_url: 'https://gitea.example.com/sam-rivera/garden/pulls/5', repository: { full_name: 'sam-rivera/garden' }, pull_request: { merged: true } },
	{ id: 12, number: 6, title: 'Garden: fix the fence', state: 'closed', updated_at: '2026-09-01T00:00:00Z', html_url: 'https://gitea.example.com/sam-rivera/garden/pulls/6', repository: { full_name: 'sam-rivera/garden' }, pull_request: { merged: false } },
	{ id: 13, number: 7, title: 'Garden: compost', state: 'closed', updated_at: '2026-08-01T00:00:00Z', html_url: 'https://gitea.example.com/sam-rivera/garden/issues/7', repository: { full_name: 'sam-rivera/garden' } }
];

function fakeGitea() {
	const calls = [];
	const fetch = async (url, init = {}) => {
		const u = new URL(url);
		calls.push({ path: u.pathname, search: u.searchParams, auth: init.headers?.authorization });
		if (u.pathname === '/api/v1/user') return json({ login: 'sam-rivera' });
		if (u.pathname === '/api/v1/repos/search') return json({ ok: true, data: giteaRepos });
		if (u.pathname === '/api/v1/repos/issues/search') return json(giteaIssues);
		return new Response('', { status: 404 });
	};
	return { fetch, calls };
}

// Each test passes its own token: issue searches are cached per token.
const config = (apiKey) => ({ url: 'https://gitea.example.com/', apiKey });

test('Gitea connects with a token sent as Bearer', async () => {
	const { fetch, calls } = fakeGitea();
	assert.deepEqual(await gitea.test({ config: config('g-test'), fetch }), { ok: true, message: 'Connected as sam-rivera' });
	assert.equal(calls[0].path, '/api/v1/user');
	assert.equal(calls[0].auth, 'Bearer g-test');
});

test('Gitea sections split issues from PRs with GitHub\'s chips, from one issue search', async () => {
	const { fetch, calls } = fakeGitea();
	const ctx = { config: config('g-sections'), query: 'garden', limit: 24, fetch };
	const [issues, pulls] = await Promise.all([gitea.searchProviders.issues.query(ctx), gitea.searchProviders.pulls.query(ctx)]);
	assert.deepEqual(issues.results.map((r) => [r.title, r.meta.status]), [['Garden: water the beans', 'Open'], ['Garden: compost', 'Closed']]);
	assert.deepEqual(pulls.results.map((r) => [r.title, r.meta.status]), [['Garden: add a rain gauge', 'Merged'], ['Garden: fix the fence', 'Closed']]);
	assert.equal(pulls.results[0].subtitle.split(' · ')[0], 'sam-rivera/garden#5');
	assert.deepEqual([...issues.results, ...pulls.results].map((r) => r.meta.kind), ['issue', 'issue', 'pr', 'pr']);
	// The state picks the glyph: open dot, closed check, merged, closed PR.
	const glyphs = [...issues.results, ...pulls.results].map((r) => resultIcon(r.meta.kind, r.meta.status));
	assert.equal(new Set(glyphs).size, 4);
	assert.match(glyphs[0], /r="1"/);
	assert.match(glyphs[1], /m9 12 2 2 4-4/);
	assert.match(glyphs[2], /M6 21V9a9 9 0 0 0 9 9/);
	assert.match(glyphs[3], /m21 3-6 6/);
	assert.equal(resultIcon('pr', 'Open'), resultIcon('pr'));
	assert.equal(pulls.more, 'https://gitea.example.com/pulls?q=garden&state=all');
	assert.equal(calls.filter((c) => c.path === '/api/v1/repos/issues/search').length, 1);
	assert.equal(calls[0].search.get('state'), 'all');
});

test('Gitea repos put the exact name first and chip Private and Archived', async () => {
	const { fetch } = fakeGitea();
	const { results, more } = await gitea.searchProviders.repos.query({ config: config('g-repos'), query: 'garden', limit: 24, fetch });
	assert.deepEqual(results.map((r) => [r.title, r.meta.status]), [['sam-rivera/garden', 'Private'], ['sam-rivera/garden-notes', 'Archived']]);
	assert.equal(more, 'https://gitea.example.com/explore/repos?q=garden');
});

test('Gitea\'s summary is the best repo, then the 3 latest issues and PRs', async () => {
	const { fetch } = fakeGitea();
	const { results } = await gitea.searchProviders.summary.query({ config: config('g-summary'), query: 'garden', limit: 24, fetch });
	assert.deepEqual(results.map((r) => r.title), ['sam-rivera/garden', 'Garden: add a rain gauge', 'Garden: water the beans', 'Garden: fix the fence']);
	assert.equal(new Set(results.map((r) => r.id)).size, results.length);
});

test('GitHub\'s summary and both issue sections share one search request', async () => {
	const calls = [];
	const fetch = async (url) => {
		const u = new URL(url);
		calls.push(u.pathname);
		if (u.pathname === '/user') return json({ login: 'sam-rivera' });
		if (u.pathname === '/user/repos') return json([{ id: 1, name: 'garden', full_name: 'sam-rivera/garden', html_url: 'https://github.com/sam-rivera/garden', private: true }]);
		if (u.pathname === '/search/issues') {
			return json({ items: [
				{ id: 20, number: 1, title: 'Garden issue', state: 'open', updated_at: '2026-10-01T00:00:00Z', html_url: 'https://github.com/sam-rivera/garden/issues/1', repository_url: 'https://api.github.com/repos/sam-rivera/garden' },
				{ id: 21, number: 2, title: 'Garden PR', state: 'closed', updated_at: '2026-11-01T00:00:00Z', html_url: 'https://github.com/sam-rivera/garden/pull/2', repository_url: 'https://api.github.com/repos/sam-rivera/garden', pull_request: { merged_at: '2026-11-01T00:00:00Z' } }
			] }, { 'x-ratelimit-remaining': '29' });
		}
		return new Response('', { status: 404 });
	};
	const ctx = { config: { apiKey: 'gh-shared' }, query: 'garden', limit: 24, fetch };
	const [summary, issues, pulls] = await Promise.all([
		github.searchProviders.summary.query(ctx),
		github.searchProviders.issues.query(ctx),
		github.searchProviders.pulls.query(ctx)
	]);
	assert.deepEqual(summary.results.map((r) => [r.title, r.meta.status]), [['sam-rivera/garden', 'Private'], ['Garden PR', 'Merged'], ['Garden issue', 'Open']]);
	assert.deepEqual(issues.results.map((r) => r.title), ['Garden issue']);
	assert.deepEqual(pulls.results.map((r) => r.title), ['Garden PR']);
	assert.equal(calls.filter((p) => p === '/search/issues').length, 1);
});

// Detail views: answers by path, anything else a 404.
function routes(map) {
	const calls = [];
	const fetch = async (url, init = {}) => {
		const u = new URL(url);
		calls.push({ path: u.pathname, search: u.searchParams, accept: init.headers?.accept });
		const body = map[u.pathname];
		if (body === undefined) return new Response('', { status: 404 });
		return typeof body === 'string' ? new Response(body, { status: 200 }) : json(body);
	};
	return { fetch, calls };
}

test('rows open their detail view and name the app they open in', async () => {
	const { fetch } = fakeGitea();
	const { results } = await gitea.searchProviders.summary.query({ config: config('g-detail'), query: 'garden', limit: 24, fetch });
	assert.deepEqual(results.map((r) => r.detail), [{ repo: 'sam-rivera/garden' }, { repo: 'sam-rivera/garden', number: '5' }, { repo: 'sam-rivera/garden', number: '4' }, { repo: 'sam-rivera/garden', number: '6' }]);
	assert.ok(results.every((r) => r.openLabel === 'Open in Gitea'));
});

test('Gitea: a PR opens with its state, people, labels, branches, changes, body and newest comment first', async () => {
	const { fetch } = routes({
		'/api/v1/repos/sam-rivera/garden/issues/5': {
			number: 5, title: 'Garden: add a rain gauge', state: 'closed', body: 'Adds the **gauge**.', user: { login: 'sam', full_name: 'Sam Rivera' },
			assignees: [{ login: 'ana' }], labels: [{ name: 'sensor', color: 'e11d21' }, { name: 'bad', color: 'red;x' }], milestone: { title: 'Spring' },
			created_at: '2026-10-20T00:00:00Z', updated_at: '2026-11-01T00:00:00Z', pull_request: { merged: true }
		},
		'/api/v1/repos/sam-rivera/garden/pulls/5': { merged: true, merged_at: '2026-11-01T00:00:00Z', head: { ref: 'gauge' }, base: { ref: 'main' }, additions: 120, deletions: 4, changed_files: 3 },
		'/api/v1/repos/sam-rivera/garden/issues/5/comments': [
			{ user: { login: 'ana' }, created_at: '2026-10-21T00:00:00Z', body: 'Looks good <b>to me</b>' },
			{ user: { login: 'sam' }, created_at: '2026-10-22T00:00:00Z', body: 'Merging.' }
		]
	});
	const d = await gitea.details({ config: config('g-pr'), fetch, params: { repo: 'sam-rivera/garden', number: '5' } });
	assert.equal(d.title, 'Garden: add a rain gauge');
	assert.equal(d.facts[0], 'sam-rivera/garden#5');
	assert.deepEqual(d.fields, [
		{ label: 'State', value: 'Merged', color: '#a371f7' },
		{ label: 'Author', chips: [{ text: 'Sam Rivera', initials: 'SR' }] },
		{ label: 'Assignees', chips: [{ text: 'ana', initials: 'A' }] },
		{ label: 'Labels', chips: [{ text: 'sensor', color: '#e11d21' }, { text: 'bad', color: null }] },
		{ label: 'Milestone', value: 'Spring' },
		{ label: 'Branch', value: 'gauge → main' },
		{ label: 'Changes', value: '+120 −4 · 3 files' },
		{ label: 'Opened', at: '2026-10-20T00:00:00Z' },
		{ label: 'Merged', at: '2026-11-01T00:00:00Z' }
	]);
	assert.equal(d.markdown, 'Adds the **gauge**.');
	assert.deepEqual(d.comments.map((c) => [c.author, c.html]), [['sam', 'Merging.'], ['ana', 'Looks good &lt;b&gt;to me&lt;/b&gt;']]);
});

test('Gitea: a repo opens with its rows and README', async () => {
	const { fetch } = routes({
		'/api/v1/repos/sam-rivera/garden': { full_name: 'sam-rivera/garden', description: 'Sensors', private: true, language: 'Go', stars_count: 3, forks_count: 1, open_issues_count: 2, default_branch: 'main', updated_at: '2026-11-01T00:00:00Z' },
		'/api/v1/repos/sam-rivera/garden/contents': [{ type: 'dir', name: 'docs' }, { type: 'file', name: 'README.md' }],
		'/api/v1/repos/sam-rivera/garden/raw/README.md': '# Garden'
	});
	const d = await gitea.details({ config: config('g-repo'), fetch, params: { repo: 'sam-rivera/garden' } });
	assert.deepEqual(d.fields.map((f) => [f.label, f.value]), [['Visibility', 'Private'], ['Language', 'Go'], ['Stars', '3'], ['Forks', '1'], ['Open issues', '2'], ['Branch', 'main']]);
	assert.equal(d.markdown, '# Garden');
});

test('GitHub: an issue opens with GitHub\'s rendered body and comments', async () => {
	const { fetch, calls } = routes({
		'/repos/sam-rivera/garden/issues/4': {
			number: 4, title: 'Water the beans', state: 'open', body_html: '<p>Every <em>evening</em>.</p>', user: { login: 'sam-rivera' }, comments: 1,
			created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-02T00:00:00Z'
		},
		'/repos/sam-rivera/garden/issues/4/comments': [{ user: { login: 'ana' }, created_at: '2026-10-02T00:00:00Z', body_html: '<p>Done.</p>' }]
	});
	const d = await github.details({ config: { apiKey: 'gh-detail' }, fetch, params: { repo: 'sam-rivera/garden', number: '4' } });
	assert.equal(calls[0].accept, 'application/vnd.github.html+json');
	assert.equal(d.fields[0].value, 'Open');
	assert.equal(d.html, '<p>Every <em>evening</em>.</p>');
	assert.deepEqual(d.comments, [{ author: 'ana', at: '2026-10-02T00:00:00Z', html: '<p>Done.</p>' }]);
});

test('a bad repo or number is refused before a request', async () => {
	const { fetch, calls } = routes({});
	for (const params of [{ repo: '../x' }, { repo: 'a/..' }, { repo: 'a/b/c' }, { repo: 'a/b', number: '1x' }, {}]) {
		assert.equal(await gitea.details({ config: config('g-bad'), fetch, params }), null);
		assert.equal(await github.details({ config: { apiKey: 'gh-bad' }, fetch, params }), null);
	}
	assert.equal(calls.length, 0);
});
