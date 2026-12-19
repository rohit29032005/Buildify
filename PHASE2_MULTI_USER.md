# Phase 2: multi-user readiness

Date: 2026-12-18. Local implementation only; nothing committed, pushed, or deployed.

## Changes

| Area | Result |
| --- | --- |
| OAuth identities | Returning users are identified by their existing provider subject. Matching email alone cannot merge Google and GitHub accounts. New identities require verified email evidence; GitHub verification comes from its authenticated email endpoint. |
| Explicit account linking | The account menu offers Google/GitHub linking. A short-lived signed, HttpOnly intent is bound to the current owner, provider, and session version. Disabled accounts, different owners, expired intents, and revoked sessions cannot link. The owner update and identity creation use one nested database write. |
| Concurrent sign-in | Initial user and provider identity creation happen in one nested write. Bounded retries reuse only the exact provider identity after a uniqueness/write conflict. Concurrent providers sharing an email do not silently merge. Existing camelCase Prisma token fields are mapped to Auth.js's adapter contract. |
| Session lifecycle | Server session checks reread the current user, role, disabled flag, and session version. Deleted, disabled, and revoked sessions fail closed. Client session updates cannot grant roles or reset revocation. The account menu supports signing out all devices. Sign-in remains reachable with an obsolete cookie. |
| Editor isolation | Account and project identity scope buffers, Monaco model paths, and the preview lifetime. Switching scope clears old buffers; stale loads, saves, cleanup, and asynchronous file operations cannot update the next workspace. WebContainer boots and teardown are serialized. |
| File identity | Relative paths identify files throughout selection, editing, saving, and preview writes. Files such as `a/index.js` and `b/index.js` no longer collide. Ambiguous basename-only selections fail safely. Extensionless files and dotfiles remain supported. |
| Concurrent saves | Each save requires the loaded revision. Existing snapshots use an atomic conditional update; the existing unique project constraint arbitrates concurrent first saves. A stale tab receives a conflict instead of overwriting newer work. Missing/null legacy revisions are accepted once and upgraded on save. |
| Autosave feedback | One controller serializes pending snapshots and advances its revision only after acknowledgement. Failures retain the latest in-memory draft and show an error/retry state. Conflicts stop automatic overwrites and offer draft download or confirmed reload. Older acknowledgements do not mark newer edits saved. React effect replay creates a usable replacement controller. |
| Stale AI output | Applying generated changes checks their original file contents against the current draft. Edits made during generation cause a visible rejection instead of silent replacement. |
| Input limits | Server saves validate tree shape, unique paths, content types, cycles, traversal, depth, node count, and encoded size. Limits are 4,000 entries, 32 nested folders, 512-character relative paths, and 950,000 encoded JSON bytes. Titles/descriptions and AI project IDs are bounded as well. |

## Compatibility and local schema changes

- Added nullable `User.disabled`, `User.sessionVersion`, and `TemplateFile.revision`. Missing/null legacy flags mean enabled/version zero; legacy file revisions mean the initial snapshot. Existing project JSON strings, object trees, and starter arrays are supported.
- Existing users, OAuth providers, project ownership checks, dashboard operations, preview integration, and AI generation remain available. The intentional behavior change is that a second provider must be linked while signed in; email matching is insufficient.
- Prisma CLI and client are both pinned to 6.19.3, replacing the previous CLI/client version mismatch. The local client was regenerated and the schema validated. Phase 1's protected runtime package pins remain in place.
- No database connection, schema push, migration, backfill, seed, or index change was performed. No stored records were changed. The new application/client combination still requires staging verification against a MongoDB replica set before any deployment.
- A browser running the old save signature is rejected and must reload. Mixed old/new application instances must not remain active together during an eventual rollout: old writers do not enforce revisions. Rollback to the old writer likewise removes the concurrency protection.
- `.env`, `.env.local`, and `next.config.ts` are unchanged. Synthetic environment overrides were limited to verification child processes.

## Verification

- **124 automated tests pass:** 61 Phase 1 regressions and 63 Phase 2 cases. They cover ownership, identity races, explicit linking and revocation, adapter mapping, verified GitHub email, session failure handling, duplicate basenames, scope changes, stale asynchronous work, project validation, conditional saves, autosave retry/conflict handling, and React effect replay.
- The unit harness forbids loading the real database module and denies unmocked network access. Concurrency tests exercise application logic against explicit in-memory database substitutes; they do not prove MongoDB transaction behavior.
- TypeScript passes with `--noEmit --incremental false`.
- Prisma schema validation and local client generation pass.
- The normal production build passes with configured lint and type checks enabled.
- **27 production HTTP/action-boundary checks pass**, including inaccessible internal helpers, available authenticated account actions, anonymous access denial, provider availability, account-link error guidance, malformed cookies, missing-secret failure, and server rejection of a decoded cookie that cannot be validated against the database. The same cookie can reach sign-in without a redirect loop.
- Explicit lint of all 30 changed TypeScript application/declaration files reports no new findings. The only findings are the same 16 errors and four warnings already present in `playground-editor.tsx`; its original content was linted for comparison. The regular production build uses the project's narrower configured lint scope.
- Installed, locked, and declared package versions agree for the protected Phase 1 packages and both Prisma packages; the generated Prisma client is 6.19.3. File hashes confirm the dotenv files and `next.config.ts` are unchanged.

Run the checks with a supported Node.js installation (verification used 24.24.0):

```sh
npm run test:security
node node_modules/typescript/bin/tsc --noEmit --incremental false
npm run build
npm run test:security:http
```

The HTTP script requires a fresh production build. It creates and stops temporary loopback servers with synthetic OAuth credentials, empty paid-AI keys, and an unreachable local database. It checks the real middleware, auth/session routes, sign-in page, protected API responses, and Server Action manifest. It does not contact production, OAuth providers, or paid AI services. Clean builds still require the existing Google Fonts integration to be reachable.

## Remaining validation and later phases

No local MongoDB daemon or running Docker daemon was available. Real OAuth callbacks, MongoDB nested transactions/conditional updates/cascades, actual browser editor/preview interactions, and Render's Linux runtime have not been exercised.

Before deployment, use isolated staging with test accounts and a MongoDB replica set to verify:

1. Existing legacy accounts and projects load; both providers can register and sign in. Verified explicit linking succeeds, and anonymous matching-email sign-in does not merge users. Repeated/concurrent callbacks leave one provider identity and the correct owner.
2. Deleted/disabled accounts and all-device revocation invalidate existing sessions and protected operations. Revocation during linking rejects the pending link. A stale cookie can still reach sign-in.
3. Two tabs saving the same revision produce one success and one conflict, including simultaneous first saves and missing legacy revision fields. Database failures retain an unsaved draft; retry does not publish a false success.
4. Switching users/projects clears editor models, buffers, AI proposals, and preview runtime files. Duplicate basenames edit/save the selected full path. Rapid switching and development effect replay do not overlap runtime boots.
5. Download/reload conflict recovery works in a real browser. Discard confirmation and Back-to-dashboard save handling preserve the intended workflow.

Durable offline draft recovery, protection across every SPA navigation, backups/restoration, quotas, monitoring, load testing, and broader UX work remain later-phase tasks. Drafts retained here are in memory; closing/crashing the browser can still lose unsaved work. The existing unload prompt and explicit dashboard-back handling do not cover every route transition. Explorer add/delete/rename controls remain unwired in the workspace, and project duplication still copies metadata only; these existing limitations are not claimed fixed.

This phase does not establish public-launch readiness or measured multi-user capacity.
