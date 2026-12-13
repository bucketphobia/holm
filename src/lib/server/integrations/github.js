// GitHub integration.
//
// Surfaces:
//   - searchProviders.summary — an everyday search's one short section: the
//                               best-matching repo, then the latest issues
//                               and PRs
//   - searchProviders.issues, .pulls, .repos — under `!gh`, in place of the
//                               summary: issues and PRs the user is involved
//                               in, and the repos the token can see, by name
//                               and description
//   - details — an issue or PR with its rows, body and comments; a repo with
//               its rows and README, all as GitHub renders them
//
// Each user connects with their own read-only fine-grained token. Such a
// token covers the repos of one owner (the user, or an org they pick), plus
// every public repo; private repos of other owners never show. Repos come
// from /user/repos, cached per token and filtered locally, so they cost no
// search requests. Issues and PRs need the search API, which allows only 30
// requests a minute per user: the search bar asks it only once typing stops
// (`delay`), one request per query feeds every section, repeat queries come
// from a short cache, and no more go out until the limit resets once GitHub
// says it is used up.

import { repoRow as forgeRepoRow, issueRow as forgeIssueRow, latest, issueCache, validParams, issueView, repoView, nameOf } from './forge.js';

const API = 'https://api.github.com';
const WEB = 'https://github.com';
const ACCEPT = 'application/vnd.github+json';
// The same JSON, with each Markdown body also rendered as `body_html`.
const ACCEPT_HTML = 'application/vnd.github.html+json';
const COMMENTS = 30;

const repoCache = new Map(); // token → { login, repos, expiresAt }
const REPO_CACHE_TTL_MS = 5 * 60_000; // 5 minutes
const MAX_REPO_PAGES = 3; // 300 repos, most recently pushed first

const ISSUES_PER_SEARCH = 30;
const SUMMARY_ISSUES = 3;
const ISSUE_DELAY_MS = 700;

const searchBlockedUntil = new Map(); // token → ms since the epoch

// One repo crawl per token, and one search per token and query, at a time:
// keystrokes and sections that ask while the cache is cold join the request
// already running.
const inFlight = new Map();
const issues = issueCache();

/** @type {import('./_types.js').IntegrationFile} */
export default ({ auth, fields }) => ({
	contract: 1,
	id: 'github',
	name: 'GitHub',
	shortcut: 'gh',
	description: 'Your repositories, issues and pull requests',
	baseUrl: API,
	auth: (config) => ({ ...auth.bearer('apiKey')(config), 'x-github-api-version': '2022-11-28' }),

	configSchema: [
		fields.secret('apiKey', 'Fine-grained token', {
			help: '1. Open [github.com/settings/personal-access-tokens/new](https://github.com/settings/personal-access-tokens/new)\n2. Pick an expiry. Under **Resource owner** keep yourself, or pick an org to search its repos instead; under **Repository access** choose **All repositories**\n3. Under **Permissions**, set **Issues** and **Pull requests** to **Read-only**\n4. Generate the token and copy it'
		})
	],

	test: {
		path: '/user',
		rejected: 'Token rejected — check that it is valid and not expired',
		ok: (me) => (me?.login ? `Connected as ${me.login}` : 'Connected')
	},

	searchProviders: {
		summary: {
			label: 'GitHub',
			only: 'plain',
			delay: ISSUE_DELAY_MS,
			async query(ctx) {
				const trimmed = (ctx.query || '').trim();
				if (!ctx.config?.apiKey || !trimmed) return { results: [] };
				const [repos, items] = await Promise.allSettled([matchingRepos(ctx, trimmed), searchIssues(ctx, trimmed)]);
				// A spent search budget still leaves the repo to show.
				if (repos.status === 'rejected' || (items.status === 'rejected' && !repos.value.length)) {
					throw repos.status === 'rejected' ? repos.reason : items.reason;
				}
				const recent = items.status === 'fulfilled' ? latest(items.value, SUMMARY_ISSUES) : [];
				return { results: [...repos.value.slice(0, 1).map(repoRow), ...recent.map(issueRow)] };
			}
		},
		issues: {
			label: 'Issues',
			kind: 'issue',
			only: 'scoped',
			delay: ISSUE_DELAY_MS,
			query: (ctx) => issueSection(ctx, false)
		},
		pulls: {
			label: 'Pull requests',
			kind: 'pr',
			only: 'scoped',
			delay: ISSUE_DELAY_MS,
			query: (ctx) => issueSection(ctx, true)
		},
		repos: {
			label: 'Repositories',
			kind: 'repo',
			only: 'scoped',
			async query(ctx) {
				const trimmed = (ctx.query || '').trim();
				if (!ctx.config?.apiKey || !trimmed) return { results: [] };
				const { login } = await loadRepos(ctx);
				const matches = (await matchingRepos(ctx, trimmed)).slice(0, Math.min(ctx.limit || 10, 25));
				return {
					results: matches.map(repoRow),
					more: login ? `${WEB}/${encodeURIComponent(login)}?${new URLSearchParams({ tab: 'repositories', q: trimmed })}` : undefined
				};
			}
		}
	},

	/**
	 * An issue or PR (`{ repo, number }`), or a repo (`{ repo }`). Bodies,
	 * comments and the README come as GitHub renders them, sanitized again in
	 * the browser. These use the token's core budget, not the search one.
	 */
	async details({ api, config, params }) {
		if (!config?.apiKey || !validParams(params, !!params?.number)) return null;
		const base = `/repos/${params.repo}`;
		if (!params.number) {
			const [r, readme] = await Promise.all([
				api.get(base, { headers: { accept: ACCEPT } }),
				api.fetch(`${base}/readme`, { accept: ACCEPT_HTML }).then((res) => (res.ok ? res.text() : ''))
			]);
			return r?.full_name ? repoView(r, r.stargazers_count, readme ? { html: readme } : {}) : null;
		}
		const it = await api.get(`${base}/issues/${params.number}`, { headers: { accept: ACCEPT_HTML } });
		if (!it?.number) return null;
		const [pull, comments] = await Promise.all([
			it.pull_request ? api.get(`${base}/pulls/${params.number}`, { headers: { accept: ACCEPT } }).catch(() => null) : null,
			lastComments(api, `${base}/issues/${params.number}/comments`, it.comments).catch(() => [])
		]);
		return issueView({
			it,
			pull,
			repo: params.repo,
			body: it.body_html?.trim() ? { html: it.body_html } : {},
			comments: comments
				.filter((c) => c?.body_html?.trim())
				.reverse()
				.map((c) => ({ author: nameOf(c.user) || 'Someone', at: c.created_at, html: c.body_html }))
		});
	}
});

// The newest comments, oldest first as GitHub lists them: the last page,
// topped up from the one before when the last holds only a few.
async function lastComments(api, path, count) {
	if (!count) return [];
	const last = Math.max(1, Math.ceil(count / COMMENTS));
	const pages = last > 1 && count % COMMENTS ? [last - 1, last] : [last];
	const lists = await Promise.all(pages.map((page) => api.get(path, { headers: { accept: ACCEPT_HTML }, query: { per_page: COMMENTS, page } })));
	return lists.flatMap((list) => (Array.isArray(list) ? list : [])).slice(-COMMENTS);
}

async function issueSection(ctx, pulls) {
	const trimmed = (ctx.query || '').trim();
	if (!ctx.config?.apiKey || !trimmed) return { results: [] };
	const q = `${trimmed} involves:@me ${pulls ? 'is:pr' : 'is:issue'}`;
	const items = (await searchIssues(ctx, trimmed)).filter((it) => !!it.pull_request === pulls);
	return {
		results: items.slice(0, Math.min(ctx.limit || 10, 25)).map(issueRow),
		more: `${WEB}/search?${new URLSearchParams({ q, type: pulls ? 'pullrequests' : 'issues' })}`
	};
}

// Name matches first (exact, then prefix), then the rest; most recently
// pushed first within each.
async function matchingRepos(ctx, query) {
	const q = query.toLowerCase();
	const { repos } = await loadRepos(ctx);
	const rank = (r) => {
		const name = r.name.toLowerCase();
		return name === q ? 0 : name.startsWith(q) ? 1 : r.full_name.toLowerCase().includes(q) ? 2 : 3;
	};
	return repos
		.filter((r) => r.full_name.toLowerCase().includes(q) || r.description?.toLowerCase().includes(q))
		.map((r, i) => ({ r, key: rank(r) * 10_000 + i }))
		.sort((a, b) => a.key - b.key)
		.map(({ r }) => r);
}

function repoRow(r) {
	return forgeRepoRow(r, r.stargazers_count, 'GitHub');
}

function issueRow(it) {
	return forgeIssueRow(it, it.repository_url?.replace(`${API}/repos/`, '') || '', !!it.pull_request?.merged_at, 'GitHub');
}

// Issues and PRs the user is involved in, best match first: one search
// request per token and query, whichever sections ask for it.
function searchIssues(ctx, query) {
	return issues(`${ctx.config.apiKey}\n${query.toLowerCase()}`, () => fetchIssues(ctx, query));
}

async function fetchIssues({ api, config }, query) {
	const blockedUntil = searchBlockedUntil.get(config.apiKey) || 0;
	if (Date.now() < blockedUntil) throw limitError(blockedUntil);

	// Fine-grained tokens get a 422 unless the query names issues or PRs,
	// and only advanced search takes the OR.
	const res = await api.fetch('/search/issues', {
		accept: ACCEPT,
		query: { q: `${query} involves:@me (is:issue OR is:pull-request)`, advanced_search: 'true', per_page: ISSUES_PER_SEARCH }
	});
	noteSearchLimit(config.apiKey, res);
	if (!res.ok) {
		if ((res.status === 403 || res.status === 429) && searchBlockedUntil.has(config.apiKey)) {
			throw limitError(searchBlockedUntil.get(config.apiKey));
		}
		throw new Error(`GitHub search failed: ${res.status}`);
	}
	return (await res.json())?.items || [];
}

function loadRepos(ctx) {
	const token = ctx.config.apiKey;
	const cached = repoCache.get(token);
	if (cached && Date.now() < cached.expiresAt) return Promise.resolve(cached);
	let pending = inFlight.get(token);
	if (!pending) {
		pending = fetchRepos(ctx)
			.then(({ login, repos }) => {
				const entry = { login, repos, expiresAt: Date.now() + REPO_CACHE_TTL_MS };
				repoCache.set(token, entry);
				return entry;
			})
			.finally(() => inFlight.delete(token));
		inFlight.set(token, pending);
	}
	return pending;
}

async function fetchRepos({ api }) {
	const login = (await api.get('/user', { headers: { accept: ACCEPT } }))?.login || '';
	const repos = [];
	let path = '/user/repos?per_page=100&sort=pushed';
	for (let page = 0; path && page < MAX_REPO_PAGES; page++) {
		const res = await api.fetch(path, { accept: ACCEPT });
		if (!res.ok) throw new Error(`GitHub repos failed: ${res.status}`);
		repos.push(...((await res.json()) || []));
		// The next page's link is absolute; only ever follow it on the API host.
		const next = /<([^>]+)>;\s*rel="next"/.exec(res.headers.get('link') || '')?.[1] || '';
		path = next.startsWith(`${API}/`) ? next.slice(API.length) : null;
	}
	return { login, repos };
}

// When GitHub reports the search budget spent, no more searches go out for
// this token until it resets.
function noteSearchLimit(token, res) {
	const remaining = res.headers.get('x-ratelimit-remaining');
	const reset = Number(res.headers.get('x-ratelimit-reset'));
	const retryAfter = Number(res.headers.get('retry-after'));
	if (retryAfter > 0) {
		searchBlockedUntil.set(token, Date.now() + retryAfter * 1000);
	} else if (remaining === '0' && reset > 0) {
		searchBlockedUntil.set(token, reset * 1000);
	} else {
		searchBlockedUntil.delete(token);
	}
}

function limitError(until) {
	return new Error(`GitHub search limit reached, try again in ${Math.max(1, Math.ceil((until - Date.now()) / 1000))} s`);
}
