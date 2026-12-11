# Meta: receiving data through Export Your Information

Phase 6 of [`PLAN.md`](PLAN.md). Read this before touching `src/lib/server/meta`.

## What Meta actually offers

Meta has **no documented API a third party can use to pull a user's data**. Its portability tool is
**Export Your Information (EYI)** in Accounts Center, built on the open-source
[Data Transfer Project](https://github.com/dtinit/data-transfer-project) (DTP). It works the other
way round from Google's Data Portability API:

|                | Google (Data Portability API)        | Meta (EYI / DTP)                                              |
| -------------- | ------------------------------------ | ------------------------------------------------------------- |
| Who starts it  | This app, after OAuth consent        | **The user, inside Meta**                                     |
| Direction      | We call Google (`initiate` → poll)   | **Meta calls us**, one POST per item                          |
| OAuth roles    | Google = provider, this app = client | **This app = provider, Meta = client**                        |
| This app is    | A client                             | A registered **destination**, vetted by Meta and the DTI      |
| Needs a public | No (only a redirect URI)             | **Yes**: Meta's servers call the token and importer endpoints |
| deployment     |                                      |                                                               |

So Meta is a `mode: 'receive'` provider here: `PortabilityProvider`'s `initiate`/`getState` don't
apply, and everything lives in `src/lib/server/meta` plus the `/meta/*` routes.

Sources: [overview](https://developers.facebook.com/documentation/data-portability/overview),
[onboarding guide](https://developers.facebook.com/documentation/data-portability/onboarding-guide),
[deep links](https://developers.facebook.com/documentation/data-portability/deep-link-guide),
[self-serve testing](https://developers.facebook.com/documentation/data-portability/self-serve-testing),
[FAQ](https://developers.facebook.com/documentation/data-portability/data-port-faq),
[DTP Generic Importers](https://github.com/dtinit/data-transfer-project/blob/master/extensions/data-transfer/portability-data-transfer-generic/README.md).
Read in December 2026; Meta's docs change (the archive schema is "not backward compatible").

## The flow

```
user            Meta (EYI + DTP worker)                      this app
 │  opens EYI, picks us as destination
 │ ───────────────▶ redirect ───────────────────────▶ GET  /meta/oauth/authorize   consent (untick = partial consent)
 │ ◀─────────────── redirect_uri?code&state ◀──────── approve
 │  submits transfer (once, or daily/weekly/monthly for up to 3 years)
 │                  POST /meta/oauth/token authorization_code ──▶ access + refresh token
 │                  POST /meta/dtp/media | /social-posts | /blobs | /calendar   one POST per item
 │                  POST /meta/oauth/token refresh_token ──▶ new access token   (recurring runs)
 │                  POST /meta/oauth/revoke (Bearer) ──▶ grant revoked           (when finished)
```

Worker rules we implement (DTP generic importer): 2xx = stored; other 4xx = item rejected; 429/5xx =
retry; `413 {"error":"destination_full"}` = pause the job; `401 {"error":"invalid_token"}` = refresh
and retry; `401 {"error":"session_invalidated"}` = stop for good.

## What is built

| Piece                    | Where                                                                                                         |
| ------------------------ | ------------------------------------------------------------------------------------------------------------- |
| OAuth provider           | `lib/server/meta/oauth.ts`, `routes/meta/oauth/{token,revoke}`, `routes/(app)/meta/oauth/authorize` (consent) |
| Importer API             | `lib/server/meta/importer.ts`, `multipart.ts`, `routes/meta/dtp/[...path]`                                    |
| Storage + inbox          | `lib/server/meta/store.ts`, `routes/(app)/providers/meta`, `meta/inbox/[itemId]/file`                         |
| Deep links into EYI      | `lib/meta/deeplink.ts`, `components/meta/MetaDeepLink.svelte`                                                 |
| Setup checklist          | `components/meta/MetaSetup.svelte`                                                                            |
| Local stand-in for Meta  | `lib/server/meta/simulator.ts`, `routes/(app)/meta/simulator`                                                 |
| Privacy / security pages | `routes/(app)/privacy`, `routes/(app)/security` (Meta requires both)                                          |

Behaviour worth knowing:

- **Tokens and codes are stored only as SHA-256 hashes.** The client secret is compared in constant time.
- **Codes live 30 minutes**, not 60 s: Meta stores the code and exchanges it when the user submits
  the transfer, which can be minutes later. Refresh tokens last about three years (the longest schedule).
- Refresh returns **no new refresh token**; the old one stays valid (Meta's tester accepts "not received").
- **Partial consent:** the user can untick data types; the importer answers `403 insufficient_scope`.
- **Idempotent:** items are deduplicated per session (ids, or a content hash), so recurring transfers
  and worker retries don't duplicate. A repeat gets `200 {"status":"duplicate"}`.
- **Limits:** `META_MAX_ITEM_MB` per item (`413 item_too_large`), `META_QUOTA_MB` per session
  (`413 destination_full`). Received data is purged after `ARCHIVE_TTL_HOURS`.
- Files are stored under `DATA_DIR/meta/<session>/<random id>`, never by a name Meta sent. Only
  png/jpeg/gif/webp/avif are shown inline (not SVG); everything else is a download. Both with
  `nosniff` and a sandbox CSP.
- Calls Meta makes are visible in the **HTTP inspector** (marked "← in"), but only once the call is tied to
  a session. Failures before that (bad token, unknown client) go to the server log only.
- The importer is **liberal in what it accepts**: the README and the schemas disagree (paths with and
  without `/import`, `SocialActivity` vs `SocialActivityData`, `published` as number, string or ISO date).

## Security change you should know about

Meta's token request is a form POST with **no `Origin` header**. SvelteKit's built-in CSRF check
rejects those with a 403, and it **only runs in production builds**, so it passes in `vite dev` and
breaks once deployed. (The same bug already affected Chirp's own token endpoint: the previous production
build returns `403 Cross-site POST form submissions are forbidden` for it.)

Kit can only switch that check off wholesale, so `vite.config.ts` sets `csrf.trustedOrigins: ['*']` and
`hooks.server.ts` applies **the same rule** (form-like POST/PUT/PATCH/DELETE must carry our own
`Origin`) to everything except the server-to-server routes in `MACHINE_ROUTES`. It also runs in
dev now, so the two modes behave alike. If you add a route that other servers call, add it to
`MACHINE_ROUTES`.

## Deploying

1. Public **HTTPS** URL; set `PUBLIC_BASE_URL` to it.
2. **`BODY_SIZE_LIMIT=250M`** (or similar) in the process environment. adapter-node's default is 512 KB,
   which rejects photo/video uploads before the app sees them. `node build` does not read `.env`.
3. `SESSION_SECRET` (16+ chars). Leave **`META_SIMULATOR` unset/0** in production.
4. Run one instance, or put `DATA_DIR` on shared storage: files and sqlite are local.
5. Fill `CONTACT_EMAIL`, then **read `/privacy` and `/security`**. They are drafted from what the code
   does (what is stored, retention, controls), not legal text. Adapt them to your organisation.

## Registering with Meta (manual, in this order)

The Meta page in the app (`/providers/meta` → "Register this app with Meta") shows the exact values and live status.

1. [DTI Trust Registry](https://dt-reg.org/): Level 1 for photos/videos/posts/events, **Level 2 for archives (files)**.
2. Verify your business in Meta Business Manager; add your developer account ("Apps and integrations").
3. Create the **Data Transfer App** (use case: "Allow users to transfer their data to other apps"). Put its id in `META_APP_ID`.
4. Pre-approval form: DTI URL, data types, security standards. Common rejection reasons (FAQ): missing
   info, privacy policy without data-subject-rights provisions or not public, no security-reporting
   function, broken links.
5. **OAuth Configuration** form: OAuth URL, Access Token URL, Revocation URL, Client ID/Secret
   (choose them, put the same in `META_OAUTH_CLIENT_ID/SECRET`), scopes. Copy the **redirect URLs**
   Meta shows into `META_REDIRECT_URIS`; anything else is refused.
6. **Data import adapters**: choose _Universal Adapter_, endpoint `<base>/meta/dtp/`.
7. Run Meta's **self-serve tests** (below), then end-to-end tests with your assigned Meta engineer.
   Until activation only members of your Business Account see the destination in EYI.
8. Email `dataportability@meta.com` with App ID, display name and a launch contact.

Meta's self-serve OAuth tests map to: redirect → `/meta/oauth/authorize`; token → `/meta/oauth/token`
(`authorization_code`); refresh → same endpoint (`refresh_token`); revoke → `POST /meta/oauth/revoke`
with `Authorization: Bearer`, after which refresh must fail. The **simulator** (`/meta/simulator`)
runs all of that locally over real HTTP, plus a sample transfer. It follows the README and schemas
only, so it cannot replace the end-to-end test.

## Open questions (the docs don't say; ask your Meta engineer)

- **PKCE** and **client authentication** (Basic header vs body): both client-auth styles are accepted, PKCE is verified if sent.
- Is `redirect_uri` repeated in the token request? We only reject a _different_ value.
- Exact **redirect URL values**, and whether Meta sends a `scope` parameter (without one we offer all scopes).
- **Endpoint paths**: `/media`, `/blobs`, `/calendar`, `/social-posts`, with or without `/import`. Both work.
- How an **EYI "archive"** transfer is laid out over `/blobs` (folder and file order, sizes). The schema
  bundles are at `https://www.facebook.com/dyi/schema-bundle/?format=fb` and `?format=ig`.
- **Regional availability**, test accounts outside your Business Account, rate limits and timeouts.
- There is **no job start/end signal**, so the inbox can't say "transfer finished"; it only shows what arrived.
- Not read: the full `sections[n]` enum table (`deep-link-params`). `lib/meta/deeplink.ts` carries a starter set.
