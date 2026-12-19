const assert = require("node:assert/strict");
const test = require("node:test");
const { createLoader, deferred, plain } = require("./helpers.cjs");
const { attachUsageDatabase } = require("./usage-fixture.cjs");
const tree = () => ({ folderName: "Root", items: [
  { folderName: "a", items: [{ filename: "index", fileExtension: "js", content: "A" }] },
  { folderName: "b", items: [{ filename: "index", fileExtension: "js", content: "B" }] },
] });
const tick = () => new Promise((resolve) => setImmediate(resolve));

test("editing copies only the selected path and reuses unchanged subtrees", () => {
  const { updateFileAtPath } = createLoader()("modules/playground/lib/project-tree.ts");
  const original = tree(), next = updateFileAtPath(original, "b/index.js", "new");
  assert.notEqual(next, original); assert.equal(next.items[0], original.items[0]);
  assert.notEqual(next.items[1], original.items[1]); assert.equal(original.items[1].items[0].content, "B");
  assert.equal(updateFileAtPath(next, "b/index.js", "new"), next);
});

test("content edits keep explorer rows stable and no-op editor notifications publish no state", () => {
  const store = createLoader({ sonner: { toast: { success() {} } } })("modules/playground/hooks/useFileExplorer.tsx").useFileExplorer;
  store.getState().setScope("alice", "A"); store.getState().setTemplateData(tree());
  const structure = store.getState().explorerTree;
  store.getState().updateFileContent("b/index.js", "new");
  assert.equal(store.getState().explorerTree, structure);
  store.getState().openFile(structure.items[1].items[0], "b/index.js");
  assert.equal(store.getState().editorContent, "new", "selection reads live content despite stable explorer rows");
  const state = store.getState(); store.getState().updateFileContent("b/index.js", "new"); assert.equal(store.getState(), state);
});

test("trusted immutable save snapshots avoid cloning per edit without changing old acknowledgements", async (t) => {
  let clones = 0; const persisted = [], gate = deferred();
  const load = createLoader({}, {}, { structuredClone: (value) => { clones++; return structuredClone(value); } });
  const { updateFileAtPath } = load("modules/playground/lib/project-tree.ts");
  const controller = load("modules/playground/lib/save-controller.ts").createSaveController({ revision: null, immutableSnapshots: true, debounceMs: 100_000,
    persist: async (snapshot) => { persisted.push(snapshot); if (persisted.length === 1) await gate.promise; return { success: true, revision: "r" + persisted.length }; }, onSaved() {}, onState() {} });
  t.after(() => controller.dispose());
  const first = tree(); controller.enqueue(first); const pending = controller.flush(); await tick();
  let latest = first;
  for (let i = 0; i < 100; i++) { latest = updateFileAtPath(latest, "a/index.js", "edit " + i); controller.enqueue(latest); }
  assert.equal(clones, 0); assert.equal(first.items[0].items[0].content, "A");
  gate.resolve(); await pending;
  assert.equal(persisted.length, 2); assert.equal(persisted[1].items[0].items[0].content, "edit 99");
});

test("local journals coalesce edits but explicit flush and unmount immediately protect the newest copy", async () => {
  const records = [], load = createLoader(); const journal = load("modules/playground/lib/draft-journal.ts").createDraftJournal({ ownerId: "alice", projectId: "A", id: "tab", immutableSnapshots: true, coalesceMs: 1000,
    storage: { put: async (record) => records.push(record), remove: async () => {} }, onError() {} });
  for (let i = 0; i < 100; i++) journal.stage({ folderName: "Root", items: [{ filename: "a", fileExtension: "js", content: String(i) }] }, null);
  await tick(); assert.equal(records.length, 0);
  await journal.flush(); assert.equal(records.length, 1); assert.equal(records[0].tree.items[0].content, "99");
  journal.stage(tree(), "r1"); journal.dispose(); await journal.flush();
  assert.equal(records.length, 2); assert.equal(records[1].baseRevision, "r1");
});

test("a failed coalesced journal does not start an automatic storage retry loop", async () => {
  let calls = 0;
  const journal = createLoader()("modules/playground/lib/draft-journal.ts").createDraftJournal({ ownerId: "alice", projectId: "A", id: "tab", coalesceMs: 2,
    storage: { put: async () => { calls++; throw new Error("Quota"); }, remove: async () => {} }, onError() {} });
  journal.stage(tree(), null); await new Promise((resolve) => setTimeout(resolve, 25)); assert.equal(calls, 1);
  journal.stage(tree(), null); await new Promise((resolve) => setTimeout(resolve, 25)); assert.equal(calls, 2);
  journal.dispose(); await journal.flush().catch(() => {});
});

function filesystemFixture(options = {}) {
  const events = [], contents = new Map();
  const runtime = {
    async mount(files) {
      events.push(["mount"]);
      function walk(entries, parent = "") { for (const [name, item] of Object.entries(entries)) { const path = parent ? parent + "/" + name : name; if (item.file) contents.set(path, item.file.contents); else walk(item.directory, path); } }
      walk(files);
    },
    fs: {
      async mkdir(path) { events.push(["mkdir", path]); },
      async writeFile(path, content) { events.push(["write", path, content]); if (options.write) await options.write(path, content); contents.set(path, content); },
      async rm(path) { events.push(["rm", path]); for (const file of contents.keys()) if (file === path || file.startsWith(path + "/")) contents.delete(file); },
    },
  };
  const writer = createLoader()("modules/webcontainers/lib/runtime-filesystem.ts").createRuntimeFilesystem(runtime, options.onFailure ?? (() => {}), options.timeoutMs ?? 1000);
  return { writer, events, contents };
}

test("lagging preview writes keep one latest queued value and settle each batch", async () => {
  const gate = deferred(); let writes = 0;
  const f = filesystemFixture({ write: async () => { if (++writes === 1) await gate.promise; } });
  await f.writer.mount(tree()); const first = f.writer.write("a/index.js", "first"); await tick();
  const pending = [];
  for (let i = 0; i < 100; i++) pending.push(f.writer.write("a/index.js", "latest " + i));
  assert.equal(new Set(pending).size, 1); gate.resolve(); await Promise.all([first, ...pending]);
  assert.equal(f.events.filter(([kind]) => kind === "write").length, 2);
  assert.equal(f.events.filter(([kind]) => kind === "mkdir").length, 0);
  assert.equal(f.contents.get("a/index.js"), "latest 99"); f.writer.dispose();
});

test("structural preview synchronization changes only affected paths without mounting or reinstalling", async () => {
  const f = filesystemFixture(); await f.writer.mount(tree());
  const next = tree(); next.items[1].folderName = "renamed";
  await f.writer.sync(next);
  assert.equal(f.events.filter(([kind]) => kind === "mount").length, 1);
  assert.deepEqual(f.events.filter(([kind]) => kind === "write"), [["write", "renamed/index.js", "B"]]);
  assert.equal(f.contents.get("a/index.js"), "A"); assert.equal(f.contents.has("b/index.js"), false);
  await f.writer.sync(next); assert.equal(f.events.filter(([kind]) => kind === "write").length, 1); f.writer.dispose();
});

test("preview barriers keep a newer edit after a rename from being overwritten by an old write", async () => {
  const gate = deferred(); let calls = 0; const f = filesystemFixture({ write: async () => { if (++calls === 1) await gate.promise; } });
  await f.writer.mount(tree()); const old = f.writer.write("a/index.js", "edited"); await tick();
  const next = tree(); next.items[0].folderName = "renamed";
  const rename = f.writer.sync(next), latest = f.writer.write("renamed/index.js", "latest");
  gate.resolve(); await Promise.all([old, rename, latest]);
  assert.equal(f.contents.has("a/index.js"), false); assert.equal(f.contents.get("renamed/index.js"), "latest"); f.writer.dispose();
});

test("preview timeouts reject queued work and an old runtime cannot accept new writes", async () => {
  const gate = deferred(); let failures = 0;
  const f = filesystemFixture({ timeoutMs: 5, onFailure: () => { failures++; }, write: () => gate.promise });
  await f.writer.mount(tree());
  const first = f.writer.write("a/index.js", "blocked"); await tick(); const next = f.writer.write("b/index.js", "queued");
  await Promise.all([assert.rejects(() => first, /Restart/), assert.rejects(() => next, /Restart/)]);
  assert.equal(failures, 1); await assert.rejects(() => f.writer.write("a/index.js", "new"));
  gate.resolve(); await tick(); assert.equal(f.contents.get("b/index.js"), "B");
});

test("AI context is bounded, prioritizes the active file and never truncates or sends credential/generated files", () => {
  const { selectAiContext } = createLoader()("modules/playground/lib/ai-context.ts");
  const project = { folderName: "Root", items: Array.from({ length: 80 }, (_, i) => ({ filename: "file" + String(i).padStart(2, "0"), fileExtension: "js", content: "x".repeat(4000) })) };
  project.items.push({ filename: ".env", fileExtension: "local", content: "SYNTHETIC-SECRET" }, { filename: "large", fileExtension: "js", content: "x".repeat(80_001) }, { folderName: "node_modules", items: [{ filename: "hidden", fileExtension: "js", content: "ignored" }] });
  const context = selectAiContext(project, "file79.js");
  assert.equal(context[0].path, "file79.js"); assert.ok(context.length <= 60);
  assert.ok(context.reduce((total, file) => total + file.content.length, 0) <= 180_000);
  assert.ok(context.every((file) => file.content.length === 4000)); assert.doesNotMatch(JSON.stringify(context), /SYNTHETIC-SECRET|node_modules|large\.js/);
});

test("AI context respects encoded request size for control-heavy files", () => {
  const { selectAiContext } = createLoader()("modules/playground/lib/ai-context.ts");
  const project = { folderName: "Root", items: Array.from({ length: 3 }, (_, i) => ({ filename: "file" + i, fileExtension: "js", content: "\0".repeat(80_000) })) };
  const context = selectAiContext(project); assert.equal(context.length, 1); assert.ok(new TextEncoder().encode(JSON.stringify(context)).length < 600_000);
});

test("new project loads include starter files without a second authenticated HTTP request", async () => {
  const db = attachUsageDatabase({ playground: { findFirst: async () => ({ id: "A", title: "A", template: "REACT", templateFiles: [] }) } }).db;
  const project = await createLoader({ "@/lib/db": { db }, "@/modules/auth/actions": { currentUser: async () => ({ id: "alice" }) } })("modules/playground/actions/index.ts").getPlaygroundById("A");
  assert.ok(project.starterFiles);
  const updates = [], react = { useState: (initial) => [initial, (value) => updates.push(value)], useRef: (value) => ({ current: value }), useCallback: (callback) => callback, useEffect() {} };
  let fetches = 0;
  const hook = createLoader({ react, "../actions": { getPlaygroundById: async () => project } }, {}, { fetch: async () => { fetches++; throw new Error("Unexpected request"); } })("modules/playground/hooks/usePlayground.tsx").usePlayground("A");
  await hook.loadPlayground(); assert.equal(fetches, 0); assert.ok(updates.some((value) => value?.folderName));
});

test("avatar optimization only accepts provider hosts and uses an existing local fallback", () => {
  const { avatarSource } = createLoader()("lib/avatar-source.ts");
  assert.equal(avatarSource("https://avatars.githubusercontent.com/u/1"), "https://avatars.githubusercontent.com/u/1");
  assert.equal(avatarSource("https://lh3.googleusercontent.com/a/example"), "https://lh3.googleusercontent.com/a/example");
  for (const value of [null, "http://127.0.0.1/private", "https://example.test/avatar", "javascript:alert(1)"]) assert.equal(avatarSource(value), "/logo.svg");
});

test("production entry bundles reuse the connection client without a real database connection", () => {
  const vm = require("node:vm"), fs = require("node:fs"), ts = require("typescript"), path = require("node:path");
  const source = fs.readFileSync(path.resolve(__dirname, "../../lib/db.ts"), "utf8");
  const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const shared = {}; let clients = 0;
  class FakePrismaClient { constructor() { clients++; } }
  function loadBundle() {
    const module = { exports: {} };
    vm.runInNewContext(javascript, { module, exports: module.exports, globalThis: shared, process: { env: { NODE_ENV: "production" } }, require: (name) => { assert.equal(name, "@prisma/client"); return { PrismaClient: FakePrismaClient }; } });
    return module.exports.db;
  }
  assert.equal(loadBundle(), loadBundle()); assert.equal(clients, 1);
});
