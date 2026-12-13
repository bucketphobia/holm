// Plane integration.
//
// Surfaces:
//   - searchProviders.items — searches work items by title or ID (WEB-42)
//     across every project in the workspace the user can see
//   - details — a work item's state, priority, people, labels, dates and
//     description
//
// Each user connects with their own Plane API key, so results follow that
// user's project membership. Needs Plane 1.1 or later for the workspace-wide
// /work-items/search/ endpoint. A result names its work item by ID
// (WEB-42), which says the project too.

// A work item ID: project identifier, a dash, the sequence number.
const ITEM_ID = /^([A-Za-z0-9]+)-(\d+)$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PRIORITY = {
	urgent: { label: 'Urgent', color: '#ef4444' },
	high: { label: 'High', color: '#f97316' },
	medium: { label: 'Medium', color: '#eab308' },
	low: { label: 'Low', color: '#22c55e' }
};
const DAY_MS = 24 * 60 * 60 * 1000;

/** @type {import('./_types.js').IntegrationFile} */
export default ({ auth, fields }) => ({
	contract: 1,
	id: 'plane',
	name: 'Plane',
	shortcut: 'plane',
	description: 'Project tracking with work item search',
	auth: auth.header('x-api-key', 'apiKey'),

	configSchema: [
		fields.url('Plane'),
		fields.text('workspace', 'Workspace', {
			placeholder: 'my-workspace',
			help: 'The part of the address after the server, e.g. `my-workspace` in plane.example.com/my-workspace/projects',
			fromOperatorDefault: 'default_workspace'
		}),
		fields.apiKey({
			help: '1. Open **Profile settings** → **Personal Access Tokens**\n2. Click **Add personal access token**, name it and pick an expiry\n3. Copy the token'
		})
	],

	// Not the standard test: Plane answers 403 for a bad key and for a
	// workspace the user can't see alike, so the key is checked on its own first.
	async test({ api, config }) {
		if (!config?.url || !config?.workspace || !config?.apiKey) {
			return { ok: false, message: 'URL, workspace and API key are required' };
		}
		try {
			const me = await api.fetch('/api/v1/users/me/', { accept: 'application/json' });
			if (me.status === 401 || me.status === 403) {
				return { ok: false, message: 'API key rejected — check that it is valid and not expired' };
			}
			if (!me.ok) {
				return { ok: false, message: `Server returned ${me.status} ${me.statusText}` };
			}
			const res = await api.fetch(`/api/v1/workspaces/${encodeURIComponent(config.workspace)}/projects/`, { accept: 'application/json' });
			if (!res.ok) {
				if (res.status === 403 || res.status === 404) {
					return { ok: false, message: `Workspace "${config.workspace}" not found, or you aren't a member` };
				}
				return { ok: false, message: `Server returned ${res.status} ${res.statusText}` };
			}
			const projects = (await res.json())?.results || [];
			return { ok: true, message: `Connected — ${projects.length} project${projects.length !== 1 ? 's' : ''} accessible` };
		} catch (err) {
			return { ok: false, message: `Connection failed: ${err.message}` };
		}
	},

	searchProviders: {
		items: {
			label: 'Work items',
			kind: 'card',
			async query({ api, config, query, limit }) {
				if (!config?.url || !config?.workspace || !config?.apiKey) return { results: [] };
				const trimmed = (query || '').trim();
				if (!trimmed) return { results: [] };

				const base = api.base;
				const slug = encodeURIComponent(config.workspace);
				const max = Math.min(limit || 10, 25);
				const data = await api.get(`/api/v1/workspaces/${slug}/work-items/search/`, { query: { search: trimmed, limit: max, workspace_search: 'true' } });
				let items = data?.issues || [];

				// Plane matches the number in "WEB-42" against every project's
				// item 42, so keep only the one the ID names.
				const id = ITEM_ID.exec(trimmed);
				if (id) {
					const named = (it) => String(it.sequence_id) === id[2] && it.project__identifier?.toLowerCase() === id[1].toLowerCase();
					items = items.filter(
						(it) =>
							String(it.sequence_id) !== id[2] ||
							named(it) ||
							it.name?.toLowerCase().includes(trimmed.toLowerCase())
					);
					// The item the ID names comes first, ahead of titles that mention it.
					items = [...items.filter(named), ...items.filter((it) => !named(it))];
				}

				return {
					results: items.slice(0, max).map((it) => {
						const key = `${it.project__identifier}-${it.sequence_id}`;
						return {
							id: String(it.id),
							title: it.name,
							subtitle: key,
							href: `${base}/${slug}/browse/${key}/`,
							openLabel: 'Open in Plane',
							detail: { project: it.project_id, item: it.id },
							meta: { type: 'Work item' }
						};
					})
				};
			}
		}
	},

	/** A work item's facts, description and comments; the parent and the comments cost a request each. */
	async details({ api, config, params }) {
		if (!config?.url || !config?.workspace || !config?.apiKey) return null;
		if (!UUID.test(params?.project || '') || !UUID.test(params?.item || '')) return null;
		const projects = `/api/v1/workspaces/${encodeURIComponent(config.workspace)}/projects`;
		const get = async (path) => {
			const res = await api.fetch(path, { accept: 'application/json' });
			if (!res.ok) throw new Error(res.status === 404 ? 'This work item is gone from Plane' : `Plane answered ${res.status}`);
			return await res.json();
		};
		const it = await get(`${projects}/${params.project}/work-items/${params.item}/?expand=state,assignees,labels,project,parent`);
		const project = it.project && typeof it.project === 'object' ? it.project : {};
		const [parent, comments] = await Promise.all([
			it.parent?.id
				? get(`${projects}/${it.parent.project_id || params.project}/work-items/${it.parent.id}/?expand=project`).catch(() => null)
				: null,
			commentsOf(get, `${projects}/${params.project}`, params.item).catch(() => [])
		]);
		const priority = PRIORITY[it.priority];
		const due = dueOf(it.target_date);
		const rows = [
			project.name && { label: 'Project', value: project.identifier ? `${project.name} (${project.identifier})` : project.name },
			it.state?.name && { label: 'State', value: it.state.name, color: safeColor(it.state.color) },
			priority && { label: 'Priority', value: priority.label, color: priority.color },
			it.assignees?.length && { label: 'Assignees', chips: it.assignees.map((a) => ({ text: personName(a), initials: initialsOf(personName(a)) })) },
			it.labels?.length && { label: 'Labels', chips: it.labels.map((l) => ({ text: l.name, color: safeColor(l.color) })) },
			due && { label: 'Due', value: due.text, title: due.title, warn: due.warn },
			parent && { label: 'Parent', value: [itemKey(parent), parent.name].filter(Boolean).join(' · ') }
		].filter(Boolean);
		return {
			title: it.name || 'Untitled',
			facts: [project.identifier && it.sequence_id ? `${project.identifier}-${it.sequence_id}` : '', it.updated_at && { label: 'Updated', at: it.updated_at }].filter(Boolean),
			fields: rows,
			html: hasText(it.description_html) ? it.description_html : '',
			comments
		};
	}
});

function itemKey(it) {
	const id = it?.project?.identifier || it?.project__identifier;
	return id && it.sequence_id ? `${id}-${it.sequence_id}` : '';
}

// A work item's comments, newest first. The author comes expanded where
// Plane allows it, else by id from the project's members.
async function commentsOf(get, project, item) {
	const data = await get(`${project}/work-items/${item}/comments/?expand=actor&per_page=50`);
	const list = (data?.results || []).filter((c) => hasText(c.comment_html));
	if (!list.length) return [];
	const members = list.some((c) => typeof c.actor === 'string') ? await get(`${project}/members/`).catch(() => []) : [];
	const byId = new Map((Array.isArray(members) ? members : members?.results || []).map((m) => [m.id, m]));
	return list
		.sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
		.map((c) => {
			const who = typeof c.actor === 'object' && c.actor ? c.actor : byId.get(c.actor) || c.actor_detail || {};
			return { author: personName(who), at: c.created_at, html: c.comment_html };
		});
}

function personName(a) {
	return [a.first_name, a.last_name].filter(Boolean).join(' ') || a.display_name || 'Someone';
}

function initialsOf(name) {
	return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
}

// Plane's colours are hex; anything else isn't put in a style attribute.
function safeColor(c) {
	return /^#[0-9a-f]{3,8}$/i.test(c || '') ? c : null;
}

// "<p></p>" is Plane's empty description.
function hasText(html) {
	return !!html && html.replace(/<[^>]*>/g, '').trim().length > 0;
}

// A due date in words with the full date on hover, red when it's past or
// within a day.
function dueOf(date) {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return null;
	const d = new Date(`${date}T00:00:00`);
	const today = new Date();
	today.setHours(0, 0, 0, 0);
	const days = Math.round((d - today) / DAY_MS);
	return { text: dueWords(days), title: d.toLocaleDateString('en', { dateStyle: 'full' }), warn: days <= 1 };
}

// How far off a due date is, in words: "Tomorrow", "In 5 days", "3 days ago",
// then weeks and months once it's further out.
const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
function dueWords(days) {
	const a = Math.abs(days);
	const s = a < 14 ? relative.format(days, 'day')
		: a < 60 ? relative.format(Math.round(days / 7), 'week')
		: a < 730 ? relative.format(Math.round(days / 30), 'month')
		: relative.format(Math.round(days / 365), 'year');
	return s[0].toUpperCase() + s.slice(1);
}
