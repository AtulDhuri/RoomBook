/**
 * Accounts, TLS authentication, the built application in production mode behind
 * a proxy, and encrypted backup and restore. Uses the throwaway server only.
 * The backup tests also need MYSQLDUMP_PATH and MYSQL_PATH (or both on PATH).
 */
import { ChildProcess, execFileSync, spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import * as http from "node:http";
import * as https from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Connection, createConnection } from "mysql2/promise";
import { suite } from "./harness";

jest.setTimeout(400_000);

const ROOT = join(__dirname, "..", "..");
const PASSWORDS = {
  APP_DB_PASSWORD: "app-Password-for-tests-1",
  DB_MIGRATION_PASSWORD: "migrate-Password-for-tests-1",
  BACKUP_DB_PASSWORD: "backup-Password-for-tests-1",
  RESTORE_DB_PASSWORD: "restore-Password-for-tests-1",
};
const PASSPHRASE = "backup-key-passphrase-for-tests";

suite("production security and backups", () => {
  const port = Number(process.env.QA_DB_PORT);
  const database = `qa_prod_${Date.now()}`;
  const restored = `rb_restore_${Date.now()}`;
  const work = mkdtempSync(join(tmpdir(), "rb-prod-"));
  const buildDir = join(ROOT, `.tmp-prod-build-${process.pid}`);
  const backups = join(work, "backups");
  const offsite = join(work, "offsite");
  const keys = join(work, "keys");
  let root: Connection;
  let ca: string;
  let base: NodeJS.ProcessEnv;

  const run = (script: string, args: string[] = [], env: NodeJS.ProcessEnv = {}) => {
    const result = spawnSync(process.execPath, [join(ROOT, "ops", script), ...args], {
      env: { ...base, ...env },
      encoding: "utf8",
      cwd: work,
      timeout: 180_000,
    });
    return { code: result.status, output: result.stdout + result.stderr };
  };
  const connect = (user: string, password: string, extra: Record<string, unknown> = {}) =>
    createConnection({ host: "127.0.0.1", port, user, password, ssl: { ca: readFileSync(ca, "utf8") }, ...extra });
  const backupFiles = (directory = backups) =>
    existsSync(directory)
      ? readdirSync(directory)
          .filter((name) => name.endsWith(".enc"))
          .sort()
      : [];

  beforeAll(async () => {
    root = await createConnection({
      host: "127.0.0.1",
      port,
      user: process.env.QA_DB_ROOT_USER ?? "root",
      password: process.env.QA_DB_ROOT_PASSWORD ?? "",
    });
    const [[{ datadir }]] = (await root.query("SELECT @@datadir AS datadir")) as any;
    ca = join(datadir, "ca.pem");
    await root.query(`CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await root.query("CREATE USER IF NOT EXISTS 'qa_dba'@'127.0.0.1' IDENTIFIED BY 'qa-dba-password'");
    await root.query("GRANT ALL ON *.* TO 'qa_dba'@'127.0.0.1' WITH GRANT OPTION");
    for (const name of ["app", "migrator", "backup", "restore"]) {
      await root.query(`DROP USER IF EXISTS 'room_booking_${name}'@'127.0.0.1'`);
    }
    base = {
      ...process.env,
      OPS_ENV_FILE: "",
      APP_ENV_FILE: "",
      DB_HOST: "127.0.0.1",
      DB_PORT: String(port),
      DB_NAME: database,
      DB_SSL_MODE: "verify_ca",
      DB_SSL_CA: ca,
      DB_ACCOUNT_HOSTS: "127.0.0.1",
      DB_ADMIN_USER: "qa_dba",
      DB_ADMIN_PASSWORD: "qa-dba-password",
      ...PASSWORDS,
      BACKUP_DIR: backups,
      BACKUP_OFFSITE_DIR: offsite,
      BACKUP_PUBLIC_KEY: join(keys, "backup-public.pem"),
      BACKUP_PRIVATE_KEY: join(keys, "backup-private.pem"),
      BACKUP_PRIVATE_KEY_PASSPHRASE: PASSPHRASE,
    };
    // The off-server location must exist, like a mounted share.
    mkdirSync(offsite);

    // Build exactly what production runs, without touching dist/.
    execFileSync(
      process.execPath,
      [join(ROOT, "node_modules/typescript/bin/tsc"), "-p", join(ROOT, "tsconfig.build.json"), "--outDir", buildDir],
      { cwd: ROOT },
    );
    cpSync(join(ROOT, "views"), join(buildDir, "views"), { recursive: true });
    cpSync(join(ROOT, "public"), join(buildDir, "public"), { recursive: true });
  });

  afterAll(async () => {
    await root.query(`DROP DATABASE IF EXISTS \`${database}\``);
    await root.query(`DROP DATABASE IF EXISTS \`${restored}\``);
    await root.end();
    rmSync(work, { recursive: true, force: true });
    rmSync(buildDir, { recursive: true, force: true });
  });

  describe("database accounts", () => {
    it("creates four caching_sha2_password accounts that require TLS", async () => {
      const preview = run("db-accounts.js");
      expect(preview.code).toBe(0);
      expect(preview.output).not.toContain(PASSWORDS.APP_DB_PASSWORD);
      const applied = run("db-accounts.js", ["--apply"]);
      expect(applied.output).toContain("Created");
      expect(applied.code).toBe(0);
      const [rows] = await root.query<any[]>(
        "SELECT user, plugin, ssl_type FROM mysql.user WHERE user LIKE 'room\\_booking\\_%' ORDER BY user",
      );
      expect(rows).toHaveLength(4);
      expect(rows.every((r) => r.plugin === "caching_sha2_password" && r.ssl_type === "ANY")).toBe(true);
    });

    it("runs migrations with the migration account only", () => {
      const cli = (env: NodeJS.ProcessEnv) =>
        spawnSync(
          process.execPath,
          [
            join(ROOT, "node_modules/typeorm/cli.js"),
            "migration:run",
            "-d",
            join(buildDir, "database/data-source.cli.js"),
          ],
          { env: { ...base, ...appEnv(0), ...env }, encoding: "utf8", cwd: work },
        );
      expect(cli({ DB_MIGRATION_PASSWORD: "" }).status).not.toBe(0);
      const result = cli({ DB_MIGRATION_USERNAME: "room_booking_migrator" });
      expect(result.stdout + result.stderr).toContain("PaymentSubmissionKey1798267582686");
      expect(result.status).toBe(0);
    });

    it("limits the application account to reading and writing its own database", async () => {
      const app = await connect("room_booking_app", PASSWORDS.APP_DB_PASSWORD, { database });
      for (const sql of [
        "CREATE TABLE x (id INT)",
        "DROP TABLE guests",
        "ALTER TABLE guests ADD x INT",
        "TRUNCATE TABLE payments",
        "SELECT * FROM mysql.user",
        "CREATE DATABASE rb_restore_no",
        "SET GLOBAL local_infile = 1",
        "CREATE USER x IDENTIFIED BY 'y'",
        "SELECT 'x' INTO OUTFILE 'x'",
      ]) {
        await expect(app.query(sql)).rejects.toThrow(/denied|secure-file-priv/i);
      }
      await app.end();
    });

    it("keeps the migration, backup and restore accounts narrow", async () => {
      const migrator = await connect("room_booking_migrator", PASSWORDS.DB_MIGRATION_PASSWORD, { database });
      await expect(migrator.query("DROP TABLE guests")).rejects.toThrow(/denied/i);
      await migrator.end();
      const backup = await connect("room_booking_backup", PASSWORDS.BACKUP_DB_PASSWORD, { database });
      await expect(backup.query("DELETE FROM guests")).rejects.toThrow(/denied/i);
      await backup.end();
      const restore = await connect("room_booking_restore", PASSWORDS.RESTORE_DB_PASSWORD);
      await expect(restore.query(`SELECT * FROM \`${database}\`.guests`)).rejects.toThrow(/denied/i);
      await restore.end();
    });

    it("refuses an unencrypted connection", async () => {
      await expect(
        createConnection({
          host: "127.0.0.1",
          port,
          user: "room_booking_app",
          password: PASSWORDS.APP_DB_PASSWORD,
        }),
      ).rejects.toThrow();
    });

    it("passes db-verify for the application and fails it for an administrator", async () => {
      // As mysql-hardening.cnf configures a real server; restored afterwards.
      await root.query("SET GLOBAL require_secure_transport = ON");
      let app: ReturnType<typeof run>;
      try {
        app = run("db-verify.js", [], { DB_USERNAME: "room_booking_app", DB_PASSWORD: PASSWORDS.APP_DB_PASSWORD });
      } finally {
        await root.query("SET GLOBAL require_secure_transport = OFF");
      }
      expect(app.output).not.toContain("FAIL");
      expect(app.code).toBe(0);
      expect(app.output).toContain("PASS  application account is room_booking_app@127.0.0.1, not root");
      expect(app.output).toContain("PASS  only SELECT, INSERT, UPDATE, DELETE");
      expect(app.output).toContain("PASS  connection is encrypted");
      const dba = run("db-verify.js", [], { DB_USERNAME: "qa_dba", DB_PASSWORD: "qa-dba-password" });
      expect(dba.output).toContain("FAIL  extra privileges");
      expect(dba.code).toBe(1);
    });
  });

  const appEnv = (listen: number): NodeJS.ProcessEnv => ({
    NODE_ENV: "production",
    PORT: String(listen || 3999),
    DB_USERNAME: "room_booking_app",
    DB_PASSWORD: PASSWORDS.APP_DB_PASSWORD,
    SESSION_SECRET: "k3J9fQ2mXv7Lp0Zr8Tn5Wb1Yc6Hd4Sg-a_EoUiAq",
    COOKIE_SECURE: "true",
    PUBLIC_ORIGIN: "https://bookings.example.test",
    TRUST_PROXY: "loopback",
    ADMIN_LOGIN_PATH: "/adm-0123456789abcdef",
    STAFF_LOGIN_PATH: "/stf-0123456789abcdef",
    LOGIN_ACCOUNT_IP_MAX_FAILURES: "5",
    LOGIN_IP_MAX_FAILURES: "8",
    INITIAL_ADMIN_LOGIN: "owner@example.test",
    INITIAL_ADMIN_PASSWORD: "Owner-password-1",
    INITIAL_ADMIN_DISPLAY_NAME: "Owner",
  });

  describe("the built application in production mode", () => {
    const listen = 4100 + (process.pid % 500);
    let child: ChildProcess;
    let output = "";

    /** A request as the trusted proxy on this machine would forward it. */
    const request = (
      path: string,
      options: {
        method?: string;
        headers?: Record<string, string>;
        body?: string;
        localAddress?: string;
      } = {},
    ) =>
      new Promise<{ status: number; headers: http.IncomingHttpHeaders; text: string }>((resolve, reject) => {
        const outgoing = http.request(
          {
            host: "127.0.0.1",
            port: listen,
            path,
            method: options.method ?? "GET",
            localAddress: options.localAddress,
            headers: { "x-forwarded-proto": "https", ...options.headers },
          },
          (response) => {
            let text = "";
            response.on("data", (chunk) => (text += chunk));
            response.on("end", () => resolve({ status: response.statusCode!, headers: response.headers, text }));
          },
        );
        outgoing.on("error", reject);
        outgoing.end(options.body);
      });

    const signIn = async (password: string, forwardedFor: string, login = "owner@example.test") => {
      const headers = { "x-forwarded-for": forwardedFor };
      const page = await request("/adm-0123456789abcdef", { headers });
      const cookies = (page.headers["set-cookie"] ?? []).map((c) => c.split(";")[0]).join("; ");
      const token = /name="_csrf" value="([^"]+)"/.exec(page.text)![1].replace(/&#x3D;/g, "=");
      const body = new URLSearchParams({ _csrf: token, loginIdentifier: login, password }).toString();
      return request("/adm-0123456789abcdef", {
        method: "POST",
        body,
        headers: { ...headers, cookie: cookies, "content-type": "application/x-www-form-urlencoded" },
      });
    };

    const start = async () => {
      child = spawn(process.execPath, [join(buildDir, "main.js")], { env: { ...base, ...appEnv(listen) }, cwd: work });
      child.stdout!.on("data", (chunk) => (output += chunk));
      child.stderr!.on("data", (chunk) => (output += chunk));
      for (let i = 0; i < 150; i += 1) {
        if (
          await request("/").then(
            () => true,
            () => false,
          )
        )
          return;
        await new Promise((done) => setTimeout(done, 200));
      }
      throw new Error(`The application did not start: ${output}`);
    };
    const stop = () =>
      new Promise<void>((done) => {
        child.once("exit", () => done());
        child.kill();
      });

    beforeAll(async () => {
      execFileSync(process.execPath, [join(buildDir, "cli/bootstrap-admin.js")], {
        env: { ...base, ...appEnv(listen) },
        cwd: work,
        stdio: "pipe",
      });
      await start();
    });
    afterAll(async () => stop());

    it("redirects plain HTTP to the configured origin and refuses plain forms", async () => {
      const read = await request("/bookings?x=1", { headers: { "x-forwarded-proto": "http", host: "evil.example" } });
      expect([read.status, read.headers.location]).toEqual([308, "https://bookings.example.test/bookings?x=1"]);
      const write = await request("/bookings", {
        method: "POST",
        headers: { "x-forwarded-proto": "http" },
        body: "a=1",
      });
      expect(write.status).toBe(403);
    });

    it("ignores forwarded headers from a sender that is not a listed proxy", async () => {
      const port = listen + 3;
      const other = spawn(process.execPath, [join(buildDir, "main.js")], {
        env: { ...base, ...appEnv(port), TRUST_PROXY: "10.9.9.9" },
        cwd: work,
        stdio: "ignore",
      });
      try {
        const claim = () =>
          new Promise<number>((resolve, reject) =>
            http
              .get({ host: "127.0.0.1", port, path: "/", headers: { "x-forwarded-proto": "https" } }, (response) => {
                response.resume();
                resolve(response.statusCode!);
              })
              .on("error", reject),
          );
        let status = 0;
        for (let i = 0; i < 150 && status === 0; i += 1) {
          status = await claim().catch(() => 0);
          if (status === 0) await new Promise((done) => setTimeout(done, 200));
        }
        // Treated as plain HTTP although the sender claims otherwise.
        expect(status).toBe(308);
      } finally {
        other.kill();
      }
    });

    it("serves HTTPS itself when given a certificate and no proxy", async () => {
      const port = listen + 4;
      // MySQL's self-signed pair stands in for a real certificate.
      const secure = spawn(process.execPath, [join(buildDir, "main.js")], {
        env: {
          ...base,
          ...appEnv(port),
          TRUST_PROXY: "",
          LISTEN_HOST: "127.0.0.1",
          TLS_CERT_PATH: join(ca, "..", "server-cert.pem"),
          TLS_KEY_PATH: join(ca, "..", "server-key.pem"),
        },
        cwd: work,
        stdio: "ignore",
      });
      try {
        const get = () =>
          new Promise<{ status: number; cookies: string[] }>((resolve, reject) =>
            https
              .get(
                { host: "127.0.0.1", port, path: "/adm-0123456789abcdef", rejectUnauthorized: false },
                (response) => {
                  response.resume();
                  resolve({ status: response.statusCode!, cookies: response.headers["set-cookie"] ?? [] });
                },
              )
              .on("error", reject),
          );
        let page: Awaited<ReturnType<typeof get>> | undefined;
        for (let i = 0; i < 150 && !page; i += 1) {
          page = await get().catch(() => undefined);
          if (!page) await new Promise((done) => setTimeout(done, 200));
        }
        expect(page?.status).toBe(200);
        expect(page!.cookies.every((cookie) => cookie.includes("Secure"))).toBe(true);
      } finally {
        secure.kill();
      }
    });

    it("sends secure cookies and security headers", async () => {
      const page = await request("/adm-0123456789abcdef");
      expect(page.status).toBe(200);
      for (const cookie of page.headers["set-cookie"]!) {
        expect(cookie).toMatch(/HttpOnly/);
        expect(cookie).toMatch(/Secure/);
        expect(cookie).toMatch(/SameSite=Lax/);
      }
      expect(page.headers["strict-transport-security"]).toContain("max-age=");
      expect(page.headers["content-security-policy"]).toContain("default-src 'self'");
      expect(page.headers["cache-control"]).toBe("no-store");
      expect(page.headers["x-powered-by"]).toBeUndefined();
    });

    it("requires the CSRF token", async () => {
      const response = await request("/adm-0123456789abcdef", {
        method: "POST",
        body: "loginIdentifier=a&password=b",
        headers: { "content-type": "application/x-www-form-urlencoded" },
      });
      expect(response.status).toBe(403);
    });

    it("counts failed sign-ins against the client address the proxy reports", async () => {
      const statuses: number[] = [];
      for (let i = 0; i < 6; i += 1) statuses.push((await signIn("wrong-password", "203.0.113.5")).status);
      expect(statuses[5]).toBe(429);
      // Another client is unaffected.
      expect((await signIn("Owner-password-1", "203.0.113.77")).status).toBe(303);
      // A client-supplied first entry does not change the address that counts.
      expect((await signIn("Owner-password-1", "198.51.100.1, 203.0.113.5")).status).toBe(429);
      const [rows] = await root.query<any[]>(
        `SELECT DISTINCT source_ip AS ip FROM \`${database}\`.login_attempt_records`,
      );
      expect(rows.map((r) => r.ip)).toEqual(["203.0.113.5"]);
    });

    it("writes no passwords, secrets or request values to its output", () => {
      for (const secret of [
        PASSWORDS.APP_DB_PASSWORD,
        "wrong-password",
        "Owner-password-1",
        "owner@example.test",
        appEnv(listen).SESSION_SECRET!,
        "adm-0123456789abcdef",
      ]) {
        expect(output).not.toContain(secret);
      }
    });

    it("signs in again after MySQL forgets the cached authentication", async () => {
      await root.query("FLUSH PRIVILEGES");
      await stop();
      await root.query("FLUSH PRIVILEGES");
      await start();
      expect((await signIn("Owner-password-1", "203.0.113.88")).status).toBe(303);
    });

    it.each(["DB_PASSWORD", "SESSION_SECRET", "PUBLIC_ORIGIN", "ADMIN_LOGIN_PATH"])(
      "exits, naming the setting, when %s is missing",
      (setting) => {
        const result = spawnSync(process.execPath, [join(buildDir, "main.js")], {
          env: { ...base, ...appEnv(listen + 1), [setting]: "" },
          cwd: work,
          encoding: "utf8",
          timeout: 30_000,
        });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain(setting);
      },
    );

    it("exits when the database is unreachable, so a supervisor can restart it", () => {
      const result = spawnSync(process.execPath, [join(buildDir, "main.js")], {
        env: { ...base, ...appEnv(listen + 2), DB_PORT: "1" },
        cwd: work,
        encoding: "utf8",
        timeout: 30_000,
      });
      expect(result.status).toBe(1);
      expect(result.stderr).not.toContain(PASSWORDS.APP_DB_PASSWORD);
    });
  });

  describe("backup and restore", () => {
    const fingerprint = async (schema: string) => {
      const [tables] = await root.query<any[]>(
        "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = ? ORDER BY table_name",
        [schema],
      );
      const result: Record<string, unknown> = {};
      for (const { name } of tables) {
        const [rows] = await root.query<any[]>(`CHECKSUM TABLE \`${schema}\`.\`${name}\``);
        result[name] = rows[0].Checksum;
      }
      return result;
    };
    const restore = (file: string, target: string, env: NodeJS.ProcessEnv = {}) =>
      run("restore.js", ["--file", join(backups, file), "--target", target], env);

    beforeAll(async () => {
      expect(run("backup-keys.js", [keys]).code).toBe(0);
      // Text, binary-looking and decimal values that a restore must keep exactly.
      await root.query(
        `INSERT INTO \`${database}\`.guests
           (id, full_name, phone, identity_reference, is_active, created_at, updated_at)
         VALUES (UUID(), 'Zoë "Quote" \\\\ नमस्ते 🏨', '9000000000', 'SECRET-ID-123', 1, NOW(3), NOW(3))`,
      );
    });

    it("writes an encrypted backup and an identical off-server copy", () => {
      const result = run("backup.js");
      expect(result.output).toContain("backup_succeeded");
      expect(result.code).toBe(0);
      const [name] = backupFiles();
      expect(backupFiles(offsite)).toEqual([name]);
      const bytes = readFileSync(join(backups, name));
      expect(bytes.subarray(0, 6).toString()).toBe("RBBK1\n");
      for (const text of ["CREATE TABLE", "SECRET-ID-123", "Dump completed"]) {
        expect(bytes.includes(text)).toBe(false);
      }
      expect(bytes.equals(readFileSync(join(offsite, name)))).toBe(true);
      for (const secret of [PASSWORDS.BACKUP_DB_PASSWORD, PASSPHRASE]) {
        expect(result.output + readFileSync(join(backups, "backup.log"), "utf8")).not.toContain(secret);
      }
      expect(run("backup-check.js").code).toBe(0);
    });

    it("restores into a new database that matches the source exactly", async () => {
      const [name] = backupFiles();
      const result = restore(name, restored);
      expect(result.output).toContain(`RESTORED ${restored}`);
      expect(result.code).toBe(0);
      expect(await fingerprint(restored)).toEqual(await fingerprint(database));
    });

    it("never writes over an existing database", async () => {
      const [name] = backupFiles();
      const before = await fingerprint(database);
      expect(restore(name, restored).code).toBe(1);
      expect(restore(name, database).code).toBe(1);
      expect(restore(name, "mysql").code).toBe(1);
      expect(await fingerprint(database)).toEqual(before);
    });

    it("rejects an altered file or the wrong key before creating anything", async () => {
      const [name] = backupFiles();
      const bytes = readFileSync(join(backups, name));
      bytes[bytes.length - 100] ^= 1;
      writeFileSync(join(backups, "altered.enc"), bytes);
      const altered = restore("altered.enc", "rb_restore_altered");
      expect(altered.output).toMatch(/integrity check|incorrect|invalid/i);
      expect(altered.code).toBe(1);
      rmSync(join(backups, "altered.enc"));
      expect(restore(name, "rb_restore_wrongkey", { BACKUP_PRIVATE_KEY_PASSPHRASE: "not-the-passphrase" }).code).toBe(
        1,
      );
      const [schemas] = await root.query<any[]>("SHOW DATABASES LIKE 'rb\\_restore\\_%'");
      expect(schemas.map((r) => Object.values(r)[0])).toEqual([restored]);
    });

    it("records a failure, raises an alert and keeps earlier backups", () => {
      const marker = join(work, "alert.txt");
      const before = backupFiles();
      const result = run("backup.js", [], {
        BACKUP_DB_PASSWORD: "wrong-password-value-123",
        BACKUP_ALERT_COMMAND: JSON.stringify([
          process.execPath,
          "-e",
          "require('fs').writeFileSync(process.argv[1], process.argv[2])",
          marker,
          "{message}",
        ]),
      });
      expect(result.code).toBe(1);
      expect(result.output).toContain("backup_failed");
      expect(result.output).not.toContain("wrong-password-value-123");
      expect(readFileSync(marker, "utf8")).toContain("mysqldump");
      expect(backupFiles()).toEqual(before);
      expect(run("backup-check.js").output).toContain("The last backup run failed");
    });

    it("reports a missing off-server location", () => {
      const result = run("backup.js", [], { BACKUP_OFFSITE_DIR: join(work, "unmounted") });
      expect(result.code).toBe(1);
      expect(result.output).toContain("BACKUP_OFFSITE_DIR is not available");
    });

    it("detects stale, damaged and missing backups", () => {
      expect(run("backup.js").code).toBe(0);
      const old = new Date(Date.now() - 48 * 3_600_000);
      for (const name of backupFiles()) utimesSync(join(backups, name), old, old);
      expect(run("backup-check.js").output).toContain("hours old");
      const newest = backupFiles(offsite).at(-1)!;
      writeFileSync(join(offsite, newest), "damaged");
      expect(run("backup-check.js").output).toContain("does not match its checksum");
      expect(run("backup-check.js", [], { BACKUP_DIR: join(work, "none") }).code).toBe(1);
    });

    it("removes old backups but keeps the configured minimum", () => {
      const old = new Date(Date.now() - 100 * 86_400_000);
      for (const name of backupFiles()) utimesSync(join(backups, name), old, old);
      expect(run("backup.js", [], { BACKUP_KEEP_MIN: "2" }).code).toBe(0);
      expect(backupFiles()).toHaveLength(2);
    });

    it("runs on a schedule and catches up after a missed run", async () => {
      const directory = join(work, "scheduled");
      const scheduler = spawn(process.execPath, [join(ROOT, "ops", "backup-scheduler.js")], {
        cwd: work,
        env: { ...base, BACKUP_DIR: directory, BACKUP_SCHEDULER_TICK_SECONDS: "1", BACKUP_INTERVAL_HOURS: "0.0008" },
      });
      for (let i = 0; i < 100 && backupFiles(directory).length < 2; i += 1) {
        await new Promise((done) => setTimeout(done, 300));
      }
      scheduler.kill();
      expect(backupFiles(directory).length).toBeGreaterThanOrEqual(2);
    });

    (process.platform === "win32" ? it.skip : it)("keeps backup files private to their owner", () => {
      for (const name of backupFiles()) expect(statSync(join(backups, name)).mode & 0o077).toBe(0);
      expect(statSync(backups).mode & 0o077).toBe(0);
      const open = join(work, "open");
      mkdirSync(open);
      chmodSync(open, 0o755);
      expect(run("backup.js", [], { BACKUP_DIR: open }).output).toContain("is open to other users");
    });

    it("refuses to keep backups inside the application directory", () => {
      const result = run("backup.js", [], { BACKUP_DIR: join(ROOT, "backups") });
      expect(result.output).toContain("inside the application directory");
    });
  });
});
