# Integrations

Holm has two kinds of app support.

- **Tiles** work with any app that has a URL. List it under `apps:` in `config.yml` and Holm looks up its icon by name from [Dashboard Icons](https://github.com/homarr-labs/dashboard-icons) or [Simple Icons](https://simpleicons.org). No fixed list applies. See [configuration.md](configuration.md#apps).
- **Integrations** let users search *inside* an app from Holm's search bar, with each user's own credentials.

## Supported integrations

| App | What you can search | How users connect | Default scope |
|---|---|---|---|
| Immich | Photos and videos (smart search); a photo opens whole and a video plays, with when and where it was taken and who is in it, and **Download original** | URL + API key (`user.read`, `asset.read`, `asset.view`, `asset.download`; a key without `asset.download` searches but can't download) | `!photos` |
| Paperless-ngx | Documents (full text); a document opens with its correspondent, type, date, pages, tags and notes, and **Download** | URL + API token | `!d` |
| Nextcloud | Files, pictures as tiles; a file opens with its type, size, day, folder and **Download**, and an image whole | URL + username + app password | `!f` |
| Jellyfin | Movies, shows and music | Quick Connect sign-in, no key to copy | `!jf` |
| Planka | Cards, by name (cached up to 5 minutes, `cache_ttl`); a card opens with its board, list, people, labels, due date, task lists and comments | URL + API key | `!p` |
| Karakeep | Bookmarks (full text); a bookmark opens with the page's image, site, author, dates, note, tags and summary; under `!b`, tags and lists to search inside | URL + API key | `!b` |
| Linkwarden | Links by name, URL, description and tags (full text with Meilisearch); a link opens with its screenshot, site, collection, date, tags and description | URL + access token | `!lw` |
| Plex | Movies, shows and music | Code at plex.tv/link, no key to copy | `!plex` |
| Navidrome | Artists, albums, playlists and songs; optional player for songs, albums and playlists | URL + username + password (only a derived token is kept) | `!nd` |
| Audiobookshelf | Audiobooks and podcasts; one opens with its cover, progress, genres, author, narrator, series and description | URL + API key (before 2.26, the account's API token) | `!abs` |
| Mealie | Recipes; a recipe opens in full, with its photo, ingredients and steps | URL + API token | `!r` |
| Seerr | Movies and shows: play what's there, request what isn't | Automatic through Jellyfin or Plex; otherwise a Quick Connect code | `!sr` |
| Calendar (CalDAV) | Events, by title, a month back to a year ahead; an event opens the calendar's web page where there is one (Nextcloud, iCloud, Fastmail, or a web address you set), otherwise its time, place and **Join call** in Holm; optional reminders on the page, which say when the calendar is unreachable | URL + username + app password | `!cal` |
| Miniflux | Articles from the user's feeds (full text); an article opens in full and is marked read in Miniflux, with **Star** and **Read** buttons | URL + API key | `!rss` |
| Komga | Comics, manga and book series (full text); a series opens with its cover, genres, writer, publisher and summary | URL + API key (Komga 1.20 or later) | `!komga` |
| Kavita | Manga, comics and book series; a series opens with its cover, genres, writer, publisher and summary | URL + Auth Key (Kavita 0.8.9 or later) | `!kavita` |
| Papra | Documents, by name and content; a document opens with when it was added, its type, size and tags, and **Download** | URL + read-only API token + organization ID | `!papra` |
| Thingport | 3D models, which open with their picture, tags, maker, licence, files and description; under `!tp`, collections and tags too; "More" opens Thingport's results page | URL + API token | `!tp` |
| Memos | The user's own memos (full text), with tags, date and checklist progress; a memo opens in full, and its checklist boxes tick from Holm | URL + access token (Memos 0.26 or later, 26.10's `/api` included) | `!memo` |
| Plane | Work items, by title or ID (`WEB-42`), across the workspace's projects; a work item opens with its state, priority, assignees, labels, due date and description | URL + workspace + API key (Plane 1.1 or later) | `!plane` |
| GitHub | The user's repos (name, description), plus issues and PRs they're involved in, as one short section; under `!gh`, Issues, Pull requests and Repositories sections. An issue or PR opens with its state, people, labels, branch and changes, its text and comments; a repository with its README. Issues are searched once typing pauses, since GitHub allows 30 searches a minute | Read-only fine-grained token. A token covers one owner's repos (the user or one org) plus all public repos, so private repos of other owners don't show | `!gh` |
| Gitea | Repos, issues and PRs the token can see (title, name, description), as one short section; under `!gt`, Issues, Pull requests and Repositories sections; they open as GitHub's do | URL + read-only access token (Read on repository, issue and user) | `!gt` |
| Invidious | YouTube videos, in a row of 16:9 tiles under the posters; Enter opens the video on the Invidious server | Nothing: one server for everyone, set by the operator in `config.yml` (`integrations.invidious.default_url`) | `!yt` |
| Vikunja | Tasks, by title, across every project, open ones first; under `!vk`, the typed text creates a new task in the user's Inbox; a task opens with its project, due date, priority, labels and assignees, and a checklist in its description can be ticked | URL + API token (Settings → API tokens: tasks → read, create and update; projects → read; other → user). Inbox and project names are cached 5 minutes per user, `cache_ttl` | `!vk` |

Integrations are marked Alpha in the UI. The widgets so far are Navidrome's player and the Calendar's reminders.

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
      widgets: false                          # Navidrome's player, the Calendar's reminders
```

The key (`immich`) must match the adapter id. If an app in `apps:` has the same `id`, the integration uses that app's icon. A block without `enabled` counts as enabled.

Each user's **Search provider** switch on an integration's card keeps it out of plain search; its `!` shortcut (`!gh`, `!gt`, …) still searches it.

Plain search puts the user's own results first and keeps the rest small. The **Top hit** is the one result of their own whose title holds every word typed (none when two tie), or, when nothing of theirs came back, a YouTube, Seerr or article result titled exactly the query. Their own apps follow, then **Movies & TV**, YouTube and articles. YouTube keeps its row only when a video's title holds a word typed, articles show up to three whose title has the words, Seerr only titles with the words side by side (titles in Jellyfin or Plex show in full), and Photos is always one line, since Immich's smart search returns its nearest photos for any query; Enter on that line shows them in place. Whatever is cut becomes one line under **More for …**, with its count and `!` shortcut, and Enter searches that app alone. An app that couldn't search drops to one grey line at the bottom, with **Configure** when its key was rejected, and a search nothing matches says so. Plain search filters everything an app sent before it cuts a row to its size, so a match past the first six still shows. Scoped with its `!` shortcut, an app shows everything it sent, up to 24, wrapped into rows, and the chip in the box names the app with its icon (Invidious's reads YouTube). List rows start with their app's icon (issues and pull requests keep their state glyph, and an app without an icon gets its kind's) and end with what they are (Document, File, Folder, Card, Article). Pictures in Nextcloud matched by their file name, so they stay in view as picture tiles at the top of Files, each with the Nextcloud mark in its corner and its name and folder under it (a picture Nextcloud has no preview for stays a row, and one that is the top hit shows its preview in place of the app's icon): one row, up to six, the last a **+N more** tile that searches Files alone (`!f`) when there are more. ↑↓ take the row as one step, ←→ move along it, and Enter opens the tile you're on; the mouse wheel scrolls a sideways row sideways, then the list once the row ends, but only a scroll that began on the row: one that began on the list passes over it.

**Set `default_url` for every integration.** The server then uses that URL for every user, whatever the browser sends, including for connections saved before it was set. Without it, users may enter any `http:` or `https:` URL, and Holm, not the browser, makes the requests, so it can reach hosts inside your network; Holm logs a warning at startup for each integration without one.

**`groups:` limits an integration to some users**, matched like `groups:` on an app: users in at least one of those OIDC groups. One name on its own is a list of one.

```yaml
integrations:
  github:
    groups: admins
```

Anyone else doesn't get it in Configure and can't connect, search or use it: the server refuses every request about it, and its widgets get nothing from it. An integration that signs in through another one (Seerr through Jellyfin or Plex) can't borrow a connection the user can't use. Leaving `groups` out lets everyone use it; an app with the same id doesn't lend it its `groups`. With auth off everyone is a guest with no groups, so an integration with `groups` is hidden from everyone. Someone who connected it and then leaves the groups keeps their saved connection, unused, and it works again if they rejoin.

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

Navidrome has the first widget, a **Player**. The operator allows it with `surfaces: { widgets: true }` under `navidrome`, and each user turns it on with the **Player** switch on their Navidrome card; it starts off. Search also finds the user's playlists whose name contains the query, shown as `Playlist · 42 songs`. An album or playlist opens a detail view: its cover, artist or owner, year, length and genres, over its songs, numbered, with each one's artist and length. With the player off, a song opens its album in Navidrome like any other result, and the detail view only lists the songs. With it on, a song plays in Holm itself: clicking it, or Enter, starts it in a small pill-shaped player at the bottom middle of the page, with the cover ringed by how far along the song is, the title, artist, time played and length, and play/pause, stop and **Volume**, which opens a slider with mute (on iPhone, where Safari ignores a page's volume, **Volume** only mutes); the search, or the detail view it was played from, stays open. Hovering over the pill, tabbing onto it or tapping it grows it into a card, the same width and corner curve, with a larger cover, the song, artist and album, a seek bar with the time played and the time left, and **Stop**, **Previous**, play/pause, **Next** and **Volume**. **Previous** goes back to the start of the song, and a second press within 3 seconds goes to the song before. On a phone the card opens over a dimmed page and a tap outside closes it; the keyboard opens it with play/pause focused, and Escape, or tabbing out, closes it. The song, its cover and these controls also show on a phone's lock screen and answer the keyboard's media keys. Reloading the page brings the song back where it was, paused, with one tap to carry on (browsers don't let a page start sound on its own before it's been clicked); this is per tab, and **Stop** clears it. An album or playlist plays from its detail view: **Play**, or Enter, starts it from the top, and clicking one of its songs starts the album or playlist there. An album plays in track order and a playlist in its own order, moving to the next track on their own and stopping after the last; **Stop** ends the whole album or playlist. While a playlist plays the player adds **Shuffle**, between play/pause and stop: it shuffles every track after the current one and jumps straight to the first of the new order, so tapping it right after starting a playlist gives a random song. It's an action, not a switch, so each tap reshuffles; in the card it sits top right. A song that can't be played is skipped, with "Skipped: <song>" on the pill for a moment; only when there's nothing after it does the player say it couldn't play the song. Picking another song, album or playlist replaces what's playing. **Open in Navidrome**, or ⌘-click, still opens it, and so does ⌘↵ on a song; on an album or playlist, where Enter opens its details, ⌘↵ plays it at once, and in its detail view Enter plays with or without ⌘. If an album or playlist can't be loaded, its card or its detail view says why. The audio comes through Holm's proxy with the user's own token, as the original file, so the browser has to support its format (MP3, AAC, FLAC and Ogg play everywhere; ALAC only in Safari).

The Calendar works with any CalDAV server: Nextcloud, Radicale, Baïkal, Stalwart, Fastmail, iCloud and others. The user gives the address their calendar app uses (for Nextcloud, `https://<host>/remote.php/dav`; a server root or a single calendar's URL works too), a username and an app password. Holm finds every calendar that holds events and skips task lists. Search matches event titles from 30 days back to a year ahead, upcoming events first, with recurring events listed once per occurrence; picking one opens the **Calendar web address**, under **Advanced** on the card. That is optional: for Nextcloud, iCloud and Fastmail Holm knows the calendar page, and anywhere else without one (Stalwart has no web calendar) picking an event shows its details: time, place and notes (its links clickable), a **Join call** button when the event has a video call link, with a chip naming the service (Stalwart, Nextcloud, iCloud, Fastmail) when Holm can tell it from the URL. Google Calendar has no app passwords for CalDAV, so it needs a sign-in of its own and isn't supported yet. The app password is stored encrypted like any other key. Holm follows the server's redirects only to the same origin or the same host over https, plus, for iCloud, to the account's own `pNN-caldav.icloud.com`, so the password never goes anywhere else. Changing the web address keeps the app password; changing the CalDAV URL to another server asks for it again. Recurring events rely on the server expanding them (CalDAV's `expand`), as Nextcloud, Radicale, Baïkal, Stalwart and Fastmail do (iCloud is untested); on a server that doesn't, a series shows up nowhere rather than only its first occurrence. Stalwart leaves the reminders out of the occurrences it expands, so for events that come back without one, Holm reads the stored event and gives each occurrence its reminders.

A user with calendars in more than one place (say iCloud for the family and Fastmail for work) adds the others with **+ Add account** under **Accounts** on the Calendar card, up to five more, each tested before it's saved. Each account is a row that opens its settings on click. Search and reminders read every account, and one that can't be reached is left out rather than hiding the rest. Each account's app password is stored encrypted and kept to its own server, like the first one's; disconnecting the Calendar removes them all. Each account has a **Color**, picked from the Mac's swatches (blue for the first, and a color none of the others has for each one added): its events show a calendar icon tinted with it in reminders.

The Calendar's widget is **Reminders**. The operator allows it with `surfaces: { widgets: true }` under `caldav`, and connecting a calendar turns it on; each user can turn it off with the widgets switch on their Calendar card. That card still lists **Upcoming events** too, but since 0.13.0 the page shows no event under the clock.

With **Reminders** on, Holm shows each event's own reminders on the page, at the times set in the calendar app (15 minutes before, a day before, and so on); an event with no reminder set gets none. The page asks Holm for what's due in the next day every 5 minutes and when the tab comes back into view, so a reminder added in the calendar shows up within about 5 minutes. Each one appears in the bottom-right corner (on a window narrower than 1024 px, above the player while a song is playing) with the title, how soon it starts, the place, **Join call** for an event with a video call link, **Open**, **Snooze** and **Dismiss**. It shows in every open Holm tab and stays up, through reloads, until dismissed; dismissing or snoozing it in one tab clears it in all of them. **Snooze** brings it back in 10 minutes, or when the event starts if that's sooner, as the Mac's Calendar does. One that fell due while the page was closed still shows when it opens, as long as its event isn't over. Reminders that only send email are left to the calendar server.

Navidrome asks for a password once. Holm computes the Subsonic token `md5(password + salt)` with a random salt and stores the salt and token, encrypted at rest, never the password. The token works for the Subsonic API until the password changes, and anyone holding the salt and token can try to brute-force a weak password, so use a strong one. Changing the username asks for the password again.

An integration's widgets switch is also in **Configure → Widgets**. Once an integration with `surfaces.widgets` on is connected, it appears there next to Clock, Weather and Search, and both places flip the same switch.

After connecting, results from the app appear in the search bar. Typing `!<shortcut>` searches only that app.

## Security

- **Per-user credentials.** Each user connects with their own key, so search results respect that user's permissions in the app.
- **Encrypted at rest** with AES-256-GCM. Set `HOLM_SECRET_KEY` to 32 bytes, hex or base64 (`openssl rand -hex 32`). Without it, Holm generates `.integrations-key` next to the database, so anyone with a copy of the data directory also has the key. See [configuration.md](configuration.md#integration-credentials).
- **Never sent back to the browser.** API responses redact secret fields. Thumbnails and previews are fetched through Holm (`/api/integrations/<id>/proxy/…`), so the key never appears in an `<img src>`. The proxy passes on images, audio and video only (other binary replies only as a download).
- **Tied to their server.** Changing a connection's URL to another server (a different scheme, host or port) drops its stored key or token, so the new host has to be signed in to afresh.
- **Disconnect** deletes the stored credentials. A Seerr connected through Jellyfin or Plex is linked to it: disconnecting that Jellyfin or Plex disconnects Seerr too, and connecting it again brings Seerr back. A Seerr signed in with a code stays connected. A disconnected Seerr stays disconnected rather than reconnecting through Jellyfin or Plex on its own; **Sign in** on its card brings it back, and so does connecting Jellyfin or Plex again, through Jellyfin or Plex when it can and with a code otherwise. Jellyfin also revokes its token. To revoke a Plex sign-in, remove the "Holm" device under **Authorized Devices** in Plex. A Seerr code sign-in through plex.tv/link appears there as "Holm (Seerr sign-in)"; Holm doesn't keep that token, but Seerr saves it as the user's Plex token, so removing it leaves Holm alone and can stop Seerr's own Plex features for that user, such as watchlist sync.

## Adding an integration

An integration is one JavaScript file. Holm loads it at start, checks it, and from then on the settings form, the search bar and the detail view find it on their own: no other file changes. This section builds one for [Linkding](https://linkding.link), a bookmark manager, in four steps, from an empty folder to a search result that opens a detail view. Each step ends with what you should see.

You need:

- A Holm you can restart, and access to its `config.yml`.
- A Linkding, and its API token: **Settings → Integrations → REST API**. For a throwaway one, `docker run -d -p 9090:9090 sissbruecker/linkding:latest`, then create a user with `docker exec -it <container> python manage.py createsuperuser`, sign in at `http://localhost:9090` and add three bookmarks, two of them with a word in common in their titles ("Sourdough starter" and "Sourdough loaf", say).

### Step 1: a folder Holm reads

Make a folder named `integrations` next to `config.yml`, and point Holm at it. The `integrations:` block enables the integration you are about to write; Holm ignores it until the file exists.

```yaml
integrations_dir: ./integrations     # relative to config.yml

integrations:
  linkding:
    default_url: "http://localhost:9090"   # your Linkding's URL, as Holm reaches it
```

With Docker, mount the folder next to the config, in `docker-compose.yml` under `volumes:`:

```yaml
      - ./integrations:/app/integrations:ro
```

and use the address the container reaches Linkding at for `default_url` (not `localhost`, unless both run on the host network).

Restart Holm. **You should see:** nothing new yet. A folder that can't be read logs `[integrations] can't read integrations_dir …`. Holm skips the folder when the database is off (`database: { enabled: false }`), since integrations store each user's key in it.

### Step 2: the smallest file Holm accepts

Save this as `integrations/linkding.js`:

```js
// Linkding: search your bookmarks from Holm's search bar.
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
	}
});
```

What each part does:

- The file **default-exports a function**. Holm calls it once with the toolkit (`auth`, `fields`, `image`, `download`, `HttpError`) and checks what it returns.
- **`contract: 1`** is the version of the contract the file is written to. Holm refuses a file written to another one.
- **`id`** must match the key under `integrations:` in `config.yml`: lowercase letters, digits and dashes, starting with a letter, 32 at most. **`shortcut`** is what users type after `!` to search this app alone (`!ld`).
- **`auth`** says how requests sign in. `auth.token('token')` sends `Authorization: Token <the token field>`, which is what Linkding wants. The others: `auth.bearer(key)`, `auth.header('x-api-key', key)`, `auth.basic(userKey, passwordKey)`, `auth.cookie(key)`.
- **`configSchema`** is the connect form. `fields.url('Linkding')` is the URL field, pre-filled from `default_url`; `fields.secret(key, label)` a key the browser never gets back.
- **`test`** runs when the user presses **Test** and before **Connect**: Holm checks the required fields are filled, calls `path` with the user's key and shows `ok(reply)`, or `rejected` for a 401 or 403.

Restart Holm. **You should see:**

- In Holm's log: `[integrations] loaded linkding from linkding.js`. A file that doesn't fit the contract logs `[integrations] skipped linkding.js:` and the reason, such as `search section bookmarks sets kinds, which is not a search option`, and the rest of Holm runs on.
- Under **Configure → Integrations**, a **Linkding** card with a **Custom** pill. Open it, paste the token and press **Test**: it reads "✓ Connected — 3 bookmarks" (your count). Press **Connect**: Holm saves the connection, closes the card, and the card shows a green **Connected** pill. The search bar doesn't ask Linkding anything yet.

### Step 3: a search result row

Add a search section. This is the first complete worked example, the whole file:

```js
// Linkding: search your bookmarks from Holm's search bar.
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
						title: b.title || b.website_title || b.url,
						subtitle: b.url,
						href: b.url,
						tags: b.tag_names.slice(0, 3)
					})),
					more: `${api.base}/bookmarks?q=${encodeURIComponent(query.trim())}`
				};
			}
		}
	}
});
```

- **`searchProviders`** holds one section of the search bar per key. `query` gets what was typed (`query`), how many results to send (`limit`, 24 from the search bar) and `api`, the app's API at the user's URL with their key: `api.get(path, { query })` returns the parsed JSON and throws for a reply that isn't 2xx. Paths start with `/`, so the key only ever goes to the app. Holm asks only once three characters are typed, and gives `query` 8 seconds to answer.
- **`kind: 'bookmark'`** is the section's [result type](#result-types-and-detail-shapes): its layout (a list), its place among the sections, the word at the right of each row and, in step 4, the shape of the detail view. A section is laid out and placed by its first result's type, so a result with a different `meta.kind` at the top changes the section. Pick the closest of the types in the table below; a kind that isn't one fails the check at start.
- Each **result** needs `id`, `title` and `href`, where a click goes. `subtitle` is a quieter line beside the title (under it on a phone) and `tags` up to three small tags on the row (strings).
- **`more`** is where "More in Linkding" goes when there are more results than the section shows.

Restart Holm, open the search bar and type the word two of your bookmark titles share. **You should see:**

- A **Bookmarks** section among your own apps' results, under documents, files, events and cards and above Movies & TV, YouTube, photos and articles. A plain search shows six of a section's results; the rest are one keypress away under "More in Linkding". If another connected app also has a section named Bookmarks (Karakeep), the heading reads "Linkding · Bookmarks".
- Each row has Linkding's icon, the title with the URL beside it, up to three tags, and "Bookmark" at its right. On a screen under 768 px wide the URL sits under the title, and the tags and "Bookmark" are hidden.
- Clicking a row, or Enter on it, opens the bookmark in a new tab. ⌘K on a row lists its buttons: Open, Open in this tab (⌘↵) and Copy link (⌘⇧C).
- Now type a word only one bookmark has in its title. That bookmark is the **Top hit**, first in the list, and leaves the Bookmarks section; with no other match, the section isn't drawn. The rule: the query is three letters or more, and exactly one of your own results has a title in which every typed word starts a word ("sour" counts for "Sourdough", "dough" doesn't). There is no Top hit when an app on the dashboard matches the query that well, and a calculator or conversion answer stays above it.
- `!ld` plus a word searches Linkding alone, with the chip in the box naming it, and shows up to 24 results.
- If Linkding is down, a plain search shows a grey line at the bottom saying the search failed; if the token was refused, the line has **Configure**. Under `!ld` the same error is red, under the Bookmarks heading.

### Step 4: a detail view

A result with `detail` opens a detail view in the search panel instead of `href`, and Holm asks the file's `details` for what to show. This is the second complete worked example, the whole file again:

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
						title: b.title || b.website_title || b.url,
						subtitle: b.url,
						href: b.url,
						tags: b.tag_names.slice(0, 3),
						detail: { id: String(b.id) }
					})),
					more: `${api.base}/bookmarks?q=${encodeURIComponent(query.trim())}`
				};
			}
		}
	},

	async details({ api, params }) {
		if (!ID.test(params?.id || '')) return null;
		const b = await api.get(`/api/bookmarks/${params.id}/`);
		return {
			title: b.title || b.website_title || b.url,
			facts: [new URL(b.url).hostname, { label: 'Added', at: b.date_added }],
			chips: b.tag_names,
			markdown: b.notes || b.description || b.website_description,
			fields: [
				{ label: 'Status', value: b.is_archived ? 'Archived' : b.unread ? 'Unread' : 'Read' },
				{ label: 'Changed', at: b.date_modified },
				{ label: 'Shared', value: b.shared ? 'Yes' : 'No' }
			]
		};
	}
});
```

What changed from step 3: each result carries `detail: { id }`, and the file has a `details` function.

- **`detail`** is any small object. The browser sends it back when the result is opened, and `details` gets it as `params`. Because it comes from the browser, check it before use (here: digits only) and return `null` for anything else; the view then shows an error ("Invalid title") in place of the content.
- **`details`** returns the view's content as named blocks. Holm lays them out by the result's type: a `bookmark` opens in the **task** shape, the text on the left with a pane of `fields` on the right.

Restart Holm, search, and click a bookmark. **You should see:**

- A click or Enter on a row now opens the detail view in place of a new tab. In the row's ⌘K menu, **Show details** comes first; Open is still there.
- At the top, "Linkding / Bookmark" after a small monochrome Linkding mark (the rows keep the colour logo), then the title.
- Under it the facts line ("links.example.com · Added 3 days ago"), then the tags as plain words with a dot between them, six at most and then "+N".
- The notes (or description) rendered as Markdown (bold, links, `- [ ]` as a checkbox), with a pane on the right: Status, Changed, Shared.
- **Open** beside the title, which opens the result's `href`. Esc or ← goes back to the results.

#### Optional: a button that writes

A result can carry one action, which shows in its row's **Actions** menu (⌘K) and in the detail view as a filled button before **Open**. Add `action` to each result in `query`:

```js
						detail: { id: String(b.id) },
						action: { key: 'archive', label: 'Archive', params: { id: String(b.id) } }
```

and an `actions` map after `details`. In the step 4 file, `details` ends with a `}` and nothing after it: put a comma after that brace, then paste:

```js
	actions: {
		archive: {
			async run({ api, params }) {
				if (!ID.test(params?.id || '')) return { ok: false, message: 'Invalid bookmark' };
				await api.post(`/api/bookmarks/${params.id}/archive/`);
				return { ok: true, message: 'Archived' };
			}
		}
	}
```

`params` come from the browser too, so check them.

**You should see:** on a row, **Archive** in its **Actions** menu (⌘K). Running it from there puts a small grey chip with `message` on the row ("Archived", or the failure's message), and once it worked the entry leaves the menu. In the detail view, **Archive** is a filled button before **Open**; once `run` returns `ok` it shows `message` greyed out, with a clock glyph. The rest of the view isn't reloaded, so the pane's Status still reads Unread until the bookmark is opened again. A failure shows `message` in red.

### Result types and detail shapes

A result's type is its section's `kind`, or its own `meta.kind` where that differs. The type sets the section's layout and place, the word at a row's right, the glyph where a row has no app icon (and the state glyphs of `issue` and `pr`), and the detail view's shape (`view`) and picture (`art`). A list row otherwise shows the app's icon. The types are one table, [`resultTypes.js`](../src/lib/integrations/resultTypes.js); a new type is a change to Holm, not to an integration.

| `kind` | Row in search | Detail shape (`view`, `art`) | What the user sees in the detail view |
|---|---|---|---|
| `document` | list row, "Document"; first section | viewer | A drawn page naming the file type, from the field with `role: 'file'` ("PDF"); never the file itself, and `photo` and `thumbnail` are ignored. A slim pane on the right with the title, facts, chips, `fields` and the buttons at its foot |
| `note` | list row, "Note"; first section | column | One readable column: title, facts, chips, then the text |
| `file` | list row, "File" | viewer | `photo` whole if sent, else the `thumbnail`, else no picture; the same slim pane. A `role: 'file'` field is only a row here: for the drawn page, give the result `meta.kind: 'document'`, as Nextcloud does |
| `image` | picture grid, after YouTube; in a list section of another kind (Nextcloud's files), a tile above its rows, with a `thumbnail` | viewer | The picture whole (`photo`), the pane beside it |
| `folder` | list row, "Folder" | column | One column |
| `event` | list row, "Event" | event | A day tile (`day`) beside the title, when and where under it |
| `card` | list row, "Card" | task | Text on the left, a pane of `fields` on the right |
| `bookmark` | list row, "Bookmark" | task | As `card` |
| `model` | list row, "Model" | cover | The art (`thumbnail`) beside the title, the body under both, a pane of `fields` beside the body |
| `collection`, `tag` | list row | column | One column. Usually used for `filter` results that scope the search rather than open |
| `media` | poster; Movies & TV with `shelf: 'video'` | cover, poster art | A 2:3 poster (square with `meta.square`), `backdrop` behind the title, `tagline`, `text`, `cast`; a pane only with three `fields` or more |
| `music` | compact cover-and-title cards | cover, poster art | As `media` |
| `video` | 16:9 tiles, `meta.duration` on the art and `meta.info` under the title | column | One column; `video` plays a stream proxy in place of `photo` |
| `recipe` | list row, "Recipe" | cover, `hero` art | The dish, `photo` cropped across the head (`thumbnail` isn't shown), `stats` (times), `recipe` (ingredients beside the steps) |
| `article` | list row, "Article" | reader, `icon` art (the feed's icon by the title) | One column the whole view scrolls, without rows: the article's `html`, `toggles` such as Star and Read |
| `repo` | list row, "Repository" | column, with `pane` | One column, with a pane of `fields` as a task's |
| `issue`, `pr` | list row, with a glyph per `meta.status` (`Closed`; `Merged`) | task | As `card` |
| anything else | list row, file glyph, after the user's other apps | column, `poster` art | One column |

Two rules hold in every shape. A task, a cover or a `repo` gets its pane only with two `fields` or more (three for a `media` or `music` poster); with fewer, the rows sit under the title, or under the chips on a poster. A viewer always has its pane. With a pane, the buttons sit at its foot, under the rows. Without one they sit at the head's right, level with the title, except on a poster, a recipe or an article, which keep them under the chips or the source.

What `details` can return, by where it shows. Every key is optional but `title`; the full list is `Details` in [`_types.js`](../src/lib/server/integrations/_types.js). A block with none of its keys isn't shown.

| Key | What it is | Where it shows |
|---|---|---|
| `title` | The view's title; left out, the result's | Top |
| `thumbnail` | Art beside the title (cover, but not a recipe), or the title's icon (article); left out, the result's | Head |
| `backdrop` | A film's or show's wide band | Behind the title of a poster cover, the poster over its foot |
| `photo`, `video` | The item's own picture; a video (a `stream` proxy URL) with `photo` as its poster. The video plays only with a `photo` or a thumbnail for it to sit in | Whole, in place of the art; a recipe's dish, cropped across the head |
| `facts` | Strings, or `{ text, color, warn, href, progress }`, `{ text, icon: 'pin' }` (a pinned memo), `{ label, at }` for a time ("Added 3 days ago") or `{ rating, outOf }` for stars | One quiet line under the title. A fact that repeats a field's value, or the type's name, is left out |
| `chips` | Strings, plain chips (genres, tags; six show, the rest fold into "+N"); or `{ text, color, initials, label }`, with `initials` for a person, on a line of their own | Under the facts |
| `stats` | `{ label, value }` figures | A row under the chips (a recipe's times) |
| `fields` | `{ label, value }`, or `at` for a date; `note`, `title`, `chips`, `role` | The pane, or under the title without one. `role: 'body'` reads with the text instead; `role: 'file'` names a document's file type. An `article` shows only the `role: 'body'` ones |
| `markdown` or `html` | Formatted body text, sanitized in the browser | Rich block |
| `checklist` | `{ key, params }`: the text's task boxes become live and run `actions[key]` | Rich block |
| `recipe` | Ingredients and steps, with `servings` or `makes` | Body |
| `tracks` | An album's or playlist's songs, `{ title, artist, album, duration, stream, cover }` as `meta.track` | Numbered list in the body; with the player on, a click plays the result's `meta.queue` from that song |
| `comments` | `{ author, at, html }` | Under the text, in the order sent: sort them yourself |
| `tagline`, `text`, `cast` | A film's line above the text; plain body text, shown as sent with its links clickable; its credits | About block, in the body |
| `day` | `{ month, date, weekday }` | The day tile of an event |
| `call` | A video call link, `https:` only | **Join call · <host>** after Open, with a video-call icon (an event's) |
| `download` | `{ href, name, label, refused }`: `href` is one of the file's `download()` proxies | **Download** button after Open |
| `toggles` | `{ key, label, on, params }` | On/off buttons after Open; each runs `actions[key]` with `params` plus `{ on }` |

The view's own **Open** comes from the result's `href` and is always there when the result has one.

### Reference

The steps above use the parts most integrations need. The rest, in the same file:

- **Every top-level key** is checked at start: `contract`, `id`, `name`, `icon`, `shortcut`, `description`, `auth`, `baseUrl`, `configSchema`, `test`, `signIn`, `signOut`, `linked`, `actions`, `details`, `queue`, `prepareConfig`, `searchProviders`, `proxy`, `widgets`, `shared`, `multiAccount`, `widgetsOnConnect`, `reminders`, `upcoming`. The same goes for the keys inside a field, its `helpUrl` and `options`, `test`, `signIn`, each search section, action, proxy and widget, and the argument of `image({ … })` and `download({ … })`. Any other key, a typo such as `searchProvider` or `rejectd` included, fails the check with the place and the key named. What `query`, `details` and the other calls return isn't checked: a misspelled key on a result or a detail is ignored.
- **`icon`**: left out, the [Dashboard Icons](https://github.com/homarr-labs/dashboard-icons) entry named like the `id` (`di:linkding`), or the name's first letter if it has none. Set it for another icon (`di:paperless-ngx`, a path), or to `null` for none. An app in `apps:` with the same id gives its own icon instead.
- **`fields`**: `fields.url(name)`, `fields.secret(key, label)`, `fields.apiKey()` (a secret named `apiKey`), `fields.text(key, label)`. All four make a required field; add `required: false` for an optional one. Each takes extra keys: `help` (Markdown), `helpUrl: { path, label }` (a link to that page on the app), `advanced` (folded under Advanced), `placeholder`, `default`, `required`, `hidden` (stored but never shown, filled by `signIn`) and `trim` (`false` where spaces matter, a password). Write a field out in full for anything else (`type: 'color'` with `options`, say).
- **`test`**: as an object, `{ path, ok, rejected, check, method, body }`: `{field}` in `path` is that field's value, and `check(config)` returns a message for a malformed value. A 200 that isn't JSON fails, since it is usually a sign-in page in front of the app. Write `async test(ctx)` returning `{ ok, message }` when the app needs more.
- **`ctx`**: every call into the file but `prepareConfig` (which gets `{ config }` only) gets `config` (the user's stored config), `api`, `fetch` (for any other host, with no auth, bounded by the request's deadline) and `proxyUrl(key, id)`. `api.get`, `post`, `put`, `patch` and `delete` return parsed JSON and throw `HttpError` (with `status`) for a reply that isn't 2xx; `api.fetch(path, init)` returns the Response as it is; `api.base` is the app's URL, for links. For a fixed host instead of the `url` field, set `baseUrl` (GitHub: `'https://api.github.com'`).
- **Search section options**: a section sets only these; anything else fails the check:

  | Option | |
  |---|---|
  | `label` | The section's title |
  | `query(ctx)` | Returns `{ results, more? }`; `ctx` adds `query`, `limit`, `timeZone`, and `filter` inside a picked filter |
  | `kind` | A result type: the section's layout, its place before results arrive, and the type of each result that sets no `meta.kind`. Once results arrive, the first one's type lays the section out |
  | `shelf: 'video'` | Joins the shared Movies & TV row |
  | `only: 'scoped'` | Asked only once the user scopes the bar to this app (`!ld`) |
  | `only: 'plain'` | Asked only in an everyday search. Left out, the section is asked in both |
  | `filters: true` | Searches inside a picked tag or list (below) |
  | `delay` | Ms to wait after typing stops, for an API with a tight rate limit |
  | `failMessage(config)` | Shown instead of "Search failed: …" |

- **Results**: a plain search shows six of a section's results (eight posters), a scoped one up to 24. Each is `{ id, title, href }`, and optionally `subtitle`, `thumbnail`, `tags` (strings), `openLabel`, `original` (the page itself when `href` is the app's copy, for an "Open original" button), `detail`, `action`, `filter` and `meta`. `meta.kind` overrides the section's kind, `meta.status` is a short badge (and picks an `issue` or `pr` glyph), `meta.type` names the item in the detail view's breadcrumb where its kind doesn't (`Podcast`), `meta.square` makes a cover square, `meta.color` tints the type's glyph where a row shows one, and the detail view's art, `meta.progress` (`{ done, total }`) shows "2/5 done". The rest of `meta` is for media and music; see `SearchResultItem` in `_types.js`.
- **`image`**: a proxy for the app's images, so the browser never sees the key: `proxy: { thumbnail: image({ match: /^\d+$/, path: (id) => `/api/items/${id}/thumb` }) }`. Results point at it with `ctx.proxyUrl('thumbnail', id)`. `match` checks the id; `url` instead of `path` fetches from a fixed public host, without auth. The proxy passes images, audio and video.
- **`download`**: the same for a file to save, of any type: `proxy: { file: download({ match: /^\d+$/, path: (id, query, config) => `/api/items/${id}/file` }) }`. Holm always sends it as an attachment, and a 401 or 403 from the app reaches the browser as a 403 with no body. A `details` reply's `download: { href: ctx.proxyUrl('file', id), name, label, refused }` adds the **Download** button; `refused` is the line shown when the app refuses the key.
- **Filters**: to let people search inside a tag, list or folder once they've scoped to the app, add a section whose results carry a `filter`, and mark the section that searches inside it `filters: true`:

  ```js
  	tags: {
  		label: 'Tags',
  		kind: 'tag',
  		only: 'scoped',
  		async query({ api, query }) {
  			return { results: [{ id, title: '#recipes', href, filter: { label: '#recipes', params: { tag: 'recipes' } } }] };
  		}
  	},
  	bookmarks: {
  		label: 'Bookmarks',
  		filters: true,
  		async query({ api, query, filter }) {
  			// filter is the picked result's filter.params, sent back by the
  			// browser: check it. query may be empty: list what's inside.
  		}
  	}
  ```

  The section that returns filters must be `only: 'scoped'`: a `filter` result works only inside the app's scope. Picking `#recipes` turns the chip into `Linkding › #recipes` and asks only the `filters` sections again, with the filter. Typing narrows inside it; Backspace on an empty box or Escape steps back to the app's scope. The row's `href` stays one keypress away as "Open in Linkding" (⌘↵).
- **The rest**: `signIn` for code sign-ins like Quick Connect, `signOut`, `linked` for signing in through another integration, `shared`, `multiAccount`, `widgets`, `reminders`, `upcoming`, `queue` and `prepareConfig`. Each is described in [`_types.js`](../src/lib/server/integrations/_types.js). [`papra.js`](../src/lib/server/integrations/papra.js) is a short built-in; [`seerr.js`](../src/lib/server/integrations/seerr.js) uses most of the contract.

### Limits of a folder file today

What a file in `integrations_dir` can't do yet, as Holm stands:

- **Own or not by kind.** Plain search keeps `video`, `article` and `image` results small, as it does for YouTube, feeds and Immich. One of them is the Top hit only when nothing of the user's own came back and its title is exactly the query, and an `image` never is. A file with the user's own videos, saved articles or photos gets the same treatment, and can't say otherwise.
- **Some looks are tied to exact values.** A toggle keyed `star` gets a star icon; `openLabel: 'Play'` gets a play icon and puts a movie or show among the user's own on the Movies & TV shelf; an `openLabel` starting `Open in ` is reworded to name the app; `meta.status: 'Available'` is hidden next to Play. Toggles keyed `star` and `read` get ⌘S and ⌘⇧R. With `checklist`, a fact reading "N of M done" is rewritten on each tick. `meta.requested` shows a disabled "Requested" in place of the action.
- **No shared helpers, no operator settings.** A folder file can import Node's own modules and nothing from Holm but what the toolkit hands it: not the checklist helpers Memos and Vikunja share, nor the file-type names and sizes in `files.js`. It can't read the operator's `integrations.<id>` block either, so a setting like Planka's `cache_ttl` can't come from `config.yml`. A video proxy that seeks, as Immich's, can be written in the file itself: `stream` is an allowed proxy key.

### From a folder (operator)

- Each `.js` or `.mjs` file in `integrations_dir` is loaded when Holm starts, in name order; restart Holm after adding or changing one. The log says `loaded linkding from linkding.js`, or `skipped linkding.js:` and why.
- It gets the same toolkit and is checked the same way as a shipped integration.
- It may only add an integration. A file whose `id` is a shipped one (or another file's) is skipped: it can never replace one.
- It is listed under `integrations:` and enabled like any other. In Configure, its card has a **Custom** pill, and its form says it isn't part of Holm.
- Files only ever come from that folder: never an upload, never a URL.

> **A folder file runs inside Holm, with Holm's access.** It can read every user's stored keys and tokens for every integration, the database and the encryption key. Only put files there you wrote or have read line by line, and keep the folder writable by you alone.

### Shipping one with Holm

A built-in integration is the same file in `src/lib/server/integrations/`, imported in `index.js` and added to `BUILT_IN`, with an example block under `integrations:` in `config.example.yml`, a row in the table at the top of this page, and its name in the README's list of search integrations.
