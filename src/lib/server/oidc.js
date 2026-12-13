import * as client from 'openid-client';
import { getAuth } from './config.js';
import { createConfigCache } from './oidcCache.js';

const cache = createConfigCache(loadOIDCConfig);

export function getOIDCConfig() {
	return cache.get();
}

// Called when a login fails at the token exchange. True when the next login
// looks the provider's settings up again; false when the last lookup was less
// than OIDC_REFRESH_MIN_SECONDS ago and they are kept.
export function forgetOIDCConfig() {
	return cache.forget();
}

export const OIDC_REFRESH_MIN_SECONDS = cache.minAgeMs / 1000;

async function loadOIDCConfig() {
	const auth = getAuth();
	const oidc = auth.oidc || {};

	if (!oidc.issuer) {
		throw new Error('[holm] auth.oidc.issuer is required when auth is enabled');
	}

	// Discover OIDC configuration from .well-known
	const config = await discover(oidc.issuer, oidc.client_id, oidc.client_secret);

	console.log('[holm] OIDC discovery complete for', oidc.issuer);
	return {
		config,
		scopes: oidc.scopes || 'openid profile',
		redirect_base: oidc.redirect_base || ''
	};
}

// The issuer must match the provider's own string exactly, trailing slash
// included: Authentik's ends in one, most others don't. Getting it wrong is
// the commonest copy-paste mistake, so retry once with the other form.
async function discover(issuer, clientId, clientSecret) {
	try {
		return await client.discovery(new URL(issuer), clientId, clientSecret);
	} catch (err) {
		const alt = issuer.endsWith('/') ? issuer.slice(0, -1) : `${issuer}/`;
		try {
			return await client.discovery(new URL(alt), clientId, clientSecret);
		} catch {
			throw err;
		}
	}
}
