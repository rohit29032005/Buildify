# Phase 6: testing and production validation

Completed the local candidate validation and limited live-site baseline on 18 December 2026. The local candidate passes the checks below. Full production launch sign-off remains pending authenticated platform/provider verification and an isolated candidate rollout; no deployment was authorized or performed.

No commit, push, deployment, real-account sign-in, paid AI request, production database write, hosting/provider setting change or environment-file edit was performed. The user-supplied live website received only anonymous read-only GET/HEAD checks. All data-changing, outage, restore and concurrency tests used temporary loopback processes and synthetic data.

## Implemented

| Area | Result |
| --- | --- |
| Health/readiness | Added anonymous `/api/health/live` and `/api/health/ready`. Liveness remains independent of authentication/database configuration. Readiness checks configuration shape and MongoDB's writable replica-set status, caches for five seconds and shares a bounded two-second wait without piling up stalled driver requests. Responses contain a coarse status only and forbid caching. |
| Error monitoring | Added Next.js instrumentation and fixed-schema operational events for server/auth errors, save failures/conflicts, AI failures/quotas, incomplete exports, deletion outcomes and readiness failures. Auth.js no longer forwards raw error objects through its configured logger. Events exclude credentials, headers, URLs, identifiers, code and exception text, and have a bounded per-process volume. Monitoring failure cannot fail a request. |
| Security validation | Refreshed dependencies against current npm advisories. Targeted updates/overrides remove all reported findings across the full production/development dependency graph. Added `nosniff`, a referrer policy and a minimal CSP limiting framing/base/object embedding while retaining the existing WebContainer isolation headers. |
| Full-source quality gate | Replaced the obsolete lint command with explicit coverage of all application modules and zero allowed warnings. Resolved existing findings with actual Monaco/React types and supported editor options; no lint rules were disabled to obtain a pass. |
| Editor lifecycle | Corrected a real cleanup bug: Monaco's `addCommand` returns a command ID, while the old code attempted to dispose it. The Tab shortcut now owns a disposable action, keeps normal indentation and releases cleanly. Removed 34 editor debug statements, including suggestion-text logging. The dormant legacy suggestion hook's acceptance callback now executes its intended edit and is tested. This does not add a new autocomplete API or expose a new product feature. |
| Repeatable validation | Added `npm run verify`, opt-in production-server/MongoDB recovery tests and read-only configuration/origin/index preflight commands. Prepared a GitHub Actions workflow with Node 22/24, fixed official action revisions, read-only repository permissions, no persisted checkout credentials, no production secrets and no deployment step. |
| Current documentation | Added the monitoring runbook and replaced outdated deployment instructions with a guide reflecting the observed Vercel host. Corrected the README's outdated local-AI/setup descriptions and marked historical prototype documents as non-authoritative readiness evidence. |

The framework/ORM remain Next.js **15.5.31** and Prisma **6.19.3**. Zod is **4.6.6**. Patched transitive versions include deepmerge-ts **8.0.0**, Effect **3.22.1**, KaTeX **0.18.2**, nanoid **3.3.18**, PostCSS **8.5.23**, source-map-js **1.2.2**, brace-expansion 1.x **1.1.21**, and tar **8.0.2**; compatible development-tool updates were also resolved into the lockfile. The deepmerge/tar overrides cross those libraries' major versions, so clean installation, Prisma generation and functional validation were checked rather than assuming compatibility. Review/remove overrides when upstream parents adopt their fixes.

The refreshed audit initially reported 13 production dependency entries, including eight high severity entries; the wider graph also included development-tool findings. After remediation, the full audit reports **zero known vulnerabilities**. This is an advisory snapshot, not a guarantee against undisclosed flaws. Examples of the reviewed upstream fixes include [deepmerge-ts](https://github.com/advisories/GHSA-ggr8-5vv4-36mx), [Effect](https://github.com/advisories/GHSA-7589-6fvf-x4pw) and [Zod](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5).

## Verification results

| Check | Verified result |
| --- | --- |
| Automated regressions | **222 pass**: previous 209 plus 13 Phase 6 cases for configuration, probes, exact middleware exceptions, secret-safe/bounded logging, read-only preflight and editor lifecycle/acceptance. Database unit fixtures remain explicit substitutes. |
| Production HTTP boundaries | **52 pass** against the fresh production build, including missing-secret behavior, inaccessible internal helpers, protected actions/APIs, public information pages, exact health routes and the response headers. |
| Browser component/workspace checks | **134 pass** in isolated Chromium profiles: 12 IndexedDB/reload, 27 workspace checks at 320 px, 27 at 375 px, 24 at 1440 px, and 22 privacy/account/AI/real-keyboard checks at each of 320/375 px. These execute React/hooks/store/IndexedDB and compiled styles, with explicit auth/action/editor/runtime boundaries where documented by each harness. |
| Existing real MongoDB regressions | **20 groups pass** again with the patched dependencies: actual transaction/quota races, stale workers, idempotency, pagination/index plans, save conflicts, cascades, revocation, legacy records and rollback. |
| Full-stack production integration | **32 checks pass** through the compiled Next.js server, real Auth.js JWT/database validation, actual HTTP Server Actions and real MongoDB. No database/action mocks are used in this suite. Synthetic encrypted cookies bypass the external provider handshake deliberately; they do not prove real Google/GitHub login. |
| Actual editor/runtime | Chrome **158.0.8127.108** mounted actual Monaco in the compiled app, confirmed cross-origin isolation, installed/started the synthetic project's real WebContainer preview, verified the paused state, and returned to the dashboard after editor unmount. No paid AI was called; the public runtime/CDN received synthetic code only. |
| Backup and restore | Real MongoDB Tools **100.20.1** dumped synthetic data, encrypted/authenticated the archive and restored it into a fresh recovery namespace. Restored user/code contents and required unique/relation/TTL indexes match. Source data stayed intact. |
| Clean install | `npm ci` succeeded in a separate temporary directory with actual postinstall Prisma generation. Generated models, native image processing, KaTeX rendering/trust restrictions and configuration merge compatibility passed in a child process. The temporary installation was removed. |
| Quality/build/security | Full application ESLint reports zero errors/warnings; standalone TypeScript, schema validation and the normal production build pass. Full production/development npm audit reports zero findings. |
| CI preparation | Workflow YAML parses, uses the verified official action revisions and contains no publish/deploy step. It has not run on GitHub because nothing was committed or pushed. The default CI job does not claim the opt-in MongoDB/Tools suite ran. |

The production suite verified rendered owner isolation; foreign/malformed/cross-site write denial; competing revision saves; idempotent creation; saved-code duplication; favourites; private export; persistence across a Next.js restart; liveness/readiness separation during database shutdown; denied/unsuccessful saves during outage; recovery after MongoDB restart; authenticated multi-user requests; session revocation; account deletion and preservation of another user's workflow; and absence of the seeded credential in captured operational logs.

MongoDB **8.0.40** ran as a temporary loopback replica set without cloud authentication/TLS. Its executable matched the binary digest established from the complete official archive in earlier validation; Database Tools matched MongoDB's published archive checksum. These tests verify application/database behavior, not the actual cloud database's permissions, encryption, topology, backup plan or networking.

The concurrency samples contain only one request and one batch of ten authenticated requests on this Windows machine. They are functional isolation checks, not a production load test or a capacity/SLA estimate. The tiny synthetic backup/restore time is not a production recovery objective. No claim is made for 100/1,000 simultaneous users. Exact local timings are retained in the ignored integration evidence.

Clean installation still emits existing xterm-package deprecation and npm dependency-lifecycle review warnings. No npm configuration was changed globally, and the native/install checks passed. These warnings do not appear as known vulnerabilities in the refreshed audit; future dependency maintenance should address them without treating them as proof of a currently exploitable application issue.

File hashes confirm `.env`, `.env.local` and `prisma/schema.prisma` are unchanged. Dependency manifests/lock and response-header configuration changed intentionally as described above. No pre-existing source file was removed. Temporary database data, browser profiles, clean-install files and downloaded test executables were removed after validation.

## Live Vercel baseline

The user supplied [the live sign-in URL](https://buildify-eta.vercel.app/auth/sign-in). Anonymous read-only checks observed:

- Sign-in: **HTTP 200**, with Google and GitHub controls.
- Provider listing: **HTTP 200**, both providers present and their advertised callback origins matching the live origin. Provider credentials, consent and completed callbacks were not tested.
- Dashboard: **HTTP 302** to the same-origin sign-in page; no anonymous dashboard access was obtained.
- COOP `same-origin`, COEP `require-corp` and an HSTS header were present.
- The sampled responses lacked `X-Content-Type-Options` and `Referrer-Policy`. The candidate now supplies these; no live headers were changed.
- Both new health URLs redirected to sign-in, so they are not usable as anonymous live probes in the observed deployment. The sign-in response did not contain the candidate's `/privacy` or `/terms` links.

The exact deployed source revision and platform settings remain unverified. A responsive sign-in page is not evidence that the unreleased local fixes are deployed. Initial requests experienced a transient timeout; subsequent bounded GET/HEAD requests responded. That observation alone does not establish uptime or an application outage. No cookies, real accounts, user records, provider-generation calls, load tests or deployment actions were used for this baseline.

## Evidence and commands

Phase 7 adds source-bound release evidence and reruns the standard gate. `phase6-gate.json` now represents the latest run; the original Phase 6 gate is retained locally as `validation-results/phase6-gate.before-phase7.json`. The separate Phase 6 MongoDB/restore/browser integration and clean-install reports remain historical evidence; see [Phase 7](PHASE7_LAUNCH_PREPARATION.md) and [the launch plan](LAUNCH_PLAN.md) for the current review status.

Ignored local machine-readable evidence:

- [Validation gate](validation-results/phase6-gate.json)
- [Full-stack/browser/database/restore integration](validation-results/phase6-integration.json)
- [Clean installation](validation-results/phase6-clean-install.json)
- [Live read-only observations](validation-results/phase6-live-readonly.json)

```sh
npm run verify -- --audit
npm run validate:production -- --help
npm run test:production -- --browser
```

The production test requires verified `MONGOD_TEST_PATH` and `MONGODB_TEST_TOOLS_PATH` executables. It never accepts a production database URL. The HTTP/index preflights are read-only, explicit-target commands; see [monitoring and validation](OPERATIONS_MONITORING.md). Integration reports mark an unfinished/failed run accordingly, so an interrupted run cannot retain an earlier green result. Node **24.24.0** was used for the completed local checks; Node 22 and Linux/Vercel behavior remain CI/platform validation targets rather than locally verified results.

## Production sign-off still required

Authenticated operator access and an isolated candidate are needed to verify real Google/GitHub callbacks/linking; the actual AI model, provider contract/billing controls and one controlled generation; Vercel's deployed revision, runtime/region/memory/function duration and connection budgets; actual database TLS/privileges/indexes; managed/off-host backup retention and restoration; monitoring retention and delivered alerts; old-tab/deployment compatibility; and a controlled rollout/rollback exercise.

These are outstanding verification items, not invented successful checks. The user prohibited deployment, and no isolated candidate URL or authenticated platform access was supplied. Operator/contact and actual retention/location facts from Phase 5 still need finalization. Safari/Firefox, real mobile devices and assistive-technology testing also remain outside the Chrome desktop/emulation evidence.

Use [the deployment validation guide](deployment_guide.md), [monitoring runbook](OPERATIONS_MONITORING.md), [database recovery runbook](DATABASE_RECOVERY.md) and Phase 4's reviewed index rollout. Protect old deployment URLs or revoke their database access before a future cutover; an alias switch alone does not remove incompatible writers. Local liveness/readiness and safe events are implemented, but live monitors/alerts have not been activated or delivery-tested. Vercel's [runtime logs](https://vercel.com/docs/logs/runtime), [duration settings](https://vercel.com/docs/functions/configuring-functions/duration) and [rollback behavior](https://vercel.com/docs/instant-rollback) provide the platform-specific checks; no plan-specific capability is assumed.

**Verdict:** local candidate validation passed; limited live baseline checked; full production/public-launch sign-off is pending those operational checks and a later approved rollout. No commit, push or deploy was performed.
