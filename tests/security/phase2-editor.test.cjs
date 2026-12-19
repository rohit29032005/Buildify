const assert = require("node:assert/strict");
const test = require("node:test");
const { createLoader, deferred, plain } = require("./helpers.cjs");
const tree = () => ({ folderName: "Root", items: [
  { folderName: "a", items: [{ filename: "index", fileExtension: "js", content: "A" }] },
  { folderName: "b", items: [{ filename: "index", fileExtension: "js", content: "B" }] },
] });

function fixture() {
  const load = createLoader({ sonner: { toast: { success() {}, error() {} } } });
  const store = load("modules/playground/hooks/useFileExplorer.tsx").useFileExplorer;
  store.getState().setScope("alice", "project-A"); store.getState().setTemplateData(tree());
  return { store, lib: load("modules/playground/lib/index.ts"), files: load("modules/playground/lib/project-tree.ts") };
}

test("duplicate basenames have distinct full-path IDs and independently editable content", () => {
  const { store, files } = fixture();
  const items = files.flattenFiles(store.getState().templateData);
  for (const entry of items) store.getState().openFile(entry.file, entry.path);
  assert.deepEqual(plain(store.getState().openFiles.map((file) => file.id)), ["a/index.js", "b/index.js"]);
  store.getState().updateFileContent("b/index.js", "B changed");
  assert.equal(files.findFileByPath(store.getState().templateData, "a/index.js").content, "A");
  assert.equal(files.findFileByPath(store.getState().templateData, "b/index.js").content, "B changed");
});

test("file helpers never guess the first matching basename after a clone", () => {
  const { lib, files } = fixture(); const project = tree();
  const b = project.items[1].items[0];
  assert.equal(lib.findFilePath(b, project), "b/index.js");
  assert.equal(lib.generateFileId(b, project), "b/index.js");
  assert.equal(lib.findFilePath(structuredClone(b), project), null);
  assert.throws(() => lib.generateFileId(structuredClone(b), project), /ambiguous/);
  const next = files.updateFileAtPath(project, "b/index.js", "new");
  assert.equal(project.items[1].items[0].content, "B");
  assert.equal(next.items[0].items[0].content, "A"); assert.equal(next.items[1].items[0].content, "new");
});

test("switching project or account clears all old open buffers", () => {
  const { store, files } = fixture(); const first = files.flattenFiles(store.getState().templateData)[0];
  store.getState().openFile(first.file, first.path);
  store.getState().updateFileContent(first.path, "private draft");
  store.getState().setScope("alice", "project-B");
  assert.equal(store.getState().templateData, null); assert.equal(store.getState().openFiles.length, 0); assert.equal(store.getState().editorContent, "");
  store.getState().setTemplateData(tree()); store.getState().openFile(first.file, first.path);
  store.getState().setScope("bob", "project-B");
  assert.equal(store.getState().openFiles.length, 0); assert.equal(store.getState().activeFileId, null);
});

test("late cleanup from an old scope cannot clear the newly opened project", () => {
  const { store } = fixture();
  store.getState().setScope("bob", "project-B"); store.getState().setTemplateData(tree());
  store.getState().resetScope("alice", "project-A");
  assert.equal(store.getState().ownerId, "bob"); assert.equal(store.getState().playgroundId, "project-B");
  assert.ok(store.getState().templateData);
});

test("acknowledging an older save does not clear newer unsaved edits", () => {
  const { store, files } = fixture(); const first = files.flattenFiles(store.getState().templateData)[0];
  store.getState().openFile(first.file, first.path);
  store.getState().updateFileContent(first.path, "saved snapshot");
  const snapshot = structuredClone(store.getState().templateData);
  store.getState().updateFileContent(first.path, "newer draft"); store.getState().markFilesSaved(snapshot);
  const open = store.getState().openFiles[0];
  assert.equal(open.originalContent, "saved snapshot"); assert.equal(open.content, "newer draft"); assert.equal(open.hasUnsavedChanges, true);
});

test("renaming folders remaps open full paths without touching same-named files elsewhere", async () => {
  const { store, files } = fixture();
  const entries = files.flattenFiles(store.getState().templateData);
  for (const entry of entries) store.getState().openFile(entry.file, entry.path);
  await store.getState().handleRenameFolder(store.getState().templateData.items[1], "renamed", "", async () => {});
  assert.deepEqual(plain(store.getState().openFiles.map((file) => file.id)), ["a/index.js", "renamed/index.js"]);
  assert.equal(store.getState().activeFileId, "renamed/index.js"); assert.equal(store.getState().editorContent, "B");
});

test("file rename IDs remain complete paths and duplicate target names are rejected", async () => {
  const { store, files } = fixture(); const b = files.flattenFiles(store.getState().templateData)[1];
  store.getState().openFile(b.file, b.path);
  await store.getState().handleRenameFile(b.file, "main", "ts", "b", async () => {});
  assert.equal(store.getState().activeFileId, "b/main.ts");
  await assert.rejects(() => store.getState().handleAddFile({ filename: "main", fileExtension: "ts", content: "duplicate" }, "b", async () => {}, null, async () => {}), /Duplicate/);
  assert.equal(files.findFileByPath(store.getState().templateData, "b/main.ts").content, "B");
});

test("async file operations cannot reopen or write into the next scope", async () => {
  const { store } = fixture(); const gate = deferred(); let writes = 0;
  const pending = store.getState().handleAddFile({ filename: "new", fileExtension: "js", content: "A" }, "", async () => { writes++; }, null, () => gate.promise);
  store.getState().setScope("bob", "project-B"); store.getState().setTemplateData(tree());
  gate.resolve(); await pending;
  assert.equal(writes, 0); assert.equal(store.getState().openFiles.length, 0); assert.equal(store.getState().ownerId, "bob");
});

test("a cancelled WebContainer boot finishes teardown before another project boots", async () => {
  const { createExclusiveRuntime } = createLoader()("modules/webcontainers/lib/lifecycle.ts");
  const first = deferred(), events = []; let boots = 0;
  const acquire = createExclusiveRuntime(async () => {
    const number = ++boots; events.push(`boot-${number}`);
    if (number === 1) await first.promise;
    return { teardown: () => events.push(`teardown-${number}`) };
  });
  const releaseA = acquire(() => events.push("ready-A"), () => {});
  await new Promise((resolve) => setImmediate(resolve));
  releaseA(); const releaseB = acquire(() => events.push("ready-B"), () => {});
  await new Promise((resolve) => setImmediate(resolve)); assert.equal(boots, 1);
  first.resolve(); await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(events, ["boot-1", "teardown-1", "boot-2", "ready-B"]);
  releaseB(); assert.equal(events.at(-1), "teardown-2");
});

function hookFixture(read, write = async () => ({ success: false, code: "UNAVAILABLE", message: "Offline" })) {
  const updates = [], effects = [];
  const react = {
    useState: (initial) => [initial, (value) => updates.push(value)],
    useRef: (initial) => ({ current: initial }),
    useCallback: (callback) => callback,
    useEffect: (effect) => effects.push(effect),
  };
  const hook = createLoader({ react, "../actions": { getPlaygroundById: read, SaveUpdatedCode: write } })("modules/playground/hooks/usePlayground.tsx").usePlayground("project-A");
  return { hook, updates, effects };
}

test("a slower old load cannot replace a newer loaded project snapshot", async () => {
  const first = deferred(), second = deferred(); let reads = 0;
  const f = hookFixture(() => ++reads === 1 ? first.promise : second.promise);
  const a = f.hook.loadPlayground(), b = f.hook.loadPlayground();
  second.resolve({ id: "project-A", title: "newer", templateFiles: [{ content: JSON.stringify(tree()), revision: null }] });
  await b;
  const count = f.updates.length;
  first.resolve({ id: "project-A", title: "older", templateFiles: [{ content: JSON.stringify(tree()), revision: null }] });
  await a;
  assert.equal(f.updates.length, count);
  assert.equal(f.updates.find((value) => value?.id === "project-A").title, "newer");
});

test("unmounting invalidates pending project loads", async () => {
  const gate = deferred(); const f = hookFixture(() => gate.promise);
  const cleanup = f.effects[0]();
  const count = f.updates.length; cleanup();
  gate.resolve({ id: "project-A", title: "old scope", templateFiles: [{ content: JSON.stringify(tree()), revision: null }] });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.updates.length, count);
});

test("the persistence hook returns failures without marking the draft saved or replacing it", async () => {
  const f = hookFixture(async () => null);
  const result = await f.hook.saveTemplateData(tree(), null);
  assert.equal(result.success, false); assert.equal(result.code, "UNAVAILABLE"); assert.equal(f.updates.length, 0);
});

function saveHookFixture(persist) {
  const effects = [], states = [], saved = [];
  const react = {
    useRef: (initial) => ({ current: initial }),
    useMemo: (factory) => factory(),
    useEffect: (effect) => effects.push(effect),
  };
  const hook = createLoader({ react })("modules/playground/hooks/useSaveController.ts").useSaveController({
    revision: null, persist, debounceMs: 100_000,
    onState: (state) => states.push(state), onSaved: (snapshot) => saved.push(snapshot),
  });
  return { hook, effect: effects[0], states, saved };
}

test("autosave remains usable after React replays effect setup and cleanup", async (t) => {
  let writes = 0;
  const f = saveHookFixture(async () => { writes++; return { success: true, revision: "r1" }; });
  f.effect()();
  t.after(f.effect());
  f.hook.enqueue(tree()); await f.hook.flush();
  assert.equal(writes, 1); assert.equal(f.hook.isDirty(), false); assert.equal(f.states.at(-1), "saved");
});

test("late saves from a replaced effect cannot acknowledge the next controller", async (t) => {
  const gate = deferred(), revisions = []; let writes = 0;
  const f = saveHookFixture(async (_, revision) => {
    revisions.push(revision);
    if (++writes === 1) return gate.promise;
    return { success: true, revision: "new-scope" };
  });
  const cleanup = f.effect();
  f.hook.enqueue(tree()); const oldSave = f.hook.flush(); await Promise.resolve();
  cleanup(); t.after(f.effect());
  f.hook.enqueue(tree());
  gate.resolve({ success: true, revision: "old-scope" }); await oldSave;
  assert.equal(f.saved.length, 0); assert.equal(f.hook.isDirty(), true);
  await f.hook.flush();
  assert.deepEqual(revisions, [null, null]); assert.equal(f.saved.length, 1);
});
