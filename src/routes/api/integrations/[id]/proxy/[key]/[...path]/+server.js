import { error } from '@sveltejs/kit';
import { getSessionUser } from '$lib/server/session.js';
import { getAdapter } from '$lib/server/integrations/index.js';
import { getConnection } from '$lib/server/integrations/store.js';
import { withDeadline, describeFetchError } from '$lib/server/integrations/deadline.js';
import { isProxiedMedia, isOpaque, attachment } from '$lib/server/integrations/proxyMedia.js';

// GET /api/integrations/:id/proxy/:key/*
//
// Generic byte-streaming proxy. Adapters expose handlers in their `proxy`
// map (e.g. immich.proxy.thumbnail). The handler returns an upstream
// Response and we stream it back to the browser with the original
// content-type. The browser never sees the integration's credentials —
// they're loaded from the user's encrypted store and stay server-side.
//
// Headers preserved from upstream: content-type, content-length,
// content-range, accept-ranges (so audio can be fetched in ranges), etag,
// last-modified, cache-control. If upstream omits cache-control we fall
// back to the handler's cacheControl.
//
// A `download` handler (kit.js `download`) serves a file of any type, always
// as an attachment so the browser saves it and never renders it as Holm. The
// app refusing the key (401, 403) answers 403 with no body, which the detail
// view turns into the integration's own "re-create your key" line. HEAD runs
// the same checks and the same upstream request, then drops the body: the
// detail view asks it before saving, so a refusal never lands as a file.

// Covers streaming the body too: these are thumbnails, not downloads. A
// `stream` handler (audio) gets it for the response headers only.
const PROXY_TIMEOUT_MS = 20000;

const PASS_THROUGH_HEADERS = [
	'content-type',
	'content-length',
	'content-range',
	'accept-ranges',
	'etag',
	'last-modified',
	'cache-control'
];

// Aborts if no response arrives in time; `clear` lifts the deadline once the
// headers are in, and the body then runs until the browser drops it.
function headersDeadline(fetch, ms, parentSignal) {
	const ctl = new AbortController();
	const timer = setTimeout(() => ctl.abort(new DOMException('Timed out', 'TimeoutError')), ms);
	const signals = parentSignal ? [ctl.signal, parentSignal] : [ctl.signal];
	return {
		fetch: (input, init = {}) =>
			fetch(input, { ...init, signal: AbortSignal.any(init.signal ? [...signals, init.signal] : signals) }),
		clear: () => clearTimeout(timer)
	};
}

export async function HEAD(event) {
	const res = await GET(event);
	await res.body?.cancel().catch(() => {});
	return new Response(null, { status: res.status, headers: res.headers });
}

export async function GET({ cookies, url, params, request, fetch }) {
	const user = getSessionUser(cookies, url);
	if (!user) throw error(401, 'Unauthorized');

	const adapter = getAdapter(params.id, user);
	if (!adapter) throw error(404, 'Unknown integration');

	const handler = adapter.proxy?.[params.key];
	if (!handler || typeof handler.fetch !== 'function') {
		throw error(404, 'Unknown proxy handler');
	}

	const conn = await getConnection(user.username, adapter.id);
	if (!conn?.connected) throw error(409, 'Integration not connected');

	const segments = (params.path || '').split('/').filter(Boolean);

	const deadline = handler.stream
		? headersDeadline(fetch, PROXY_TIMEOUT_MS, request.signal)
		: { fetch: withDeadline(fetch, PROXY_TIMEOUT_MS, request.signal), clear: () => {} };
	let upstream;
	try {
		upstream = await handler.fetch({
			config: conn.config,
			params: { path: segments },
			request,
			fetch: deadline.fetch
		});
	} catch (err) {
		throw error(502, `Proxy handler failed: ${describeFetchError(err, PROXY_TIMEOUT_MS)}`);
	} finally {
		deadline.clear();
	}

	if (!upstream || typeof upstream.status !== 'number') {
		throw error(502, 'Proxy handler returned invalid response');
	}

	// A file to save: only a 2xx passes, so an error page is never saved as
	// the file, and a refusal says so without its body.
	if (handler.download && !upstream.ok && upstream.status !== 304) {
		await upstream.body?.cancel().catch(() => {});
		if (upstream.status === 401 || upstream.status === 403) throw error(403, 'The app refused the download');
		throw error(502, `Upstream returned ${upstream.status}`);
	}

	// Replies are served from Holm's own origin, so only media passes:
	// anything else (an HTML error page, say) could run as Holm.
	if (!handler.download && upstream.status !== 304 && !isProxiedMedia(upstream.headers.get('content-type'))) {
		await upstream.body?.cancel().catch(() => {});
		throw error(502, 'Upstream did not return an image, audio or video');
	}

	const headers = new Headers({
		'x-content-type-options': 'nosniff',
		// An SVG opened on its own can't run script or load anything.
		'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox"
	});
	for (const name of PASS_THROUGH_HEADERS) {
		const v = upstream.headers.get(name);
		if (v) headers.set(name, v);
	}
	if (handler.download) headers.set('content-disposition', attachment(upstream.headers.get('content-disposition')));
	else if (isOpaque(upstream.headers.get('content-type'))) headers.set('content-disposition', 'attachment');
	// A download is session-gated: no browser or proxy keeps it.
	if (handler.download) headers.set('cache-control', 'private, no-store');
	else if (!headers.has('cache-control') && handler.cacheControl) {
		headers.set('cache-control', handler.cacheControl);
	}

	return new Response(upstream.body, { status: upstream.status, headers });
}
