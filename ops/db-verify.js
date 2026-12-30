"use strict";
// Checks the account the application uses, and the server's exposure.
// Reads only. Run with the application's own settings:
//   APP_ENV_FILE=/path/app.env node ops/db-verify.js
const lib = require("./lib");

const ALLOWED = new Set(["SELECT", "INSERT", "UPDATE", "DELETE"]);

lib.main(async () => {
  if (process.env.APP_ENV_FILE) {
    require("dotenv").config({ path: process.env.APP_ENV_FILE });
  }
  lib.loadEnv();
  const database = lib.required("DB_NAME");
  const connection = await require("mysql2/promise").createConnection(
    lib.connectionOptions(lib.required("DB_USERNAME"), lib.required("DB_PASSWORD"), { database }),
  );
  let failures = 0;
  const check = (ok, text) => {
    failures += ok ? 0 : 1;
    process.stdout.write(`${ok ? "PASS" : "FAIL"}  ${text}\n`);
  };
  // Server settings the database host controls when it is another machine.
  const remote = lib.isRemote();
  const server = (ok, text) =>
    ok || !remote ? check(ok, text) : process.stdout.write(`NOTE  ${text}: confirm with the database host\n`);
  try {
    const query = async (sql) => (await connection.query(sql))[0];
    const [{ user }] = await query("SELECT CURRENT_USER() AS user");
    check(!/^root@/i.test(user), `application account is ${user}, not root`);

    const grants = (await query("SHOW GRANTS")).map((row) => Object.values(row)[0]);
    const excess = grants.filter((grant) => {
      const match = /^GRANT (.+?) ON (.+?) TO /.exec(grant);
      if (!match) return true; // roles or proxies
      const [, privileges, scope] = match;
      if (/WITH GRANT OPTION/.test(grant)) return true;
      if (scope === "*.*") return privileges !== "USAGE";
      const granted = scope.replace(/\\/g, "");
      return granted !== `\`${database}\`.*` || !privileges.split(", ").every((p) => ALLOWED.has(p));
    });
    check(
      excess.length === 0,
      excess.length === 0
        ? `only SELECT, INSERT, UPDATE, DELETE on ${database}`
        : `extra privileges: ${excess.join(" | ")}`,
    );

    const [cipher] = await query("SHOW SESSION STATUS LIKE 'Ssl_cipher'");
    check(Boolean(cipher?.Value), `connection is encrypted (${cipher?.Value || "no TLS"})`);
    if (remote) {
      check(lib.sslMode().startsWith("verify_"), `server certificate is verified (${lib.sslMode()})`);
    }
    const [definition] = await query("SHOW CREATE USER CURRENT_USER()");
    const account = String(Object.values(definition)[0]);
    check(/REQUIRE (SSL|X509|SUBJECT|ISSUER|CIPHER)/.test(account), "account cannot sign in without TLS");
    check(account.includes("'caching_sha2_password'"), "account uses caching_sha2_password");

    const variables = Object.fromEntries(
      (
        await query(
          "SHOW GLOBAL VARIABLES WHERE Variable_name IN " +
            "('require_secure_transport','local_infile','bind_address','mysqlx_bind_address')",
        )
      ).map((row) => [row.Variable_name, row.Value]),
    );
    server(
      variables.require_secure_transport === "ON",
      `require_secure_transport is ${variables.require_secure_transport}`,
    );
    server(variables.local_infile === "OFF", `local_infile is ${variables.local_infile}`);
    const open = (address) => /(^|,)\s*(\*|0\.0\.0\.0|::)\s*(,|$)/.test(address);
    server(!open(variables.bind_address ?? "*"), `bind_address is ${variables.bind_address}`);
    server(
      variables.mysqlx_bind_address === undefined || !open(variables.mysqlx_bind_address),
      `X Protocol address is ${variables.mysqlx_bind_address ?? "disabled"}`,
    );
    if (remote) {
      process.stdout.write("NOTE  confirm from another network that this database is not reachable\n");
    }
  } finally {
    await connection.end();
  }
  if (failures > 0) {
    throw new Error(`${failures} check(s) failed.`);
  }
});
