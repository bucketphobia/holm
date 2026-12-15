// Wallpaper URLs for the browser. Wallpapers are numbered 1 to count, the
// number of images in the configured source; the server sends count and v
// as config.wallpapers. v changes whenever the source or a folder's files
// do, so a browser never shows an image it cached under the same number from
// before. No pick, or one past the count (the source shrank), shows the
// wallpaper of the day, which the server picks. Its URL carries the
// server's day, when known, so the browser fetches a new one each day.

const inRange = (id, count) => Number.isInteger(Number(id)) && id >= 1 && (!count || id <= count);

let visitIndex;
export function wallpaperVisitIndex(count) {
	if (!count) return null;
	if (visitIndex == null) visitIndex = Math.floor(Math.random() * count) + 1;
	return visitIndex;
}

export function rotatingWallpaperIndex(w, day = w?.day) {
	if (!w?.count || day == null) return null;
	if (w.rotate && w.rotate !== 'daily' && w.rotate !== 'load') return (day % w.count) + 1;
	const date = new Date(day * 86400000);
	const firstDay = Date.UTC(date.getUTCFullYear(), 0, 1) / 86400000;
	return ((day - firstDay + 1) % w.count) + 1;
}

function wallpaperPath(wallpaperId, { count, v, day } = {}, suffix = '') {
	const picked = inRange(wallpaperId, count);
	const path = picked ? `/api/wallpaper/${String(wallpaperId).padStart(4, '0')}${suffix}` : `/api/wallpaper/today${suffix}`;
	const query = new URLSearchParams();
	if (v) query.set('v', v);
	if (!picked && day != null) query.set('day', day);
	const qs = String(query);
	return qs ? `${path}?${qs}` : path;
}

export function getWallpaperUrl(wallpaperId, wallpapers) {
	return wallpaperPath(wallpaperId, wallpapers);
}

export function getWallpaperThumbUrl(wallpaperId, wallpapers) {
	return wallpaperPath(wallpaperId, wallpapers, '/thumb');
}

// The original, skipping the resizer, for screens wider than the 1920px image.
export function getWallpaperOriginalUrl(wallpaperId, wallpapers) {
	return wallpaperPath(wallpaperId, wallpapers, '/original');
}
