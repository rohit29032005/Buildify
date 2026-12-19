const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { spawnSync } = require("node:child_process");
const { sourceFingerprint, assessLaunch, readJson, requiredChecks, requiredSteps, inputDirectories, inputFiles } = require("../../scripts/lib/release-evidence.cjs");
const fingerprint = "sha256:" + "a".repeat(64), now = Date.parse("2026-12-18T10:00:00.000Z");
function fixture() {
  return { fingerprint, now,
    record: { schemaVersion: 1, sourceFingerprint: fingerprint, productionOrigin: "https://prod.invalid", stagingOrigin: "https://stage.invalid", checks: requiredChecks.map(id => ({ id, status: "verified", verifiedBy: "synthetic-operator", verifiedAt: new Date(now).toISOString(), evidenceRef: "synthetic-private-evidence" })) },
    gate: { passed: true, sourceFingerprint: fingerprint, completedAt: new Date(now).toISOString(), results: requiredSteps.map(name => ({ name, passed: true, exitCode: 0 })) },
  };
}
test("complete synthetic attestations only produce an operator review, never deployment permission", () => {
  assert.deepEqual(assessLaunch(fixture()), { status: "READY_FOR_OPERATOR_REVIEW", deploymentAuthorized: false, blockers: [] });
});
test("shipped launch record keeps every real operator check pending", async () => {
  const record = await readJson(path.join(__dirname, "../../launch/launch-record.example.json"));
  const result = assessLaunch({ ...fixture(), record });
  assert.equal(result.status, "NOT_READY"); assert.equal(result.deploymentAuthorized, false);
  for (const id of requiredChecks) assert.ok(result.blockers.includes("PENDING:" + id));
});
test("missing, duplicate, failed and unknown operator checks fail closed", () => {
  for (const mutate of [r => r.checks.pop(), r => r.checks.push(r.checks[0]), r => r.checks[0].id = "unknown", r => r.checks[0].status = "failed", r => r.checks = null]) {
    const data = fixture(); mutate(data.record); assert.equal(assessLaunch(data).status, "NOT_READY");
  }
});
test("operator evidence requires a person, reference and fresh timestamp", () => {
  for (const [key, value] of [["verifiedBy", " "], ["evidenceRef", ""], ["verifiedAt", null], ["verifiedAt", "invalid"], ["verifiedAt", new Date(now - 8 * 86400_000).toISOString()], ["verifiedAt", new Date(now + 6 * 60_000).toISOString()]]) {
    const data = fixture(); data.record.checks[0][key] = value;
    assert.ok(assessLaunch(data).blockers.includes("EVIDENCE_REQUIRED:" + requiredChecks[0]));
  }
});
test("missing, failed, stale, future, incomplete and unbound gates cannot bless a release", () => {
  for (const mutate of [d => d.gate = undefined, d => d.gate.passed = false, d => d.gate.status = "running", d => delete d.gate.sourceFingerprint, d => d.gate.completedAt = new Date(now - 25 * 3600_000).toISOString(), d => d.gate.completedAt = new Date(now + 6 * 60_000).toISOString(), d => d.gate.results.pop(), d => d.gate.results[0].exitCode = 1, d => d.gate.results.push({ ...d.gate.results[0] }), d => d.record.sourceFingerprint = "sha256:" + "b".repeat(64)]) {
    const data = fixture(); mutate(data); assert.equal(assessLaunch(data).status, "NOT_READY");
  }
});
test("release review requires separate canonical HTTPS staging and production origins", () => {
  for (const origin of [null, "http://stage.invalid", "https://localhost", "https://prod.invalid", "https://user:private@stage.invalid", "https://stage.invalid/path", "https://stage.invalid?secret=private"]) {
    const data = fixture(); data.record.stagingOrigin = origin;
    assert.ok(assessLaunch(data).blockers.includes("ISOLATED_STAGING_ORIGIN_REQUIRED"));
  }
  const data = fixture(); data.record.productionOrigin = null; assert.ok(assessLaunch(data).blockers.includes("PRODUCTION_ORIGIN_REQUIRED"));
});
test("review results expose fixed issue codes, never operator references or values", () => {
  const data = fixture(); data.record.checks[0].verifiedBy = "PRIVATE-person"; data.record.checks[0].evidenceRef = "PRIVATE-secret"; data.record.stagingOrigin = "PRIVATE-url";
  assert.doesNotMatch(JSON.stringify(assessLaunch(data)), /PRIVATE/);
});
async function sourceFixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "vibecode-phase7-test-"));
  t.after(() => fs.rm(root, { recursive: true, force: true })); // exclusively owned mkdtemp
  for (const directory of inputDirectories) await fs.mkdir(path.join(root, directory), { recursive: true });
  for (const file of inputFiles) await fs.writeFile(path.join(root, file), "synthetic:" + file);
  await fs.writeFile(path.join(root, "app/page.tsx"), "synthetic source");
  return root;
}
test("fingerprint is deterministic, includes inputs and excludes environment, reports and generated output", async t => {
  const root = await sourceFixture(t), before = await sourceFingerprint(root);
  assert.equal(await sourceFingerprint(root), before);
  await fs.writeFile(path.join(root, ".env.local"), "PRIVATE-value");
  await fs.mkdir(path.join(root, "validation-results")); await fs.writeFile(path.join(root, "validation-results/report.json"), "{}");
  await fs.mkdir(path.join(root, "lib/generated/prisma"), { recursive: true }); await fs.writeFile(path.join(root, "lib/generated/prisma/generated.js"), "generated");
  await fs.mkdir(path.join(root, "vibecode-starters"));
  assert.equal(await sourceFingerprint(root), before);
  await fs.writeFile(path.join(root, "app/page.tsx"), "changed source");
  assert.notEqual(await sourceFingerprint(root), before);
  await fs.writeFile(path.join(root, "app/page.tsx"), "synthetic source");
  await fs.writeFile(path.join(root, "vibecode-starters/template.json"), "new template");
  assert.notEqual(await sourceFingerprint(root), before);
});
test("source identity rejects missing inputs, unexpected private files and linked directories", async t => {
  const root = await sourceFixture(t);
  await fs.writeFile(path.join(root, "public/.env.hidden"), "PRIVATE-value");
  await assert.rejects(sourceFingerprint(root), /PRIVATE_RELEASE_INPUT/);
  await fs.unlink(path.join(root, "public/.env.hidden"));
  await fs.rmdir(path.join(root, "hooks"));
  await assert.rejects(sourceFingerprint(root));
  await fs.symlink(path.join(root, "app"), path.join(root, "hooks"), process.platform === "win32" ? "junction" : "dir");
  await assert.rejects(sourceFingerprint(root), /RELEASE_INPUT_SYMLINK/);
});
test("JSON evidence reader rejects oversized and non-JSON input", async t => {
  const root = await sourceFixture(t);
  await fs.writeFile(path.join(root, "oversize.json"), "x".repeat(256 * 1024 + 1));
  await fs.writeFile(path.join(root, "private.env"), "PRIVATE-value");
  await assert.rejects(readJson(path.join(root, "oversize.json")));
  await assert.rejects(readJson(path.join(root, "private.env")));
});
test("CLI has safe plan/help modes and rejects malformed input without echoing it", async t => {
  const script = path.join(__dirname, "../../scripts/launch-check.cjs");
  for (const flag of ["--help", "--plan"]) {
    const result = spawnSync(process.execPath, [script, flag], { encoding: "utf8", windowsHide: true });
    assert.equal(result.status, 0, result.stderr); assert.doesNotMatch(result.stdout, /READY_FOR_OPERATOR_REVIEW/);
  }
  const root = await sourceFixture(t), badFile = path.join(root, "invalid.json");
  await fs.writeFile(badFile, '{"PRIVATE-secret"');
  for (const args of [["--PRIVATE-flag"], ["--record", badFile], ["--record"], ["--plan", "--fingerprint"]]) {
    const result = spawnSync(process.execPath, [script, ...args], { encoding: "utf8", windowsHide: true });
    assert.equal(result.status, 1); assert.match(result.stderr, /LAUNCH_CHECK_INPUT_ERROR/); assert.doesNotMatch(result.stdout + result.stderr, /PRIVATE/);
  }
});
