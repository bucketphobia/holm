// Integrations that sign in through another one (Seerr through Jellyfin or
// Plex). An adapter opts in with `linked.to` (the ids it can borrow a
// connection from) and `linked.connect`. Holm then connects it for the user
// without asking, and hands it the linked configs on every call so it can
// renew its own session.

import { getRegistry, getAdapter, getEnabledAdapters, getOperatorDefaults } from './index.js';
import { getConnection, upsertConnection, deleteConnection } from './store.js';

// A failed automatic connect (e.g. no Seerr account for this user) is not
// retried on every page load.
const RETRY_AFTER_MS = 10 * 60 * 1000;
const failedAt = new Map();

/**
 * Configs of the connected integrations an adapter is linked to, by id.
 * Empty unless the adapter points at the operator's own server: a user-typed
 * URL never gets to sign in with the user's Jellyfin or Plex account. One the
 * user can't use (its `groups`) counts as not connected.
 * `fresh` overrides a stored config for this call only (e.g. the Plex account
 * token from a sign-in that just finished, which is never stored).
 */
export async function linkedConfigs(user, adapter, config, fresh = {}) {
	const out = {};
	if (!matchesOperator(adapter, config)) return out;
	for (const id of adapter.linked?.to || []) {
		if (!getAdapter(id, user)) continue;
		if (fresh[id]) {
			out[id] = fresh[id];
			continue;
		}
		const conn = await getConnection(user.username, id);
		if (conn?.connected) out[id] = conn.config;
	}
	return out;
}

/**
 * The extra context adapter calls get: linked configs, and a way to save a
 * renewed config (e.g. a fresh session) without touching the user's surfaces.
 */
export async function adapterContext(user, adapter, conn, config = conn?.config) {
	if (!adapter.linked) return {};
	return {
		linked: await linkedConfigs(user, adapter, config),
		saveConfig: (config) => upsertConnection(user.username, adapter.id, { config, surfaces: conn?.surfaces || { search: true } })
	};
}

/**
 * Connects every enabled linked integration the user has no row for yet.
 * A row that exists but is empty means the user disconnected it, so it is
 * left alone, until they sign in to one of its linked integrations again
 * (`signedIn`: the id just connected), which asks for it afresh. Best
 * effort: failures are remembered and skipped for a while, except right
 * after such a sign-in. `fresh` overrides a linked config for this call.
 */
export async function autoConnect(user, fetch, { fresh = {}, signedIn = null } = {}) {
	const username = user.username;
	for (const { adapter, operator } of getRegistry(user)) {
		if (!adapter.linked?.connect) continue;
		const key = `${username}\n${adapter.id}`;
		const justLinked = !!signedIn && (adapter.linked?.to || []).includes(signedIn);
		if (!justLinked && Date.now() - (failedAt.get(key) || 0) < RETRY_AFTER_MS) continue;
		const existing = await getConnection(username, adapter.id);
		if (existing?.connected || (existing && !justLinked)) continue;

		const config = {};
		for (const field of adapter.configSchema || []) {
			if (field.fromOperatorDefault && operator?.[field.fromOperatorDefault]) {
				config[field.key] = String(operator[field.fromOperatorDefault]);
			}
		}
		if (!config.url) continue;
		const linked = await linkedConfigs(user, adapter, config, fresh);
		if (!Object.keys(linked).length) continue;

		try {
			const connected = await adapter.linked.connect({ config, linked, fetch });
			if (connected && !connected.error) {
				const surfaces = existing && Object.keys(existing.surfaces || {}).length ? existing.surfaces : { search: true };
				await upsertConnection(username, adapter.id, { config: connected, surfaces });
				failedAt.delete(key);
				continue;
			}
		} catch {
			/* fall through */
		}
		failedAt.set(key, Date.now());
	}
}

/**
 * Disconnecting a linked integration (Jellyfin) disconnects what signed in
 * through it (a Seerr with `via: 'jellyfin'`), like a link. The row goes
 * entirely, so connecting Jellyfin again brings it back. A Seerr signed in
 * on its own, with a code, stays. This goes for a Seerr outside the user's
 * groups too: it was signed in with the login they just removed.
 */
export async function disconnectLinked(user, linkedId) {
	for (const adapter of getEnabledAdapters()) {
		if (!adapter.linked?.connect || !adapter.linked.to.includes(linkedId)) continue;
		const conn = await getConnection(user.username, adapter.id);
		if (conn?.connected && conn.config?.via === linkedId) await deleteConnection(user.username, adapter.id);
	}
}

/**
 * The linked integrations that can really sign this one in, for the cards'
 * wording (Seerr on Plex: only Plex). Asks the operator's server, cached; if
 * it can't tell, all of `linked.to`.
 */
const VIA_TTL_MS = 10 * 60 * 1000;
// A Seerr that didn't answer is asked again sooner, and not on every load.
const VIA_RETRY_MS = 60 * 1000;
const viaCache = new Map();

export async function linkedVia(adapter, operator, fetch) {
	if (!adapter.linked?.via) return adapter.linked?.to || null;
	const config = {};
	for (const field of adapter.configSchema || []) {
		if (field.fromOperatorDefault && operator?.[field.fromOperatorDefault]) {
			config[field.key] = String(operator[field.fromOperatorDefault]);
		}
	}
	if (!config.url) return adapter.linked.to;
	const hit = viaCache.get(adapter.id);
	if (hit && hit.url === config.url && hit.at > Date.now() - hit.ttl) return hit.ids;
	let ids = null;
	try {
		ids = await adapter.linked.via({ config, fetch });
	} catch {
		/* unreachable: keep the general wording */
	}
	const known = Array.isArray(ids);
	if (!known) ids = adapter.linked.to;
	viaCache.set(adapter.id, { url: config.url, at: Date.now(), ids, ttl: known ? VIA_TTL_MS : VIA_RETRY_MS });
	return ids;
}

// True when every field the operator sets a default for still has that value.
function matchesOperator(adapter, config) {
	const operator = getOperatorDefaults(adapter.id);
	const fields = (adapter.configSchema || []).filter((f) => f.fromOperatorDefault);
	if (!fields.length) return false;
	return fields.every((f) => {
		const want = operator?.[f.fromOperatorDefault];
		return want && sameValue(config?.[f.key], String(want));
	});
}

function sameValue(a, b) {
	const norm = (v) => String(v || '').trim().replace(/\/+$/, '');
	return !!a && norm(a) === norm(b);
}
