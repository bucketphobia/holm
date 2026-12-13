// Gitea integration.
//
// Surfaces:
//   - searchProviders.summary — an everyday search's one short section: the
//                               best-matching repo, then the latest issues
//                               and PRs
//   - searchProviders.issues, .pulls, .repos — under `!gt`, in place of the
//                               summary: issues, PRs and repos the token can
//                               see, by title, name and description
//   - details — an issue or PR with its rows, body and comments; a repo with
//               its rows and README
//
// Each user connects with their own read-only access token. Gitea searches
// server-side and has no tight rate limit, so one issue search per query
// feeds the summary and both issue sections from a short cache, and repos
// are searched as typed.

import { repoRow as forgeRepoRow, issueRow as forgeIssueRow, latest, issueCache, validParams, issueView, repoView, textHtml, nameOf } from './forge.js';

const ISSUES_PER_SEARCH = 50;
const REPOS_PER_SEARCH = 50;
const SUMMARY_ISSUES = 3;
const COMMENTS = 30;

// One search per server, token and query, whichever sections ask for it.
const issues = issueCache();

/** @type {import('./_types.js').IntegrationFile} */
export default ({ auth, fields }) => ({
	contract: 1,
	id: 'gitea',
	name: 'Gitea',
	shortcut: 'gt',
	description: 'Your repositories, issues and pull requests',
	auth: auth.bearer('apiKey'),

	configSchema: [
		fields.url('Gitea'),
		fields.secret('apiKey', 'Access token', {
			help: '1. Open **Settings** → **Applications**\n2. Under **Generate New Token**, name it\n3. Under **Select permissions**, set **repository**, **issue** and **user** to **Read**, and leave the rest at **No access**\n4. Generate the token and copy it',
			helpUrl: { path: '/user/settings/applications', label: 'Open Gitea settings' }
		})
	],

	test: {
		path: '/api/v1/user',
		rejected: 'Token rejected — check that it is valid and can read your user',
		ok: (me) => (me?.login ? `Connected as ${me.login}` : 'Connected')
	},

	searchProviders: {
		summary: {
			label: 'Gitea',
			only: 'plain',
			async query(ctx) {
				const trimmed = (ctx.query || '').trim();
				if (!trimmed) return { results: [] };
				const [repos, items] = await Promise.all([searchRepos(ctx, trimmed), searchIssues(ctx, trimmed)]);
				return { results: [...repos.slice(0, 1).map(repoRow), ...latest(items, SUMMARY_ISSUES).map(issueRow)] };
			}
		},
		issues: {
			label: 'Issues',
			kind: 'issue',
			only: 'scoped',
			query: (ctx) => issueSection(ctx, false)
		},
		pulls: {
			label: 'Pull requests',
			kind: 'pr',
			only: 'scoped',
			query: (ctx) => issueSection(ctx, true)
		},
		repos: {
			label: 'Repositories',
			kind: 'repo',
			only: 'scoped',
			async query(ctx) {
				const trimmed = (ctx.query || '').trim();
				if (!trimmed) return { results: [] };
				const repos = await searchRepos(ctx, trimmed);
				return {
					results: repos.slice(0, Math.min(ctx.limit || 10, 25)).map(repoRow),
					more: `${ctx.api.base}/explore/repos?${new URLSearchParams({ q: trimmed })}`
				};
			}
		}
	},

	/**
	 * An issue or PR (`{ repo, number }`), or a repo (`{ repo }`). Gitea
	 * sends Markdown; a comment shows as its plain text.
	 */
	async details({ api, params }) {
		if (!validParams(params, !!params?.number)) return null;
		const base = `/api/v1/repos/${params.repo}`;
		if (!params.number) {
			const [r, readme] = await Promise.all([api.get(base), readmeOf(api, base).catch(() => '')]);
			return r?.full_name ? repoView(r, r.stars_count, readme ? { markdown: readme } : {}) : null;
		}
		const it = await api.get(`${base}/issues/${params.number}`);
		if (!it?.number) return null;
		const [pull, comments] = await Promise.all([
			it.pull_request ? api.get(`${base}/pulls/${params.number}`).catch(() => null) : null,
			api.get(`${base}/issues/${params.number}/comments`).catch(() => [])
		]);
		return issueView({
			it,
			pull,
			repo: params.repo,
			body: it.body?.trim() ? { markdown: it.body } : {},
			comments: (Array.isArray(comments) ? comments : [])
				.filter((c) => c?.body?.trim())
				.slice(-COMMENTS)
				.reverse()
				.map((c) => ({ author: nameOf(c.user) || 'Someone', at: c.created_at, html: textHtml(c.body) }))
		});
	}
});

// The README at the repo's root, as Markdown: Gitea has no README call, so
// the root listing names it.
async function readmeOf(api, base) {
	const files = await api.get(`${base}/contents`);
	const file = (Array.isArray(files) ? files : []).find((f) => f?.type === 'file' && /^readme(\.(md|markdown|txt))?$/i.test(f.name || ''));
	if (!file) return '';
	const res = await api.fetch(`${base}/raw/${encodeURIComponent(file.name)}`);
	return res.ok ? await res.text() : '';
}

async function issueSection(ctx, pulls) {
	const trimmed = (ctx.query || '').trim();
	if (!trimmed) return { results: [] };
	const items = (await searchIssues(ctx, trimmed)).filter((it) => !!it.pull_request === pulls);
	return {
		results: items.slice(0, Math.min(ctx.limit || 10, 25)).map(issueRow),
		more: `${ctx.api.base}/${pulls ? 'pulls' : 'issues'}?${new URLSearchParams({ q: trimmed, state: 'all' })}`
	};
}

// Name matches first (exact, then prefix), then the rest in Gitea's order.
async function searchRepos({ api }, query) {
	const data = await api.get('/api/v1/repos/search', { query: { q: query, includeDesc: 'true', limit: REPOS_PER_SEARCH } });
	const q = query.toLowerCase();
	const rank = (r) => {
		const name = (r.name || '').toLowerCase();
		return name === q ? 0 : name.startsWith(q) ? 1 : 2;
	};
	return (data?.data || [])
		.map((r, i) => ({ r, key: rank(r) * 10_000 + i }))
		.sort((a, b) => a.key - b.key)
		.map(({ r }) => r);
}

function repoRow(r) {
	return forgeRepoRow(r, r.stars_count, 'Gitea');
}

function issueRow(it) {
	return forgeIssueRow(it, it.repository?.full_name || '', !!it.pull_request?.merged, 'Gitea');
}

// Issues and PRs in every repo the token can see, most recently updated
// first: one request per server, token and query.
function searchIssues({ api, config }, query) {
	return issues(`${api.base}\n${config.apiKey}\n${query.toLowerCase()}`, async () => {
		const items = await api.get('/api/v1/repos/issues/search', { query: { q: query, state: 'all', limit: ISSUES_PER_SEARCH } });
		return Array.isArray(items) ? items : [];
	});
}
