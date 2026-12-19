# Public launch preparation

For dashboard-by-dashboard instructions and evidence to collect for every row, follow [the 14-check walkthrough](OPERATIONAL_CHECKS_WALKTHROUGH.md).

**Current decision: HOLD. Preparation is complete; public launch is not approved.** No commit, push, deployment, cloud configuration or announcement is authorized by this document. The supplied public origin is [buildify-eta.vercel.app](https://buildify-eta.vercel.app/auth/sign-in). No isolated staging origin or authenticated hosting/database access was supplied. Phase 6's anonymous observations do not identify the deployed revision or prove the local fixes are live.

The candidate preserves the IDE, templates, saves, draft recovery, imports/downloads, preview/terminal, Google/GitHub accounts and optional AI Builder. [Phase 6](PHASE6_VALIDATION.md) separates verified local results from unverified platform behavior. No 100/1,000-user capacity, uptime guarantee or production recovery time has been established.

## Final checklist and evidence

Assign an actual accountable person to each row; one person may fill multiple roles. An unavailable operator blocks launch. Store safe evidence references, timestamps and outcomes in restricted operational storage. Never include credentials, cookies, private code, keys or raw user data. The example intentionally contains no completed attestations.

| Check ID | Accountable role | Required evidence |
| --- | --- | --- |
| `operator_privacy` | Service owner | Real operator name/reachable support and privacy contact; actual providers, regions, retention/deletion including backups, and published privacy/terms reviewed against practice. Set public contact configuration and inspect candidate pages. Obtain appropriate policy review for the intended audience. |
| `hosting_environment` | Release operator | Vercel project/team, canonical origin, candidate deployment/build identity matching these inputs, runtime/region/duration/memory, DB connection budget, HTTPS/headers, separate staging DB/secrets, plan limits and automatic Git deployment behavior. Run private configuration checks. |
| `database_indexes` | DB operator | TLS/network scope and least privilege; read-only report confirming Phase 4 indexes/TTL and legacy unique constraints; representative query plans/data invariants. Review later index changes separately. Readiness alone is insufficient. |
| `oauth_sessions` | Test/release operator | Real Google/GitHub callbacks, logout, safe linking and expired/revoked/deleted sessions on the isolated candidate; secure cookies/canonical callbacks and production registrations reviewed. Synthetic JWT tests are supplementary. |
| `user_workflows` | Test operator | Two test accounts: create/open/edit/save/reload, conflict, lost-response retry, drafts, import/download, duplicate/star/delete, export and deletion races. DB outage/recovery only in isolated staging. Representative larger projects within actual platform limits. |
| `ai_provider_budget` | Service/billing owner | Actual NVIDIA model, service terms/region/data handling, enabled-state decision, limits, approved daily/monthly budget and delivered cost alerts. If enabled, one authorized synthetic generation and timeout/rate-limit checks on staging. If disabled, verify that behavior and record the decision. |
| `backup_restore` | DB operator | Active managed/off-host schedule/retention, backup age meeting approved recovery point objective, protected separate keys, failed-job alert delivery, isolated restore with application/data/index checks and measured recovery time meeting approved objective. |
| `monitoring_alerts` | On-call operator | Prepared production monitors, checked candidate live/ready probes, safe logs/retention/access, failure/cost alert delivery, acknowledgement/escalation test and separate low-frequency authenticated synthetic workflow. Sign-in HTTP 200 alone is insufficient. |
| `historical_writers` | Release/DB operator | Inventory of historical deployment/branch/custom URLs and old tabs; staging proof incompatible writers cannot reach the candidate DB; concrete protection/credential-isolation plan and safe draft handling. Include historical production domains. |
| `compatible_rollback` | Release/DB operator | Exact fallback build and retained configuration compatible with the current DB protocol; staging rehearsal preserving ownership, revisions, session revocation, quotas and deletion coordination; tested stop-traffic/recovery method on the actual plan. Pre-fix code is unsafe. |
| `support_incident` | Support/on-call owner | Working contact/monitored inbox, coverage window, backup operator/escalation route, incident record location and response procedure below; synthetic support request/response tested. |
| `browser_accessibility` | Test/operator owner | Supported-browser statement from actual tests; keyboard/focus, readable errors, screen-reader and real mobile checks, WebContainer limitations. Chrome emulation does not establish Safari/Firefox/device support. |
| `release_scope_comms` | Service/release owner | Named owner/window/audience, reviewed limitations, no open P0/P1 launch blockers and stop criteria. Choose an audience within measured staging limits. Review announcement only after release verification. |
| `secret_review` | Security/release operator | Review artifact/public bundle/logs/ignored files and actual source history for credentials/private data; CI/provider access and dependency audit. Separately rotate confirmed exposure. This workspace has no Git metadata, so history was not inspected here. |

Supporting procedures: [deployment](deployment_guide.md), [monitoring](OPERATIONS_MONITORING.md), [recovery](DATABASE_RECOVERY.md), [performance/indexes](PHASE4_PERFORMANCE.md), [privacy](PHASE5_UX_PRIVACY.md).

## Offline review command

```sh
npm run launch:check -- --plan
npm run verify -- --audit
npm run launch:check -- --fingerprint
```

Copy `launch/launch-record.example.json` to ignored `launch-record.local.json` when real evidence exists. Keep the example pending. Set the current fingerprint, actual distinct HTTPS staging origin and each row's `status: "verified"`, `verifiedBy`, ISO `verifiedAt` and private `evidenceRef`. Pending/failed/missing/duplicate rows block review. A different origin is necessary but does not prove database isolation; verify that separately.

```sh
npm run launch:check
npm run launch:check -- --record launch-record.local.json
```

Default **NOT_READY** (exit 1) for the example is expected, not a regression failure. `--plan` is **NOT_ASSESSED** (exit 0). Complete fresh evidence yields **READY_FOR_OPERATOR_REVIEW** (exit 0), always with `deploymentAuthorized: false`. The checker never deploys, contacts services, loads dotenv, authenticates, sends messages or proves attestations true. It prints fixed issue/check codes, not evidence contents. Missing/malformed/linked/oversized JSON fails closed. Keep real records restricted despite sanitized output.

The gate must include every standard step **and the full dependency audit**, complete within 24 hours (five-minute clock tolerance), and match current source identity. Attestations need a review timestamp within seven days; this is record freshness, not a backup-age allowance. Backup age must independently meet the approved recovery objective. Reverify affected rows after configuration/provider/data/release changes even within these windows.

The fingerprint covers exact bytes/relative paths in `app`, `components`, `hooks`, `lib`, `modules`, `prisma`, `public`, `scripts`, `tests`, `.github`, optional materialized `vibecode-starters`, and root package/lock, auth, middleware, route, instrumentation, Next.js, TypeScript, ESLint, PostCSS and component configuration. Empty directories/generated Prisma output do not affect it. Root environment/private files, docs, records, `node_modules`, `.next` and results are excluded. Linked/private-looking files within inputs are rejected. It is a same-checkout source identity, not a reproducible-build signature, secret scanner, dependency-content verification or deployed-artifact identity. Review the manifest when input locations change.

Validation fingerprints inputs before/after and fails on drift. Historical Phase 6 evidence is not retroactively bound to new code. Retain separate integration/restore results and rerun affected tests after material application/dependency/schema changes. Code changes require a fresh gate; review docs/configuration evidence separately.

## Future rollout — separate explicit authorization required

1. **Prepare.** Record fingerprint, staging build identity, checklist, backup/reference, compatible fallback, operators, recovery objectives and audience. Review candidate/recovery plan and automatic deployment behavior before any future push. Recheck Phase 6's live/candidate differences.
2. **Rehearse.** Use distinct DB, OAuth registrations and secrets. Test rollout, stop-traffic controls, alert delivery and compatible rollback. Preserve drafts; prove old deployments/tabs cannot write through alternate URLs. Keep access checks enabled.
3. **Decide.** Failed required check, open P0/P1, stale evidence, unexplained alert, unavailable operator or incompatible fallback keeps HOLD. Human review of evidence and later explicit operational authorization are required before commit/push/deploy/configuration/cutover work.
4. **Cut over only as approved.** Establish tested writer/traffic controls, verify a fresh recoverable backup and DB/index target, then follow the reviewed provider procedure for that candidate. Avoid mixed incompatible writers; split traffic only after compatibility is proven. Preserve/download drafts before required reloads. Record timestamps/deployment identity.
5. **Verify.** On the canonical origin, run anonymous preflight plus synthetic-account checks: both providers, create/save/reload/conflict, preview/terminal, policies/contact, export/account controls. Check anonymous health responses, headers, DB metrics and delivered alerts. Use synthetic data; avoid deleting real accounts. Record outcomes privately.
6. **Open gradually.** Share with a limited audience after verification; observe the first hour and expand within measured capacity/operator coverage. Anyone with the public origin can currently sign in; enforced invitation-only access needs separately tested controls. Publish the reviewed communication after success.

Vercel [Deployment Protection](https://vercel.com/docs/deployment-protection) has distinct scopes for generated URLs and production domains. Inspect actual settings and historical URLs; standard protection leaves production domains public. [Instant Rollback](https://vercel.com/docs/instant-rollback) restores retained configuration that may be stale: review secrets/environment/jobs/DB compatibility for that artifact. Current settings do not rewrite an old build. Check actual plan capabilities.

## Stop and rollback procedure

Halt expansion and escalate immediately for suspected cross-user access, disclosure, acknowledged-save loss/corruption, authentication bypass, unsafe deletion races or uncontrolled spend. Investigate two consecutive failed external probes or sustained unexpected readiness/5xx increases; treat unexplained save failures/conflicts, connection/duration exhaustion and missing backups as stop signals. Calibrate these initial rules from staging baselines; they are not an SLA.

The incident lead records UTC start/impact, deployment/configuration identity, safe event counts and last good backup. Preserve current data/drafts. Use the **tested, plan-supported** traffic/access control to stop affected operations. This repository has no global maintenance switch. Environment changes such as disabling AI require the provider's configuration/redeployment procedure and verification; historical deployments retain configuration. Use provider-level spending controls too.

For a code regression, choose the rehearsed compatible build, review retained configuration, perform the separately authorized rollback and repeat anonymous/synthetic checks. Keep incompatible historical writers restricted. Avoid code predating the security/data protocol. Without a compatible target, retain restrictions and prepare a reviewed forward fix.

For suspected corruption/deletion, involve the DB operator. Preserve the current DB; restore into a new isolated namespace using [the recovery runbook](DATABASE_RECOVERY.md), verify data/indexes/application, reconcile newer work and separately approve any DB cutover. Code rollback cannot restore deleted records. Do not schema-push, seed or overwrite production as a recovery shortcut. Verify integrity and workflows before declaring recovery.

## Post-launch monitoring

Assign actual primary/backup operators and keep escalation details restricted. Monitor externally: `/api/health/live` measures process response; `/api/health/ready` measures coarse writable replica-set/configuration readiness. Initially sample once/minute with agreed timeout/consecutive-failure rules. Track separately to avoid DB-outage restart loops. The previously observed live health URLs redirected to sign-in; verify future candidate responses before enabling monitors.

| Window | Operator actions |
| --- | --- |
| First 60 minutes | Active coverage. Verify immediately, then at 5/15/30/60 minutes: health, login/save synthetic result, safe errors/conflicts, durations, DB connections/storage, throttles, AI usage/spend and support. Keep rollback operator available. |
| First 24 hours | Review at coverage handoffs and at least morning/evening: backup success/age, alert delivery, budgets, writer restrictions and mobile/browser feedback. Pause expansion for unexplained failures. |
| Days 2–7 | Daily error/cost/support/backup review; compare baselines before expansion; review browser/privacy issues and record incidents/limit changes. |
| Steady state | Initial proposal: daily backup/alert/spend checks, weekly dependency/access/capacity/incident review, monthly isolated restore/coverage review. Owner must approve actual retention, drill frequency, RPO/RTO and budget thresholds before launch. Repeat after material changes. |

Follow [safe event/log rules](OPERATIONS_MONITORING.md). Events are bounded/sampled, not a complete audit trail; review DB/platform signals too. Check actual plan/retention/recipients/delivery for Vercel [logs](https://vercel.com/docs/logs/runtime) and [alerts](https://vercel.com/docs/alerts), or use a monitored alternative. No monitor, alert, backup job or spending cap was activated here.

## Support and communication drafts

Provide verified contact, supported browsers, policies and response coverage. Bug reports should contain timestamps, browser and safe event/request IDs; omit code, credentials, cookies and DB URLs. Verify identity for account requests; a claimed email address is insufficient. Escalate suspected security/data incidents immediately and have the responsible advisor review applicable notification obligations.

**Launch draft — complete/review after verification:** “VibeCode Editor is available at [confirmed URL]. Sign in with Google or GitHub to create private projects. Supported browsers and preview limitations: [verified statement]. AI: [actual enabled state and data-handling notice]. Privacy/terms: [confirmed links]. Support: [working contact/coverage].” Avoid capacity, uptime, compliance or retention promises without evidence.

**Incident draft:** “We are investigating [confirmed feature] since [UTC time]. Impact: [verified scope]. Please [safe action, such as downloading unsaved drafts]. Next update: [time/channel]. Contact: [verified route].” State confirmed facts; make data-impact claims only when supported. Update at the promised interval even when investigation continues.

**Resolution record:** impact/duration, actions, integrity/recovery verification, user action and follow-up owner/date. Initially target review within two working days; track fixes and repeat the failed drill. Drafts are prepared only; nothing was published or sent.
