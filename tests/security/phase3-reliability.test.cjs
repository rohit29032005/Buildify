const assert = require("node:assert/strict");
const test = require("node:test");
const { createLoader, deferred, plain } = require("./helpers.cjs");
const { attachUsageDatabase } = require("./usage-fixture.cjs");
const tree = (content = "draft") => ({ folderName: "Root", items: [{ filename: "index", fileExtension: "js", content }] });
const tick = () => new Promise((resolve) => setImmediate(resolve));

function journalFixture(options = {}) {
  const records = new Map(), calls = [], errors = [];
  const storage = {
    async put(record) { calls.push(["put", plain(record)]); if (options.put) await options.put(record); records.set(record.id, plain(record)); },
    async remove(id, ownerId, projectId) { calls.push(["remove", id, ownerId, projectId]); records.delete(id); },
  };
  const { createDraftJournal } = createLoader()("modules/playground/lib/draft-journal.ts");
  const create = (id = "tab-A", ownerId = "alice", projectId = "project-A") => createDraftJournal({ storage, ownerId, projectId, id, onError: (error) => errors.push(error) });
  return { records, calls, errors, create, journal: create() };
}

test("draft journals persist account/project scope and retain independent tab copies", async () => {
  const f = journalFixture(), other = f.create("tab-B");
  f.journal.stage(tree("A"), null); other.stage(tree("B"), "r1");
  await Promise.all([f.journal.flush(), other.flush()]);
  assert.equal(f.records.size, 2);
  assert.equal(f.records.get("tab-A").tree.items[0].content, "A");
  assert.equal(f.records.get("tab-B").baseRevision, "r1");
  assert.equal(f.records.get("tab-A").scope, '["alice","project-A"]');
});

test("late acknowledgements retain newer offline edits and update their base revision", async () => {
  const f = journalFixture();
  const first = tree("A"); f.journal.stage(first, null);
  f.journal.stage(tree("B"), null); f.journal.acknowledge(first, "r1");
  await f.journal.flush();
  const record = f.records.get("tab-A");
  assert.equal(record.tree.items[0].content, "B"); assert.equal(record.baseRevision, "r1");
  f.journal.acknowledge(tree("B"), "r2"); await f.journal.flush();
  assert.equal(f.records.size, 0);
});

test("unmount completes queued recovery writes and suppresses obsolete UI notifications", async () => {
  const gate = deferred(); const f = journalFixture({ put: () => gate.promise });
  f.journal.stage(tree("private"), null); await tick();
  f.journal.stage(tree("newest"), null); f.journal.dispose();
  gate.resolve(); await f.journal.flush();
  assert.equal(f.records.get("tab-A").tree.items[0].content, "newest");
  assert.deepEqual(f.errors, []);
});

test("browser storage failure retains the latest recovery operation for retry", async () => {
  let fail = true; const f = journalFixture({ put: () => { if (fail) throw new Error("Quota"); } });
  f.journal.stage(tree("A"), null); await assert.rejects(() => f.journal.flush(), /could not be saved/);
  f.journal.stage(tree("B"), null); await assert.rejects(() => f.journal.flush());
  fail = false; await f.journal.flush();
  assert.equal(f.records.get("tab-A").tree.items[0].content, "B"); assert.equal(f.errors.at(-1), null);
});

test("a server acknowledgement cannot race an older local write into restoring a saved draft", async () => {
  const gate = deferred(); const f = journalFixture({ put: () => gate.promise });
  const snapshot = tree(); f.journal.stage(snapshot, null); await tick();
  f.journal.acknowledge(snapshot, "r1"); gate.resolve(); await f.journal.flush();
  assert.equal(f.records.size, 0); assert.deepEqual(f.calls.map(([name]) => name), ["put", "remove"]);
});

test("timed-out saves remain dirty and late completion cannot acknowledge them", async (t) => {
  const gate = deferred(), states = [], saved = [];
  const controller = createLoader()("modules/playground/lib/save-controller.ts").createSaveController({
    revision: null, timeoutMs: 5, debounceMs: 100_000,
    persist: () => gate.promise, onState: (state) => states.push(state), onSaved: (snapshot) => saved.push(snapshot),
  });
  t.after(() => controller.dispose()); controller.enqueue(tree());
  await assert.rejects(() => controller.flush(), /could not be saved/);
  gate.resolve({ success: true, revision: "late" }); await tick();
  assert.equal(controller.isDirty(), true); assert.equal(controller.getRevision(), null);
  assert.equal(saved.length, 0); assert.equal(states.at(-1), "error");
});

test("duplication copies saved files in the same nested create and gives them a fresh revision", async () => {
  const calls = [], original = { title: "Original", description: "Details", template: "REACT", templateFiles: [{ content: tree("saved code") }] };
  const actions = createLoader({
    "@/modules/auth/actions": { currentUser: async () => ({ id: "alice" }) },
    "next/cache": { revalidatePath() {} },
    "@/lib/db": { db: attachUsageDatabase({ playground: {
      findUnique: async (args) => { calls.push(args); return original; },
      create: async (args) => { calls.push(args); return { id: "copy", ...args.data }; },
    } }).db },
  })("modules/dashboard/actions/index.ts");
  const copy = await actions.duplicateProjectById("original");
  assert.equal(calls[0].where.userId, "alice"); assert.equal(copy.userId, "alice");
  assert.deepEqual(JSON.parse(copy.templateFiles.create.content), tree("saved code"));
  assert.match(copy.templateFiles.create.revision, /^[a-f\d-]{36}$/);
  assert.deepEqual(original.templateFiles[0].content, tree("saved code"));
});

function creationFixture({ uncertain = false } = {}) {
  const records = new Map(), calls = [];
  let ownerId = "alice";
  const db = { playground: {
    async findUnique({ where }) { const record = records.get(where.id); return record?.userId === where.userId ? structuredClone(record) : null; },
    async create({ data }) {
      calls.push(plain(data));
      if (records.has(data.id)) throw Object.assign(new Error("Duplicate"), { code: "P2002" });
      const record = { ...plain(data), templateFiles: data.templateFiles?.create ? [{ ...plain(data.templateFiles.create) }] : [] };
      records.set(data.id, record);
      return structuredClone(record);
    },
  } };
  attachUsageDatabase(db, records);
  const transaction = db.$transaction;
  let loseAcknowledgement = uncertain;
  db.$transaction = async (work) => {
    const result = await transaction(work);
    if (loseAcknowledgement) { loseAcknowledgement = false; throw new Error("Response lost after commit"); }
    return result;
  };
  const actions = createLoader({ "@/lib/db": { db }, "next/cache": { revalidatePath() {} }, "@/modules/auth/actions": { currentUser: async () => ({ id: ownerId }) } })("modules/dashboard/actions/index.ts");
  return { actions, records, calls, as: (id) => { ownerId = id; } };
}

test("simultaneous retries of one creation request produce one owned project", async () => {
  const f = creationFixture(), requestId = require("node:crypto").randomUUID();
  const request = { title: "A", template: "REACT", requestId };
  const [a, b] = await Promise.all([f.actions.createPlayground(request), f.actions.createPlayground(request)]);
  assert.equal(a.id, requestId); assert.equal(b.id, requestId); assert.equal(f.records.size, 1); assert.equal(a.userId, "alice");
});

test("a lost creation acknowledgement can be retried without creating another project", async () => {
  const f = creationFixture({ uncertain: true }), requestId = require("node:crypto").randomUUID();
  const request = { title: "A", template: "VUE", requestId };
  await assert.rejects(() => f.actions.createPlayground(request), /could not be created/);
  const restored = await f.actions.createPlayground(request);
  assert.equal(restored.id, requestId); assert.equal(f.calls.length, 1);
});

test("a creation request ID cannot reuse or expose another owner's project", async () => {
  const f = creationFixture(), requestId = require("node:crypto").randomUUID();
  f.records.set(requestId, { id: requestId, userId: "bob", title: "private" });
  await assert.rejects(() => f.actions.createPlayground({ title: "A", template: "REACT", requestId }), /could not be created/);
  assert.equal(f.records.get(requestId).title, "private");
});

test("duplication retries reuse the copied snapshot even if the source later changes", async () => {
  const f = creationFixture(), requestId = require("node:crypto").randomUUID();
  f.records.set("source", { id: "source", userId: "alice", title: "Original", template: "REACT", templateFiles: [{ content: tree("snapshot") }] });
  const first = await f.actions.duplicateProjectById("source", requestId);
  f.records.delete("source");
  const retry = await f.actions.duplicateProjectById("source", requestId);
  assert.equal(first.id, retry.id); assert.equal(f.calls.length, 1);
  assert.equal(JSON.parse(retry.templateFiles[0].content).items[0].content, "snapshot");
});

test("extensionless files and dotfiles mount under their actual name, including nested files", () => {
  const { transformToWebContainerFormat } = createLoader()("modules/webcontainers/hooks/transformer.ts");
  const files = transformToWebContainerFormat({ folderName: "Root", items: [
    { filename: "Dockerfile", fileExtension: "", content: "FROM node" },
    { filename: ".gitignore", fileExtension: "", content: "node_modules" },
    { folderName: "nested", items: [{ filename: "LICENSE", fileExtension: "", content: "text" }] },
  ] });
  assert.equal(files.Dockerfile.file.contents, "FROM node"); assert.equal(files[".gitignore"].file.contents, "node_modules");
  assert.equal(files.nested.directory.LICENSE.file.contents, "text"); assert.equal(Object.hasOwn(files, "undefined"), false);
});

function previewFixture(options = {}) {
  const spawned = [], events = [], errors = []; let listener;
  const process = (exit) => ({ output: new ReadableStream({ start(controller) { controller.enqueue("output"); } }), exit, kill() { events.push("kill"); } });
  const server = deferred();
  const instance = {
    async spawn(_command, args) { spawned.push(args); if (options.spawn) return options.spawn(args); return process(args[0] === "install" ? Promise.resolve(options.exit ?? 0) : server.promise); },
    on(_name, callback) { listener = callback; return () => events.push("unsubscribe"); },
  };
  const setup = createLoader()("modules/webcontainers/lib/preview-setup.ts").startPreviewSetup({
    instance, mount: options.mount ?? (async () => {}), onStep: (step) => events.push(step), onOutput: (text) => events.push(text), onReady: (url) => events.push(url), onError: (message) => errors.push(message),
    installTimeoutMs: options.installTimeoutMs ?? 1000, startTimeoutMs: options.startTimeoutMs ?? 1000,
  });
  return { setup, spawned, events, errors, server, ready: () => listener?.(3000, "http://preview.test"), process };
}

test("preview installs once, starts once, and removes listeners/processes on cleanup", async () => {
  const f = previewFixture(); await f.setup.finished; f.ready();
  assert.deepEqual(plain(f.spawned), [["install"], ["run", "start"]]);
  f.setup.dispose(); const count = f.events.length; f.ready(); f.server.resolve(0); await tick();
  assert.equal(f.events.length, count); assert.ok(f.events.includes("unsubscribe")); assert.ok(f.events.includes("kill"));
  assert.deepEqual(f.errors, []);
});

test("failed dependency installation stops instead of starting or retrying the server", async () => {
  const f = previewFixture({ exit: 1 }); await f.setup.finished;
  assert.equal(f.spawned.length, 1); assert.match(f.errors[0], /installation failed/); f.setup.dispose();
});

test("an installation timeout kills the process and produces a recoverable preview error", async () => {
  const f = previewFixture({ installTimeoutMs: 5, spawn: async () => ({ output: new ReadableStream(), exit: new Promise(() => {}), kill() {} }) });
  await f.setup.finished; assert.match(f.errors[0], /timed out/); assert.equal(f.spawned.length, 1); f.setup.dispose();
});

test("cancelling preview setup kills a late spawn and publishes no old result", async () => {
  const spawn = deferred(); const f = previewFixture({ spawn: () => spawn.promise });
  await tick(); f.setup.dispose(); let killed = 0;
  spawn.resolve({ output: new ReadableStream(), exit: Promise.resolve(0), kill() { killed++; } });
  await f.setup.finished;
  assert.ok(killed >= 1); assert.equal(f.spawned.length, 1); assert.deepEqual(f.errors, []);
});

test("an exited server and a server that never becomes ready have visible retry errors", async () => {
  const exited = previewFixture(); await exited.setup.finished; exited.server.resolve(1); await tick();
  assert.match(exited.errors[0], /could not start/); exited.setup.dispose();
  const hanging = previewFixture({ startTimeoutMs: 5 }); await hanging.setup.finished;
  await new Promise((resolve) => setTimeout(resolve, 15));
  assert.match(hanging.errors[0], /did not become ready/); hanging.setup.dispose();
});

test("bounded JSON reads reject oversized, malformed, and stalled bodies", async () => {
  const { readJsonBounded } = createLoader()("lib/read-json.ts");
  await assert.rejects(() => readJsonBounded(new Response("12345"), 4), (error) => error.kind === "too-large");
  await assert.rejects(() => readJsonBounded(new Response("not json"), 100), (error) => error.kind === "invalid");
  await assert.rejects(() => readJsonBounded(new Response(new ReadableStream()), 100, 5), (error) => error.kind === "timeout");
  assert.deepEqual(plain(await readJsonBounded(Response.json({ ok: true }), 100)), { ok: true });
});

test("declared oversized bodies are cancelled without consuming the stream", async () => {
  let cancelled = false;
  const source = new Response(new ReadableStream({ cancel() { cancelled = true; } }), { headers: { "content-length": "1000" } });
  const { readJsonBounded } = createLoader()("lib/read-json.ts");
  await assert.rejects(() => readJsonBounded(source, 100), (error) => error.kind === "too-large");
  assert.equal(cancelled, true);
});

test("cancellation ends a deadline wait promptly without publishing a late result", async () => {
  const { withDeadline } = createLoader()("lib/deadline.ts");
  const controller = new AbortController(), gate = deferred();
  const request = withDeadline(gate.promise, 100_000, controller.signal);
  controller.abort(); await assert.rejects(() => request, /cancelled/);
  gate.resolve("late"); await tick();
});

test("template reads return a generic retryable error on storage failure and reject oversized IDs first", async () => {
  let reads = 0;
  const GET = createLoader({
    "next/server": { NextResponse: Response },
    "@/modules/auth/actions": { currentUser: async () => ({ id: "alice" }) },
    "@/lib/db": { db: attachUsageDatabase({ playground: { findFirst: async () => { reads++; throw new Error("private-storage-detail"); } } }).db },
    "@/lib/starter-templates": { getStarterTemplate() { throw new Error("Must not run during an outage"); } },
  })("app/api/template/[id]/route.ts").GET;
  const response = await GET(new Request("https://example.test/api/template/A"), { params: Promise.resolve({ id: "A" }) });
  assert.equal(response.status, 503); assert.equal(response.headers.get("retry-after"), "5");
  assert.doesNotMatch(await response.text(), /private-storage-detail/);
  assert.equal((await GET(new Request("https://example.test"), { params: Promise.resolve({ id: "A".repeat(129) }) })).status, 400);
  assert.equal(reads, 1);
});

function aiFixture({ dbFailure = false, response, fetchFailure, signal } = {}) {
  const calls = [];
  const load = createLoader({
    "next/server": { NextResponse: Response },
    "@/modules/auth/actions": { currentUser: async () => ({ id: "alice" }) },
    "@/lib/db": { db: attachUsageDatabase({ playground: { findFirst: async () => { if (dbFailure) throw new Error("private-database-detail"); return { template: "REACT" }; } } }).db },
  }, { NVIDIA_API_KEY: "nvapi-synthetic-key", NVIDIA_MODEL: "synthetic/editor-model" }, { fetch: async (url, options) => { calls.push([url, options]); if (fetchFailure) throw fetchFailure; return response; } });
  const request = (body = { projectId: "project-A", prompt: "edit", files: [{ path: "index.js", content: "A" }] }) => new Request("https://example.test/api/ai/generate", { method: "POST", body: JSON.stringify({ sharingConsent: "nvidia-v1", ...body }), signal });
  return { calls, request, POST: load("app/api/ai/generate/route.ts").POST };
}

test("AI database outages and provider failures return generic retryable errors", async () => {
  const db = aiFixture({ dbFailure: true }); const response = await db.POST(db.request());
  assert.equal(response.status, 503); assert.equal(db.calls.length, 0); assert.doesNotMatch(await response.text(), /private-database/);
  const provider = aiFixture({ response: Response.json({ error: { message: "synthetic-private-provider-detail" } }, { status: 429 }) });
  const failure = await provider.POST(provider.request());
  assert.equal(failure.status, 503); assert.equal(failure.headers.get("retry-after"), "5"); assert.doesNotMatch(await failure.text(), /private-provider/);
});

test("an already cancelled AI request never calls the provider", async () => {
  const controller = new AbortController(); controller.abort();
  const f = aiFixture({ signal: controller.signal, fetchFailure: new Error("Aborted") });
  const response = await f.POST(f.request());
  assert.equal(response.status, 504); assert.equal(f.calls.length, 0);
});

test("AI rejects duplicate input/output paths and malformed generated responses", async () => {
  const f = aiFixture();
  const duplicate = await f.POST(f.request({ projectId: "A", prompt: "edit", files: [{ path: "a.js", content: "A" }, { path: "a.js", content: "B" }] }));
  assert.equal(duplicate.status, 400); assert.equal(f.calls.length, 0);
  for (const changes of [[{ path: "index.js", content: "B" }, { path: "index.js", content: "C" }], [{ path: "package.json", content: "bad" }]]) {
    const other = aiFixture({ response: Response.json({ choices: [{ message: { content: JSON.stringify({ summary: "edit", changes }) } }] }) });
    assert.equal((await other.POST(other.request())).status, 502);
  }
});

test("AI still returns valid proposed changes for review without saving anything", async () => {
  const generated = { summary: "Updated", changes: [{ path: "index.js", content: "B" }] };
  const f = aiFixture({ response: Response.json({ choices: [{ message: { content: JSON.stringify(generated) } }] }) });
  const response = await f.POST(f.request()); assert.equal(response.status, 200); assert.deepEqual(await response.json(), generated);
});
