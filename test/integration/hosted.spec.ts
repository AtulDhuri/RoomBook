/**
 * A database on "another host": certificate verification, a real server
 * restart, dropped connections, managed-service restrictions, and backup over
 * verified TLS. Starts its own throwaway MySQL with its own certificates, so it
 * needs MYSQLD_PATH and OPENSSL_PATH (and MYSQLDUMP_PATH, MYSQL_PATH).
 *
 * The database is addressed as "localhost." (with the dot): the application
 * applies its remote-host rules to that name, and it still reaches this machine.
 */
import { ChildProcess, execFileSync, spawn, spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import * as http from "node:http";
import * as net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Connection, createConnection } from "mysql2/promise";

jest.setTimeout(400_000);

const ROOT = join(__dirname, "..", "..");
const DB_PORT = 3397;
const PROXY_PORT = 3396;
const APP_PORT = 4700;
const DB_NAME = "rooms_hosted";
const HOST = "localhost.";
const PASSWORDS = {
  APP_DB_PASSWORD: "app-Password-for-tests-1",
  DB_MIGRATION_PASSWORD: "migrate-Password-for-tests-1",
  BACKUP_DB_PASSWORD: "backup-Password-for-tests-1",
  RESTORE_DB_PASSWORD: "restore-Password-for-tests-1",
};

const available = Boolean(process.env.MYSQLD_PATH && process.env.OPENSSL_PATH);
(available ? describe : describe.skip)("hosted database", () => {
  const work = mkdtempSync(join(tmpdir(), "rb-hosted-"));
  const buildDir = join(ROOT, `.tmp-hosted-build-${process.pid}`);
  const datadir = join(work, "data");
  const file = (name: string) => join(work, name).replace(/\\/g, "/");
  let server: ChildProcess;

  const openssl = (...args: string[]) => execFileSync(process.env.OPENSSL_PATH!, args, { cwd: work, stdio: "pipe" });
  const authority = (name: string) =>
    openssl(
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "2",
      "-subj",
      `/CN=${name}`,
      "-keyout",
      `${name}-key.pem`,
      "-out",
      `${name}.pem`,
    );
  const certificate = (name: string, altNames: string) => {
    writeFileSync(join(work, `${name}.ext`), `subjectAltName=${altNames}\n`);
    openssl(
      "req",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-subj",
      "/CN=db",
      "-keyout",
      `${name}-key.pem`,
      "-out",
      `${name}.csr`,
    );
    openssl(
      "x509",
      "-req",
      "-in",
      `${name}.csr`,
      "-CA",
      "ca.pem",
      "-CAkey",
      "ca-key.pem",
      "-CAcreateserial",
      "-days",
      "2",
      "-extfile",
      `${name}.ext`,
      "-out",
      `${name}.pem`,
    );
  };

  /** The test administrator; uses plain text only while TLS is switched off. */
  const root = () => {
    const options = { host: "127.0.0.1", port: DB_PORT, user: "root" };
    return createConnection({ ...options, ssl: { rejectUnauthorized: false } }).catch(() => createConnection(options));
  };
  const asRoot = async <T>(use: (connection: Connection) => Promise<T>): Promise<T> => {
    const connection = await root();
    try {
      return await use(connection);
    } finally {
      await connection.end().catch(() => undefined);
    }
  };

  const startDatabase = async (extra: string[] = []) => {
    server = spawn(
      process.env.MYSQLD_PATH!,
      [
        "--no-defaults",
        `--datadir=${datadir}`,
        `--port=${DB_PORT}`,
        "--bind-address=127.0.0.1",
        "--mysqlx=OFF",
        `--socket=${file("mysql.sock")}`,
        "--require-secure-transport=ON",
        "--sql-require-primary-key=ON",
        `--ssl-ca=${file("ca.pem")}`,
        `--ssl-cert=${file("server.pem")}`,
        `--ssl-key=${file("server-key.pem")}`,
        ...extra,
      ],
      { stdio: "ignore" },
    );
    for (let i = 0; i < 150; i += 1) {
      if (
        await asRoot((c) => c.query("SELECT 1")).then(
          () => true,
          () => false,
        )
      )
        return;
      await new Promise((done) => setTimeout(done, 200));
    }
    throw new Error("The test database did not start.");
  };
  const stopDatabase = async () => {
    const exited = new Promise((done) => server.once("exit", done));
    await asRoot((c) => c.query("SHUTDOWN"));
    await exited;
  };
  /** Presents another certificate without restarting. */
  const useCertificate = (name: string) =>
    asRoot(async (c) => {
      await c.query(`SET GLOBAL ssl_cert = '${file(`${name}.pem`)}'`);
      await c.query(`SET GLOBAL ssl_key = '${file(`${name}-key.pem`)}'`);
      await c.query("ALTER INSTANCE RELOAD TLS");
    });

  // A network between the application and the database: delay and drops.
  const sockets = new Set<net.Socket>();
  let network: net.Server;
  const connectNetwork = () =>
    new Promise<void>((done) => {
      network = net
        .createServer((from) => {
          const to = net.connect(DB_PORT, "127.0.0.1");
          const relay = (source: net.Socket, target: net.Socket) => {
            sockets.add(source);
            source.on("data", (chunk) => setTimeout(() => target.writable && target.write(chunk), 10));
            source.on("error", () => target.destroy());
            source.on("close", () => {
              sockets.delete(source);
              target.destroy();
            });
          };
          relay(from, to);
          relay(to, from);
        })
        .listen(PROXY_PORT, "127.0.0.1", done);
    });
  const cutNetwork = async () => {
    const closed = new Promise((done) => network.close(done));
    for (const socket of sockets) socket.destroy();
    await closed;
  };

  const settings = (): NodeJS.ProcessEnv => ({
    ...process.env,
    OPS_ENV_FILE: "",
    APP_ENV_FILE: "",
    NODE_ENV: "production",
    PORT: String(APP_PORT),
    DB_HOST: HOST,
    DB_PORT: String(DB_PORT),
    DB_NAME,
    DB_USERNAME: "room_booking_app",
    DB_PASSWORD: PASSWORDS.APP_DB_PASSWORD,
    DB_SSL_MODE: "verify_identity",
    // As a hosting control panel holds it: one line with \n escapes.
    DB_SSL_CA_CERT: readFileSync(join(work, "ca.pem"), "utf8").replace(/\r?\n/g, "\\n"),
    DB_SSL_CA: "",
    ...PASSWORDS,
    SESSION_SECRET: "k3J9fQ2mXv7Lp0Zr8Tn5Wb1Yc6Hd4Sg-a_EoUiAq",
    COOKIE_SECURE: "true",
    PUBLIC_ORIGIN: "https://bookings.example.test",
    TRUST_PROXY: "loopback",
    ADMIN_LOGIN_PATH: "/adm-0123456789abcdef",
    STAFF_LOGIN_PATH: "/stf-0123456789abcdef",
    INITIAL_ADMIN_LOGIN: "owner@example.test",
    INITIAL_ADMIN_PASSWORD: "Owner-password-1",
    INITIAL_ADMIN_DISPLAY_NAME: "Owner",
    DB_ADMIN_USER: "provider_admin",
    DB_ADMIN_PASSWORD: "provider-admin-password",
    DB_ACCOUNT_HOSTS: "localhost,127.0.0.1",
    BACKUP_DIR: join(work, "backups"),
    BACKUP_ALLOW_LOCAL_ONLY: "true",
    BACKUP_OFFSITE_DIR: "",
    BACKUP_PUBLIC_KEY: join(work, "keys", "backup-public.pem"),
    BACKUP_PRIVATE_KEY: join(work, "keys", "backup-private.pem"),
    BACKUP_PRIVATE_KEY_PASSPHRASE: "backup-key-passphrase-for-tests",
  });
  const node = (args: string[], env: NodeJS.ProcessEnv = {}) => {
    const result = spawnSync(process.execPath, args, {
      env: { ...settings(), ...env },
      cwd: work,
      encoding: "utf8",
      timeout: 180_000,
    });
    return { code: result.status, output: result.stdout + result.stderr };
  };
  const ops = (script: string, args: string[] = [], env: NodeJS.ProcessEnv = {}) =>
    node([join(ROOT, "ops", script), ...args], env);

  beforeAll(async () => {
    authority("ca");
    authority("other-ca");
    certificate("server", "DNS:localhost,DNS:localhost.");
    certificate("wrong-name", "DNS:db.example.test");
    execFileSync(process.env.MYSQLD_PATH!, ["--no-defaults", "--initialize-insecure", `--datadir=${datadir}`], {
      stdio: "pipe",
    });
    expect(ops("backup-keys.js", [join(work, "keys")]).code).toBe(0);
    await startDatabase();
    await asRoot(async (c) => {
      await c.query(`CREATE DATABASE ${DB_NAME} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
      // Like a managed service: may create users and grant on its own
      // databases, but cannot read the mysql system tables.
      await c.query("CREATE USER provider_admin@localhost IDENTIFIED BY 'provider-admin-password'");
      await c.query("GRANT CREATE USER ON *.* TO provider_admin@localhost");
      await c.query(`GRANT ALL ON ${DB_NAME}.* TO provider_admin@localhost WITH GRANT OPTION`);
      await c.query("GRANT ALL ON `rb\\_restore\\_%`.* TO provider_admin@localhost WITH GRANT OPTION");
    });
    execFileSync(
      process.execPath,
      [join(ROOT, "node_modules/typescript/bin/tsc"), "-p", join(ROOT, "tsconfig.build.json"), "--outDir", buildDir],
      { cwd: ROOT },
    );
    cpSync(join(ROOT, "views"), join(buildDir, "views"), { recursive: true });
    cpSync(join(ROOT, "public"), join(buildDir, "public"), { recursive: true });
  });

  afterAll(async () => {
    if (server?.exitCode === null) await stopDatabase().catch(() => server.kill());
    rmSync(buildDir, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  });

  it("creates the accounts as a restricted provider administrator", () => {
    expect(ops("db-accounts.js", ["--apply"], { DB_ACCOUNT_HOSTS: "" }).output).toContain(
      "DB_ACCOUNT_HOSTS is required",
    );
    expect(ops("db-accounts.js", ["--apply"], { DB_ACCOUNT_HOSTS: "%" }).code).toBe(1);
    const first = ops("db-accounts.js", ["--apply"], { RESTORE_DB_PASSWORD: "" });
    expect(first.output).toContain("Restore account skipped");
    expect(first.code).toBe(0);
    const second = ops("db-accounts.js", ["--apply"]);
    expect(second.output).toContain("'room_booking_app'@'localhost' already existed");
    expect(second.output).toContain("Created 'room_booking_restore'@'localhost'");
    expect(second.code).toBe(0);
  });

  it("applies the existing migrations where primary keys are mandatory", () => {
    const result = node(
      [join(ROOT, "node_modules/typeorm/cli.js"), "migration:run", "-d", join(buildDir, "database/data-source.cli.js")],
      { DB_MIGRATION_USERNAME: "room_booking_migrator" },
    );
    expect(result.output).toContain("PaymentSubmissionKey1798267582686");
    expect(result.code).toBe(0);
  });

  it("refuses operator connections that do not verify a remote server", () => {
    for (const mode of ["required", "disabled"]) {
      expect(ops("db-verify.js", [], { DB_SSL_MODE: mode }).output).toContain("must be verify_ca or verify_identity");
    }
  });

  it("verifies the application account over certificate-checked TLS", async () => {
    const result = ops("db-verify.js");
    expect(result.output).toContain("PASS  server certificate is verified (verify_identity)");
    expect(result.output).toContain("PASS  account cannot sign in without TLS");
    expect(result.output).toContain("PASS  account uses caching_sha2_password");
    expect(result.output).not.toContain("FAIL");
    expect(result.code).toBe(0);
    // A setting the provider controls is reported, not failed.
    await asRoot((c) => c.query("SET GLOBAL require_secure_transport = OFF"));
    try {
      const managed = ops("db-verify.js");
      expect(managed.output).toContain("NOTE  require_secure_transport is OFF");
      expect(managed.code).toBe(0);
    } finally {
      await asRoot((c) => c.query("SET GLOBAL require_secure_transport = ON"));
    }
  });

  describe("the application in production mode", () => {
    let app: ChildProcess;
    let output = "";
    const throughNetwork = () => ({ DB_PORT: String(PROXY_PORT) });

    const request = (
      path: string,
      options: { method?: string; headers?: Record<string, string>; body?: string } = {},
    ) =>
      new Promise<{ status: number; headers: http.IncomingHttpHeaders; text: string }>((resolve, reject) => {
        const outgoing = http.request(
          {
            host: "127.0.0.1",
            port: APP_PORT,
            path,
            method: options.method ?? "GET",
            headers: { "x-forwarded-proto": "https", "x-forwarded-for": "203.0.113.9", ...options.headers },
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

    const signIn = async () => {
      const page = await request("/adm-0123456789abcdef");
      if (page.status !== 200) return page.status;
      const cookie = (page.headers["set-cookie"] ?? []).map((c) => c.split(";")[0]).join("; ");
      const token = /name="_csrf" value="([^"]+)"/.exec(page.text)![1].replace(/&#x3D;/g, "=");
      const body = new URLSearchParams({
        _csrf: token,
        loginIdentifier: "owner@example.test",
        password: "Owner-password-1",
      }).toString();
      return (
        await request("/adm-0123456789abcdef", {
          method: "POST",
          body,
          headers: { cookie, "content-type": "application/x-www-form-urlencoded" },
        })
      ).status;
    };

    const start = async () => {
      app = spawn(process.execPath, [join(buildDir, "main.js")], {
        env: { ...settings(), ...throughNetwork() },
        cwd: work,
      });
      app.stderr!.on("data", (chunk) => (output += chunk));
      app.stdout!.on("data", (chunk) => (output += chunk));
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
        app.once("exit", () => done());
        app.kill();
      });
    const startupFailure = (env: NodeJS.ProcessEnv = {}) => {
      const result = node([join(buildDir, "main.js")], env);
      expect(result.code).toBe(1);
      expect(result.output).not.toContain(PASSWORDS.APP_DB_PASSWORD);
      return result.output;
    };

    beforeAll(async () => {
      await connectNetwork();
      expect(node([join(buildDir, "cli/bootstrap-admin.js")]).code).toBe(0);
      await start();
    });
    afterAll(async () => {
      await stop();
      await cutNetwork();
    });

    it("signs a user in across the network", async () => {
      expect(await signIn()).toBe(303);
    });

    it("recovers after the database server restarts, and authenticates again", async () => {
      await stopDatabase();
      expect(await signIn()).toBe(500);
      await startDatabase();
      expect(await signIn()).toBe(303);
      // A new process needs full caching_sha2_password authentication: the
      // server's cache was emptied by the restart.
      await stopDatabase();
      await startDatabase();
      await stop();
      await start();
      expect(await signIn()).toBe(303);
    });

    it("recovers after the network drops every connection", async () => {
      await cutNetwork();
      expect(await signIn()).toBe(500);
      await connectNetwork();
      expect(await signIn()).toBe(303);
    });

    it("will not start when the server certificate does not match the name", async () => {
      await useCertificate("wrong-name");
      try {
        expect(startupFailure()).toContain("HANDSHAKE_SSL_ERROR");
        expect(ops("db-verify.js").code).toBe(1);
        expect(ops("backup.js").output).toContain("backup_failed");
      } finally {
        await useCertificate("server");
      }
    });

    it("will not start when the certificate authority is wrong or unknown", () => {
      const other = readFileSync(join(work, "other-ca.pem"), "utf8");
      expect(startupFailure({ DB_SSL_CA_CERT: other })).toContain("Database connection failed");
      // Without a configured authority only publicly trusted ones are accepted.
      expect(startupFailure({ DB_SSL_CA_CERT: "" })).toContain("Database connection failed");
      expect(ops("db-verify.js", [], { DB_SSL_CA_CERT: "" }).code).toBe(1);
    });

    it("will not fall back to clear text when the server offers no TLS", async () => {
      await stopDatabase();
      await startDatabase(["--tls-version=", "--require-secure-transport=OFF"]);
      try {
        expect(startupFailure()).toContain("HANDSHAKE_NO_SSL_SUPPORT");
      } finally {
        await stopDatabase();
        await startDatabase();
      }
    });

    it.each([
      [{ DB_SSL_MODE: "disabled" }, "DB_SSL_MODE"],
      [{ DB_SSL_MODE: "required" }, "DB_SSL_MODE"],
      [{ DB_SSL_MODE: "disabled", NODE_ENV: "development" }, "DB_SSL_MODE"],
      [{ DB_SSL_CA_CERT: "not a certificate" }, "DB_SSL_CA_CERT"],
      [{ DB_USERNAME: "root" }, "DB_USERNAME"],
    ])("rejects the configuration %o at startup", (env, setting) => {
      expect(startupFailure(env)).toContain(setting);
    });

    it("logs no secrets", () => {
      for (const secret of [PASSWORDS.APP_DB_PASSWORD, "Owner-password-1", "BEGIN CERTIFICATE"]) {
        expect(output).not.toContain(secret);
      }
    });
  });

  it("backs up over verified TLS and restores an identical copy", async () => {
    const backup = ops("backup.js");
    expect(backup.output).toContain("backup_succeeded");
    expect(backup.code).toBe(0);
    expect(ops("backup-check.js").code).toBe(0);
    const [name] = readdirSync(join(work, "backups")).filter((entry) => entry.endsWith(".enc"));
    const restored = ops("restore.js", ["--file", join(work, "backups", name), "--target", "rb_restore_hosted"]);
    expect(restored.output).toContain("RESTORED rb_restore_hosted");
    expect(restored.code).toBe(0);
    await asRoot(async (c) => {
      const [tables] = await c.query<any[]>(
        "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = ?",
        [DB_NAME],
      );
      // The application is stopped, so source and copy must be identical.
      for (const { name: table } of tables) {
        const [a] = await c.query<any[]>(`CHECKSUM TABLE ${DB_NAME}.\`${table}\``);
        const [b] = await c.query<any[]>(`CHECKSUM TABLE rb_restore_hosted.\`${table}\``);
        expect([table, b[0].Checksum]).toEqual([table, a[0].Checksum]);
      }
    });
  });
});
