# Phase 3: reliability and data protection

Date: 2026-12-18. Local implementation and verification only. Nothing committed, pushed, or deployed.

## Changes

| Area | Result |
| --- | --- |
| Draft recovery | Edits are journaled in IndexedDB independently of server autosave. Recovery records are scoped to the authenticated owner and project, with a separate record for each mounted workspace. Queued writes finish after navigation/unmount without publishing obsolete UI state. Acknowledging an older snapshot keeps newer edits and advances their base revision. |
| Recovery controls | Prior browser copies can be downloaded or explicitly discarded. Restore is enabled only when its base revision matches the loaded/current saved revision. A changed server snapshot requires downloading/merging the copy. Downloads and validated JSON imports are available, and load failures offer retry plus owner-scoped recovery downloads. |
| Storage failure | IndexedDB transactions are awaited through completion and request strict durability. Blocked/unavailable/full storage has bounded waits and visible guidance. A per-project limit of 16 copies rejects new records without evicting existing unsaved copies. Failed journal writes retain their latest operation for retry. |
| Navigation and save waits | Internal same-window links and dashboard Back save before navigating. Browser unload still warns about unsaved work. History/programmatic navigation is protected by the independent recovery journal rather than fragile router/history patches. Saves time out visibly, remain dirty, and ignore late acknowledgements; Phase 2 revision checks protect retries with unknown outcomes. |
| Project creation/duplication | Client retries retain a request UUID. Server writes use that UUID as the unique project identity, reuse only the authenticated owner's result, and handle identity races. Duplicate copies include the saved file snapshot in the same nested create with a fresh revision, rather than reverting to starter files. Legacy callers without a request UUID remain supported. |
| Dashboard failure feedback | Creation keeps the modal inputs on failure, bounds the wait, and blocks repeated submissions. Duplication retries reuse their pending request. Edit/delete waits are bounded; delete confirmation stays open until acknowledgement. The dashboard error boundary offers retry/sign-in rather than representing an outage as an empty account. Clipboard failure no longer reports success. |
| File operations | Explorer create/rename/delete actions now call the scoped store and serialized save controller. Failed persistence retains the changed draft for retry/recovery. File/folder renames remap open paths and deletions remove affected buffers. Empty extensions remain valid in dialogs and mount under their actual name. |
| Preview lifecycle | Setup mounts through the same filesystem queue as editor writes, installs once, and starts once per fresh runtime. It bounds mount/spawn/install/start waits, handles install failure/server exit, and cleans up processes, streams, listeners, and timers. It offers explicit restart. A hung SDK boot reports a retry/reload error while preserving exclusive boot ownership. |
| Terminal lifecycle | Late spawns cannot attach to the replacement terminal. Cleanup/interrupt cancels streams and processes, removes pending resize timers, and avoids overlapping commands. Input/history are bounded; existing clear/search/copy/log controls remain. |
| API/service failures | Session/project reads have deadlines. AI and template database failures produce generic retryable errors. Incoming JSON and AI responses are read with byte/time bounds; duplicate paths, malformed data, and oversized output are rejected. Provider requests time out, propagate cancellation, avoid automatic billable retries, and do not echo raw provider errors. AI cancellation/unmount ignores obsolete results. |
| Database recovery tooling | Added an encrypted backup/integrity-check/isolated-restore CLI and [operational recovery runbook](DATABASE_RECOVERY.md). It requires explicit private config and a separate key; no dotenv loading or credential arguments. Restore authenticates the full archive first, defaults to dry-run, generates a fresh recovery namespace, and never drops/promotes production data. |

## Compatibility and limits

No dependencies were installed or updated in this phase. The Prisma schema/client, lockfile, dotenv files, and WebContainer/Render configuration were not changed. No live database connection, schema operation, stored record update, real backup/restore, or service change was performed. New package scripts only expose local verification and recovery tooling.

Existing OAuth providers, ownership checks, dashboard operations, code editing, AI review/apply, and preview/terminal integrations remain. The intended changes are recovery/error feedback, functional explorer controls, saved-content duplication, and safe retries.

Browser drafts contain project code in this browser's origin storage. They survive logout and are offered only when the matching account/project is open; saved acknowledgements and explicit discard remove the relevant copies. They are not encrypted database backups and do not protect against access to the local browser profile. Browser storage can be cleared/evicted or fail before a transaction completes. A sudden crash can still lose the most recent uncommitted keystrokes; download copies for important work. IndexedDB's durability/storage behavior is browser-dependent; see [MDN's transaction documentation](https://developer.mozilla.org/en-US/docs/Web/API/IDBTransaction).

Restoring/importing is an explicit replacement of the current draft, subject to server revision checks. Save conflicts retain recovery/download options; no automatic merge or force overwrite was introduced. Closing/crashing during an unfinished storage write is not claimed lossless. Ordinary same-window link navigation awaits saves; history navigation retains recoverable drafts but is not blocked.

Creation/duplication request IDs are retained for retries while the dashboard component remains mounted. After a page reload or an unknown write result, refresh/check the dashboard before starting another logical creation. Metadata edits remain last-writer-wins; code snapshots retain revision conflict protection. Permanent project deletion still requires confirmation and recovery from a prior backup if needed; no trash or server-side version history is claimed.

The WebContainer SDK cannot cancel an unresolved boot. The app times out the visible wait and tears down any late result before permitting another boot; if the SDK never settles, a page reload is still required. Browser runtime/npm availability is independent of persisted project files.

## Verification

- **155 automated tests pass:** the previous 124 regressions plus 31 Phase 3 tests. They cover journals, late acknowledgements, storage failure, deadlines/cancellation, copied snapshots, idempotent request races/unknown outcomes, extensionless mounting, preview failures/cleanup, bounded JSON, template/AI service failure, and encrypted backup failure/tampering/default restore isolation.
- **12 real Chromium IndexedDB/reload checks pass** in a disposable profile. These verify actual transactions, owner/project isolation, foreign overwrite/removal rejection, latest queued writes after unmount, overflow without eviction, validation, and persistence across a new document.
- **19 real React/DOM workspace checks pass** with development Strict Mode. These exercise editing duplicate basenames, failed-save status/download, recovery after remount, restore/autosave acknowledgement, account/project switching, stale AI callbacks, file/folder CRUD, navigation with an unsuccessful save, and draft import. Auth/actions/preview boundaries use explicit synthetic fixtures; the real workspace/hooks/store and IndexedDB run in Chromium.
- Backup tests use actual filesystem streams and AES-GCM with synthetic archive bytes and a fake database-tool boundary. They verify authenticated plaintext before restore, wrong keys/tampering, failure/timeout cleanup, exclusive output creation, private config arguments, and dry-run/new-namespace behavior. They do not establish real MongoDB dump/restore compatibility.

- The final normal production build passes with configured lint and type checking enabled. Standalone TypeScript also passes with `--noEmit --incremental false`.
- Explicit lint of all **27 changed TypeScript files** reports **zero errors and zero warnings**. Existing lint debt elsewhere in the repository is outside this result.
- **28 HTTP/action-boundary checks pass** against the fresh production build, including the extra check that the internal idempotent creation helper is not a Server Action. These retain Phase 1/2 authentication, missing-secret, obsolete-cookie, account-action, and protected API coverage.
- File hashes confirm that `.env`, `.env.local`, `prisma/schema.prisma`, `next.config.ts`, and `package-lock.json` are unchanged, with no pre-existing source files removed.

## Running local checks

Verification used Node.js 24.24.0. Browser scripts need Chromium/Chrome/Edge; `TEST_BROWSER_PATH` can select an executable. They use temporary profiles and loopback servers, not the user's browser session. Node's native WebSocket client is required by these test scripts.

```sh
npm run test:security
npm run test:reliability:browser
npm run test:reliability:workspace
node node_modules/typescript/bin/tsc --noEmit --incremental false
npm run build
npm run test:security:http
npm run backup:database -- --help
```

The production HTTP checks use synthetic credentials and an unreachable local database, and never call production OAuth/AI services. A clean build still needs the application's existing Google Fonts endpoints. No test uses the configured production database.

## Remaining operational verification

Managed backup schedules, retention, off-host copies, alerting, recovery objectives, and an applied real restore drill still need configuration/verification against the actual database plan. The provided runbook makes those steps concrete; the scripts have not enabled a backup service. No local MongoDB daemon/running Docker daemon was available for transaction/cascade or real tool integration tests.

Before any deployment, use isolated staging to run real MongoDB backup/restore and revision/idempotency races, verify indexes/relations and deletion cascades, exercise Google/GitHub callbacks, and test preview/npm/terminal behavior in the supported browsers and Render's runtime. Simulate database outages, dropped save responses, a host restart, and offline navigation. Confirm acknowledged saves survive restarts and measure recovery time from an off-host backup.

Load testing, quotas/rate limits, monitoring/alerts, managed backup activation, broader accessibility/privacy work, and deployment/rollback validation remain future phases or external operational work. This phase does not establish public-launch readiness or a measured capacity guarantee.
