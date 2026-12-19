// Full production-build validation on loopback with a disposable replica set.
// Never loads dotenv into this harness or reads the application's DATABASE_URL.
const assert = require("node:assert/strict"), fs = require("node:fs/promises"), path = require("node:path"), crypto = require("node:crypto");
const { spawn } = require("node:child_process"), { setTimeout: delay } = require("node:timers/promises"), { performance } = require("node:perf_hooks");
const { PrismaClient } = require("@prisma/client");
const { withLocalMongo, availablePort } = require("./lib/phase6-local-mongo.cjs");
const { inspectIndexes, anonymousSmoke } = require("./lib/phase6-validation.cjs");
const { createBackup, verifyBackup, restoreBackup } = require("./lib/database-backup.cjs");
const root = path.resolve(__dirname, ".."), secret = "phase6-synthetic-secret-not-a-production-secret";
const tree = content => ({ folderName: "Root", items: [{ filename: "index", fileExtension: "js", content }] });
const systemEnv = () => Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(PATH|SYSTEMROOT|WINDIR|TEMP|TMP)$/i.test(key)));
let checks = 0;
const check = (value, label) => { assert.ok(value, label); checks++; };

async function main() {
  if (process.argv.slice(2).some(arg => arg !== "--browser")) throw Error("Use phase6-integration.cjs [--browser]; database URLs are never accepted.");
  await fs.mkdir(path.join(root, "validation-results"), { recursive: true });
  await fs.writeFile(path.join(root, "validation-results/phase6-integration.json"), JSON.stringify({ passed: false, status: "running", scope: "synthetic loopback only" }));
  const started = performance.now(), metrics = []; let nativeBrowser;
  const manifest = JSON.parse(await fs.readFile(path.join(root, ".next/server/server-reference-manifest.json"), "utf8"));
  const actions = new Map(Object.entries(manifest.node).map(([id, meta]) => [meta.exportedName, id]));
  const { encode } = await import("next-auth/jwt");
  const token = async (id, version = 0) => "authjs.session-token=" + await encode({ secret, salt: "authjs.session-token", maxAge: 3600, token: { sub: id, role: "USER", sessionVersion: version } });
  await withLocalMongo(async mongo => {
    const { db, uri, database, scratch } = mongo;
    for (const id of ["alice", "bob", ...Array.from({ length: 10 }, (_, i) => "load-" + i)]) {
      await db.user.create({ data: { id, email: id + "@synthetic.invalid", name: id } });
      await db.playground.create({ data: { id: "project-" + id, userId: id, title: id + " private project", templateFiles: { create: { content: JSON.stringify(tree(id + " synthetic code")), revision: null } } } });
    }
    await db.account.create({ data: { userId: "alice", type: "oauth", provider: "github", providerAccountId: "synthetic-alice", accessToken: "SYNTHETIC-PRIVATE-CREDENTIAL" } });
    check((await inspectIndexes(db)).passed, "read-only index inspection");
    const port = await availablePort(), origin = `http://127.0.0.1:${port}`;
    let server, serverError, logs = "";
    const request = (pathname, options = {}) => fetch(origin + pathname, { redirect: "manual", signal: AbortSignal.timeout(20000), ...options });
    async function startServer() {
      serverError = null;
      server = spawn(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "start", "--hostname", "127.0.0.1", "--port", String(port)], { cwd: root, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], env: {
        ...systemEnv(), PATH: path.dirname(process.execPath) + path.delimiter + (process.env.PATH ?? ""), NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1",
        DATABASE_URL: uri, AUTH_SECRET: secret, NEXTAUTH_SECRET: secret, AUTH_URL: origin, NEXTAUTH_URL: origin,
        AUTH_GOOGLE_ID: "synthetic-google", AUTH_GOOGLE_SECRET: "synthetic-google-secret", AUTH_GITHUB_ID: "synthetic-github", AUTH_GITHUB_SECRET: "synthetic-github-secret",
        AI_GENERATION_ENABLED: "false", NVIDIA_API_KEY: "", NVIDIA_MODEL: "", CEREBRAS_API_KEY: "", GROQ_API_KEY: "", SITE_OPERATOR_NAME: "Synthetic test operator", SITE_CONTACT_EMAIL: "test@synthetic.invalid",
      } });
      server.once("error", error => { serverError = error; });
      for (const stream of [server.stdout, server.stderr]) stream.on("data", bytes => { logs = (logs + bytes).slice(-15000); });
      const deadline = Date.now() + 30000;
      while (Date.now() < deadline) {
        if (serverError || server.exitCode !== null) throw Error("Synthetic production server failed to start");
        try { if ((await request("/api/health/live")).status === 200) return; } catch {}
        await delay(100);
      }
      throw Error("Synthetic production server startup timed out");
    }
    async function stopServer() {
      if (!server || server.exitCode !== null || server.signalCode !== null) return;
      server.kill(); await Promise.race([new Promise(resolve => server.once("exit", resolve)), delay(5000)]);
      if (server.exitCode === null && server.signalCode === null) { server.kill("SIGKILL"); throw Error("Synthetic production server did not stop"); }
    }
    async function action(name, args, cookie, extraHeaders = {}) {
      const id = actions.get(name); assert.ok(id, "Missing compiled action: " + name);
      const pathname = name === "SaveUpdatedCode" || name === "getPlaygroundById" ? "/playground/project-alice" : name === "deleteMyAccount" || name === "revokeAllSessions" ? "/settings" : "/dashboard";
      const response = await request(pathname, { method: "POST", headers: { "Next-Action": id, "Content-Type": "text/plain;charset=UTF-8", Origin: origin, Cookie: cookie, ...extraHeaders }, body: JSON.stringify(args) });
      const text = await response.text(); const records = new Map();
      for (const line of text.split("\n")) {
        const matched = /^[\da-f]+:(.*)$/.exec(line);
        if (matched && (/^[{[]/.test(matched[1]) || matched[1] === "null")) { try { records.set(matched[0].slice(0, matched[0].indexOf(":")), JSON.parse(matched[1])); } catch {} }
      }
      // Follow the action result reference. Revalidation also streams page
      // objects with IDs; treating the last such object as the result is wrong.
      const value = records.get("0")?.a;
      const reference = typeof value === "string" && /^\$@?([\da-f]+)$/.exec(value);
      const result = reference ? records.get(reference[1]) : value;
      return { status: response.status, result, failed: response.status >= 400 || /^[\da-f]+:E/m.test(text) };
    }
    try {
      await startServer(); const smoke = await anonymousSmoke(origin); if (!smoke.passed) console.error(JSON.stringify(smoke)); check(smoke.passed, "production anonymous HTTP smoke");
      let alice = await token("alice"); const bob = await token("bob");
      const dashboard = await request("/dashboard", { headers: { Cookie: alice } }); const html = await dashboard.text();
      check(dashboard.status === 200 && html.includes("alice private project") && !html.includes("bob private project"), "rendered owner dashboard isolation");
      const own = await action("getPlaygroundById", ["project-alice"], alice);
      check(own.result?.templateFiles?.[0]?.content.includes("alice synthetic code"), "real compiled owner load");
      const foreign = await action("getPlaygroundById", ["project-bob"], alice);
      check(!foreign.result, "compiled action denies a foreign project");
      const races = await Promise.all(["first", "second"].map(content => action("SaveUpdatedCode", ["project-alice", tree(content), null], alice)));
      check(races.filter(value => value.result?.success).length === 1 && races.some(value => value.result?.code === "CONFLICT"), "real HTTP concurrent saves have one winner");
      let saved = await db.templateFile.findUnique({ where: { playgroundId: "project-alice" } }); const revision = saved.revision;
      const foreignSave = await action("SaveUpdatedCode", ["project-bob", tree("intrusion"), null], alice);
      check(foreignSave.result?.code === "NOT_FOUND" && (await db.templateFile.findUnique({ where: { playgroundId: "project-bob" } })).revision === null, "foreign save cannot mutate another user");
      const invalid = await action("SaveUpdatedCode", ["project-alice", { folderName: "Root", items: [{ filename: "../escape", fileExtension: "js", content: "bad" }] }, revision], alice);
      check(invalid.result?.code === "INVALID_INPUT", "compiled input validation");
      const crossSite = await action("SaveUpdatedCode", ["project-alice", tree("cross-site"), revision], alice, { Origin: "https://attacker.invalid" });
      check(crossSite.failed && (await db.templateFile.findUnique({ where: { playgroundId: "project-alice" } })).revision === revision, "Server Action origin checks reject cross-site writes");
      const requestId = crypto.randomUUID(), details = { title: "Idempotent synthetic", template: "REACT", requestId };
      const made = await action("createPlayground", [details], alice), retried = await action("createPlayground", [details], alice);
      check(made.result?.id === requestId && retried.result?.id === requestId && await db.playground.count({ where: { id: requestId } }) === 1, "compiled creation retries are idempotent");
      const duplicateId = crypto.randomUUID(); const duplicated = await action("duplicateProjectById", ["project-alice", duplicateId], alice);
      check(duplicated.result?.id === duplicateId && (await db.templateFile.findUnique({ where: { playgroundId: duplicateId } })).content === saved.content, "duplication preserves saved files");
      const star = await action("toggleStarMarked", ["project-alice", true], alice);
      check(star.result?.success && await db.starMark.count({ where: { userId: "alice", playgroundId: "project-alice" } }) === 1, "favourites through production actions");
      const exportResponse = await request("/api/account/export", { headers: { Cookie: alice } }); const exported = await exportResponse.text();
      check(exportResponse.status === 200 && exported.includes('"type":"complete"') && !/bob|SYNTHETIC-PRIVATE-CREDENTIAL|accessToken/.test(exported), "real private export excludes other users and credentials");
      await stopServer(); await startServer();
      const afterRestart = await action("getPlaygroundById", ["project-alice"], alice);
      check(afterRestart.result?.templateFiles?.[0]?.revision === revision, "acknowledged saves survive a production-server restart");
      await mongo.stop();
      await delay(5100);
      check((await request("/api/health/live")).status === 200 && (await request("/api/health/ready")).status === 503, "dependency outage separates liveness from readiness");
      const outageSave = await action("SaveUpdatedCode", ["project-alice", tree("offline edit"), revision], alice);
      check(!outageSave.result?.success, "database outage never acknowledges a save");
      await mongo.start(); await delay(5100);
      check((await request("/api/health/ready")).status === 200, "readiness recovers after the database returns");
      const recovered = await action("SaveUpdatedCode", ["project-alice", tree("recovered edit"), revision], alice);
      check(recovered.result?.success, "saving resumes after outage without losing acknowledged revision");
      const loadCookies = await Promise.all(Array.from({ length: 10 }, (_, i) => token("load-" + i)));
      for (const concurrency of [1, 10]) {
        const samples = await Promise.all(Array.from({ length: concurrency }, async (_, i) => {
          const at = performance.now(), page = await action("getPlaygroundPage", [], loadCookies[i]);
          assert.ok(page.result?.items?.length === 1 && page.result.items.every(item => item.userId === "load-" + i));
          return performance.now() - at;
        }));
        samples.sort((a, b) => a - b); metrics.push({ kind: "synthetic_loopback", concurrency, requests: samples.length, p50Ms: Math.round(samples[Math.ceil(samples.length * 0.5) - 1]), p95Ms: Math.round(samples[Math.ceil(samples.length * 0.95) - 1]) });
        check(true, "small synthetic authenticated concurrency check");
      }
      if (process.argv.includes("--browser")) {
        const packageJson = JSON.stringify({ name: "phase6-synthetic-ui", version: "1.0.0", scripts: { start: "node server.js" } });
        const browserTree = { folderName: "Root", items: [{ filename: "package", fileExtension: "json", content: packageJson }, { filename: "server", fileExtension: "js", content: "require('node:http').createServer((req,res)=>res.end('phase6 synthetic preview')).listen(3000,'0.0.0.0');" }] };
        await db.playground.create({ data: { id: "project-native-ui", userId: "alice", title: "Synthetic browser validation", templateFiles: { create: { content: JSON.stringify(browserTree), revision: null } } } });
        nativeBrowser = await require("./lib/phase6-native-ui.cjs")(origin, alice);
        console.log(JSON.stringify({ nativeBrowser }));
        check(nativeBrowser.status === "passed", "actual Monaco, preview, pause and navigation preserve the production workflow");
      }
      // With no writers active, exercise the actual dump/encryption/restore path.
      assert.ok(process.env.MONGODB_TEST_TOOLS_PATH, "Set MONGODB_TEST_TOOLS_PATH to verified MongoDB Tools binaries");
      const tools = await fs.realpath(process.env.MONGODB_TEST_TOOLS_PATH);
      const config = path.join(scratch, "synthetic.mongodb-tools.yml"), archive = path.join(scratch, "synthetic.vbcbackup"), key = crypto.randomBytes(32).toString("hex");
      await fs.writeFile(config, 'uri: "mongodb://127.0.0.1:' + mongo.port + '/?directConnection=true&serverSelectionTimeoutMS=1000"\n', { mode: 0o600 });
      const toolSpawn = (binary, args, options) => { assert.ok(["mongodump", "mongorestore"].includes(binary)); return spawn(path.join(tools, binary + (process.platform === "win32" ? ".exe" : "")), args, { ...options, env: systemEnv(), windowsHide: true }); };
      const backupAt = performance.now();
      await createBackup({ config, database, output: archive, key, writesPaused: true, spawn: toolSpawn, timeoutMs: 30000 });
      check((await verifyBackup({ input: archive, key })).database === database, "actual MongoDB encrypted backup verifies");
      const restored = await restoreBackup({ config, input: archive, key, apply: true, spawn: toolSpawn, timeoutMs: 30000 });
      check(restored.applied && restored.targetDatabase.startsWith("recovery_"), "actual restore targets a fresh recovery namespace");
      const restoredClient = new PrismaClient({ datasourceUrl: uri.replace("/" + database + "?", "/" + restored.targetDatabase + "?") });
      try {
        const restoredFile = await restoredClient.templateFile.findUnique({ where: { playgroundId: "project-alice" } });
        check(await restoredClient.user.count() === 12 && restoredFile.content === (await db.templateFile.findUnique({ where: { playgroundId: "project-alice" } })).content, "restored account and saved-code contents match");
        check((await inspectIndexes(restoredClient)).passed, "restored unique/relation/TTL indexes match");
      } finally { await restoredClient.$disconnect(); }
      metrics.push({ kind: "synthetic_local_backup_and_restore", durationMs: Math.round(performance.now() - backupAt) });
      check((await action("revokeAllSessions", [], alice)).result?.success, "real all-device revocation action");
      check((await request("/api/account/export", { headers: { Cookie: alice } })).status === 401, "revoked encrypted cookie is rejected against the database");
      alice = await token("alice", 1);
      const bobBefore = await db.playground.count({ where: { userId: "bob" } });
      check((await action("deleteMyAccount", ["not confirmed"], alice)).result?.success === false, "account deletion requires confirmation");
      check((await action("deleteMyAccount", ["DELETE"], alice)).result?.success, "actual production action deletes the test account");
      check(await db.user.count({ where: { id: "alice" } }) === 0 && await db.playground.count({ where: { userId: "bob" } }) === bobBefore, "production deletion cascade preserves another account");
      check((await request("/api/template/project-alice", { headers: { Cookie: alice } })).status === 401 && (await request("/api/template/project-bob", { headers: { Cookie: bob } })).status === 200, "deleted sessions fail while another user's workflow remains usable");
      check(!logs.includes("SYNTHETIC-PRIVATE-CREDENTIAL"), "operational logs exclude seeded credentials");
      const report = { passed: true, scope: "production build on loopback; synthetic disposable MongoDB only; no real OAuth or paid AI", checks, node: process.version, mongodb: (await mongo.admin.$runCommandRaw({ buildInfo: 1 })).version, metrics, ...(nativeBrowser ? { nativeBrowser } : {}), durationMs: Math.round(performance.now() - started) };
      await fs.mkdir(path.join(root, "validation-results"), { recursive: true }); await fs.writeFile(path.join(root, "validation-results/phase6-integration.json"), JSON.stringify(report, null, 2));
      console.log(JSON.stringify(report));
    } finally { await stopServer(); }
  });
}
main().catch(async error => {
  await fs.mkdir(path.join(root, "validation-results"), { recursive: true });
  await fs.writeFile(path.join(root, "validation-results/phase6-integration.json"), JSON.stringify({ passed: false, status: "failed", checksCompleted: checks, scope: "synthetic loopback only; no production changes" }, null, 2));
  console.error("Isolated production integration failed: " + error.message); process.exitCode = 1;
});
