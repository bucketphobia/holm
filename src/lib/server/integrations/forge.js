// What GitHub and Gitea rows share: the icon says repo, issue or PR, and its
// colour says the state, so the row reads at a glance without a type word.
// Also the one-search-per-query cache both put in front of their issue
// search, and the detail views both build from the same fields.


// GitHub's own state colours: open green, merged purple, closed red.
export const STATE_COLORS = { Open: '#3fb950', Merged: '#a371f7', Closed: '#f85149' };

// "owner/name", as both put it in a URL; never "." or "..".
const REPO_NAME = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
const ISSUE_NUMBER = /^\d{1,9}$/;

/** A `details` params check: the repo, and the issue's number when it has one. */
export function validParams(params, issue) {
	const repo = params?.repo || '';
	if (!REPO_NAME.test(repo) || repo.split('/').some((p) => /^\.+$/.test(p))) return false;
	return !issue || ISSUE_NUMBER.test(params?.number || '');
}

export function repoRow(r, stars, app) {
	const repo = r.full_name || '';
	return {
		id: `repo:${r.id}`,
		title: r.full_name,
		subtitle: [r.description, r.language, stars ? `★ ${stars}` : '']
			.filter(Boolean)
			.join(' · ')
			.slice(0, 120),
		href: r.html_url,
		openLabel: `Open in ${app}`,
		...(validParams({ repo }) ? { detail: { repo } } : {}),
		meta: { kind: 'repo', status: r.private ? 'Private' : r.archived ? 'Archived' : '' }
	};
}

export function issueRow(it, repo, merged, app) {
	const pr = it.pull_request;
	const status = merged ? 'Merged' : it.state === 'closed' ? 'Closed' : 'Open';
	return {
		id: `issue:${it.id}`,
		title: it.title,
		subtitle: [`${repo}#${it.number}`, `updated ${shortDate(it.updated_at)}`].join(' · '),
		href: it.html_url,
		openLabel: `Open in ${app}`,
		...(validParams({ repo, number: String(it.number) }, true) ? { detail: { repo, number: String(it.number) } } : {}),
		meta: { kind: pr ? 'pr' : 'issue', color: STATE_COLORS[status], status }
	};
}

/**
 * An issue's or PR's detail view, from the issue, the PR when it is one
 * (`pull`: branches and changes), and its comments (`{ author, at, html }`).
 * `body` is `{ html }` or `{ markdown }`, whichever the app gives.
 */
export function issueView({ it, pull, repo, body, comments }) {
	const merged = !!(pull?.merged || pull?.merged_at);
	const status = merged ? 'Merged' : it.state === 'closed' ? 'Closed' : pull?.draft ? 'Draft' : 'Open';
	const ended = merged ? pull.merged_at : it.state === 'closed' ? it.closed_at : null;
	const people = (list) => (list || []).map((u) => nameOf(u)).filter(Boolean).map((text) => ({ text, initials: initialsOf(text) }));
	const changes = pull && Number.isFinite(pull.additions)
		? [`+${pull.additions.toLocaleString('en-US')} −${(pull.deletions || 0).toLocaleString('en-US')}`, pull.changed_files ? `${pull.changed_files} file${pull.changed_files === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ')
		: '';
	return {
		title: it.title || 'Untitled',
		facts: [`${repo}#${it.number}`, it.updated_at && { label: 'Updated', at: it.updated_at }].filter(Boolean),
		fields: [
			{ label: 'State', value: status, color: STATE_COLORS[status === 'Draft' ? 'Open' : status] },
			it.user && { label: 'Author', chips: people([it.user]) },
			it.assignees?.length && { label: 'Assignees', chips: people(it.assignees) },
			it.labels?.length && { label: 'Labels', chips: it.labels.filter((l) => l?.name).map((l) => ({ text: l.name, color: labelColor(l.color) })) },
			it.milestone?.title && { label: 'Milestone', value: it.milestone.title },
			pull?.head?.ref && pull?.base?.ref && { label: 'Branch', value: `${pull.head.ref} → ${pull.base.ref}` },
			changes && { label: 'Changes', value: changes },
			it.created_at && { label: 'Opened', at: it.created_at },
			ended && { label: merged ? 'Merged' : 'Closed', at: ended }
		].filter(Boolean),
		...body,
		comments
	};
}

/** A repo's detail view: its rows, and its README (`{ html }` or `{ markdown }`). */
export function repoView(r, stars, readme) {
	return {
		title: r.full_name || r.name || 'Untitled',
		facts: [r.description || '', r.updated_at && { label: 'Updated', at: r.pushed_at || r.updated_at }].filter(Boolean),
		fields: [
			{ label: 'Visibility', value: r.archived ? 'Archived' : r.private ? 'Private' : 'Public' },
			r.language && { label: 'Language', value: r.language },
			{ label: 'Stars', value: (stars || 0).toLocaleString('en-US') },
			Number.isFinite(r.forks_count) && { label: 'Forks', value: r.forks_count.toLocaleString('en-US') },
			Number.isFinite(r.open_issues_count) && { label: 'Open issues', value: r.open_issues_count.toLocaleString('en-US') },
			r.default_branch && { label: 'Branch', value: r.default_branch }
		].filter(Boolean),
		...readme
	};
}

/** A comment's plain text, as HTML the browser can sanitize. */
export function textHtml(text) {
	return String(text || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]).replace(/\n/g, '<br>');
}

export function nameOf(u) {
	return u?.full_name || u?.login || '';
}

function initialsOf(name) {
	return name.split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
}

// GitHub sends a label's colour without the "#", Gitea with or without it.
function labelColor(c) {
	const hex = String(c || '').replace(/^#/, '');
	return /^[0-9a-f]{6}$/i.test(hex) ? `#${hex}` : null;
}

/** The latest `n` of a list of issues, by `updated_at`. */
export function latest(items, n) {
	return [...items].sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at)).slice(0, n);
}

const ISSUE_CACHE_TTL_MS = 60_000;
const MAX_ISSUE_CACHE_ENTRIES = 200;

/**
 * One issue search per key (token and query) for a minute, whichever
 * sections ask for it: sections that ask while the cache is cold join the
 * search already running.
 */
export function issueCache() {
	const cache = new Map(); // key → { items, expiresAt }
	const inFlight = new Map();
	return (key, load) => {
		const cached = cache.get(key);
		if (cached && Date.now() < cached.expiresAt) return Promise.resolve(cached.items);
		let pending = inFlight.get(key);
		if (!pending) {
			pending = load()
				.then((items) => {
					if (cache.size >= MAX_ISSUE_CACHE_ENTRIES) cache.delete(cache.keys().next().value);
					cache.set(key, { items, expiresAt: Date.now() + ISSUE_CACHE_TTL_MS });
					return items;
				})
				.finally(() => inFlight.delete(key));
			inFlight.set(key, pending);
		}
		return pending;
	};
}

function shortDate(iso) {
	const d = new Date(iso);
	return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
