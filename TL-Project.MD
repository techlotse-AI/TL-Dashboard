# TL-Project — TL-Dashboard-Core

> **Project tracking file.** This is *not* a release or version file — `VERSION` and
> `CHANGELOG.md` remain authoritative. This file tracks the **work**: what's next, when
> it's due, and a running status log.
>
> The daily TL briefing reads **Next Task** and **Due Date** from this file. It reads
> *Released Version* and *Last Commit* automatically from git/version files.

| Field | Value |
|---|---|
| Product | Wall/info dashboard — commute, weather/METAR, and news widgets |
| Repo | `D:\LocalCode\TL-Dashboard-Core` |
| Released version | v0.6.1 (authoritative: `VERSION`, `CHANGELOG.md`) |
| Deployment | Docker Compose + Docker Hub compose file; clean tree on `main` |
| Tracking owner | Ruan |

## Next task
**Work the `MIGRATION.md` checklist toward v1.0.0.** v0.5.0 closed the audit backlog
(deps, lockfiles, CI gate, Dependabot). The remaining gap to a v1 release is the TL
engineering standard: repo/image rename to `tl-dashboard`, Trivy CRITICAL gate,
`LICENSE.md`, `AGENTS.md` + `CLAUDE.md`, `STYLING.md`, `docs/ROADMAP.md`, and the
standard `docs/` set. Pick the next product feature alongside it — widget
configuration UI is the standing proposal.

## Due date
2026-10-10  _(proposed — adjust as needed)_

## Outstanding / backlog
- **URGENT — live instance leaks the private calendar URL (checked 2026-12-15).**
  `mirror.int.techlotse.cloud/api/config` returns the Google "secret address in
  iCal format" with `Access-Control-Allow-Origin: *`. Fixed on `main` (unreleased).
  Order matters: (1) release + `docker compose pull && up -d` on the host,
  (2) set `ALLOWED_HOSTS` in the host's `.env`, (3) THEN reset the secret address
  in Google Calendar and paste the new one into Settings → Calendar. Rotating
  before deploying would leak the new address the same way.
- **GitHub repo settings to enable** (not files): Settings → Code security →
  "Dependabot alerts" + "Dependabot security updates" (these cover vulnerable
  *transitive* deps; three slipped through between Sept and Dec). Consider moving
  `DOCKERHUB_USER`/`DOCKERHUB_TOKEN` into a protected `release` environment.
- **DockerHub token**: recreate with "Read & Write" scope only (docs used to say
  Read/Write/Delete). **Delete the stale `DOCKER_REPO` org variable.**
- `MIGRATION.md` checklist — rename (§1) and Dependabot (§5) done; the rest is the v1.0.0 gate.
- Image CVE scan (Trivy CRITICAL gate, `MIGRATION.md` §4) still to add — the npm
  audit gate added in this round covers JS deps only, not OS packages.
- Repo is public with **no LICENSE** file.
- Low/info items consciously left: Google Fonts loaded from Google (allowed in
  CSP; self-hosting would remove a third-party request); compose still defaults
  to `:latest` (comment shows how to pin); internal hostname appears in docs.

## Status log
- 2026-06-20 — Tracking file created. v0.3.3; last commit 2026-05-23. Stable; no documented next step — milestone definition is the gap.
- 2026-06-22 → 2026-07-05 — 8 briefing runs, no change. v0.3.3, last commit `da711bb` (2026-05-23), next milestone undefined throughout.
- 2026-09-12 — **Audit + release.** Repo had been frozen 112 days and the briefing had not run since 2026-07-05. Found PR #1 open and forgotten for 104 days — mergeable, all checks green. Rebased it, reverted its three GitHub Actions *downgrades* (it pinned qemu/login v4→v3 and metadata v6→v5; upstream latest are v4.3.0/v4.6.0/v6.2.0, so `main` was already correct), refreshed deps to current majors, and added the missing lockfiles, `npm ci`, and Dependabot. Cut **v0.5.0** (merged to `main`; tag held — see blockers). Also discovered the repo had already been moved to `techlotse-AI/TL-Dashboard`, which silently broke DockerHub publishing: `Build & Push` fails at login because the org secrets stayed behind. Renamed all image/URL refs to match. v1.0.0 deliberately deferred — `MIGRATION.md` work outstanding first.
- 2026-09-13 — **Layout redesign + weather forecast + slideshow removal** (merged to `main`). First pass targeted portrait by mistake; corrected same day for the actual **1920×1080** wall display: full-width grid weighted towards Calendar, Weather spanning two columns as a header row with a 9-slot hourly "Today" strip (2h steps, rolls into tomorrow) plus today's hi/lo and sun times, Clock beside it, Calendar + SBB full height, Holidays + METAR stacked right. Portrait arrangement kept for rotated screens. Widget scale switched from `transform: scale()` to CSS `zoom` so scaled content stays inside its cell. Background photo slideshow removed end-to-end (component, route, service, env vars, volume, settings section). Dead `backend/Dockerfile`, `frontend/Dockerfile`, `frontend/nginx.conf` removed. Verified with 1080×1920 and 1920×1080 headless-Chrome screenshots. Unreleased — v0.5.0 tag still pending at `58b5f1d`.
- 2026-09-13 — **DockerHub restored, v0.6.0 released.** New `DOCKERHUB_USER` / `DOCKERHUB_TOKEN` secrets under `techlotse-AI`; workflow switched; first green `Build & Push` since 2026-05-31. v0.5.0 was never tagged (its commit carries the old secret names, so a tag build would fail) — released `main` as **v0.6.0** instead: the first git tag and first image at `techlotse/tl-dashboard`.
- 2026-09-13 — **First Dependabot round → v0.6.1.** Merged #3 (node-ical 0.27 — needed a one-line type fix; Dependabot's own CI on it was red), #4/#6 (TypeScript 7 on both workspaces — `tsc`/build fine, but ts-node-dev crashes under TS 7 so the backend dev script moved to `tsx`), #5 (actions checkout/setup-node/build-push v7), #7 (googleapis 178). #2 (node 26) not merged: 26 is "Current" until October — moved to **Node 24 LTS** instead with a Dependabot ignore on Node majors. CI push trigger narrowed to `main` + tags (Dependabot branch push-runs always failed at DockerHub login — no secrets in that context). Audits 0/0. Image built on Node 24 and smoke-tested (health, SPA, weather, calendar, METAR) before tagging.
- 2026-12-15 — **Update + security audit.** Merged Dependabot #12, #14, #20, #22 and #23 (googleapis 191, dotenv 18, express 5.3, axios 1.21, React 19.3.1, Vite 8.4 …); #11 (@types/node 26) replaced by `^24` to match the runtime. `npm update` cleared three transitive advisories Dependabot never raised (body-parser HIGH, follow-redirects HIGH, qs MODERATE). Ran a five-lens security audit with adversarial verification (48 findings, none refuted). Critical: the private Google iCal URL was returned by `/api/config`, `GET /api/settings` and `/api/calendar` with CORS `*` — confirmed live on mirror.int.techlotse.cloud. Fixed: secret write-only, settings allowlist validation, `ALLOWED_HOSTS` (DNS rebinding), CORS removed, bounded outbound fetches, per-widget error boundaries, security headers + CSP, container hardening (digest pin, no npm in runtime, read-only compose), CI hardening (SHA-pinned actions, read-only token, npm audit gate, provenance + SBOM), Dependabot cooldown. 32/32 container attack/regression checks pass. Not yet released.
