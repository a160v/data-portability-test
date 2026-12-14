# Data Portability Workshop

A SvelteKit app that acts as a **third-party client of platform data-portability APIs**, built to show social platforms what EU law (GDPR Art. 20, DMA Art. 6(9), the Data Act) asks of them.

- **Chirp**: a fictional platform built into the app (`/mock-platform`). It implements the same contract as Google's Data Portability API, so the whole flow runs with no Google account.
- **Google**: Data Portability API adapter (needs OAuth credentials; see `docs/PLAN.md`, phase 3). It also powers **Import from Google** on Chirp: a user brings their public YouTube videos and Google Play library (plus optional extras) from Google to Chirp.
- **Meta**: works the other way round. Meta _pushes_ data to a registered destination, so this app is the OAuth provider and importer API (`/meta/*`), with a local simulator of Meta's side. See [`docs/META.md`](docs/META.md).

The full plan, API notes and the phase list are in [`docs/PLAN.md`](docs/PLAN.md).

**Building a service on top of this alpha?** Start with [`docs/HANDOVER.md`](docs/HANDOVER.md): what is proven, what is not, what to keep, and a roadmap for a B2B import service for European platforms.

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

**Chirp itself** (`/mock-platform`) looks like a small social profile: videos, library, posts with pictures, a photo grid, comments, people, activity and connected apps. **A new Chirp is empty**: there is no made-up content. Everything on it was brought over by the user. The **Developer view** button (top right) switches to the technical page with endpoints and resource groups (`/mock-platform/developers`). Chirp's own exports are built from the same content, so what you see on Chirp is what ends up in the archive (try the full round trip: import from Google, then export from Chirp). The archive explorer shows pictures too, read straight from the ZIP and served through a sandboxed route (`/explore/[jobId]/file/...`, images only, session-owned jobs only).

## Import from Google (needs Google credentials)

On Chirp, **Import from Google** (`/mock-platform/import`) is the user flow for moving real content:

1. **Choose.** Public YouTube videos (all the metadata Google exports) and the Google Play library are ticked. Installs, purchases, subscriptions, channel profile, posts, comments, subscriptions and watch/search history are optional. Each says what comes over, where it lands and what is left out.
2. **Consent at Google.** Only the ticked scopes are requested. An earlier grant that overlaps is reset first, because Google refuses to be asked twice for the same scope (that is one cause of "Error 400: invalid_request").
3. **Wait and review.** Google prepares one export per group. The app downloads each (streamed to disk) and reads only the CSV/JSON files and small pictures from the ZIP, never the video files. The user sees what was found and ticks what to add.
4. **Optional ZIP.** Each finished export has a "Download ZIP" button for people who want their own copy. Nobody has to use it.

Content imported to Chirp, and the downloaded copies, are deleted after `ARCHIVE_TTL_HOURS`, or at once with "Delete my Chirp content" / "Discard this import". Downloads larger than `MAX_ARCHIVE_MB` are refused.

Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and make the redirect URI match exactly (the provider page lists it, and checks the rules Google applies). The mapping from Google's files to Chirp content is in `src/lib/server/chirp/google-mapping.ts`. It is written from Google's published schema reference and tested on synthetic archives; Google does not document the folder layout inside the ZIP, so files are recognised by their column headers, and a group whose file is not found says so.

## Layout

```
src/lib/server/portability/   provider-agnostic core: types, registry, grants, jobs, poller, archive
src/lib/server/providers/     google | mock | meta adapters (one PortabilityProvider each)
src/lib/server/meta/          Meta as a destination: OAuth provider, importer API, inbox, simulator
src/lib/server/mock-platform/ server side of "Chirp": what a platform has to build
src/lib/server/chirp/         Chirp's content store, the import orchestration, Google → Chirp mapping
src/lib/chirp/                what can be imported (catalog shared by server and pages)
src/lib/remote/               remote functions (query/command) used by the pages
src/routes/(app)/             workshop UI
src/routes/auth/[provider]/   OAuth start + callback (state + PKCE)
src/routes/mock-platform/     Chirp's profile, import flow, consent screen, token endpoint, /v1 API, signed downloads
src/routes/meta/              what Meta's servers call: /meta/oauth/{token,revoke}, /meta/dtp/* (importer)
```

Data (sqlite + downloaded archives) lives in `./data` (gitignored). Archives are deleted after `ARCHIVE_TTL_HOURS`.

## Scripts

`npm run dev` · `npm test` (53 unit tests, no network needed) · `npm run check` · `npm run lint` · `npm run build` (adapter-node → `node build`)
