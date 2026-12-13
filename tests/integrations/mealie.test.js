// Unit tests for src/lib/server/integrations/mealie.js: a result opens in
// place, and a recipe's details carry its photo, ingredients and steps with
// Mealie's section titles.
// Run: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';

import mealieModule from '../../src/lib/server/integrations/mealie.js';
import { prepare } from '../../src/lib/server/integrations/contract.js';

const mealie = prepare(mealieModule);

const ID = '29a8037e-e2b5-4dbd-81ed-fd1d15395a9b';
const recipe = {
	id: ID,
	slug: 'paneer-butter-masala',
	name: 'Paneer butter masala',
	description: 'Rich and mild',
	image: 'v68z',
	totalTime: '45 min',
	prepTime: '15 min',
	performTime: '30 min',
	recipeServings: 4,
	orgURL: 'https://www.vegrecipes.example.com/paneer',
	rating: 4.5,
	recipeCategory: [{ name: 'Dinner' }],
	tags: [{ name: 'Indian' }, { name: 'Butter masala' }],
	recipeIngredient: [
		{ title: 'Gravy', display: '1½ tbsp butter' },
		{ title: null, display: '1 onion, sliced' },
		{ title: 'To finish', display: '', note: '250 g paneer, cubed' }
	],
	recipeInstructions: [
		{ title: 'Gravy', summary: '', text: 'Melt the butter.' },
		{ title: '', summary: 'Simmer', text: 'Add the tomatoes.' }
	]
};

function fakeMealie() {
	const calls = [];
	const fetch = async (url) => {
		const u = new URL(url);
		calls.push(u.pathname);
		const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
		if (u.pathname === '/api/recipes') return json({ items: [recipe] });
		if (u.pathname === '/api/users/self') return json({ groupSlug: 'home' });
		if (u.pathname === `/api/recipes/${ID}`) return json(recipe);
		return new Response('', { status: 404 });
	};
	return { fetch, calls };
}

const config = { url: 'https://mealie.example.com/', apiKey: 'k' };

test('a result opens in place by its id', async () => {
	const { fetch } = fakeMealie();
	const { results } = await mealie.searchProviders.recipes.query({ config, query: 'paneer', limit: 10, fetch });
	assert.deepEqual(results[0].detail, { id: ID });
	assert.equal(results[0].openLabel, 'Open in Mealie');
	assert.equal(results[0].href, 'https://mealie.example.com/g/home/r/paneer-butter-masala');
});

test('details: photo, source, rating, times, chips, and ingredients with their amounts and steps with their sections', async () => {
	const { fetch, calls } = fakeMealie();
	const d = await mealie.details({ config, params: { id: ID }, fetch });
	assert.equal(calls.at(-1), `/api/recipes/${ID}`);
	assert.equal(d.title, 'Paneer butter masala');
	assert.match(d.photo, /\/proxy\/photo\//);
	assert.deepEqual(d.facts, [{ text: 'From vegrecipes.example.com', href: 'https://www.vegrecipes.example.com/paneer' }, { rating: 4.5, outOf: 5 }]);
	assert.deepEqual(d.stats, [{ label: 'Total', value: '45 min' }, { label: 'Prep', value: '15 min' }, { label: 'Cook', value: '30 min' }]);
	// "Butter masala" is in the title already.
	assert.deepEqual(d.chips, ['Dinner', 'Indian']);
	assert.deepEqual(d.recipe, {
		servings: 4,
		ingredients: [{ section: 'Gravy' }, { qty: '1 1/2 tbsp', text: 'butter' }, { qty: '1', text: 'onion, sliced' }, { section: 'To finish' }, { qty: '250 g', text: 'paneer, cubed' }],
		steps: [{ section: 'Gravy' }, { title: '', text: 'Melt the butter.' }, { title: 'Simmer', text: 'Add the tomatoes.' }]
	});
});

test('details: what a recipe makes when it has no servings, and a bad id', async () => {
	const { fetch } = fakeMealie();
	Object.assign(recipe, { recipeServings: 0, recipeYieldQuantity: 6, recipeYield: 'cups', orgURL: 'javascript:alert(1)' });
	const d = await mealie.details({ config, params: { id: ID }, fetch });
	assert.equal(d.recipe.makes, '6 cups');
	assert.deepEqual(d.stats.map((s) => s.label), ['Total', 'Prep', 'Cook']);
	assert.deepEqual(d.facts, [{ rating: 4.5, outOf: 5 }]);

	assert.equal(await mealie.details({ config, params: { id: '../users' }, fetch }), null);
});
