# Complete the 14 operational checks

This is a guided evidence-collection worksheet for the [launch plan](LAUNCH_PLAN.md). Start with the read-only steps below. No commit, push, deployment or production cutover is authorized. Keep every checklist row pending until its complete acceptance evidence exists. A recorded plan is useful progress, but does not establish that a setting, alert or restore actually works.

## Start here

Your existing app is [the live sign-in page](https://buildify-eta.vercel.app/auth/sign-in). Its base website address is `https://buildify-eta.vercel.app`.

**Staging means a separate test copy of the app, with its own database and test credentials.** A different URL using the live database is not isolated staging. No staging address has been supplied. We can inspect dashboards and prepare decisions now; tests of the unreleased candidate on hosted staging must wait for an existing matching isolated copy or separately authorized deployment. Do not use live users or the production database for deletion, outage, restore or load tests.

First reply with the public operator name/contact email, whether your DB provider is MongoDB Atlas, and whether AI should be enabled at initial launch. These are decisions, not permission to publish or change settings. No passwords, API keys, cookies or database connection strings belong in chat.

Open these existing accounts in your own browser as needed:

- [Vercel dashboard](https://vercel.com/dashboard): open the project whose domain is `buildify-eta.vercel.app`.
- [MongoDB Atlas](https://cloud.mongodb.com/), if it is your provider: select the organization/project containing the app's cluster.
- [Google Cloud Console](https://console.cloud.google.com/): choose the project containing your OAuth client.
- [GitHub developer settings](https://github.com/settings/developers): choose the existing OAuth app.
- [NVIDIA API Catalog](https://build.nvidia.com/), if AI will be enabled: use the account that owns the API key.

Read-only inspection is enough for this first pass. Record missing settings as gaps. Do not click Deploy, Redeploy, Promote, Rollback, Restore, Delete or a paid upgrade while following the review steps. Exact dashboard labels can vary by plan and UI version. Configuration changes that affect running users need a concrete reviewed target and settings; the walkthrough does not apply them automatically.

## 1. Operator and privacy — `operator_privacy`

1. Decide the real person/business name responsible for the service and an email you want users to see for support/privacy requests. Confirm you control that inbox.
2. Record actual hosting/database/AI providers, processing locations, log retention, backup retention and how deletion affects retained copies. Use dashboard/contract facts; leave unknown items blank.
3. Review local `/privacy` and `/terms` content against those facts. The app accepts public `SITE_OPERATOR_NAME` and `SITE_CONTACT_EMAIL` settings. Prepare their values privately; entering them locally does not update Vercel, and changing Vercel settings does not update an already built deployment by itself.
4. Have the responsible owner review the notice and intended audience. On a future matching candidate, confirm the public details/links render and the inbox works.

**Evidence to finish:** approved identity/contact, truthful policy/retention facts, reviewed pages on the matching candidate and working contact. Local public contact settings are currently absent; nothing has been populated or published.

## 2. Hosting and isolation — `hosting_environment`

1. In Vercel, record project name, owning team, plan and production domain. Open the current production deployment; record deployment identifier, creation time and source revision if shown. These are identifiers, not proof that the local candidate is deployed.
2. In project Settings, inspect Build and Deployment/Functions: Node version, build command, region, memory and maximum duration. Record the actual settings and any inherited defaults.
3. Inspect Environment Variables **by name and environment scope**, keeping values masked. Check `DATABASE_URL`, `AUTH_SECRET`, the Google/GitHub ID/secret pairs, canonical auth URL, optional AI settings and public contact names. Production and Preview must be reviewed independently. Do not export/paste the values.
4. Inspect Settings → Git: connected repository and production branch; note whether pushes trigger automatic deployments. Do not push to test this. Inspect deployment protection and domains.
5. Identify an existing isolated staging candidate, if any, and prove its DB/secrets/OAuth registrations are separate. Otherwise record “staging not created; deployment authorization needed later.” Compare runtime duration/connection limits with representative request behavior before launch.

**Evidence to finish:** settings inventory, matching candidate build identity, isolated staging and actual runtime/connection/request-budget validation. [Vercel project settings](https://vercel.com/docs/project-configuration/project-settings), [environment scopes](https://vercel.com/docs/environment-variables) and [Git deployment behavior](https://vercel.com/docs/git).

## 3. Database permissions and indexes — `database_indexes`

1. In Atlas, record cluster tier, server version, region and application database name. A local Atlas hostname was detected; the production provider/settings still need confirmation.
2. Review Security → Database Access and Network Access, or equivalent provider pages. Record the app user's role/database scope and whether access is broadly open. Keep credentials and exact private network details restricted. Plan fixes without changing a running user's access during this review.
3. Under the database's collection/index views, inspect legacy unique indexes and the Phase 4 relation/pagination/TTL indexes. The prepared checker can list indexes read-only using a privately supplied `VALIDATION_DATABASE_URL` and explicit database name. Use an existing suitable read-only identity; never paste a URI in chat or a command argument.
4. After the explicit target/identity is confirmed, the read-only command is `npm run validate:production -- --database APPLICATION_DB`. It does not load dotenv. A failed report identifies missing/conflicting definitions; do not run `db push`, seed, index apply or drop commands to make it green.
5. Review representative query plans and data invariants in isolated staging. Plan any necessary index rollout separately.

**Evidence to finish:** actual production security/index inventory plus staging query/data checks. App readiness does not establish index or privilege correctness. See [Phase 4](PHASE4_PERFORMANCE.md) and [read-only preflight](OPERATIONS_MONITORING.md).

## 4. Google/GitHub sign-in and sessions — `oauth_sessions`

1. In Google Cloud, select the existing client under Google Auth Platform → Clients (or APIs & Services → Credentials). Inspect app audience/publishing state, scopes, authorized domains and redirect URLs. Record whether the intended real audience can sign in; testing-only restrictions may exclude public users.
2. Inspect the matching GitHub OAuth app under Settings → Developer settings → OAuth Apps. Record home/callback URLs and the app owner. Keep client secrets hidden.
3. Expected production callbacks for this app are `https://buildify-eta.vercel.app/api/auth/callback/google` and `https://buildify-eta.vercel.app/api/auth/callback/github`. On staging, use that candidate's exact base address and separate test registrations. Do not replace working production callbacks with localhost/staging URLs.
4. Local GitHub OAuth configuration is incomplete. Supply needed values only through a private local/provider configuration when separately working on that target; never post a secret here. Inspect Vercel before assuming it has the same issue.
5. On the matching isolated candidate, test both providers, logout, explicit linking, expired/revoked/deleted sessions, and secure session cookies. Use dedicated synthetic accounts. External provider authentication cannot be established by local fake JWT tests.

**Evidence to finish:** reviewed registrations and successful real candidate flows/session denial cases. Google requires exact registered redirect matching; see [Google OAuth flow](https://developers.google.com/identity/protocols/oauth2/web-server) and [GitHub app settings](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app).

## 5. Real user workflows — `user_workflows`

1. Prepare two dedicated test identities, A and B, and a synthetic project containing no private code.
2. On matching isolated staging, create/edit/save/reload with A; open two tabs and make conflicting saves. Verify the conflict is shown and acknowledged work survives reload.
3. Confirm B cannot open, save, export or delete A's project. Exercise duplicate/star/import/download, preview and terminal with representative project sizes.
4. Test offline/lost-response draft recovery, export completion and account deletion while saves are in flight. Confirm B's data remains intact. These are staging-only write/deletion tests.
5. Test staged DB interruption/resumption and long requests within actual platform limits. Record input size, result and measured duration. Do not claim a user capacity from tiny local concurrency tests.

**Evidence to finish:** recorded candidate results for both accounts, races/failures and representative requests. Phase 6's synthetic local results support this review but do not replace hosted validation.

## 6. AI and spending — `ai_provider_budget`

1. Choose enabled or disabled for initial launch. Current local settings enable AI; that observation is not the Vercel production setting. No setting was changed.
2. If disabled, prepare `AI_GENERATION_ENABLED=false` for the intended future release and verify disabled behavior on its candidate. Existing immutable deployments retain their configuration; this is not an immediate global stop button.
3. If enabled, privately configure `NVIDIA_API_KEY` and an explicit `NVIDIA_MODEL` (`provider/model`). Inspect model availability, JSON-schema support, usage/billing and NVIDIA's contractual data handling. The tested model is `nvidia/nemotron-3.5-lightning-30b-a3b`. Review service privacy/retention and account limits; no OpenRouter routing preferences are sent to NVIDIA. Choose daily/monthly spending allowances and alert recipients. Verify whether actual controls enforce a cap or only notify; request counts alone do not guarantee a dollar cap.
4. Review the bounded application allowances in [Phase 4](PHASE4_PERFORMANCE.md). Plan provider-level controls and verify alert delivery. A budget decision alone is incomplete evidence.
5. On the isolated candidate, perform one separately authorized paid synthetic generation if applicable; verify consent, output review, rate limits and timeout/failure handling. Never send private code for this check.

**Evidence to finish:** actual enabled-state proof, reviewed NVIDIA service configuration/terms and verified controls. See [NVIDIA privacy policy](https://www.nvidia.com/en-us/about-nvidia/privacy-policy/) and [integration notes](NVIDIA_INTEGRATION.md). Account-specific behavior must be confirmed. Earlier local Cerebras/OpenRouter observations are historical; those credentials are no longer used by the AI Builder.

## 7. Backups and restoration — `backup_restore`

1. Open the actual cluster's Backup page. Record whether backups are enabled, latest successful snapshot, actual retention, storage location and any failed jobs. A connected database is not evidence of backups.
2. Choose the maximum acceptable lost work (RPO) and recovery time (RTO), plus retention and operator. Record business decisions; do not invent targets from local test timing.
3. Check backup availability for the actual plan before approving a paid change. Atlas capabilities vary by tier/account; Free-cluster backup access may be preview-dependent. See [Atlas backup overview](https://www.mongodb.com/docs/atlas/backup-restore-cluster/) and [Free-cluster backup availability](https://www.mongodb.com/docs/atlas/backup/cloud-backup/free-cluster-backup/).
4. Verify separate protected off-host copies/keys and failed-backup alerts. Follow [the recovery runbook](DATABASE_RECOVERY.md); a logical dump's `--writes-paused` flag only attests that every writer was actually paused.
5. A later controlled drill must restore into a fresh isolated recovery namespace and check data, indexes and application behavior. Record measured time and backup age against approved objectives. Never restore over production or delete an existing cluster during this review.

**Evidence to finish:** active schedule/retention, recent recoverable backup, delivered failure alert, and measured successful isolated restoration. An encryption integrity check alone does not establish recoverability.

## 8. Monitoring and alert delivery — `monitoring_alerts`

1. Name the primary/backup operator and intended alert inbox/channel. Inspect Vercel logs/retention/permissions, Atlas alerts and provider billing notifications. Keep any recipient address private unless it is also the intended public support contact.
2. Prepare external checks for `/api/health/live` and `/api/health/ready`, initially once/minute with agreed timeout/consecutive-failure rules. Track them separately; a DB outage must not trigger a process restart loop.
3. The observed live health URLs previously redirected to sign-in. Do not count that as healthy. On a matching candidate, run `npm run validate:production -- --origin https://CANDIDATE_BASE_ADDRESS` after confirming the explicit target.
4. Prepare alerts for sustained readiness/5xx/save failures, DB resource exhaustion, backup age/failure and spend. Choose controls available on the actual plans; avoid assuming a paid feature is included.
5. Deliver a controlled test notification to the responsible operator and verify acknowledgement/escalation. Use provider test functions or isolated staging failure; never stop the production DB to provoke an alert. Prepare a separate synthetic login/save check with dedicated credentials stored privately.

**Evidence to finish:** monitor configuration plus received/acknowledged alerts and candidate workflow proof. No notification was sent here. See [monitoring runbook](OPERATIONS_MONITORING.md), [Vercel alerts](https://vercel.com/docs/alerts), [spend controls](https://vercel.com/docs/spend-management) and [Atlas alerts](https://www.mongodb.com/docs/atlas/configure-alerts/).

## 9. Old deployments and tabs — `historical_writers`

1. In Vercel Deployments and Domains, inventory existing production/preview/branch/custom addresses, especially older production domains. Record which builds use the production DB identity; record identity labels, never passwords.
2. Review protection scope for each route. Standard Protection leaves production domains public; an alias switch does not guarantee older deployment URLs cannot write. See [Deployment Protection](https://vercel.com/docs/deployment-protection).
3. Prepare a target-specific plan to restrict incompatible builds or isolate/revoke their DB access at an approved cutover. Check how this affects current users and preserve/download unsaved drafts before required reloads.
4. Rehearse with an old deployment/tab against isolated staging: prove old writers cannot bypass the new ownership/revision/deletion protocol. Do not revoke production credentials or take the app offline during this inspection.

**Evidence to finish:** complete URL/writer inventory and demonstrated isolation/restriction, not just a selected production domain.

## 10. Compatible rollback — `compatible_rollback`

1. Inspect historical deployment identifiers and actual rollback eligibility on the plan. Do not click Rollback.
2. Find an artifact preserving the security/data protocol added in Phases 1–6. A previously working pre-fix version is not safe simply because Vercel can select it. If no such artifact exists, record “compatible fallback not yet available.”
3. Review that artifact's retained environment/jobs/secrets and current DB compatibility. [Vercel Instant Rollback](https://vercel.com/docs/instant-rollback) reuses a prior deployment/configuration; changes to current project settings do not rewrite it.
4. Rehearse stopping affected operations, compatible rollback and workflow/integrity verification on isolated staging. Keep data recovery separate; code rollback cannot restore deleted data. Follow [the launch rollback procedure](LAUNCH_PLAN.md).

**Evidence to finish:** identified compatible fallback, tested plan-supported stop method, rehearsal and recovery ownership. Deployment history alone is incomplete.

## 11. Support and incidents — `support_incident`

1. Choose a monitored support/privacy inbox and who covers it, including coverage hours and a backup contact/escalation route.
2. From another account, send a harmless test message yourself and confirm it is received and can be answered. Do not include customer data or credentials. No messages are sent by this walkthrough.
3. Use the [incident drafts/procedure](LAUNCH_PLAN.md). Record where private incident notes live, who can restrict operations, and who handles data-impact/notification decisions.
4. Rehearse a tabletop example: “users report acknowledged saves disappearing.” Identify stop/escalation, draft-preservation advice, safe evidence and next-update time. Verify identity before account-specific requests.

**Evidence to finish:** real inbox delivery/response, primary/backup coverage and completed tabletop record.

## 12. Browsers and accessibility — `browser_accessibility`

1. Decide supported browsers from actual test results. Local Chrome desktop/emulation passed; real mobile, Safari/Firefox and assistive-technology checks remain outstanding.
2. On the matching candidate, use keyboard only to sign in/navigate/create/edit/save/settings/export and confirmations. Check focus visibility/order, understandable labels/errors and no trapped focus.
3. Use a screen reader such as Windows Narrator and a real mobile device. Record device/browser/version, feature and outcome; synthetic accounts only.
4. Test preview/terminal on supported browsers and record limitations. WebContainer execution depends on cross-origin isolation and browser support; use the [current WebContainer browser guidance](https://webcontainers.io/guides/browser-support). Choose a truthful supported-browser statement and fix essential workflow/accessibility failures before launch.

**Evidence to finish:** manual device/assistive results and published support scope matching actual behavior.

## 13. Release scope and communications — `release_scope_comms`

1. Name the release owner, intended audience and staffed launch window. Choose the initial audience from isolated capacity evidence and operator coverage; this is not a capacity guarantee.
2. Review the 14 checks and unresolved P0/P1 issues. Keep launch on HOLD while required evidence is missing.
3. Review [launch/incident drafts and stop criteria](LAUNCH_PLAN.md). A publicly reachable app currently accepts eligible OAuth sign-ins; sharing its link with fewer people does not enforce invitation-only access.
4. Choose expansion rules and who can halt expansion. Hold announcements until a separately authorized rollout succeeds and verification is recorded. Do not publish or send drafts now.

**Evidence to finish:** approved scope/limitations/coverage and checklist review tied to the candidate, with no unresolved required blocker.

## 14. Secrets, history and access — `secret_review`

1. Keep `.env*`, private DB tool configs, backup archives/keys and private launch records out of source control. Check provider/CI user access and secret scopes; never paste secret values into chat.
2. The offline review checked exact configured local secret values against source/root documents and the existing public build files and found no matches. This limited scan does not detect every secret format, transformed value, production-only secret or historical leak.
3. This workspace has no Git metadata. Identify the actual source repository used by Vercel and review its full history and provider secret-scanning/security results through the owner's account. Record safe finding IDs/status, not matched strings. Do not commit or push to create history here.
4. Privately review relevant host/dependency logs and a release artifact built with the intended configuration. Rotate any confirmed exposure through a separately reviewed provider change; a clean current-file scan cannot undo an earlier leak.

**Evidence to finish:** source/history/artifact/log review, access controls and resolved confirmed findings. See [local sanitized review](validation-results/operational-local-review.json) for exact coverage.

## Record progress honestly

`launch-record.local.json` is a private working record; the shipped example remains pending. Source identity can be populated from the local candidate without marking any cloud evidence verified. Record ownership, notes and safe references separately until each row meets its acceptance criteria. Missing facts remain missing; do not substitute guessed settings or a successful live sign-in page.

When evidence exists, use the actual responsible person's `verifiedBy`, review timestamp and restricted `evidenceRef`. Recheck after configuration changes. The checker requires a matching successful gate within 24 hours and recent operator attestations; it cannot verify the truth of those attestations.

```sh
npm run launch:check -- --record launch-record.local.json
```

Expected current result is `NOT_READY`, with all operational rows pending and no deployment authorization. A future `READY_FOR_OPERATOR_REVIEW` still needs human review and a separate explicit deployment instruction.
