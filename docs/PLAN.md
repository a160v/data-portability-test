# Data Portability Workshop App: Skeleton Plan

**Goal:** a SvelteKit app that shows, end to end, how a third party can pull a user's data out of a gatekeeper platform under EU law. It starts with Google's Data Portability API (DPAPI) and later adds Meta. The audience is other social platforms, so the app also has to show **what the provider side looks like**. That is where they will do most of the work.

---

## 1. Legal framing (the workshop's "why")

| Law                                         | What it gives                                                                                               | Who it binds                                 |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| **GDPR Art. 20**: right to data portability | The user can get their data in a structured, machine-readable format and have it sent to another controller | Every controller (all platforms in the room) |
| **DMA Art. 6(9)**: gatekeeper portability   | Free, **continuous and real-time** portability, with tools available to authorised third parties            | Designated gatekeepers (Alphabet, Meta, …)   |
| **EU Data Act** (applies from Sept 2025)    | Access and sharing for data from connected products and services, plus cloud switching                      | Manufacturers, data holders, cloud providers |

Google's DPAPI is Alphabet's DMA Art. 6(9) implementation. The workshop message is: _"This is the API shape a regulator accepts. Here is what it costs you to build it."_

---

## 2. What the Google DPAPI requires (from the docs)

- **Base URL:** `https://dataportability.googleapis.com/v1`. Enable it with `gcloud services enable dataportability.googleapis.com` (billing has to be on).
- **Scopes:** `https://www.googleapis.com/auth/dataportability.<group>`, for example `…dataportability.myactivity.youtube`. There are about 90 groups. Each is _Sensitive_ or _Restricted_, and restricted ones need a security assessment before publishing.
  - DPAPI scopes **cannot be mixed** with other scopes such as `userinfo.email`.
  - **Never** set `include_granted_scopes=true`.
  - Too many scopes in one URL returns a 400, so batch them with incremental auth.
  - Users can grant only some of the scopes you ask for. The app must handle that and offer to request the rest.
  - The app **never learns which Google account** gave consent. The token is opaque, so it can't serve as login.
- **Access types** (the user picks on the consent screen):
  - **One-time:** one export per scope. After that, call `authorization:reset` to allow another.
  - **Time-based (30 or 180 days):** one export per 24 h per scope. Exporting again too soon returns `429 RESOURCE_EXHAUSTED_TIME_BASED`, which says when the next export is allowed.
  - In OAuth **Testing** status, tokens always expire after 7 days and can't be renewed.
- **Endpoints:**
  | Method                                   | HTTP                                               | Notes                                                                                                                      |
  | ---------------------------------------- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
  | `accessType.check`                       | `POST /v1/accessType:check`                        | Lists which groups are granted, one-time vs time-based. Call it first.                                                     |
  | `portabilityArchive.initiate`            | `POST /v1/portabilityArchive:initiate`             | `{resources[], startTime?, endTime?}` → `{archiveJobId, accessType}`. Send **one group per call**, within 24 h of consent. |
  | `archiveJobs.getPortabilityArchiveState` | `GET /v1/archiveJobs/{id}/portabilityArchiveState` | `IN_PROGRESS \| COMPLETE \| FAILED \| CANCELLED`, plus `urls[]` once complete                                              |
  | `archiveJobs.retry`                      | `POST /v1/archiveJobs/{id}:retry`                  | Only for FAILED jobs. Returns a **new** job id; up to 3 retries.                                                           |
  | `archiveJobs.cancel`                     | `POST /v1/archiveJobs/{id}:cancel`                 | Only for IN_PROGRESS jobs with time-based access                                                                           |
  | `authorization.reset`                    | `POST /v1/authorization:reset`                     | Revokes all DPAPI grants and clears exhausted scopes                                                                       |
- **Timing:** a job can take minutes or up to 7 days, so poll every 5–60 min. Signed URLs expire after **6 h**, so poll again for fresh ones. Data stays available for **14 days**.
- **Time filters** work only on `myactivity.{youtube,maps,search,myadcenter,shopping,play}` and `chrome.history`. Mixing in an unsupported group returns `INVALID_ARGUMENT`. For incremental sync, use the previous `exportTime` as the next `startTime`.
- **Renewal link:** `https://myaccount.google.com/connections/link?project_number=<N>`
- **Still to confirm:** the country eligibility list (support.google.com), numeric quotas, and the exact archive/ZIP layout. A real archive from a test user will settle the layout.

---

## 3. Architecture

```
┌──────────── SvelteKit app (adapter-node) ─────────────┐
│  UI routes ── remote functions (query/command/form)   │
│                     │                                 │
│        $lib/server/portability/  ← provider-agnostic  │
│          ├─ types.ts      (Provider interface)        │
│          ├─ registry.ts   (google | meta | mock)      │
│          ├─ jobs.ts       (job store + poller)        │
│          └─ archive.ts    (download, unzip, parse)    │
│        $lib/server/providers/                         │
│          ├─ google/  (OAuth + DPAPI client + schemas) │
│          ├─ meta/    (stub → later)                   │
│          └─ mock/    (client for the mock platform)   │
│        $lib/server/db.ts   (node:sqlite)              │
│        $lib/server/session.ts (signed cookie → row)   │
└───────────────────────────────────────────────────────┘
          ▲                            ▲
   Google DPAPI                /mock-platform/* routes
                               (a fake "your platform"
                                implementing the same API)
```

### The key abstraction: `PortabilityProvider`

Everything above the providers folder only talks to this interface. That is the slide that says _"what you need to expose"_.

```ts
// $lib/server/portability/types.ts
export type ProviderId = 'google' | 'meta' | 'mock';
export type AccessType = 'one-time' | 'time-based';
export type JobState = 'in_progress' | 'complete' | 'failed' | 'cancelled';

export interface ResourceGroup {
	id: string; // 'myactivity.youtube'
	label: string;
	category: string; // 'YouTube', 'Maps', …
	sensitivity: 'sensitive' | 'restricted';
	supportsTimeFilter: boolean;
}

export interface TokenSet {
	accessToken: string;
	refreshToken?: string;
	expiresAt: number;
	refreshExpiresAt?: number;
}

export interface PortabilityProvider {
	id: ProviderId;
	label: string;
	legalBasis: string[]; // shown in UI
	resourceGroups: ResourceGroup[];
	authorizeUrl(opts: { groups: string[]; state: string; codeChallenge?: string }): URL;
	exchangeCode(code: string, verifier?: string): Promise<TokenSet>;
	refresh(tokens: TokenSet): Promise<TokenSet>;
	checkAccess(tokens: TokenSet): Promise<{ oneTime: string[]; timeBased: string[] }>;
	initiate(
		tokens: TokenSet,
		group: string,
		range?: { start?: Date; end?: Date }
	): Promise<{ jobId: string; accessType: AccessType }>;
	getState(
		tokens: TokenSet,
		jobId: string
	): Promise<{ state: JobState; urls: string[]; exportTime?: Date }>;
	retry?(tokens: TokenSet, jobId: string): Promise<{ jobId: string }>;
	cancel?(tokens: TokenSet, jobId: string): Promise<void>;
	reset?(tokens: TokenSet): Promise<void>;
	parseArchive?(files: ArchiveFile[]): Promise<NormalizedRecord[]>; // for the explorer
}
```

### Data model (SQLite through the built-in `node:sqlite`, no extra dependency)

- `sessions(id, created_at)`: anonymous workshop session, set by a signed httpOnly cookie
- `grants(session_id, provider, access_type, groups_json, tokens_enc, created_at, expires_at)`: tokens encrypted with AES-GCM using `SESSION_SECRET`
- `jobs(id, session_id, provider, group_id, provider_job_id, state, urls_json, start_time, export_time, retries, parent_job_id, created_at, updated_at)`
- `archives(job_id, path, bytes, downloaded_at, purge_at)`: local copy, auto-deleted (14 days at most, shorter is better)

### Polling

DPAPI jobs can run for hours, so polling must not depend on an open browser tab:

- **Server poller:** `setInterval` in `hooks.server.ts` (`init`) that checks jobs still `in_progress` every 5 min and backs off up to 60 min.
- **UI:** a `query` remote function re-run on an interval while the page is open. It reads the DB, not Google.
- Get a fresh signed URL at download time, because they expire after 6 h.

---

## 4. Routes

| Route                                                 | Purpose                                                                                                    | Workshop moment                             |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `/`                                                   | What portability is, the three laws, the provider cards                                                    | Framing                                     |
| `/providers/[provider]`                               | Pick resource groups (grouped by product, sensitivity badges, time-filter flag) and an optional date range | "Granular consent"                          |
| `/auth/[provider]/start` (`+server.ts`)               | Builds state (+ PKCE), redirects. Splits into batches if too many scopes.                                  |                                             |
| `/auth/[provider]/callback` (`+server.ts`)            | Checks state, exchanges the code, calls `checkAccess`, saves the grant, **shows partial-consent gaps**     | "Users can say no to parts"                 |
| `/exports`                                            | Job list with live state, retry/cancel, a 24 h cooldown timer for time-based grants                        | "Async is the norm"                         |
| `/exports/[jobId]`                                    | Detail view: raw state JSON, signed URLs with expiry countdown, download                                   | "Show the wire"                             |
| `/explore/[jobId]`                                    | Parsed archive: timeline, counts per product, sample records, file tree                                    | **The wow moment**                          |
| `/grants`                                             | Active grants, expiry, renewal link, **Reset authorization**, delete local data                            | "Revocation and user control"               |
| `/inspector`                                          | Log of every outgoing HTTP call (method, URL, status, redacted body)                                       | Teaching tool, toggled by `DEV_INSPECTOR=1` |
| `/mock-platform/oauth/authorize`, `/token`, `/v1/...` | A fake platform that implements the **same contract** as DPAPI                                             | "This is what _you_ would build"            |
| `/learn/[step]`                                       | Workshop chapters, each linking into the live app                                                          | Guided track                                |

Use remote functions (already enabled in `vite.config.ts`): `form` for group selection, `command` for initiate/retry/cancel/reset, `query` for job and grant state. Keep OAuth redirects in plain `+server.ts` endpoints.

---

## 5. File layout to scaffold

```
src/
  hooks.server.ts                 session cookie → locals.session; start poller
  app.d.ts                        App.Locals { session }
  lib/
    server/
      env.ts                      typed $env/static/private access
      db.ts                       node:sqlite + migrations
      session.ts                  signed cookie, crypto helpers
      crypto.ts                   AES-GCM encrypt/decrypt for tokens
      http.ts                     fetch wrapper → inspector log, retries, 429 handling
      portability/
        types.ts  registry.ts  jobs.ts  poller.ts  archive.ts
      providers/
        google/
          index.ts                implements PortabilityProvider
          oauth.ts                auth URL, token exchange, refresh
          client.ts               DPAPI REST calls
          scopes.ts               resource-group catalogue (generated from docs table)
          schemas/my_activity.ts  parser → NormalizedRecord
        meta/index.ts             stub that throws NotImplemented, holds the TODO list
        mock/index.ts             client for /mock-platform
      mock-platform/
        store.ts                  fake users, seeded data, job simulation
    components/
      ScopePicker.svelte  JobCard.svelte  StateBadge.svelte
      Countdown.svelte  ArchiveTimeline.svelte  HttpLog.svelte
    portability.remote.ts         query/command/form remote functions
  routes/ (as in §4)
docs/
  PLAN.md  WORKSHOP.md  PROVIDER-CHECKLIST.md
data/                             gitignored: sqlite file + archives
.env.example
```

### `.env.example`

```
PUBLIC_BASE_URL=http://localhost:5173
SESSION_SECRET=change-me-32-bytes
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI=http://localhost:5173/auth/google/callback
GOOGLE_PROJECT_NUMBER=           # for the renewal link
META_APP_ID=
META_APP_SECRET=
DEV_INSPECTOR=1
```

### Dependencies to add

- `@sveltejs/adapter-node`: replaces adapter-auto. A long-running poller and file storage need a real server.
- `fflate`: unzipping archives
- Nothing else. Use `fetch` and `node:crypto` directly and skip `googleapis`. Raw HTTP is clearer to teach.

---

## 6. Build phases (each one is a workshop module)

> **Status (2026-12-14):** phases 1–2 are done (foundation + Chirp mock platform, end to end). The Google adapter is written but not yet tested against the live API (phase 3). Chirp now starts empty and receives real content through **Import from Google** (public YouTube videos + Google Play library by default, other YouTube groups optional): see the README. That answers open question 4 below; the Google mapping is built from the schema reference and still needs a check against a real archive. Meta (phase 6) is built as a push **destination**, not a client: see [`META.md`](META.md).

1. **Foundation:** adapter-node, env, db, session, `http.ts` with the inspector, layout and nav, `/` landing page.
2. **Mock platform end to end:** `/mock-platform/*` plus the `mock` provider. The whole flow (consent → initiate → poll → download → explore) works **with no Google account**. This is the safety net for live demos and the reference for "build your own".
3. **Google one-time export:** GCP project in Testing status, workshop accounts added as test users. Start with one _sensitive_ group such as `myactivity.myadcenter` or `youtube.public_videos`, then add a restricted one such as `myactivity.youtube`. Cover `accessType:check`, partial consent, `initiate`, polling, download, `reset`.
4. **Time-based and incremental:** refresh tokens (`access_type=offline`), the 24 h cooldown UI, `exportTime → startTime` chaining, cancel, retry with a new job id.
5. **Archive explorer:** parse `my_activity` records (`header, title, titleUrl, time, products, details…`) into one `NormalizedRecord`, then show a timeline and per-product counts. Inspect a real archive before writing parsers for other groups.
6. **Meta destination:** research showed Meta has no pull API. Its Export Your Information tool pushes data to registered destinations (Data Transfer Project), so this app is the OAuth _provider_ plus an importer API, the reverse of the Google flow. Built: consent screen, token/revoke endpoints, the four importer endpoints, an inbox, deep links into EYI, a setup checklist, a local simulator of Meta's worker, and privacy/security pages. Still manual: DTI Trust Registry, Business Manager, app review and end-to-end tests with Meta. Details, deployment notes and open questions in [`META.md`](META.md).
7. **Provider checklist:** `docs/PROVIDER-CHECKLIST.md`, the take-away for attending platforms. It covers granular scopes, one-time vs continuous access, async jobs, signed expiring URLs, a documented schema, reset and revocation, renewal UX, third-party verification, rate limits, and audit logging. Each item links to the matching mock-platform code.

---

## 7. Cross-cutting concerns

- **Privacy by default:** store tokens encrypted, purge archives on a timer, offer "Delete everything" on `/grants`, redact the inspector log (never log tokens or signed URLs in full).
- **Security:** `state` + PKCE, signed cookies, CSRF (SvelteKit's origin check plus remote functions), and never send a signed URL to the client without a reason. Proxy downloads through the server instead.
- **Errors to show off, not hide:** 429 time-based cooldown, `INVALID_ARGUMENT` for time filters, scope-mixing 400, expired signed URL, FAILED → retry.
- **Workshop logistics:** OAuth Testing status supports up to 100 test users with 7-day tokens. Collect attendee Google accounts beforehand, or demo from one account and let attendees use the mock platform.

---

## 8. Open questions for you

1. Hosting: local only (laptops) or a shared deployment attendees can reach? This decides adapter-node + VPS vs. something else, and the redirect URIs.
2. Should attendees sign in with their own Google accounts (test-user list), or only watch a demo account while they work against the mock?
3. Which Google resource groups matter most for a _social media_ audience? YouTube (`youtube.*`, `myactivity.youtube`) seems the natural fit.
4. ~~Should the app also cover the **receiving** side, i.e. importing the archive into "your platform", to show the full switch?~~ Done: Chirp imports from Google (`/mock-platform/import`).
