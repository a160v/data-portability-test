# Handover: from workshop alpha to a B2B import service

Written 15 December 2026 against `main` at `b387e39`. Read [`PLAN.md`](PLAN.md) for how the alpha was planned and [`META.md`](META.md) for the Meta side. This document is about what comes next.

**The idea.** A European platform plugs a service into its backend. Its users press "Import from Google" (later: other sources), consent, review what was found, and the data arrives in the platform in a clean, documented format. The platform never builds or maintains a connector to Google, TikTok, LinkedIn, and so on.

---

## 1. Summary

**What the alpha is.** A working, end-to-end version of the _import plumbing_: consent at the source, asynchronous export, streamed download, safe reading of the archive, mapping into typed items, a review step, delivery. "Chirp", a fictional platform built into the app, plays the receiving platform. The workshop UI around it is throwaway.

**What it has proven, and what not.** Against **real Google** (14 Dec 2026, one tester): OAuth consent with Data Portability scopes, `accessType:check`, starting an export, polling it to completion, and downloading the archive all worked. A transient Google `500` on one export was seen once. Not seen on real data: the mapping of a real archive, any YouTube archive, multi-part or very large archives, token renewal, restricted scopes (section 3.3).

**What to build.** A multi-tenant service: tenant platforms call a small API, users do the flow on hosted pages, tenants receive a canonical dataset through a webhook plus a pull API, and everything the service holds is encrypted, short-lived and deleted once the tenant acknowledges receipt.

**What carries over.** About 2,900 of the 11,400 source lines are domain logic that survives: the portability core, the Google adapter, the archive reader and the mapper (section 3.4). The shell does not: anonymous cookie sessions, SQLite, the in-process poller, the Chirp store and the workshop UI.

### The six decisions to make first

| #   | Decision                         | Recommendation                                                                                                                     | Why                                                                                                                                                       |
| --- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Whose Google OAuth client?       | **One shared client owned by the service**, verified once. Name the receiving platform in the disclosure. Dedicated project later. | Per-tenant clients would make every tenant do Google's verification, which removes the point of the service. Cost: a single point of failure (section 5). |
| D2  | How does data reach the tenant?  | **Signed webhook "ready" + pull API** (paged NDJSON, signed media URLs). Push and streaming later.                                 | Simplest to secure, lets the tenant control load, no tenant endpoint has to accept large uploads.                                                         |
| D3  | How long do we hold user data?   | **Until the tenant acknowledges, 24 h at most.** Encrypted, no staff access.                                                       | Google's Limited Use policy forbids human reading and restricts transfers; shorter retention shrinks every other obligation.                              |
| D4  | Legal role                       | **Processor for the tenant, and accountable "developer" towards Google.** Needs counsel to confirm.                                | The tenant decides the purpose; Google's policy still binds whoever holds the OAuth client (section 5). Not legal advice.                                 |
| D5  | Hosted pages or embedded widget? | **Hosted pages on a tenant-branded domain** (CNAME), reached by redirect.                                                          | The Google redirect is full-page anyway, and Google requires the disclosure to be in the app's own flow, immediately before consent.                      |
| D6  | First sources                    | **Google, sensitive scopes only** → LinkedIn or TikTok (pull APIs, need approval) → Meta (push model, needs vetting and routing).  | Sensitive scopes avoid the security assessment; see section 5 and 6.                                                                                      |

### What I would do first

1. **Get two design partners** and ask them for _their_ target schema. The canonical format (appendix B) is a guess until a receiving platform has tried to ingest it.
2. **Start Google's production verification now.** It is the critical path and its duration is not documented. It needs a privacy policy, a demo video and a production-grade product; see section 5.
3. **Collect real archives** (YouTube public videos, comments, Play library) from a handful of test accounts. The mapper was written from Google's field reference, because the folder layout inside the ZIP is undocumented. Real files will move the mapper more than any design work.

---

## 2. The product

### 2.1 Who it is for

A European platform (social, video, music, marketplace, app store…) that wants users to arrive with their history instead of starting empty. Today each source means a separate integration: its own OAuth app review, quotas, archive formats and policy terms.

**Why now.** DMA Art. 6(9) obliges gatekeepers to give users and authorised third parties free portability tools with continuous, real-time access, and Google's Data Portability API is its implementation (the Commission's DMA page cites it, up to 180 days per authorisation, no charge). Meta, LinkedIn and TikTok offer comparable routes (section 6). That makes the _receiving_ side the hard part, which is what this service sells. GDPR Art. 20 gives users the underlying right.

**What the tenant builds.** A button, one server call to create an import session, a webhook endpoint, and a function that turns the canonical items into their own data model. Roughly (an illustrative SDK; none exists yet):

```ts
// 1. in the tenant's backend, when the user clicks "Import from Google"
const s = await svc.importSessions.create({
	subject: user.id, // opaque to the service
	sources: ['google'],
	categories: ['youtube.public_videos', 'play.library'],
	returnUrl: 'https://tenant.eu/import/done'
});
redirect(s.url); // hosted, tenant-branded flow

// 2. webhook: import.ready_for_delivery  (signed)
for await (const item of svc.importSessions.dataset(event.id)) {
	await myPlatform.ingest(user, item); // kind: video | library | post | comment | ...
}
await svc.importSessions.ack(event.id); // service deletes its copy
```

### 2.2 The user journey

```
user          tenant app        the service (hosted pages)             source (Google)
 │ click Import ─▶│
 │                │ POST /v1/import-sessions ─▶ session + url
 │ ◀── redirect ──┤
 │ ─────────────────────────────▶ 1 choose categories (tenant allow-list)
 │                                 2 disclosure naming the tenant, affirmative consent
 │ ◀─────────────────────────────  redirect ─────────────────────────▶ Google consent screen
 │ ──────────── approve (can untick scopes) ───────────────────────────▶
 │                                 3 callback: save grant, accessType:check, initiate exports
 │                                 4 poll until COMPLETE, stream archive to storage, read it, map it
 │ ◀── (page updates itself; can leave and return) ──
 │                                 5 review: counts + samples per category, user unticks anything
 │                                 6 accept ─▶ webhook import.ready_for_delivery ─▶ tenant
 │                                              tenant pulls dataset ─▶ acks ─▶ service purges
 │ ◀── redirect to returnUrl ─────
```

Steps 1 to 6 already exist in the alpha with Chirp as the receiver (`/mock-platform/import`). Only the tenant boundary (the first and last arrows) is missing.

### 2.3 Not in version 1

- Continuous or recurring sync. Google's time-based grants (30 or 180 days) make it possible, and it is the long-term promise of Art. 6(9), but it needs a different delivery model.
- Exporting _from_ the tenant.
- Storing user data beyond delivery, analytics on it, or any human reading of it. Google's policy forbids the last two outside narrow exceptions.
- Video files. The alpha keeps details and links, never the media. Revisit when a tenant needs files; archives are gigabytes.

### 2.4 Commercial model (hypotheses, not researched)

A platform fee per tenant plus a fee per completed import; a free sandbox backed by the mock source; enterprise options such as a dedicated Google project and EU-only operations staff. Google's API itself is free, so the value is integration, compliance and upkeep. I did not research competitors or pricing.

---

## 3. What the alpha is

### 3.1 What it demonstrates

| Capability                                                    | Status                                   | Evidence                                                                                     |
| ------------------------------------------------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------- |
| Minimal-scope consent, request rules checked before redirect  | **Live**, after one stale-grant fix      | `providers/google/preflight.ts`, 13 tests; a real `400 invalid_request` was hit and resolved |
| Start export, poll, download                                  | **Live** for `play.library`              | Observed in the HTTP log (section 3.2); full flow against the mock source                    |
| Transient failures (500, 502, 503, 504) retried automatically | Simulated; one real `500` seen           | `portability/transient.ts`, 6 tests; browser run against a faked Google                      |
| Streamed download with a size cap                             | Tested on 400 MB synthetic archive       | Server memory stayed near 300 MB; `MAX_ARCHIVE_MB`                                           |
| Reading ZIPs without loading them (zip64, caps, selective)    | Unit tested                              | `portability/zip.ts`, 10 tests, one hand-built zip64 archive                                 |
| Mapping Google files to typed items                           | **Synthetic archives only**              | `chirp/google-mapping.ts`, 24 tests. Never run on a real archive                             |
| Review before delivery, optional ZIP download                 | Exercised in the browser, synthetic data | `/mock-platform/import/[id]`                                                                 |
| Retention and purge                                           | Implemented, not load tested             | `ARCHIVE_TTL_HOURS`, `purgeExpired*` in the poller                                           |
| Meta as a push source                                         | Simulator only                           | [`META.md`](META.md)                                                                         |
| Multi-tenancy, API keys, webhooks, audit                      | **None**                                 | Everything is keyed by an anonymous session cookie                                           |

### 3.2 What the real Google run showed (14 Dec 2026)

Read from the app's HTTP log that evening; the local database has since been cleared, so this is not reproducible from the repo.

- Token exchange `200` in about 0.6 s, then `accessType:check` `200` in about 0.4 s. The grant was **time-based** (`ACCESS_TYPE_TIME_BASED`).
- `initiate` for `play.library`: `200` in about 2.7 s. The archive was ready after three polls, about 8 s later, and two signed storage URLs were fetched successfully.
- `initiate` for `youtube.public_videos`: **`500 INTERNAL`** once, on a well-formed request, while the Play export on the same token succeeded. Google's docs call such failures transient. That is why initiate now retries, and why failed groups have a "Try again" button.
- The first login attempt failed with **`400 invalid_request`**. It was resolved after the stale-consent advice was followed (remove the app at `myaccount.google.com/connections`). That points to an earlier consent still held by Google for the same scopes; I did not see Google's own explanation. Google allows only one consent per scope.

### 3.3 What is not known

- The **folder and file layout of a real archive.** The mapper recognises files by column headers and JSON keys instead of paths. Any real archive can break that assumption.
- Whether a real YouTube archive imports at all. The `youtube.public_videos` export was never seen to finish.
- The result of the review and add step on real data.
- Behaviour with multi-part archives (`urls[]` with more than one entry), gigabyte video archives, token refresh over days, one-time access, and restricted scopes.
- Google's **numeric quotas** and the **country list**; neither is in the public docs I read.
- Whether the OAuth app is in Testing or Production status (tokens in Testing expire after 7 days).

### 3.4 Code map and what to do with it

| Area                                                                                 | Lines | Verdict                 | Notes                                                                                                                          |
| ------------------------------------------------------------------------------------ | ----- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `src/lib/server/portability/` types, registry, grants, jobs, archive, zip, transient | 1,234 | **Keep, generalise**    | The core. Add `tenant_id`, a storage interface instead of the local disk, a queue instead of the poller.                       |
| `src/lib/server/providers/google/` adapter, scopes catalogue, preflight              | 440   | **Keep**                | `scopes.ts` lists the groups, sensitivity and time-filter support; `preflight.ts` encodes Google's request rules.              |
| `src/lib/server/providers/common.ts`, `http.ts`                                      | 290   | **Keep, change**        | Add per-provider host allow-lists to downloads; stop logging bodies by default.                                                |
| `src/lib/server/chirp/google-mapping.ts`, `src/lib/chirp/catalog.ts`                 | 895   | **Keep, extract**       | Pure functions, well tested. Becomes the canonical mapper; move the group-to-kind table into configuration.                    |
| `src/lib/server/chirp/imports.ts`                                                    | 360   | **Refactor**            | The orchestration (create, consent, collect, preview, retry, discard). Replace the Chirp store write with "deliver to tenant". |
| `src/lib/server/chirp/store.ts`                                                      | 331   | **Drop**                | That is the receiving platform's job. Keep as the sample receiver for the sandbox.                                             |
| `src/lib/server/mock-platform/`, `src/routes/mock-platform/`                         | 2,300 | **Keep as test double** | A fake source that behaves like Google (failures, cooldowns, multi-part). It becomes the sandbox and the conformance suite.    |
| `src/lib/server/meta/`, `src/routes/meta/`                                           | 1,500 | **Keep as prototype**   | Meta's push model needs a different design in a multi-tenant service (section 6).                                              |
| `src/lib/server/{db,session,crypto}.ts`                                              | 340   | **Replace**             | SQLite and cookie sessions to Postgres and tenant identity; key derived from `SESSION_SECRET` to KMS (section 7).              |
| `src/routes/(app)/` workshop UI, inspector, explorer                                 | 2,100 | **Drop or internal**    | The HTTP inspector is worth keeping as a sandbox and support tool, not in production.                                          |

---

## 4. Target architecture

```
  tenant backend ──HTTPS API key──▶ ┌──────────── API + hosted pages (SvelteKit) ───────────┐
        ▲                           │ tenants, import sessions, consent pages, webhooks out   │
        │ signed webhooks           └───────┬───────────────────────────────────┬────────────┘
        │                                   │                                   │
        │                          ┌────────▼────────┐                 ┌────────▼─────────┐
        └──────────────────────────│ Postgres (EU)   │◀── jobs ───────▶│ queue + workers  │──▶ source APIs
                                   │ tenant-scoped   │                 │ poll, download,  │    (Google, …)
                                   └────────┬────────┘                 │ parse (sandbox)  │
                                            │                          └────────┬─────────┘
                                   ┌────────▼────────┐  envelope keys   ┌───────▼──────────┐
                                   │ KMS             │◀─────────────────│ object storage   │
                                   └─────────────────┘                  │ (EU, SSE, TTL)   │
                                                                        └──────────────────┘
```

**Recommendations**

- **Language and UI:** keep TypeScript and SvelteKit for the hosted pages and the tenant API. Move `portability/`, `providers/` and the mapper into a workspace package so the worker process can use them without the web framework.
- **Database:** Postgres in an EU region. Every table carries `tenant_id`; tenant scoping is enforced in one data-access layer, not at each query site. Use real migrations instead of the alpha's `SCHEMA` string plus `addColumn()`.
- **Queue and workers:** a Postgres-backed queue is enough to start. The alpha already stores `next_poll_at` per job, so the poller maps onto scheduled jobs with little change. Parsing runs in workers with memory and time limits, because archives are untrusted input.
- **Storage:** S3-compatible object storage in the EU, server-side encrypted, with a lifecycle rule that deletes after the retention period. The alpha writes `DATA_DIR/archives/<job>/…`; put that behind a storage interface first.
- **Secrets:** envelope encryption with a KMS; a data key per tenant. Tokens and archive data encrypted at rest (Google requires this, section 5).
- **Hosting:** EU region only, to make the data-residency promise simple.

### 4.1 Data model sketch

| Table                           | Purpose                                                                                                             |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `tenants`                       | name, branding, allowed sources and categories, retention, return-URL allow-list, status                            |
| `api_keys`, `webhook_endpoints` | hashed keys; endpoint URLs with signing secrets, delivery attempts                                                  |
| `import_sessions`               | `tenant_id`, `subject` (opaque), status, categories, `return_url`, timestamps, `purge_at`. Replaces `chirp_imports` |
| `grants`, `jobs`                | as in the alpha, plus `import_session_id` and `tenant_id`. Replaces the `session_id` column                         |
| `artifacts`                     | object-storage keys, sizes, checksums, expiry                                                                       |
| `audit_log`                     | who did what, when. Never contains user content or tokens                                                           |

### 4.2 Import session states

The alpha has `awaiting_consent → collecting → done` plus per-job `in_progress | complete | failed | cancelled`. The service needs:

`created → awaiting_consent → collecting → ready_for_review → accepted → delivered → purged`, with `cancelled`, `failed` and `expired` as exits. A session that is never acknowledged expires and is purged at `purge_at`.

---

## 5. Google: what shapes the service

From Google's Data Portability docs and policy as fetched on 14 Dec 2026 (the pages were last updated between Nov 2024 and Mar 2025; check for changes).

| Fact                                                                                                                                                                                               | Consequence for the service                                                                                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Approved use: a feature whose primary purpose is moving user data from a Google service **to another platform or service** for the user's benefit.                                                 | The service fits. The "other platform" is the tenant, so the UI must make clear who receives the data.                                                                                                                                      |
| **Limited Use:** transfers only to provide a user-facing feature clear from the UI and **with the user's consent**; **no human reading** of data except narrow exceptions.                         | Consent screen names the tenant. No support-staff access to content. Tenant delivery counts as a transfer.                                                                                                                                  |
| The **disclosure must be in the flow, immediately before the consent request**, not only in a privacy policy, and consent needs an affirmative action.                                             | **Known gap:** the "What happens with your data" box was removed from the import page at the owner's request on 14 Dec. Restore it before submitting for verification.                                                                      |
| The OAuth consent screen shows the **app's** name and logo, which must represent the app's real identity.                                                                                          | With a shared client (D1) users see the service's brand on Google's screen, not the tenant's.                                                                                                                                               |
| Verification: identity, privacy policy, description of use, demo video. **Annual re-verification**, and again after changes.                                                                       | Plan a recurring compliance task. Production and test need **separate Google projects**.                                                                                                                                                    |
| **Restricted scopes need a CASA security assessment**, possibly a Letter of Assessment from a Google-designated third party.                                                                       | Avoid them in the first release. See below.                                                                                                                                                                                                 |
| Tokens, and user data at rest, must be encrypted; keys in an HSM or equivalent. Incidents are reported to Google before public statements.                                                         | KMS envelope encryption; an incident procedure that includes Google.                                                                                                                                                                        |
| Of the 67 scopes in the catalogue I saved, **50 are sensitive and 17 restricted**.                                                                                                                 | The default alpha categories (`youtube.public_videos`, `play.library`, `play.installs`) are sensitive. Restricted ones include `youtube.channel`, `play.purchases`, `myactivity.youtube`, `myactivity.search` and `youtube.private_videos`. |
| DPAPI scopes cannot be mixed with other scopes; never `include_granted_scopes=true`; a scope can be consented to **once**; too many scopes break the URL.                                          | Already handled in `preflight.ts` and the start route. A second import of the same category needs `authorization:reset` first.                                                                                                              |
| One-time access: one export per scope. Time-based (30 or 180 days): one export per scope per 24 h; a repeat is refused (docs name both `FAILED_PRECONDITION` and `RESOURCE_EXHAUSTED_TIME_BASED`). | Handle both error shapes. The 24 h rule matters for any later recurring sync.                                                                                                                                                               |
| Start exports within 24 h of consent; jobs run seconds to 7 days; signed URLs last 6 h; data stays 14 days; a grant is reset about 14 days after the first export.                                 | Never rely on a URL you fetched earlier; `freshUrls` exists for this. The 24 h window needs a worker that reacts promptly after the callback.                                                                                               |
| OAuth clients unused for 6 months can be deleted. The app is not for under-18 accounts. Availability is limited to listed countries (EEA).                                                         | Keep the client active; the service must explain to ineligible users why it cannot continue.                                                                                                                                                |

**Consequence of the restricted scopes for the first release.** The channel profile (`youtube.channel`) is restricted, so without the security assessment a YouTube import has videos, playlists, comments and subscriptions but **no profile**. Decide with the design partners whether that is enough, or whether the assessment goes on the critical path.

**Single point of failure.** One shared Google project means one suspension (policy breach, security incident, quota abuse by one tenant) stops every tenant. Mitigate with per-tenant rate limits, abuse detection, and an option to move a large tenant to its own project.

---

## 6. Other sources (to verify before committing)

These come from public pages and search summaries read on 15 Dec 2026. None was tried hands-on.

| Source                       | Model                                                                                                                                                                                        | What to check                                                                                                                                                                                                                          |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **LinkedIn**                 | Member Data Portability API under the DMA: EU/EEA and Switzerland members; third parties accept additional terms; consent lasts up to a year; Snapshot API.                                  | Exact scope names (`r_dma_portability_3rd_party` was named in Microsoft's docs; sources disagreed elsewhere), the app review, the company-page requirement.                                                                            |
| **TikTok**                   | Data Portability API, launched March 2024: apply, security and privacy review, Login Kit approval too; request, status, download; webhooks optional. EEA users (one page also lists the UK). | Eligibility rules were recently updated; current scopes and review time.                                                                                                                                                               |
| **Meta**                     | Push model: the user starts it inside Meta, Meta calls our importer. Already prototyped in [`META.md`](META.md).                                                                             | A push destination is vetted once for the _service_, not per tenant. **Open design question:** how does the service learn which tenant the user wants the data to go to? A picker page after the push, or a tenant-specific deep link. |
| **Apple, Amazon, Microsoft** | The Commission's DMA page lists their portability resources. I did not read them.                                                                                                            | Whether each offers a third-party API, or only user downloads.                                                                                                                                                                         |

Also check the [Data Transfer Project](https://github.com/dtinit/data-transfer-project) and its data models before inventing yours (Meta's tool is built on it), and survey existing services that already offer this to platforms.

---

## 7. Gap list: alpha to production

Concrete items found in the code, grouped by workstream. File names are where to start.

**Security**

- `crypto.ts` derives one AES key from `SESSION_SECRET`. No rotation, no tenant separation. Replace with KMS envelope encryption.
- `http.ts` `openDownload` follows whatever URL the provider returns. Add per-provider host allow-lists and refuse private addresses (SSRF).
- The inspector is **on by default** (`DEV_INSPECTOR !== '0'`) and stores clipped, redacted request and response bodies. Off by default in production; never store content.
- Archives are parsed inside the web process. `zip.ts` caps inflation at the declared size and files are limited (25 MB for CSV/JSON, 10 MB for images), but there is no CPU or time limit and no sandbox. Move parsing into resource-limited workers.
- Imported images are accepted by content sniffing and size only. Add malware scanning if tenants will serve them.
- No rate limiting or abuse controls anywhere. Needed per tenant, per user, per source.

**Reliability**

- `poller.ts` is a single in-process `setInterval`, so one instance only and lost on restart. Replace with a queue and idempotent jobs.
- Downloads and archives live on local disk. Move to object storage; make downloads resumable.
- Failure handling: transient retries on initiate exist (`transient.ts`); polling, downloading and delivery need the same, plus dead-letter handling and alerts.
- Logging is `console.error`. Add structured logs without user content, metrics and tracing; define SLOs (for example: time from consent to `ready_for_review`).

**Multi-tenancy and API**

- Everything is keyed by `session_id`. Introduce `tenant_id` and `import_session_id`; remove the cookie as the identity.
- Build tenant admin: API keys, webhook endpoints with signing and retries, category allow-lists, return-URL allow-lists, branding.
- OpenAPI description, a TypeScript SDK first, a sandbox backed by the mock source.

**Privacy and legal**

- Data protection agreement, roles, sub-processors, records of processing, DPIA, deletion on request, breach procedure. Needs a lawyer; see D4.
- Consent and disclosure screens per tenant and per language; copy approved by counsel.
- Restore the in-flow disclosure (section 5).

**Product and quality**

- Replace guessed archive handling with fixtures from real archives; add them to `tests/`.
- Define the canonical format with design partners (appendix B). `meta` is currently a loose key-value bag capped at 60 keys.
- Accessibility review and localisation of the hosted pages. Tenants will ask.
- Error copy for the cases users really hit: stale consent at Google, ineligible country or age, expired one-time access, exports that take days.

---

## 8. Roadmap

Durations depend on team size and on Google's review time, which I could not find documented; treat phases as ordered, not dated.

| Phase                      | Goal                                            | Exit criteria                                                                                                                                                                                                 |
| -------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **0. Prove and unblock**   | Demand, legal path, Google verification started | Two design partners with their target schemas; production Google project and verification **submitted**; legal memo on roles; at least three real archives per category in `tests/`; quota answer from Google |
| **1. MVP**                 | One source, one pilot tenant, in production     | Tenant API, hosted flow, webhook and pull delivery; Postgres, queue, object storage, KMS; sensitive scopes only; pen test; pilot tenant imports real users' data                                              |
| **2. Hardening, source 2** | Reliability and breadth                         | SLOs met for a quarter; second source (LinkedIn or TikTok) live; incident drill; restricted-scope assessment if partners need the channel profile; ISO 27001 path                                             |
| **3. Scale**               | Continuous sync, Meta, self-serve onboarding    | Recurring exports using time-based grants; Meta destination vetted with tenant routing; tenant self-service console                                                                                           |

---

## 9. Risks and open questions

| Risk or question                                                                             | Why it matters                                 | What to do                                                                                    |
| -------------------------------------------------------------------------------------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Google verification takes longer than planned, or is refused for a multi-tenant intermediary | Blocks every tenant                            | Pre-brief Google if a contact exists; verify with the design partners named in the demo video |
| Shared Google project suspended                                                              | All tenants down at once                       | Rate limits, abuse controls, dedicated projects for large tenants                             |
| Archive format changes without notice                                                        | Mapper silently produces nothing or wrong data | Real-archive fixtures in CI, a nightly canary import, "unrecognised file" alarms              |
| Quotas are lower than demand                                                                 | Imports queue or fail                          | Ask Google early; per-tenant queues; show honest waiting times                                |
| Legal role is not what D4 assumes                                                            | Changes contracts, liability and obligations   | Counsel, before the first pilot                                                               |
| Tenants want video files or restricted data in the first release                             | Larger infrastructure and the CASA assessment  | Ask in discovery; keep file delivery out of v1                                                |
| Demand: do receiving platforms actually want this, and will they pay?                        | Everything else                                | Phase 0 interviews; do not build past the MVP without a signed pilot                          |
| Users drop out mid-flow (two consents, waiting time, Google error pages)                     | Value of the service is completed imports      | Measure each step; the alpha's single-page review and "come back later" help                  |

---

## 10. Runbook for the alpha

```sh
npm install
cp .env.example .env     # SESSION_SECRET needs 16+ characters for anything shared
npm run dev              # http://localhost:5173
npm test                 # 5 files, 53 tests, no network or database needed
npm run check            # svelte-check, expected 0 errors, 0 warnings
npm run lint             # prettier + eslint
```

Node 26 was used; the tests run `.ts` files directly through Node's type stripping, so use a version that supports it. `node:sqlite` needs a recent Node too.

**Run against real Google.** In a Google Cloud project: enable the Data Portability API (billing on), configure the OAuth consent screen, create a **web** client whose redirect URI is exactly `<PUBLIC_BASE_URL>/auth/google/callback`, and add the scopes. Put the id and secret in `.env`. In Testing status tokens expire after 7 days; fine for the alpha. The provider page in the app lists the redirect address and checks the rules Google applies.

**Configuration** (`.env.example` has the full list): `PUBLIC_BASE_URL`, `SESSION_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `DATA_DIR`, `ARCHIVE_TTL_HOURS` (default 24), `MAX_ARCHIVE_MB` (default 4096), `DEV_INSPECTOR`, `MOCK_JOB_SECONDS`, `MOCK_COOLDOWN_SECONDS`, and the `META_*` group.

**Gotchas learned the hard way**

- **`Error 400: invalid_request` at Google** most often means Google already holds a consent for those scopes (it was the cause on 14 Dec). The code now resets overlapping grants before asking again, but if the local database was wiped the token is gone and only the user can fix it: remove the app at `myaccount.google.com/connections`. The import page says so.
- **Cleaning the local data cleans the evidence.** `ARCHIVE_TTL_HOURS`, "Delete my Chirp content" and "Discard" remove jobs, logs and archives. Copy a real archive aside before experimenting if you want it as a fixture.
- **Cookies are shared across ports on `localhost`.** Two dev servers on different ports overwrite each other's session cookie. Use `127.0.0.1` for the second one. Vite also refuses a second dev server in the same project unless started with `--bypass-lock`.
- **Google can answer `500 INTERNAL` to a correct request.** Retry; the app does.
- **A time-based grant allows one export per scope per 24 h.** Repeated testing hits the cooldown.
- **`npm run lint` prints a parse message** for a code snippet in `.gemini/skills/.../*.md` (from the project scaffold). It still ends with "All matched files use Prettier code style!".
- The README layout table is current; `src/lib/remote/` holds the remote functions.

**Debugging.** Every outgoing call is in the **HTTP inspector** (`/inspector`), with tokens and URL signatures redacted. "What exactly did we send Google?" is usually the first question; the consent request is logged there too.

---

## Appendix A: tenant API sketch

A starting point to discuss with design partners, not a commitment. Server-to-server calls use `Authorization: Bearer <tenant key>`; webhooks carry `X-Signature: t=<unix>,v1=<hmac-sha256 of "t.body">`.

| Call                                           | Purpose                                                                                                                                                                 |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /v1/import-sessions`                     | Body: `subject`, `sources[]`, `categories[]`, `return_url`, `locale`, optional `metadata`. Returns `id`, hosted `url`, `expires_at`. Idempotent with `Idempotency-Key`. |
| `GET /v1/import-sessions/{id}`                 | Status and per-category state and counts. Never returns content.                                                                                                        |
| `GET /v1/import-sessions/{id}/dataset?cursor=` | The accepted items as NDJSON, paged. Only after `ready_for_delivery`.                                                                                                   |
| `GET /v1/import-sessions/{id}/media/{mediaId}` | Short-lived signed URL for an image or file.                                                                                                                            |
| `POST /v1/import-sessions/{id}/ack`            | The tenant has stored everything. The service deletes its copy.                                                                                                         |
| `DELETE /v1/import-sessions/{id}`              | Cancel; revokes the grant at the source if possible and purges.                                                                                                         |
| `GET /v1/sources`                              | Sources and categories the tenant may offer, with sensitivity and what each includes and leaves out.                                                                    |

Webhook events: `import.consent_granted`, `import.ready_for_review`, `import.ready_for_delivery`, `import.delivered`, `import.failed`, `import.expired`, `import.cancelled`. Retries with backoff for 24 h; every event carries the session `id` and a monotonically increasing `sequence`, so receivers can ignore duplicates.

## Appendix B: canonical format, version 0

Derived from the alpha's `DraftItem` (`src/lib/server/chirp/google-mapping.ts`) and its kinds. It is deliberately close to what Google provides, so treat it as a draft for partners to shape.

```ts
type Kind = 'profile' | 'video' | 'library' | 'post' | 'comment' | 'following' | 'watch' | 'search';

interface Item {
	schema: 'v0';
	kind: Kind;
	source: { provider: 'google'; group: string; key: string }; // key = id at the source; dedupe on it
	title?: string;
	body?: string;
	url?: string; // link back to the original
	time?: string; // ISO 8601, UTC
	meta?: Record<string, string | string[]>; // source-specific fields, labelled as Google labels them
	media?: { id: string; mime: string; bytes: number }[];
}
```

Known weaknesses: `meta` is untyped and capped (60 keys, values 1,000 characters, lists 50); there is no typed place for duration, language, category or country; media are only small images; `profile` has `name`, `handle`, `bio`, `country` only, and the alpha keeps it outside the item list.

How the alpha maps Google groups (`src/lib/chirp/catalog.ts`, `google-mapping.ts`):

| Google group            | Kind(s)           | Default | Sensitivity | Notes                                                                                                                                                       |
| ----------------------- | ----------------- | ------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `youtube.public_videos` | `video`           | on      | sensitive   | Merges the video, recording, text, sticker and collaboration files by video id; public videos only; keeps all fields as `meta`; the video file is not read. |
| `play.library`          | `library`         | on      | sensitive   | Title, type, dates, link; device attributes, payment method and gift data are **not** copied.                                                               |
| `play.installs`         | `library`         | off     | sensitive   | As above, source "Installed app".                                                                                                                           |
| `play.purchases`        | `library`         | off     | restricted  | Price and status kept; payment method, purchaser and gift data dropped.                                                                                     |
| `play.subscriptions`    | `library`         | off     | sensitive   | State, dates, price.                                                                                                                                        |
| `youtube.channel`       | `profile`         | off     | restricted  | Name, handle, bio, country.                                                                                                                                 |
| `youtube.posts`         | `post`            | off     | sensitive   | Community posts.                                                                                                                                            |
| `youtube.comments`      | `comment`         | off     | sensitive   | Text, the video it was on.                                                                                                                                  |
| `youtube.subscriptions` | `following`       | off     | sensitive   | Channels the user follows.                                                                                                                                  |
| `myactivity.youtube`    | `watch`, `search` | off     | restricted  | Supports a time filter (3 months, 12 months, all).                                                                                                          |

## Appendix C: sources read

- Google Data Portability API: overview, setup, OAuth configuration, methods, time-based access, troubleshooting, scopes, schema reference (YouTube, Play), and the "Data Portability API user data and developer policy" page, fetched 14 Dec 2026 from `developers.google.com/data-portability`. The `archiveJobs.retry` reference page was read on 15 Dec 2026.
- European Commission DMA page on end-user data portability (`digital-markets-act.ec.europa.eu`), seen through a search summary on 15 Dec 2026.
- LinkedIn Member Data Portability API (LinkedIn help and Microsoft Learn) and TikTok Data Portability API (TikTok for Developers, TechCrunch), seen through search summaries on 15 Dec 2026. Not tested.
- Meta: see the source list in [`META.md`](META.md).
