# Integrations

Holm has two kinds of app support.

- **Tiles** work with any app that has a URL. List it under `apps:` in `config.yml` and Holm looks up its icon by name from [Dashboard Icons](https://github.com/homarr-labs/dashboard-icons) or [Simple Icons](https://simpleicons.org). No fixed list applies. See [configuration.md](configuration.md#apps).
- **Integrations** let users search *inside* an app from Holm's search bar, with each user's own credentials.

## Supported integrations

| App | What you can search | How users connect | Default scope |
|---|---|---|---|
| Immich | Photos (smart search); a photo opens whole, with when and where it was taken and who is in it, and **Download original** | URL + API key (`user.read`, `asset.read`, `asset.view`, `asset.download`; a key without `asset.download` searches but can't download) | `!photos` |
| Paperless-ngx | Documents (full text); a document opens with its correspondent, type, date, pages, tags and notes, and **Download** | URL + API token | `!d` |
| Nextcloud | Files, pictures as tiles; a file opens with its type, size, day, folder and **Download**, and an image whole | URL + username + app password | `!f` |
| Jellyfin | Movies, shows and music | Quick Connect sign-in, no key to copy | `!jf` |
| Planka | Cards, by name (cached up to 5 minutes, `cache_ttl`); a card opens with its board, list, people, labels, due date, task lists and comments | URL + API key | `!p` |
| Karakeep | Bookmarks (full text); a bookmark opens with the page's image, site, author, dates, note, tags and summary; under `!b`, tags and lists to search inside | URL + API key | `!b` |
| Linkwarden | Links by name, URL, description and tags (full text with Meilisearch); a link opens with its screenshot, site, collection, date, tags and description | URL + access token | `!lw` |
| Plex | Movies, shows and music | Code at plex.tv/link, no key to copy | `!plex` |
| Navidrome | Artists, albums, playlists and songs; optional player for songs, albums and playlists | URL + username + password (only a derived token is kept) | `!nd` |
| Audiobookshelf | Audiobooks and podcasts | URL + API key (before 2.26, the account's API token) | `!abs` |
| Mealie | Recipes; a recipe opens in full, with its photo, ingredients and steps | URL + API token | `!r` |
| Seerr | Movies and shows: play what's there, request what isn't | Automatic through Jellyfin or Plex; otherwise a Quick Connect code | `!sr` |
| Calendar (CalDAV) | Events, by title, a month back to a year ahead; optional reminders and upcoming events on the page | URL + username + app password | `!cal` |
| Miniflux | Articles from the user's feeds (full text); an article opens in full and is marked read, as in Miniflux, with **Star** and **Read** buttons | URL + API key | `!rss` |
| Komga | Comics, manga and book series (full text) | URL + API key (Komga 1.20 or later) | `!komga` |
| Kavita | Manga, comics and book series | URL + Auth Key (Kavita 0.8.9 or later) | `!kavita` |
| Papra | Documents, by name and content; a document opens with when it was added, its type, size and tags, and **Download** | URL + read-only API token + organization ID | `!papra` |
| Thingport | 3D models, which open with their picture, tags, maker, licence, files and description; under `!tp`, collections and tags too; "More" opens Thingport's results page | URL + API token | `!tp` |
| Memos | The user's own memos (full text), with tags, date and checklist progress; a memo opens in full, and its checklist boxes tick from Holm | URL + access token (Memos 0.26 or later, 26.10's `/api` included) | `!memo` |
| Plane | Work items, by title or ID (`WEB-42`), across the workspace's projects; a work item opens with its state, priority, assignees, labels, due date and description | URL + workspace + API key (Plane 1.1 or later) | `!plane` |
| GitHub | The user's repos (name, description), plus issues and PRs they're involved in, as one short section; under `!gh`, Issues, Pull requests and Repositories sections. Issues are searched once typing pauses, since GitHub allows 30 searches a minute | Read-only fine-grained token. A token covers one owner's repos (the user or one org) plus all public repos, so private repos of other owners don't show | `!gh` |
| Gitea | Repos, issues and PRs the token can see (title, name, description), as one short section; under `!gt`, Issues, Pull requests and Repositories sections | URL + read-only access token (Read on repository, issue and user) | `!gt` |
| Invidious | YouTube videos, in a row of 16:9 tiles under the posters; Enter opens the video on the Invidious server | Nothing: shared, set by the operator | `!yt` |
| Vikunja | Tasks, by title, across every project, open ones first; under `!vk`, the typed text creates a new task in the user's Inbox; a task opens with its project, due date, priority, labels and assignees, and a checklist in its description can be ticked | URL + API token (Settings → API tokens: tasks → read, create and update; projects → read; other → user). Inbox and project names are cached 5 minutes per user, `cache_ttl` | `!vk` |

Integrations are marked Alpha in the UI. The widgets so far are Navidrome's player and the Calendar's reminders and upcoming events.

## Enabling an integration (operator)

An integration is invisible to users until it is listed under `integrations:` in `config.yml`:

```yaml
integrations:
  immich:
    enabled: true                             # false hides it; leaving the block out does too
    name: "Photos"                            # optional display name
    shortcut: "photos"                        # optional: !photos scopes the search bar to this integration
    default_url: "https://photos.example.com" # pins the server URL for every user
    tip: "Find the API key under Account settings"  # optional hint on the connect card
    surfaces:
      search: true
      widgets: false                          # Navidrome's player, the Calendar's reminders and upcoming events
```

The key (`immich`) must match the adapter id. If an app in `apps:` has the same `id`, the integration uses that app's icon. A block without `enabled` counts as enabled.

Each user's **Search provider** switch on an integration's card keeps it out of plain search; its `!` shortcut (`!gh`, `!gt`, …) still searches it.

Plain search puts the user's own results first and keeps the rest small. The **Top hit** is the one result of their own whose title holds every word typed (none when two tie), or, when nothing of theirs came back, a YouTube, Seerr or article result titled exactly the query. Their own apps follow, then **Movies & TV**, YouTube and articles. YouTube keeps its row only when a video's title holds a word typed, articles show up to three whose title has the words, Seerr only titles with the words side by side (titles in Jellyfin or Plex show in full), and Photos is always one line, since Immich's smart search returns its nearest photos for any query; Enter on that line shows them in place. Whatever is cut becomes one line under **More for …**, with its count and `!` shortcut, and Enter searches that app alone. An app that couldn't search drops to one grey line at the bottom, with **Configure** when its key was rejected, and a search nothing matches says so. Plain search filters everything an app sent before it cuts a row to its size, so a match past the first six still shows. Scoped with its `!` shortcut, an app shows everything it sent, up to 24, wrapped into rows, and the chip in the box names the app with its icon (Invidious's reads YouTube). List rows start with their app's icon (issues and pull requests keep their state glyph, and an app without an icon gets its kind's) and end with what they are (Document, File, Folder, Card, Article). Pictures in Nextcloud matched by their file name, so they stay in view as picture tiles at the top of Files, each with the Nextcloud mark in its corner and its name and folder under it (a picture Nextcloud has no preview for stays a row, and one that is the top hit shows its preview in place of the app's icon): one row, up to six, the last a **+N more** tile that searches Files alone (`!f`) when there are more. ↑↓ take the row as one step, ←→ move along it, and Enter opens the tile you're on; the mouse wheel scrolls a sideways row sideways, then the list once the row ends, but only a scroll that began on the row: one that began on the list passes over it.

**Set `default_url` for every integration.** The server then uses that URL for every user, whatever the browser sends, including for connections saved before it was set. Without it, users may enter any `http:` or `https:` URL, and Holm, not the browser, makes the requests, so it can reach hosts inside your network; Holm logs a warning at startup for each integration without one. An app's `groups:` don't apply to its integration: every enabled integration is listed to every signed-in user.

**Invidious is shared.** It searches YouTube through one Invidious server for everyone, with no account, so there is nothing for users to connect: Settings shows it as "Set by your admin" and Connected, with no connect form; its ⋯ menu has only **Settings**, which opens the Search provider switch so each user can leave YouTube out of their search. It stays hidden until `default_url` is set:

```yaml
integrations:
  invidious:
    default_url: "https://invidious.example.com"
    open_url: "https://www.youtube.com"   # optional
    region: "GB"                          # optional
    language: "en"                        # optional
```

Videos open on the Invidious server, unless `open_url` is set. Then a video opens at `<open_url>/watch?v=<id>`, and "More" opens that site's results page, while search and thumbnails still go through Invidious.

`region` is a two-letter country code (`US`, `GB`, …) that Holm sends with every search, so YouTube answers for that country. Without it YouTube goes by where the Invidious server is. Anything other than two letters is ignored.

`language` (`en`, `de`, `pt-BR`, …) sets the language of view counts and dates ("28M views · 1 week ago"). Without it they come in the Invidious server's default language, which on a public server can be anything. Holm sends it as `hl`; anything that isn't a language code is ignored.

Public Invidious servers come and go, and many turn their API off or answer with a browser check, which Holm reports as "Couldn’t reach <host>". Check that `<default_url>/api/v1/search?q=test&type=video` returns JSON, or run your own.

## Connecting (users)

1. Open **Configure → Integrations**.
2. Pick an app and fill in the fields. Each field says where to find the key in that app, with a link to its settings page where Holm knows one.
3. Press **Connect**. The form tests the connection before saving it.

Jellyfin skips the form: Holm shows a code, the user approves it under Quick Connect in Jellyfin, and Holm receives that user's own token.

Plex works the same way: the user enters Holm's code at [plex.tv/link](https://plex.tv/link). Holm keeps only the access token for the server at the configured URL. For a server you only have shared access to, that token can't reach anything else. For a server you own, Plex returns your account token itself, so treat the stored connection as being as sensitive as your Plex account.

Seerr needs no sign-in of its own for users who connected Jellyfin or Plex: Holm asks Seerr for a Quick Connect code and approves it with the user's Jellyfin token, or passes Seerr the user's Plex token, and keeps the Seerr session that comes back. When that session lapses (Seerr keeps them 30 days), Holm renews it the same way. Holm only does this for the Seerr at `default_url`; a user who points Seerr at another URL signs in with a code. Holm asks Seerr which server it runs on, so the cards only point to the one that can sign in. When a user connects Plex, Holm lends Seerr that sign-in's account token once, so shared users connect too, not only the server's owner; the token isn't kept, so after the session lapses only the owner renews silently, and others sign in again with a code. Without Jellyfin or Plex in Holm, **Sign in** on the Seerr card gives a code for the app Seerr uses: a Jellyfin Quick Connect code, or a code to enter at plex.tv/link. Seerr on Emby isn't supported yet. If Seerr has no account for a Jellyfin user, the card says so instead of showing a code. Set `default_url` for Seerr, or the automatic connection can't know where Seerr is. Seerr must be able to log the user in: the Jellyfin or Plex account has to exist in Seerr, or Seerr's new-user import has to be on.

When results come from more than one of Jellyfin, Plex and Seerr, their movies and shows share one **Movies & TV** row, each title once: titles the user has first, then those they can request, then those already requested. Albums and artists stay in their own Jellyfin or Plex row. Music, from Navidrome or that row, shows as compact cards, three to a row on a wide window and two on a narrower one: a small cover on the left, the name on top and the details under it. Seerr results show each title once: if it's on the media server, it opens there (**Play**), and Jellyfin or Plex results for the same title are folded into it. When Jellyfin or Plex returned the title itself, its link is used and Seerr's status is ignored. Each poster has the icon of the app it opens in on its top-right corner, in the icon style picked for the apps: Jellyfin or Plex for a title the user has, Seerr for one they don't. Movies and shows the user has carry a play mark on the poster that plays them in Jellyfin or Plex. For a title that isn't there, hovering the poster shows a **Request** chip along its bottom that files the request in Seerr as that user; it spins while the request is filed and then stays as a disabled **Requested** with a clock, as it does for any title Seerr already has a request for. A show that's only partly there can still be requested from its Seerr result, and the request asks for just the missing seasons; when Jellyfin or Plex also returned the show, its result is the one shown and has no **Request**. Users whose Seerr account can't request (or can't request that kind of title) see no **Request** at all. Clicking anywhere else on a movie or show poster, from Seerr, Jellyfin or Plex, opens a detail view in the search panel (backdrop, year, runtime, rating, genres, overview, cast) with **Play on Jellyfin** or **Plex**, or **Request** and **Open in Seerr**; it never requests on its own. → opens it for the selected poster, and ← or Esc goes back to the results. While the row is still loading with nothing to show yet, it shows placeholder posters.

Navidrome has the first widget, a **Player**. The operator allows it with `surfaces: { widgets: true }` under `navidrome`, and each user turns it on with the **Player** switch on their Navidrome card; it starts off. Search also finds the user's playlists whose name contains the query, shown as `Playlist · 42 songs`. An album or playlist opens a detail view: its cover, artist or owner, year, length and genres, over its songs, numbered, with each one's artist and length. With the player off, a song opens its album in Navidrome like any other result, and the detail view only lists the songs. With it on, a song plays in Holm itself: clicking it, or Enter, starts it in a small player in the bottom-right corner (above the search bar on a phone) with the cover, title, artist, time played and length, and play/pause, stop and mute; the search, or the detail view it was played from, stays open. Reloading the page brings the song back where it was, paused, with one tap to carry on (browsers don't let a page start sound on its own before it's been clicked); this is per tab, and **Stop** clears it. An album or playlist plays from its detail view: **Play**, or Enter, starts it from the top, and clicking one of its songs starts the album or playlist there. An album plays in track order and a playlist in its own order, moving to the next track on their own and stopping after the last; **Stop** ends the whole album or playlist. While a playlist plays the player adds **Shuffle**, between play/pause and stop: it shuffles every track after the current one and jumps straight to the first of the new order, so tapping it right after starting a playlist gives a random song. It's an action, not a switch, so each tap reshuffles. There's no seeking or skip; picking another song, album or playlist replaces what's playing. **Open in Navidrome**, or ⌘-click, still opens it, and so does ⌘↵ on a song; on an album or playlist, where Enter opens its details, ⌘↵ plays it at once, and in its detail view Enter plays with or without ⌘. If an album or playlist can't be loaded, its card or its detail view says why. The audio comes through Holm's proxy with the user's own token, as the original file, so the browser has to support its format (MP3, AAC, FLAC and Ogg play everywhere; ALAC only in Safari).

The Calendar works with any CalDAV server: Nextcloud, Radicale, Baïkal, Stalwart, Fastmail, iCloud and others. The user gives the address their calendar app uses (for Nextcloud, `https://<host>/remote.php/dav`; a server root or a single calendar's URL works too), a username and an app password. Holm finds every calendar that holds events and skips task lists. Search matches event titles from 30 days back to a year ahead, upcoming events first, with recurring events listed once per occurrence; picking one opens the **Calendar web address**, under **Advanced** on the card. That is optional: for Nextcloud, iCloud and Fastmail Holm knows the calendar page, and anywhere else without one (Stalwart has no web calendar) picking an event shows its details: time, place and notes (its links clickable), a **Join call** button when the event has a video call link, with a chip naming the service (Stalwart, Nextcloud, iCloud, Fastmail) when Holm can tell it from the URL. Google Calendar has no app passwords for CalDAV, so it needs a sign-in of its own and isn't supported yet. The app password is stored encrypted like any other key. Holm follows the server's redirects only to the same origin or the same host over https, plus, for iCloud, to the account's own `pNN-caldav.icloud.com`, so the password never goes anywhere else. Changing the web address keeps the app password; changing the CalDAV URL to another server asks for it again. Recurring events rely on the server expanding them (CalDAV's `expand`), as Nextcloud, Radicale, Baïkal, Stalwart and Fastmail do (iCloud is untested); on a server that doesn't, a series shows up nowhere rather than only its first occurrence. Stalwart leaves the reminders out of the occurrences it expands, so for events that come back without one, Holm reads the stored event and gives each occurrence its reminders.

A user with calendars in more than one place (say iCloud for the family and Fastmail for work) adds the others with **+ Add account** under **Accounts** on the Calendar card, up to five more, each tested before it's saved. Each account is a row that opens its settings on click. Search, reminders and upcoming events read every account, and one that can't be reached is left out rather than hiding the rest. Each account's app password is stored encrypted and kept to its own server, like the first one's; disconnecting the Calendar removes them all. Each account has a **Color**, picked from the Mac's swatches (blue for the first, and a color none of the others has for each one added): its events show a dot in that color in the upcoming list, and a calendar icon tinted with it in reminders and search.

The Calendar's widgets are **Reminders** and **Upcoming events**. The operator allows them with `surfaces: { widgets: true }` under `caldav`, and connecting a calendar turns both on; each user can turn them off with the one widgets switch on their Calendar card.

**Upcoming events** puts the next event on a small line under the clock, the way a phone's "at a glance" does: its title and when ("in 20 min", "14:30", "tomorrow 10:00"), preferring a timed event over an all-day one. Clicking it opens the week ahead, grouped by day, with each event's time and place; picking one opens its details in search, the same as picking it from the results. It refreshes every 5 minutes and when the tab comes back into view.

With **Reminders** on, Holm shows each event's own reminders on the page, at the times set in the calendar app (15 minutes before, a day before, and so on); an event with no reminder set gets none. The page asks Holm for what's due in the next day every 5 minutes and when the tab comes back into view, so a reminder added in the calendar shows up within about 5 minutes. Each one appears in the bottom-right corner (above the search on a phone, and above the player while a song is playing) with the title, how soon it starts, the place, **Join call** for an event with a video call link, **Open**, **Snooze** and **Dismiss**. It shows in every open Holm tab and stays up, through reloads, until dismissed; dismissing or snoozing it in one tab clears it in all of them. **Snooze** brings it back in 10 minutes, or when the event starts if that's sooner, as the Mac's Calendar does. One that fell due while the page was closed still shows when it opens, as long as its event isn't over. Reminders that only send email are left to the calendar server.

Navidrome asks for a password once. Holm computes the Subsonic token `md5(password + salt)` with a random salt and stores the salt and token, encrypted at rest, never the password. The token works for the Subsonic API until the password changes, and anyone holding the salt and token can try to brute-force a weak password, so use a strong one. Changing the username asks for the password again.

An integration's widgets switch is also in **Configure → Widgets**. Once an integration with `surfaces.widgets` on is connected, it appears there next to Clock, Weather and Search, and both places flip the same switch.

After connecting, results from the app appear in the search bar. Typing `!<shortcut>` searches only that app.

## Security

- **Per-user credentials.** Each user connects with their own key, so search results respect that user's permissions in the app.
- **Encrypted at rest** with AES-256-GCM. Set `HOLM_SECRET_KEY` to 32 bytes, hex or base64 (`openssl rand -hex 32`). Without it, Holm generates `.integrations-key` next to the database, so anyone with a copy of the data directory also has the key. See [configuration.md](configuration.md#integration-credentials).
- **Never sent back to the browser.** API responses redact secret fields. Thumbnails and previews are fetched through Holm (`/api/integrations/<id>/proxy/…`), so the key never appears in an `<img src>`. The proxy passes on images and audio only (other binary replies only as a download).
- **Tied to their server.** Changing a connection's URL to another server (a different scheme, host or port) drops its stored key or token, so the new host has to be signed in to afresh.
- **Disconnect** deletes the stored credentials. A Seerr connected through Jellyfin or Plex is linked to it: disconnecting that Jellyfin or Plex disconnects Seerr too, and connecting it again brings Seerr back. A Seerr signed in with a code stays connected. A disconnected Seerr stays disconnected rather than reconnecting through Jellyfin or Plex on its own; **Sign in** on its card brings it back, and so does connecting Jellyfin or Plex again, through Jellyfin or Plex when it can and with a code otherwise. Jellyfin also revokes its token. To revoke a Plex sign-in, remove the "Holm" device under **Authorized Devices** in Plex. A Seerr code sign-in through plex.tv/link appears there as "Holm (Seerr sign-in)"; Holm doesn't keep that token, but Seerr saves it as the user's Plex token, so removing it leaves Holm alone and can stop Seerr's own Plex features for that user, such as watchlist sync.

## Adding an integration

An integration is one file. It picks from fixed parts — an auth style, the standard fields and connection test, a client for the app's API, an image proxy — and returns its search sections. The settings form, API routes and search bar find it on their own; no other file changes.

### The example

A Linkding integration, complete. Saved as `linkding.js` in your `integrations_dir`, it works as is:

```js
// Linkding: search your bookmarks from Holm's search bar.
const ID = /^\d+$/;

export default ({ auth, fields }) => ({
	contract: 1,
	id: 'linkding',
	name: 'Linkding',
	shortcut: 'ld',
	description: 'Bookmarks, by title, URL, notes and tags',
	auth: auth.token('token'),

	configSchema: [
		fields.url('Linkding'),
		fields.secret('token', 'API Token', {
			help: 'Open **Settings → Integrations** and copy the REST API token',
			helpUrl: { path: '/settings/integrations', label: 'Open Linkding settings' }
		})
	],

	test: {
		path: '/api/bookmarks/?limit=1',
		rejected: 'Token rejected — copy it again from Linkding',
		ok: (data) => `Connected — ${data?.count ?? 0} bookmarks`
	},

	searchProviders: {
		bookmarks: {
			label: 'Bookmarks',
			kind: 'bookmark',
			async query({ api, query, limit }) {
				const data = await api.get('/api/bookmarks/', { query: { q: query.trim(), limit } });
				return {
					results: (data?.results || []).map((b) => ({
						id: String(b.id),
						title: b.title || b.url,
						subtitle: b.url,
						href: b.url,
						detail: { id: String(b.id) },
						action: { key: 'archive', label: 'Archive', params: { id: String(b.id) } }
					}))
				};
			}
		}
	},

	async details({ api, params }) {
		if (!ID.test(params?.id || '')) return null;
		const b = await api.get(`/api/bookmarks/${params.id}/`);
		return {
			title: b.title || b.url,
			facts: [new URL(b.url).hostname, `Added ${b.date_added.slice(0, 10)}`],
			chips: b.tag_names,
			markdown: b.notes || b.description
		};
	},

	actions: {
		archive: {
			async run({ api, params }) {
				if (!ID.test(params?.id || '')) return { ok: false, message: 'Invalid bookmark' };
				await api.post(`/api/bookmarks/${params.id}/archive/`);
				return { ok: true, message: 'Archived' };
			}
		}
	}
});
```

Then enable it like any other, under `integrations:` with the same id (see [Enabling an integration](#enabling-an-integration-operator)).

### The parts

The file default-exports a function. Holm calls it once at start with the toolkit and checks what it returns against the contract; a file that doesn't fit is skipped with a log line naming the reason, and the rest of Holm runs on. It sets only the keys named here and in [`_types.js`](../src/lib/server/integrations/_types.js), at the top and inside every object it declares: a field and its `helpUrl` and `options`, `test`, `signIn`, each search section, action, proxy and widget, and the argument of `image({ … })` and `download({ … })`. Any other key there, a typo such as `searchProvider` or `rejectd` included, fails the check with the place and the key named. That check covers what the file declares, not what `query`, `details` and the other calls return while Holm runs: a misspelled key on a result or a detail is ignored.

- **`contract: 1`** — the version of the contract the file is written to. Holm refuses a file written to another version, rather than misreading it.
- **`icon`** — left out, the [Dashboard Icons](https://github.com/homarr-labs/dashboard-icons) entry named like the `id` (`di:linkding`), or the name's first letter if it has none. Set it for another icon (`di:paperless-ngx`, a path), or to `null` for none. An app in `apps:` with the same id gives its own icon instead.
- **`auth`** — how requests sign in, named once: `auth.bearer('token')`, `auth.token('token')`, `auth.header('x-api-key', 'apiKey')`, `auth.basic('username', 'password')` or `auth.cookie('session')`. The argument is the config field holding the value.
- **`fields`** — the connect form: `fields.url('Linkding')` (label, placeholder and help, pre-filled from the operator's `default_url`), `fields.secret(key, label)`, `fields.apiKey()`, `fields.text(key, label)`. Each takes extra keys: `help` (Markdown), `helpUrl: { path, label }` (a link to that page on the app), `advanced`, `placeholder`. Write a field out in full for anything else (`type: 'color'` with `options`, say).
- **`test`** — run on Test and before Connect. As `{ path, ok, rejected, check }` it is the standard test: the required fields are filled, `check(config)` returns nothing (or the message for a malformed value), and `path` answers. `{field}` in `path` is that field's value. A 401 or 403 shows `rejected`, another error "Server returned …". Write `async test(ctx)` returning `{ ok, message }` when the app needs more.
- **`ctx.api`** — every call Holm makes into the file (`query`, `details`, `actions`, `proxy`, …) gets `ctx.api`, the app's API at the `url` field with `auth` applied. `api.get(path, { query })`, `api.post(path, body)`, `put`, `patch` and `delete` return the parsed JSON and throw for a status that isn't 2xx; `api.fetch(path, init)` returns the Response as it is. `api.base` is the URL without a trailing slash, for links. Paths start with `/`: the key only ever goes to the app. For a fixed host instead of the `url` field, set `baseUrl` (GitHub: `'https://api.github.com'`). Use `ctx.fetch` for any other host, with no auth.
- **`searchProviders`** — one section of the search bar each. A section sets only options from a fixed list; anything else fails the check:

  | Option | |
  |---|---|
  | `label` | The section's title |
  | `query(ctx)` | Returns `{ results, more? }`; `ctx` has `query`, `limit`, `config`, `api`, and `filter` inside a picked filter. `more` is where "More in <app>" goes |
  | `kind` | A result type (below): the section's layout, its place before results arrive, and the type of each result that sets no `meta.kind` |
  | `shelf: 'video'` | Joins the shared "Movies & TV" row |
  | `only: 'scoped'` | Asked only once the user scopes the bar to this app (`!ld`) |
  | `only: 'plain'` | The opposite: asked only in an everyday search. Left out, the section is asked in both |
  | `filters: true` | Searches inside a picked tag or list (below) |
  | `delay` | Ms to wait after typing stops, for an API with a tight rate limit |
  | `failMessage(config)` | Shown instead of "Search failed: …" |

- **Results** — `{ id, title, href }`, and optionally `subtitle`, `thumbnail`, `tags`, `openLabel`, `detail` (opens `details`), `action` (runs one of `actions`), `filter` and `meta`. `meta.kind` picks the result's type where it differs from the section's `kind`, `meta.status` its state where the type has one, `meta.type` names what the item is in the detail view's breadcrumb where its kind doesn't (`Podcast`), and `meta.square` gives the detail view a square cover in place of a 2:3 poster (an audiobook).
- **Result types** — a type sets a result's icon, its section's layout and order, and how its detail view looks. They are one table, [`resultTypes.js`](../src/lib/integrations/resultTypes.js): `document`, `note`, `file`, `folder`, `event`, `card`, `bookmark`, `model`, `collection`, `tag`, `media`, `music`, `video`, `image`, `recipe`, `article`, `repo`, `issue`, `pr`. A type may have a glyph per state: `issue` with `meta.status: 'Closed'`, and `pr` with `'Merged'` or `'Closed'`, get their own. A type names what a row is (`name`, shown at its right), and `video`, `article` and `image` say how plain search keeps them small (`plain`). An `image` is a picture wherever it comes from: a section of them (Immich) is a grid after YouTube, and in a section of another kind (Nextcloud's files) they lead as a row of tiles (`tile`) and leave the section a list. A type's `view` gives its detail view a shape that says what was opened: `task` (`card`, `bookmark`, `issue`, `pr`: the text, with a pane of `fields` on the right), `cover` (`recipe`, `media`, `music`, `model`: the art beside the title and its buttons, the body under both, with a pane of rows), `viewer` (`image`, `file`, `document`: the picture or file large, with a slim pane), `event` (a day tile beside the title, when and where under it), `reader` (`article`: one readable column the whole view scrolls, without rows) or `column` (the rest: one readable column). A type with `pane` (`repo`) gets a task's pane in a column. Its `art` is the picture under or beside the title: `poster`, `compact` (a small page, or none), `icon` (the thumbnail as the title's icon: a feed's), `hero` (the `photo` cropped across the head: a recipe's dish) or `file` (a page printed with the file type from the `role: 'file'` row: a `document`, which may be private). `view` places things, `art` picks the picture. Panes are plain, with no box, their rows level with the text's first line. A viewer always has a pane, with the title, facts and chips on top of it so the picture or file is centred in a stage the view's full height, and its buttons at the pane's foot. A task, a cover or a type with `pane` has one once its rows are in, with two rows or more, three for a `media` or `music` poster, whose fewer rows sit under its chips. That pane holds rows only: the buttons sit at the right of the title. Without a pane the rows sit under the title, and a `media` or `music` poster or a `recipe` has its buttons under its chips beside the art. A row names only where it differs from that plain row: a list, sorted after the other kinds of the user's own apps but above Movies & TV, YouTube, photos and articles, with the file glyph, `poster` art and a `column` view. A new type is a new row in that table, which is a change to Holm, not to an integration.
- **`details`** — a result with `detail` opens a detail view instead of `href`; `details({ params })` gets those params back from the browser, so check them, and returns `null` for bad ones. What it returns is made of blocks: `facts` (a line of short facts; one with `progress`, 0 to 1, draws how far you are as a short bar; a fact that says what the breadcrumb or a row already says, like "Audiobook" under "… / Audiobook", is left out), `chips` (under the facts), `fields`, `markdown` or `html` (formatted body text) or `text` (plain body text, shown as sent with its links clickable). A reply can also carry `photo` (the item's own picture, large: whole in place of the art, or cropped across a recipe's head), `backdrop` (a film's or show's wide band behind its title), `video` (a video that plays in place of the photo, with `photo` as its poster: one of the integration's `stream` proxy handlers), `comments` (`{ author, at, html }`, a thread under the text, newest first, sanitized in the browser), `tagline` and `cast` (a film's line above the text and its credits under it), `day` (`{ month, date, weekday }`, an event's day tile beside its title), `call` (an event's video call link, a **Join call** button naming its host), `stats` (`{ label, value }` figures in a row under the chips: a recipe's times, where a field would be a row in the pane), `recipe` (ingredients and steps, with section headings, and `servings`, a number, or without it `makes`, like "12 cookies", at the right of the ingredients' heading after a person glyph), `tracks` (an album's or playlist's songs, numbered, in the shape of `meta.track`; with the player on, a click plays the result's `meta.queue` from that song), `download` (a **Download** button, after Open: `href` is one of the integration's `download()` proxy handlers, with `name`, `label` and `refused`) and `toggles` (on/off buttons that run `actions[key]` with their `params` plus `{ on }`). A fact may be `{ text, color, warn, href }` instead of a string, for a dot in that colour (a state, a priority), red text (overdue) or a link, `{ text, icon: 'pin' }` for a pin glyph before it (a pinned memo), `{ label, at }` for a time (`at` in ISO) that reads "Edited 2 days ago", or `{ rating }` for a star and the number, `{ rating, outOf: 5 }` for five stars, its own filled. A field is `{ label, value }` with an optional `title` on hover and `note`, a quieter line under the value (a string, or a list that wraps between its parts). A date gives `at` (an ISO time, or a day as `YYYY-MM-DD`) in place of `value`, written as the facts line writes one. A field's `role` moves it: `body` reads with the text, not the rows (your own note on a bookmark), and `file` names a document's file type ("PDF"), printed on its page too. A chip is a string, a plain chip (a genre, a tag; six show and the rest fold into "+N"), or `{ text }` with a `color` dot (a label), a dim `label` before it (`Parent`) or `initials` (a person: people sit on a line of their own, a photo's people). The full list is `Details` in `_types.js`.
- **`actions`** — writes a result can trigger: `action: { key, label, params }` on the result runs `actions[key].run({ params })`, which returns `{ ok, message }`. Its params come from the browser, so check them too. On a poster or photo tile the action is a button on the art; on a list row, like a bookmark, it is in the row's **Actions** menu (⌘K), and in the detail view it is a button beside **Open**. Once it succeeds, the button on the art and in the detail view shows `message`, disabled; the Actions menu drops the entry, and a list row says the action is running (`Add to Inbox…`), then shows `message`.
- **`image`** — a proxy for the app's images, so the browser never sees the key: `proxy: { thumbnail: image({ match: /^\d+$/, path: (id) => `/api/items/${id}/thumb` }) }`. Results point at it with `ctx.proxyUrl('thumbnail', id)`. `match` checks the id; `url` instead of `path` fetches from a fixed public host, without auth. The proxy passes on images and audio only.
- **`download`** — the same for a file to save, of any type: `proxy: { file: download({ match: /^\d+$/, path: (id, query, config) => `/api/items/${id}/file` }) }`. Holm always sends it as an attachment, so the browser saves it and never opens it as Holm; a 401 or 403 from the app reaches the browser as a 403 with no body. A `details` reply's `download: { href: ctx.proxyUrl('file', id), name, label, refused }` puts a **Download** button first in the detail view, and `refused` is the line shown in its place when the app refuses the key.

To let people search inside a tag, list or folder once they've scoped to the app, add an `only: 'scoped'` section whose results carry a `filter`, and mark the section that searches inside it `filters: true`:

```js
	tags: {
		label: 'Tags',
		kind: 'tag',
		only: 'scoped',
		async query({ api, query }) {
			return { results: [{ id, title: '#recipes', href, filter: { label: '#recipes', params: { tag: 'recipes' } } }] };
		}
	},
	items: {
		label: 'Items',
		filters: true,
		async query({ api, query, filter }) {
			// filter is the picked result's filter.params, sent back by the
			// browser: check it. query may be empty: list what's inside.
		}
	}
```

Picking `#recipes` turns the chip into `Linkding › #recipes` and asks only the `filters` sections again, with the filter. Typing narrows inside it; Backspace on an empty box or Escape steps back to the app's scope. The row's `href` stays one keypress away as "Open in Linkding" (⌘↵).

The rest of the contract — `signIn` for code sign-ins like Quick Connect, `signOut`, `linked` for signing in through another integration, `widgets`, `reminders`, `upcoming`, `queue`, `prepareConfig` — is in [`_types.js`](../src/lib/server/integrations/_types.js). [`papra.js`](../src/lib/server/integrations/papra.js) is a short built-in; [`seerr.js`](../src/lib/server/integrations/seerr.js) uses most of the contract.

### From a folder (operator)

Set `integrations_dir` in `config.yml` to a folder, relative to `config.yml`:

```yaml
integrations_dir: ./integrations

integrations:
  linkding:
    default_url: "https://links.example.com"
```

With Docker, mount the folder next to the config: `./integrations:/app/integrations:ro`.

- Each `.js` file in it is loaded when Holm starts; restart Holm after adding or changing one. The log says `loaded linkding from linkding.js`, or `skipped linkding.js:` and why.
- It gets the same toolkit and is checked the same way as a shipped integration.
- It may only add an integration. A file whose `id` is a shipped one (or another file's) is skipped: it can never replace one.
- It is listed under `integrations:` and enabled like any other. In Configure, its card is marked as custom.
- Files only ever come from that folder: never an upload, never a URL.

> **A folder file runs inside Holm, with Holm's access.** It can read every user's stored keys and tokens for every integration, the database and the encryption key. Only put files there you wrote or have read line by line, and keep the folder writable by you alone.

### Shipping one with Holm

A built-in integration is the same file in `src/lib/server/integrations/`, imported in `index.js` and added to `BUILT_IN`, with an example block under `integrations:` in `config.example.yml` and a row in the table at the top of this page.
