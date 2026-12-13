// Who can see a configured app. `groups` on the app is the whole rule: with
// none, everyone sees it; with some, only users in at least one of them. The
// server applies it before apps reach the browser, so a hidden app's URL
// never leaves the server. Integrations take the same `groups`, checked in
// integrations/index.js.
//
// `admin_only: true` was the old way to hide an app from everyone but admins.
// Holm has no admin role any more, so an app that still has it and no
// `groups` is hidden from everyone rather than shown to everyone.

let warnedAdminOnly = false;

// `groups` as a list: one name on its own (`groups: admins`) is that group.
function groupList(groups) {
	if (typeof groups === 'string') return [groups];
	return Array.isArray(groups) ? groups.filter(Boolean) : [];
}

// Whether `user` is in at least one of `groups`; no groups lets everyone in.
// The same rule gates integrations, the changelog dialog, onboarding, the
// privacy notice and the update notice.
export function inGroups(groups, user) {
	const list = groupList(groups);
	if (!list.length) return true;
	return (user?.groups || []).some((g) => list.includes(g));
}

export function canSeeApp(app, user) {
	if (groupList(app?.groups).length) return inGroups(app.groups, user);
	if (app?.admin_only) {
		if (!warnedAdminOnly) {
			warnedAdminOnly = true;
			console.warn('[holm] config: admin_only is no longer supported and those apps are hidden; give them groups: [...] instead');
		}
		return false;
	}
	return true;
}

// The changelog dialog, onboarding and the privacy notice: on, and for this
// user. `on` is what a section that leaves `enabled` out gets.
export function canSeeSection(section, user, on = false) {
	return !!(section?.enabled ?? on) && inGroups(section?.groups, user);
}

// Those three as this user gets them. One they can't see arrives as
// `{ enabled: false }`, so its slides and text never leave the server.
export function sectionsFor(config, user) {
	return {
		onboarding: canSeeSection(config?.onboarding, user) ? config.onboarding : { enabled: false },
		privacy: canSeeSection(config?.privacy, user) ? config.privacy : { enabled: false },
		changelog: { enabled: canSeeSection(config?.changelog, user, true) }
	};
}

// Why a `groups` in config.yml can't be used, or null when it can. Anything
// but a list of names or one name is refused at load: read as no groups, a
// typo would show the thing to everyone.
export function groupsError(config, apps = []) {
	const places = [
		...apps.map((app, i) => [`apps (${app?.id || `#${i + 1}`}).groups`, app?.groups]),
		...['onboarding', 'privacy', 'changelog', 'update_check'].map((key) => [`${key}.groups`, config?.[key]?.groups]),
		...Object.entries(config?.integrations || {}).map(([id, entry]) => [`integrations.${id}.groups`, entry?.groups])
	];
	for (const [where, groups] of places) {
		if (groups === undefined || validName(groups)) continue;
		if (Array.isArray(groups) && groups.every(validName)) continue;
		return `${where} must be a list of group names, or one name, not ${JSON.stringify(groups)}`;
	}
	return null;
}

const validName = (g) => typeof g === 'string' && g.trim() !== '';
