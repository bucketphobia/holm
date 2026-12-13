// Keeps the login provider's settings after the first lookup, and lets a
// failed login drop them so the next login looks them up again: the provider
// may have changed its signing or endpoints while Holm runs.
//
// Anyone can hit the callback with a bad code, so a drop within minAgeMs of
// the last lookup is refused: at most one lookup per minAgeMs, however many
// logins fail. Concurrent logins share one lookup.
export function createConfigCache(load, { minAgeMs = 60_000, now = Date.now } = {}) {
	let pending = null;
	let loadedAt = null;

	return {
		get() {
			if (!pending) {
				loadedAt = null;
				pending = load().then(
					(value) => {
						loadedAt = now();
						return value;
					},
					(err) => {
						pending = null;
						throw err;
					}
				);
			}
			return pending;
		},

		// True when the settings were dropped and the next get() looks them up again.
		forget() {
			if (loadedAt === null || now() - loadedAt < minAgeMs) return false;
			pending = null;
			loadedAt = null;
			return true;
		},

		minAgeMs
	};
}
