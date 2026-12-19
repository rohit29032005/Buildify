const assert = require("node:assert/strict");
const test = require("node:test");
const { randomUUID } = require("node:crypto");
const { createLoader, plain } = require("./helpers.cjs");
const { attachUsageDatabase, matches } = require("./usage-fixture.cjs");
const tree = (content = "original") => ({ folderName: "Root", items: [{ filename: "index", fileExtension: "js", content }] });
const files = [{ path: "index.js", content: "original" }];
const generated = { summary: "Updated", changes: [{ path: "index.js", content: "updated" }] };

function fixture(env = {}) {
  const projects = new Map(), users = new Map();
  const queries = [], creates = [];
  let owner = "alice", milliseconds = Date.UTC(2026, 11, 18, 12);
  const add = (id) => {
    users.set(id, { id, disabled: false, name: id, image: "https://avatars.githubusercontent.com/u/1", role: "USER" });
    projects.set("project-" + id, { id: "project-" + id, userId: id, title: id, description: "Description", template: "REACT", createdAt: new Date(milliseconds), updatedAt: new Date(milliseconds), templateFiles: [{ content: JSON.stringify(tree()), revision: null }], Starmark: [], secret: "must-not-be-in-the-page" });
  };
  ["alice", "bob", "charlie", "dana"].forEach(add);
  const select = (row, fields) => fields ? Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, value === true ? structuredClone(row[key]) : (row[key] ?? []).filter((child) => !value.where || matches(child, value.where)).map((child) => select(child, value.select))])) : structuredClone(row);
  const db = {
    user: { async update({ where, data }) {
      const current = users.get(where.id);
      if (!matches(current, where)) throw Object.assign(new Error("User changed"), { code: "P2025" });
      Object.assign(current, structuredClone(data)); return structuredClone(current);
    } },
    playground: {
      async findUnique(args) { queries.push(args); const record = [...projects.values()].find((row) => matches(row, args.where)); return record ? select(record, args.select) : null; },
      async findFirst(args) { return db.playground.findUnique(args); },
      async findMany(args) {
        queries.push(args);
        return [...projects.values()].filter((row) => matches(row, args.where)).sort((a, b) => Number(b.createdAt) - Number(a.createdAt) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0)).slice(0, args.take).map((row) => select(row, args.select));
      },
      async create({ data }) {
        creates.push(structuredClone(data));
        const id = data.id ?? randomUUID();
        if (projects.has(id)) throw Object.assign(new Error("Duplicate"), { code: "P2002" });
        const record = { ...structuredClone(data), id, createdAt: new Date(milliseconds), updatedAt: new Date(milliseconds), Starmark: [], templateFiles: data.templateFiles?.create ? [structuredClone(data.templateFiles.create)] : [] };
        projects.set(id, record); return structuredClone(record);
      },
    },
  };
  const usage = attachUsageDatabase(db, projects, [users]);
  class ClockDate extends Date {
    constructor(value) { super(arguments.length ? value : milliseconds); }
    static now() { return milliseconds; }
  }
  const load = createLoader({ "@/lib/db": { db }, "@/modules/auth/actions": { currentUser: async () => users.get(owner) }, "next/cache": { revalidatePath() {} } }, env, { Date: ClockDate });
  const budget = load("lib/ai-budget.ts"), limits = load("lib/usage-limits.ts");
  const admit = (user = "alice", prompt = randomUUID(), generationId) => budget.admitAiGeneration(user, "project-" + user, "synthetic-model", prompt, files, generationId);
  const finish = async (admission) => { await budget.completeAiGeneration(admission.ticket, generated); await budget.releaseAiGeneration(admission.ticket); };
  return { ...usage, projects, users, queries, creates, load, budget, limits, admit, finish, add, as: (value) => { owner = value; }, advance: (amount) => { milliseconds += amount; }, now: () => milliseconds };
}

test("simultaneous identical generations have one admitted worker", async () => {
  const f = fixture(), id = randomUUID();
  const outcomes = await Promise.allSettled([f.admit("alice", "same", id), f.admit("alice", "same", id)]);
  assert.equal(outcomes.filter((value) => value.status === "fulfilled").length, 1);
  assert.equal(outcomes.find((value) => value.status === "rejected").reason.code, "IN_PROGRESS");
  assert.equal(f.generations.size, 1);
  assert.ok([...f.buckets.values()].every((row) => row.count === 1));
});

test("completed logical retries reuse a private result without charging or acquiring leases", async () => {
  const f = fixture(), id = randomUUID(); const first = await f.admit("alice", "same", id);
  await f.finish(first); const counters = plain([...f.buckets]);
  const retry = await f.admit("alice", "same", id);
  assert.deepEqual(plain(retry.cached), generated); assert.deepEqual(plain([...f.buckets]), counters);
  assert.ok([...f.leases.values()].every((row) => Number(row.expiresAt) === 0));
});

test("a new explicit generation is distinct from a retry, even with the same prompt", async () => {
  const f = fixture(); const first = await f.admit("alice", "same", randomUUID()); await f.finish(first);
  const fresh = await f.admit("alice", "same", randomUUID());
  assert.ok(fresh.ticket); assert.equal(f.generations.size, 2);
});

test("cache keys isolate users, models, prompts and file contents", async () => {
  const f = fixture(), id = randomUUID(); const first = await f.admit("alice", "same", id); await f.finish(first);
  const changed = await f.budget.admitAiGeneration("alice", "project-alice", "synthetic-model", "same", [{ path: "index.js", content: "new draft" }], id);
  assert.ok(changed.ticket); await f.finish(changed);
  const bob = await f.admit("bob", "same", id); assert.ok(bob.ticket); await f.finish(bob);
  const otherModel = await f.budget.admitAiGeneration("alice", "project-alice", "different-model", "same", files, id);
  assert.ok(otherModel.ticket); assert.equal(f.generations.size, 4);
});

test("per-user concurrent requests are denied before another provider reservation", async () => {
  const f = fixture(); const first = await f.admit();
  await assert.rejects(() => f.admit(), (error) => error.code === "IN_PROGRESS");
  assert.equal(f.generations.size, 1); assert.ok([...f.buckets.values()].every((row) => row.count === 1));
  await f.budget.releaseAiGeneration(first.ticket); assert.ok((await f.admit()).ticket);
});

test("global concurrency is shared between users and released by the owning token", async () => {
  const f = fixture({ AI_MAX_CONCURRENT_REQUESTS: "2" });
  const a = await f.admit("alice"), b = await f.admit("bob");
  await assert.rejects(() => f.admit("charlie"), (error) => error.code === "BUSY");
  assert.equal(f.generations.size, 2);
  await f.budget.releaseAiGeneration(a.ticket); const c = await f.admit("charlie"); assert.ok(c.ticket);
  assert.equal(f.leases.get(b.ticket.userLease).token, b.ticket.token);
});

test("daily user allowance is atomic and another user's remaining allowance stays available", async () => {
  const f = fixture({ AI_MAX_REQUESTS_PER_USER_PER_DAY: "2" });
  await f.finish(await f.admit()); await f.finish(await f.admit());
  await assert.rejects(() => f.admit(), (error) => /daily AI allowance/.test(error.message) && error.retryAfter > 60);
  const key = f.limits.usageKey("ai-user-day", "alice", Math.floor(f.now() / 86_400_000) * 86_400_000);
  assert.equal(f.buckets.get(key).count, 2); assert.ok((await f.admit("bob")).ticket);
});

test("competing users cannot both take the last global daily slot", async () => {
  const f = fixture({ AI_MAX_REQUESTS_PER_DAY: "1" });
  const outcomes = await Promise.allSettled([f.admit("alice"), f.admit("bob")]);
  assert.equal(outcomes.filter((result) => result.status === "fulfilled").length, 1);
  const key = f.limits.usageKey("ai-global-day", "global", Math.floor(f.now() / 86_400_000) * 86_400_000);
  assert.equal(f.buckets.get(key).count, 1); assert.equal(f.generations.size, 1);
});

test("minute limits reset at the next window without waiting for TTL deletion", async () => {
  const f = fixture(); for (let i = 0; i < 3; i++) await f.finish(await f.admit());
  await assert.rejects(() => f.admit(), (error) => error.retryAfter <= 60);
  f.advance(60_000); assert.ok((await f.admit()).ticket);
});

test("failed or unknown provider outcomes retain their charged allowance", async () => {
  const f = fixture({ AI_MAX_REQUESTS_PER_USER_PER_DAY: "1" }); const first = await f.admit();
  await f.budget.releaseAiGeneration(first.ticket);
  assert.equal(f.generations.get(first.ticket.id).status, "failed");
  await assert.rejects(() => f.admit(), /daily AI allowance/);
});

test("a stale worker cannot publish over or release a replacement worker", async () => {
  const f = fixture(), id = randomUUID(); const first = await f.admit("alice", "same", id);
  f.advance(121_000); const replacement = await f.admit("alice", "same", id);
  await f.budget.completeAiGeneration(first.ticket, generated); await f.budget.releaseAiGeneration(first.ticket);
  assert.equal(f.generations.get(first.ticket.id).token, replacement.ticket.token);
  assert.equal(f.generations.get(first.ticket.id).status, "pending");
  assert.equal(f.leases.get(replacement.ticket.userLease).token, replacement.ticket.token);
  assert.ok(Number(f.leases.get(replacement.ticket.userLease).expiresAt) > f.now());
});

test("expired results are not reused even if MongoDB has not yet removed their TTL records", async () => {
  const f = fixture(), id = randomUUID(); await f.finish(await f.admit("alice", "same", id));
  f.advance(601_000); const next = await f.admit("alice", "same", id); assert.ok(next.ticket);
});

test("admission write conflicts are retried within a bound and configuration errors fail closed", async () => {
  const f = fixture(); const original = f.db.$transaction; let attempts = 0;
  f.db.$transaction = (work) => { if (++attempts < 3) throw Object.assign(new Error("Conflict"), { code: "P2034" }); return original(work); };
  assert.ok((await f.admit()).ticket); assert.equal(attempts, 3);
  const invalid = fixture({ AI_MAX_REQUESTS_PER_DAY: "unlimited" });
  await assert.rejects(() => invalid.admit(), /not configured correctly/); assert.equal(invalid.generations.size, 0);
});

test("project limits serialize the last owner slot and preserve idempotent retries", async () => {
  const f = fixture({ MAX_PROJECTS_PER_USER: "2" });
  const actions = f.load("modules/dashboard/actions/index.ts");
  const requests = [randomUUID(), randomUUID()];
  const outcomes = await Promise.all(requests.map((requestId) => actions.createPlayground({ title: "new", template: "REACT", requestId })));
  assert.equal(outcomes.filter((value) => "id" in value).length, 1);
  assert.equal([...f.projects.values()].filter((row) => row.userId === "alice").length, 2);
  const winner = outcomes.findIndex((value) => "id" in value);
  const count = f.creates.length;
  const retry = await actions.createPlayground({ title: "new", template: "REACT", requestId: requests[winner] });
  assert.equal(retry.id, requests[winner]); assert.equal(f.creates.length, count);
  assert.match(f.users.get("alice").projectWriteToken, /^[a-f\d-]{36}$/);
  assert.ok(f.leases.has(f.limits.usageKey("project-capacity")));
});

test("global project capacity and daily creation limits do not remove existing projects", async () => {
  const full = fixture({ MAX_TOTAL_PROJECTS: "4" }); const before = plain([...full.projects]);
  const denied = await full.load("modules/dashboard/actions/index.ts").createPlayground({ title: "new", template: "REACT" });
  assert.match(denied.error, /capacity/); assert.deepEqual(plain([...full.projects]), before); assert.equal(full.buckets.size, 0);
  const daily = fixture({ MAX_NEW_PROJECTS_PER_DAY: "1" }); const actions = daily.load("modules/dashboard/actions/index.ts");
  assert.ok((await actions.createPlayground({ title: "first", template: "REACT" })).id);
  daily.as("bob"); assert.match((await actions.createPlayground({ title: "second", template: "REACT" })).error, /daily project/);
});

test("a disabled or deleted owner cannot create a project through a previously authenticated call", async () => {
  const f = fixture(); const actor = f.users.get("alice");
  // Capture the authenticated actor before its status changes at the write.
  const original = f.db.user.update;
  f.db.user.update = async (args) => { actor.disabled = true; return original(args); };
  await assert.rejects(() => f.load("modules/dashboard/actions/index.ts").createPlayground({ title: "new", template: "REACT" }), /could not be created/);
  assert.equal(f.creates.length, 0);
});

test("keyset pages bound work and payloads while keeping tied timestamps and owners isolated", async () => {
  const f = fixture();
  for (let i = 0; i < 61; i++) f.projects.set("a-" + String(i).padStart(3, "0"), { ...structuredClone(f.projects.get("project-alice")), id: "a-" + String(i).padStart(3, "0") });
  const actions = f.load("modules/dashboard/actions/index.ts"), ids = []; let cursor;
  do {
    const page = await actions.getPlaygroundPage(cursor); assert.ok(page.items.length <= 25);
    for (const row of page.items) { assert.equal(row.userId, "alice"); assert.equal("templateFiles" in row, false); assert.equal("secret" in row, false); assert.deepEqual(Object.keys(row.user).sort(), ["id", "image", "name"]); ids.push(row.id); }
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  assert.equal(ids.length, 62); assert.equal(new Set(ids).size, ids.length);
  for (const query of f.queries.filter((query) => query.take)) { assert.equal(query.take, 26); assert.equal(query.where.userId, "alice"); assert.equal(query.select.user, undefined); }
  const reads = f.queries.length;
  await assert.rejects(() => actions.getPlaygroundPage("not-valid-cursor"), /Invalid page/); assert.equal(f.queries.length, reads);
});

function routeFixture(options = {}) {
  const f = fixture({ NVIDIA_API_KEY: "nvapi-synthetic-key", NVIDIA_MODEL: "synthetic/editor-model", ...options.env }); const calls = [];
  if (options.storeFailure) f.db.$transaction = async () => { throw new Error("private-budget-store-detail"); };
  const load = createLoader({ "@/lib/db": { db: f.db }, "next/server": { NextResponse: Response }, "@/modules/auth/actions": { currentUser: async () => f.users.get("alice") } }, { NVIDIA_API_KEY: "nvapi-synthetic-key", NVIDIA_MODEL: "synthetic/editor-model", ...options.env }, {
    fetch: async (_url, init) => { calls.push(init); if (options.onFetch) return options.onFetch(init); return Response.json({ choices: [{ message: { content: JSON.stringify(generated) } }] }); },
  });
  const POST = load("app/api/ai/generate/route.ts").POST;
  const request = (overrides = {}, signal) => new Request("https://example.test/api/ai/generate", { method: "POST", body: JSON.stringify({ projectId: "project-alice", prompt: "edit", files, sharingConsent: "nvidia-v1", ...overrides }), signal });
  return { ...f, POST, request, providerCalls: calls };
}

test("budget store outages fail closed without spending or returning internal details", async () => {
  const f = routeFixture({ storeFailure: true }); const response = await f.POST(f.request());
  assert.equal(response.status, 503); assert.equal(f.providerCalls.length, 0); assert.doesNotMatch(await response.text(), /private-budget/);
});

test("route retries reuse the completed request but a new generation stays available", async () => {
  const f = routeFixture(), generationId = randomUUID();
  assert.equal((await f.POST(f.request({ generationId }))).status, 200);
  const response = await f.POST(f.request({ generationId }));
  assert.equal(response.status, 200); assert.deepEqual(await response.json(), generated); assert.equal(f.providerCalls.length, 1);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal((await f.POST(f.request({ generationId: randomUUID() }))).status, 200); assert.equal(f.providerCalls.length, 2);
});

test("foreign projects, malformed inputs, and an explicit AI kill switch do not spend", async () => {
  const f = routeFixture();
  assert.equal((await f.POST(f.request({ projectId: "project-bob" }))).status, 404);
  assert.equal((await f.POST(f.request({ generationId: "invalid" }))).status, 400);
  assert.equal(f.providerCalls.length, 0); assert.equal(f.generations.size, 0);
  const disabled = routeFixture({ env: { AI_GENERATION_ENABLED: "false" } });
  assert.equal((await disabled.POST(disabled.request())).status, 503); assert.equal(disabled.providerCalls.length, 0);
});

test("upstream cancellation releases leases but keeps the attempted generation charged", async () => {
  const controller = new AbortController();
  const f = routeFixture({ onFetch: async () => { controller.abort(); throw new Error("Synthetic abort"); } });
  const response = await f.POST(f.request({}, controller.signal));
  assert.equal(response.status, 504); assert.equal(f.providerCalls.length, 1);
  assert.equal(f.providerCalls[0].signal.aborted, true);
  assert.ok([...f.leases.values()].every((row) => Number(row.expiresAt) === 0));
  assert.ok([...f.buckets.values()].every((row) => row.count === 1));
});

test("returning valid generated work does not depend on a successful result-cache write", async () => {
  const f = routeFixture(); f.db.aiGeneration.updateMany = async () => { throw new Error("Cache unavailable"); };
  const response = await f.POST(f.request()); assert.equal(response.status, 200); assert.deepEqual(await response.json(), generated);
  assert.equal(f.providerCalls.length, 1);
});

test("the completion-token budget is configurable and invalid settings cannot dispatch a provider request", async () => {
  const smaller = routeFixture({ env: { AI_MAX_COMPLETION_TOKENS: "4096" } });
  assert.equal((await smaller.POST(smaller.request())).status, 200);
  assert.equal(JSON.parse(smaller.providerCalls[0].body).max_tokens, 4096);
  const invalid = routeFixture({ env: { AI_MAX_COMPLETION_TOKENS: "unlimited" } });
  assert.equal((await invalid.POST(invalid.request())).status, 503); assert.equal(invalid.providerCalls.length, 0); assert.equal(invalid.generations.size, 0);
});
