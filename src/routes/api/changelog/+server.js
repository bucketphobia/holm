import { json } from '@sveltejs/kit';
import { getSessionUser } from '$lib/server/session.js';
import { getAuth, getChangelogConfig, canSeeUpdate } from '$lib/server/config.js';
import { getChangelogSeen, setChangelogSeen, isKnownUser, isDatabaseEnabled } from '$lib/server/db.js';
import { version, releases, render } from '$lib/server/changelog.js';
import { newerReleases } from '$lib/server/updateCheck.js';
import { changelogFor, compareVersions } from '$lib/changelog.js';

// GET /api/changelog?seen=   → { version, show, releases, store }
// GET /api/changelog?all     → { version, enabled, releases, newer }
// Whether this user should see "What's new", and the releases since the
// version they last closed it on. Signed-in users' last version is kept on
// the server; the shared guest (auth off) and a Holm without a database keep
// it in the browser and send it as `seen` (store: 'local').

export async function GET({ cookies, url }) {
	const user = getSessionUser(cookies, url);
	if (!user) return json({ error: 'Unauthorized' }, { status: 401 });
	const all = await releases();
	// ?all: every release up to this one, for Configure's About tab, and
	// those after it up to the latest when the update notice is this user's.
	// Reading it there records nothing. With the changelog off for this
	// user, no notes are sent: About links to GitHub's instead.
	if (url.searchParams.has('all')) {
		if (!getChangelogConfig(user).enabled) return json({ version, enabled: false, releases: [], newer: [] });
		const newer = canSeeUpdate(user) ? await render(newerReleases(version)) : [];
		return json({ version, enabled: true, releases: all.filter((r) => compareVersions(r.version, version) <= 0), newer });
	}

	const local = !getAuth().enabled || !(await isDatabaseEnabled());
	const seenParam = url.searchParams.get('seen');
	const seen = local ? (seenParam && /^\d+\.\d+\.\d+$/.test(seenParam) ? seenParam : null) : await getChangelogSeen(user.username);
	// A browser with nothing stored is new to it; with a database, ask whether
	// this user has saved anything before.
	const known = local ? false : await isKnownUser(user.username);
	const result = changelogFor({ version, seen, known, enabled: getChangelogConfig(user).enabled, releases: all });
	// Only a user who's new is recorded here; anyone else on Close.
	if (result.record && !local) await setChangelogSeen(user.username, version);
	return json({ version, show: result.show, releases: result.releases, record: result.record, store: local ? 'local' : 'server' });
}
