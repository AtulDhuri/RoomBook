/**
 * Regression tests for room occupancy guards (H1), payment idempotency (H2)
 * and inline guest creation (M1, M2). Uses the same throwaway server as the
 * other integration tests.
 */
import { randomUUID } from "node:crypto";
import { PaymentSubmissionKey1798267582686 } from "../../src/database/migrations/PaymentSubmissionKey1798267582686";
import { book, bookingFields, Client, Harness, makeGuest, makeRoom, startHarness, suite } from "./harness";

jest.setTimeout(300_000);
const json = { accept: "application/json" };

suite("business data integrity", () => {
  let h: Harness;
  let admin: Client;
  let staff: Client;
  const clients: Client[] = [];

  const count = async (table: string, where = "1", params: unknown[] = []) =>
    Number((await h.sql(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`, params))[0].n);
  const statuses = (results: { status: number }[]) => results.map((r) => r.status).sort();

  const newBooking = async (from = 0, to = 2, extra: Record<string, string> = {}, capacity = "3") => {
    const room = await makeRoom(h, admin, "1000.00", capacity);
    const guest = await makeGuest(h, staff);
    await staff.get("/bookings/new");
    const response = await staff.post("/bookings", { ...bookingFields(guest.id, room.id, from, to), ...extra }, json);
    expect(response.status).toBe(303);
    const [row] = await h.sql("SELECT id, booking_reference AS reference FROM bookings WHERE room_id = ?", [room.id]);
    return { room, guest, id: row.id as string, reference: row.reference as string };
  };

  const deactivate = async (roomId: string) => {
    await admin.get(`/rooms/${roomId}/deactivate`);
    return admin.post(`/rooms/${roomId}/status`, { action: "confirm-deactivation", status: "deactivated" }, json);
  };
  const resize = async (room: { id: string; number: string }, capacity: string) => {
    await admin.get(`/rooms/${room.id}/edit`);
    return admin.post(
      `/rooms/${room.id}`,
      { action: "save", roomNumber: room.number, roomType: "Deluxe", capacity, baseNightlyRate: "1000" },
      json,
    );
  };
  const roomRow = async (id: string) =>
    (await h.sql("SELECT is_active AS active, capacity FROM rooms WHERE id = ?", [id]))[0];

  /** Every occupying booking sits in an active room that is large enough. */
  const expectConsistentRooms = async () => {
    expect(
      await h.sql(
        `SELECT b.id FROM bookings b JOIN rooms r ON r.id = b.room_id
       WHERE b.status IN ('confirmed','checked_in')
         AND (r.is_active = 0 OR b.adult_count + b.child_count > r.capacity)`,
      ),
    ).toEqual([]);
  };

  beforeAll(async () => {
    h = await startHarness();
    admin = await h.admin();
    staff = await h.staff();
    for (let i = 0; i < 6; i += 1) {
      clients.push(await h.staff());
      await clients[i].get("/bookings/new");
    }
  });
  afterAll(async () => h?.close());

  describe("H1: rooms in use", () => {
    it.each([[0], [30]])("refuses to deactivate or shrink a room booked from day %i", async (from) => {
      const { room, reference } = await newBooking(from, from + 2, { adultCount: "3" });
      const off = await deactivate(room.id);
      expect(off.status).toBe(409);
      expect(off.text).toContain(reference);
      const small = await resize(room, "2");
      expect(small.status).toBe(409);
      expect(small.text).toContain("3 people");
      expect(await roomRow(room.id)).toEqual({ active: 1, capacity: 3 });
      // A capacity that still fits everyone is allowed.
      expect((await resize(room, "4")).status).toBe(303);
      expect((await resize(room, "3")).status).toBe(303);
    });

    it("protects a checked-in guest, including one who has overstayed", async () => {
      const { room, id } = await newBooking(0, 2);
      await staff.get("/");
      expect((await staff.post(`/bookings/${id}/check-in`, { action: "confirm" }, json)).status).toBe(303);
      await h.sql(
        "UPDATE bookings SET arrival_date = DATE_SUB(arrival_date, INTERVAL 5 DAY), " +
          "departure_date = DATE_SUB(departure_date, INTERVAL 5 DAY) WHERE id = ?",
        [id],
      );
      expect((await deactivate(room.id)).status).toBe(409);
    });

    it("allows both changes once the booking is cancelled", async () => {
      const { room, id } = await newBooking(5, 7, { adultCount: "3" });
      await staff.get(`/bookings/${id}/cancel`);
      expect((await staff.post(`/bookings/${id}/cancel`, { confirm: "yes" }, json)).status).toBe(303);
      expect((await resize(room, "1")).status).toBe(303);
      expect((await deactivate(room.id)).status).toBe(303);
      expect((await roomRow(room.id)).active).toBe(0);
    });

    it("lets only one side win when a booking races a deactivation or a resize", async () => {
      const outcomes = new Set<string>();
      for (let round = 0; round < 20; round += 1) {
        const room = await makeRoom(h, admin);
        const guest = await makeGuest(h, staff);
        const shrink = round % 2 === 1;
        await admin.get(`/rooms/${room.id}/edit`);
        const change = () =>
          shrink
            ? admin.post(
                `/rooms/${room.id}`,
                { action: "save", roomNumber: room.number, roomType: "Deluxe", capacity: "1", baseNightlyRate: "1000" },
                json,
              )
            : admin.post(`/rooms/${room.id}/status`, { action: "confirm-deactivation", status: "deactivated" }, json);
        const create = () =>
          clients[0].post("/bookings", { ...bookingFields(guest.id, room.id), adultCount: "3" }, json);
        // Stagger the start so that each side gets to lock the room first.
        const later = (ms: number, send: () => ReturnType<typeof create>) =>
          new Promise<void>((done) => setTimeout(done, ms)).then(send);
        // Wide enough to cover a database that is some milliseconds away.
        const lead = (Math.floor(round / 2) - 5) * 20;
        const [booked, changed] = await Promise.all([
          later(Math.max(-lead, 0), create),
          later(Math.max(lead, 0), change),
        ]);
        expect([booked.status, changed.status].filter((s) => s === 303)).toHaveLength(1);
        expect([booked.status, changed.status].filter((s) => s >= 500)).toEqual([]);
        outcomes.add(booked.status === 303 ? "booking" : "room");
        await expectConsistentRooms();
      }
      expect([...outcomes].sort()).toEqual(["booking", "room"]);
    });
  });

  describe("H2: repeated payments", () => {
    const form = (submissionKey: string, amount = "500.00", reference = "R-1") => ({
      intent: "record",
      amount,
      method: "cash",
      externalReference: reference,
      submissionKey,
    });
    const send = (client: Client, id: string, fields: Record<string, string>) =>
      client.post(`/bookings/${id}/payments`, fields, json);
    const openForm = async (id: string) => {
      expect((await staff.get(`/bookings/${id}/payments/new`)).status).toBe(200);
      return staff.submissionKey;
    };

    it("issues a new key with every form", async () => {
      const { id } = await newBooking();
      const first = await openForm(id);
      expect(first).toMatch(/^[0-9a-f-]{36}$/);
      expect(await openForm(id)).not.toBe(first);
    });

    it("returns the original result for a repeat and records it once", async () => {
      const { id } = await newBooking();
      const fields = form(await openForm(id));
      const first = await send(staff, id, fields);
      const second = await send(staff, id, fields);
      expect([first.status, second.status]).toEqual([303, 303]);
      expect(second.location).toBe(first.location);
      expect(await count("payments", "booking_id = ?", [id])).toBe(1);
      expect(
        await count(
          "audit_events",
          "action = 'payment_recorded' AND JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.bookingId')) = ?",
          [id],
        ),
      ).toBe(1);
    });

    it("records concurrent copies once, five rounds", async () => {
      for (let round = 0; round < 5; round += 1) {
        const { id } = await newBooking();
        const fields = form(await openForm(id));
        const results = await Promise.all(Array.from({ length: 10 }, () => send(staff, id, fields)));
        expect(statuses(results)).toEqual(Array(10).fill(303));
        expect(await count("payments", "booking_id = ?", [id])).toBe(1);
      }
    });

    it("answers a repeat of the settling payment with the original result", async () => {
      const { id } = await newBooking();
      const fields = form(await openForm(id), "2000.00");
      expect((await send(staff, id, fields)).status).toBe(303);
      expect((await send(staff, id, fields)).status).toBe(303);
      expect(await count("payments", "booking_id = ?", [id])).toBe(1);
    });

    it("keeps separate partial payments from separate forms", async () => {
      const { id } = await newBooking();
      expect((await send(staff, id, form(await openForm(id)))).status).toBe(303);
      // The second identical payment is asked about, then recorded on confirmation.
      const second = form(await openForm(id));
      const warning = await send(staff, id, second);
      const earlier = /name="confirmDuplicate" value="([0-9a-f-]{36})"/.exec(warning.text)![1];
      expect((await send(staff, id, { ...second, confirmDuplicate: earlier })).status).toBe(303);
      expect(await count("payments", "booking_id = ?", [id])).toBe(2);
    });

    it("refuses a used key with different details or another booking", async () => {
      const one = await newBooking();
      const two = await newBooking();
      const key = await openForm(one.id);
      expect((await send(staff, one.id, form(key))).status).toBe(303);
      const changed = await send(staff, one.id, form(key, "600.00"));
      expect(changed.status).toBe(409);
      expect(changed.text).toContain("already recorded");
      expect((await send(staff, two.id, form(key))).status).toBe(409);
      expect(await count("payments", "booking_id IN (?)", [[one.id, two.id]])).toBe(1);
    });

    it("lets one of two bookings win a race for the same key", async () => {
      for (let round = 0; round < 5; round += 1) {
        const one = await newBooking();
        const two = await newBooking();
        const fields = form(await openForm(one.id));
        const results = await Promise.all([send(staff, one.id, fields), send(staff, two.id, fields)]);
        expect(statuses(results)).toEqual([303, 409]);
      }
    });

    it("rejects a submission without a valid key", async () => {
      const { id } = await newBooking();
      await openForm(id);
      for (const key of ["", "nope"]) {
        expect((await send(staff, id, form(key))).status).toBe(400);
      }
      expect(await count("payments", "booking_id = ?", [id])).toBe(0);
    });

    it("does not use up the key when the payment is refused", async () => {
      const { id } = await newBooking();
      const key = await openForm(id);
      expect((await send(staff, id, form(key, "9000.00"))).status).toBe(409);
      expect((await send(staff, id, form(key))).status).toBe(303);
    });

    it("enforces uniqueness in the database and keeps older payments without a key", async () => {
      const { id } = await newBooking();
      expect((await send(staff, id, form(await openForm(id)))).status).toBe(303);
      const copy = (key: string) =>
        h.sql(
          `INSERT INTO payments
             (id, booking_id, amount, currency_code, method, external_reference, paid_at,
              received_by_staff_account_id, created_at, submission_key)
           SELECT UUID(), booking_id, amount, currency_code, method, external_reference, paid_at,
             received_by_staff_account_id, created_at, ${key}
           FROM payments WHERE booking_id = ? LIMIT 1`,
          [id],
        );
      await expect(copy("submission_key")).rejects.toThrow(/UQ_payments_submission_key/);
      await copy("NULL");
      await copy("NULL");
      expect(await count("payments", "booking_id = ?", [id])).toBe(3);
    });
  });

  describe("M1 and M2: guests typed into the booking form", () => {
    const fields = (roomId: string | string[], guestName: string, guestPhone: string) => {
      const { guestId: _omit, ...rest } = bookingFields("x", roomId);
      return { ...rest, guestName, guestPhone };
    };
    const guestsNamed = (name: string) => count("guests", "full_name = ?", [name]);
    const orphans = () =>
      count(
        "guests",
        "full_name LIKE 'Typed %' AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.guest_id = guests.id)",
      );
    const guestAudits = () => count("audit_events", "action = 'guest_created'");

    it.each(["/bookings", "/bookings/walk-in"])("saves one guest for concurrent copies sent to %s", async (path) => {
      for (let round = 0; round < 5; round += 1) {
        const room = await makeRoom(h, admin);
        const name = `Typed Copy ${path.length} ${round}`;
        const { arrivalDate, ...body } = fields(room.id, name, "9111111111");
        const results = await Promise.all(
          clients.map((client) => client.post(path, path === "/bookings" ? { ...body, arrivalDate } : body, json)),
        );
        expect(statuses(results)).toEqual([303, 409, 409, 409, 409, 409]);
        expect(await guestsNamed(name)).toBe(1);
        expect(await count("bookings", "room_id = ?", [room.id])).toBe(1);
      }
      expect(await orphans()).toBe(0);
    });

    it("saves one guest when the form is sent again later", async () => {
      const room = await makeRoom(h, admin);
      const body = fields(room.id, "Typed Later", "9111111112");
      expect((await clients[0].post("/bookings", body, json)).status).toBe(303);
      expect((await clients[0].post("/bookings", body, json)).status).toBe(409);
      expect(await guestsNamed("Typed Later")).toBe(1);
    });

    it("leaves no guest or audit entry when the booking fails", async () => {
      const taken = await newBooking();
      const small = await makeRoom(h, admin, "1000.00", "1");
      const free = await makeRoom(h, admin);
      const off = await makeRoom(h, admin);
      expect((await deactivate(off.id)).status).toBe(303);
      const audits = await guestAudits();
      const failures: [number, Record<string, string | string[]>][] = [
        [409, fields(taken.room.id, "Typed Fail", "9222222222")],
        [409, fields(off.id, "Typed Fail", "9222222222")],
        [409, { ...fields([free.id, taken.room.id], "Typed Fail", "9222222222"), adultCount: "2" }],
        [400, { ...fields(small.id, "Typed Fail", "9222222222"), adultCount: "2" }],
        [404, fields(randomUUID(), "Typed Fail", "9222222222")],
        [404, { ...fields(free.id, "Typed Fail", "9222222222"), cancellationPolicyId: randomUUID() }],
      ];
      for (const [status, body] of failures) {
        expect((await clients[0].post("/bookings", body, json)).status).toBe(status);
      }
      expect(await guestsNamed("Typed Fail")).toBe(0);
      expect(await guestAudits()).toBe(audits);
      expect(await count("bookings", "room_id = ?", [free.id])).toBe(0);
    });

    it("rolls the guest back when a later write in the booking fails", async () => {
      const room = await makeRoom(h, admin);
      await h.sql(
        "CREATE TRIGGER qa_fail BEFORE INSERT ON booking_nightly_rates FOR EACH ROW " +
          "SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'qa forced failure'",
      );
      try {
        const response = await clients[0].post("/bookings", fields(room.id, "Typed Midway", "9333333333"), json);
        expect(response.status).toBe(500);
      } finally {
        await h.sql("DROP TRIGGER qa_fail");
      }
      expect(await guestsNamed("Typed Midway")).toBe(0);
      expect(await count("bookings", "room_id = ?", [room.id])).toBe(0);
    });

    it("keeps separate guests who share a name, and reuses a matching one", async () => {
      const send = async (phone: string) => {
        const room = await makeRoom(h, admin);
        expect((await clients[0].post("/bookings", fields(room.id, "Typed Same Name", phone), json)).status).toBe(303);
      };
      await send("9444444444");
      await send("9555555555");
      expect(await guestsNamed("Typed Same Name")).toBe(2);
      await send("9444444444");
      expect(await guestsNamed("Typed Same Name")).toBe(2);
    });

    it("books several rooms for one new guest", async () => {
      const pair = [(await makeRoom(h, admin)).id, (await makeRoom(h, admin)).id];
      const response = await clients[0].post(
        "/bookings",
        { ...fields(pair, "Typed Pair", "9666666666"), adultCount: "2" },
        json,
      );
      expect(response.status).toBe(303);
      expect(await guestsNamed("Typed Pair")).toBe(1);
      expect(await count("bookings", "room_id IN (?)", [pair])).toBe(2);
    });
  });

  it("availability still excludes booked rooms and includes free ones", async () => {
    const booked = await newBooking(40, 42);
    const free = await makeRoom(h, admin);
    await staff.get("/bookings/new");
    const { arrivalDate, departureDate } = bookingFields("x", "y", 40, 42);
    const options = await staff.get(`/bookings/rooms?arrivalDate=${arrivalDate}&departureDate=${departureDate}`);
    const available = new Map(options.json.rooms.map((r: { id: string; available: boolean }) => [r.id, r.available]));
    expect([available.get(booked.room.id), available.get(free.id)]).toEqual([false, true]);
    expect((await book(h, staff, booked.guest.id, booked.room.id, 42, 43)).response.status).toBe(303);
  });

  it("migration applies to existing payments and reverts cleanly", async () => {
    const before = await count("payments");
    const runner = h.adminDb.createQueryRunner();
    const migration = new PaymentSubmissionKey1798267582686();
    await migration.down(runner);
    await migration.up(runner);
    await runner.release();
    expect(await count("payments")).toBe(before);
    expect(await count("payments", "submission_key IS NOT NULL")).toBe(0);
  });
});
