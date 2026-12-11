# Data Portability Workshop

A SvelteKit app that acts as a **third-party client of platform data-portability APIs**, built to show social platforms what EU law (GDPR Art. 20, DMA Art. 6(9), the Data Act) asks of them.

- **Chirp**: a fictional platform built into the app (`/mock-platform`). It implements the same contract as Google's Data Portability API, so the whole flow runs with no Google account.
- **Google**: Data Portability API adapter (needs OAuth credentials; see `docs/PLAN.md`, phase 3).
- **Meta**: works the other way round. Meta _pushes_ data to a registered destination, so this app is the OAuth provider and importer API (`/meta/*`), with a local simulator of Meta's side. See [`docs/META.md`](docs/META.md).

The full plan, API notes and the phase list are in [`docs/PLAN.md`](docs/PLAN.md).

## Run it

```sh
npm install
cp .env.example .env   # optional for the mock platform; set SESSION_SECRET for anything shared
npm run dev
```

Open http://localhost:5173 and pick **Chirp**: choose data → consent (untick something to see partial consent) → start exports → watch jobs finish → explore the archive. Every outgoing call is in **HTTP inspector** (tokens and URL signatures redacted).

Workshop demos built into the mock:

| Demo                               | How                                                                                  |
| ---------------------------------- | ------------------------------------------------------------------------------------ |
| Partial consent                    | Untick a group on the Chirp consent screen                                           |
| Time-based cooldown (Google: 24 h) | Click "Export all" twice on a 30/180-day grant → `429 RESOURCE_EXHAUSTED_TIME_BASED` |
| One-time access exhausted          | Export twice on a "Once" grant                                                       |
| Retry with a new job id            | Include `diagnostics.flaky`; it fails on the first attempt                           |
| Multi-part archives (`urls[]`)     | `posts` comes in two ZIP parts                                                       |
| Time filters                       | Pick `activity.*` plus a date range                                                  |
| Revocation                         | "Reset authorization" in Grants, or "Revoke" on the Chirp page                       |

Tune timings with `MOCK_JOB_SECONDS` and `MOCK_COOLDOWN_SECONDS`.

**Chirp itself** (`/mock-platform`) looks like a small social profile: posts with pictures, a photo grid, comments, chat-style messages, people, activity and connected apps. The **Developer view** button (top right) switches to the technical page with endpoints and resource groups (`/mock-platform/developers`). Exports are built from the same fake content, so what you see on Chirp is what ends up in the archive. The archive explorer shows those pictures too, read straight from the ZIP in memory and served through a sandboxed route (`/explore/[jobId]/file/...`, images only, session-owned jobs only).

## Layout

```
src/lib/server/portability/   provider-agnostic core: types, registry, grants, jobs, poller, archive
src/lib/server/providers/     google | mock | meta adapters (one PortabilityProvider each)
src/lib/server/meta/          Meta as a destination: OAuth provider, importer API, inbox, simulator
src/lib/server/mock-platform/ server side of "Chirp": what a platform has to build
src/lib/remote/               remote functions (query/command) used by the pages
src/routes/(app)/             workshop UI
src/routes/auth/[provider]/   OAuth start + callback (state + PKCE)
src/routes/mock-platform/     Chirp's consent screen, token endpoint, /v1 API, signed downloads
src/routes/meta/              what Meta's servers call: /meta/oauth/{token,revoke}, /meta/dtp/* (importer)
```

Data (sqlite + downloaded archives) lives in `./data` (gitignored). Archives are deleted after `ARCHIVE_TTL_HOURS`.

## Scripts

`npm run dev` · `npm run check` · `npm run lint` · `npm run build` (adapter-node → `node build`)
