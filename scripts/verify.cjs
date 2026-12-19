// Reproducible local/CI gate. All child application settings are synthetic.
const fs = require("node:fs/promises"), path = require("node:path"), { spawn } = require("node:child_process"), { performance } = require("node:perf_hooks");
const { sourceFingerprint } = require("./lib/release-evidence.cjs");
const root = path.resolve(__dirname, ".."), args = process.argv.slice(2);
if (args.some(arg => !["--integration", "--audit"].includes(arg))) throw Error("Use verify.cjs [--integration] [--audit]");
const results = [], env = { ...process.env, PATH: path.dirname(process.execPath) + path.delimiter + (process.env.PATH ?? ""), NEXT_TELEMETRY_DISABLED: "1",
  DATABASE_URL: "mongodb://127.0.0.1:9/phase6_gate?directConnection=true&serverSelectionTimeoutMS=100", AUTH_SECRET: "phase6-synthetic-gate-secret-not-for-production", NEXTAUTH_SECRET: "phase6-synthetic-gate-secret-not-for-production",
  AUTH_URL: "http://localhost:4015", NEXTAUTH_URL: "http://localhost:4015", AUTH_GOOGLE_ID: "synthetic", AUTH_GOOGLE_SECRET: "synthetic", AUTH_GITHUB_ID: "synthetic", AUTH_GITHUB_SECRET: "synthetic", AI_GENERATION_ENABLED: "false", NVIDIA_API_KEY: "", NVIDIA_MODEL: "", CEREBRAS_API_KEY: "", GROQ_API_KEY: "",
};
let validatedFingerprint;
async function step(name, command, extraEnv = {}) {
  console.log("\nValidating: " + name); const start = performance.now();
  const exitCode = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, command, { cwd: root, env: { ...env, ...extraEnv }, windowsHide: true, stdio: "inherit" });
    child.once("error", reject); child.once("exit", code => resolve(code ?? 1));
  });
  results.push({ name, passed: exitCode === 0, exitCode, durationMs: Math.round(performance.now() - start) });
  if (exitCode !== 0) throw Error("Validation failed: " + name);
}
async function main() {
  await fs.mkdir(path.join(root, "validation-results"), { recursive: true });
  await fs.writeFile(path.join(root, "validation-results/phase6-gate.json"), JSON.stringify({ passed: false, status: "running", scope: "synthetic local/CI settings" }));
  validatedFingerprint = await sourceFingerprint(root);
  if (Number(process.versions.node.split(".")[0]) < 22) throw Error("Validation requires Node.js 22 or newer for native browser-protocol WebSocket support.");
  const sources = ["app", "components", "hooks", "lib", "modules", "auth.ts", "auth.config.ts", "middleware.ts", "routes.ts", "instrumentation.ts", "next.config.ts", "next-auth.d.ts"];
  await step("all application lint", ["node_modules/eslint/bin/eslint.js", ...sources, "--max-warnings=0"]);
  const files = (await fs.readdir(path.join(root, "tests/security"))).filter(name => name.endsWith(".test.cjs")).sort().map(name => "tests/security/" + name);
  await step("security/reliability/privacy regressions", ["--test", ...files]);
  await step("TypeScript", ["node_modules/typescript/bin/tsc", "--noEmit", "--incremental", "false"]);
  await step("Prisma schema validation", ["node_modules/prisma/build/index.js", "validate"]);
  await step("normal production build", ["node_modules/next/dist/bin/next", "build"]);
  await step("production HTTP boundaries", ["scripts/phase1-http-smoke.cjs"]);
  await step("public landing layout/theme/navigation", ["scripts/landing-browser-smoke.cjs"]);
  await step("IndexedDB/reload", ["scripts/phase3-browser-smoke.cjs"]);
  for (const timeZone of ["Asia/Calcutta", "America/Los_Angeles"]) await step("dashboard hydration and creation in " + timeZone, ["scripts/dashboard-browser-smoke.cjs"], { TEST_DASHBOARD_TIME_ZONE: timeZone });
  for (const width of [320, 375, 1440]) await step("workspace at " + width + "px", ["scripts/phase3-workspace-smoke.cjs"], { TEST_VIEWPORT_WIDTH: String(width) });
  for (const width of [320, 375]) await step("privacy/account controls at " + width + "px", ["scripts/phase5-browser-smoke.cjs"], { TEST_VIEWPORT_WIDTH: String(width) });
  if (args.includes("--integration")) {
    if (!env.MONGOD_TEST_PATH || !env.MONGODB_TEST_TOOLS_PATH) throw Error("Integration needs verified MongoDB/Tools executable paths. No database URL is accepted.");
    await step("real production server/database/backup recovery", ["scripts/phase6-integration.cjs"]);
  }
  if (args.includes("--audit")) {
    const npm = process.env.npm_execpath;
    if (!npm || !path.isAbsolute(npm)) throw Error("Run the audit gate through npm run verify -- --audit.");
    await step("current full dependency audit", [npm, "audit", "--registry=https://registry.npmjs.org", "--audit-level=low"]);
  }
  if (await sourceFingerprint(root) !== validatedFingerprint) throw Error("Release inputs changed during validation; rerun the gate on a stable candidate.");
}
main().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(async () => {
  const directory = path.join(root, "validation-results"); await fs.mkdir(directory, { recursive: true });
  await fs.writeFile(path.join(directory, "phase6-gate.json"), JSON.stringify({ passed: process.exitCode !== 1, sourceFingerprint: validatedFingerprint, node: process.version, completedAt: new Date().toISOString(), scope: "synthetic local/CI settings; no deployment", results }, null, 2));
});
