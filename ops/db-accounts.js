"use strict";
// Creates the four database accounts with only the rights each one needs.
//   node ops/db-accounts.js           prints the SQL (passwords hidden)
//   node ops/db-accounts.js --apply   runs it with DB_ADMIN_USER
// It never changes an existing password and never touches application data.
const lib = require("./lib");

const ACCOUNTS = [
  // [label, user setting, default name, password setting, privileges, scope]
  ["application", "APP_DB_USER", "room_booking_app", "APP_DB_PASSWORD", "SELECT, INSERT, UPDATE, DELETE", "database"],
  [
    "migration",
    "DB_MIGRATION_USERNAME",
    "room_booking_migrator",
    "DB_MIGRATION_PASSWORD",
    "SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES",
    "database",
  ],
  ["backup", "BACKUP_DB_USER", "room_booking_backup", "BACKUP_DB_PASSWORD", "SELECT, SHOW VIEW, TRIGGER", "database"],
  [
    "restore test",
    "RESTORE_DB_USER",
    "room_booking_restore",
    "RESTORE_DB_PASSWORD",
    // What loading a dump and dropping the drill database need.
    "SELECT, INSERT, UPDATE, DELETE, CREATE, DROP, ALTER, INDEX, REFERENCES, LOCK TABLES, TRIGGER",
    "restore",
  ],
];

lib.main(async () => {
  lib.loadEnv();
  const apply = process.argv.includes("--apply");
  const database = lib.identifier(lib.required("DB_NAME"), "DB_NAME");
  // _ and % are wildcards in a database grant, so they are escaped.
  const scopes = {
    database: `\`${database.replace(/_/g, "\\_")}\`.*`,
    restore: "`rb\\_restore\\_%`.*",
  };
  // Where the application connects from, as the database server sees it.
  if (!process.env.DB_ACCOUNT_HOSTS && lib.isRemote()) {
    throw new Error("DB_ACCOUNT_HOSTS is required for a database on another host: the application server's address.");
  }
  const hosts = (process.env.DB_ACCOUNT_HOSTS || "localhost,127.0.0.1")
    .split(",")
    .map((host) => host.trim())
    .filter(Boolean);
  // Some hosts give no fixed outgoing address; that needs an explicit choice.
  const anyHost = process.env.DB_ALLOW_ANY_HOST === "true";
  if (hosts.some((host) => !/^[A-Za-z0-9.:_/%-]+$/.test(host) || (host === "%" && !anyHost))) {
    throw new Error(
      "DB_ACCOUNT_HOSTS must list specific host names or addresses. For %, also set DB_ALLOW_ANY_HOST=true.",
    );
  }
  const requireSsl = process.env.DB_REQUIRE_SSL !== "false";

  // The restore account is only needed where restores are run.
  const accounts = ACCOUNTS.filter(
    ([label, , , passwordSetting]) => !apply || label !== "restore test" || process.env[passwordSetting],
  );

  let connection;
  if (apply) {
    // Every password is checked before the first account is created.
    for (const [, , , passwordSetting] of accounts) {
      if (lib.required(passwordSetting).length < 16) {
        throw new Error(`${passwordSetting} must be at least 16 characters.`);
      }
    }
    connection = await require("mysql2/promise").createConnection(
      lib.connectionOptions(lib.required("DB_ADMIN_USER"), process.env.DB_ADMIN_PASSWORD ?? ""),
    );
  }
  try {
    for (const [label, userSetting, fallback, passwordSetting, privileges, scope] of accounts) {
      const user = lib.identifier(process.env[userSetting] || fallback, userSetting);
      if (user.toLowerCase() === "root") {
        throw new Error(`${userSetting} must not be root.`);
      }
      const password = apply ? process.env[passwordSetting] : "";
      for (const host of hosts) {
        const account = `'${user}'@'${host}'`;
        const create =
          `CREATE USER IF NOT EXISTS ${account} IDENTIFIED WITH caching_sha2_password BY ?` +
          (requireSsl ? " REQUIRE SSL" : "");
        const grant = `GRANT ${privileges} ON ${scopes[scope]} TO ${account}`;
        if (!apply) {
          process.stdout.write(`-- ${label}\n${create.replace("?", "'<password>'")};\n${grant};\n`);
          continue;
        }
        // A note, not a lookup in mysql.user: hosted servers often forbid that.
        const [result] = await connection.query(create, [password]);
        await connection.query(grant);
        process.stdout.write(
          result.warningStatus > 0
            ? `${account} already existed: password unchanged, grants added. Review with ops/db-verify.js.\n`
            : `Created ${account} (${label}).\n`,
        );
      }
    }
    if (apply && accounts.length < ACCOUNTS.length) {
      process.stdout.write("Restore account skipped: RESTORE_DB_PASSWORD is not set.\n");
    }
  } finally {
    await connection?.end();
  }
});
