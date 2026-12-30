/** Server behaviour behind the high-priority browser QA defects D1, D3 and D4. */
import { ADMIN, bookingFields, Client, Harness, makeGuest, makeRoom, STAFF, startHarness, suite } from "./harness";

jest.setTimeout(120_000);
const json = { accept: "application/json" };

suite("high-priority browser defects", () => {
  let h: Harness;
  let admin: Client;
  beforeAll(async () => {
    h = await startHarness();
    admin = await h.admin();
  });
  afterAll(async () => h?.close());

  const expire = (client: Client) =>
    h
      .sql("UPDATE session_records SET revoked_at = UTC_TIMESTAMP(3) WHERE revoked_at IS NULL AND mode <> 'anonymous'")
      .then(() => client);
  const signInAgain = async (client: Client, who = ADMIN, portal: "admin" | "staff" = "admin") => {
    const page = await client.get(`/login/${portal}`);
    const response = await client.post(`/login/${portal}`, { loginIdentifier: who.login, password: who.password });
    return { page, location: response.location };
  };

  it.each(["/guests", "/bookings/rooms?departureDate=2030-01-01", "/rooms"])(
    "answers a script request for %s with SESSION_EXPIRED",
    async (path) => {
      const client = await expire(await h.admin());
      const response = await client.get(path, json);
      expect([response.status, response.json.code]).toEqual([401, "SESSION_EXPIRED"]);
      expect(response.json.message).toBe("Your session has expired. Please sign in again.");
    },
  );

  it("refuses an expired form post without saving, and says why", async () => {
    const client = await h.admin();
    await client.get("/guests/new");
    await expire(client);
    const response = await client.post("/guests", { action: "create", fullName: "Expired Post" }, json);
    expect(response.status).toBe(401);
    expect(await h.sql("SELECT 1 FROM guests WHERE full_name = 'Expired Post'")).toEqual([]);
  });

  it("says the session expired on the sign-in page and returns to the page asked for", async () => {
    const client = await expire(await h.admin());
    expect((await client.get("/guests?q=abc")).location).toBe("/login");
    const { page, location } = await signInAgain(client);
    expect(page.text).toContain("Your session has expired. Please sign in again.");
    expect(location).toBe("/guests?q=abc");
    expect(client.cookies.has("rbs_return")).toBe(false);
  });

  it("shows no expiry message to a first visit, and never sends staff to an administrator page", async () => {
    const client = h.client();
    await client.get("/rooms");
    const { page, location } = await signInAgain(client, STAFF, "staff");
    expect(page.text).not.toContain("Session expired");
    expect(location).toBe("/");
  });

  it("ignores a forged destination", async () => {
    const client = h.client();
    client.cookies.set("rbs_return", `0.${Buffer.from("//evil.example").toString("base64url")}`);
    expect((await signInAgain(client)).location).toBe("/");
  });

  it("keeps CSRF rejection for a signed-in user with a wrong token", async () => {
    const client = await h.admin();
    const response = await client.request(
      "POST",
      "/guests",
      { _csrf: "x".repeat(43), action: "create", fullName: "N" },
      json,
    );
    expect(response.status).toBe(403);
  });

  it("keeps a restricted session out, and offers password change and sign-out", async () => {
    await h.sql("UPDATE staff_accounts SET must_change_password = 1 WHERE login_identifier = ?", [STAFF.login]);
    const client = h.client();
    await client.login(STAFF.login, STAFF.password, "staff");
    for (const path of ["/", "/bookings", "/guests", "/rooms"]) {
      const response = await client.get(path);
      expect(response.status).toBe(403);
      expect(response.text).toContain('href="/account/password"');
      expect(response.text).toContain('href="/logout"');
    }
    await client.get("/account/password");
    expect((await client.post("/guests", { action: "create", fullName: "Bypass" }, json)).status).toBe(403);
    expect((await client.get("/guests", json)).status).toBe(403);
    await h.sql("UPDATE staff_accounts SET must_change_password = 0 WHERE login_identifier = ?", [STAFF.login]);
  });

  describe("a repeated booking submission", () => {
    // Earlier cases revoke every session.
    beforeAll(async () => {
      admin = await h.admin();
    });
    const send = (client: Client, fields: Record<string, string | string[]>) => client.post("/bookings", fields, json);
    const typed = (roomId: string | string[], guestName: string, guestPhone: string) => {
      const { guestId: _omit, ...rest } = bookingFields("x", roomId);
      return { ...rest, guestName, guestPhone };
    };

    it("says the booking exists and makes no second one, for a saved or a typed guest", async () => {
      for (const fields of [
        async () => bookingFields((await makeGuest(h, admin)).id, (await makeRoom(h, admin)).id),
        async () => typed((await makeRoom(h, admin)).id, "Retry Person", "9812345678"),
      ]) {
        const body = await fields();
        await admin.get("/bookings/new");
        expect((await send(admin, body)).status).toBe(303);
        const again = await send(admin, body);
        expect(again.status).toBe(409);
        expect(again.text).toMatch(/This booking already exists: BK-\d{8}-[A-Z]{6}/);
        expect(again.text).not.toContain("Nothing was saved");
        const [{ n }] = await h.sql("SELECT COUNT(*) n FROM bookings WHERE room_id = ?", [body.roomId]);
        expect(Number(n)).toBe(1);
      }
    });

    it("still reports a room taken by a different guest as not booked", async () => {
      const room = await makeRoom(h, admin);
      await admin.get("/bookings/new");
      expect((await send(admin, typed(room.id, "First Guest", "9800000001"))).status).toBe(303);
      // Same name with another phone number is another person.
      const other = await send(admin, typed(room.id, "First Guest", "9800000002"));
      expect(other.status).toBe(409);
      expect(other.text).toContain("Nothing was saved");
    });
  });
});
