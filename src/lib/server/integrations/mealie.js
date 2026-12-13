// Mealie integration.
//
// Surfaces:
//   - searchProviders.recipes — searches recipes by name, description and
//     ingredients
//   - details — a recipe in full: its photo, ingredients and steps
//
// Auth is a per-user API token sent as a bearer token.

const ITEM_ID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;

/** @type {import('./_types.js').IntegrationFile} */
export default ({ auth, fields, image }) => ({
	contract: 1,
	id: 'mealie',
	name: 'Mealie',
	shortcut: 'r',
	description: 'Recipe manager — search your recipes',
	auth: auth.bearer('apiKey'),

	configSchema: [
		fields.url('Mealie'),
		fields.secret('apiKey', 'API Token', {
			help: '1. Click your **profile** → **API Tokens**\n2. Name a token and click **Generate**\n3. Copy the token — it is shown once',
			helpUrl: { path: '/user/profile/api-tokens', label: 'Open Mealie API tokens' }
		})
	],

	test: {
		path: '/api/users/self',
		rejected: 'API token rejected — check that it is valid',
		ok: (me) => `Signed in as ${me?.username || 'Mealie user'}`
	},

	searchProviders: {
		recipes: {
			label: 'Recipes',
			kind: 'recipe',
			async query({ api, proxyUrl, query, limit }) {
				const trimmed = (query || '').trim();
				if (!trimmed) return { results: [] };
				// Recipe links carry the user's group slug, which only /users/self has.
				const [data, me] = await Promise.all([
					api.get('/api/recipes', { query: { search: trimmed, page: 1, perPage: Math.min(limit || 10, 25) } }),
					api.get('/api/users/self').catch(() => null)
				]);
				const group = encodeURIComponent(me?.groupSlug || 'home');
				const items = (data?.items || []).filter((r) => r?.slug);
				return {
					results: items.map((recipe) => ({
						id: String(recipe.id || recipe.slug),
						title: recipe.name || 'Untitled',
						subtitle: clip(recipe.description || '', 120),
						thumbnail: recipe.image && ITEM_ID.test(recipe.id || '') ? proxyUrl('image', recipe.id) : undefined,
						href: `${api.base}/g/${group}/r/${encodeURIComponent(recipe.slug)}`,
						openLabel: 'Open in Mealie',
						detail: ITEM_ID.test(recipe.id || '') ? { id: recipe.id } : undefined
					})),
					more: `${api.base}/g/${group}?${new URLSearchParams({ search: trimmed })}`
				};
			}
		}
	},

	/**
	 * A recipe in full: the photo beside its source, rating and times, then
	 * the ingredients and steps, each with Mealie's section titles.
	 */
	async details({ api, proxyUrl, params }) {
		if (!ITEM_ID.test(params?.id || '')) return null;
		const recipe = await api.get(`/api/recipes/${params.id}`);
		const title = recipe.name || 'Untitled';
		return {
			title,
			photo: recipe.image ? proxyUrl('photo', params.id) : undefined,
			facts: [sourceOf(recipe.orgURL), recipe.rating && { rating: recipe.rating, outOf: 5 }].filter(Boolean),
			stats: [
				{ label: 'Total', value: recipe.totalTime || '' },
				{ label: 'Prep', value: recipe.prepTime || '' },
				{ label: 'Cook', value: recipe.performTime || recipe.cookTime || '' }
			].filter((s) => s.value),
			// A tag the title already says ("Palak Paneer" on Palak Paneer) is left out.
			chips: [...(recipe.recipeCategory || []), ...(recipe.tags || [])].map((t) => t?.name)
				.filter((name) => name && !title.toLowerCase().includes(name.toLowerCase())),
			recipe: {
				servings: recipe.recipeServings > 0 ? recipe.recipeServings : undefined,
				...makesOf(recipe),
				ingredients: (recipe.recipeIngredient || []).flatMap((ing) => {
					const text = plainFractions(tidyBrackets(ing.display || ing.note || ing.originalText || ''));
					return [ing.title && { section: ing.title }, text && amountOf(text)].filter(Boolean);
				}),
				// Mealie's step title starts a section; its summary leads the step.
				steps: (recipe.recipeInstructions || []).flatMap((step) => [
					step.title && { section: step.title },
					step.text && { title: step.summary || '', text: plainFractions(step.text) }
				]).filter(Boolean)
			}
		};
	},

	proxy: {
		image: image({
			match: ITEM_ID,
			path: (id) => `/api/media/recipes/${id}/images/min-original.webp`,
			cacheControl: 'private, max-age=86400'
		}),
		// The detail view's photo, at full size.
		photo: image({
			match: ITEM_ID,
			path: (id) => `/api/media/recipes/${id}/images/original.webp`,
			cacheControl: 'private, max-age=86400'
		})
	}
});

// "From vegrecipes.example.com", linking to the page, for a recipe imported from the web.
function sourceOf(url) {
	try {
		const u = new URL(url);
		return /^https?:$/.test(u.protocol) ? { text: `From ${u.host.replace(/^www\./, '')}`, href: u.href } : '';
	} catch {
		return '';
	}
}

// What it makes ("6 cups") when it isn't counted in servings, for the
// ingredients heading, as servings are.
function makesOf(recipe) {
	if (recipe.recipeServings > 0) return {};
	const makes = [recipe.recipeYieldQuantity > 0 ? recipe.recipeYieldQuantity : '', recipe.recipeYield || ''].join(' ').trim();
	return makes ? { makes } : {};
}

// A description cut to its first `max` characters ends in "…", so the cut
// shows where the row doesn't make its own.
function clip(text, max) {
	return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

// Mealie wraps a note that already has its own brackets in another pair:
// "paneer ( (Indian cottage cheese))" reads "paneer (Indian cottage cheese)".
function tidyBrackets(text) {
	let out = text.replace(/\(\s+/g, '(').replace(/\s+\)/g, ')');
	for (let last; last !== out; ) {
		last = out;
		out = out.replace(/\(\(([^()]*)\)\)/g, '($1)');
	}
	return out;
}

// The mono font draws ¼, ½ and ¾ too small to read, in the ingredients and
// the steps alike: "1¼ cups" reads "1 1/4 cups".
const FRACTIONS = { '¼': '1/4', '½': '1/2', '¾': '3/4', '⅓': '1/3', '⅔': '2/3', '⅕': '1/5', '⅙': '1/6', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8' };
function plainFractions(text) {
	return text.replace(/(\d?)([¼½¾⅓⅔⅕⅙⅛⅜⅝⅞])/g, (_, whole, f) => `${whole ? `${whole} ` : ''}${FRACTIONS[f]}`).replace(/(\d)⁄(\d)/g, '$1/$2');
}

// The amount an ingredient leads with, set apart so it can be scanned for:
// "3 1/2 to 4 cups (100 grams) palak" → "3 1/2 to 4 cups" and the rest.
const NUMBER = String.raw`\d+(?:[.,]\d+)?(?: \d+/\d+)?|\d+/\d+`;
const UNITS = 'cups?|tablespoons?|tbsps?|tbs|teaspoons?|tsps?|grams?|gms?|g|kgs?|kilograms?|ml|millilit(?:er|re)s?|l|lit(?:er|re)s?|oz|ounces?|lbs?|pounds?|pinch(?:es)?|dash(?:es)?|cloves?|sticks?|cans?|slices?|sprigs?|bunch(?:es)?|handfuls?|inch(?:es)?';
const AMOUNT = new RegExp(String.raw`^((?:${NUMBER})(?:\s*(?:-|–|to)\s*(?:${NUMBER}))?(?:\s+(?:${UNITS})\b\.?)?)\s+(.+)$`, 'i');
function amountOf(text) {
	const m = AMOUNT.exec(text);
	return m ? { qty: m[1], text: m[2] } : { text };
}
