# Phase 1 security changes

Date: 2026-12-17. Scope: AUD-01 through AUD-04 from the production-readiness audit.

## Changes

| Finding | Local remediation |
| --- | --- |
| AUD-01: project authorization and mass assignment | Every dashboard action requires a user ID. Edit/delete include the authenticated owner in the write predicate. Duplicate/favourite operations check ownership. Strict runtime schemas reject extra fields, invalid templates, and non-string IDs. Client input cannot set an owner or update related users/accounts. |
| AUD-02: credential-bearing Server Actions | Removed arbitrary user/account lookups from the action module. The internal JWT query lives in a `server-only` module and selects only ID, name, email, and role. The current-session helper is also server-only. None of these helpers is registered as a Server Action in the fresh production build. |
| AUD-03: vulnerable runtime packages | Pinned Next.js 15.5.31, sharp 0.35.6, NextAuth 5.0.0-beta.32, and the Prisma adapter 2.11.3. The lockfile contains Auth.js core 0.41.3 with no older copy. Linux native image packages are updated in the lockfile as well. |
| AUD-04: fail-open authentication | Middleware and backend helpers require a nonempty string user ID rather than a truthy auth object. Shared session mapping preserves IDs/roles in Edge middleware and server sessions. Unauthenticated listings stop before querying. Auth URL exemptions match the actual `/api/auth` path boundary. Protected APIs return JSON 401 responses. |

Creation errors now produce an error notification instead of navigating to an undefined project. Favourite failures revert the optimistic state. Valid project action signatures and OAuth providers remain available.

No database schema, stored records, dotenv files, Render settings, or WebContainer headers were changed. Dependency install lifecycle scripts were skipped. No commit, push, or deployment was performed.

## Verification

- 61 automated security/regression tests pass using application functions with explicit in-memory substitutes for database/provider boundaries.
- 17 HTTP/action-boundary checks pass against the actual production build on temporary loopback servers. These include anonymous access, malformed sessions, a valid encrypted session, and the actual missing-Auth-secret configuration failure.
- The fresh production Server Action manifest contains the intended eight project actions and two OAuth sign-in actions; no internal user/account/session helper is registered.
- TypeScript passes with `--noEmit --incremental false`.
- The normal production build passes with its configured lint and type checks enabled.
- Explicit linting of the nine changed application files reports zero errors and one pre-existing unused-variable warning.
- A registry advisory recheck returns no advisories for the selected Next.js, NextAuth, Auth.js core, Prisma adapter, and sharp versions. This is a targeted check, not a claim that the entire dependency tree is advisory-free.
- The patched native image library successfully encodes, resizes, and reads an image on the local Windows runtime.
- File hashes confirm `.env`, `.env.local`, the Prisma schema, and `next.config.ts` are unchanged.

## Running checks

Use a supported Node.js release. Verification here used Node.js 24.24.0; patched sharp requires Node.js >=20.9.0.

```sh
npm run test:security
node node_modules/typescript/bin/tsc --noEmit --incremental false
npm run build
npm run test:security:http
```

`test:security:http` requires an existing production build. It starts and stops its own servers, overrides credentials only inside the test child processes, uses an unreachable local test database address, and does not call OAuth providers or paid AI services. The unit suite does not open database connections.

The build uses the application's existing Google Fonts integration, so a clean build needs access to Google's font endpoints. Build verification was performed with synthetic process-local credentials and an unreachable local database, without editing dotenv files.

## Limits and remaining work

- The full explicit all-source ESLint scan still reports 45 errors and 31 warnings, compared with 48 errors and 35 warnings before this phase. The remaining findings are outside these P0 fixes. Next.js's default build lint scope is narrower than that explicit scan.
- The upstream `jose` package emits build warnings about optional compression APIs in the Edge Runtime. The actual encrypted-session middleware checks passed.
- Real OAuth callbacks, real MongoDB transactions/cascades, and Render's Linux runtime were not exercised. They still require isolated staging validation before deployment.
- Remaining audit findings, including automatic email account linking, deleted-user session revocation, editor save integrity, quotas, backups, and monitoring, are not resolved by this phase.
- Duplication preserves its existing metadata-only behavior; copying saved project files remains AUD-23.
- This work does not establish public-launch readiness or verified scaling capacity.
