import { MAX_ANONYMOUS_SESSIONS, SessionService } from "../../src/auth/session.service";
import { SessionRecord } from "../../src/auth/session-record.entity";
import { deriveSessionTokenLookupKey } from "../../src/config/env.validation";
import { ADMIN, book, Client, day, Harness, makeGuest, makeRoom, STAFF, startHarness, suite } from "./harness";

jest.setTimeout(120_000);

const ZERO = "00000000-0000-4000-8000-000000000009";

const ADMIN_GETS = [
  "/settings",
  "/rooms",
  "/rooms/new",
  `/rooms/${ZERO}/edit`,
  `/rooms/${ZERO}/prices/new`,
  `/rooms/${ZERO}/prices/${ZERO}/edit`,
  `/rooms/${ZERO}/prices/${ZERO}/delete`,
  `/rooms/${ZERO}/deactivate`,
  "/cancellation-policies",
  "/cancellation-policies/new",
  `/cancellation-policies/${ZERO}/edit`,
  "/staff",
  "/staff/new",
  `/staff/${ZERO}/edit`,
  "/activity-log",
  "/reports/ca",
  "/reports/ca/download",
];
const ADMIN_POSTS = [
  "/settings",
  "/rooms",
  `/rooms/${ZERO}`,
  `/rooms/${ZERO}/status`,
  `/rooms/${ZERO}/prices`,
  `/rooms/${ZERO}/prices/${ZERO}`,
  `/rooms/${ZERO}/prices/${ZERO}/delete`,
  "/cancellation-policies",
  `/cancellation-policies/${ZERO}`,
  `/cancellation-policies/${ZERO}/status`,
  `/cancellation-policies/${ZERO}/default`,
  "/staff",
  `/staff/${ZERO}`,
  `/staff/${ZERO}/password`,
];
const SHARED_GETS = [
  "/",
  "/payments",
  `/bookings/${ZERO}/bill`,
  "/bookings",
  "/bookings/availability",
  "/bookings/rooms",
  "/bookings/created",
  "/bookings/new",
  "/bookings/walk-in",
  `/bookings/${ZERO}`,
  `/bookings/${ZERO}/check-out`,
  `/bookings/${ZERO}/cancel`,
  `/bookings/${ZERO}/no-show`,
  `/bookings/${ZERO}/edit`,
  `/bookings/${ZERO}/extend`,
  `/bookings/${ZERO}/early-check-out`,
  `/bookings/${ZERO}/food-notes`,
  `/bookings/${ZERO}/payments/new`,
  "/guests",
  "/guests/new",
  `/guests/${ZERO}`,
  `/guests/${ZERO}/edit`,
  "/account/password",
  "/logout",
];
const SHARED_POSTS = [
  "/bookings",
  "/bookings/walk-in",
  `/bookings/${ZERO}/check-in`,
  `/bookings/${ZERO}/check-out`,
  `/bookings/${ZERO}/cancel`,
  `/bookings/${ZERO}/no-show`,
  `/bookings/${ZERO}/edit`,
  `/bookings/${ZERO}/extend`,
  `/bookings/${ZERO}/early-check-out`,
  `/bookings/${ZERO}/food-notes`,
  `/bookings/${ZERO}/food-notes/${ZERO}`,
  `/bookings/${ZERO}/food-notes/${ZERO}/delete`,
  `/bookings/${ZERO}/payments`,
  "/guests",
  `/guests/${ZERO}`,
  `/guests/${ZERO}/status`,
  `/guests/${ZERO}/preferences`,
  `/guests/${ZERO}/preferences/${ZERO}`,
  `/guests/${ZERO}/preferences/${ZERO}/delete`,
  `/bookings/${ZERO}/invoice`,
  "/logout",
  "/account/password",
];

suite("security regression", () => {
  let h: Harness;
  let admin: Client;
  let staff: Client;

  beforeAll(async () => {
    h = await startHarness();
    admin = await h.admin();
    staff = await h.staff();
  });
  afterAll(async () => h?.close());

  describe("anonymous access", () => {
    it.each([...ADMIN_GETS, ...SHARED_GETS])("GET %s redirects to login", async (path) => {
      const response = await h.client().get(path);
      expect(response.status).toBe(302);
      expect(response.location).toBe("/login");
    });
    it.each([...ADMIN_POSTS, ...SHARED_POSTS])("POST %s is refused", async (path) => {
      const response = await h.client().post(path);
      expect([302, 403]).toContain(response.status);
    });
  });

  describe("staff cannot use administrator routes", () => {
    it.each(ADMIN_GETS)("GET %s is 403", async (path) => {
      expect((await staff.get(path)).status).toBe(403);
    });
    it.each(ADMIN_POSTS)("POST %s is 403", async (path) => {
      await staff.get("/");
      expect((await staff.post(path)).status).toBe(403);
    });
    it.each(["/ROOMS", "//rooms", "/%72ooms", "/rooms/", "/x/../rooms", "/staff%2Fnew"])(
      "path variant %s does not reach admin content",
      async (path) => {
        expect((await staff.get(path)).status).not.toBe(200);
      },
    );
  });

  describe("CSRF", () => {
    it.each([...ADMIN_POSTS, ...SHARED_POSTS])("POST %s without a token is 403", async (path) => {
      const client = await h.admin();
      client.token = "";
      expect((await client.request("POST", path, {})).status).toBe(403);
    });
    it("rejects a token that belongs to another session", async () => {
      await admin.get("/guests/new");
      await staff.get("/guests/new");
      const response = await admin.request("POST", "/guests", {
        _csrf: staff.token,
        action: "create",
        fullName: "Cross Session",
      });
      expect(response.status).toBe(403);
    });
  });

  describe("sessions and cookies", () => {
    it("sets HttpOnly and SameSite on the session cookie", async () => {
      const response = await h.client().get("/login/admin");
      const cookie = response.headers.getSetCookie().join(";");
      expect(cookie).toMatch(/HttpOnly/);
      expect(cookie).toMatch(/SameSite=Lax/);
    });
    it("rotates the session identifier at login", async () => {
      const client = h.client();
      await client.get("/login/admin");
      const before = client.cookies.get("rbs_session");
      await client.post("/login/admin", { loginIdentifier: ADMIN.login, password: ADMIN.password });
      expect(client.cookies.get("rbs_session")).not.toBe(before);
    });
    it("cannot replay a cookie after logout", async () => {
      const client = await h.admin();
      const stolen = client.cookies.get("rbs_session") as string;
      await client.get("/logout");
      expect((await client.post("/logout")).status).toBe(303);
      const replay = h.client();
      replay.cookies.set("rbs_session", stolen);
      expect((await replay.get("/")).status).toBe(302);
    });
    it("expires an idle session", async () => {
      const client = await h.admin();
      await h.sql(
        "UPDATE session_records SET last_activity_at = UTC_TIMESTAMP(3) - INTERVAL 31 MINUTE WHERE revoked_at IS NULL",
      );
      expect((await client.get("/")).status).toBe(302);
      admin = await h.admin();
      staff = await h.staff();
    });
    it("rejects a forged session cookie", async () => {
      const client = h.client();
      client.cookies.set("rbs_session", "A".repeat(43));
      expect((await client.get("/")).status).toBe(302);
    });
    it("rejects the wrong role on each portal", async () => {
      expect((await h.client().login(STAFF.login, STAFF.password, "admin")).status).toBe(401);
      expect((await h.client().login(ADMIN.login, ADMIN.password, "staff")).status).toBe(401);
    });
    it("removes unusable anonymous sessions and caps the rest, leaving signed-in ones", async () => {
      const count = async (where: string) =>
        Number((await h.sql(`SELECT COUNT(*) n FROM session_records WHERE ${where}`))[0].n);
      for (let i = 0; i < 5; i += 1) await h.client().get("/login/staff");
      // Idle, expired and revoked anonymous rows, and one idle signed-in row.
      await h.sql(
        "UPDATE session_records SET last_activity_at = DATE_SUB(last_activity_at, INTERVAL 2 HOUR) " +
          "WHERE mode = 'anonymous'",
      );
      const signedIn = await count("mode <> 'anonymous'");
      expect(signedIn).toBeGreaterThan(0);
      // A new service instance cleans up on its first sign-in page.
      const sessions = () =>
        new SessionService(h.db.getRepository(SessionRecord), deriveSessionTokenLookupKey("x".repeat(40)), {
          session: { idleTimeoutSeconds: 1800, absoluteTimeoutSeconds: 43200 },
        } as never);
      await sessions().createAnonymous({} as never);
      expect(await count("mode = 'anonymous'")).toBe(1);
      expect(await count("mode <> 'anonymous'")).toBe(signedIn);

      // Over the cap, the oldest anonymous rows go.
      await h.sql(`INSERT INTO session_records
          (id, session_token_hash, public_token_id, csrf_secret, staff_account_id, mode,
           created_at, last_activity_at, absolute_expires_at)
        WITH RECURSIVE n AS (SELECT 1 i UNION ALL SELECT i + 1 FROM n WHERE i < ${MAX_ANONYMOUS_SESSIONS + 50})
        SELECT /*+ SET_VAR(cte_max_recursion_depth = 100000) */
          UUID(), UNHEX(SHA2(CONCAT('cap', i), 256)), UUID(), RANDOM_BYTES(32),
          NULL, 'anonymous', UTC_TIMESTAMP(3), UTC_TIMESTAMP(3), DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 1 HOUR) FROM n`);
      await sessions().createAnonymous({} as never);
      expect(await count("mode = 'anonymous'")).toBe(MAX_ANONYMOUS_SESSIONS);
      expect(await count("mode <> 'anonymous'")).toBe(signedIn);
    });
  });
  describe("input handling", () => {
    it("escapes stored script in guest, preference and note pages", async () => {
      const payload = `<script>alert(1)</script>"'><img src=x onerror=alert(2)>`;
      const room = await makeRoom(h, admin);
      const guest = await makeGuest(h, staff, payload);
      const booking = await book(h, staff, guest.id, room.id);
      await staff.get(`/guests/${guest.id}`);
      await staff.post(`/guests/${guest.id}/preferences`, { intent: "create", category: "general", details: payload });
      await staff.get(`/bookings/${booking.id}/food-notes`);
      await staff.post(`/bookings/${booking.id}/food-notes`, {
        intent: "create",
        noteText: payload,
        serviceDate: day(0),
      });
      for (const path of [
        "/",
        "/guests",
        `/guests/${guest.id}`,
        `/guests/${guest.id}/edit`,
        "/bookings",
        `/bookings/${booking.id}`,
        `/bookings/${booking.id}/bill`,
        "/bookings/new",
        `/bookings/${booking.id}/food-notes`,
      ]) {
        const page = await staff.get(path);
        expect(page.status).toBe(200);
        expect(page.text).not.toContain("<script>alert(1)");
        expect(page.text).not.toContain("<img src=x");
      }
    });
    it("treats SQL metacharacters as text", async () => {
      for (const q of ["' OR '1'='1", "'; DROP TABLE guests;-- ", "\\", "%27%20OR%201=1"]) {
        const page = await staff.get(`/guests?q=${encodeURIComponent(q)}`);
        expect(page.status).toBe(200);
      }
      expect((await h.sql("SHOW TABLES LIKE 'guests'")).length).toBe(1);
    });
    it("treats LIKE wildcards in search literally", async () => {
      await makeGuest(h, staff, "Wildcard Person");
      const page = await staff.get(`/guests?q=${encodeURIComponent("%")}`);
      expect(page.text).not.toContain("Wildcard Person");
    });
    it.each([
      "/bookings/abc",
      "/bookings/1%27%20OR%201=1",
      `/bookings/${ZERO}`,
      `/guests/${ZERO}`,
      "/payments?page=abc",
      "/payments?page=-5",
      "/bookings?status=bogus",
      "/activity-log?from=notadate",
      "/bookings/rooms?arrivalDate=x&departureDate=y",
      "/bookings/availability?arrivalDate=2026-02-30&departureDate=2026-03-01&occupants=1",
      "/bookings/created?ids=zzz",
      "/guests?q=a&q=b",
      "/?date=garbage",
      "/assets/..%2f..%2f.env",
      "/assets/%2e%2e/%2e%2e/package.json",
    ])("GET %s does not return a server error or leak internals", async (path) => {
      const response = await admin.get(path);
      expect(response.status).toBeLessThan(500);
      expect(response.text).not.toMatch(/QueryFailedError|node_modules|ER_[A-Z_]+|DB_PASSWORD|\bat .+\.ts:\d+/);
    });
    it("rejects oversized bodies", async () => {
      await staff.get("/guests/new");
      const response = await staff.post("/guests", { action: "create", fullName: "x".repeat(20_000) });
      expect(response.status).toBe(413);
    });
    it("rejects unexpected fields (mass assignment)", async () => {
      await staff.get("/guests/new");
      const response = await staff.post("/guests", { action: "create", fullName: "Mass Assign", isActive: "0" });
      expect(response.status).toBe(400);
    });
    it("sends the browser security headers", async () => {
      const { headers } = await h.client().get("/login/admin");
      expect(headers.get("content-security-policy")).toContain("default-src 'self'");
      expect(headers.get("x-frame-options")).toBe("DENY");
      expect(headers.get("x-content-type-options")).toBe("nosniff");
      expect(headers.get("x-powered-by")).toBeNull();
    });
  });

  describe("brute force", () => {
    it("lets different staff sign in at the same moment from one address", async () => {
      const clients = await Promise.all(
        [ADMIN, STAFF].map(async (who, i) => {
          const client = h.client();
          const portal = i === 0 ? "admin" : "staff";
          await client.get(`/login/${portal}`);
          return { client, who, portal };
        }),
      );
      for (let round = 0; round < 5; round += 1) {
        const results = await Promise.all(
          clients.map(async ({ client, who, portal }) => {
            client.cookies.clear();
            await client.get(`/login/${portal}`);
            return client.post(`/login/${portal}`, { loginIdentifier: who.login, password: who.password });
          }),
        );
        expect(results.map((r) => r.status)).toEqual([303, 303]);
      }
    });
    it("locks an account and address pair after five failures", async () => {
      const results: number[] = [];
      for (let i = 0; i < 7; i += 1) {
        results.push((await h.client().login("victim@example.invalid", "wrong-password", "staff")).status);
      }
      expect(results.slice(0, 4)).toEqual([401, 401, 401, 401]);
      expect(results[6]).toBe(429);
    });
    it("holds the limit under concurrent guessing", async () => {
      const clients = await Promise.all(
        Array.from({ length: 25 }, async () => {
          const client = h.client();
          await client.get("/login/staff");
          return client;
        }),
      );
      const results = await Promise.all(
        clients.map((client) =>
          client.post("/login/staff", { loginIdentifier: "burst@example.invalid", password: "wrong-password" }),
        ),
      );
      expect(results.filter((r) => r.status === 401).length).toBeLessThanOrEqual(5);
      expect(results.filter((r) => r.status >= 500).length).toBe(0);
    });
    it.each(["123456", "12345678", "password123", "Welcome@2026"])(
      "rejects the guessable password %s for new staff",
      async (initialPassword) => {
        await admin.get("/staff/new");
        await admin.post("/staff", {
          intent: "create",
          loginIdentifier: "weak@example.invalid",
          displayName: "Weak",
          role: "Staff",
          status: "active",
          initialPassword,
        });
        const rows = await h.sql("SELECT 1 FROM staff_accounts WHERE login_identifier = 'weak@example.invalid'");
        expect(rows.length).toBe(0);
      },
    );
  });
});

suite("private login addresses", () => {
  let h: Harness;
  const adminPath = "/qa-admin-0123456789abcdef";
  const staffPath = "/qa-staff-0123456789abcdef";
  beforeAll(async () => {
    h = await startHarness({ ADMIN_LOGIN_PATH: adminPath, STAFF_LOGIN_PATH: staffPath });
  });
  afterAll(async () => h?.close());

  it.each(["/login", "/login/admin", "/login/staff", "/", "/rooms"])("hides %s from strangers", async (path) => {
    expect((await h.client().get(path)).status).toBe(404);
  });
  it("tells browsers not to cache signed-in pages", async () => {
    const client = h.client();
    await client.get(adminPath);
    await client.post(adminPath, { loginIdentifier: ADMIN.login, password: ADMIN.password });
    for (const path of ["/", "/guests", "/bookings", "/payments"]) {
      expect((await client.get(path)).headers.get("cache-control")).toMatch(/no-store/);
    }
  });
  it("signs in through the private address", async () => {
    const client = h.client();
    expect((await client.get(adminPath)).status).toBe(200);
    const response = await client.post(adminPath, { loginIdentifier: ADMIN.login, password: ADMIN.password });
    expect(response.status).toBe(303);
    expect((await client.get("/")).status).toBe(200);
  });
});
