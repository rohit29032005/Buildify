# VibeCode Editor

![VibeCode Editor](public/vibe-code-editor-thumbnail.svg)

A browser IDE built with Next.js 15, React, Monaco, WebContainers, Auth.js and Prisma/MongoDB. Google/GitHub accounts own private playgrounds. The editor supports starter templates, file operations, revision-protected saves, browser draft recovery, downloads/imports, preview and terminal controls.

The active AI Builder sends an acknowledged prompt and selected text files to NVIDIA’s hosted inference API and presents proposed changes for review. AI is optional. Read the application's [data-handling implementation](app/privacy/page.tsx) and [NVIDIA integration notes](NVIDIA_INTEGRATION.md) before using it with private code.

## Development configuration

Use an isolated MongoDB replica set and dedicated OAuth test configuration. Supply private settings through your local environment; keep Prisma's `DATABASE_URL` and the Next.js configuration consistent. Prisma tooling reads the process environment and `.env`; Next.js also reads `.env.local`. Neither file should be committed or populated with example production credentials.

Required settings: `DATABASE_URL`, a strong `AUTH_SECRET`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`, `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET`, and an appropriate `AUTH_URL`/`NEXTAUTH_URL` origin. Explicit URLs use the actual local port, normally `http://localhost:3000` for `npm run dev`.

Optional AI settings: server-only `NVIDIA_API_KEY`, an explicit account-supported `NVIDIA_MODEL` (`provider/model`), and the bounded settings documented in [Phase 4](PHASE4_PERFORMANCE.md). The tested model is `nvidia/nemotron-3.5-lightning-30b-a3b`; its thinking mode is disabled for structured file proposals. There is no default model or fallback to OpenRouter/Cerebras/Groq credentials. `AI_GENERATION_ENABLED=false` disables generation. Configure deployment secrets privately in Vercel; ignored local `.env` files are not uploaded by Git. Public operator/contact configuration is documented in [Phase 5](PHASE5_UX_PRIVACY.md). No real provider keys are needed by the regression gate.

With private development configuration supplied:

```sh
npm ci
npm run dev
```

Before using a new database, review the schema/index requirements and operator permissions. Do not automatically run a schema push or reuse production data for local tests.

## Validation

Verification uses Node 24.24.0; the prepared CI matrix targets Node 22 and 24. Browser checks use an isolated Chromium/Chrome/Edge profile. The existing Google Fonts integration needs network access at build time.

```sh
npm run verify -- --audit
```

This gate supplies synthetic settings to its child processes and runs full application lint, unit/security/reliability/privacy tests, TypeScript, Prisma validation, a production build, HTTP boundaries and browser workflows at mobile/desktop sizes. It never deploys or uses the configured production database. Evidence is written to ignored `validation-results/` files.

For verified local MongoDB and Database Tools executables supplied through `MONGOD_TEST_PATH` and `MONGODB_TEST_TOOLS_PATH`:

```sh
npm run test:production
npm run test:production -- --browser
```

These opt-in checks create their own temporary loopback replica set and synthetic accounts; exercise the compiled Next.js application, concurrency, outages/restarts, account deletion and encrypted backup/restore; and remove their temporary data. The optional real browser check uses a synthetic project with actual Monaco/WebContainer services. It never accepts a production database URL.

## Operations and current evidence

- [Public launch checklist, rollout/rollback and monitoring plan](LAUNCH_PLAN.md)
- [Step-by-step walkthrough for all 14 operational checks](OPERATIONAL_CHECKS_WALKTHROUGH.md)
- [Phase 7 launch preparation](PHASE7_LAUNCH_PREPARATION.md)
- [Phase 6 validation evidence](PHASE6_VALIDATION.md)
- [Monitoring and read-only preflight commands](OPERATIONS_MONITORING.md)
- [Deployment validation and cutover constraints](deployment_guide.md)
- [Backup and recovery procedures](DATABASE_RECOVERY.md)
- Earlier implementation reports: [Phase 1](PHASE1_SECURITY.md), [Phase 2](PHASE2_MULTI_USER.md), [Phase 3](PHASE3_RELIABILITY.md), [Phase 4](PHASE4_PERFORMANCE.md), [Phase 5](PHASE5_UX_PRIVACY.md).

Passing local checks does not establish production capacity, real OAuth/provider configuration, activated backups/alerts or a public-launch sign-off. The Phase 6 report separates verified results from platform checks that require authenticated operator access.

`npm run launch:check -- --plan` lists required launch evidence. Default `npm run launch:check` intentionally exits 1 with `NOT_READY` for the pending example. See the launch plan before completing a private record; a successful review check never authorizes deployment.
