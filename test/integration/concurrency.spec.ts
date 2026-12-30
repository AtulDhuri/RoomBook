/**
 * Regression tests for connection-pool starvation (C1) and lock deadlocks (H3).
 * Uses the same throwaway server as the other integration tests.
 */
import { createConnection, Connection } from "mysql2/promise";
import { LoginRateLimitService } from "../../src/auth/login-rate-limit.service";
import { ADMIN, bookingFields, Client, Harness, makeGuest, makeRoom, STAFF, startHarness, suite } from "./harness";

jest.setTimeout(300_000);
const json = { accept: "application/json" };

suite("concurrency", () => {
  let h: Harness;
  let root: Connection;
  let admin: Client;
  const clients: Client[] = [];
  const rooms: string[] = [];
  const guests: string[] = [];

  const deadlocks = async (): Promise<number> => {
    const [rows] = await root.query<any[]>(
      "SELECT `count` AS n FROM information_schema.innodb_metrics WHERE name = 'lock_deadlocks'",
    );
    return Number(rows[0].n);
  };

  /** Every pool connection is idle, nobody is queued, no transaction is open. */
  const expectConnectionsReturned = async () => {
    const pool = (h.db.driver as any).pool;
    expect(pool._connectionQueue.length).toBe(0);
    expect(pool._freeConnections.length).toBe(pool._allConnections.length);
    expect(pool._allConnections.length).toBeLessThanOrEqual(10);
    const [trx] = await root.query<any[]>("SELECT COUNT(*) AS n FROM information_schema.innodb_trx");
    expect(Number(trx[0].n)).toBe(0);
    const [busy] = await root.query<any[]>(
      "SELECT COUNT(*) AS n FROM information_schema.processlist WHERE db = ? AND command <> 'Sleep'",
      [h.database],
    );
    expect(Number(busy[0].n)).toBe(0);
  };

  const expectResponsive = async () => {
    const started = Date.now();
    expect((await h.client().get("/login/staff")).status).toBe(200);
    expect((await admin.get("/bookings/new")).status).toBe(200);
    expect(Date.now() - started).toBeLessThan(5_000);
  };

  const expectNoDoubleBooking = async () => {
    const rows = await h.sql(
      `SELECT a.id FROM bookings a JOIN bookings b
         ON a.room_id = b.room_id AND a.id < b.id
        AND a.status IN ('confirmed','checked_in') AND b.status IN ('confirmed','checked_in')
        AND a.arrival_date < b.departure_date AND b.arrival_date < a.departure_date`,
    );
    expect(rows).toEqual([]);
  };

  const count = async (statuses: { status: number }[]) =>
    statuses.reduce<Record<number, number>>((all, r) => ({ ...all, [r.status]: (all[r.status] ?? 0) + 1 }), {});

  beforeAll(async () => {
    h = await startHarness();
    root = await createConnection({
      host: process.env.QA_DB_HOST ?? "127.0.0.1",
      port: Number(process.env.QA_DB_PORT),
      user: process.env.QA_DB_ROOT_USER ?? "root",
      password: process.env.QA_DB_ROOT_PASSWORD ?? "",
    });
    admin = await h.admin();
    for (let i = 0; i < 25; i += 1) {
      clients.push(await h.staff());
      await clients[i].get("/bookings/new");
      rooms.push((await makeRoom(h, admin)).id);
      guests.push((await makeGuest(h, admin)).id);
    }
  });
  afterAll(async () => {
    await root?.end();
    await h?.close();
  });

  // Each size and round uses its own dates, so every booking should succeed.
  it.each([
    [10, 0],
    [20, 1],
    [25, 2],
  ])("%i simultaneous bookings of different rooms all succeed, five rounds", async (size, block) => {
    const saved = async () =>
      Number((await h.sql("SELECT COUNT(*) AS n FROM bookings WHERE room_id IN (?)", [rooms.slice(0, size)]))[0].n);
    const initial = await saved();
    const before = await deadlocks();
    for (let round = 0; round < 5; round += 1) {
      const from = 1 + (block * 5 + round) * 3;
      const results = await Promise.all(
        clients
          .slice(0, size)
          .map((client, i) => client.post("/bookings", bookingFields(guests[i], rooms[i], from, from + 2), json)),
      );
      expect(await count(results)).toEqual({ 303: size });
      await expectConnectionsReturned();
    }
    expect((await saved()) - initial).toBe(size * 5);
    await expectNoDoubleBooking();
    await expectResponsive();
    process.stdout.write(`BOOKINGS size=${size} rounds=5 deadlocks=${(await deadlocks()) - before}\n`);
  });

  it("25 simultaneous bookings of one room save exactly one, ten rounds", async () => {
    for (let round = 0; round < 10; round += 1) {
      const room = (await makeRoom(h, admin)).id;
      const results = await Promise.all(
        clients.map((client, i) => client.post("/bookings", bookingFields(guests[i], room, 1 + (i % 2), 4), json)),
      );
      expect(await count(results)).toEqual({ 303: 1, 409: 24 });
      expect(results.filter((r) => r.status === 409 && /INVENTORY_LOCK/.test(r.text))).toEqual([]);
      const [{ n }] = await h.sql("SELECT COUNT(*) AS n FROM bookings WHERE room_id = ?", [room]);
      expect(Number(n)).toBe(1);
      await expectConnectionsReturned();
    }
    await expectResponsive();
  });

  it("multi-room bookings listing the same rooms in opposite order never partly save", async () => {
    for (let round = 0; round < 5; round += 1) {
      const pair = [(await makeRoom(h, admin)).id, (await makeRoom(h, admin)).id];
      const results = await Promise.all(
        clients.slice(0, 10).map((client, i) =>
          client.post(
            "/bookings",
            {
              ...bookingFields(guests[i], i % 2 ? [...pair].reverse() : pair, 1, 3),
              adultCount: "2",
            },
            json,
          ),
        ),
      );
      expect(await count(results)).toEqual({ 303: 1, 409: 9 });
      const [{ n }] = await h.sql("SELECT COUNT(*) AS n FROM bookings WHERE room_id IN (?)", [pair]);
      expect(Number(n)).toBe(2);
    }
    await expectConnectionsReturned();
    await expectNoDoubleBooking();
  });

  const anonymous = async (size: number, portal: string) =>
    Promise.all(
      Array.from({ length: size }, async () => {
        const client = h.client();
        await client.get(`/login/${portal}`);
        return client;
      }),
    );
  const signIn = (client: Client, portal: string, loginIdentifier: string, password: string) =>
    client.post(`/login/${portal}`, { loginIdentifier, password });

  it.each([10, 25])("%i simultaneous valid sign-ins of one account all succeed, five rounds", async (size) => {
    const before = await deadlocks();
    for (let round = 0; round < 5; round += 1) {
      const users = await anonymous(size, "staff");
      const results = await Promise.all(users.map((u) => signIn(u, "staff", STAFF.login, STAFF.password)));
      expect(await count(results)).toEqual({ 303: size });
      await expectConnectionsReturned();
    }
    await expectResponsive();
    process.stdout.write(`VALID LOGINS size=${size} deadlocks=${(await deadlocks()) - before}\n`);
  });

  it("25 simultaneous wrong passwords stay within the five-failure limit, five rounds", async () => {
    const before = await deadlocks();
    for (let round = 0; round < 5; round += 1) {
      const login = `burst${round}@example.invalid`;
      const users = await anonymous(25, "staff");
      const results = await Promise.all(users.map((u) => signIn(u, "staff", login, "wrong-password")));
      expect(await count(results)).toEqual({ 401: expect.any(Number), 429: expect.any(Number) });
      expect(results.filter((r) => r.status === 401).length).toBeLessThanOrEqual(5);
      const [{ n }] = await h.sql("SELECT COUNT(*) AS n FROM login_attempt_records WHERE normalized_login = ?", [
        login,
      ]);
      expect(Number(n)).toBe(5);
      await expectConnectionsReturned();
    }
    await expectResponsive();
    process.stdout.write(`INVALID LOGINS deadlocks=${(await deadlocks()) - before}\n`);
  });

  it("valid and invalid sign-ins running together give only 303 and 401", async () => {
    for (let round = 0; round < 5; round += 1) {
      const staffUsers = await anonymous(10, "staff");
      const adminUsers = await anonymous(10, "admin");
      const strangers = await anonymous(10, "staff");
      const wrong = await anonymous(4, "admin");
      await h.sql("DELETE FROM login_attempt_records WHERE normalized_login = ?", [ADMIN.login]);
      const [valid, invalid] = await Promise.all([
        Promise.all([
          ...staffUsers.map((u) => signIn(u, "staff", STAFF.login, STAFF.password)),
          ...adminUsers.map((u) => signIn(u, "admin", ADMIN.login, ADMIN.password)),
        ]),
        Promise.all([
          ...strangers.map((u, i) => signIn(u, "staff", `nobody${round}-${i}@example.invalid`, "wrong-password")),
          ...wrong.map((u) => signIn(u, "admin", ADMIN.login, "wrong-password")),
        ]),
      ]);
      expect(await count(valid)).toEqual({ 303: 20 });
      expect(await count(invalid)).toEqual({ 401: 14 });
    }
    await expectConnectionsReturned();
    await expectResponsive();
  });

  it("holds the address limit exactly across different accounts and addresses", async () => {
    const limiter = new LoginRateLimitService(h.db, {
      loginRateLimit: { accountIpMaxFailures: 5, ipMaxFailures: 20, windowSeconds: 900 },
    } as never);
    for (let round = 0; round < 5; round += 1) {
      const addresses = [1, 2, 3, 4].map((n) => `10.${round}.0.${n}`);
      await Promise.all(
        addresses.flatMap((sourceIp) =>
          Array.from({ length: 30 }, (_, i) =>
            limiter.checkAndRecordFailure({ normalizedLogin: `user${i}@example.invalid`, sourceIp }),
          ),
        ),
      );
      for (const sourceIp of addresses) {
        const [{ n }] = await h.sql("SELECT COUNT(*) AS n FROM login_attempt_records WHERE source_ip = ?", [sourceIp]);
        expect(Number(n)).toBe(20);
      }
    }
    await expectConnectionsReturned();
  });
});
