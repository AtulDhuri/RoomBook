/** Desktop-only access and the possible-duplicate-payment warning. */
import { bookingFields, Client, Harness, makeGuest, makeRoom, startHarness, suite } from "./harness";

jest.setTimeout(180_000);
const json = { accept: "application/json" };
const PHONE = {
  "user-agent":
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " +
    "Version/17.0 Mobile/15E148 Safari/604.1",
};

suite("customer trial", () => {
  let h: Harness;
  let admin: Client;
  let staff: Client;
  beforeAll(async () => {
    h = await startHarness();
    admin = await h.admin();
    staff = await h.staff();
  });
  afterAll(async () => h?.close());

  const count = async (table: string, where = "1", params: unknown[] = []) =>
    Number((await h.sql(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`, params))[0].n);

  describe("phones", () => {
    it.each(["/", "/login/admin", "/login/staff", "/bookings", "/guests", "/rooms", "/no-such-page"])(
      "get only the notice for %s, even when signed in",
      async (path) => {
        const response = await admin.get(path, PHONE);
        expect(response.status).toBe(200);
        expect(response.text).toContain("Desktop Version Required");
        expect(response.text).not.toMatch(/<form|_csrf|QA Admin|site-navigation/);
        expect(response.headers.get("cache-control")).toBe("no-store");
      },
    );

    it("cannot submit a form, and no session or record is created", async () => {
      const sessions = await count("session_records");
      const anonymous = h.client();
      await anonymous.get("/login/staff", PHONE);
      expect(anonymous.cookies.size).toBe(0);
      expect((await anonymous.post("/login/staff", {}, PHONE)).status).toBe(403);
      await admin.get("/guests/new");
      const blocked = await admin.post("/guests", { action: "create", fullName: "From Phone" }, PHONE);
      expect(blocked.status).toBe(403);
      expect(await count("guests", "full_name = 'From Phone'")).toBe(0);
      expect(await count("session_records")).toBe(sessions);
    });

    it("leave desktop requests as they were", async () => {
      expect((await admin.get("/bookings")).text).toContain("site-navigation");
      expect((await h.client().get("/assets/css/app.css", PHONE)).status).toBe(200);
    });
  });

  describe("possible duplicate payment", () => {
    const newBooking = async () => {
      const room = await makeRoom(h, admin);
      const guest = await makeGuest(h, staff);
      await staff.get("/bookings/new");
      expect((await staff.post("/bookings", bookingFields(guest.id, room.id), json)).status).toBe(303);
      const [row] = await h.sql("SELECT id FROM bookings WHERE room_id = ?", [room.id]);
      return row.id as string;
    };
    const form = async (client: Client, id: string, extra: Record<string, string> = {}) => {
      expect((await client.get(`/bookings/${id}/payments/new`)).status).toBe(200);
      return { intent: "record", amount: "300.00", method: "cash", submissionKey: client.submissionKey, ...extra };
    };
    const send = (client: Client, id: string, fields: Record<string, string>) =>
      client.post(`/bookings/${id}/payments`, fields, json);
    const paid = (id: string) => count("payments", "booking_id = ?", [id]);
    const confirmation = (text: string) => /name="confirmDuplicate" value="([0-9a-f-]{36})"/.exec(text)![1];

    it("warns without saving, then records once when confirmed", async () => {
      const id = await newBooking();
      expect((await send(staff, id, await form(staff, id))).status).toBe(303);
      const second = await form(staff, id);
      const warning = await send(staff, id, second);
      expect(warning.status).toBe(200);
      expect(warning.text).toContain("Possible Duplicate Payment");
      expect(warning.text).toContain(
        "A similar payment was recently recorded for this booking. Do you want to record another payment?",
      );
      expect(warning.text).toContain("Record Another Payment");
      expect(await paid(id)).toBe(1);

      const confirmed = { ...second, confirmDuplicate: confirmation(warning.text) };
      expect((await send(staff, id, confirmed)).status).toBe(303);
      // Sending the confirmation again returns the same payment.
      expect((await send(staff, id, confirmed)).status).toBe(303);
      expect(await paid(id)).toBe(2);
    });

    it("warns again when the confirmation names an older or made-up payment", async () => {
      const id = await newBooking();
      await send(staff, id, await form(staff, id));
      const stale = confirmation((await send(staff, id, await form(staff, id))).text);
      await send(staff, id, await form(staff, id, { confirmDuplicate: stale }));
      expect(await paid(id)).toBe(2);
      for (const confirmDuplicate of [stale, "00000000-0000-4000-8000-000000000000", "yes"]) {
        const reply = await send(staff, id, await form(staff, id, { confirmDuplicate }));
        expect([reply.status, reply.text.includes("Possible Duplicate Payment")]).toEqual([200, true]);
      }
      expect(await paid(id)).toBe(2);
    });

    it("lets only one of two tabs through without confirmation", async () => {
      for (let round = 0; round < 5; round += 1) {
        const id = await newBooking();
        const other = await h.staff();
        const [a, b] = [await form(staff, id), await form(other, id)];
        const results = await Promise.all([send(staff, id, a), send(other, id, b)]);
        expect(results.map((r) => r.status).sort()).toEqual([200, 303]);
        expect(await paid(id)).toBe(1);
      }
    });

    it("does not warn for another amount or method, or after 15 minutes", async () => {
      const id = await newBooking();
      expect((await send(staff, id, await form(staff, id))).status).toBe(303);
      expect((await send(staff, id, await form(staff, id, { amount: "301.00" }))).status).toBe(303);
      expect((await send(staff, id, await form(staff, id, { method: "bank_transfer" }))).status).toBe(303);
      await h.sql("UPDATE payments SET paid_at = paid_at - INTERVAL 16 MINUTE WHERE booking_id = ?", [id]);
      expect((await send(staff, id, await form(staff, id))).status).toBe(303);
      expect(await paid(id)).toBe(4);
    });

    it("keeps the balance limit ahead of the warning", async () => {
      const id = await newBooking();
      expect((await send(staff, id, await form(staff, id, { amount: "1500.00" }))).status).toBe(303);
      await staff.get(`/bookings/${id}/payments/new`);
      const over = await send(staff, id, {
        intent: "record",
        amount: "1500.00",
        method: "cash",
        submissionKey: staff.submissionKey,
      });
      expect(over.status).toBe(409);
    });
  });

  it("offers no-show only from the arrival date and an extension link when overdue", async () => {
    const book = async (from: number, to: number) => {
      const room = await makeRoom(h, admin);
      const guest = await makeGuest(h, staff);
      await staff.get("/bookings/new");
      await staff.post("/bookings", bookingFields(guest.id, room.id, from, to), json);
      return (await h.sql("SELECT id FROM bookings WHERE room_id = ?", [room.id]))[0].id as string;
    };
    const future = await book(5, 7);
    expect((await staff.get(`/bookings/${future}`)).text).not.toContain("/no-show");
    const today = await book(0, 2);
    expect((await staff.get(`/bookings/${today}`)).text).toContain(`/bookings/${today}/no-show`);
    await staff.get(`/bookings/${today}`);
    await staff.post(`/bookings/${today}/check-in`, { action: "confirm" }, json);
    expect((await staff.get(`/bookings/${today}/check-out`)).text).not.toContain("departure date has passed");
    await h.sql(
      "UPDATE bookings SET arrival_date = DATE_SUB(arrival_date, INTERVAL 5 DAY), " +
        "departure_date = DATE_SUB(departure_date, INTERVAL 5 DAY) WHERE id = ?",
      [today],
    );
    const overdue = await staff.get(`/bookings/${today}/check-out`);
    expect(overdue.text).toContain("departure date has passed");
    expect(overdue.text).toContain(`href="/bookings/${today}/extend"`);
  });
});
