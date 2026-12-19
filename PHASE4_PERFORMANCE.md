# Phase 4: performance and cost protection

Implemented locally on 18 December 2026. No commit, push, deployment, production database operation, dotenv edit, dependency update, or hosting/provider configuration change was performed. The Prisma schema and generated local client were updated intentionally; the live database was not changed. This report supersedes the performance/quotas follow-up items in the earlier phase reports, without changing their historical results.

## Changes

| Area | Result |
| --- | --- |
| AI spend protection | Shared MongoDB admission transactions enforce user/global request allowances and concurrency leases before a provider call. Invalid configuration or an unavailable budget store fails closed. An explicit kill switch and configurable completion-token ceiling are available. Provider requests are never automatically retried. |
| AI retries | A completed logical request can reuse its private result for 10 minutes. Its key includes owner, project, model, prompt, complete selected file contents, and request UUID. Ownership is checked before reuse. Concurrent duplicates admit one worker; stale worker tokens cannot publish over or release a replacement worker. |
| Project growth | Creation and duplication enforce owner/global project caps and daily creation limits atomically. Real owner/capacity writes serialize competing transactions. Existing over-limit accounts retain their projects. Existing creation UUID retries return their result without charging again. |
| Dashboard queries | Stable descending creation-time/ID keyset pages return 25 projects, reading at most 26 rows. The DTO includes only displayed scalars, the owner's favourite flag, and a small session-derived owner summary. Project code, email, account data, and unnecessary user joins are excluded. Next/First navigation keeps all existing projects reachable. |
| Database connections and reads | One Prisma connector is reused per application process, including production entry bundles. Session/user lookup memoization uses React's server-request cache. Starter files accompany an unsaved project's initial load, avoiding a redundant authenticated HTTP fetch. |
| Editor work | File updates copy only the changed path, reuse untouched nodes, and skip no-op changes. The explorer keeps a stable structural snapshot; opening a file resolves its latest live content. Stable callbacks and memoized explorer/AI panels avoid work on every keystroke. |
| Save/recovery work | Internal immutable snapshots avoid repeated full-tree clones. Existing defensive-copy defaults remain available to other consumers. Automatic IndexedDB writes coalesce for 250 ms; explicit flush, unmount, page hide and visibility changes flush pending operations. Failure retains pending work without a retry spin. |
| AI input cost | Context is collected only when generating. A bounded selection prioritizes the active file and entry files, keeps complete files, and skips generated directories, lockfiles, and selected secret/config file types. If no file fits, the panel explains the limit without sending a provider request. |
| Preview work | Serialized filesystem writes coalesce queued edits by path. File/folder changes apply filesystem deltas rather than restarting the runtime or reinstalling packages. Mount barriers, task deadlines and disposal protect newer runtimes. Pause/Start controls release or recreate the browser runtime explicitly. |
| Initial JavaScript | Monaco, WebContainer SDK, terminal, and the closed creation modal load through dynamic imports. A bounded terminal-output buffer preserves output emitted before the lazy terminal mounts. |
| Image cost | The image optimizer permits the existing GitHub/Google avatar hosts, with bounded size variants and a one-hour minimum cache TTL. Unknown/malformed avatar URLs fall back to the existing logo. COOP/COEP remain in place for WebContainers. |

React cache is invalidated for each server request and applies in the Server Component context; this change does not create a shared cache of authenticated data. See [React cache](https://react.dev/reference/react/cache). Dynamic imports defer feature code; see [Next.js lazy loading](https://nextjs.org/docs/app/guides/lazy-loading).

## Default allowances

Limits are enforced across application instances through the database, rather than an instance-local counter. Fixed minute/day windows use server time; daily windows follow UTC. These are conservative starting values, not a measured production capacity.

| Operation | Default |
| --- | --- |
| AI endpoint attempts | 30 per user per minute, before body parsing/project lookup |
| Admitted AI requests | 3 per user per minute; 10 globally per minute |
| Daily admitted AI requests | 20 per user; 200 globally |
| Active AI requests | 1 per user; 3 globally |
| AI completion ceiling | 12,000 tokens per request |
| New/duplicated projects | 10 per user per minute; 100 globally per day |
| Existing projects | 100 per user; 500 globally |
| Code saves | 120 per user per minute |
| Project loads, lists, metadata writes | 60 per user per minute for each operation group |

Optional server configuration, with no environment files modified:

| Variable | Default | Maximum accepted |
| --- | --- | --- |
| `AI_MAX_REQUESTS_PER_USER_PER_DAY` | 20 | 2,000 |
| `AI_MAX_REQUESTS_PER_DAY` | 200 | 10,000 |
| `AI_MAX_CONCURRENT_REQUESTS` | 3 | 10 |
| `AI_MAX_COMPLETION_TOKENS` | 12,000 | 12,000 |
| `MAX_PROJECTS_PER_USER` | 100 | 5,000 |
| `MAX_TOTAL_PROJECTS` | 500 | 50,000 |
| `MAX_NEW_PROJECTS_PER_DAY` | 100 | 50,000 |

Unset/empty numeric settings use defaults; supplied values must be positive integers within the documented bounds. Invalid settings stop affected admissions. `AI_GENERATION_ENABLED=false` disables generation; unset or `true` enables it. Other supplied values also disable it.

An admission is charged before contacting the provider. Failed, cancelled and unknown outcomes keep their charge because the provider may have incurred cost. The application never refunds based only on a missing response. Leases expire after 120 seconds, beyond the bounded provider request/body waits. A cache failure does not discard a valid generated answer; it may prevent a later retry from reusing it. Generation UUIDs survive retries while the panel remains mounted; a fresh intentional generation gets a new UUID. Reloads can start a new logical request.

Cached responses contain generated project code in MongoDB for the short reuse period. Responses use `private, no-store`; there is no shared HTTP cache. Application checks enforce expiry without waiting for TTL cleanup. File selection excludes obvious sensitive filenames, but does not detect every secret embedded inside source files.

Request allowances and output ceilings reduce exposure; they are not a guaranteed dollar spend cap. Provider pricing, input tokens, unrelated credentials/clients, and provider billing behavior still matter. Provider-level budgets/alerts and appropriate edge abuse controls remain operational requirements. The new limits add database work per protected operation; connection limits and latency must be measured on the actual hosting/database plans.

## Schema and index rollout

The local schema adds optional `User.projectWriteToken`, `UsageBucket`, `ResourceLease`, and `AiGeneration`, plus owner-pagination/relation/expiry indexes. No legacy backfill is required for the optional field. Project caps count actual existing rows. Prisma transactions require a MongoDB replica set; contention retries are bounded to three attempts with jittered backoff. See [Prisma 6 transactions](https://www.prisma.io/docs/orm/v6/prisma-client/queries/transactions).

The six-index plan includes:

- `Playground_owner_created_id`: `userId`, descending `createdAt`, descending `_id`.
- Relation indexes on `StarMark.playgroundId` and `AiGeneration.playgroundId`.
- `expiresAt` TTL indexes with `expireAfterSeconds: 0` on the three new ephemeral collections.

Prisma does not express TTL options in this schema. The helper creates missing indexes, converts matching ordinary expiry indexes with `collMod`, and supports repeat application. Conflicting names/options require operator review; it never drops an index. Ordinary-to-TTL conversion requires MongoDB 5.1 or later and sufficient database permissions. TTL cleanup is asynchronous; see [MongoDB TTL indexes](https://www.mongodb.com/docs/manual/core/index-ttl/).

The offline command makes no connection:

```sh
npm run indexes:phase4
```

Before any later deployment, apply and verify the plan in an isolated staging database. The mutating command requires an explicitly named application database and `PHASE4_DATABASE_URL` supplied privately to that process; it never loads dotenv files or accepts a URI argument:

```sh
node scripts/phase4-indexes.cjs --apply --database APPLICATION_DB
```

Do not run this against production as part of local validation. A future rollout needs its own reviewed database target and operational authorization. Avoid overlapping older instances that bypass the new limits. Retain Phase 2's revision-protection rollout requirements. Restart an existing development process after regenerating its Prisma client.

## Verification and measurements

- **196 automated regressions pass**, including 41 new Phase 4 tests for quotas/cache/concurrency, bounded pagination, structural sharing, draft coalescing, filesystem deltas/deadlines, context limits, avatar validation, connector reuse, and index planning/conflicts. Database unit fixtures explicitly substitute the database boundary.
- **12 real MongoDB integration checks pass** on a disposable MongoDB **8.0.40** loopback replica set using synthetic users/files only. They exercise simultaneous generation admission, cached retries without new charges, global concurrency/daily races, stale workers, competing project creation/idempotency, disabled owners, simultaneous revision saves, owner-scoped keyset pages, cascade deletion, and repeated index application including ordinary-to-TTL conversion. The official test executable was verified against MongoDB's complete archive SHA-256. The process and temporary database files were removed afterward.
- The real MongoDB pagination fixture used the planned owner index and returned 26 documents with **26 documents and 26 keys examined**. This small synthetic fixture does not establish production query latency or index behavior for every data distribution.
- **22 Chromium React/workspace checks** and **12 Chromium IndexedDB/reload checks** pass in disposable browser profiles. They retain existing editing/recovery/account-switch behavior and verify memoized panels, current AI context, and preview synchronization without runtime restarts. Preview/auth/provider boundaries are synthetic; these checks do not run real WebContainer WASM/npm or OAuth callbacks.
- **36 production HTTP/action-boundary checks** pass against the local production build with synthetic credentials, including protected actions/APIs, missing-secret handling, internal helper exclusion, and image-host rejection.
- The normal production build and type checks pass. Explicit lint of **30 changed TypeScript files** reports zero errors and zero warnings. A broader lint invocation also confirmed existing repository debt outside these changes: 29 errors and 16 warnings, primarily old `any`/unused declarations. That pre-existing debt was not folded into this phase.
- Hash checks confirm `.env`, `.env.local`, and `package-lock.json` are unchanged. No pre-existing source files were removed. Schema, Next image configuration and package scripts changed intentionally.

Production-build initial JavaScript, using the same local build reporting before/after:

| Route | Phase 3 | Phase 4 |
| --- | --- | --- |
| Dashboard | 185 kB | 181 kB |
| Playground | 267 kB | 185 kB |

These are build-reported initial-load sizes. Deferred features still download when used, so this is not a claim that all feature bytes disappeared or that production page latency fell by the same proportion.

The reproducible synthetic performance script uses 3,000 files, 200 edits per trial and five trials. In the recorded local run, full-tree cloning took a median **1,026 ms** versus **7.52 ms** for path copying. Copied/replaced folder/file objects per edit fell from **3,101 to 3**, excluding arrays. Identical final content, unchanged old snapshots and untouched-subtree reuse are asserted. Timings depend on the machine and workload; this is not a concurrent-user load benchmark.

## Local check commands and remaining operational work

```sh
npm run test:security
npm run test:performance
npm run test:reliability:browser
npm run test:reliability:workspace
npm run build
npm run test:security:http
npm run indexes:phase4
```

The opt-in `npm run test:performance:mongo` requires `MONGOD_TEST_PATH` pointing to a separately verified local executable. It never reads `DATABASE_URL` or dotenv, creates its own synthetic database on a temporary loopback replica set, and removes its own data after shutdown. No MongoDB service or new package dependency was installed. Verification used Node.js 24.24.0 because the machine's default Node shim was unavailable.

Before rollout, validate the index plan/permissions and query plans on isolated staging that matches the real MongoDB version/plan; measure connection counts, transaction latency, memory and CPU on Render; and exercise actual OAuth, AI billing controls and WebContainer/npm/terminal behavior in supported browsers. Add provider budgets/alerts and edge abuse protection using trusted proxy configuration. Preserve the Phase 3 backup/restore drill and deployment/rollback requirements. Automatic draft coalescing still permits loss of the latest uncommitted keystrokes on a sudden crash; it does not replace backups. No capacity claim for 10, 100 or 1,000 users, dollar-savings estimate, or public-launch readiness guarantee is made.
