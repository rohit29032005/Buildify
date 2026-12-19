# NVIDIA AI Builder integration

The current AI Builder uses NVIDIA’s hosted endpoint `https://integrate.api.nvidia.com/v1/chat/completions`. The user selected NVIDIA after OpenRouter free requests failed, and later authorized a GitHub push that triggers Vercel. [Earlier OpenRouter notes](OPENROUTER_MIGRATION.md) are historical.

## Server configuration

Set these privately in the intended runtime, never committed files or `NEXT_PUBLIC_*` variables:

```dotenv
NVIDIA_API_KEY=your_private_nvidia_key
NVIDIA_MODEL=nvidia/nemotron-3.5-lightning-30b-a3b
AI_GENERATION_ENABLED=true
```

Local development reads the ignored `.env` file. Its NVIDIA key was moved out of `.env.local` at the user's request and its variable name normalized from `NVIDIA_API` to `NVIDIA_API_KEY`. Other settings were preserved. The local model setting identifies the tested model. Changing local files does not configure Vercel: the Production environment needs its own private key/model settings before an intended AI-enabled deployment. Use an isolated database/credentials for Preview. Restart/rebuild the relevant runtime after environment changes.

A missing/incorrectly shaped NVIDIA key, missing/invalid explicit model, or disabled AI setting returns a generic unavailable response without sending project context. Credentials for other services are never substituted. The application does not silently select a different model/provider or retry a failed generation.

## Data and request behavior

The sharing acknowledgement, request marker, help and privacy pages identify NVIDIA. Current requests include `sharingConsent: "nvidia-v1"`; older clients must reload and acknowledge the changed recipient before context is sent. This marker protects the client migration flow, not independent proof of consent. Editing, saving and downloading remain available without AI.

The existing authentication/ownership checks, bounded context/body sizes, input/output path validation, existing-file-only proposals, manual review/Apply, private result caching, cancellation, 45-second provider deadline, quotas and concurrency controls remain. Cached proposal identities include the `nvidia:` provider namespace. Unknown/failed outcomes retain their admission charge and release their lease; limits do not guarantee a dollar cap.

The NVIDIA request uses non-streaming chat completion, the existing strict JSON schema, `max_tokens` mapped to the configured output ceiling, and `chat_template_kwargs.enable_thinking: false` for the tested model. The application still validates the proposal independently and rejects provider errors (including inside HTTP 200), filtered/truncated output, unknown paths, duplicate changes and package edits. Provider redirects are rejected. Raw errors, credentials and source are not added to operational events.

NVIDIA-specific service terms, retention/location, model availability, actual account limits and billing controls require operator review. OpenRouter routing/privacy preference fields are not sent to NVIDIA and no equivalent third-party privacy guarantees are invented. See [NVIDIA's model guide](https://docs.nvidia.com/nim/large-language-models/2.0.10/get-started/advanced/get-started-nemotron-3.5-lightning) and [privacy policy](https://www.nvidia.com/en-us/about-nvidia/privacy-policy/).

## Validation and release limits

The key passed a direct real request (HTTP 200). The application route also returned a valid one-file proposal from a real NVIDIA structured-output request, using a synthetic identity/project and an in-memory database. No real saved code, production database or deployed app was used for that diagnostic. Safe results are recorded locally in ignored `validation-results/nvidia-key-check.json` and `nvidia-route-smoke.json`.

The focused provider/security/reliability/cost suites passed 121 cases. The completed full release gate passed all 13 steps: 245 automated regressions, 52 production HTTP checks, 138 browser checks, full lint/types/schema/build validation and a zero-finding dependency audit. The source-matching evidence is recorded separately under ignored `validation-results/`. Provider tests do not establish real OAuth callback success, production runtime/DB permissions, cloud backups, alert delivery, supported-device accessibility or production capacity.

A read-only check of the previously identified Atlas database confirmed the legacy unique constraints and found the six prepared Phase 4 relation/pagination/expiry indexes missing. The user then explicitly approved applying that plan before the push. All six indexes were applied and the read-only verifier subsequently passed with no missing/conflicting definitions. No indexes were dropped and the operation did not modify user/project documents. This verifies index definitions, not backups, restore, production query capacity or the remaining operational checks. The reviewed plan is in [Phase 4](PHASE4_PERFORMANCE.md).

The 14 operational checks remain evidence requirements in [the launch plan](LAUNCH_PLAN.md). A user-authorized code deployment is not a statement that those checks have passed or a public launch announcement. No private environment values, test archives, local logs, generated builds or installed dependencies belong in the commit. Old deployment writer isolation and a compatible rollback target still require platform-level verification.
