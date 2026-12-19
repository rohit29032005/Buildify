const { indexes, applyIndexPlan } = require("./lib/phase4-indexes.cjs");
async function main(args) {
  if (!args.length || (args.length === 1 && args[0] === "--plan")) {
    console.log(JSON.stringify({ mode: "plan", indexes, note: "No database connection. TTL changes only the new ephemeral usage/lease/generation collections." }, null, 2)); return;
  }
  if (args.length !== 3 || args[0] !== "--apply" || args[1] !== "--database" || !/^[A-Za-z0-9_-]{1,63}$/.test(args[2]) || ["admin", "config", "local"].includes(args[2])) throw new Error("Use --plan, or --apply --database APPLICATION_DB with PHASE4_DATABASE_URL set explicitly.");
  const uri = process.env.PHASE4_DATABASE_URL;
  const match = typeof uri === "string" && /^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)(?:\?|$)/.exec(uri);
  if (!match || decodeURIComponent(match[1]) !== args[2]) throw new Error("PHASE4_DATABASE_URL must explicitly target the named application database. No dotenv files are loaded.");
  const { PrismaClient } = require("@prisma/client");
  const client = new PrismaClient({ datasources: { db: { url: uri } } });
  try { await applyIndexPlan(client); console.log("Phase 4 index plan applied. Verify indexes and query plans in staging before deployment."); }
  finally { await client.$disconnect(); }
}
main(process.argv.slice(2)).catch(() => { console.error("The Phase 4 index operation failed. Check the explicit target and index options; no indexes were dropped."); process.exitCode = 1; });
