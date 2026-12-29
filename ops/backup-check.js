"use strict";
// Fails when backups are missing, old, damaged, or not copied off the machine.
// Run it on a schedule, ideally also on the machine that holds the copies
// (set BACKUP_DIR to the copy directory there).
const fs = require("node:fs");
const path = require("node:path");
const lib = require("./lib");
const { sha256 } = require("./backup-format");

async function inspect(directory, database, maxAgeHours, problems) {
  const { listBackups } = require("./backup");
  if (!fs.existsSync(directory)) {
    problems.push(`${directory} is not available.`);
    return;
  }
  const [newest] = listBackups(directory, database);
  if (!newest) {
    problems.push(`No backup found in ${directory}.`);
    return;
  }
  const file = path.join(directory, newest);
  const hours = (Date.now() - fs.statSync(file).mtimeMs) / 3_600_000;
  if (hours > maxAgeHours) {
    problems.push(`The newest backup in ${directory} is ${Math.floor(hours)} hours old.`);
  }
  const recorded = fs.existsSync(`${file}.sha256`) ? fs.readFileSync(`${file}.sha256`, "utf8").split(" ")[0] : "";
  if (recorded !== (await sha256(file))) {
    problems.push(`${file} does not match its checksum.`);
  }
}

async function check() {
  const database = lib.required("DB_NAME");
  const directory = lib.required("BACKUP_DIR");
  const maxAge = lib.positive("BACKUP_MAX_AGE_HOURS", 26);
  const problems = [];
  await inspect(directory, database, maxAge, problems);

  const status = path.join(directory, "last-run.json");
  if (fs.existsSync(status)) {
    const last = JSON.parse(fs.readFileSync(status, "utf8"));
    if (!last.ok) problems.push(`The last backup run failed: ${last.error}`);
  }
  if (process.env.BACKUP_OFFSITE_DIR) {
    await inspect(process.env.BACKUP_OFFSITE_DIR, database, maxAge, problems);
  } else if (!process.env.BACKUP_UPLOAD_COMMAND && process.env.BACKUP_ALLOW_LOCAL_ONLY !== "true") {
    problems.push("No off-server copy is configured.");
  }
  return problems;
}

/** Records the problem and runs the optional notification command. */
async function alert(message) {
  const text = lib.redact(message);
  if (process.env.BACKUP_ALERT_COMMAND) {
    await lib
      .runCommand(process.env.BACKUP_ALERT_COMMAND, { message: text }, "BACKUP_ALERT_COMMAND")
      .catch((error) => process.stderr.write(`${error.message}\n`));
  }
}

module.exports = { alert, check };

if (require.main === module) {
  lib.main(async () => {
    lib.loadEnv();
    const problems = await check();
    if (problems.length > 0) {
      await alert(problems.join(" "));
      throw new Error(problems.join(" "));
    }
    process.stdout.write("Backups are current and intact.\n");
  });
}
