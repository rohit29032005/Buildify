// Preparation only: no deployment, network, database, messages or dotenv loading.
const path = require("node:path");
const { sourceFingerprint, assessLaunch, readJson, requiredChecks } = require("./lib/release-evidence.cjs");
const root = path.resolve(__dirname, ".."), args = process.argv.slice(2);
async function main() {
  if (args.length === 1 && args[0] === "--help") {
    console.log("Offline launch review: npm run launch:check [-- --plan | --fingerprint | --record launch-record.local.json]\nDefault: pending example plus validation-results/phase6-gate.json. NOT_READY exits 1. Nothing authorizes deployment."); return;
  }
  if (args.length === 1 && args[0] === "--plan") {
    console.log(JSON.stringify({ status: "NOT_ASSESSED", deploymentAuthorized: false, requiredChecks }, null, 2)); return;
  }
  if (args.length === 1 && args[0] === "--fingerprint") {
    console.log(JSON.stringify({ sourceFingerprint: await sourceFingerprint(root) }, null, 2)); return;
  }
  if (args.length && !(args.length === 2 && args[0] === "--record" && args[1] && !args[1].startsWith("--"))) throw Error("INVALID_ARGUMENTS");
  const record = await readJson(path.resolve(root, args[1] ?? "launch/launch-record.example.json"));
  let gate;
  try { gate = await readJson(path.join(root, "validation-results/phase6-gate.json")); } catch { /* absent, partial or invalid gate fails closed */ }
  const result = assessLaunch({ record, gate, fingerprint: await sourceFingerprint(root) });
  console.log(JSON.stringify(result, null, 2));
  if (result.status !== "READY_FOR_OPERATOR_REVIEW") process.exitCode = 1;
}
main().catch(() => {
  // Never print parse errors, file contents, supplied paths or operator evidence.
  console.error(JSON.stringify({ status: "NOT_READY", deploymentAuthorized: false, blockers: ["LAUNCH_CHECK_INPUT_ERROR"] }));
  process.exitCode = 1;
});
