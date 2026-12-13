# Holm

**One home page for everyone in the house, with a launcher that searches every app you host.** You set it up once; each person signs in and gets their own start page: their apps, their bookmarks, their wallpaper.

<p>
  <a href="https://github.com/man15h/holm/releases/latest"><img src="https://img.shields.io/github/v/release/man15h/holm?color=f5b942&label=release" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/license-MIT-f5b942" alt="MIT licence">
</p>

![Holm's start page: the weather and date over the clock, the search bar with the apps under it, and the wallpaper's photo credit at the foot](docs/screenshots/dashboard.jpg)

Most self-hosted dashboards are built by one admin, for one admin. Holm is for the *rest* of your household, team or friends: the people who use your server but will never edit a YAML file. They sign in through your existing SSO, get walked through the apps you run, and arrange their own surface without touching anyone else's.

### For everyone in the house, or the team

<img src="docs/screenshots/first-visit.gif" width="100%" alt="Ana's first visit: the welcome, the apps Ana was given, how the house keeps Ana's data private and three tips for staying safe; then Ana's start page, Immich's setup guide, and Configure, where the theme goes light, the transparency solid and the wallpaper changes">
<sub>A first visit that's already set up, then a page to make your own</sub>

### A launcher for the apps you host

<img src="docs/screenshots/search.gif" width="100%" alt="One search finds a calendar event, films, music and videos; a film, the event, a Vikunja task and an Immich photo each open in place in their own layout">
<sub>Search every app from one box, and open what it finds</sub>

### Your apps built in, and any other in one file

<img src="docs/screenshots/integrations.gif" width="100%" alt="Configure, Integrations: app cards marked Connected, down to a Linkding card marked Custom; then a search that finds Linkding bookmarks, and one bookmark's details">
<sub>A custom app gets details too</sub>

More screenshots: [docs/screenshots](docs/screenshots/README.md).

<sub>Mock data. The posters, covers and video stills are made up over CC0 photos from StockSnap.</sub>

## What it does

- **Multi-user from the start.** Every person has their own layout, theme and bookmarks, stored server-side and synced across devices. You curate the catalog; they pick from it.
- **Uses the login you already have.** OIDC with Authelia, Authentik, Keycloak, Zitadel or any provider. Give an app `groups:` and only those groups see it.
- **Each person's own page.** The clock on top, with an optional greeting, then the search and the app grid, placed at the top, center or bottom of the page. Bookmarks, theme (dynamic / dark / light), transparency (clear / frosted / solid) and icon style (colored / monochrome / muted). 375 Unsplash photos as wallpapers, each credited to its photographer at the page's foot (the credit can be turned off), or your own (a folder or a URL pattern, with an optional self-hosted resizer), picked or rotated daily, and shown in the Dynamic theme. Brand tiles, Dashboard Icons and Simple Icons, custom mono icons.
- **A launcher, not just a grid.** Type anywhere (or `⌘K` / `Ctrl+K`) to find apps and run commands: frecency ranking, `!photos`-style scopes, `!settings` / `!theme` / `!wall` commands, instant answers for maths (`12*(3+4)`), unit conversions (`5 km in mi`, or just `72f`) and time zones (`3pm ist in london`), and `/?q=` and OpenSearch so it can be your browser's search engine.
- **Search inside your apps.** One query for "summer" finds a calendar event, a film in Jellyfin, music and photos, each searched with the user's own login and per-user encrypted credentials ([supported apps](#supported-apps)). Their own apps' results come first, with a **Top hit** when one title clearly wins. YouTube, articles and photos stay small: a row, a few titles or one line, and what's cut waits under **More for …**. A refused key says so, with a way to Configure.
- **Details without leaving Holm.** Open a result for its details, laid out for what it is: a film to play, a document to download (⌘D), a task with its checklist, an article to read. A Vikunja task's checklist ticks from Holm and is saved back to Vikunja. A document shows a drawn page for its file type, never the file, with Download beside Open. A Navidrome album or playlist lists its songs; with the player on, a click on one plays from there in a small player at the bottom of the page.
- **Requests.** With Seerr connected, films and shows that aren't on the media server yet can be requested right from the results, as that person. Titles already there play in Jellyfin or Plex.
- **Onboarding for non-technical people.** Someone's first visit is already set up: a welcome, the apps they've been given, and a guide for each. Welcome slides, per-app setup guides with App Store / Play links, and a Markdown privacy policy.
- **Weather** (Open-Meteo) and a configurable fallback search engine.
- **Keeps people up to date.** A "What's new" dialog after each upgrade, and a red dot on Settings when a newer release is out; Configure's About tab names it and shows its notes.
- **Installable PWA.** On phones the search docks above the keyboard.
- **One YAML file.** No admin UI to keep in sync, and branding and fonts are set there too. Apps, branding and most settings reload on save; OIDC, database and key settings, and the folder of custom integrations, need a restart.
- **Small and private.** A single container (amd64 / arm64) with built-in SQLite, so there's no separate database to run. No telemetry. A few features reach public services; [docs/privacy.md](docs/privacy.md) lists them.

## Try it in one command

No identity provider needed; this runs the bundled demo with login turned off:

```bash
docker run --rm -p 3000:3000 -e CONFIG_PATH=/app/config.demo.yml ghcr.io/man15h/holm:latest
```

Open http://localhost:3000. Everyone who reaches the port is the same "Guest", so keep it on your own machine.

## Install

```yaml
# docker-compose.yml
services:
  holm:
    image: ghcr.io/man15h/holm:latest
    ports:
      - "3000:3000"
    environment:
      - HOLM_SECRET_KEY=${HOLM_SECRET_KEY} # in .env: openssl rand -hex 32
    volumes:
      - ./config.yml:/app/config.yml:ro
      - holm-data:/app/data
    restart: unless-stopped

volumes:
  holm-data:
```

1. Copy [`config.minimal.yml`](config.minimal.yml) to `config.yml`, list your apps, and run `docker compose up -d`. It has no sign-in: everyone who opens Holm shares one Guest page, so keep it on your own network.
2. For per-person pages and groups, add the `auth:` block from [`config.example.yml`](config.example.yml) and register Holm as an OIDC client with your provider. The redirect URI is `https://<your-holm-host>/auth/callback`. That block reads `${OIDC_CLIENT_ID}` and `${OIDC_CLIENT_SECRET}`, so Holm won't start until both are set.

Image tags, pinning a version, why Holm refuses to start, and data directory ownership: [docs/install.md](docs/install.md). When you want more, every option is documented in [`config.example.yml`](config.example.yml) and [docs/configuration.md](docs/configuration.md).

## Supported apps

**Tiles: any app.** Anything with a URL can be a tile. List it in `config.yml` and Holm looks up the icon by name from Dashboard Icons or Simple Icons.

**Search integrations**, each with the user's own login: Immich, Paperless-ngx, Nextcloud, Jellyfin, Plex, Navidrome, Audiobookshelf, Mealie, Seerr, Planka, Karakeep, Linkwarden, any CalDAV calendar, Miniflux, Komga, Kavita, Papra, Thingport, Memos, Plane, Vikunja, GitHub and Gitea, plus YouTube through an Invidious server you choose. [docs/integrations.md](docs/integrations.md#supported-integrations) says what each one searches and how users connect it.

**App health** is a health check built into each app tile, supporting Kener, Uptime Kuma, Gatus and Cachet, or a plain URL check; see [App health](docs/configuration.md#app-health).

An integration is one file, and yours can live in a folder Holm reads at start, with no rebuild. [docs/integrations.md](docs/integrations.md#adding-an-integration) walks through writing one, from a search result to a detail view.

## How it compares

Homepage and Glance have no user accounts: everyone sees the page the admin wrote. Dashy and Homarr add sign-in, users and groups, and the admin decides which boards or sections each person can see. Holm flips it: you publish a catalog of apps once, and each person builds their own page from it. Nobody needs edit rights on a shared board, and there's no board per person for you to maintain. Searches inside apps use each person's own login.

What Holm deliberately leaves out: server stats, container health, uptime widgets. If you want a console for yourself, those tools do it well. Holm is the page you hand to everyone else.

## Docs

- [Configuration](docs/configuration.md): every option in `config.yml`
- [Integrations](docs/integrations.md): what each app's search does, connecting one, and writing your own
- [Install](docs/install.md): image tags, start-up checks, file ownership
- [What leaves the box](docs/privacy.md): every feature that talks to a public service

## Development

```bash
git clone https://github.com/man15h/holm.git
cd holm
npm install
CONFIG_PATH=config.demo.yml npm run dev
npm test        # unit tests (node:test)
```

Built with [SvelteKit](https://kit.svelte.dev/), [Tailwind CSS](https://tailwindcss.com/), [sql.js](https://github.com/sql-js/sql.js), [openid-client](https://github.com/panva/node-openid-client), [simple-icons](https://github.com/simple-icons/simple-icons), [js-yaml](https://github.com/nodeca/js-yaml), [marked](https://github.com/markedjs/marked) and [DOMPurify](https://github.com/cure53/DOMPurify). [docs/design-system.md](docs/design-system.md) and [docs/vision.md](docs/vision.md) describe where the UI and the product are heading; both are targets, not descriptions of today's build.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Star History

<a href="https://www.star-history.com/#man15h/holm&Date">
  <img alt="Star history chart for Holm" src="https://api.star-history.com/svg?repos=man15h/holm&type=Date">
</a>

## License

[MIT](LICENSE). The built-in wallpaper list comes from [Meelio](https://github.com/zainzafar90/meelio) under its MIT license, kept in `src/lib/wallpaperSet.js`; the photos are on [Unsplash](https://unsplash.com) under the Unsplash License.
