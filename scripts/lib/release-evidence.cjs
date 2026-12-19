// Offline release evidence. Never loads dotenv, contacts a service or changes data.
const fs = require("node:fs/promises");
const path = require("node:path");
const { createHash } = require("node:crypto");

const inputDirectories = ["app", "components", "hooks", "lib", "modules", "prisma", "public", "scripts", "tests", ".github"];
const optionalDirectories = ["vibecode-starters"];
const inputFiles = ["package.json", "package-lock.json", "auth.ts", "auth.config.ts", "middleware.ts", "routes.ts", "instrumentation.ts", "next.config.ts", "next-auth.d.ts", "postcss.config.mjs", "tsconfig.json", "eslint.config.mjs", "components.json"];
const requiredSteps = ["all application lint", "security/reliability/privacy regressions", "TypeScript", "Prisma schema validation", "normal production build", "production HTTP boundaries", "IndexedDB/reload", "workspace at 320px", "workspace at 375px", "workspace at 1440px", "privacy/account controls at 320px", "privacy/account controls at 375px", "current full dependency audit"];
const requiredChecks = [
  "operator_privacy", "hosting_environment", "database_indexes", "oauth_sessions",
  "user_workflows", "ai_provider_budget", "backup_restore", "monitoring_alerts",
  "historical_writers", "compatible_rollback", "support_incident", "browser_accessibility",
  "release_scope_comms", "secret_review",
];

async function sourceFingerprint(root) {
  const entries = [];
  async function visit(relative, expectedDirectory = false) {
    // Generated Prisma output is reproduced by npm ci, never release input.
    if (relative === "lib/generated/prisma") return;
    const file = path.join(root, ...relative.split("/"));
    const stat = await fs.lstat(file);
    if (stat.isSymbolicLink()) throw Error("RELEASE_INPUT_SYMLINK");
    const name = path.basename(relative);
    if (/^\.env|\.(?:pem|key|p12|pfx|vbcbackup)$|\.mongodb-tools\.ya?ml$|\.partial-/i.test(name)) throw Error("PRIVATE_RELEASE_INPUT");
    if (stat.isDirectory()) {
      for (const child of (await fs.readdir(file)).sort()) await visit(relative + "/" + child);
    } else if (stat.isFile() && !expectedDirectory) {
      entries.push([relative, createHash("sha256").update(await fs.readFile(file)).digest("hex")]);
    } else throw Error("RELEASE_INPUT_INVALID");
  }
  for (const directory of inputDirectories) await visit(directory, true);
  for (const directory of optionalDirectories) {
    try { await fs.lstat(path.join(root, directory)); } catch (error) { if (error.code === "ENOENT") continue; throw error; }
    await visit(directory, true);
  }
  for (const file of inputFiles) await visit(file);
  entries.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
  return "sha256:" + createHash("sha256").update(JSON.stringify(entries)).digest("hex");
}

function freshDate(value, now, maxAge) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value)) && Date.parse(value) <= now + 5 * 60_000 && now - Date.parse(value) <= maxAge;
}
function httpsOrigin(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && url.origin === value && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ? url.origin : null;
  } catch { return null; }
}
function assessLaunch({ record, gate, fingerprint, now = Date.now() }) {
  const blockers = [];
  if (record?.schemaVersion !== 1) blockers.push("RECORD_SCHEMA_INVALID");
  if (!/^sha256:[a-f0-9]{64}$/.test(fingerprint ?? "") || record?.sourceFingerprint !== fingerprint) blockers.push("RECORD_SOURCE_MISMATCH");
  const production = httpsOrigin(record?.productionOrigin), staging = httpsOrigin(record?.stagingOrigin);
  if (!production) blockers.push("PRODUCTION_ORIGIN_REQUIRED");
  if (!staging || staging === production) blockers.push("ISOLATED_STAGING_ORIGIN_REQUIRED");
  if (gate?.passed !== true || gate?.status === "running") blockers.push("LOCAL_GATE_NOT_PASSED");
  if (gate?.sourceFingerprint !== fingerprint) blockers.push("LOCAL_GATE_SOURCE_MISMATCH");
  if (!freshDate(gate?.completedAt, now, 24 * 60 * 60_000)) blockers.push("LOCAL_GATE_NOT_FRESH");
  if (!Array.isArray(gate?.results) || requiredSteps.some(name => gate.results.filter(step => step?.name === name && step.passed === true && step.exitCode === 0).length !== 1) || gate.results.some(step => step?.passed !== true || step?.exitCode !== 0)) blockers.push("LOCAL_GATE_INCOMPLETE");
  const checks = Array.isArray(record?.checks) ? record.checks : [];
  if (checks.length !== requiredChecks.length || checks.some(check => !requiredChecks.includes(check?.id))) blockers.push("OPERATOR_CHECKS_INVALID");
  for (const id of requiredChecks) {
    const matching = checks.filter(check => check?.id === id), check = matching[0];
    if (matching.length !== 1 || check?.status !== "verified") { blockers.push("PENDING:" + id); continue; }
    if (![check.verifiedBy, check.evidenceRef].every(value => typeof value === "string" && value.trim().length > 0 && value.length <= 2048) || !freshDate(check.verifiedAt, now, 7 * 24 * 60 * 60_000)) blockers.push("EVIDENCE_REQUIRED:" + id);
  }
  // Even complete attestations are claims for a human reviewer, never launch authorization.
  return { status: blockers.length ? "NOT_READY" : "READY_FOR_OPERATOR_REVIEW", deploymentAuthorized: false, blockers };
}

async function readJson(file) {
  const stat = await fs.lstat(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 256 * 1024 || path.extname(file).toLowerCase() !== ".json") throw Error("EVIDENCE_FILE_INVALID");
  return JSON.parse(await fs.readFile(file, "utf8"));
}
module.exports = { sourceFingerprint, assessLaunch, readJson, requiredChecks, requiredSteps, inputDirectories, inputFiles };
