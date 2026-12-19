const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { spawn: spawnProcess } = require("node:child_process");
const { pipeline, finished: streamFinished } = require("node:stream/promises");
const { Writable } = require("node:stream");

const MAGIC = Buffer.from("VBCBKP01");
const validDatabase = (name) => typeof name === "string" && /^[a-zA-Z0-9_-]{1,63}$/.test(name) && !["admin", "local", "config"].includes(name.toLowerCase());
function encryptionKey(value) {
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/i.test(value)) throw new Error("BACKUP_ENCRYPTION_KEY must be a separate 32-byte hexadecimal key.");
  return Buffer.from(value, "hex");
}
async function configFile(file) {
  if (!file || !path.isAbsolute(file) || !(await fsp.stat(file)).isFile()) throw new Error("An absolute path to a private MongoDB Tools YAML config is required.");
  return file;
}
function tool(binary, args, options) {
  const env = { ...process.env };
  delete env.BACKUP_ENCRYPTION_KEY;
  const child = (options.spawn ?? spawnProcess)(binary, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"], env });
  // Tool diagnostics can include credentials or records. Do not forward them.
  child.stderr.resume();
  const finished = new Promise((resolve, reject) => {
    child.once("error", () => reject(new Error("The MongoDB database tool could not be started.")));
    child.once("close", (code) => code === 0 ? resolve() : reject(new Error("The MongoDB database tool failed. No successful result was recorded.")));
  });
  return { child, finished };
}
function boundedTool(binary, args, options, run) {
  const { child, finished } = tool(binary, args, options);
  const controller = new AbortController();
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => { controller.abort(); child.kill(); reject(new Error("Timed out.")); }, options.timeoutMs ?? 15 * 60_000);
  });
  return Promise.race([Promise.all([finished, run(child, controller.signal)]), deadline]).catch(() => {
    controller.abort(); child.kill();
    throw new Error("The database operation failed or timed out. The result must not be used as a completed backup or restore.");
  }).finally(() => clearTimeout(timer));
}

async function createBackup(options) {
  const key = encryptionKey(options.key);
  const config = await configFile(options.config);
  if (!validDatabase(options.database)) throw new Error("Choose one application database; system databases cannot be backed up by this tool.");
  if (options.writesPaused !== true) throw new Error("Pause all writers for a consistent logical backup, then pass --writes-paused. Use managed snapshots for live point-in-time backup.");
  const output = path.resolve(options.output);
  const partial = output + ".partial-" + crypto.randomUUID();
  const metadata = { database: options.database, createdAt: new Date().toISOString(), format: "mongodb-archive-gzip", writesPaused: true };
  const json = Buffer.from(JSON.stringify(metadata));
  const size = Buffer.alloc(4); size.writeUInt32BE(json.length);
  const iv = crypto.randomBytes(12);
  const header = Buffer.concat([MAGIC, size, json, iv]);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv); cipher.setAAD(header);
  const writer = fs.createWriteStream(partial, { flags: "wx", mode: 0o600 });
  // Observe opening errors before writing or starting a database tool.
  const opened = new Promise((resolve, reject) => { writer.once("open", resolve); writer.once("error", reject); });
  try {
    await opened;
    writer.write(header);
    await boundedTool("mongodump", ["--config", config, "--db", options.database, "--archive", "--gzip"], options,
      (child, signal) => pipeline(child.stdout, cipher, writer, { signal, end: false }));
    await new Promise((resolve, reject) => { writer.once("error", reject); writer.end(cipher.getAuthTag(), resolve); });
    const handle = await fsp.open(partial, "r+");
    try { if ((await handle.stat()).size <= header.length + 16) throw new Error("Empty archive."); await handle.sync(); } finally { await handle.close(); }
    // link is exclusive: an existing backup is never overwritten, even in a race.
    await fsp.link(partial, output);
    return metadata;
  } catch {
    throw new Error("Backup failed. Check the destination, key, tool installation, and private database configuration.");
  } finally { writer.destroy(); await fsp.unlink(partial).catch(() => {}); }
}

async function readExact(handle, length, position) {
  const result = Buffer.alloc(length);
  let offset = 0;
  while (offset < length) {
    const { bytesRead } = await handle.read(result, offset, length - offset, position + offset);
    if (!bytesRead) throw new Error("Invalid backup.");
    offset += bytesRead;
  }
  return result;
}
async function decryptBackup(input, key, destination) {
  const handle = await fsp.open(input, "r");
  try {
    const stat = await handle.stat();
    const prefix = await readExact(handle, 12, 0);
    const length = prefix.readUInt32BE(8);
    if (!prefix.subarray(0, 8).equals(MAGIC) || length < 1 || length > 4096 || stat.size <= 12 + length + 12 + 16) throw new Error("Invalid backup.");
    const extra = await readExact(handle, length + 12, 12);
    const header = Buffer.concat([prefix, extra]);
    const metadata = JSON.parse(extra.subarray(0, length).toString("utf8"));
    if (!validDatabase(metadata.database) || metadata.format !== "mongodb-archive-gzip" || metadata.writesPaused !== true) throw new Error("Invalid backup.");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, extra.subarray(length));
    decipher.setAAD(header); decipher.setAuthTag(await readExact(handle, 16, stat.size - 16));
    await pipeline(handle.createReadStream({ start: header.length, end: stat.size - 17, autoClose: false }), decipher, destination);
    return metadata;
  } catch {
    destination.destroy();
    await streamFinished(destination).catch(() => {});
    throw new Error("Backup authentication failed. The file is incomplete, damaged, or encrypted with a different key.");
  } finally { await handle.close(); }
}
async function verifyBackup(options) {
  return decryptBackup(options.input, encryptionKey(options.key), new Writable({ write(_chunk, _encoding, done) { done(); } }));
}
async function restoreBackup(options) {
  const apply = options.apply === true;
  const key = encryptionKey(options.key);
  const config = await configFile(options.config);
  const temporary = await fsp.mkdtemp(path.join(os.tmpdir(), "vibecode-restore-"));
  const archive = path.join(temporary, "authenticated.archive.gz");
  try {
    await fsp.chmod(temporary, 0o700);
    // Authenticate completely before mongorestore sees any plaintext. Restoring
    // a streaming GCM decryption before checking its final tag is unsafe.
    const metadata = await decryptBackup(options.input, key, fs.createWriteStream(archive, { flags: "wx", mode: 0o600 }));
    const targetDatabase = "recovery_" + Date.now() + "_" + crypto.randomUUID().replaceAll("-", "");
    const args = ["--config", config, "--archive=" + archive, "--gzip", "--nsInclude=" + metadata.database + ".*",
      "--nsFrom=" + metadata.database + ".*", "--nsTo=" + targetDatabase + ".*", "--stopOnError", ...(!apply ? ["--dryRun"] : [])];
    await boundedTool("mongorestore", args, options, (child) => { child.stdout.resume(); return Promise.resolve(); });
    return { ...metadata, targetDatabase, applied: apply };
  } finally {
    const root = path.resolve(os.tmpdir()) + path.sep;
    const resolved = path.resolve(temporary);
    if (resolved.startsWith(root) && path.basename(resolved).startsWith("vibecode-restore-")) await fsp.rm(resolved, { recursive: true, force: true });
  }
}

module.exports = { createBackup, verifyBackup, restoreBackup, encryptionKey };
