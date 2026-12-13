// Integration registry.
//
// The built-in integrations are imported here; the operator's own are loaded
// from `integrations_dir` at start (loadIntegrationsFolder). Each is checked
// against the contract (contract.js) and skipped with a log line if it
// doesn't fit. `getRegistry(user)` returns only the ones the operator enabled in
// config.yml — an integration that isn't listed (or is listed with
// enabled: false) is invisible to users entirely. This is the operator gate.
// `groups:` on an integration narrows it to users in one of those groups,
// as on an app; without a user (or with auth off) one with groups is hidden.
//
// To add a built-in integration: a new file in this directory, imported
// here and pushed onto BUILT_IN. Done.

import { readdirSync } from 'fs';
import { join } from 'path';
import { pathToFileURL } from 'url';
import { getIntegrationsConfig, getAppsConfig, getIntegrationsDir } from '../config.js';
import { prepare } from './contract.js';
import { inGroups } from '../appAccess.js';
import immich from './immich.js';
import paperless from './paperless.js';
import papra from './papra.js';
import nextcloud from './nextcloud.js';
import planka from './planka.js';
import karakeep from './karakeep.js';
import linkwarden from './linkwarden.js';
import jellyfin from './jellyfin.js';
import plex from './plex.js';
import navidrome from './navidrome.js';
import audiobookshelf from './audiobookshelf.js';
import mealie from './mealie.js';
import seerr from './seerr.js';
import caldav from './caldav.js';
import miniflux from './miniflux.js';
import komga from './komga.js';
import kavita from './kavita.js';
import thingport from './thingport.js';
import invidious from './invidious.js';
import memos from './memos.js';
import plane from './plane.js';
import github from './github.js';
import gitea from './gitea.js';
import vikunja from './vikunja.js';

const BUILT_IN = [immich, paperless, nextcloud, planka, karakeep, linkwarden, jellyfin, plex, navidrome, audiobookshelf, mealie, seerr, caldav, miniflux, komga, kavita, papra, thingport, invidious, memos, plane, github, gitea, vikunja];

// Each one checked against the contract; one that fails is skipped, not fatal.
const KNOWN_ADAPTERS = BUILT_IN.flatMap((exported, i) => {
	try {
		return [prepare(exported)];
	} catch (err) {
		console.error(`[integrations] skipped built-in ${exported?.id || `#${i}`}: ${err.message}`);
		return [];
	}
});
const BY_ID = new Map(KNOWN_ADAPTERS.map((a) => [a.id, a]));

/**
 * Loads each .js file in the operator's `integrations_dir`, once, at start.
 * A file is checked like a built-in and gets the same toolkit. It may only
 * add an integration: one whose id is taken is skipped, as is one that
 * fails to load. Its code runs inside Holm, with access to every user's
 * stored credentials, so the folder is only ever the operator's: never an
 * upload or a URL.
 */
let folderLoaded = false;
export async function loadIntegrationsFolder() {
	const dir = getIntegrationsDir();
	if (!dir || folderLoaded) return;
	folderLoaded = true;
	let files;
	try {
		files = readdirSync(dir).filter((f) => /\.m?js$/.test(f)).sort();
	} catch (err) {
		console.error(`[integrations] can't read integrations_dir ${dir}: ${err.message}`);
		return;
	}
	for (const file of files) {
		try {
			const mod = await import(/* @vite-ignore */ pathToFileURL(join(dir, file)).href);
			const adapter = prepare(mod.default);
			if (BY_ID.has(adapter.id)) throw new Error(`uses the id ${adapter.id}, which is taken: a folder file may add an integration, never replace one`);
			adapter.custom = true;
			KNOWN_ADAPTERS.push(adapter);
			BY_ID.set(adapter.id, adapter);
			console.log(`[integrations] loaded ${adapter.id} from ${file}`);
		} catch (err) {
			console.error(`[integrations] skipped ${file}: ${err.message}`);
		}
	}
}

function resolveApp(id) {
	const apps = getAppsConfig();
	for (const app of apps) {
		if (app.id === id) return app;
	}
	return null;
}

// A shared integration (Invidious) has no per-user connection to fall back
// on, so it stays hidden until the operator sets its URL.
function isEnabled(operatorEntry, adapter) {
	if (operatorEntry == null) return false;
	if (typeof operatorEntry !== 'object') return false;
	if (adapter?.shared && !operatorEntry.default_url) return false;
	return operatorEntry.enabled !== false;
}

// Enabled, and `user` is in its groups. Nothing comes from the app with
// the same id: an integration without groups is everyone's.
function canUse(operatorEntry, adapter, user) {
	return isEnabled(operatorEntry, adapter) && inGroups(operatorEntry.groups, user);
}

/**
 * Returns the adapter metadata + per-integration operator settings of every
 * integration `user` may use. Used by the API layer to advertise what's
 * available to them.
 */
export function getRegistry(user) {
	const cfg = getIntegrationsConfig() || {};
	const out = [];
	for (const adapter of KNOWN_ADAPTERS) {
		const operatorEntry = cfg[adapter.id];
		if (!canUse(operatorEntry, adapter, user)) continue;
		const app = resolveApp(adapter.id);
		out.push({
			adapter,
			app,
			icon: app?.icon || adapter.icon || null,
			operator: operatorEntry,
			availableSurfaces: deriveAvailableSurfaces(adapter, operatorEntry)
		});
	}
	return out;
}

/**
 * Returns the adapter for a given id, OR null if it's disabled / unknown or
 * `user` isn't in its groups. Use this in API handlers to enforce the gate.
 */
export function getAdapter(id, user) {
	const cfg = getIntegrationsConfig() || {};
	const adapter = BY_ID.get(id) || null;
	return canUse(cfg[id], adapter, user) ? adapter : null;
}

/**
 * The adapter for an enabled integration, whoever asks. Only for code that
 * reads a connection someone already reached through getAdapter(id, user),
 * like the store applying the operator's URLs.
 */
export function getEnabledAdapter(id) {
	const cfg = getIntegrationsConfig() || {};
	const adapter = BY_ID.get(id) || null;
	return isEnabled(cfg[id], adapter) ? adapter : null;
}

/** Every enabled adapter, whoever asks; the same caveat as getEnabledAdapter. */
export function getEnabledAdapters() {
	const cfg = getIntegrationsConfig() || {};
	return KNOWN_ADAPTERS.filter((adapter) => isEnabled(cfg[adapter.id], adapter));
}

/**
 * Returns the operator's settings block for an integration (the value of
 * `integrations.<id>` in config.yml). Useful for `fromOperatorDefault`
 * field prefills. Not a gate: check getAdapter(id, user) first.
 */
export function getOperatorDefaults(id) {
	const cfg = getIntegrationsConfig() || {};
	const entry = cfg[id];
	return isEnabled(entry, BY_ID.get(id)) ? entry : null;
}

/**
 * Returns the list of surface keys an integration is allowed to expose,
 * intersected with what the operator enabled in config.yml.
 *
 * Order: ['search', 'widgets']  — UI renders toggles in this order.
 */
function deriveAvailableSurfaces(adapter, operatorEntry) {
	const operatorSurfaces = (operatorEntry && operatorEntry.surfaces) || {};
	const out = [];
	if (
		adapter.searchProviders &&
		Object.keys(adapter.searchProviders).length > 0 &&
		operatorSurfaces.search !== false
	) {
		out.push('search');
	}
	if (
		adapter.widgets &&
		Object.keys(adapter.widgets).length > 0 &&
		operatorSurfaces.widgets === true
	) {
		out.push('widgets');
	}
	return out;
}
