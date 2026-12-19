const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { EventEmitter } = require("node:events");
const { Readable } = require("node:stream");
const { createBackup, verifyBackup, restoreBackup } = require("../../scripts/lib/database-backup.cjs");
const key = "a".repeat(64);
const payload = Buffer.from("synthetic-private-archive-content");

async function fixture(t, { exit = 0, hang = false } = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "phase3-backup-tests-"));
  t.after(async () => {
    const absolute = path.resolve(directory);
    assert.ok(absolute.startsWith(path.resolve(os.tmpdir()) + path.sep));
    assert.ok(path.basename(absolute).startsWith("phase3-backup-tests-"));
    await fs.rm(absolute, { recursive: true, force: true });
  });
  const config = path.join(directory, "synthetic.mongodb-tools.yml"), output = path.join(directory, "backup.vbcbackup");
  await fs.writeFile(config, 'uri: "mongodb://synthetic:synthetic@127.0.0.1:9/application"', { mode: 0o600 });
  const calls = [];
  function spawn(binary, args, options) {
    calls.push({ binary, args, options });
    if (binary === "mongorestore") {
      const archive = args.find((argument) => argument.startsWith("--archive=")).slice(10);
      assert.deepEqual(require("node:fs").readFileSync(archive), payload, "only fully authenticated plaintext is handed to restore");
    }
    const child = new EventEmitter();
    child.stdout = hang ? new Readable({ read() {} }) : Readable.from([payload]);
    child.stderr = Readable.from(["synthetic-private-connection-detail"]);
    child.kill = () => { child.stdout.destroy(); };
    if (!hang) child.stdout.once("end", () => setImmediate(() => child.emit("close", exit)));
    return child;
  }
  return { config, output, directory, calls, options: { key, config, output, database: "application", writesPaused: true, spawn, timeoutMs: 500 } };
}

test("backups encrypt the archive, authenticate it, and keep secrets out of tool arguments", async (t) => {
  const f = await fixture(t); const metadata = await createBackup(f.options);
  const bytes = await fs.readFile(f.output);
  assert.equal(bytes.includes(payload), false); assert.equal(metadata.database, "application");
  assert.deepEqual(await verifyBackup({ input: f.output, key }), metadata);
  assert.equal(f.calls[0].binary, "mongodump");
  assert.deepEqual(f.calls[0].args, ["--config", f.config, "--db", "application", "--archive", "--gzip"]);
  assert.equal(f.calls[0].options.windowsHide, true);
  assert.equal(f.calls[0].options.env.BACKUP_ENCRYPTION_KEY, undefined);
  assert.doesNotMatch(JSON.stringify(f.calls[0].args), /mongodb:\/\/|synthetic-private/);
});

test("tampered and wrong-key archives cannot be verified or passed to mongorestore", async (t) => {
  const f = await fixture(t); await createBackup(f.options);
  await assert.rejects(() => verifyBackup({ input: f.output, key: "b".repeat(64) }), /authentication failed/);
  const bytes = await fs.readFile(f.output); bytes[bytes.length - 20] ^= 1; await fs.writeFile(f.output, bytes);
  const count = f.calls.length;
  await assert.rejects(() => restoreBackup({ ...f.options, input: f.output, apply: true }), /authentication failed/);
  assert.equal(f.calls.length, count);
});

test("restore defaults to dry-run in a fresh recovery namespace and never drops existing data", async (t) => {
  const f = await fixture(t); await createBackup(f.options);
  const result = await restoreBackup({ ...f.options, input: f.output });
  assert.equal(result.applied, false); assert.match(result.targetDatabase, /^recovery_\d+_[a-f\d]{32}$/);
  const args = f.calls[1].args;
  assert.ok(args.includes("--dryRun")); assert.equal(args.includes("--drop"), false);
  assert.ok(args.includes("--nsInclude=application.*")); assert.ok(args.includes("--nsTo=" + result.targetDatabase + ".*"));
  const archive = args.find((arg) => arg.startsWith("--archive=")).slice(10);
  await assert.rejects(() => fs.stat(archive), { code: "ENOENT" });
  const stringFlag = await restoreBackup({ ...f.options, input: f.output, apply: "false" });
  assert.equal(stringFlag.applied, false); assert.ok(f.calls.at(-1).args.includes("--dryRun"));
});

test("an explicitly applied restore still uses a new isolated database on each invocation", async (t) => {
  const f = await fixture(t); await createBackup(f.options);
  const a = await restoreBackup({ ...f.options, input: f.output, apply: true });
  const b = await restoreBackup({ ...f.options, input: f.output, apply: true });
  assert.equal(a.applied, true); assert.notEqual(a.targetDatabase, b.targetDatabase);
  assert.equal(f.calls[1].args.includes("--dryRun"), false);
  assert.equal(f.calls[1].args.includes("--drop"), false);
});

test("failed and timed-out dumps leave no completed or partial backup", async (t) => {
  for (const options of [{ exit: 1 }, { hang: true }]) {
    const f = await fixture(t, options);
    await assert.rejects(() => createBackup({ ...f.options, timeoutMs: 20 }), /Backup failed/);
    assert.deepEqual((await fs.readdir(f.directory)).filter((name) => name !== path.basename(f.config)), []);
  }
});

test("existing backups are never overwritten and unsafe source selections fail before starting a tool", async (t) => {
  const f = await fixture(t);
  await fs.writeFile(f.output, "keep");
  await assert.rejects(() => createBackup(f.options), /Backup failed/);
  assert.equal(await fs.readFile(f.output, "utf8"), "keep");
  const count = f.calls.length;
  for (const database of ["admin", "config", "local", "a.*", "../bad"]) await assert.rejects(() => createBackup({ ...f.options, database }));
  await assert.rejects(() => createBackup({ ...f.options, writesPaused: false }), /Pause all writers/);
  await assert.rejects(() => createBackup({ ...f.options, writesPaused: "false" }), /Pause all writers/);
  assert.equal(f.calls.length, count);
});
