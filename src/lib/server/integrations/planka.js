import { getIntegrationsConfig } from '../config.js';
import { textHtml } from './forge.js';

// Planka integration.
//
// Surfaces:
//   - searchProviders.cards — searches cards by name across all accessible boards
//   - details — a card's board, list, people, labels, due date, task lists
//               and comments
//
// Each user connects with their own Planka API key. Planka only lets admins
// create keys, so a Planka admin makes one for each user.
// `groups:` on the Planka app hides its tile; this integration takes its own
// (`integrations.planka.groups`).
//
// Planka has no search API, so we fetch all cards from all boards and
// filter by name locally. Card counts are typically small (<500).

// Planka's ids (a card's, a board's) are 64-bit numbers, sent as strings.
const CARD_ID = /^\d{1,20}$/;
const COMMENTS = 30;

// Planka names its label colours; these are the swatches its web app paints
// them with (client/src/styles.module.scss).
const LABEL_COLORS = {
	'muddy-grey': '#69655a', 'autumn-leafs': '#c9b037', 'morning-sky': '#52b9d5', 'antique-blue': '#6c99bb', 'egg-yellow': '#f9c423',
	'desert-sand': '#fad371', 'dark-granite': '#8b8680', 'fresh-salad': '#ced85e', 'lagoon-blue': '#109dc0', 'midnight-blue': '#0a63a0',
	'light-orange': '#fdae5f', 'pumpkin-orange': '#ed9223', 'light-concrete': '#afb0a4', 'sunny-grass': '#beca02', 'navy-blue': '#1d7299',
	'lilac-eyes': '#406cbd', 'apricot-red': '#fc736c', 'orange-peel': '#de692f', 'bright-moss': '#96b352', 'deep-ocean': '#004c70',
	'summer-sky': '#5d9cec', 'berry-red': '#e83855', 'light-cocoa': '#a85540', 'grey-stone': '#aab2bd', 'tank-green': '#8aa177',
	'coral-green': '#2b6a6c', 'sugar-plum': '#7e86c7', 'pink-tulip': '#e34f7c', 'shady-rust': '#87564a', 'wet-rock': '#83949b',
	'wet-moss': '#4a8753', 'turquoise-sea': '#00858a', 'lavender-fields': '#b287bd', 'piggy-red': '#f97394', 'light-mud': '#c7a57a',
	'gun-metal': '#4f6573', 'modern-green': '#77ce87', 'french-coast': '#00b4b1', 'sweet-lilac': '#975298', 'red-burgundy': '#ad5f7d'
};

// Simple TTL cache: key → { cards, expiresAt }
const cardCache = new Map();
const DEFAULT_CACHE_TTL_MS = 5 * 60_000; // 5 minutes

function getCacheTtl() {
	const ttl = (getIntegrationsConfig() || {}).planka?.cache_ttl;
	if (typeof ttl === 'number' && ttl > 0) return ttl * 1000;
	return DEFAULT_CACHE_TTL_MS;
}

function getCachedCards(cacheKey) {
	const entry = cardCache.get(cacheKey);
	if (entry && Date.now() < entry.expiresAt) return entry.cards;
	return null;
}

function setCachedCards(cacheKey, cards) {
	cardCache.set(cacheKey, { cards, expiresAt: Date.now() + getCacheTtl() });
}

// One crawl per cacheKey at a time: keystrokes arriving while the cache is
// cold join the crawl already running instead of each starting their own.
const inFlight = new Map();

function loadCards(cacheKey, api) {
	let pending = inFlight.get(cacheKey);
	if (!pending) {
		pending = fetchAllCards(api)
			.then((cards) => {
				setCachedCards(cacheKey, cards);
				return cards;
			})
			.finally(() => inFlight.delete(cacheKey));
		inFlight.set(cacheKey, pending);
	}
	return pending;
}

/** @type {import('./_types.js').IntegrationFile} */
export default ({ auth, fields }) => ({
	contract: 1,
	id: 'planka',
	name: 'Planka',
	shortcut: 'p',
	description: 'Kanban boards with card search',
	auth: auth.header('X-Api-Key', 'apiKey'),

	configSchema: [
		fields.url('Planka'),
		fields.apiKey({ help: 'Ask your administrator to create an API key for you in Planka settings.' })
	],

	test: {
		path: '/api/projects',
		rejected: 'API key rejected — contact your administrator',
		ok: (data) => {
			const projects = data?.items || [];
			return `Connected — ${projects.length} project${projects.length !== 1 ? 's' : ''} accessible`;
		}
	},

	searchProviders: {
		cards: {
			label: 'Cards',
			kind: 'card',
			async query({ api, config, query, limit }) {
				const trimmed = (query || '').trim().toLowerCase();
				if (!trimmed) return { results: [] };

				const base = api.base;
				const cacheKey = `${config.url}:${config.apiKey}`;

				const allCards = getCachedCards(cacheKey) || (await loadCards(cacheKey, api));

				// Filter by name, exclude closed cards
				const matches = allCards
					.filter((c) => !c.isClosed && c.name.toLowerCase().includes(trimmed))
					.slice(0, Math.min(limit || 10, 25));

				return {
					results: matches.map((card) => {
						const parts = [card.boardName, card.listName].filter(Boolean).join(' › ');
						const extras = [];
						if (card.dueDate) {
							const d = new Date(card.dueDate);
							extras.push(`Due ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`);
						}
						if (card.commentsTotal > 0) {
							extras.push(`${card.commentsTotal} comment${card.commentsTotal !== 1 ? 's' : ''}`);
						}
						const subtitle = extras.length ? `${parts}  ·  ${extras.join(' · ')}` : parts;
						return {
							id: String(card.id),
							title: card.name,
							subtitle,
							href: `${base}/cards/${card.id}`,
							tags: card.labelNames || [],
							openLabel: 'Open in Planka',
							...(CARD_ID.test(String(card.id)) ? { detail: { id: String(card.id) } } : {})
						};
					})
				};
			}
		}
	},

	/**
	 * A card (`{ id }`): the card brings its people, labels and task lists by
	 * id, its board their names and the list's, and the comments come last
	 * first.
	 */
	async details({ api, params }) {
		if (!CARD_ID.test(params?.id || '')) return null;
		const card = await api.get(`/api/cards/${params.id}`);
		const c = card?.item;
		if (!c?.id) return null;
		const [board, comments] = await Promise.all([
			CARD_ID.test(String(c.boardId)) ? api.get(`/api/boards/${c.boardId}`).catch(() => null) : null,
			api.get(`/api/cards/${params.id}/comments`).catch(() => null)
		]);
		const inc = card.included || {};
		const users = new Map([...(board?.included?.users || []), ...(inc.users || []), ...(comments?.included?.users || [])].map((u) => [u.id, u]));
		const labels = new Map((board?.included?.labels || []).map((l) => [l.id, l]));
		const list = (board?.included?.lists || []).find((l) => l.id === c.listId);
		const project = board?.included?.projects?.[0];
		const person = (id) => nameOf(users.get(id));
		const members = (inc.cardMemberships || []).map((m) => person(m.userId)).filter(Boolean).map((text) => ({ text, initials: initialsOf(text) }));
		const cardLabels = (inc.cardLabels || []).map((cl) => labels.get(cl.labelId)).filter((l) => l?.name).map((l) => ({ text: l.name, color: LABEL_COLORS[l.color] || null }));
		const tasks = inc.tasks || [];
		const done = tasks.filter((t) => t.isCompleted).length;
		const due = c.dueDate ? new Date(c.dueDate) : null;
		const overdue = due && !c.isDueCompleted && due < new Date();
		return {
			title: c.name || 'Untitled',
			facts: [c.updatedAt || c.createdAt ? { label: 'Updated', at: c.updatedAt || c.createdAt } : ''].filter(Boolean),
			fields: [
				board?.item?.name && { label: 'Board', value: board.item.name, ...(project?.name ? { note: project.name } : {}) },
				list?.name && { label: 'List', value: list.name },
				members.length && { label: 'Members', chips: members },
				cardLabels.length && { label: 'Labels', chips: cardLabels },
				due && { label: 'Due', at: c.dueDate, ...(c.isDueCompleted ? { note: 'Done' } : {}), ...(overdue ? { warn: true } : {}) },
				tasks.length && { label: 'Tasks', value: `${done} of ${tasks.length} done` },
				person(c.creatorUserId) && { label: 'Created by', value: person(c.creatorUserId) }
			].filter(Boolean),
			markdown: [(c.description || '').trim(), ...taskListsMarkdown(inc.taskLists || [], tasks)].filter(Boolean).join('\n\n') || undefined,
			comments: (comments?.items || [])
				.filter((m) => m?.text?.trim())
				.slice(0, COMMENTS)
				.map((m) => ({ author: person(m.userId) || 'Someone', at: m.createdAt, html: textHtml(m.text) }))
		};
	}
});

// Each task list as a heading and its tasks as read-only boxes, in Planka's order.
function taskListsMarkdown(taskLists, tasks) {
	const byPosition = (a, b) => (a.position ?? 0) - (b.position ?? 0);
	const line = (s) => String(s || '').replace(/[\r\n]+/g, ' ').trim();
	return [...taskLists].sort(byPosition).map((tl) => {
		const items = tasks.filter((t) => t.taskListId === tl.id).sort(byPosition).map((t) => `- [${t.isCompleted ? 'x' : ' '}] ${line(t.name)}`);
		return items.length ? [`**${line(tl.name) || 'Tasks'}**`, '', ...items].join('\n') : '';
	});
}

function nameOf(u) {
	return u?.name || u?.username || '';
}

function initialsOf(name) {
	return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
}

async function fetchAllCards(api) {
	const projects = (await api.get('/api/projects'))?.items || [];

	const projFetches = projects.map(async (proj) => {
		const res = await api.fetch(`/api/projects/${proj.id}`, { accept: 'application/json' });
		if (!res.ok) return [];
		const data = await res.json();
		return (data?.included?.boards || []).map((b) => ({ ...b, projectName: proj.name }));
	});
	const allBoards = (await Promise.all(projFetches)).flat();

	const boardFetches = allBoards.map(async (board) => {
		const res = await api.fetch(`/api/boards/${board.id}`, { accept: 'application/json' });
		if (!res.ok) return [];
		const data = await res.json();
		const cards = data?.included?.cards || [];
		const lists = data?.included?.lists || [];
		const labels = data?.included?.labels || [];
		const cardLabels = data?.included?.cardLabels || [];
		const listMap = new Map(lists.map((l) => [l.id, l]));
		const labelMap = new Map(labels.map((l) => [l.id, l.name]));
		const cardLabelsMap = new Map();
		for (const cl of cardLabels) {
			const name = labelMap.get(cl.labelId);
			if (!name) continue;
			const arr = cardLabelsMap.get(cl.cardId) || [];
			arr.push(name);
			cardLabelsMap.set(cl.cardId, arr);
		}
		return cards
			.filter((c) => listMap.get(c.listId)?.type === 'active')
			.map((c) => ({
				...c,
				boardName: board.name,
				listName: listMap.get(c.listId)?.name || null,
				labelNames: cardLabelsMap.get(c.id) || []
			}));
	});

	return (await Promise.all(boardFetches)).flat();
}
