const assert = require("node:assert/strict");
const test = require("node:test");
const { createLoader, deferred, plain } = require("./helpers.cjs");
const { runtimeConfiguration } = require("../../lib/runtime-config.cjs");
const env = { DATABASE_URL: "mongodb://127.0.0.1:9/synthetic", AUTH_SECRET: "a".repeat(40), AUTH_URL: "https://synthetic.invalid", AUTH_GOOGLE_ID: "synthetic", AUTH_GOOGLE_SECRET: "synthetic", AUTH_GITHUB_ID: "synthetic", AUTH_GITHUB_SECRET: "synthetic" };

test("offline configuration checks return issue codes without echoing secret values", () => {
  assert.deepEqual(runtimeConfiguration(env).errors, []);
  const result = runtimeConfiguration({ ...env, AUTH_URL: "https://private-user:PRIVATE-PASSWORD@host.invalid/?secret=PRIVATE", AI_MAX_REQUESTS_PER_DAY: "unlimited", DATABASE_URL: "PRIVATE-DATABASE" });
  assert.ok(result.errors.includes("AUTH_ORIGIN_INVALID")); assert.ok(result.errors.includes("AI_MAX_REQUESTS_PER_DAY_INVALID"));
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE/);
  assert.ok(runtimeConfiguration({ ...env, AUTH_URL: "http://example.test" }).errors.length);
  assert.deepEqual(runtimeConfiguration({ ...env, AUTH_URL: "http://127.0.0.1:3000" }).errors, []);
  const inferred = runtimeConfiguration({ ...env, AUTH_URL: undefined, VERCEL: "1", VERCEL_PROJECT_PRODUCTION_URL: "synthetic.vercel.app" });
  assert.deepEqual(inferred.errors, []); assert.ok(inferred.warnings.includes("AUTH_ORIGIN_INFERRED_FROM_VERCEL"));
});

test("read-only validation refuses ambiguous database targets and credential-bearing web origins", () => {
  const { explicitDatabase, validationOrigin } = require("../../scripts/lib/phase6-validation.cjs");
  for (const database of ["admin", "LOCAL", "config", "../data", ""]) assert.throws(() => explicitDatabase("mongodb://127.0.0.1/" + database, database));
  assert.throws(() => explicitDatabase("mongodb://127.0.0.1/production", "staging"));
  assert.equal(explicitDatabase("mongodb://127.0.0.1/synthetic", "synthetic"), "mongodb://127.0.0.1/synthetic");
  for (const input of ["https://user:password@example.test", "https://example.test/private?key=value", "http://example.test"]) assert.throws(() => validationOrigin(input));
});

test("index preflight reports missing constraints without issuing a mutation", async () => {
  const commands = [];
  const report = await require("../../scripts/lib/phase6-validation.cjs").inspectIndexes({ $runCommandRaw: async command => { commands.push(command); return { cursor: { firstBatch: [] } }; } });
  assert.equal(report.passed, false); assert.equal(report.missingOrConflicting.length, 10);
  assert.ok(commands.every(command => command.listCollections === 1));
});

test("liveness stays independent of application credentials and the database", async () => {
  const response = createLoader()("app/api/health/live/route.ts").GET();
  assert.equal(response.status, 200); assert.deepEqual(await response.json(), { status: "ok" }); assert.equal(response.headers.get("cache-control"), "no-store");
});

test("readiness coalesces simultaneous probes and caches the answer", async () => {
  const gate = deferred(); let calls = 0;
  const probe = createLoader()("lib/readiness.ts").createReadinessProbe(async () => { calls++; await gate.promise; return true; });
  const pending = Array.from({ length: 30 }, () => probe()); await Promise.resolve(); assert.equal(calls, 1);
  gate.resolve(); assert.ok((await Promise.all(pending)).every(Boolean)); assert.equal(await probe(), true); assert.equal(calls, 1);
});

test("a timed-out readiness call cannot create overlapping driver requests, and late recovery works", async () => {
  let now = 0, calls = 0; const gate = deferred();
  class Clock extends Date { static now() { return now; } }
  const probe = createLoader({}, {}, { Date: Clock })("lib/readiness.ts").createReadinessProbe(async () => { calls++; await gate.promise; return true; }, 5, 10);
  assert.equal(await probe(), false); now = 100;
  assert.ok((await Promise.all(Array.from({ length: 50 }, () => probe()))).every(value => !value)); assert.equal(calls, 1);
  gate.resolve(); await new Promise(resolve => setTimeout(resolve, 0)); assert.equal(await probe(), true);
});

test("readiness failures are retryable after the cache window", async () => {
  let now = 0, healthy = false;
  class Clock extends Date { static now() { return now; } }
  const probe = createLoader({}, {}, { Date: Clock })("lib/readiness.ts").createReadinessProbe(async () => { if (!healthy) throw Error("PRIVATE-CONNECTION"); return true; });
  assert.equal(await probe(), false); healthy = true; assert.equal(await probe(), false); now = 5001; assert.equal(await probe(), true);
});

test("public readiness only returns a coarse status and skips database work for invalid configuration", async () => {
  let queries = 0;
  const load = createLoader({ "@/lib/db": { db: { $runCommandRaw: async () => { queries++; throw Error("PRIVATE-URI"); } } }, "@/lib/runtime-config.cjs": { runtimeConfiguration: () => ({ errors: ["PRIVATE-SETTING"], warnings: [] }) } });
  const result = await load("app/api/health/ready/route.ts").GET();
  assert.equal(result.status, 503); assert.deepEqual(await result.json(), { status: "not_ready" }); assert.equal(queries, 0); assert.equal(result.headers.get("retry-after"), "5");
});

test("health exceptions are exact and do not open adjacent protected routes", async () => {
  let authCalls = 0;
  const middleware = createLoader({ "next-auth": { default: () => ({ auth: callback => req => { authCalls++; return callback(req); } }) }, "next/server": { NextResponse: { next: () => null } }, "./auth.config": { default: {} } })("middleware.ts").default;
  for (const route of ["/api/health/live", "/api/health/ready"]) assert.equal(await middleware({ nextUrl: new URL("https://synthetic.invalid" + route) }), null);
  assert.equal(authCalls, 0);
  for (const route of ["/api/health/live-private", "/api/health/ready/secret", "/api/health"]) assert.equal((await middleware({ nextUrl: new URL("https://synthetic.invalid" + route) })).status, 401);
});

test("telemetry drops unrecognized fields, raw route values and exception details", () => {
  const lines = []; const load = createLoader({}, {}, { console: { info: value => lines.push(value) } });
  const { recordEvent } = load("lib/telemetry.ts");
  recordEvent("save_failed", { component: "mongodb://PRIVATE", method: "GET?PRIVATE", durationMs: Infinity, error: "PRIVATE-KEY", headers: { Authorization: "PRIVATE-TOKEN" } });
  load("instrumentation.ts").onRequestError(Error("PRIVATE-MESSAGE"), { path: "/project/PRIVATE?token=PRIVATE", method: "POST", headers: { cookie: "PRIVATE" } }, { routePath: "/unknown/PRIVATE" });
  assert.equal(lines.length, 2); assert.doesNotMatch(lines.join(""), /PRIVATE|Authorization|cookie|headers/);
  assert.equal(JSON.parse(lines[0]).component, "other"); assert.equal(JSON.parse(lines[1]).event, "request_error");
});

test("telemetry has a fixed bounded volume and logging failure cannot break requests", () => {
  const lines = []; const { recordEvent } = createLoader({}, {}, { console: { info: value => lines.push(value) } })("lib/telemetry.ts");
  for (let i = 0; i < 100; i++) recordEvent("request_error", { component: "server" });
  assert.equal(lines.length, 30);
  const broken = createLoader({}, {}, { console: { info() { throw Error("Disk unavailable"); } } })("lib/telemetry.ts");
  assert.doesNotThrow(() => broken.recordEvent("save_failed"));
});

test("Monaco shortcut registration owns a disposable action and preserves ordinary Tab indentation", () => {
  const effects = [], triggers = []; let disposed = 0;
  const React = { useRef: value => ({ current: value }), useCallback: callback => callback, useEffect: callback => effects.push(callback) };
  const load = createLoader({ react: React, "@monaco-editor/react": { default: "MonacoBoundary" }, "../lib/editor-config": { configureMonaco() {}, defaultEditorOptions: {}, getEditorLanguage: () => "javascript" } });
  const Component = load("modules/playground/components/playground-editor.tsx").PlaygroundEditor;
  const rendered = Component({ activeFile: undefined, content: "synthetic", onContentChange() {}, suggestion: null, suggestionLoading: false, suggestionPosition: null, onAcceptSuggestion() {}, onRejectSuggestion() {}, onTriggerSuggestion() {} });
  const boundary = rendered.props.children.find(child => child?.type === "MonacoBoundary");
  let action;
  const editor = { updateOptions() {}, addCommand: () => "command-id-is-a-string", addAction(value) { action = value; return { dispose() { disposed++; } }; }, onDidChangeCursorPosition() {}, onDidChangeModelContent() {}, trigger(...args) { triggers.push(args); } };
  boundary.props.onMount(editor, { KeyMod: { CtrlCmd: 1 }, KeyCode: { Tab: 2, Space: 3, Escape: 4 } });
  action.run(); assert.deepEqual(triggers.at(-1), ["keyboard", "tab", null]);
  const cleanups = effects.map(effect => effect()); cleanups.forEach(cleanup => cleanup?.()); assert.equal(disposed, 1);
});

test("legacy autocomplete acceptance invokes the edit callback and clears its suggestion", () => {
  let state = { suggestion: "1: const value = 1;", position: { line: 1, column: 1 }, decoration: [], isEnabled: true, isLoading: false };
  const React = { useState: () => [state, update => { state = update(state); }], useCallback: callback => callback };
  const hook = createLoader({ react: React })("modules/playground/hooks/useAISuggestion.tsx").useAISuggestions();
  const changes = []; const editor = { executeEdits: (_name, edits) => changes.push(plain(edits)), deltaDecorations() {} };
  hook.acceptSuggestion(editor, { Range: class { constructor(...args) { this.values = args; } } });
  assert.equal(changes[0][0].text, "const value = 1;"); assert.equal(state.suggestion, null); assert.deepEqual(plain(state.decoration), []);
});
