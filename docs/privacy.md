# What leaves the box

Holm has no telemetry. These features do talk to public services:

| Feature | Goes to | From |
|---|---|---|
| Wallpapers | `wsrv.nl` (resizing) and `images.unsplash.com` (the wallpaper set), unless `wallpapers.path` or `url` is set | Holm's server |
| `di:` / `si:` / Lucide icons | `cdn.jsdelivr.net`, `cdn.simpleicons.org` | Holm's server, cached a day; visitors' IPs don't reach them |
| Seerr posters | `image.tmdb.org` | Holm's server |
| YouTube search (Invidious) | The Invidious server in `integrations.invidious.default_url`, with the query; its thumbnails, which it may fetch from YouTube | Holm's server, only when Invidious is enabled |
| Update notice | `api.github.com` (Holm's latest release), and `raw.githubusercontent.com` (that release's `CHANGELOG.md`) when it's newer | Holm's server, at most every 6 hours; `update_check: { enabled: false }` turns it off |
| Weather | `api.open-meteo.com`; place search `geocoding-api.open-meteo.com`; "use my location" names the place with `nominatim.openstreetmap.org` | The visitor's browser, with the coordinates or the typed place |
| GitHub integration | `api.github.com`, with the user's own token and the typed query | Holm's server, only for users who connect GitHub |
| Fallback search | Google by default (`search.url`) | The visitor's browser, only when they send a query there |
| Images inside a detail view's text or comments, from any integration, your own included | Wherever the text points them, without a referrer | The visitor's browser, when the detail view opens |
| Custom font, icon URLs, logo | Whatever URL `config.yml` names | The visitor's browser |

Turn off `weather`, point `wallpapers.path` at a local folder (or turn wallpapers off), use `di:` / `si:` icons or local files, and point `search.url` at your own engine to keep everything in-house.
