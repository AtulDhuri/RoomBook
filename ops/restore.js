"use strict";
// Restores a backup into a NEW database named rb_restore_*, then checks it.
//   node ops/restore.js --file <backup> --target rb_restore_check [--drop-after]
// It refuses an existing database, so no database can be overwritten, and the
// restore account has no rights outside rb_restore_*.
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const { Writable } = require("node:stream");
const { pipeline } = require("node:stream/promises");
const { createGunzip } = require("node:zlib");
const lib = require("./lib");
const { decryptStreams, sha256 } = require("./backup-format");

const option = (name) => {
  const at = process.argv.indexOf(name);
  return at === -1 ? undefined : process.argv[at + 1];
};

/** Reads the whole backup once: proves it is intact before anything is written. */
async function inspectDump(file, key) {
  const tables = [];
  let rest = "";
  let completed = false;
  const scan = (line) => {
    const table = /^CREATE TABLE `([^`]+)`/.exec(line);
    if (table) tables.push(table[1]);
    if (/^(USE |CREATE DATABASE|DROP DATABASE)/i.test(line)) {
      throw new Error("The backup selects its own database and will not be restored.");
    }
    if (line.startsWith("-- Dump completed")) completed = true;
  };
  await pipeline(
    ...decryptStreams(file, key),
    createGunzip(),
    new Writable({
      write(chunk, _encoding, done) {
        try {
          const lines = (rest + chunk.toString("latin1")).split("\n");
          rest = lines.pop();
          lines.forEach(scan);
          done();
        } catch (error) {
          done(error);
        }
      },
    }),
  ).catch((error) => {
    if (/authenticate/i.test(error.message)) {
      throw new Error("The backup failed its integrity check. It was altered or damaged.");
    }
    throw error;
  });
  scan(rest);
  if (!completed || tables.length === 0) throw new Error("The backup is incomplete.");
  return tables;
}

async function load(file, key, target, user, password) {
  await lib.withOptionFile(user, password, async (optionFile) => {
    const child = spawn(
      process.env.MYSQL_PATH || "mysql",
      [`--defaults-extra-file=${optionFile}`, "--default-character-set=utf8mb4", "--binary-mode", target],
      { stdio: ["pipe", "ignore", "pipe"] },
    );
    let errors = "";
    child.stderr.on("data", (chunk) => (errors = (errors + chunk).slice(-2000)));
    const exit = new Promise((resolve) => {
      child.on("error", (error) => resolve(`mysql could not be started (${error.code}).`));
      child.on("close", (code) => resolve(code === 0 ? null : `mysql exited with code ${code}. ${errors.trim()}`));
    });
    const fed = pipeline(...decryptStreams(file, key), createGunzip(), child.stdin).catch((error) => error);
    const [failure, streamError] = await Promise.all([exit, fed]);
    if (failure) throw new Error(failure);
    if (streamError) throw streamError;
  });
}

async function verify(connection, target, expected) {
  const query = async (sql, values) => (await connection.query(sql, values))[0];
  const tables = (
    await query(
      "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = ? AND table_type = 'BASE TABLE'",
      [target],
    )
  ).map((row) => row.name);
  const missing = expected.filter((name) => !tables.includes(name));
  if (missing.length > 0) throw new Error(`Tables missing after restore: ${missing.join(", ")}`);

  const rows = {};
  for (const table of tables.sort()) {
    const results = await query(`CHECK TABLE \`${target}\`.\`${table}\``);
    if (results.some((row) => row.Msg_type === "status" && row.Msg_text !== "OK")) {
      throw new Error(`CHECK TABLE failed for ${table}.`);
    }
    [{ n: rows[table] }] = await query(`SELECT COUNT(*) AS n FROM \`${target}\`.\`${table}\``);
  }

  // The load runs with foreign key checks off, so look for orphans directly.
  const keys = await query(
    `SELECT constraint_name AS name, table_name AS child, referenced_table_name AS parent,
            GROUP_CONCAT(column_name ORDER BY ordinal_position) AS child_columns,
            GROUP_CONCAT(referenced_column_name ORDER BY ordinal_position) AS parent_columns
       FROM information_schema.key_column_usage
      WHERE table_schema = ? AND referenced_table_name IS NOT NULL
      GROUP BY constraint_name, table_name, referenced_table_name`,
    [target],
  );
  for (const key of keys) {
    const child = key.child_columns.split(",");
    const parent = key.parent_columns.split(",");
    const [{ n }] = await query(
      `SELECT COUNT(*) AS n FROM \`${target}\`.\`${key.child}\` c
        WHERE ${child.map((column) => `c.\`${column}\` IS NOT NULL`).join(" AND ")}
          AND NOT EXISTS (SELECT 1 FROM \`${target}\`.\`${key.parent}\` p
            WHERE ${child.map((column, i) => `p.\`${parent[i]}\` = c.\`${column}\``).join(" AND ")})`,
    );
    if (n > 0) throw new Error(`${n} rows break the foreign key ${key.name}.`);
  }
  return { tables: tables.length, foreignKeys: keys.length, rows };
}

lib.main(async () => {
  lib.loadEnv();
  const file = option("--file");
  const target = option("--target");
  if (!file || !target) throw new Error("Use --file <backup> --target rb_restore_<name>.");
  if (!/^rb_restore_[a-z0-9_]{1,40}$/.test(target) || target === process.env.DB_NAME) {
    throw new Error("The target must be a new database named rb_restore_<name>.");
  }
  const key = {
    key: fs.readFileSync(lib.required("BACKUP_PRIVATE_KEY"), "utf8"),
    passphrase: process.env.BACKUP_PRIVATE_KEY_PASSPHRASE,
  };
  if (fs.existsSync(`${file}.sha256`)) {
    if (fs.readFileSync(`${file}.sha256`, "utf8").split(" ")[0] !== (await sha256(file))) {
      throw new Error("The file does not match its checksum.");
    }
  }
  const expected = await inspectDump(file, key);

  const user = process.env.RESTORE_DB_USER || "room_booking_restore";
  const password = lib.required("RESTORE_DB_PASSWORD");
  const connection = await require("mysql2/promise").createConnection(lib.connectionOptions(user, password));
  try {
    // No IF NOT EXISTS: an existing database stops the restore here.
    await connection.query(`CREATE DATABASE \`${target}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await load(file, key, target, user, password);
    const report = await verify(connection, target, expected);
    process.stdout.write(`RESTORED ${target}: ${JSON.stringify(report)}\n`);
    if (process.argv.includes("--drop-after")) {
      await connection.query(`DROP DATABASE \`${target}\``);
      process.stdout.write(`Dropped ${target} after a successful check.\n`);
    }
  } finally {
    await connection.end();
  }
});
