# Database backup and recovery

The [launch plan](LAUNCH_PLAN.md) requires an accountable database operator, approved recovery objectives and a measured isolated restore before public launch. Its current status is HOLD; these procedures do not authorize a production restore or cutover.

These procedures are prepared for a later operational rollout. No live backup, restore, schedule, retention setting, or hosting configuration was changed during Phase 3.

## Establish the operational backup first

Verify the actual database provider/plan and enable its managed snapshots or point-in-time recovery where available. Record the approved recovery point objective (maximum acceptable lost work), recovery time objective, retention, access permissions, responsible operator, and alert destination. Confirm that a copy is recoverable independently of the running application/hosting account. Vercel deployment files and browser recovery drafts are not a database backup.

Use the logical backup tool below for a controlled export with all application, OAuth, administrative, and other database writers paused. `--writes-paused` is the operator's attestation, not an automatic maintenance switch. A single-database dump without oplog replay is not a point-in-time backup while writes continue; MongoDB also disallows combining `--oplog` with `--db`. Use an appropriate managed snapshot for ongoing live writes. See [MongoDB's dump consistency requirements](https://www.mongodb.com/docs/database-tools/mongodump/#--oplog).

## Prerequisites

- A supported Node.js installation; local verification used 24.24.0.
- Compatible MongoDB Database Tools on `PATH`. The commands require `--config`, `--archive`, `--gzip`, namespace remapping, and `--dryRun`. Match server major/feature compatibility versions when restoring; see [MongoDB restore compatibility](https://www.mongodb.com/docs/database-tools/mongorestore/).
- A trusted operator machine with a private, encrypted temporary directory and enough disk space for an authenticated plaintext restore archive.
- A least-privilege backup account and a separate restore account for an isolated recovery cluster. Do not use production writer credentials for restore drills.
- Private MongoDB Tools YAML config files outside the repository. Their `uri` should identify the intended cluster with the correct `authSource`; omit an application database path to avoid conflicts with `--db` or namespace remapping. Restrict file access to the operator. MongoDB supports this config method so passwords need not appear in process arguments. See [the MongoDB Tools config option](https://www.mongodb.com/docs/database-tools/mongodump/#--config).
- A separately generated random 32-byte encryption key, supplied as 64 hexadecimal characters in the `BACKUP_ENCRYPTION_KEY` process environment variable. Store it separately from archives and test retrieval. Do not reuse the authentication secret, paste keys into commands/history, commit them, or store them beside backups. Losing this key makes the archives unrecoverable.

The tool never loads dotenv files. The commands below contain placeholders, not credentials or an active configuration. On Windows, use absolute private config paths such as `C:\private\backup.mongodb-tools.yml` in place of the Unix examples.

## Create and verify an encrypted backup

After pausing every writer and confirming the database/config/destination:

```sh
npm run backup:database -- backup --config /private/backup.mongodb-tools.yml --database APPLICATION_DB --output /private/backups/snapshot.vbcbackup --writes-paused
npm run backup:database -- verify --input /private/backups/snapshot.vbcbackup
```

The archive contains application documents, collection metadata, and indexes. Application `Account` records include OAuth credentials, so the archive is sensitive even though the command emits only safe metadata. Output is compressed by MongoDB, streamed through AES-256-GCM, and published only after the database tool succeeds. Metadata is authenticated with the ciphertext. Existing output files are never overwritten; incomplete `.partial-*` files are not completed backups. The default operation timeout is 15 minutes, intended for this application's current size; larger deployments need a reviewed limit or managed backup mechanism.

Resume writers after a successful export, copy the encrypted artifact to protected off-host storage, and run `verify` on the stored copy. Apply the approved retention policy only after a newer verified backup exists. Keep copies and keys in independent failure domains. A successful authentication check proves integrity with that key; it does not prove that MongoDB can restore the dump or that the chosen recovery point is sufficient.

## Restore drill

Start with a disposable recovery cluster and its separate private target config. The default command authenticates/decrypts the entire archive before invoking MongoDB and performs a dry run:

```sh
npm run backup:database -- restore --config /private/recovery.mongodb-tools.yml --input /private/backups/snapshot.vbcbackup
```

Inspect the result and target configuration. An explicitly applied drill uses:

```sh
npm run backup:database -- restore --config /private/recovery.mongodb-tools.yml --input /private/backups/snapshot.vbcbackup --apply
```

Every invocation generates a fresh `recovery_<timestamp>_<random>` database. The tool filters to the archived application namespace, remaps it to that database, stops on errors, and never passes `--drop`. It does not change application configuration or promote the database. The default dry run does not import data; see [MongoDB's dry-run and namespace options](https://www.mongodb.com/docs/database-tools/mongorestore/#--dryRun). An applied restore and application checks are required to establish recoverability.

The restore archive is decrypted into an operator-private temporary directory and authenticated before any tool sees plaintext. Normal completion/failure removes it. A hard process or machine crash can leave a `vibecode-restore-*` directory: inspect and securely remove that private directory on the operator machine after the incident. A failed applied restore can leave a partial, isolated recovery database; never promote it. Investigate and remove it through a separate reviewed operational action.

## Validate the restored application

1. Confirm collection counts and the unique indexes for user email, provider identity, project snapshots, and favourites. Check expected records and project JSON readability without putting credentials or private code into logs.
2. Run the application only against the isolated recovery database with staging OAuth credentials. Test Google/GitHub sign-in and linking, ownership isolation, deleted/disabled/revoked sessions, existing projects, concurrent saves, duplication, and deletion cascades.
3. Check accounts and project relations for missing owners/orphans. Restore drills must cover old records with missing optional session/revision fields as well as new records.
4. Verify draft import/download and retry after a simulated database outage. Test an isolated staging process restart/cold start and verify that acknowledged project saves remain present. Verify the actual Vercel runtime behavior separately from the local process test.
5. Measure actual backup age and restoration/application verification time. Record the outcome, tool/server versions, artifact location, and key identifier (never the key). Repeat on the approved schedule and after material schema/storage changes.

## Incident recovery and later deployment

Pause affected writers, retain the current database and local drafts, choose a verified recovery point, restore into a fresh recovery database, and validate it before any cutover. Compare records created after the backup and decide how to preserve that newer work. Infrastructure changes, production cutover, credential handling, and disposal of old databases require a separate operational decision; this tool performs none of those steps.

Do not run a schema push or seed as a recovery step. Deploy the application/client versions matching the restored schema. For the revision protection added in Phase 2, do not mix old writers that lack revision checks with the new application.
