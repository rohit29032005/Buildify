const { createBackup, verifyBackup, restoreBackup } = require("./lib/database-backup.cjs");

const help = `Encrypted application database backup and isolated restore.

backup --config ABSOLUTE_PRIVATE_CONFIG --database APP_DB --output FILE --writes-paused
verify --input FILE
restore --config ABSOLUTE_PRIVATE_TARGET_CONFIG --input FILE [--apply]

Set BACKUP_ENCRYPTION_KEY to a separate 64-character hexadecimal secret.
No dotenv file is loaded. Credentials belong in a private MongoDB Tools YAML
config, not in command arguments. Restore defaults to --dryRun. --apply restores
only into a new random recovery_* database, without --drop or production cutover.
Backup requires all writers to be paused; use managed snapshots for live backup.
`;

async function main(argv) {
  if (!argv.length || argv.includes("--help")) { console.log(help); return; }
  const [command, ...args] = argv;
  if (!["backup", "verify", "restore"].includes(command)) throw new Error("Unknown command. Use --help.");
  const allowed = command === "backup" ? ["config", "database", "output", "writes-paused"] : command === "verify" ? ["input"] : ["config", "input", "apply"];
  const options = { key: process.env.BACKUP_ENCRYPTION_KEY };
  const seen = new Set();
  for (let i = 0; i < args.length; i++) {
    const name = args[i].replace(/^--/, "");
    if (!args[i].startsWith("--") || !allowed.includes(name) || seen.has(name)) throw new Error("Invalid or repeated option. Use --help.");
    seen.add(name);
    if (["apply", "writes-paused"].includes(name)) options[name === "writes-paused" ? "writesPaused" : name] = true;
    else { if (!args[i + 1] || args[i + 1].startsWith("--")) throw new Error("Missing option value."); options[name] = args[++i]; }
  }
  const required = command === "backup" ? ["config", "database", "output"] : command === "restore" ? ["config", "input"] : ["input"];
  if (required.some((name) => !options[name])) throw new Error("Missing required option. Use --help.");
  const result = await ({ backup: createBackup, verify: verifyBackup, restore: restoreBackup })[command](options);
  console.log(JSON.stringify({ command, ...result }));
}

main(process.argv.slice(2)).catch((error) => {
  console.error(error.message); process.exitCode = 1;
});
