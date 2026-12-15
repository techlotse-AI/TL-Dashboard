# Changelog

All notable changes to TL-Dashboard are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

---

## [Unreleased]

Security release. A five-lens audit with adversarial verification (48 findings, none refuted by the verifiers, deduplicated to the items below), a second independent review of the fix itself, and the first dependency round since v0.6.1.

### Upgrade notes
- **Opened by a domain name?** If you reach the dashboard by a real domain (e.g. `dashboard.example.com` through a reverse proxy), add it to `ALLOWED_HOSTS` in `.env` **before** upgrading, or you get *421 Misdirected request*. IP addresses, `localhost` and LAN-only names (`.local`, `.lan`, single-label) work without it.
- **Then reset your Google Calendar secret address** (Integrate calendar → Reset) if the dashboard was reachable by anyone else, and paste the new one into Settings → Calendar. Do this *after* upgrading — earlier versions would leak the new address the same way.
- If saving settings fails with a permissions message in the log, make `./data` writable by the container user: `sudo chown -R 100:101 ./data`.

### Security
- **Private calendar URL no longer exposed (critical).** Google's "secret address in iCal format" is a bearer secret, and it was returned in full by `GET /api/config`, `GET /api/settings` and `GET /api/calendar` (`calendarId`) to anyone who could reach the dashboard. `Access-Control-Allow-Origin: *` also let any web page open on the LAN read it. The `split('?')` "redaction" did nothing, because the secret is in the URL *path*. The URL is now write-only: `/api/config` returns only `calendarIcalConfigured`, `GET /api/settings` is gone, `/api/calendar` returns the host as its label, and logs show the host only. **If you ran an earlier version where other people could reach it, reset the secret address in Google Calendar.**
- **CORS removed.** The SPA is same-origin; no cross-origin access is granted any more.
- **Settings are validated.** `POST /api/settings` accepted arbitrary keys and values and wrote them to disk. It now takes an allowlist of keys, each type- and range-checked (IANA timezone, coordinates, 2-letter country, region codes, ICAO, http(s) URLs, numeric ranges), and returns 400 listing the problems. The same validators sanitise `settings.json` at startup, so an old or hand-edited file can't brick the display (an invalid timezone used to crash the whole UI for every viewer).
- **Cross-site and DNS-rebinding protection.** Settings writes require `application/json` and `Sec-Fetch-Site: same-origin` (Origin fallback for clients without it) — this keeps working behind a reverse proxy that rewrites `Host`. A Host check, **on by default**, refuses unknown `Host` headers with 421, which blocks DNS rebinding: without `ALLOWED_HOSTS`, IP addresses, loopback and LAN-only names are served; with it, only the listed names plus loopback.
- **Bounded outbound fetches.** The iCal URL and RSS feeds (both settable from the UI) are fetched with a byte cap (25 MB / 2 MB), a hard deadline that aborts the transfer, limited redirects (no non-http(s) hop, no https→http downgrade) and http(s) only. An endless or huge feed used to be able to crash the process. LAN URLs remain allowed on purpose (self-hosted calendars); see README *Security*.
- **No error details to clients.** Routes returned `String(err)` (upstream URLs and messages). Details now stay in the server log.
- **Security headers.** CSP (`script-src 'self'`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, COOP/CORP; `X-Powered-By` disabled. JSON bodies are capped at 16 KB.
- **Container hardening.** Base image pinned by digest; npm, npx, yarn and corepack removed from the runtime image; `docker-compose.yml` runs the container read-only with all capabilities dropped and `no-new-privileges`. `settings.json` is written atomically with mode `0600`, and an existing file from an older version is tightened to `0600` at startup. `.dockerignore` patterns now apply in subdirectories, so a stray `backend/.env` can't enter the build context.
- **CI supply chain.** Every action is pinned to a full commit SHA; the workflow token is read-only and not persisted after checkout; `npm audit` gates run on production dependencies of both workspaces (high) and the frontend build toolchain (critical); published images carry max-mode provenance and an SBOM. Dependabot npm updates now wait a 3-day cooldown after a release (security updates are not delayed).

### Fixed
- **Calendar events with parameters crashed the dashboard.** node-ical returns `{params, val}` for properties like `SUMMARY;LANGUAGE=de:…` (common in Outlook invites); rendering that object crashed React. Calendar and RSS text fields are now always coerced to strings.
- **One bad widget no longer blanks the display.** Each widget has its own error boundary that shows a placeholder and retries after a minute; previously any render error replaced the whole dashboard, settings panel included.
- **The RSS feeds setting was ignored.** The Settings panel saved it, but the backend only read `RSS_FEEDS`. It now uses the setting.
- **`/api/metar?icao=` removed.** The unauthenticated override let any client bypass the cache and trigger three upstream requests per arbitrary code; the configured airport is used.
- Concurrent cache misses now share one upstream request, and failures are remembered for 30 s instead of being retried on every poll.
- The holiday country code is validated and URL-encoded before it goes into the upstream path.
- Event descriptions (often meeting links or dial-in codes) are no longer sent to the browser; the dashboard never showed them.
- The Settings panel shows the server's validation message when a save fails, and saves only the fields you changed — an unusual `.env` default can no longer block unrelated saves.
- "Remove the saved iCal URL" is only offered when the URL was set in Settings; one from `CALENDAR_ICAL_URL` is labelled as such.
- Holiday region codes accept any country's ISO 3166-2 form (`ZH`, `CH-ZH`, `DE-BY`, `AT-9`).

### Changed
- **Dependencies** — merged #12 and #23 (googleapis 178 → 191), #14 (dotenv 18), #20 (axios 1.21, express 5.3, node-ical 0.27.3, tsx 4.23), #22 (React 19.3.1, Vite 8.4, Tailwind 4.3.5, lucide-react 1.81 and others). `npm update` also cleared three transitive advisories no Dependabot PR covered: body-parser (HIGH, GHSA-27r3-jxmh-p828), follow-redirects (HIGH, GHSA-q3jh-wrc6-jgq8 and two related), qs (MODERATE, GHSA-6pq8-jhm2-2vcw). `npm audit`: 0 / 0.
- **@types/node pinned to 24** to match the node:24 runtime (instead of #11's 26), with a Dependabot ignore for its majors.
- `cors` and `@types/cors` removed.

---

## [0.6.1] — 2026-09-13

Dependency and CI maintenance — the first Dependabot round. All five dependency PRs merged (#3, #4, #5, #6, #7); the sixth (#2, Node 26) is superseded by a deliberate move to the Node 24 LTS line.

### Changed
- **Dependencies** — googleapis 173 → 178.1.1, node-ical 0.26.1 → 0.27.1, TypeScript 6.0.3 → 7.0.2 (both workspaces; the native compiler — `tsc` and `vite build` verified clean). `npm audit`: 0 findings on both workspaces.
- **Node 22 → 24 LTS** for the Docker image and CI. Dependabot proposed 26 (#2), which is "Current" until October; an ignore rule for Node major tags keeps future bumps within 24.x.
- **GitHub Actions** — checkout v4 → v7, setup-node v4 → v7, build-push-action v6 → v7.
- **CI push trigger is `main` + tags only.** Every Dependabot branch was also getting a push-event run, which always failed at DockerHub login (Dependabot-triggered workflows can't read repository secrets). PRs keep their `pull_request` run.

### Fixed
- **node-ical 0.27 type break** — the package no longer exposes an `ical` namespace, so `component as ical.VEvent` failed to compile (this is why Dependabot's own CI on #3 was red). Now imports `VEvent` as a named type.
- **`npm run dev` on TypeScript 7** — ts-node-dev crashes on startup under TS 7 (it reads the compiler API's `ts.sys`). The backend dev script now uses `tsx`, which doesn't depend on the TypeScript API.

---

## [0.6.0] — 2026-09-13

First tagged release. v0.5.0 was cut in git but never published an image (see *Fixed*), so this is the first version that ships to DockerHub as `techlotse/tl-dashboard`.

### Fixed
- **DockerHub publishing restored.** The repo's move from `techlotse` to `techlotse-AI` left the org-level `ORG_DOCKERHUB_USER` / `ORG_DOCKERHUB_KEY` secrets behind, so every `Build & Push` since 2026-05-31 failed at login. The workflow now uses `DOCKERHUB_USER` / `DOCKERHUB_TOKEN` under the new org.
- **Image name no longer overridable by `DOCKER_REPO`.** A stale copy of that variable under the new org still held `techlotse/tl-dashboard-core`, so the first green build after the secrets fix pushed to the old name. The workflow now hardcodes `techlotse/tl-dashboard`; the variable can be deleted.

### Added
- **Weather — hourly forecast for the day.** The widget now shows a "Today" strip of nine 2‑hour slots starting from the current hour (icon, temperature, rain probability), rolling into tomorrow in the evening, plus today's high/low and sunrise/sunset. The backend returns hourly data for today *and* tomorrow (`hourly`), a `todaySummary`, and a real precipitation probability for the current hour instead of a hard-coded `0`.
- **Layout redesigned for the 1920×1080 wall display.** The old grid capped itself at ~1340px, leaving ~290px of empty margin on each side, and gave Calendar a 330px-wide column under a fixed-height Weather panel. The grid now uses the full width with columns weighted towards Calendar (1.2 : 1 : 0.75): Weather spans the two left columns as a header row with Clock beside it; Calendar and SBB take the full remaining height; Holidays and METAR stack on the right. The grid is orientation-aware — a portrait arrangement (Clock/METAR top, Weather full width, Calendar left, SBB + Holidays right) is kept for rotated screens.

### Changed
- **Widget scale uses CSS `zoom`** instead of `transform: scale()`. `transform` doesn't affect layout, so a scaled widget kept its unscaled box and either overflowed its column (scale > 1) or left a hole (scale < 1) — the calendar at 140% was spilling past its column edge. `zoom` is standardized (CSS Viewport Level 1) and supported in all evergreen browsers; content now grows inside its grid cell.
- **METAR** lays its data out in two columns when the panel is wide enough (the portrait header row).
- Weather requests now use the *effective* timezone (Settings panel) rather than only the `APP_TIMEZONE` env var, and "today" is taken from Open-Meteo's own local calendar instead of the server's UTC date.

### Removed
- **Background photo slideshow.** The `Background` component, `/api/backgrounds` route, `backgroundService`, `BACKGROUND_IMAGE_PATH` / `BACKGROUND_INTERVAL_SECONDS` env vars, the `backgroundIntervalSeconds` setting, the `./backgrounds` volume mount and the Slideshow section of the Settings panel are gone. A static dark gradient remains. An existing `backgroundIntervalSeconds` key in `data/settings.json` is ignored harmlessly.
- Dead files from the pre‑0.3.0 two-container build: `backend/Dockerfile`, `frontend/Dockerfile`, `frontend/nginx.conf`. Only the root `Dockerfile` has been used since v0.3.0.

---

## [0.5.0] — 2026-09-12

Audit release: correctness fixes to the METAR widget, a full dependency
refresh onto current majors, and a reproducible, gated build pipeline.

### Fixed
- **METAR — error responses rendered as success.** `useAutoRefresh` called `res.json()` on non-2xx responses and set `status: 'success'` with error-shaped data. The widget then tried to render `data.icao` off `{ error: "..." }` and failed silently. The hook now checks `res.ok` first and throws with the server's error message when there is one.
- **METAR — bad ICAO codes forwarded upstream.** `GET /api/metar` now returns `400` immediately for an empty or non-alphanumeric ICAO instead of passing a malformed request to the AWC API.
- **METAR — missing flight category coloured as VFR.** A null or blank `fltCat` from the AWC API defaulted to `VFR`, showing green for an unknown condition. It now maps to `UNKN`.

### Changed
- **Widget scaling uses `transform: scale()`** instead of the non-standard `zoom` property across all seven widgets, with `transformOrigin` and compensating width calculations.
- **Dependencies refreshed onto current majors** — Express 4 → 5, React 18 → 19, Vite 5 → 8 (Rolldown), Tailwind 3 → 4, TypeScript 5 → 6, date-fns 3 → 4, googleapis 140 → 173, node-ical 0.19 → 0.26, axios 1.7 → 1.20. `npm audit` reports 0 vulnerabilities on both workspaces.
- **Tailwind v4 migration** — `tailwind.config.js` values moved to `@theme {}` in `index.css`; PostCSS now uses `@tailwindcss/postcss`.
- **Docker base image** node:20-alpine → node:22-alpine. Build stages pin `--platform=$BUILDPLATFORM` so multi-arch builds compile natively instead of under QEMU emulation.
- **Repo and image renamed.** The GitHub repo had already moved to `techlotse-AI/TL-Dashboard`; all URLs, badges and clone instructions now point there. The Docker image is renamed `techlotse/tl-dashboard-core` → `techlotse/tl-dashboard` (DockerHub org unchanged). **The new image is not published yet** — `Build & Push` fails at DockerHub login because the org-level secrets stayed under the old `techlotse` org. Do not `docker compose pull` on the production host until that is fixed and one publish succeeds.

### Added
- **Lockfiles committed** (`backend/package-lock.json`, `frontend/package-lock.json`) — the repo previously had none, so every image build resolved caret ranges afresh and no two builds were guaranteed identical. Docker and CI now use `npm ci`.
- **CI quality gate** — a `Type-check & Build` job runs `tsc --noEmit` on both workspaces and builds the frontend; the Docker build and compose validation are gated behind it.
- **Dependabot** (`.github/dependabot.yml`) — weekly npm (backend + frontend), Docker, and GitHub Actions updates, with minor/patch grouped per ecosystem and majors raised separately.

---

## [0.3.3] — 2026-05-22

### Added
- **Commute — "via" label** — single-transfer connections now show the intermediate stop name (e.g. "via Zürich HB") in the connection row so it's clear why a journey takes longer than a direct route would.

### Changed
- **Layout — fluid column gaps** — the transparent space between the three widget columns (and between panels within each column) now scales with the viewport using `clamp()`. On a 1080p screen gaps are ~26px; on 1440p ~34px; on 4K ~60px — the background photo shows through more clearly on large displays. Per-widget zoom scale is unaffected.
- **News ticker bar padding** also scales fluidly (`clamp(6px, 0.8vw, 16px)`) to match the grid.
- **Grid max-width** raised from 1480px → 1800px so the layout fills more of the screen on 1920+ monitors.
- **Commute — smart time selection** — the commute window now distinguishes three states:
  - *Before* the configured time → show connections from that time
  - *Within the window* (past target but within `COMMUTE_WINDOW_MINUTES`) → show connections from **now**, so the next available trains are always visible during the active commute window
  - *After the window* → show tomorrow's connections at the configured time
- **Commute — station pre-resolution** — both commute endpoints (from and to) are now resolved to canonical station IDs via the `/locations` API before querying `/connections`, eliminating ambiguous name-match failures (e.g. "Lupfig" resolving to the wrong stop).
- **Commute — connections limit** raised to `maxOptions + 2` (minimum 5) so minor parse gaps don't shrink the visible list below the configured count.
- **`CommuteLeg`** now carries `departureStation` and `arrivalStation` fields populated from the API's `section.departure.station.name` / `section.arrival.station.name`.

### Fixed
- Return-trip commute showing no results or only distant options during the active evening window — now uses current time as the query anchor when inside the window.

---

## [0.3.2] — 2026-05-22

### Fixed
- **METAR field names** — The AWC METAR JSON API uses different field names than assumed. Updated `metarService.ts` to read the correct fields per the official OpenAPI spec:
  - `r.fltCat` (was `r.flightCategory`) — flight category (VFR / MVFR / IFR / LIFR)
  - `r.wxString` (was `r.wx`) — present weather string (e.g. `-RA`, `TSRA`)
  - `r.clouds` (was `r.skyCondition`) — sky condition layers array
  - `r.obsTime` UNIX integer (was `r.reportTime` ISO string) — observation timestamp, with `reportTime` kept as fallback
- METAR widget now correctly populates all fields instead of showing empty/default values.

---

## [0.3.1] — 2026-05-22

### Fixed
- **METAR 502 errors** — fetch now retries up to 3 times with back-off before falling back to the last known good observation. The widget shows a `STALE` badge instead of an error during transient AWC API outages.

### Changed
- **GitHub Actions — Node.js 24** — updated all action versions ahead of the June 2 2026 forced migration:
  - `docker/setup-qemu-action` v3 → v4
  - `docker/setup-buildx-action` v3 → v4
  - `docker/login-action` v3 → v4
  - `docker/metadata-action` v5 → v6
  - `docker/build-push-action` v5 → v6
  - Added `FORCE_JAVASCRIPT_ACTIONS_TO_NODE24: true` workflow env variable

---

## [0.3.0] — 2026-05-22

### Added
- **METAR widget** — bottom-right panel showing decoded aviation weather (flight category, wind, visibility, QNH, sky conditions) for any ICAO airport code. No API key required (aviationweather.gov).
- **Settings panel** — slide-in drawer accessible via a gear icon on every widget header. All previously env-var-only settings (weather location, SBB station, commute route, iCal URL, holidays, RSS feeds, METAR ICAO, slideshow interval, etc.) can now be changed at runtime and are persisted to `data/settings.json` on the server.
- **Widget scaling** — every widget has a Scale (%) slider in its settings section. News Ticker defaults to 125% for better living-room legibility.
- **Touch-friendly UI** — minimum 44 px tap targets on all interactive elements, `touch-action: manipulation` on buttons and inputs, active/focus states replacing hover-only interactions, larger input fields.
- **`data/` volume** — persistent settings storage at `/app/data/settings.json`; survives container restarts and updates.

### Changed
- All data services now read key parameters (lat/lon, station name, iCal URL, holiday country/cantons, METAR ICAO) from `getEffectiveConfig()` at fetch time. Changing a setting in the UI takes effect on the next data refresh without a backend restart.
- Cache keys include the effective setting value — switching locations/stations/countries automatically invalidates stale cache entries.

---

## [0.2.0] — 2026-05-21

### Changed
- **Single-container architecture** — backend and frontend now ship as one Docker image (`techlotse/tl-dashboard-core`). nginx is removed; Express serves the React SPA, background images, and API from a single process on port 3001.
- **Root `Dockerfile`** — three-stage multi-arch build (frontend → backend → runtime). Replaces the separate `backend/Dockerfile` + `frontend/Dockerfile` build path for production.
- **`docker-compose.yml`** — simplified to a single `dashboard` service; `docker-compose.hub.yml` deprecated.
- **GitHub Actions CI** — two separate build jobs (backend + frontend) replaced by one job building the root `Dockerfile`.
- **Background image serving** — moved from nginx static files to `express.static` on `/backgrounds/*`, served directly from the mounted volume.
- **SPA fallback** — Express handles the `*` catch-all with long-lived asset caching (`immutable, max-age=1y`) and 1-hour cache for background images.

---

## [0.1.0] — 2026-05-21

### Added
- **`VERSION` file** — single source of version truth at repo root.
- **Four new `.env` settings** wired through the full stack:
  - `BACKGROUND_INTERVAL_SECONDS` (default `15`) — seconds between slideshow photo changes.
  - `RSS_ITEM_DURATION_SECONDS` (default `10`) — seconds each news headline is shown.
  - `HOLIDAYS_MAX_ITEMS` (default `8`) — number of upcoming public holidays displayed.
  - `CALENDAR_DISPLAY_DAYS` (default `14`) — days of calendar events shown in the widget.
- **Deployment README** — rewritten as a deployer-focused guide with version/build badges, full env variable tables, Google Calendar setup instructions, and kiosk (Raspberry Pi) setup.
- **`docs/ARCHITECTURE.md`** — technical reference covering project structure, data sources, API endpoint catalogue, CI/CD setup, and local dev commands.
- **GitHub Actions** — Docker repo configurable via `vars.DOCKER_REPO` org variable; credentials via `ORG_DOCKERHUB_USER` / `ORG_DOCKERHUB_KEY` org secrets.

### Changed
- **SBB departure board** — row spacing halved (`py-2` → `py-1`) for better density at large screen sizes.
- **Panel backgrounds** — reduced to 18% opacity; backdrop blur removed entirely so background photos show through clearly.
- **`docker-compose.yml`** — `env_file` marked `required: false` so CI validate step passes without a `.env` file present.

### Fixed
- **Calendar widget crash** — `new Date(isoString + 'T00:00:00')` produced an invalid date for all-day events where the backend already sends full ISO strings. Fixed with a `safeParse()` helper that strips the time portion before parsing.
- **Background images 403** — nginx `alias` directive outside the html root returned 403. Fixed by mounting `./backgrounds` directly under nginx's html root.
- **nginx regex intercept** — `location ~* \.(jpg|…)` was intercepting `/api/backgrounds/photo.jpg` before the API location block. Fixed with a `^~` prefix modifier on the `/api/` location.
- **TypeScript build failure** — `React.ElementType` used without importing React in `WeatherIcon.tsx` under strict mode. Fixed by using `LucideIcon` from `lucide-react`.

---

## [0.0.1] — 2026-05-19

### Added
- Initial release.
- Live weather widget (Open-Meteo — current conditions, hourly today, 3-day forecast).
- Swiss public transport departure board with optional commute route (transport.opendata.ch).
- Google Calendar widget (iCal URL or service account API).
- Swiss public holidays widget (Nager.Date, national + cantonal).
- Live 24-hour clock.
- Background photo slideshow from a local folder.
- Scrolling RSS news ticker.
- Two-container Docker setup (Node.js backend + nginx frontend).
- Multi-arch Docker images (`linux/amd64`, `linux/arm64`) via GitHub Actions.
- Full `.env` configuration with `.env.example` template.

[0.6.1]: https://github.com/techlotse-AI/TL-Dashboard/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/techlotse-AI/TL-Dashboard/releases/tag/v0.6.0
[0.5.0]: https://github.com/techlotse-AI/TL-Dashboard/commit/58b5f1d
[0.3.3]: https://github.com/techlotse-AI/TL-Dashboard/compare/v0.3.2...v0.3.3
[0.3.2]: https://github.com/techlotse-AI/TL-Dashboard/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/techlotse-AI/TL-Dashboard/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/techlotse-AI/TL-Dashboard/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/techlotse-AI/TL-Dashboard/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/techlotse-AI/TL-Dashboard/compare/v0.0.1...v0.1.0
[0.0.1]: https://github.com/techlotse-AI/TL-Dashboard/releases/tag/v0.0.1
