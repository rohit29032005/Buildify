// Opt-in integration test. Never reads DATABASE_URL or loads dotenv.
// Supply a separately verified local mongod binary in MONGOD_TEST_PATH.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { spawn } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const { setTimeout: delay } = require("node:timers/promises");
const { PrismaClient } = require("@prisma/client");
const { createLoader } = require("../tests/security/helpers.cjs");
const { indexes, applyIndexPlan } = require("./lib/phase4-indexes.cjs");
const tree = { folderName: "Root", items: [{ filename: "index", fileExtension: "js", content: "synthetic" }] };
let checks = 0;

async function main() {
  assert.ok(process.env.MONGOD_TEST_PATH, "Set MONGOD_TEST_PATH to a verified local MongoDB executable");
  const executable = fs.realpathSync(process.env.MONGOD_TEST_PATH);
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-phase4-mongo-"));
  const data = path.join(scratch, "data"); fs.mkdirSync(data);
  const listener = net.createServer();
  await new Promise((resolve, reject) => listener.listen(0, "127.0.0.1", resolve).once("error", reject));
  const port = listener.address().port; await new Promise((resolve) => listener.close(resolve));
  const systemEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(PATH|SYSTEMROOT|WINDIR|TEMP|TMP)$/i.test(key)));
  const child = spawn(executable, ["--bind_ip", "127.0.0.1", "--port", String(port), "--replSet", "phase4test", "--dbpath", data, "--logpath", path.join(scratch, "mongod.log"), "--wiredTigerCacheSizeGB", "0.25", "--setParameter", "diagnosticDataCollectionEnabled=false"], { windowsHide: true, env: systemEnv, stdio: "ignore" });
  let childError; child.on("error", (error) => { childError = error; });
  const admin = new PrismaClient({ datasourceUrl: `mongodb://127.0.0.1:${port}/admin?directConnection=true&serverSelectionTimeoutMS=500` });
  const db = new PrismaClient({ datasourceUrl: `mongodb://127.0.0.1:${port}/phase4_synthetic?replicaSet=phase4test&directConnection=true&serverSelectionTimeoutMS=1000` });
  const until = async (work) => {
    const deadline = Date.now() + 30000; let last;
    while (Date.now() < deadline) {
      if (childError) throw childError;
      if (child.exitCode !== null) throw Error("Disposable mongod exited unexpectedly");
      try { if (await work()) return; } catch (error) { last = error; }
      await delay(100);
    }
    throw last ?? Error("Disposable database startup timed out");
  };
  try {
    await until(async () => !!(await admin.$runCommandRaw({ hello: 1 })).ok);
    await admin.$runCommandRaw({ replSetInitiate: { _id: "phase4test", members: [{ _id: 0, host: `127.0.0.1:${port}` }] } });
    await until(async () => (await admin.$runCommandRaw({ hello: 1 })).isWritablePrimary === true);
    // Required legacy constraints are installed only in this disposable database.
    for (const [collection, key, name] of [["User", { email: 1 }, "User_email_key"], ["TemplateFile", { playgroundId: 1 }, "TemplateFile_playgroundId_key"], ["StarMark", { userId: 1, playgroundId: 1 }, "StarMark_userId_playgroundId_key"]]) {
      await db.$runCommandRaw({ createIndexes: collection, indexes: [{ key, name, unique: true }] });
    }
    await db.$runCommandRaw({ createIndexes: "UsageBucket", indexes: [{ name: "UsageBucket_expiry", key: { expiresAt: 1 } }] });
    await applyIndexPlan(db); await applyIndexPlan(db);
    for (const plan of indexes) {
      const actual = (await db.$runCommandRaw({ listIndexes: plan.collection, cursor: {} })).cursor.firstBatch.find((index) => index.name === plan.index.name);
      assert.ok(actual);
      if (plan.index.expireAfterSeconds === 0) assert.equal(actual.expireAfterSeconds, 0);
    }
    checks++; // real create, TTL conversion and repeat application
    for (const id of ["alice", "bob", "charlie"]) {
      await db.user.create({ data: { id, name: id, email: id + "@synthetic.invalid" } });
      await db.playground.create({ data: { id: "project-" + id, title: id, userId: id, templateFiles: { create: { content: JSON.stringify(tree), revision: null } } } });
    }
    let actor = "alice";
    const load = (env = {}) => createLoader({ "@/lib/db": { db }, "@/modules/auth/actions": { currentUser: async () => ({ id: actor, name: actor, image: null }) }, "next/cache": { revalidatePath() {} } }, env);
    const reset = async () => { await db.aiGeneration.deleteMany(); await db.resourceLease.deleteMany(); await db.usageBucket.deleteMany(); };
    const result = { summary: "Synthetic", changes: [{ path: "index.js", content: "updated" }] };
    const admitWith = (budget, user = "alice", prompt = randomUUID(), id) => budget.admitAiGeneration(user, "project-" + user, "synthetic-model", prompt, [{ path: "index.js", content: "synthetic" }], id);
    let budget = load()("lib/ai-budget.ts");
    const nonce = randomUUID();
    const simultaneous = await Promise.allSettled([admitWith(budget, "alice", "same", nonce), admitWith(budget, "alice", "same", nonce)]);
    assert.equal(simultaneous.filter((value) => value.status === "fulfilled").length, 1);
    assert.equal(simultaneous.find((value) => value.status === "rejected").reason.code, "IN_PROGRESS");
    const first = simultaneous.find((value) => value.status === "fulfilled").value;
    assert.ok((await db.usageBucket.findMany()).every((row) => row.count === 1)); checks++;
    await budget.completeAiGeneration(first.ticket, result); await budget.releaseAiGeneration(first.ticket);
    const before = await db.usageBucket.findMany({ orderBy: { id: "asc" } });
    assert.deepEqual(JSON.parse(JSON.stringify((await admitWith(budget, "alice", "same", nonce)).cached)), result);
    assert.deepEqual(await db.usageBucket.findMany({ orderBy: { id: "asc" } }), before); checks++;
    await reset(); budget = load({ AI_MAX_CONCURRENT_REQUESTS: "1" })("lib/ai-budget.ts");
    const owner = await admitWith(budget);
    await assert.rejects(() => admitWith(budget, "bob"), (error) => error.code === "BUSY");
    await budget.releaseAiGeneration(owner.ticket); assert.ok((await admitWith(budget, "bob")).ticket); checks++;
    await reset(); budget = load({ AI_MAX_REQUESTS_PER_DAY: "1" })("lib/ai-budget.ts");
    const global = await Promise.allSettled([admitWith(budget), admitWith(budget, "bob")]);
    assert.equal(global.filter((value) => value.status === "fulfilled").length, 1);
    assert.equal(await db.aiGeneration.count(), 1); assert.ok((await db.usageBucket.findMany()).every((row) => row.count === 1)); checks++;
    await reset(); budget = load()("lib/ai-budget.ts");
    const old = await admitWith(budget, "alice", "replace", nonce);
    await db.resourceLease.updateMany({ data: { expiresAt: new Date(0) } });
    await db.aiGeneration.updateMany({ data: { leaseUntil: new Date(0) } });
    const fresh = await admitWith(budget, "alice", "replace", nonce);
    await budget.completeAiGeneration(old.ticket, result); await budget.releaseAiGeneration(old.ticket);
    assert.equal((await db.aiGeneration.findUnique({ where: { id: fresh.ticket.id } })).status, "pending");
    assert.equal((await db.resourceLease.findUnique({ where: { id: fresh.ticket.userLease } })).token, fresh.ticket.token); checks++;
    await reset(); const dashboard = load({ MAX_PROJECTS_PER_USER: "2" })("modules/dashboard/actions/index.ts");
    const ids = [randomUUID(), randomUUID()];
    const created = await Promise.all(ids.map((requestId) => dashboard.createPlayground({ title: "Synthetic", template: "REACT", requestId })));
    assert.equal(created.filter((row) => row.id).length, 1);
    assert.equal(await db.playground.count({ where: { userId: "alice" } }), 2);
    const winner = created.findIndex((row) => row.id);
    assert.equal((await dashboard.createPlayground({ title: "Synthetic", template: "REACT", requestId: ids[winner] })).id, ids[winner]); checks++;
    await db.user.update({ where: { id: "alice" }, data: { disabled: true } });
    await assert.rejects(() => dashboard.createPlayground({ title: "Disabled", template: "REACT", requestId: randomUUID() }), /could not be created/);
    await db.user.update({ where: { id: "alice" }, data: { disabled: false } }); checks++;
    const saves = load()("modules/playground/actions/index.ts");
    const saved = await Promise.all([saves.SaveUpdatedCode("project-alice", tree, null), saves.SaveUpdatedCode("project-alice", tree, null)]);
    assert.equal(saved.filter((value) => value.success).length, 1);
    assert.equal(saved.find((value) => !value.success).code, "CONFLICT"); checks++;
    const tied = new Date("2026-01-01T00:00:00.000Z");
    await db.playground.createMany({ data: Array.from({ length: 130 }, (_, i) => ({ id: "page-" + String(i).padStart(3, "0"), userId: i < 30 ? "alice" : "bob", title: "Synthetic", createdAt: tied })) });
    const pages = load()("modules/dashboard/actions/index.ts"); let cursor; const seen = [];
    do {
      const page = await pages.getPlaygroundPage(cursor);
      assert.ok(page.items.length <= 25);
      for (const row of page.items) { assert.equal(row.userId, "alice"); assert.equal("templateFiles" in row, false); seen.push(row.id); }
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    assert.equal(seen.length, 32); assert.equal(new Set(seen).size, 32); checks++;
    const explained = await db.$runCommandRaw({ explain: { find: "Playground", filter: { userId: "alice" }, sort: { createdAt: -1, _id: -1 }, limit: 26 }, verbosity: "executionStats" });
    assert.match(JSON.stringify(explained.queryPlanner.winningPlan), /Playground_owner_created_id/);
    assert.ok(explained.executionStats.totalDocsExamined <= 26); checks++;
    // Verify the new relation participates in Prisma's existing cascades.
    await reset(); budget = load()("lib/ai-budget.ts"); await admitWith(budget);
    await db.playground.delete({ where: { id: "project-alice", userId: "alice" } });
    assert.equal(await db.aiGeneration.count({ where: { playgroundId: "project-alice" } }), 0);
    assert.equal(await db.templateFile.count({ where: { playgroundId: "project-alice" } }), 0); checks++;
    if (process.argv.includes("--phase5")) checks += await require("./lib/phase5-mongo-checks.cjs")(db);
    const version = (await admin.$runCommandRaw({ buildInfo: 1 })).version;
    console.log(JSON.stringify({ checks, mongodb: version, query: { returned: explained.executionStats.nReturned, documentsExamined: explained.executionStats.totalDocsExamined, keysExamined: explained.executionStats.totalKeysExamined }, scope: "disposable loopback replica set; synthetic data only" }));
  } finally {
    await db.$disconnect();
    try { await Promise.race([admin.$runCommandRaw({ shutdown: 1, force: true }), delay(2000)]); } catch { /* shutdown closes its own socket */ }
    await admin.$disconnect();
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await Promise.race([new Promise((resolve) => child.exitCode !== null || child.signalCode !== null ? resolve() : child.once("exit", resolve)), delay(5000)]);
    if (child.exitCode === null && child.signalCode === null) { child.kill("SIGKILL"); throw Error("Disposable database did not stop; temporary files retained"); }
    const resolved = fs.realpathSync(scratch), temporaryRoot = fs.realpathSync(os.tmpdir());
    assert.equal(path.dirname(resolved).toLowerCase(), temporaryRoot.toLowerCase());
    assert.ok(path.basename(resolved).startsWith("vibecode-phase4-mongo-"));
    fs.rmSync(resolved, { recursive: true, force: true });
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
