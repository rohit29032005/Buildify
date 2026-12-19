const assert = require("node:assert/strict");
const test = require("node:test");
const { randomUUID } = require("node:crypto");
const { createLoader } = require("./helpers.cjs");
const { attachUsageDatabase } = require("./usage-fixture.cjs");
const { runtimeConfiguration } = require("../../lib/runtime-config.cjs");

const files = [{ path: "src/App.jsx", content: "original synthetic code" }];
const generated = { summary: "Updated", changes: [{ path: "src/App.jsx", content: "replacement synthetic code" }] };
function fixture(options = {}) {
  const calls = [], env = { NVIDIA_API_KEY: "nvapi-synthetic-nvidia-key", NVIDIA_MODEL: "synthetic/editor-model", ...options.env };
  const data = attachUsageDatabase({ playground: { findFirst: async ({ where }) => where.id === "project-A" && where.userId === "alice" ? { template: "REACT" } : null } });
  const load = createLoader({ "next/server": { NextResponse: Response }, "@/lib/db": { db: data.db }, "@/modules/auth/actions": { currentUser: async () => options.anonymous ? null : { id: "alice" } } }, env, {
    fetch: async (url, init) => {
      calls.push({ url, init, body: JSON.parse(init.body) });
      return options.respond ? options.respond() : Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(generated) } }] });
    },
  });
  const POST = load("app/api/ai/generate/route.ts").POST;
  const request = (overrides = {}) => new Request("https://synthetic.invalid/api/ai/generate", { method: "POST", body: JSON.stringify({ projectId: "project-A", prompt: "edit", files, sharingConsent: "nvidia-v1", ...overrides }) });
  return { ...data, calls, env, load, POST, request };
}

test("NVIDIA receives the owner-approved context, explicit model, JSON schema and bounded completion", async () => {
  const f = fixture({ env: { CEREBRAS_API_KEY: "unused-old-provider-key" } });
  const result = await f.POST(f.request());
  assert.equal(result.status, 200); assert.deepEqual(await result.json(), generated);
  assert.equal(f.calls.length, 1); const { url, init, body } = f.calls[0];
  assert.equal(url, "https://integrate.api.nvidia.com/v1/chat/completions");
  assert.equal(init.headers.Authorization, "Bearer nvapi-synthetic-nvidia-key");
  assert.equal(init.redirect, "error"); assert.equal(init.cache, "no-store");
  assert.equal(body.model, "synthetic/editor-model"); assert.equal(body.max_tokens, 12000); assert.equal(body.stream, false);
  assert.deepEqual(body.chat_template_kwargs, { enable_thinking: false }); assert.equal(body.provider, undefined);
  assert.equal(body.response_format.type, "json_schema"); assert.equal(body.response_format.json_schema.strict, true);
  assert.deepEqual(JSON.parse(body.messages[1].content).files, files);
  assert.doesNotMatch(JSON.stringify(body), /nvapi-synthetic-nvidia-key|unused-old-provider-key/);
  assert.equal(result.headers.get("cache-control"), "private, no-store");
});

test("credentials for other providers are never sent to NVIDIA", async () => {
  for (const NVIDIA_API_KEY of ["", "sk-or-v1-synthetic-other-provider-key"]) {
    const f = fixture({ env: { NVIDIA_API_KEY, CEREBRAS_API_KEY: "old-provider-secret", OPENROUTER_API_KEY: "unused-openrouter-key" } });
    assert.equal((await f.POST(f.request())).status, 503); assert.equal(f.calls.length, 0); assert.equal(f.generations.size, 0);
  }
});

test("missing or malformed explicit model configuration fails before usage admission or spending", async () => {
  for (const model of [undefined, "", " ", "old-cerebras-model", "https://unexpected.invalid/model", "vendor/model?key=PRIVATE", "vendor/" + "x".repeat(201)]) {
    const f = fixture({ env: { NVIDIA_MODEL: model } }); const response = await f.POST(f.request());
    assert.equal(response.status, 503); assert.equal(f.calls.length, 0); assert.equal(f.generations.size, 0); assert.equal(f.buckets.size, 0);
    assert.doesNotMatch(await response.text(), /PRIVATE/);
  }
});

test("the kill switch and anonymous requests never dispatch to NVIDIA", async () => {
  for (const option of [{ anonymous: true }, { env: { AI_GENERATION_ENABLED: "false" } }]) {
    const f = fixture(option); assert.equal((await f.POST(f.request())).status, option.anonymous ? 401 : 503);
    assert.equal(f.calls.length, 0); assert.equal(f.generations.size, 0);
  }
});

test("foreign projects cannot consume the configured NVIDIA budget", async () => {
  const f = fixture(); assert.equal((await f.POST(f.request({ projectId: "project-B" }))).status, 404);
  assert.equal(f.calls.length, 0); assert.equal(f.generations.size, 0);
});

test("an older client must reload and acknowledge NVIDIA before any project context is sent", async () => {
  for (const sharingConsent of [undefined, "cerebras-v1", "openrouter-v1", false]) {
    const f = fixture(); const response = await f.POST(f.request({ sharingConsent }));
    assert.equal(response.status, 409); assert.match((await response.json()).error, /reload.*NVIDIA/);
    assert.equal(f.calls.length, 0); assert.equal(f.generations.size, 0); assert.equal(f.leases.size, 0);
  }
});

test("provider failures remain sanitized, are not retried and release leases without refunding attempts", async () => {
  for (const status of [400, 401, 402, 429, 500]) {
    const f = fixture({ respond: () => Response.json({ error: { message: "PRIVATE-provider-detail" } }, { status }) });
    const result = await f.POST(f.request()); assert.equal(result.status, status === 429 ? 503 : 502);
    assert.doesNotMatch(await result.text(), /PRIVATE|nvapi-synthetic-nvidia-key/); assert.equal(f.calls.length, 1);
    assert.ok([...f.generations.values()].every(row => row.status === "failed" && !row.result));
    assert.ok([...f.leases.values()].every(row => Number(row.expiresAt) === 0));
    assert.ok([...f.buckets.values()].every(row => row.count === 1));
  }
});

test("a provider error inside HTTP 200 never becomes an applicable or cached proposal", async () => {
  const f = fixture({ respond: () => Response.json({ error: { message: "PRIVATE-provider-detail" }, choices: [{ message: { content: JSON.stringify(generated) } }] }) });
  const result = await f.POST(f.request()); assert.equal(result.status, 502); assert.doesNotMatch(await result.text(), /PRIVATE/);
  assert.ok([...f.generations.values()].every(row => row.status === "failed" && !row.result));
});

test("truncated or filtered generations are rejected even if their content happens to parse", async () => {
  for (const finish_reason of ["length", "content_filter", "error"]) {
    const f = fixture({ respond: () => Response.json({ choices: [{ finish_reason, message: { content: JSON.stringify(generated) } }] }) });
    assert.equal((await f.POST(f.request())).status, 502); assert.equal(f.calls.length, 1);
    assert.ok([...f.generations.values()].every(row => row.status === "failed" && !row.result));
  }
});

test("a completed result from the old provider cannot satisfy an NVIDIA retry", async () => {
  const f = fixture(), generationId = randomUUID(), budget = f.load("lib/ai-budget.ts");
  const old = await budget.admitAiGeneration("alice", "project-A", "openrouter:" + f.env.NVIDIA_MODEL, "edit", files, generationId);
  await budget.completeAiGeneration(old.ticket, { summary: "Old provider", changes: generated.changes });
  await budget.releaseAiGeneration(old.ticket);
  const result = await f.POST(f.request({ generationId })); assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), generated); assert.equal(f.calls.length, 1);
});

test("switching the configured model does not reuse an earlier model's cached proposal", async () => {
  const f = fixture(), generationId = randomUUID();
  assert.equal((await f.POST(f.request({ generationId }))).status, 200);
  f.env.NVIDIA_MODEL = "synthetic/another-model";
  assert.equal((await f.POST(f.request({ generationId }))).status, 200);
  assert.equal(f.calls.length, 2); assert.equal(f.calls[1].body.model, "synthetic/another-model");
});

test("offline preflight checks NVIDIA settings without accepting old credentials or echoing values", () => {
  const base = { DATABASE_URL: "mongodb://127.0.0.1:9/synthetic", AUTH_SECRET: "a".repeat(40), AUTH_URL: "https://synthetic.invalid", AUTH_GOOGLE_ID: "synthetic", AUTH_GOOGLE_SECRET: "synthetic", AUTH_GITHUB_ID: "synthetic", AUTH_GITHUB_SECRET: "synthetic", CEREBRAS_API_KEY: "PRIVATE-old-key", CEREBRAS_MODEL: "old-model" };
  const missing = runtimeConfiguration(base);
  assert.ok(missing.warnings.includes("AI_PROVIDER_UNAVAILABLE")); assert.ok(missing.warnings.includes("AI_MODEL_REQUIRES_PROVIDER_VERIFICATION"));
  const valid = runtimeConfiguration({ ...base, NVIDIA_API_KEY: "nvapi-PRIVATE-key", NVIDIA_MODEL: "synthetic/editor-model" });
  assert.deepEqual(valid.errors, []); assert.ok(!valid.warnings.some(code => code.startsWith("AI_")));
  const invalid = runtimeConfiguration({ ...base, NVIDIA_MODEL: "PRIVATE-invalid-model" });
  assert.ok(invalid.errors.includes("NVIDIA_MODEL_INVALID")); assert.doesNotMatch(JSON.stringify(invalid), /PRIVATE/);
});
