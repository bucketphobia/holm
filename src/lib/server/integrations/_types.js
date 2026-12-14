// The integration contract, version 1.
//
// An integration is one plain module. Its default export is an
// `IntegrationFile`: a function that takes the toolkit (`Toolkit`, from
// kit.js) and returns an `Integration`, or the `Integration` itself when it
// needs nothing from the toolkit. It sets the keys below and no others. Holm
// checks it against this contract when it starts (contract.js) and skips one
// that doesn't fit, with a log line naming the reason.
//
// `contract` must be the version below. A change that would break an
// integration written to it raises the version; adding an optional key does
// not.
//
// The search bar knows nothing about any one integration: what a result
// looks like comes from its `meta.kind` in src/lib/integrations/resultTypes.js,
// and a search section's options come from its fixed list, SEARCH_OPTIONS.

/**
 * @typedef {Object} ConfigField
 * @property {string} key                       Stable id (used as the form name and the stored config key)
 * @property {'url'|'text'|'secret'|'color'} type  Renders as <input type="...">; 'secret' redacts to bullets in API responses; 'color' is a row of swatches from `options`
 * @property {string} label                     Human-readable label
 * @property {boolean} [required]               Defaults to false
 * @property {string} [placeholder]
 * @property {string} [help]                    Small helper text shown under the field
 * @property {{ path: string, label: string }} [helpUrl]  A link to that path on the `url` field
 * @property {string} [fromOperatorDefault]     If set, the form pre-fills from `integrations.<id>.<value>` in config.yml
 * @property {{ value: string, label: string, hex: string }[]} [options]  The swatches of a 'color' field; the value stored is `value`
 * @property {string} [default]                 Shown, and saved, when the field has no value yet
 * @property {boolean} [advanced]               Shown folded away under Advanced on the form, for fields most users leave empty
 * @property {boolean} [hidden]                 Stored and redacted like any field, but never rendered — filled by `signIn`
 * @property {boolean} [trim]                   Defaults to true; set false where surrounding spaces matter (a password)
 * @property {boolean} [link]                   A 'url' field the browser only opens (a web page) and Holm never sends credentials to, so changing its origin keeps the stored secrets
 */

/**
 * @typedef {Object} ConnectionTest
 * The standard connection test (kit.js `connectionTest`), declared instead
 * of writing `test`: required fields filled, `check` passes, `path` answers
 * 2xx. A 401 or 403 gives `rejected`; another status "Server returned …".
 * @property {string} path                       Called with `auth`, e.g. '/api/users/me'; `{field}` is that config field's value
 * @property {'GET'|'POST'} [method]
 * @property {object} [body]
 * @property {(config: object) => string|null|undefined} [check]  A message when a value is malformed, else nothing
 * @property {string | ((res: Response) => Promise<string>)} [rejected]  The message for a 401 or 403
 * @property {(data: any, ctx: AdapterContext) => string} [ok]  The success message from the reply's JSON
 */

/**
 * @typedef {Object} TestResult
 * @property {boolean} ok
 * @property {string} message                   Shown verbatim in the UI — keep it short and human
 */

/**
 * @typedef {Object} SearchResultItem
 * @property {string} id
 * @property {string} title
 * @property {string} [subtitle]                Secondary text (e.g. URL, tags, category)
 * @property {string} [thumbnail]               URL of an image; rendered as a tile
 * @property {string} href                      Where to send the user when they click
 * @property {string} [openLabel]               Label for opening `href`, e.g. 'Play'; defaults to 'Open'
 * @property {string} [original]                The page itself, when `href` is the app's copy of it (a bookmark's site): an "Open original" button names its host
 * @property {{ text: string, color?: string }[]} [tags]  Small chips on the row (a bookmark's tags)
 * @property {object} [detail]                  Params for the adapter's `details`; a click opens the detail view instead of `href`
 * @property {{ key: string, label: string, params: object }} [action]  Runs `actions[key]` with `params` from a button on the result (e.g. 'Request'); a click still opens `href`
 * @property {{ label: string, params: object }} [filter]  A tag, list or folder to search inside: picking the result scopes the bar to `<app> › label` and asks the app's `filters` providers again with `params` as `filter`; `href` moves to "Open in <app>"
 * @property {Object} [meta]
 * @property {string} [meta.kind]               A key of RESULT_TYPES (resultTypes.js): picks the icon, layout, section order and detail style; anything else shows as 'other'. Left out, the result takes its section's `kind`
 * @property {string} [meta.type]               What the item is, where its kind's name (resultTypes.js) doesn't say it, for the detail view's breadcrumb, e.g. 'Podcast'
 * @property {string} [meta.duration]         A video's length, shown on its thumbnail, e.g. '2:32'
 * @property {string} [meta.info]             A third line under a video's title, e.g. '9.2M views · 12 years ago'
 * @property {string} [meta.color]              A hex color the result's icon is tinted with (a calendar event's account)
 * @property {string} [meta.status]             Short badge, e.g. 'Available'; a type with `states` (resultTypes.js) also takes its glyph from it (`issue` Closed, `pr` Merged or Closed)
 * @property {boolean} [meta.square]           The detail view's cover is square, not a 2:3 poster (an audiobook's)
 * @property {boolean} [meta.requested]         Asked for and not there yet: the poster shows a disabled Requested instead of `action`
 * @property {string} [meta.playOn]             The display name of the app `href` plays in (e.g. 'Jellyfin'), for the poster's source icon and the Play button
 * @property {string} [meta.tmdb]               '<movie|tv>:<tmdb id>' — identifies the title across providers
 * @property {{ title: string, artist?: string, album?: string, duration?: number, stream: string, cover?: string }} [meta.track]  A song Holm can play itself: `stream` is a proxy URL for the audio, `duration` in seconds
 * @property {{ done: number, total: number } | null} [meta.progress]  A checklist's ticked and total boxes, shown on the row as 'N/M done'
 * @property {object} [meta.queue]             Params for the adapter's `queue`: an album or playlist Holm can play itself, in turn
 * @property {boolean} [meta.merge]             This result stands for its title: other providers' results with the same `meta.tmdb` are hidden
 */

/**
 * @typedef {Object} Details
 * What `details` returns. The view is made of the named blocks in
 * DETAIL_BLOCKS (src/lib/integrations/resultTypes.js); each key below
 * belongs to one of them, and a block with none of its keys isn't shown.
 * @property {string} title
 * @property {string} [thumbnail]                The art beside the head blocks
 * @property {string} [backdrop]                 A film's or show's wide band across the top, behind the title, the poster over its foot
 * @property {string} [photo]                    The item's own picture, large: whole in place of the art (Immich, a bookmark's page), or cropped across the head as a recipe's dish (a type with `art: 'hero'`)
 * @property {string} [video]                    A video that plays in place of `photo`, which becomes its poster: one of this integration's `stream` proxy handlers (Immich)
 * @property {{ href: string, name?: string, label?: string, refused?: string }} [download]  The view's Download button, first: `href` is one of this integration's `download` proxy handlers (`ctx.proxyUrl`), `name` the file name to save as when the app sends none, `label` defaults to 'Download', `refused` the line shown in its place when the app refuses the key (a 401 or 403)
 * @property {string|null} [call]                An event's video call link (https), for a Join call button after Open that names its host; as `call` on a Reminder
 * @property {{ key: string, label: string, on: boolean, params: object }[]} [toggles]  Buttons after the open buttons that switch something on or off (an article's Star and Read): a press runs `actions[key]` with `params` plus `{ on }`, the new state; the button shows as pressed while on
 * @property {(string | { text: string, color?: string, warn?: boolean, href?: string, progress?: number, icon?: 'pin' } | { label?: string, at: string } | { rating: number, outOf?: number })[]} [facts]  facts block: short facts on one line (year, runtime); an object gets a dot in `color`, red with `warn`, a link to `href`, a short bar before it at `progress` (0 to 1, how far you are) or a pin glyph with `icon: 'pin'` (a pinned memo), or is a time: `at` (ISO) shows as "Edited 2 days ago", `label` first, or a rating: a star and the number, or with `outOf: 5` five stars, its own filled (a recipe's)
 * @property {{ month: string, date: string, weekday: string }} [day]  an event's day tile beside its title ("Dec", "9", "Tue")
 * @property {{ label: string, value: string }[]} [stats]  stats block: a row of labelled figures under the chips (a recipe's times); a field is a row in the pane instead
 * @property {(string | { text: string, color?: string, initials?: string, label?: string })[]} [chips]  chips block, under the facts: a string is a plain chip (a genre, a tag), six at most with the rest folded into "+N"; an object has a dot in `color` (a label) or a dim `label` before the text ('Parent'), and one with `initials` is a person's (a photo's people), on a line of its own
 * @property {{ label: string, value?: string, at?: string, note?: string | string[], role?: 'file'|'body', title?: string, color?: string, warn?: boolean, chips?: { text: string, color?: string, initials?: string }[] }[]} [fields]  fields block: a label and value grid (a work item's state, assignees); a date gives `at` (an ISO time, or a day as 'YYYY-MM-DD') in place of `value`, and the browser writes it as the facts line does; `title` shows on hover, `note` as a quieter line under the value (a list wraps between its parts); `role: 'body'` moves a row out of the grid to read with the text (your own note on a bookmark), `role: 'file'` names a document's file type, printed on its page as well (a type with `art: 'file'`)
 * @property {string} [markdown]                 rich block: formatted body text the browser sanitizes
 * @property {string} [html]                     rich block, likewise
 * @property {{ servings?: number, makes?: string, ingredients: ({ qty?: string, text: string } | { section: string })[], steps: ({ title?: string, text: string } | { section: string })[] }} [recipe]  recipe block: `servings` (4) or, without it, `makes` ("12 cookies") sits at the right of the ingredients' heading; an ingredient's `qty` ("2 tbsp") leads it in bold; a `section` entry is a heading inside the list
 * @property {{ author: string, at?: string, html: string }[]} [comments]  comments block: a thread under the text, newest first; `html` is sanitized in the browser
 * @property {{ key: string, params: object }} [checklist]  rich block: its task boxes are live, and a tick runs `actions[key]` with `params` plus `{ index, checked, text }`
 * @property {string} [tagline]                  about block
 * @property {string} [text]                     about block: plain body text, shown as sent with its links clickable; `markdown` or `html` for formatted text
 * @property {string[]} [cast]                   about block: a film's credits, one line of names after the text; people as chips are `chips` with `initials`
 * @property {{ title: string, artist?: string, album?: string, duration?: number, stream: string, cover?: string }[]} [tracks]  tracks block: an album's or playlist's songs, numbered, as `meta.track`; with the player on, a click plays the result's `meta.queue` from that song
 */

/**
 * @typedef {Object} SearchProvider
 * @property {string} label                     The section's heading in the search panel
 * The keys a search section may set are exactly these (SEARCH_OPTIONS in
 * resultTypes.js); any other key fails the check at start.
 * @property {string} [kind]                   A key of RESULT_TYPES: the section's layout and place before its results arrive, and the kind of each result that sets no `meta.kind` (posters, photos, videos show placeholders of that shape). `video` lays out 16:9 tiles with `meta.duration` on the art and `meta.info` under the title; `music` compact cover-and-title cards
 * @property {'video'} [shelf]                Movies and shows from every provider with shelf 'video' share one "Movies & TV" row
 * @property {'scoped'|'plain'} [only]        Left out, the section is asked in both searches. 'scoped': asked only once the user has scoped the bar to this app (`!<shortcut>`), for sections such as Tags or Lists that would crowd an everyday search. 'plain': asked only in an everyday search, and dropped once the bar is scoped to this app, whose other sections then answer instead (GitHub's short summary)
 * @property {number} [delay]                  Ms after the last keystroke before this provider is asked, for an API with a tight rate limit; never less than the bar's 250 ms
 * @property {boolean} [filters]               Searches inside a picked `filter`: it receives `filter`, and is the only kind of provider asked while one is picked
 * @property {(config: object) => string} [failMessage]  Shown instead of "Search failed: …" when the query throws or times out (Invidious: "Couldn’t reach <host>…")
 * @property {(ctx: AdapterContext & { query: string, limit: number, filter?: object }) => Promise<{ results: SearchResultItem[], more?: string }>} query
 *   `more` is where "More in <app>" goes when there are more results than the
 *   section shows, e.g. the app's own results page for this query. Without it
 *   the link opens the app's URL. `filter` is a picked result's
 *   `filter.params`, sent back by the browser: check it before use. With a
 *   filter, `query` may be empty: list what is inside it.
 */

/**
 * @typedef {Object} Api
 * `ctx.api`: the app's API, at `baseUrl` (default the `url` field) with the
 * `auth` headers. Paths start with '/'. `get`/`post`/… return the parsed JSON
 * and throw an `HttpError` (kit.js) for a status that isn't 2xx; `fetch`
 * returns the Response as is.
 * @property {string} base                       The base URL, no trailing slash: for links into the app
 * @property {(path: string, query?: object) => string} url
 * @property {(path: string, init?: { method?: string, query?: object, body?: any, headers?: object, accept?: string }) => Promise<Response>} fetch
 * @property {(path: string, opts?: { query?: object, headers?: object }) => Promise<any>} get
 * @property {(path: string, body?: any, opts?: { query?: object, headers?: object }) => Promise<any>} post   A plain object body is sent as JSON
 * @property {(path: string, body?: any, opts?: object) => Promise<any>} put
 * @property {(path: string, body?: any, opts?: object) => Promise<any>} patch
 * @property {(path: string, opts?: object) => Promise<any>} delete
 */

/**
 * @typedef {Object} AdapterContext
 * Every call Holm makes to an integration gets this.
 * @property {object} config                     The user's stored config
 * @property {typeof fetch} fetch                Bounded by the route's deadline; use it for hosts other than the app
 * @property {Api} api                           The app's API with the user's auth
 * @property {(key: string, id: string, query?: object) => string} proxyUrl  The browser URL of `proxy[key]` for one id
 * @property {Record<string, object>} [linked]   Only with `linked`: the user's configs for those integrations, when connected
 * @property {(config: object) => Promise<void>} [saveConfig]  Only with `linked`: replaces the stored config (e.g. a renewed session)
 * @property {string} [timeZone]                 Search only: the user's IANA time zone, from the browser (UTC when it sent none)
 */

/**
 * @typedef {Object} Reminder
 * @property {string} id                         Stable across polls: the page keeps each id up until it is dismissed
 * @property {string} title
 * @property {number} at                         When to show it, ms since the epoch
 * @property {number} start                      When the event starts, ms
 * @property {number|null} [end]
 * @property {boolean} [allDay]
 * @property {string} [location]
 * @property {string} [href]                     Opened by the reminder's Open button
 * @property {string|null} [call]               The event's video call link, for a Join button
 */

/**
 * @typedef {Object} UpcomingEvent
 * @property {string} id
 * @property {string} title
 * @property {number} start                      ms since the epoch
 * @property {number|null} [end]
 * @property {boolean} [allDay]
 * @property {string} [location]
 * @property {string|null} [href]                Where the event opens, if anywhere
 * @property {object} [detail]                    Params for the integration's `details`, as on a search result
 */

/**
 * @typedef {Object} Action
 * A write the user triggers from a search result (`SearchResultItem.action`),
 * run by POST /api/integrations/:id/action/:key. `params` come from the
 * browser, so validate them.
 * @property {(ctx: AdapterContext & { params: object }) => Promise<TestResult>} run
 */

/**
 * @typedef {Object} ProxyHandler
 * Proxies an authenticated upstream resource through Holm so the browser
 * never sees the integration's API key. Used for thumbnails, previews,
 * downloads — anything that needs to land in an `<img src>` or `<a href>`
 * without leaking credentials.
 *
 * The handler returns a Response (or anything `fetch()`-compatible) and the
 * generic /api/integrations/:id/proxy/:key/* route streams it back to the
 * browser with content-type and cache headers preserved.
 *
 * @property {(ctx: AdapterContext & { params: Record<string,string>, request: Request }) => Promise<Response>} fetch
 * @property {string} [cacheControl]                           Cache-Control header to set if upstream doesn't provide one
 * @property {boolean} [stream]                                 Audio or video: the deadline covers the response headers only, so the body can play for as long as it lasts
 * @property {boolean} [download]                               A file to save, from the toolkit's `download`: any type passes, always as an attachment, and a 401 or 403 from the app reaches the browser as a bare 403
 */

/**
 * @typedef {Object} SignIn
 * A device-code style sign-in (e.g. Jellyfin Quick Connect): Holm shows a
 * code, the user approves it inside the other app, and the adapter trades the
 * approval for that user's own token. No password or admin key passes through
 * Holm. The generic /api/integrations/:id/signin route keeps `state`
 * server-side and saves the connection when `poll` reports done.
 *
 * @property {string} label                                    Button text, e.g. 'Sign in with Quick Connect'
 * @property {string} [help]                                   Markdown shown next to the code
 * @property {(ctx: AdapterContext & { linked?: Record<string, object> }) => Promise<{ code: string, link?: string, help?: string, state: object } | { error: string }>} start  `link` is where the user enters the code; `help` replaces `signIn.help` while the code shows
 * @property {(ctx: AdapterContext & { state: object }) => Promise<{ status: 'pending' } | { status: 'done', config: object, forLinked?: object } | { status: 'error', error: string }>} poll  `forLinked` is lent to integrations `linked` to this one for one connect and never saved (Plex: the account token)
 */

/**
 * @typedef {Object} Linked
 * Signing in through another integration: Holm connects the user without
 * asking when one of `to` is connected, and passes its config as
 * `ctx.linked` on every call so the integration can renew its own session.
 *
 * @property {string[]} to                                     Ids of the integrations it can sign in through (Seerr: jellyfin, plex)
 * @property {(ctx: AdapterContext & { linked: Record<string, object> }) => Promise<object|{ error: string }|null>} [connect]  Connects the user from a linked connection; returns the config to save, null to fall back to `signIn`, or `{ error }` when a code would fail the same way
 * @property {(ctx: AdapterContext) => Promise<string[]>} [via]  Which of `to` can sign in at the operator's URL (Seerr: the server it runs on), for the cards' wording
 */

/**
 * @typedef {Object} Toolkit
 * What an integration file's default export receives (kit.js).
 * @property {{ bearer: Function, token: Function, header: Function, basic: Function, cookie: Function }} auth  Auth styles for `auth`: `auth.bearer('token')`, `auth.header('x-api-key', 'apiKey')` …
 * @property {{ url: (name: string, extra?: object) => ConfigField, secret: (key: string, label: string, extra?: object) => ConfigField, apiKey: (extra?: object) => ConfigField, text: (key: string, label: string, extra?: object) => ConfigField }} fields  The standard fields; `extra.helpUrl` is `{ path, label }` on the URL field
 * @property {(spec: { match: RegExp, path?: (id: string, query: URLSearchParams) => string, url?: (id: string, query: URLSearchParams) => string, cacheControl?: string }) => ProxyHandler} image  A proxy for one image per id: `path` on the app with auth, or `url` on a public host without
 * @property {(spec: { match: RegExp, path: (id: string, query: URLSearchParams, config: object) => string }) => ProxyHandler} download  A proxy for one file per id, saved as a download whatever its type: a details reply's `download.href`
 * @property {typeof Error} HttpError                          What `ctx.api` throws; has `status`
 */

/**
 * @typedef {Object} IntegrationIdentity
 * Who it is: its id, name and icon.
 * @property {1} contract                                      The contract version this file is written to
 * @property {string} id                                       Must match the config.yml key: lowercase letters, digits, dashes
 * @property {string} name                                     Display name
 * @property {string|null} [icon]                              Fallback icon — normally resolved from the app with the same id in config.yml. Left out, `di:<id>` (the Dashboard Icons entry named like the id; the name's first letter if there is none); `null` for no icon
 * @property {string} [shortcut]                               What the user types after `!` to scope the search bar to this app; defaults to none
 * @property {string} description                              One-line summary
 */

/**
 * @typedef {Object} IntegrationConnecting
 * How a user connects: the form, the auth, the test and sign-in.
 * @property {ConfigField[]} configSchema                      Fields rendered in the connect form
 * @property {(config: object) => object} [auth]               From the toolkit's `auth`: the headers `ctx.api` signs requests with
 * @property {string | ((config: object) => string)} [baseUrl] Where `ctx.api` points, when not the `url` field (a fixed host such as GitHub's API)
 * @property {((ctx: AdapterContext) => Promise<TestResult>) | ConnectionTest} test  A function, or the standard test
 * @property {SignIn} [signIn]                                 Replaces the Test/Connect buttons with a code-approval flow
 * @property {(ctx: AdapterContext) => Promise<void>} [signOut]  Best-effort token revoke on disconnect
 * @property {Linked} [linked]                                 Signs in through another integration's connection (Seerr through Jellyfin or Plex)
 * @property {(ctx: { config: object }) => object} [prepareConfig]  Rewrites the merged config just before it is saved, e.g. swapping a password for a derived token
 * @property {boolean} [shared]  The operator's, not the user's: every user is connected to the URL in config.yml (`fromOperatorDefault` fields), with nothing to connect; only the user's Use for switches are stored; hidden until the operator sets `default_url`
 * @property {boolean} [multiAccount]  The user can add more accounts under the first (up to 5), stored as `config.accounts`: each a config of the same schema plus an `id`, checked and redacted like the first. The adapter reads them all (see accountsOf in caldav.js)
 */

/**
 * @typedef {Object} IntegrationSearch
 * What the search bar asks, and what its results can do.
 * @property {Record<string, SearchProvider>} [searchProviders]
 * @property {(ctx: AdapterContext & { params: object }) => Promise<Details | null>} [details]  Detail view for a result's `detail` params; null when they're invalid
 * @property {Record<string, Action>} [actions]             Writes triggered from search results
 * @property {(ctx: AdapterContext & { params: object }) => Promise<Array<{ title: string, artist?: string, album?: string, duration?: number, stream: string, cover?: string }> | null>} [queue]  The tracks for a result's `meta.queue` params, in play order, shaped like `meta.track`; null when the params are invalid
 * @property {Record<string, ProxyHandler>} [proxy]            Optional proxy handlers keyed by name (e.g. 'thumbnail')
 */

/**
 * @typedef {Object} IntegrationWidgets
 * What it adds behind the `widgets` surface.
 * @property {Record<string, { label: string, description?: string }>} [widgets]  Widgets behind the `widgets` surface, e.g. Navidrome's player; the user's switch is `surfaces.widgets`
 * @property {boolean} [widgetsOnConnect]  Turn the widgets switch on when the user first connects (where the operator allows widgets); otherwise it starts off
 * @property {(ctx: AdapterContext & { timeZone: string }) => Promise<Reminder[]>} [reminders]  Reminders due in the next day, or already due for an event not yet over, for GET /api/reminders; asked only while the user's widgets switch is on
 * @property {(ctx: AdapterContext & { timeZone: string }) => Promise<UpcomingEvent[]>} [upcoming]  The next events, still on now to a week ahead, for GET /api/upcoming; asked only while the user's widgets switch is on
 */

/**
 * @typedef {IntegrationIdentity & IntegrationConnecting & IntegrationSearch & IntegrationWidgets} Integration
 */

/**
 * @typedef {Integration | ((kit: Toolkit) => Integration)} IntegrationFile
 * What an integration file default-exports, and the type to annotate it with.
 */

export {};
