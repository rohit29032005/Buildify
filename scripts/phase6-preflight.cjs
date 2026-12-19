// Read-only and opt-in. No dotenv, schema changes, deploys, OAuth or AI calls.
const { runtimeConfiguration } = require("../lib/runtime-config.cjs");
const { explicitDatabase, inspectIndexes, anonymousSmoke } = require("./lib/phase6-validation.cjs");
async function main(args) {
  if (!args.length || args[0] === "--help") { console.log("Offline configuration: --config\nRead-only HTTP checks: --origin https://STAGING_ORIGIN\nRead-only index checks: --database APP_DB with VALIDATION_DATABASE_URL supplied privately.\nNo dotenv files are loaded. No writes are performed."); return; }
  if (args.length === 1 && args[0] === "--config") { const report = runtimeConfiguration(); console.log(JSON.stringify({ type: "configuration", passed: !report.errors.length, ...report }, null, 2)); if (report.errors.length) process.exitCode = 1; return; }
  if (args.length === 2 && args[0] === "--origin") { const report = await anonymousSmoke(args[1]); console.log(JSON.stringify({ type: "anonymous_http", ...report }, null, 2)); if (!report.passed) process.exitCode = 1; return; }
  if (args.length === 2 && args[0] === "--database") {
    const uri = explicitDatabase(process.env.VALIDATION_DATABASE_URL, args[1]);
    const { PrismaClient } = require("@prisma/client"); const client = new PrismaClient({ datasourceUrl: uri });
    try { const report = await inspectIndexes(client); console.log(JSON.stringify({ type: "indexes", ...report }, null, 2)); if (!report.passed) process.exitCode = 1; }
    finally { await client.$disconnect(); }
    return;
  }
  throw Error("Unsupported validation arguments.");
}
main(process.argv.slice(2)).catch(() => { console.error("Read-only validation failed. Check the explicit target, permissions and connectivity. No successful result was recorded."); process.exitCode = 1; });
