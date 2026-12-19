# Deployment and validation guide

The final checklist, review record, operator responsibilities, rollout, stop criteria and compatible rollback are in [the launch plan](LAUNCH_PLAN.md). The current decision is HOLD pending operational evidence and separate deployment authorization.

The observed live website is [Buildify on Vercel](https://buildify-eta.vercel.app/auth/sign-in). This guide replaces earlier generic instructions that assumed a different platform and recommended broad database access. No deployment, commit, push, environment edit or infrastructure change has been performed.

## Validate locally first

Use a supported Node installation; the completed local validation uses Node 24.24.0. The prepared CI matrix checks Node 22 and 24. Do not infer the live Node version from the development machine.

```sh
npm ci
npm run verify -- --audit
```

The gate supplies synthetic credentials and an unreachable local database to its application children. The normal build still needs the existing Google Fonts endpoints. Browser checks need Chromium/Chrome/Edge. No test should borrow production OAuth credentials, AI keys or the production database.

For verified local MongoDB/Tools executables, use `npm run test:production` to exercise the real production server, transactions, competing requests, restarts/outages and encrypted backup/restore in a disposable loopback replica set. See [monitoring and validation](OPERATIONS_MONITORING.md) and [database recovery](DATABASE_RECOVERY.md). Synthetic local timing is not a measured Vercel capacity or service guarantee.

## Review the existing Vercel project without changing it

Record the actual project/team, production domain and deployed source revision. Inspect Node version, build command, function region/memory/duration, environment separation, database connectivity, deployment protection and available rollback targets. Check the project's automatic Git deployment behavior before any later push. Public HTTP responses cannot verify these dashboard settings.

Keep production and preview databases, provider credentials and secrets separate. A preview that shares the production database is not an isolated test environment. Check connection budgets across serverless instances; the Prisma singleton only shares a pool within one process.

Use the narrowest database network access supported by the real plans, TLS and a separate least-privilege application identity. Do not automatically open database access to all addresses or reuse development credentials. Record any unavoidable network-access exception and its compensating controls.

## Prepare an isolated candidate for a later approved rollout

Before any deployment is authorized:

1. Finalize operator/contact facts and actual privacy/retention practices. Supply secrets privately through the platform, never committed files or command arguments.
2. Provision an isolated staging database and dedicated OAuth/provider test configuration. Confirm callback origins match that candidate. Review the actual provider model, feature support and spending controls; no paid generation was run by local validation.
3. Apply and verify the Phase 4 index plan only against the reviewed staging target. Verify all legacy unique constraints, new relation/pagination indexes, TTL options and representative query plans. Readiness is not an index check.
4. Configure monitoring/alert delivery and backup schedules, retain an off-host copy, and complete a restore drill. Test realistic large exports and long-running requests against the platform's actual duration limits.
5. Exercise the candidate with test accounts: both providers, explicit linking/revocation, multi-user isolation, simultaneous saves, quota failures, recovery after a lost response, deletion racing with saves/AI/linking, browser-storage upgrade and supported-browser preview/terminal behavior.

The prepared read-only preflight can check the candidate after an operator has separately approved and created it. It performs no deployment or database writes.

## Cutover and rollback constraints

No cutover is approved or executed by this guide. Before a future authorized production change, review a concrete candidate and recovery plan, verify a fresh backup, and prevent simultaneous incompatible writers. Old save/account-deletion implementations do not enforce the new revision/owner-write protocol. A gradual rollout or a return to an old writer can remove these protections.

Vercel retains immutable deployments and may expose older deployment URLs. Protect/restrict historical deployments or revoke their database access as part of the reviewed cutover. A production-alias switch alone is insufficient evidence that old instances cannot write. Existing tabs may require a reload; preserve/download unsaved drafts first. Skew protection is not a substitute for database-protocol compatibility.

Choose a tested rollback artifact that preserves ownership, session revocation, revisions, quotas and deletion coordination. Do not blindly revert to a pre-fix implementation. A code rollback does not restore deleted data or undo a database change. Verify rollback eligibility/configuration on the actual Vercel plan and use isolated restoration procedures when data recovery is needed. See [Vercel rollback documentation](https://vercel.com/docs/instant-rollback).

After any later approved rollout, run anonymous public probes, dedicated test-account workflows and monitoring/alert checks before declaring success. Keep the previous phase reports and the Phase 6 evidence with the reviewed release. A successful build or a responsive sign-in page alone does not establish public-launch readiness.
