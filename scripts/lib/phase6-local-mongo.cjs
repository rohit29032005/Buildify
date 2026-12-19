const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), os = require("node:os"), net = require("node:net");
const { spawn } = require("node:child_process"), { setTimeout: delay } = require("node:timers/promises");
const { PrismaClient } = require("@prisma/client");
const { applyIndexPlan } = require("./phase4-indexes.cjs");

async function availablePort() {
  const server = net.createServer(); await new Promise((resolve, reject) => server.listen(0, "127.0.0.1", resolve).once("error", reject));
  const port = server.address().port; await new Promise(resolve => server.close(resolve)); return port;
}
async function withLocalMongo(run) {
  assert.ok(process.env.MONGOD_TEST_PATH, "Set MONGOD_TEST_PATH to a verified local executable");
  const binary = fs.realpathSync(process.env.MONGOD_TEST_PATH), scratch = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-phase6-mongo-"));
  const data = path.join(scratch, "data"); fs.mkdirSync(data);
  const port = await availablePort(), database = "phase6_synthetic";
  const uri = `mongodb://127.0.0.1:${port}/${database}?replicaSet=phase6test&directConnection=true&serverSelectionTimeoutMS=1000`;
  const admin = new PrismaClient({ datasourceUrl: `mongodb://127.0.0.1:${port}/admin?directConnection=true&serverSelectionTimeoutMS=500` });
  const db = new PrismaClient({ datasourceUrl: uri }); let child;
  const systemEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(PATH|SYSTEMROOT|WINDIR|TEMP|TMP)$/i.test(key)));
  async function start(initial = false) {
    child = spawn(binary, ["--bind_ip", "127.0.0.1", "--port", String(port), "--replSet", "phase6test", "--dbpath", data, "--logpath", path.join(scratch, "mongod.log"), "--logappend", "--wiredTigerCacheSizeGB", "0.25", "--setParameter", "diagnosticDataCollectionEnabled=false"], { windowsHide: true, env: systemEnv, stdio: "ignore" });
    let error; child.once("error", value => { error = value; });
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) { if (error) throw error; if (child.exitCode !== null) throw Error("Temporary database exited"); try { if ((await admin.$runCommandRaw({ hello: 1 })).ok) break; } catch {} await delay(100); }
    if (initial) await admin.$runCommandRaw({ replSetInitiate: { _id: "phase6test", members: [{ _id: 0, host: `127.0.0.1:${port}` }] } });
    while (Date.now() < deadline) { try { if ((await admin.$runCommandRaw({ hello: 1 })).isWritablePrimary === true) return; } catch {} await delay(100); }
    throw Error("Temporary replica set startup timed out");
  }
  async function stop() {
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    try { await Promise.race([admin.$runCommandRaw({ shutdown: 1, force: true }), delay(2000)]); } catch {}
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await Promise.race([new Promise(resolve => child.exitCode !== null || child.signalCode !== null ? resolve() : child.once("exit", resolve)), delay(5000)]);
    if (child.exitCode === null && child.signalCode === null) { child.kill("SIGKILL"); throw Error("Temporary database did not stop; files retained"); }
  }
  try {
    await start(true);
    for (const [collection, key, name] of [["User", { email: 1 }, "User_email_key"], ["Account", { provider: 1, providerAccountId: 1 }, "Account_provider_providerAccountId_key"], ["TemplateFile", { playgroundId: 1 }, "TemplateFile_playgroundId_key"], ["StarMark", { userId: 1, playgroundId: 1 }, "StarMark_userId_playgroundId_key"]]) await db.$runCommandRaw({ createIndexes: collection, indexes: [{ key, name, unique: true }] });
    await applyIndexPlan(db);
    await run({ db, admin, uri, database, scratch, port, stop, start });
  } finally {
    await db.$disconnect(); await stop(); await admin.$disconnect();
    const resolved = fs.realpathSync(scratch), temporary = fs.realpathSync(os.tmpdir());
    assert.equal(path.dirname(resolved).toLowerCase(), temporary.toLowerCase()); assert.ok(path.basename(resolved).startsWith("vibecode-phase6-mongo-")); fs.rmSync(resolved, { recursive: true, force: true });
  }
}
module.exports = { withLocalMongo, availablePort };
