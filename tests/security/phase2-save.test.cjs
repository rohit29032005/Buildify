const assert = require("node:assert/strict");
const test = require("node:test");
const { createLoader, deferred, plain } = require("./helpers.cjs");
const { attachUsageDatabase } = require("./usage-fixture.cjs");
const tree = (content = "initial") => ({ folderName: "Root", items: [{ filename: "index", fileExtension: "js", content }] });
const uuid = "11111111-1111-4111-8111-111111111111";

function select(record, fields) {
  if (!record) return null;
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, value === true ? structuredClone(record[key]) : record[key].map((child) => select(child, value.select))]));
}

function fixture({ revision, saved = true, user = { id: "alice" } } = {}) {
  const projects = new Map([["alice-project", { id: "alice-project", userId: "alice", title: "Alice", template: "REACT" }], ["bob-project", { id: "bob-project", userId: "bob", title: "Bob", template: "VUE" }]]);
  const files = new Map();
  if (saved) files.set("alice-project", { id: "alice-files", playgroundId: "alice-project", content: JSON.stringify(tree()), ...(revision === undefined ? {} : { revision }) });
  files.set("bob-project", { id: "bob-files", playgroundId: "bob-project", content: JSON.stringify(tree("private")), revision: uuid });
  const calls = [];
  function matches(row, where) {
    return Object.entries(where).every(([key, expected]) => {
      if (key === "OR") return expected.some((condition) => matches(row, condition));
      if (key === "playground") return matches(projects.get(row.playgroundId) || {}, expected);
      if (expected && typeof expected === "object" && "isSet" in expected) return Object.hasOwn(row, key) === expected.isSet;
      return Object.hasOwn(row, key) && row[key] === expected;
    });
  }
  const db = {
    playground: {
      async findFirst(args) {
        calls.push(["read", plain(args)]);
        const project = [...projects.values()].find((record) => matches(record, args.where));
        return project ? select({ ...project, templateFiles: files.has(project.id) ? [files.get(project.id)] : [] }, args.select) : null;
      },
    },
    templateFile: {
      async updateMany(args) {
        calls.push(["update", plain(args)]);
        const file = files.get(args.where.playgroundId);
        if (!file || !matches(file, args.where)) return { count: 0 };
        Object.assign(file, args.data);
        return { count: 1 };
      },
      async create({ data }) {
        calls.push(["create", plain(data)]);
        const parent = [...projects.values()].find((record) => matches(record, data.playground.connect));
        if (!parent) throw Object.assign(new Error("Missing parent"), { code: "P2025" });
        if (files.has(parent.id)) throw Object.assign(new Error("Concurrent creation"), { code: "P2002" });
        const record = { id: "new-files", playgroundId: parent.id, content: data.content, revision: data.revision };
        files.set(parent.id, record);
        return structuredClone(record);
      },
    },
  };
  attachUsageDatabase(db, projects, [files]);
  const load = createLoader({ "@/lib/db": { db }, "@/modules/auth/actions": { currentUser: async () => user } });
  return { actions: load("modules/playground/actions/index.ts"), db, files, projects, calls };
}

for (const legacyRevision of [undefined, null]) {
  test(`legacy revision ${String(legacyRevision)} can be saved once without rewriting records first`, async () => {
    const f = fixture({ revision: legacyRevision });
    const result = await f.actions.SaveUpdatedCode("alice-project", tree("new"), null);
    assert.equal(result.success, true);
    assert.match(result.revision, /^[0-9a-f-]{36}$/);
    assert.equal(JSON.parse(f.files.get("alice-project").content).items[0].content, "new");
    assert.equal((await f.actions.SaveUpdatedCode("alice-project", tree("stale"), null)).code, "CONFLICT");
    assert.equal(f.files.get("bob-project").revision, uuid);
  });
}

test("two overlapping edits from one revision cannot both overwrite the document", async () => {
  // The explicit fixture serializes owner-write transactions. Requests still
  // start together; the second must observe the first committed revision.
  const f = fixture({ revision: uuid });
  const results = await Promise.all(["first", "second"].map((content) => f.actions.SaveUpdatedCode("alice-project", tree(content), uuid)));
  assert.equal(results.filter((result) => result.success).length, 1);
  assert.equal(results.filter((result) => result.code === "CONFLICT").length, 1);
  const winner = results.findIndex((result) => result.success);
  assert.equal(JSON.parse(f.files.get("alice-project").content).items[0].content, ["first", "second"][winner]);
  assert.ok(f.calls.filter(([name]) => name === "update").every(([, args]) => args.where.playground.userId === "alice"));
});

test("simultaneous first saves create a single document and report the loser as a conflict", async () => {
  const f = fixture({ saved: false });
  const results = await Promise.all(["first", "second"].map((content) => f.actions.SaveUpdatedCode("alice-project", tree(content), null)));
  assert.equal(results.filter((result) => result.success).length, 1);
  assert.equal(results.filter((result) => result.code === "CONFLICT").length, 1);
  assert.equal(f.files.size, 2);
  assert.ok(f.calls.filter(([name]) => name === "create").every(([, args]) => args.playground.connect.userId === "alice"));
});

test("save revisions prevent ABA overwrites even if file contents later match the original", async () => {
  const f = fixture({ revision: uuid });
  const a = await f.actions.SaveUpdatedCode("alice-project", tree("changed"), uuid);
  const b = await f.actions.SaveUpdatedCode("alice-project", tree(), a.revision);
  assert.equal(b.success, true);
  assert.equal((await f.actions.SaveUpdatedCode("alice-project", tree("stale"), uuid)).code, "CONFLICT");
  assert.equal(JSON.parse(f.files.get("alice-project").content).items[0].content, "initial");
});

test("save failures never report success and leave the last stored content intact", async () => {
  const f = fixture();
  f.db.templateFile.updateMany = async () => { throw new Error("synthetic storage outage"); };
  const result = await f.actions.SaveUpdatedCode("alice-project", tree("draft"), null);
  assert.equal(result.success, false); assert.equal(result.code, "UNAVAILABLE");
  assert.equal(JSON.parse(f.files.get("alice-project").content).items[0].content, "initial");
});

test("missing identities, foreign projects, and obsolete clients cannot save", async () => {
  const anonymous = fixture({ user: undefined });
  // Explicit null avoids the fixture's default identity.
  const denied = fixture({ user: null });
  assert.equal((await denied.actions.SaveUpdatedCode("alice-project", tree(), null)).code, "UNAUTHORIZED");
  assert.equal(denied.calls.length, 0);
  assert.equal((await anonymous.actions.SaveUpdatedCode("bob-project", tree(), null)).code, "NOT_FOUND");
  assert.equal((await anonymous.actions.SaveUpdatedCode("alice-project", tree(), undefined)).code, "INVALID_INPUT");
  assert.equal(JSON.parse(anonymous.files.get("bob-project").content).items[0].content, "private");
});

const validation = createLoader()("modules/playground/lib/project-tree.ts");
const invalidTrees = {
  traversal: { folderName: "Root", items: [{ filename: "../secret", fileExtension: "js", content: "" }] },
  backslash: { folderName: "Root", items: [{ filename: "a\\b", fileExtension: "js", content: "" }] },
  nullByte: { folderName: "Root", items: [{ filename: "a\u0000b", fileExtension: "js", content: "" }] },
  duplicate: { folderName: "Root", items: [...tree().items, ...tree().items] },
  extraField: { folderName: "Root", items: [{ ...tree().items[0], userId: "bob" }] },
  wrongContent: { folderName: "Root", items: [{ ...tree().items[0], content: {} }] },
  protoName: { folderName: "Root", items: [{ folderName: "__proto__", items: [] }] },
};
for (const [name, invalid] of Object.entries(invalidTrees)) {
  test(`project validation rejects ${name} before writing`, async () => {
    assert.throws(() => validation.normalizeTemplateTree(invalid));
    const f = fixture();
    assert.equal((await f.actions.SaveUpdatedCode("alice-project", invalid, null)).code, "INVALID_INPUT");
    assert.equal(f.calls.length, 0);
  });
}

test("validation bounds nodes, recursion, encoded bytes, and cyclic references", () => {
  const tooMany = { folderName: "Root", items: Array.from({ length: validation.PROJECT_LIMITS.maxNodes + 1 }, (_, i) => ({ filename: "file" + i, fileExtension: "js", content: "" })) };
  assert.throws(() => validation.normalizeTemplateTree(tooMany));
  let deep = { folderName: "nested", items: [] };
  for (let i = 0; i < validation.PROJECT_LIMITS.maxDepth + 1; i++) deep = { folderName: "nested", items: [deep] };
  assert.throws(() => validation.normalizeTemplateTree(deep));
  assert.throws(() => validation.normalizeTemplateTree(tree("x".repeat(validation.PROJECT_LIMITS.maxProjectBytes + 1))));
  const cyclic = { folderName: "Root", items: [] }; cyclic.items.push(cyclic);
  assert.throws(() => validation.normalizeTemplateTree(cyclic));
});

test("legacy JSON strings, object trees, extensionless files, and duplicate basenames remain supported", () => {
  const input = { folderName: "Root", items: [{ filename: ".gitignore", fileExtension: "", content: "node_modules" }, { folderName: "a", items: tree("A").items }, { folderName: "b", items: tree("B").items }] };
  for (const value of [input, JSON.stringify(input), input.items]) {
    const normalized = typeof value === "string" ? validation.parseSavedTemplate(value) : validation.normalizeTemplateTree(value);
    assert.equal(validation.flattenFiles(normalized).length, 3);
  }
  assert.throws(() => validation.parseSavedTemplate("not JSON"));
});

function controllerFixture(t, persist, revision = null) {
  const states = [], saved = [];
  const controller = createLoader()("modules/playground/lib/save-controller.ts").createSaveController({ revision, persist, debounceMs: 100_000, onState: (status, message) => states.push({ status, message }), onSaved: (snapshot) => saved.push(snapshot) });
  t.after(() => controller.dispose());
  return { controller, states, saved };
}

test("the client serializes writes and carries the acknowledged revision into the next save", async (t) => {
  const gate = deferred(), calls = [];
  const f = controllerFixture(t, async (snapshot, revision) => {
    calls.push([plain(snapshot), revision]);
    if (calls.length === 1) await gate.promise;
    return { success: true, revision: calls.length === 1 ? "r1" : "r2" };
  });
  f.controller.enqueue(tree("A"));
  const first = f.controller.flush();
  assert.equal(f.controller.flush(), first);
  await Promise.resolve();
  f.controller.enqueue(tree("B"));
  assert.equal(calls.length, 1); assert.equal(f.controller.isDirty(), true);
  gate.resolve(); await first;
  assert.equal(calls.length, 2); assert.equal(calls[1][1], "r1");
  assert.equal(calls[1][0].items[0].content, "B");
  assert.equal(f.controller.getRevision(), "r2"); assert.equal(f.controller.isDirty(), false);
  assert.equal(f.states.at(-1).status, "saved");
});

test("a failed write retains the newest draft and never publishes Saved", async (t) => {
  const gate = deferred(), calls = [];
  let fail = true;
  const f = controllerFixture(t, async (snapshot) => { calls.push(plain(snapshot)); if (fail) { await gate.promise; return { success: false, code: "UNAVAILABLE", message: "Offline" }; } return { success: true, revision: "r1" }; });
  f.controller.enqueue(tree("A")); const save = f.controller.flush();
  await Promise.resolve();
  f.controller.enqueue(tree("B")); gate.resolve(); await assert.rejects(() => save, /Offline/);
  assert.equal(f.controller.isDirty(), true); assert.equal(f.saved.length, 0);
  assert.equal(f.states.at(-1).status, "error");
  fail = false; await f.controller.flush();
  assert.equal(calls[1].items[0].content, "B"); assert.equal(f.controller.isDirty(), false);
});

test("conflicts block further automatic overwrites while keeping the draft dirty", async (t) => {
  let calls = 0;
  const f = controllerFixture(t, async () => { calls++; return { success: false, code: "CONFLICT", message: "Another tab saved" }; });
  f.controller.enqueue(tree("A")); await assert.rejects(() => f.controller.flush(), /Another tab/);
  f.controller.enqueue(tree("B")); await assert.rejects(() => f.controller.flush(), /reload/);
  assert.equal(calls, 1); assert.equal(f.controller.isDirty(), true); assert.equal(f.states.at(-1).status, "conflict");
});

test("a disposed project cannot publish late save state into a new workspace", async (t) => {
  const gate = deferred();
  const f = controllerFixture(t, async () => { await gate.promise; return { success: true, revision: "r1" }; });
  f.controller.enqueue(tree("A")); const promise = f.controller.flush();
  await Promise.resolve();
  const count = f.states.length; f.controller.dispose(); gate.resolve(); await promise;
  assert.equal(f.states.length, count); assert.equal(f.saved.length, 0);
  await assert.rejects(() => f.controller.flush(), /no longer open/);
});

test("queued snapshots are immutable and malformed responses are not acknowledged", async (t) => {
  let received;
  const f = controllerFixture(t, async (snapshot) => { received = snapshot; return null; });
  const draft = tree("A"); f.controller.enqueue(draft); draft.items[0].content = "mutated";
  await assert.rejects(() => f.controller.flush(), /not confirmed/);
  assert.equal(received.items[0].content, "A"); assert.equal(f.controller.isDirty(), true); assert.equal(f.saved.length, 0);
});

test("a synchronously thrown persistence error can be retried", async (t) => {
  let fail = true;
  const f = controllerFixture(t, () => {
    if (fail) throw new Error("Offline before request");
    return { success: true, revision: "r1" };
  });
  f.controller.enqueue(tree("A"));
  await assert.rejects(() => f.controller.flush(), /could not be saved/);
  fail = false;
  await f.controller.flush();
  assert.equal(f.controller.isDirty(), false); assert.equal(f.saved.length, 1);
});
