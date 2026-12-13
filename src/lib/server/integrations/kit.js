// The toolkit Holm hands to every integration, built-in or from the
// operator's folder: an integration file default-exports a function that
// takes it and returns the integration (see _types.js).
//
//   export default ({ auth, fields, image }) => ({ contract: 1, ... });
//
// The parts:
//   auth    how requests sign in, named once as the integration's `auth`;
//           Holm then hands every call `ctx.api`, a client for the app's API
//   fields  the URL and key fields every connect form has
//   image   a proxy handler for the app's images, so the browser never sees
//           the key; results point at it with `ctx.proxyUrl(...)`
//   download  the same for a file the user saves: any type, always as an
//           attachment
//   HttpError  what `ctx.api` throws for a reply that isn't 2xx

/** Thrown by `ctx.api` for a reply that isn't 2xx; `status` is the HTTP status. */
export class HttpError extends Error {
	constructor(res) {
		super(`Server returned ${res.status}${res.statusText ? ` ${res.statusText}` : ''}`);
		this.name = 'HttpError';
		this.status = res.status;
	}
}

// Each style turns the stored config into the request's auth headers, or
// none while its field is empty (before sign-in).
const ifSet = (...values) => (headers) => (values.every((v) => v != null && v !== '') ? headers : {});

export const auth = {
	/** `Authorization: Bearer <config[key]>` */
	bearer: (key) => (config) => ifSet(config[key])({ authorization: `Bearer ${config[key]}` }),
	/** `Authorization: Token <config[key]>` */
	token: (key) => (config) => ifSet(config[key])({ authorization: `Token ${config[key]}` }),
	/** A header of its own, e.g. `auth.header('x-api-key', 'apiKey')` */
	header: (name, key) => (config) => ifSet(config[key])({ [name]: config[key] }),
	/** HTTP Basic from two fields */
	basic: (userKey, passwordKey) => (config) =>
		ifSet(config[userKey], config[passwordKey])({
			authorization: `Basic ${Buffer.from(`${config[userKey]}:${config[passwordKey]}`).toString('base64')}`
		}),
	/** A stored session cookie */
	cookie: (key) => (config) => ifSet(config[key])({ cookie: config[key] })
};

export const fields = {
	/** The app's base URL, pre-filled from the operator's `default_url`. */
	url: (name, extra = {}) => ({
		key: 'url',
		type: 'url',
		label: `${name} URL`,
		required: true,
		placeholder: `https://${name.toLowerCase().replace(/[^a-z0-9]+/g, '')}.example.com`,
		help: `Base URL of your ${name} server`,
		fromOperatorDefault: 'default_url',
		...extra
	}),
	/** A required secret: a token, a key, a password. */
	secret: (key, label, extra = {}) => ({ key, type: 'secret', label, required: true, ...extra }),
	/** The common case of `secret`: `apiKey`, labelled API Key. */
	apiKey: (extra = {}) => fields.secret('apiKey', 'API Key', extra),
	/** A required line of text. */
	text: (key, label, extra = {}) => ({ key, type: 'text', label, required: true, ...extra })
};

const IMAGE_KEYS = ['match', 'path', 'url', 'cacheControl'];
const DOWNLOAD_KEYS = ['match', 'path'];

/**
 * A proxy handler for one image (or other media file) per id. The id is the
 * single path segment after the handler's key, checked against `match`.
 * `path(id, query)` is fetched from the app with its auth; `url(id, query)`
 * instead is fetched as is, with no auth, for a fixed public host (TMDB).
 * Any other key throws, which fails the file's contract check.
 */
export function image(spec) {
	const extra = Object.keys(spec || {}).filter((k) => !IMAGE_KEYS.includes(k));
	if (extra.length) throw new Error(`image() sets ${extra.join(', ')}, which is not one of ${IMAGE_KEYS.join(', ')}`);
	const { match, path, url, cacheControl = 'private, max-age=3600' } = spec;
	return {
		cacheControl,
		async fetch(ctx) {
			const segments = ctx.params.path || [];
			const id = segments[0];
			if (segments.length !== 1 || !match.test(id)) return new Response('Invalid id', { status: 400 });
			const query = new URL(ctx.request.url).searchParams;
			return url ? ctx.fetch(url(id, query), { method: 'GET' }) : ctx.api.fetch(path(id, query));
		}
	};
}

/**
 * A proxy handler for one file per id, served as a download whatever its
 * type: the detail view's Download points at it. `path(id, query, config)`
 * is fetched from the app with its auth. Only the reply's body is streamed
 * on, never cached, and a reply the app refuses (401, 403) reaches the
 * browser as a 403 with no body. Any other key throws, as for `image`.
 */
export function download(spec) {
	const extra = Object.keys(spec || {}).filter((k) => !DOWNLOAD_KEYS.includes(k));
	if (extra.length) throw new Error(`download() sets ${extra.join(', ')}, which is not one of ${DOWNLOAD_KEYS.join(', ')}`);
	const { match, path } = spec;
	return {
		download: true,
		stream: true,
		async fetch(ctx) {
			const segments = ctx.params.path || [];
			const id = segments[0];
			if (segments.length !== 1 || !match.test(id)) return new Response('Invalid id', { status: 400 });
			return ctx.api.fetch(path(id, new URL(ctx.request.url).searchParams, ctx.config || {}));
		}
	};
}

/** The toolkit object integration files receive. */
export const kit = Object.freeze({ auth, fields, image, download, HttpError });

// ── Holm's side: what every call's context gets ─────────────────────────────

function trimSlash(url) {
	return String(url || '').replace(/\/+$/, '');
}

function encodeBody(body) {
	if (body === undefined) return {};
	if (typeof body === 'string' || body instanceof URLSearchParams || body instanceof FormData) return { body };
	return { body: JSON.stringify(body), json: true };
}

/**
 * `ctx.api` for one call. Reads `ctx.config` at each request, so a config the
 * integration renews mid-call (Seerr's session) is used from then on.
 * Paths start with `/` and are joined to the base URL: the auth headers only
 * ever go to the app itself.
 */
export function apiFor(adapter, ctx) {
	const base = () => trimSlash(typeof adapter.baseUrl === 'function' ? adapter.baseUrl(ctx.config) : adapter.baseUrl || ctx.config?.url);
	const url = (path, query) => {
		if (typeof path !== 'string' || !path.startsWith('/')) throw new Error('API paths start with /');
		const qs = query ? new URLSearchParams(Object.entries(query).filter(([, v]) => v != null && v !== '')).toString() : '';
		return `${base()}${path}${qs ? `?${qs}` : ''}`;
	};
	const send = (path, { method = 'GET', query, body, headers, accept } = {}) => {
		const encoded = encodeBody(body);
		return ctx.fetch(url(path, query), {
			method,
			headers: {
				...(accept ? { accept } : {}),
				...(encoded.json ? { 'content-type': 'application/json' } : {}),
				...(adapter.auth ? adapter.auth(ctx.config || {}) : {}),
				...headers
			},
			...(encoded.body !== undefined ? { body: encoded.body } : {})
		});
	};
	const json = async (path, opts) => {
		const res = await send(path, { accept: 'application/json', ...opts });
		if (!res.ok) {
			await res.body?.cancel().catch(() => {});
			throw new HttpError(res);
		}
		const text = await res.text();
		return text ? JSON.parse(text) : null;
	};
	return {
		/** The base URL, without a trailing slash: for links into the app. */
		get base() {
			return base();
		},
		url,
		/** The raw Response, never throws on status: for proxies and status checks. Takes `accept` too. */
		fetch: (path, init = {}) => send(path, init),
		get: (path, opts) => json(path, { ...opts, method: 'GET' }),
		post: (path, body, opts) => json(path, { ...opts, method: 'POST', body }),
		put: (path, body, opts) => json(path, { ...opts, method: 'PUT', body }),
		patch: (path, body, opts) => json(path, { ...opts, method: 'PATCH', body }),
		delete: (path, opts) => json(path, { ...opts, method: 'DELETE' })
	};
}

/** `ctx.proxyUrl(key, id, query?)`: the Holm URL of one of this integration's proxy handlers. */
export function proxyUrlFor(adapter) {
	return (key, id, query) => {
		const qs = query ? new URLSearchParams(query).toString() : '';
		return `/api/integrations/${adapter.id}/proxy/${key}/${encodeURIComponent(id)}${qs ? `?${qs}` : ''}`;
	};
}

/**
 * The standard connection test, for an integration whose `test` is an
 * object: `{ path, ok(data, ctx), check?(config), rejected? }`. It checks the
 * required fields are filled, runs `check` (a message for a malformed value,
 * else nothing), calls `path`, and words the result the same way for every
 * app. `{field}` in `path` is that field's value, encoded. `rejected` is the
 * message for a 401 or 403, or a function of the Response that returns one.
 */
export function connectionTest(adapter, spec) {
	const required = (adapter.configSchema || []).filter((f) => f.required && !f.hidden);
	return async (ctx) => {
		const missing = required.filter((f) => !ctx.config?.[f.key]);
		if (missing.length) return { ok: false, message: `${listOf(missing.map((f) => f.label))} ${missing.length === 1 ? 'is' : 'are'} required` };
		const bad = spec.check?.(ctx.config);
		if (bad) return { ok: false, message: bad };
		try {
			const path = spec.path.replace(/\{(\w+)\}/g, (_, key) => encodeURIComponent(ctx.config[key] ?? ''));
			const res = await ctx.api.fetch(path, { method: spec.method || 'GET', body: spec.body, accept: 'application/json' });
			if (res.status === 401 || res.status === 403) {
				const message = typeof spec.rejected === 'function' ? await spec.rejected(res) : spec.rejected;
				return { ok: false, message: message || `Credentials rejected (${res.status})` };
			}
			if (!res.ok) return { ok: false, message: new HttpError(res).message };
			// A 200 that isn't JSON is a wrong URL or an auth proxy's sign-in page,
			// not the app: saving it would store a connection that can't work.
			let data;
			try {
				data = await res.json();
			} catch {
				return { ok: false, message: 'Connection failed: the reply was not JSON. Check that the URL points at the app, not a sign-in page' };
			}
			return { ok: true, message: spec.ok ? spec.ok(data, ctx) : 'Connected' };
		} catch (err) {
			return { ok: false, message: `Connection failed: ${err.message}` };
		}
	};
}

function listOf(words) {
	return words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}
