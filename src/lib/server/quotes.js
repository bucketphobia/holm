// config.yml's quotes: block: one quote a day from the built-in set in
// $lib/quoteSet.js, the same for everyone. `position` is where it sits until
// someone picks their own under Configure → Appearance.

import { quoteFor } from '../quoteSet.js';
import { serverDay, serverTimeZone } from './wallpapers.js';

const POSITIONS = ['top', 'bottom'];
const show = (v) => JSON.stringify(v);

// Why a config's quotes: block can't be used, or null when it can.
export function quotesError(q) {
	if (q === undefined || q === null) return null;
	if (typeof q !== 'object' || Array.isArray(q)) return 'quotes must be a mapping';
	if (q.enabled !== undefined && typeof q.enabled !== 'boolean') return `quotes.enabled must be true or false, not ${show(q.enabled)}`;
	if (q.position !== undefined && !POSITIONS.includes(q.position)) return `quotes.position must be top or bottom, not ${show(q.position)}`;
	return null;
}

// What the page gets: today's [quote, author] only, so the list stays out of
// its first bundle. day, now and timeZone let an open dashboard move on.
export function clientQuotes(q, now = new Date()) {
	if (!q?.enabled) return { enabled: false };
	const day = serverDay(now);
	return { enabled: true, position: q.position ?? 'top', today: quoteFor(day), day, now: now.getTime(), timeZone: serverTimeZone(now) };
}
