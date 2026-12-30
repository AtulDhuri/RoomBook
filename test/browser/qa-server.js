"use strict";
// Isolated environment for the browser QA run: a throwaway MySQL (port 3399),
// the built application in production mode over HTTPS on 4443, and a second
// instance with short session timeouts on 4444. Never uses port 3306 or dist/.
//   node test/browser/qa-server.js      (keeps running; Ctrl+C to stop)
const { execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const mysql = require("mysql2/promise");

const ROOT = path.resolve(__dirname, "..", "..");
const WORK = path.join(os.tmpdir(), "rb-browser-qa");
const DATA = path.join(WORK, "data");
const BUILD = path.join(ROOT, ".tmp-qa-build");
const BIN = process.env.MYSQL_BIN || "C:\\Program Files\\MySQL\\MySQL Server 8.0\\bin";
const OPENSSL = process.env.OPENSSL_PATH || "C:\\Program Files\\Git\\usr\\bin\\openssl.exe";
const DB_PORT = 3399;
const ADMIN = { login: "qa.admin@example.invalid", password: "Orchid-Ledger-58" };

const children = [];
const run = (file, args, options = {}) => execFileSync(file, args, { stdio: "pipe", ...options });

async function connect() {
  for (let i = 0; i < 150; i += 1) {
    try {
      return await mysql.createConnection({ host: "127.0.0.1", port: DB_PORT, user: "root" });
    } catch {
      await new Promise((done) => setTimeout(done, 200));
    }
  }
  throw new Error("MySQL did not start.");
}

async function main() {
  fs.rmSync(WORK, { recursive: true, force: true });
  fs.rmSync(BUILD, { recursive: true, force: true });
  fs.mkdirSync(WORK, { recursive: true });

  run(path.join(BIN, "mysqld.exe"), ["--no-defaults", "--initialize-insecure", `--datadir=${DATA}`]);
  children.push(
    spawn(
      path.join(BIN, "mysqld.exe"),
      ["--no-defaults", `--datadir=${DATA}`, `--port=${DB_PORT}`, "--bind-address=127.0.0.1", "--mysqlx=OFF"],
      { stdio: "ignore" },
    ),
  );
  const root = await connect();

  run(
    process.execPath,
    [
      path.join(ROOT, "node_modules/typescript/bin/tsc"),
      "-p",
      path.join(ROOT, "tsconfig.build.json"),
      "--outDir",
      BUILD,
    ],
    { cwd: ROOT },
  );
  for (const folder of ["views", "public"]) {
    fs.cpSync(path.join(ROOT, folder), path.join(BUILD, folder), { recursive: true });
  }

  run(
    OPENSSL,
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "2",
      "-subj",
      "/CN=localhost",
      "-addext",
      "subjectAltName=DNS:localhost,IP:127.0.0.1",
      "-keyout",
      "key.pem",
      "-out",
      "cert.pem",
    ],
    { cwd: WORK },
  );

  await root.query("CREATE USER 'qa_app'@'127.0.0.1' IDENTIFIED BY 'qa-browser-app-password' REQUIRE SSL");
  await root.query("CREATE USER 'qa_migrator'@'127.0.0.1' IDENTIFIED BY 'qa-browser-migrator-pw' REQUIRE SSL");

  const instances = [
    { name: "main", port: 4443, database: "qa_browser", env: {} },
    {
      name: "expiry",
      port: 4444,
      database: "qa_expiry",
      env: { SESSION_IDLE_TIMEOUT_SECONDS: "6", SESSION_ABSOLUTE_TIMEOUT_SECONDS: "25" },
    },
    // Phones are restricted elsewhere; here the flag is on, to check the mobile layout.
    { name: "mobile", port: 4445, database: "qa_mobile", env: { MOBILE_ACCESS_ENABLED: "true" } },
  ];
  const info = {
    admin: ADMIN,
    dbPort: DB_PORT,
    adminPath: "/qa-adm-0123456789abcdef",
    staffPath: "/qa-stf-0123456789abcdef",
  };

  for (const instance of instances) {
    await root.query(`CREATE DATABASE ${instance.database} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await root.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ${instance.database}.* TO 'qa_app'@'127.0.0.1'`);
    await root.query(
      `GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES ON ` +
        `${instance.database}.* TO 'qa_migrator'@'127.0.0.1'`,
    );
    const env = {
      ...process.env,
      APP_ENV_FILE: "",
      MIGRATION_ENV_FILE: "",
      NODE_ENV: "production",
      PORT: String(instance.port),
      LISTEN_HOST: "127.0.0.1",
      DB_HOST: "127.0.0.1",
      DB_PORT: String(DB_PORT),
      DB_NAME: instance.database,
      DB_USERNAME: "qa_app",
      DB_PASSWORD: "qa-browser-app-password",
      DB_MIGRATION_USERNAME: "qa_migrator",
      DB_MIGRATION_PASSWORD: "qa-browser-migrator-pw",
      DB_SSL_MODE: "verify_ca",
      DB_SSL_CA: path.join(DATA, "ca.pem"),
      SESSION_SECRET: "qa-browser-9fQ2mXv7Lp0Zr8Tn5Wb1Yc6Hd4Sg",
      COOKIE_SECURE: "true",
      PUBLIC_ORIGIN: `https://localhost:${instance.port}`,
      TLS_CERT_PATH: path.join(WORK, "cert.pem"),
      TLS_KEY_PATH: path.join(WORK, "key.pem"),
      ADMIN_LOGIN_PATH: info.adminPath,
      STAFF_LOGIN_PATH: info.staffPath,
      LOGIN_IP_MAX_FAILURES: "500",
      INITIAL_ADMIN_LOGIN: ADMIN.login,
      INITIAL_ADMIN_PASSWORD: ADMIN.password,
      INITIAL_ADMIN_DISPLAY_NAME: "QA Admin",
      ...instance.env,
    };
    // Run from the work folder so the repository's .env is never read.
    run(
      process.execPath,
      [
        path.join(ROOT, "node_modules/typeorm/cli.js"),
        "migration:run",
        "-d",
        path.join(BUILD, "database/data-source.cli.js"),
      ],
      { env, cwd: WORK },
    );
    run(process.execPath, [path.join(BUILD, "cli/bootstrap-admin.js")], { env, cwd: WORK });
    // The forced first password change is covered by its own browser test.
    await root.query(`UPDATE ${instance.database}.staff_accounts SET must_change_password = 0`);
    const log = fs.openSync(path.join(WORK, `${instance.name}.log`), "a");
    children.push(
      spawn(process.execPath, [path.join(BUILD, "main.js")], { env, cwd: WORK, stdio: ["ignore", log, log] }),
    );
    info[instance.name] = { url: `https://localhost:${instance.port}`, database: instance.database };
  }
  await root.end();
  fs.writeFileSync(path.join(WORK, "info.json"), JSON.stringify(info));
  console.log("QA ENVIRONMENT READY", path.join(WORK, "info.json"));
}

const stop = () => {
  for (const child of children.reverse()) child.kill();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
main().catch((error) => {
  console.error(error.message, String(error.stderr || ""));
  stop();
});
