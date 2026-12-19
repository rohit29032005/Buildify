# OpenRouter AI Builder migration

Historical implementation record. The current release uses [NVIDIA directly](NVIDIA_INTEGRATION.md), as subsequently requested by the user. The OpenRouter configuration and failed free-model observations below do not describe the current AI route.

Implemented locally on 19 December 2026 at the user's request. The active AI Builder now uses **OpenRouter only**; no direct Cerebras/Groq fallback remains. No commit, push, deployment, Vercel setting change, production database operation or real-account authentication test was performed.

## Configuration and model

The existing private key was added by the user to `.env.local` as `OPENROUTER_API_KEY`. A read-only authenticated `GET https://openrouter.ai/api/v1/key` succeeded without printing the key. The local model was set to `OPENROUTER_MODEL=openrouter/free` because no model had been chosen and the account reported no positive paid credit balance. Existing credentials were not replaced or copied into source. Old Cerebras settings are ignored by the AI route.

Required server-only AI settings:

```dotenv
OPENROUTER_API_KEY=your_private_openrouter_key
OPENROUTER_MODEL=openrouter/free
AI_GENERATION_ENABLED=true
```

Keep real settings in ignored private configuration, never source, chat, logs or `NEXT_PUBLIC_*` variables. Restart a local development server after configuration changes. A production build must be rebuilt/restarted appropriately to use changes. Local settings do not update Vercel; future production configuration and deployment remain separately authorized work.

The route requires an explicit `provider/model` identifier and does not select a model by default. `openrouter/free` is OpenRouter's free model router: the actual model can vary, and availability, latency, quality and daily limits vary. The configured router requests schema-capable endpoints with data collection denied. No paid model is requested as an automatic fallback. A paid model, such as `openai/gpt-4.1-mini`, is an optional later choice requiring available account credit and an explicit configuration decision.

## Behavior and protections

- Uses the fixed server endpoint `https://openrouter.ai/api/v1/chat/completions` with the private key in the Authorization header. Redirects are rejected; provider requests and successful responses are not cached by HTTP.
- Preserves authentication, project ownership, bounded input/output reads, safe paths, existing-file-only proposals, mandatory review/Apply, request cancellation, the 45-second provider deadline, quotas, concurrency leases and configurable output ceiling. The completion ceiling maps to OpenRouter's `max_tokens` parameter.
- Retains strict JSON-schema requests and independent application validation. Requires supported request parameters, disables automatic endpoint fallbacks and requests `data_collection: "deny"`. Model/account/provider restrictions may make a route unavailable; these preferences do not prove every third party's privacy practices.
- Does not retry failed provider requests automatically. Failed/unknown attempts remain charged to application request allowances and release leases; limits are not a guaranteed provider dollar cap.
- Scopes cached results to OpenRouter as well as the existing owner/project/model/prompt/files/request identity, preventing reuse of an older provider's proposal.
- Rejects provider error payloads even inside HTTP 200, and rejects length-truncated/filtered/error completions. Raw provider messages, headers, keys and prompts are not forwarded to the client or operational logs.
- Updates the acknowledgement, help and privacy pages to disclose OpenRouter **and the selected model provider**. Requests carry `sharingConsent: "openrouter-v1"`; older clients receive a reload/acknowledgement message before project context is sent upstream. The marker prevents accidental use by older clients; it is not independent proof of a person's consent.

References: [OpenRouter authentication](https://openrouter.ai/docs/api-reference/authentication), [structured outputs](https://openrouter.ai/docs/guides/features/structured-outputs), [provider routing](https://openrouter.ai/docs/guides/routing/provider-selection), [data collection](https://openrouter.ai/docs/guides/privacy/data-collection), [free router](https://openrouter.ai/docs/cookbook/get-started/free-models-router-playground).

## Validation and actual provider limitations

The focused provider and cost regression suites pass, including new cases for OpenRouter routing, old-provider/model cache isolation, missing model/key, old consent, error/partial responses, no retries and private errors. The first complete local gate also passed; the final complete gate is being rerun after the token-parameter compatibility adjustment. Final evidence is recorded in `validation-results/openrouter-gate.json` when complete.

Actual key authentication succeeded. Live synthetic provider tests used only catalog-verified zero-price models, an artificial identity/project and an in-memory database; no saved user code, production database or live website was used. The real route constructed and validated the provider request/response, while authentication/database boundaries were explicitly substituted for this diagnostic.

Provider results so far:

| Requested model | Observed result |
| --- | --- |
| `openrouter/free` | HTTP 429 from OpenRouter; application returns a safe retryable 503. Rechecking key metadata showed free daily allowance still available, so daily-quota exhaustion was not established. The precise upstream capacity/rate cause remains unverified. |
| `nvidia/nemotron-3.5-super-vl:free` | HTTP 404, no compatible endpoint for the request/account/policy combination. No restrictions were relaxed to obtain a response. |

The explicit free model is not the configured model. Manual diagnostic requests before/after the token compatibility change are distinct from automatic application retries. No successful real generated proposal has been obtained yet. Key validity and passing local fixtures do **not** establish provider availability or complete production readiness. Further real generation checks should follow a meaningful quota/provider/configuration change rather than repeatedly retrying these failures.

Ignored local evidence includes `openrouter-provider-smoke.json`, `openrouter-explicit-free-smoke.json`, `openrouter-smoke-final.json` and `openrouter-gate.log` under `validation-results/`. These contain sanitized outcomes, not credentials or user source. The saved diagnostic script in that ignored folder accepts only catalog-verified free models and synthetic context.

All 14 operational launch checks remain pending. The provider/model/data-handling review now concerns OpenRouter and its model providers. Previous phase reports describe their historical Cerebras configuration and validation; they do not verify this provider change. The private launch record must reference the new source fingerprint once the final gate completes, without marking operational evidence verified.
