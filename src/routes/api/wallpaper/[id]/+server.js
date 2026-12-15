import { getSessionUser } from '$lib/server/session.js';
import { getWallpaperConfig } from '$lib/server/config.js';
import { wallpaperResponse } from '$lib/server/wallpapers.js';

// /api/wallpaper/today is the rotating wallpaper, so other apps can show
// the same image without knowing how Holm picks it. In load mode it stays
// on the daily pick. It is the only public one.
// Numbered ids run from 1 to the count of the configured source, at 1920px
// through the resizer (src/lib/server/wallpapers.js).
export function GET({ params, cookies, url }) {
	return wallpaperResponse(getWallpaperConfig(), params.id, 'full', { signedIn: !!getSessionUser(cookies, url) });
}
