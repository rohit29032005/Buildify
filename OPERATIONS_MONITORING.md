# Monitoring and production validation

The launch owner/coverage checklist, alert handoffs, stop conditions and first-hour/day/week schedule are in [the public launch plan](LAUNCH_PLAN.md). Complete real delivery tests and record operator evidence before launch review.

This runbook prepares monitoring for a later approved rollout. No uptime account, alert recipient, paid monitoring service, deployment, database setting or provider budget was configured by the local changes. The observed live URL is `https://buildify-eta.vercel.app`, hosted on Vercel. Earlier references to Render are historical and do not establish the settings of this deployment.

## Health signals

| Endpoint | Meaning | Use |
| --- | --- | --- |
| `/api/health/live` | The application route can respond. It does not require an account, OAuth secrets or the database. | Availability probe. |
| `/api/health/ready` | Required configuration has a valid shape, and MongoDB answered a ping/hello as a writable replica-set primary. Returns only `ready`/`not_ready`, with HTTP 200/503. | Dependency probe after the candidate is deployed to an isolated environment. |

Both responses forbid caching. Health exceptions in middleware match only those two exact paths. Readiness uses a five-second process-local cache and a shared two-second wait. If the driver takes longer, subsequent probes reuse its failed/timed-out result until that driver request settles; they do not create unbounded overlapping connection attempts. The cache is per process, not a global connection or request limit across Vercel instances.

Readiness does not prove index correctness, write privileges, backups, TLS policy, provider billing, OAuth callbacks, capacity or regional availability. The separate read-only index preflight checks the required unique, pagination, relation and TTL indexes. A public readiness response never exposes configuration values, database details, users or versions.

After a future approved deployment, configure an external monitor to GET the canonical liveness and readiness URLs once per minute, without cookies. A practical starting alert is two or three consecutive failures; verify that the alert actually reaches an operator. Do not turn a dependency failure into an automatic restart loop on a serverless platform. On Vercel, inspect function/dependency failures and limits instead. These are starting thresholds to tune with observed traffic, not an availability promise.

## Operational events

The application writes one-line JSON records with `kind: "vibecode_operation"`. Only fixed event names, a known component category, a known HTTP method, bounded elapsed milliseconds and a timestamp are allowed. No exception text/stack, headers, cookies, URLs/query strings, project IDs, owner identifiers, source code, prompts or environment values are included.

| Event | Interpretation/action |
| --- | --- |
| `request_error` | Next.js captured an unhandled server/render/action error. Correlate its time and route category with request failure metrics; reproduce details with synthetic data in staging. |
| `auth_error` | Auth.js emitted an error/warning. Check credentials/callback configuration and provider availability privately; never paste raw provider responses or credentials into logs. |
| `save_failed` | Saving returned an unavailable/rate-limited result. Watch for sustained failures and verify drafts remain downloadable. |
| `save_conflict` | A competing saved revision was detected. This is expected concurrency protection; a single conflict is not an outage. |
| `ai_failed`, `ai_limited` | A generation returned a server failure or quota rejection. Separate provider/configuration faults from intentional quotas. These events do not measure provider dollar spend. |
| `export_incomplete` | A stream failed before its completion marker. Ask the user to retry/check the downloaded file; protect any partial export as private data. |
| `account_deleted`, `account_delete_failed` | A deletion transaction completed or its result could not be confirmed. A failed/unknown response must not be described as successful deletion. No user identity is logged. |
| `readiness_failed` | A coarse readiness probe failed. Check database connectivity and offline configuration validation. |
| `server_started` | A server/edge instance initialized. Frequent starts on serverless infrastructure do not by themselves prove a crash. |

Each event type is limited to 30 emitted records per minute per process; a subsequent window can report suppressed records. These records are diagnostic signals rather than an exact audit ledger or durable metrics store. Logging failure cannot fail the application request. Host/framework/dependency logs may have their own behavior; review their redaction, access and retention independently.

Vercel exposes function output in [Runtime Logs](https://vercel.com/docs/logs/runtime). After an approved rollout, verify a synthetic failure appears there and configure available alerts/log drains with an explicit recipient and retention policy. Check actual plan availability/cost before enabling an add-on. No alert delivery or log retention setting was verified through the public website.

Suggested initial investigations: sustained readiness failure; several `save_failed` events over five minutes; increasing server 5xx/latency; repeated export/deletion failures; abnormal AI quota growth; and provider budget/usage warnings. Tune against a baseline and avoid treating every expected denial/conflict as an incident. Configure provider-side spend caps and billing alerts separately; application request quotas alone are not a spend guarantee.

## Validation commands

```sh
npm run verify -- --audit
npm run validate:production -- --config
npm run validate:production -- --origin https://ISOLATED_CANDIDATE_ORIGIN
npm run validate:production -- --database APP_DB
```

`verify` overrides child application credentials/URLs with synthetic loopback settings. It runs lint, regressions, types, schema validation, the normal production build, HTTP checks, IndexedDB, keyboard/privacy controls and multiple viewport checks. `--audit` also checks current public npm advisories. It does not deploy, run paid AI or connect to the configured application database.

The origin preflight performs ten anonymous GETs, follows no redirects and sends no account cookies. It expects the new candidate's health/public-page/auth boundaries; an older live deployment can legitimately fail this candidate contract. Use it for a deployment containing these changes, rather than interpreting its failure as proof an older service is down.

The database preflight requires `VALIDATION_DATABASE_URL` supplied privately to that process and an exact named application database. It does not read dotenv. It uses only `listCollections` and `listIndexes`; it never applies the index plan, backfills, seeds or deletes data. Database names/URIs must not be passed to logging tools or committed configuration files.

For deeper local validation, provide verified `MONGOD_TEST_PATH` and `MONGODB_TEST_TOOLS_PATH` executables and run:

```sh
npm run test:production
npm run test:production -- --browser
```

These commands ignore the application's database URL, create a private temporary loopback replica set, start the compiled Next.js server with synthetic settings/users, exercise real Server Actions and restore an encrypted backup into a new synthetic namespace. The optional real-browser check contacts Monaco/WebContainer public services using synthetic project code only. Neither command may be repurposed by adding a production database URL. Temporary processes/data/profiles are removed afterward. Real cloud credentials, managed-backup policies and off-host recovery are not validated by this local drill.

Reports in `validation-results/` are ignored local artifacts. They contain step results and synthetic timing summaries, not credentials or response bodies. The GitHub Actions workflow uses fixed official action revisions, Node 22/24, read-only repository permissions and synthetic settings; it has no deployment step or production secrets. The workflow has not been run on GitHub without a commit/push. Its default job does not imply the opt-in MongoDB/Tools integration gate ran.

## Remaining platform checks

An operator with project access must verify Vercel's deployed revision, build/start configuration, Node runtime, region, function duration/memory, environment separation, database connection budget, deployment protection, rollback eligibility, monitoring/alert delivery and billing controls. In particular, compare the 180-second export stream and bounded AI/database waits with the actual [function duration settings](https://vercel.com/docs/functions/configuring-functions/duration). No hosting-plan limit is assumed.

Verify real Google/GitHub consent/callback/linking with dedicated test accounts on isolated staging. Verify actual database TLS/access rules, replica-set topology, least privileges, all indexes, backup schedules, off-host retention and an isolated restore using real operator tools. Protect historical deployment URLs or revoke their database access before a future cutover: changing the production alias alone does not prove old writers cannot reach the shared database.
