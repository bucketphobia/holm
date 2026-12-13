// Which search providers the bar asks. Unscoped, every app answers except
// its `only: 'scoped'` sections (Tags, Lists) and apps whose Search toggle is off
// (`searchOff`), which still answer their own scope. Scoped to one app (`!b`), all of
// that app's sections answer except its `only: 'plain'` summary (GitHub's one
// short section, which `!gh` splits into Repositories, Issues and PRs). Inside a picked tag or list
// (`Karakeep › #recipes`), only that app's `filters` providers do.

export function providersFor(providers, scope, filter) {
	if (!scope) return providers.filter((p) => p.only !== 'scoped' && !p.searchOff);
	return providers.filter((p) => p.integrationId === scope && p.only !== 'plain' && (!filter || p.filters));
}
