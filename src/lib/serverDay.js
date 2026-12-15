// Once per page load, after the server read its clock, so the day changes a
// little late rather than early, however often a component mounts.
const pageLoadedAt = Date.now();

// The day an instant falls on in a time zone, counted as the server's
// serverDay() counts it. Never by adding 24 hours: a day with a clock change
// is 23 or 25. A number for the zone is a fixed offset in minutes.
export function dayIn(timeZone, at) {
	if (typeof timeZone === 'number') return Math.floor((at + timeZone * 60000) / 86400000);
	const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(at);
	const { year, month, day } = Object.fromEntries(parts.map((p) => [p.type, p.value]));
	return Date.UTC(year, month - 1, day) / 86400000;
}

// Calls onDay with the server's day, at once and then as it moves on while the
// page stays open. now and timeZone are what the server sent with the page.
// The time is the server's, plus what has passed on this device's clock, so a
// clock set wrong doesn't matter; counted from it, since timers stall while a
// laptop sleeps. Returns the cleanup, so it can be an $effect's body.
export function followServerDay({ now, timeZone } = {}, onDay) {
	if (!now || timeZone === undefined) return;
	const tick = () => onDay(dayIn(timeZone, now + Date.now() - pageLoadedAt));
	try {
		tick();
	} catch {
		// A browser that doesn't know the zone keeps the day the page came with.
		return;
	}
	const timer = setInterval(tick, 60000);
	document.addEventListener('visibilitychange', tick);
	return () => {
		clearInterval(timer);
		document.removeEventListener('visibilitychange', tick);
	};
}
