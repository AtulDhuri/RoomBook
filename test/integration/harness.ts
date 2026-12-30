/**
 * Integration harness: runs the real application in-process against a
 * throwaway MySQL database. It refuses to run against port 3306 or any
 * database whose name does not start with "qa_".
 *
 * The application connects as it should in production: an account limited to
 * SELECT, INSERT, UPDATE and DELETE, authenticated with caching_sha2_password
 * over verified TLS. Migrations and test fixtures use a separate account.
 *
 * Required environment: QA_DB_PORT, QA_DB_ROOT_PASSWORD (may be empty),
 * and optionally QA_DB_HOST, QA_DB_ROOT_USER.
 */
import "reflect-metadata";
import { join } from "node:path";
import { NestFactory } from "@nestjs/core";
import { NestExpressApplication } from "@nestjs/platform-express";
import { createConnection } from "mysql2/promise";
import { DataSource } from "typeorm";
import {
  registerAdminPathAuthorizationMiddleware,
  registerLegacyAdminRedirectMiddleware,
} from "../../src/auth/admin-path-authorization.middleware";
import { createHiddenLoginMiddleware, readLoginPaths } from "../../src/auth/hidden-login";
import { PasswordService } from "../../src/auth/password.service";
import { registerSessionMiddleware } from "../../src/auth/session.middleware";
import { SessionRecord } from "../../src/auth/session-record.entity";
import { SessionService } from "../../src/auth/session.service";
import { AppModule } from "../../src/app.module";
import { configureCommonHttp } from "../../src/common/http/common-http.setup";
import { configureDesktopOnly } from "../../src/common/http/desktop-only";
import { configureHandlebarsViews } from "../../src/common/views/handlebars-view";
import { loadValidatedEnvironment } from "../../src/config/env.validation";
import { createDataSource } from "../../src/database/data-source";

export const QA_ENABLED = Boolean(process.env.QA_DB_PORT);
export const suite = QA_ENABLED ? describe : describe.skip;

export const ADMIN = { login: "qa.admin@example.invalid", password: "Qa-admin-pass-1" };
export const STAFF = { login: "qa.staff@example.invalid", password: "Qa-staff-pass-1" };

export interface Res {
  status: number;
  location: string;
  text: string;
  headers: Headers;
  json: any;
}

/** A browser-like client with a cookie jar. Redirects are not followed. */
export class Client {
  cookies = new Map<string, string>();
  token = "";
  /** Hidden one-time key of the last payment form loaded, as a browser holds it. */
  submissionKey = "";

  constructor(readonly base: string) {}

  async request(
    method: string,
    path: string,
    body?: Record<string, string | string[]> | string,
    headers: Record<string, string> = {},
  ): Promise<Res> {
    const form =
      typeof body === "string"
        ? body
        : body &&
          new URLSearchParams(
            Object.entries(body).flatMap(([k, v]) =>
              (Array.isArray(v) ? v : [v]).map((item) => [k, item] as [string, string]),
            ),
          ).toString();
    const response = await fetch(this.base + path, {
      method,
      redirect: "manual",
      body: form,
      headers: {
        ...(form !== undefined ? { "content-type": "application/x-www-form-urlencoded" } : {}),
        ...(this.cookies.size ? { cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ") } : {}),
        ...headers,
      },
    });
    for (const line of response.headers.getSetCookie()) {
      const [pair] = line.split(";");
      const index = pair.indexOf("=");
      const value = pair.slice(index + 1);
      if (value) this.cookies.set(pair.slice(0, index), value);
      else this.cookies.delete(pair.slice(0, index));
    }
    const text = await response.text();
    const token = /name="_csrf" value="([^"]+)"/.exec(text);
    if (token) this.token = token[1].replace(/&#x3D;/g, "=");
    const key = /name="submissionKey" value="([^"]+)"/.exec(text);
    if (key) this.submissionKey = key[1];
    let json: any;
    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }
    return {
      status: response.status,
      location: response.headers.get("location") ?? "",
      text,
      headers: response.headers,
      json,
    };
  }

  get(path: string, headers?: Record<string, string>) {
    return this.request("GET", path, undefined, headers);
  }

  post(path: string, fields: Record<string, string | string[]> = {}, headers?: Record<string, string>) {
    return this.request("POST", path, { _csrf: this.token, ...fields }, headers);
  }

  async login(login: string, password: string, portal: "admin" | "staff"): Promise<Res> {
    await this.get(`/login/${portal}`);
    const response = await this.post(`/login/${portal}`, { loginIdentifier: login, password });
    if (response.status === 303) await this.get(response.location);
    return response;
  }
}

export interface Harness {
  base: string;
  db: DataSource;
  /** Separate account with schema rights, for fixtures and test queries. */
  adminDb: DataSource;
  database: string;
  app: NestExpressApplication;
  client(): Client;
  admin(): Promise<Client>;
  staff(): Promise<Client>;
  sql<T = any>(query: string, params?: unknown[]): Promise<T[]>;
  close(): Promise<void>;
}

export async function startHarness(extraEnv: Record<string, string> = {}): Promise<Harness> {
  const port = Number(process.env.QA_DB_PORT);
  if (!port || port === 3306) throw new Error("QA_DB_PORT must be an isolated, non-3306 server.");
  const host = process.env.QA_DB_HOST ?? "127.0.0.1";
  const user = process.env.QA_DB_ROOT_USER ?? "root";
  const password = process.env.QA_DB_ROOT_PASSWORD ?? "";
  const database = `qa_run_${process.pid}_${Date.now()}`;

  const root = await createConnection({ host, port, user, password });
  await root.query(`CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await root.end();

  const env: NodeJS.ProcessEnv = {
    NODE_ENV: "test",
    PORT: "3999",
    DB_HOST: host,
    DB_PORT: String(port),
    DB_NAME: database,
    DB_USERNAME: user,
    DB_PASSWORD: password || "unused",
    SESSION_SECRET: "qa-synthetic-session-secret-0123456789abcdef",
    COOKIE_SECURE: "false",
    LOGIN_IP_MAX_FAILURES: "1000",
    ...extraEnv,
  };
  // A passwordless root on the throwaway server needs a real app login.
  const appUser = "qa_harness";
  const grant = await createConnection({ host, port, user, password });
  await grant.query(
    `CREATE USER IF NOT EXISTS '${appUser}'@'%' IDENTIFIED WITH mysql_native_password BY 'qa-harness-pw'`,
  );
  await grant.query(`GRANT ALL ON \`qa\\_%\`.* TO '${appUser}'@'%'`);
  const restricted = "qa_app";
  await grant.query(
    `CREATE USER IF NOT EXISTS '${restricted}'@'%' IDENTIFIED WITH caching_sha2_password ` +
      "BY 'qa-app-password-0001' REQUIRE SSL",
  );
  await grant.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON \`${database}\`.* TO '${restricted}'@'%'`);
  const [[{ datadir }]] = (await grant.query("SELECT @@datadir AS datadir")) as any;
  await grant.end();

  const migrator = createDataSource(
    loadValidatedEnvironment({ ...env, DB_USERNAME: appUser, DB_PASSWORD: "qa-harness-pw" }).config,
  );
  env.DB_USERNAME = restricted;
  env.DB_PASSWORD = "qa-app-password-0001";
  env.DB_SSL_MODE = "verify_ca";
  env.DB_SSL_CA = join(datadir, "ca.pem");
  const validated = loadValidatedEnvironment(env);
  await migrator.initialize();
  await migrator.runMigrations();

  const passwords = new PasswordService();
  for (const [account, role, name] of [
    [ADMIN, "Admin", "QA Admin"],
    [STAFF, "Staff", "QA Staff"],
  ] as const) {
    await migrator.query(
      `INSERT INTO staff_accounts (id, login_identifier, login_display, display_name, password_hash, role,
         is_active, must_change_password, created_at, updated_at)
       VALUES (UUID(), ?, ?, ?, ?, ?, 1, 0, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))`,
      [account.login, account.login, name, await passwords.hash(account.password), role],
    );
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(validated), {
    bodyParser: false,
    logger: ["error"],
  });
  configureCommonHttp(app);
  configureDesktopOnly(app, validated.config);
  configureHandlebarsViews(app, { viewsDirectory: join(__dirname, "..", "..", "views") });
  const adapter = app.getHttpAdapter();
  const db = app.get(DataSource, { strict: false });
  registerSessionMiddleware(
    adapter,
    new SessionService(db.getRepository(SessionRecord), validated.sessionTokenLookupKey, validated.config),
    validated.config,
  );
  const loginPaths = readLoginPaths(env, false);
  if (loginPaths) {
    app.use(createHiddenLoginMiddleware(loginPaths, validated.sessionTokenLookupKey, false));
  }
  registerAdminPathAuthorizationMiddleware(adapter);
  registerLegacyAdminRedirectMiddleware(adapter);
  await app.listen(0, "127.0.0.1");
  const address = app.getHttpServer().address() as { port: number };
  const base = `http://127.0.0.1:${address.port}`;

  const signedIn = async (who: typeof ADMIN, portal: "admin" | "staff") => {
    const client = new Client(base);
    const response = await client.login(who.login, who.password, portal);
    if (response.status !== 303) throw new Error(`QA ${portal} login failed: ${response.status}`);
    return client;
  };

  return {
    base,
    db,
    adminDb: migrator,
    database,
    app,
    client: () => new Client(base),
    admin: () => signedIn(ADMIN, "admin"),
    staff: () => signedIn(STAFF, "staff"),
    sql: (query, params) => migrator.query(query, params),
    async close() {
      await app.close();
      await migrator.destroy();
      const cleanup = await createConnection({ host, port, user, password });
      await cleanup.query(`DROP DATABASE \`${database}\``);
      await cleanup.end();
    },
  };
}

/** Business date (Asia/Kolkata) offset by a number of days. */
export function day(offset = 0): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export const POLICY_ID = "00000000-0000-4000-8000-000000000001";

let sequence = 0;

export async function makeRoom(h: Harness, admin: Client, rate = "1000.00", capacity = "3") {
  const number = `Q${++sequence}`;
  await admin.get("/rooms/new");
  const response = await admin.post("/rooms", {
    action: "create",
    roomNumber: number,
    roomType: "Deluxe",
    capacity,
    baseNightlyRate: rate,
  });
  const [row] = await h.sql("SELECT id FROM rooms WHERE room_number = ?", [number]);
  if (!row) throw new Error(`Room was not created: ${response.status} ${response.text.slice(0, 300)}`);
  return { id: row.id as string, number };
}

export async function makeGuest(h: Harness, client: Client, name = `Guest ${++sequence}`) {
  await client.get("/guests/new");
  await client.post("/guests", { action: "create", fullName: name, phone: "9000000000" });
  const [row] = await h.sql("SELECT id FROM guests WHERE full_name = ? ORDER BY created_at DESC", [name]);
  return { id: row.id as string, name };
}

export function bookingFields(guestId: string, roomId: string | string[], from = 0, to = 2) {
  return {
    action: "create",
    guestId,
    roomId,
    arrivalDate: day(from),
    departureDate: day(to),
    adultCount: "1",
    childCount: "0",
    cancellationPolicyId: POLICY_ID,
  };
}

export async function book(h: Harness, client: Client, guestId: string, roomId: string, from = 0, to = 2) {
  await client.get("/bookings/new");
  const response = await client.post("/bookings", bookingFields(guestId, roomId, from, to), {
    accept: "application/json",
  });
  const [row] = await h.sql("SELECT id FROM bookings WHERE room_id = ? ORDER BY created_at DESC, id LIMIT 1", [roomId]);
  return { response, id: row?.id as string };
}

export async function pay(client: Client, bookingId: string, amount: string, reference = "") {
  await client.get(`/bookings/${bookingId}/payments/new`);
  return client.post(
    `/bookings/${bookingId}/payments`,
    { intent: "record", amount, method: "cash", externalReference: reference, submissionKey: client.submissionKey },
    { accept: "application/json" },
  );
}

/** Records a payment like a recent one: the warning appears first and is confirmed. */
export async function payAgain(client: Client, bookingId: string, amount: string) {
  const warning = await pay(client, bookingId, amount);
  const earlier = /name="confirmDuplicate" value="([0-9a-f-]{36})"/.exec(warning.text);
  if (warning.status !== 200 || !earlier) throw new Error("Expected a duplicate warning: " + warning.status);
  return client.post(
    `/bookings/${bookingId}/payments`,
    {
      intent: "record",
      amount,
      method: "cash",
      externalReference: "",
      submissionKey: client.submissionKey,
      confirmDuplicate: earlier[1],
    },
    { accept: "application/json" },
  );
}
