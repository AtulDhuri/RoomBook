"use strict";
// Long-running scheduler, for use under any process supervisor. It backs up
// when the last success is older than BACKUP_INTERVAL_HOURS, so a run missed
// while the machine was off happens at the next start. cron or Task Scheduler
// running backup.js and backup-check.js works as well.
const fs = require("node:fs");
const path = require("node:path");
const lib = require("./lib");
const { backup, listBackups } = require("./backup");
const { alert, check } = require("./backup-check");

lib.loadEnv();
const tick = lib.positive("BACKUP_SCHEDULER_TICK_SECONDS", 300) * 1000;
let lastAlert = 0;

function due() {
  const directory = lib.required("BACKUP_DIR");
  if (!fs.existsSync(directory)) return true;
  const [newest] = listBackups(directory, lib.required("DB_NAME"));
  const interval = lib.positive("BACKUP_INTERVAL_HOURS", 24) * 3_600_000;
  return !newest || Date.now() - fs.statSync(path.join(directory, newest)).mtimeMs >= interval;
}

async function run() {
  try {
    if (due()) await backup();
  } catch (error) {
    process.stderr.write(`Backup failed: ${lib.redact(error.message)}\n`);
  }
  try {
    const problems = await check();
    // At most one notification an hour for a continuing problem.
    if (problems.length > 0 && Date.now() - lastAlert > 3_600_000) {
      lastAlert = Date.now();
      process.stderr.write(`Backup check: ${problems.join(" ")}\n`);
      await alert(problems.join(" "));
    }
  } catch (error) {
    process.stderr.write(`Backup check failed: ${lib.redact(error.message)}\n`);
  }
  setTimeout(run, tick);
}

lib.main(run);
