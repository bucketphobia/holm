// Module hooks that let node:test import SvelteKit server routes: `$lib/`
// is src/lib, and `$app/environment` says dev, so a request can name its
// user with ?user=&groups= (session.js). Registered by the tests that need
// it: register('../helpers/kitAlias.js', import.meta.url) from tests/integrations/.

const LIB = new URL('../../src/lib/', import.meta.url);
const ENVIRONMENT = 'data:text/javascript,export const dev = true; export const browser = false; export const building = false;';

export async function resolve(specifier, context, next) {
	if (specifier.startsWith('$lib/')) return next(new URL(specifier.slice('$lib/'.length), LIB).href, context);
	if (specifier === '$app/environment') return { url: ENVIRONMENT, shortCircuit: true };
	return next(specifier, context);
}
