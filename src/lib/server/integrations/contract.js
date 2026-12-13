// Checks an integration against the contract in _types.js when Holm starts,
// and readies it: a `test` object becomes the standard connection test,
// every call's context gets `api` and `proxyUrl` from the toolkit, and a
// search result without `meta.kind` gets its section's `kind`. A file
// that fails the check is skipped with a log line; the rest of Holm runs.

import { kit, apiFor, proxyUrlFor, connectionTest } from './kit.js';
import { RESULT_TYPES, SEARCH_OPTIONS } from '../../integrations/resultTypes.js';

/** The contract version this Holm speaks. An integration sets `contract` to it. */
export const CONTRACT = 1;

/** The keys an integration may set, and nothing else (the `Integration` type in _types.js). */
export const INTEGRATION_KEYS = [
	'contract', 'id', 'name', 'icon', 'shortcut', 'description', 'auth', 'baseUrl', 'configSchema', 'test',
	'signIn', 'signOut', 'linked', 'actions', 'details', 'queue',
	'prepareConfig', 'searchProviders', 'proxy', 'widgets', 'shared', 'multiAccount', 'widgetsOnConnect',
	'reminders', 'upcoming'
];

// The keys each object inside an integration may set (its type in _types.js).
export const OBJECT_KEYS = {
	field: ['key', 'type', 'label', 'required', 'placeholder', 'help', 'helpUrl', 'fromOperatorDefault', 'options', 'default', 'advanced', 'hidden', 'trim', 'link'],
	helpUrl: ['path', 'label'],
	option: ['value', 'label', 'hex'],
	test: ['path', 'method', 'body', 'check', 'rejected', 'ok'],
	signIn: ['label', 'help', 'start', 'poll'],
	actions: ['run'],
	proxy: ['fetch', 'cacheControl', 'stream', 'download'],
	widgets: ['label', 'description']
};

const FIELD_TYPES = ['url', 'text', 'secret', 'color'];
const ID = /^[a-z][a-z0-9-]{0,31}$/;

// Hooks Holm calls with a context, by where they sit on the integration.
const HOOKS = ['test', 'details', 'queue', 'signOut', 'reminders', 'upcoming'];
const HOOK_MAPS = { searchProviders: 'query', actions: 'run', proxy: 'fetch' };

/**
 * Turns a module's default export (the integration, or a function of the
 * toolkit that returns it) into a checked, ready integration. Throws with
 * the reason when it doesn't fit the contract.
 */
export function prepare(exported) {
	const adapter = typeof exported === 'function' ? exported(kit) : exported;
	check(adapter);
	const ready = { ...adapter };
	// Left out, the icon is the Dashboard Icons entry named like the id; `null` means none.
	if (ready.icon === undefined) ready.icon = `di:${adapter.id}`;
	if (typeof adapter.test === 'object') ready.test = connectionTest(adapter, adapter.test);
	const wrap = (fn) => (ctx) => {
		const full = { ...ctx };
		full.api = apiFor(adapter, full);
		full.proxyUrl = proxyUrlFor(adapter);
		return fn(full);
	};
	for (const name of HOOKS) if (ready[name]) ready[name] = wrap(ready[name]);
	if (ready.signIn) ready.signIn = { ...ready.signIn, start: wrap(ready.signIn.start), poll: wrap(ready.signIn.poll) };
	if (ready.linked) {
		const { connect, via } = ready.linked;
		ready.linked = { ...ready.linked, ...(connect && { connect: wrap(connect) }), ...(via && { via: wrap(via) }) };
	}
	for (const [map, fn] of Object.entries(HOOK_MAPS)) {
		if (!ready[map]) continue;
		ready[map] = Object.fromEntries(Object.entries(ready[map]).map(([key, entry]) => [key, { ...entry, [fn]: wrap(entry[fn]) }]));
	}
	// A result without `meta.kind` takes its section's.
	for (const p of Object.values(ready.searchProviders || {})) {
		if (!p.kind) continue;
		const query = p.query;
		p.query = async (ctx) => {
			const out = await query(ctx);
			if (!Array.isArray(out?.results)) return out;
			return { ...out, results: out.results.map((r) => (r?.meta?.kind ? r : { ...r, meta: { ...r?.meta, kind: p.kind } })) };
		};
	}
	return ready;
}

function check(a) {
	const fail = (why) => {
		throw new Error(why);
	};
	const only = (obj, list, where) => {
		const extra = Object.keys(obj || {}).filter((k) => !OBJECT_KEYS[list].includes(k));
		if (extra.length) fail(`${where} sets ${extra.join(', ')}, which is not one of ${OBJECT_KEYS[list].join(', ')}`);
	};
	if (!a || typeof a !== 'object') fail('does not export an integration');
	const unknown = Object.keys(a).filter((k) => !INTEGRATION_KEYS.includes(k));
	if (unknown.length) fail(`sets ${unknown.join(', ')}, which is not part of the contract`);
	if (a.contract !== CONTRACT) fail(`is written for contract ${a.contract ?? '(none)'}, this Holm speaks ${CONTRACT}`);
	if (!ID.test(a.id || '')) fail('needs an `id` of lowercase letters, digits and dashes');
	for (const key of ['name', 'description']) if (typeof a[key] !== 'string' || !a[key]) fail(`needs a \`${key}\``);
	if (a.auth != null && typeof a.auth !== 'function') fail('`auth` must come from the toolkit (`auth.bearer(...)` …)');
	if (!Array.isArray(a.configSchema)) fail('needs a `configSchema` list');
	for (const f of a.configSchema) {
		if (!f?.key || !f.label || !FIELD_TYPES.includes(f.type)) fail(`field ${f?.key || '?'} needs a key, a label and a type of ${FIELD_TYPES.join(', ')}`);
		only(f, 'field', `field ${f.key}`);
		if (f.helpUrl != null) only(f.helpUrl, 'helpUrl', `field ${f.key} helpUrl`);
		for (const o of f.options || []) only(o, 'option', `field ${f.key} option ${o?.value || '?'}`);
	}
	const test = a.test;
	if (typeof test !== 'function' && !(test && typeof test === 'object' && typeof test.path === 'string')) {
		fail('needs a `test`: a function, or `{ path, ok }` for the standard one');
	}
	if (typeof test === 'object') only(test, 'test', '`test`');
	for (const [key, p] of Object.entries(a.searchProviders || {})) {
		const extra = Object.keys(p || {}).filter((k) => !SEARCH_OPTIONS.includes(k));
		if (extra.length) fail(`search section ${key} sets ${extra.join(', ')}, which is not a search option`);
		if (typeof p.label !== 'string' || typeof p.query !== 'function') fail(`search section ${key} needs a label and a query`);
		if (p.kind && !RESULT_TYPES[p.kind]) fail(`search section ${key} has kind ${p.kind}, which is not a result type`);
		if (p.only != null && p.only !== 'scoped' && p.only !== 'plain') fail(`search section ${key} has only ${p.only}, which is not scoped or plain`);
		if (p.shelf && p.shelf !== 'video') fail(`search section ${key} has shelf ${p.shelf}`);
	}
	for (const [map, fn] of Object.entries(HOOK_MAPS)) {
		for (const [key, entry] of Object.entries(a[map] || {})) {
			if (typeof entry?.[fn] !== 'function') fail(`${map}.${key} needs a ${fn} function`);
			if (OBJECT_KEYS[map]) only(entry, map, `${map}.${key}`);
		}
	}
	for (const name of HOOKS.slice(1)) if (a[name] != null && typeof a[name] !== 'function') fail(`\`${name}\` must be a function`);
	if (a.signIn && (typeof a.signIn.start !== 'function' || typeof a.signIn.poll !== 'function')) fail('`signIn` needs start and poll');
	if (a.signIn) only(a.signIn, 'signIn', '`signIn`');
	for (const [key, w] of Object.entries(a.widgets || {})) only(w, 'widgets', `widgets.${key}`);
	if (a.linked != null) {
		const l = a.linked;
		if (!Array.isArray(l.to) || !l.to.length) fail('`linked` needs a `to` list of integration ids');
		const extra = Object.keys(l).filter((k) => !['to', 'connect', 'via'].includes(k));
		if (extra.length) fail(`\`linked\` sets ${extra.join(', ')}, which is not to, connect or via`);
		for (const k of ['connect', 'via']) if (l[k] != null && typeof l[k] !== 'function') fail(`\`linked.${k}\` must be a function`);
	}
}
