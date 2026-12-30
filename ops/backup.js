"use strict";
// One consistent, compressed, encrypted backup, with off-server copy and
// retention. The plaintext dump is never written to disk.
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { PassThrough } = require("node:stream");
const { pipeline } = require("node:stream/promises");
const { createGzip } = require("node:zlib");
const lib = require("./lib");
const { encryptor, sha256 } = require("./backup-format");

const SUFFIX = ".sql.gz.enc";
const STALE_LOCK_MILLISECONDS = 6 * 3_600_000;

const backupPattern = (database) => new RegExp(`^${database}-\\d{8}T\\d{9}Z\\.sql\\.gz\\.enc$`);

function log(directory, entry) {
  const line = lib.redact(JSON.stringify({ at: new Date().toISOString(), ...entry }));
  fs.appendFileSync(path.join(directory, "backup.log"), line + "\n", { mode: 0o600 });
  process.stdout.write(line + "\n");
}

/** Backups of this database in a directory, newest first. */
function listBackups(directory, database) {
  return fs
    .readdirSync(directory)
    .filter((name) => backupPattern(database).test(name))
    .sort()
    .reverse();
}

/** Deletes old backups but always keeps the newest `keep`. */
function prune(directory, database, days, keep) {
  const limit = Date.now() - days * 86_400_000;
  const removed = listBackups(directory, database)
    .slice(Math.ceil(keep))
    .filter((name) => fs.statSync(path.join(directory, name)).mtimeMs < limit);
  for (const name of removed) {
    fs.rmSync(path.join(directory, name), { force: true });
    fs.rmSync(path.join(directory, `${name}.sha256`), { force: true });
  }
  return removed.length;
}

async function dump(database, publicKey, target) {
  const user = process.env.BACKUP_DB_USER || "room_booking_backup";
  await lib.withOptionFile(user, lib.required("BACKUP_DB_PASSWORD"), async (optionFile) => {
    const child = spawn(
      process.env.MYSQLDUMP_PATH || "mysqldump",
      [
        `--defaults-extra-file=${optionFile}`,
        "--single-transaction",
        "--quick",
        "--hex-blob",
        "--triggers",
        "--no-tablespaces",
        "--set-gtid-purged=OFF",
        "--default-character-set=utf8mb4",
        database,
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    let errors = "";
    child.stderr.on("data", (chunk) => (errors = (errors + chunk).slice(-2000)));
    const exit = new Promise((resolve) => {
      child.on("error", (error) => resolve(`mysqldump could not be started (${error.code}).`));
      child.on("close", (code) => resolve(code === 0 ? null : `mysqldump exited with code ${code}. ${errors.trim()}`));
    });
    let tail = "";
    const watch = new PassThrough();
    watch.on("data", (chunk) => (tail = (tail + chunk.subarray(-200)).slice(-200)));
    const written = pipeline(
      child.stdout,
      watch,
      createGzip(),
      encryptor(publicKey),
      fs.createWriteStream(target, { mode: 0o600 }),
    );
    const [failure] = await Promise.all([
      exit,
      written.catch((error) => {
        child.kill();
        throw error;
      }),
    ]);
    if (failure) throw new Error(failure);
    if (!tail.includes("-- Dump completed")) throw new Error("The dump is incomplete.");
  });
}

async function copyOffsite(file, checksum) {
  const directory = process.env.BACKUP_OFFSITE_DIR;
  const command = process.env.BACKUP_UPLOAD_COMMAND;
  if (directory) {
    // A mounted share or volume on another machine. It must already exist, so
    // that an unmounted share is reported instead of filling the local disk.
    if (!fs.existsSync(directory)) throw new Error("BACKUP_OFFSITE_DIR is not available.");
    const target = path.join(directory, path.basename(file));
    fs.copyFileSync(file, `${target}.partial`);
    if ((await sha256(`${target}.partial`)) !== checksum) throw new Error("The off-server copy is corrupt.");
    fs.renameSync(`${target}.partial`, target);
    fs.copyFileSync(`${file}.sha256`, `${target}.sha256`);
  }
  if (command) {
    for (const each of [file, `${file}.sha256`]) {
      await lib.runCommand(command, { file: each, name: path.basename(each) }, "BACKUP_UPLOAD_COMMAND");
    }
  }
  return Boolean(directory || command);
}

async function backup() {
  const database = lib.identifier(lib.required("DB_NAME"), "DB_NAME");
  const directory = lib.privateDirectory(lib.required("BACKUP_DIR"));
  const lock = path.join(directory, ".lock");
  if (fs.existsSync(lock) && Date.now() - fs.statSync(lock).mtimeMs > STALE_LOCK_MILLISECONDS) {
    fs.rmSync(lock);
  }
  try {
    fs.writeFileSync(lock, String(process.pid), { flag: "wx" });
  } catch {
    throw new Error("Another backup is already running.");
  }

  const startedAt = new Date();
  const name = `${database}-${startedAt.toISOString().replace(/[-:.]/g, "")}${SUFFIX}`;
  const file = path.join(directory, name);
  const status = { ok: false, at: startedAt.toISOString(), file: name };
  try {
    const publicKey = fs.readFileSync(lib.required("BACKUP_PUBLIC_KEY"), "utf8");
    await dump(database, publicKey, `${file}.partial`);
    fs.renameSync(`${file}.partial`, file);
    const checksum = await sha256(file);
    fs.writeFileSync(`${file}.sha256`, `${checksum}  ${name}\n`, { mode: 0o600 });
    Object.assign(status, { bytes: fs.statSync(file).size, sha256: checksum });

    status.offsite = await copyOffsite(file, checksum);
    status.removed = prune(
      directory,
      database,
      lib.positive("BACKUP_RETENTION_DAYS", 14),
      lib.positive("BACKUP_KEEP_MIN", 7),
    );
    if (process.env.BACKUP_OFFSITE_DIR) {
      prune(
        process.env.BACKUP_OFFSITE_DIR,
        database,
        lib.positive("BACKUP_OFFSITE_RETENTION_DAYS", 30),
        lib.positive("BACKUP_KEEP_MIN", 7),
      );
    }
    status.ok = true;
    log(directory, { event: "backup_succeeded", ...status });
    return status;
  } catch (error) {
    fs.rmSync(`${file}.partial`, { force: true });
    status.error = lib.redact(error.message);
    log(directory, { event: "backup_failed", ...status });
    throw error;
  } finally {
    fs.writeFileSync(path.join(directory, "last-run.json"), JSON.stringify(status), { mode: 0o600 });
    fs.rmSync(lock, { force: true });
  }
}

module.exports = { backup, listBackups, log };

if (require.main === module) {
  lib.main(async () => {
    lib.loadEnv();
    try {
      await backup();
    } catch (error) {
      await require("./backup-check").alert(error.message);
      throw error;
    }
  });
}
