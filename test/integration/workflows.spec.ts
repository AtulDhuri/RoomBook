import { randomUUID } from "node:crypto";
import {
  book,
  bookingFields,
  Client,
  day,
  Harness,
  makeGuest,
  makeRoom,
  pay,
  payAgain,
  POLICY_ID,
  startHarness,
  suite,
} from "./harness";

jest.setTimeout(120_000);

const json = { accept: "application/json" };

suite("business workflows", () => {
  let h: Harness;
  let admin: Client;
  let staff: Client;

  const booking = async (id: string) =>
    (
      await h.sql(
        "SELECT status, accommodation_total total, assessed_cancellation_charge charge, " +
          "CAST(arrival_date AS CHAR) a, CAST(departure_date AS CHAR) d, room_id roomId, " +
          "tax_rule taxRule FROM bookings WHERE id = ?",
        [id],
      )
    )[0];
  const paid = async (id: string) =>
    (await h.sql("SELECT COALESCE(SUM(amount),0) s, COUNT(*) n FROM payments WHERE booking_id = ?", [id]))[0];
  const nights = async (id: string) =>
    Number((await h.sql("SELECT COUNT(*) n FROM booking_nightly_rates WHERE booking_id = ?", [id]))[0].n);
  const act = async (client: Client, id: string, action: string, fields: Record<string, string>) => {
    await client.get("/");
    return client.post(`/bookings/${id}/${action}`, fields, json);
  };
  const newBooking = async (from = 0, to = 2, rate = "1000.00") => {
    const room = await makeRoom(h, admin, rate);
    const guest = await makeGuest(h, staff);
    const result = await book(h, staff, guest.id, room.id, from, to);
    expect(result.response.status).toBe(303);
    return { room, guest, id: result.id };
  };
  const setTax = async (fields: Record<string, string>) => {
    await admin.get("/settings");
    return admin.post("/settings", { hotelName: "QA Hotel", accommodationSacCode: "996311", ...fields }, json);
  };

  beforeAll(async () => {
    h = await startHarness();
    admin = await h.admin();
    staff = await h.staff();
  });
  afterAll(async () => h?.close());

  it("S1: room, guest, booking, check-in, partial and final payment, check-out, bill", async () => {
    const { id } = await newBooking(0, 1);
    expect((await booking(id)).total).toBe("1000.00");
    expect((await act(staff, id, "check-in", { action: "confirm" })).status).toBe(303);
    expect((await pay(staff, id, "400.00")).status).toBe(303);
    expect((await pay(staff, id, "600.00")).status).toBe(303);
    expect((await paid(id)).s).toBe("1000.00");
    // Departure is tomorrow, so move the synthetic stay back one day.
    await h.sql("UPDATE bookings SET arrival_date = ?, departure_date = ? WHERE id = ?", [day(-1), day(0), id]);
    await h.sql("UPDATE booking_nightly_rates SET stay_date = ? WHERE booking_id = ?", [day(-1), id]);
    expect((await act(staff, id, "check-out", { action: "confirm" })).status).toBe(303);
    expect((await booking(id)).status).toBe("checked_out");
    const bill = await staff.get(`/bookings/${id}/bill`);
    expect(bill.status).toBe(200);
    expect(bill.text).toContain("1,000.00");
  });

  it("S2: advance booking, date change with repricing, then cancellation", async () => {
    const { id, room } = await newBooking(10, 12);
    await staff.get(`/bookings/${id}/edit`);
    const fields = { arrivalDate: day(10), departureDate: day(13), roomId: room.id };
    expect((await staff.post(`/bookings/${id}/edit`, { ...fields, intent: "review" })).status).toBe(200);
    expect((await booking(id)).total).toBe("2000.00");
    expect((await staff.post(`/bookings/${id}/edit`, { ...fields, intent: "confirm" }, json)).status).toBeLessThan(400);
    expect((await booking(id)).total).toBe("3000.00");
    expect(await nights(id)).toBe(3);
    await staff.get(`/bookings/${id}/cancel`);
    expect((await staff.post(`/bookings/${id}/cancel`, { confirm: "yes" }, json)).status).toBe(303);
    expect((await booking(id)).status).toBe("cancelled");
    expect((await booking(id)).charge).toBe("0.00");
    // Cancelled dates are free again.
    const guest = await makeGuest(h, staff);
    expect((await book(h, staff, guest.id, room.id, 10, 13)).response.status).toBe(303);
  });

  it("S3: two users book the same room for overlapping dates at once", async () => {
    for (let round = 0; round < 10; round += 1) {
      const room = await makeRoom(h, admin);
      const guest = await makeGuest(h, staff);
      const users = [await h.staff(), await h.admin()];
      await Promise.all(users.map((u) => u.get("/bookings/new")));
      const results = await Promise.all(
        users.map((u, i) => u.post("/bookings", bookingFields(guest.id, room.id, 1 + i, 4 + i), json)),
      );
      expect(results.map((r) => r.status).sort()).toEqual([303, 409]);
      const [{ n }] = await h.sql("SELECT COUNT(*) n FROM bookings WHERE room_id = ?", [room.id]);
      expect(Number(n)).toBe(1);
    }
  });

  it("S3b: concurrent bookings of different rooms all succeed", async () => {
    const rooms: { id: string }[] = [];
    for (let i = 0; i < 8; i += 1) rooms.push(await makeRoom(h, admin));
    const guests: { id: string }[] = [];
    for (let i = 0; i < 8; i += 1) guests.push(await makeGuest(h, staff));
    const users: Client[] = [];
    for (let i = 0; i < rooms.length; i += 1) {
      users.push(await h.staff());
      await users[i].get("/bookings/new");
    }
    const results = await Promise.all(
      users.map((u, i) => u.post("/bookings", bookingFields(guests[i].id, rooms[i].id, 1, 3), json)),
    );
    expect(results.map((r) => r.status)).toEqual(Array(8).fill(303));
  });

  it("S4: the same booking submitted twice creates one booking", async () => {
    const room = await makeRoom(h, admin);
    const guest = await makeGuest(h, staff);
    await staff.get("/bookings/new");
    const results = await Promise.all(
      [1, 2].map(() => staff.post("/bookings", bookingFields(guest.id, room.id), json)),
    );
    expect(results.map((r) => r.status).sort()).toEqual([303, 409]);
  });

  it("S4b: a double-submitted booking for a new guest saves one guest", async () => {
    const room = await makeRoom(h, admin);
    await staff.get("/bookings/new");
    const { guestId: _omit, ...fields } = bookingFields("x", room.id);
    await Promise.all(
      [1, 2].map(() =>
        staff.post("/bookings", { ...fields, guestName: "Double Click", guestPhone: "9111111111" }, json),
      ),
    );
    const [{ n }] = await h.sql("SELECT COUNT(*) n FROM guests WHERE full_name = 'Double Click'");
    expect(Number(n)).toBe(1);
  });

  it("S4c: a failed booking for a new guest leaves no guest behind", async () => {
    const { room } = await newBooking(0, 2);
    await staff.get("/bookings/new");
    const { guestId: _omit, ...fields } = bookingFields("x", room.id);
    const response = await staff.post(
      "/bookings",
      { ...fields, guestName: "Orphan Guest", guestPhone: "9222222222" },
      json,
    );
    expect(response.status).toBe(409);
    const [{ n }] = await h.sql("SELECT COUNT(*) n FROM guests WHERE full_name = 'Orphan Guest'");
    expect(Number(n)).toBe(0);
  });

  it("S5: resubmitting a partial payment after a lost response records it once", async () => {
    const { id } = await newBooking();
    await staff.get(`/bookings/${id}/payments/new`);
    const fields = {
      intent: "record",
      amount: "500.00",
      method: "cash",
      externalReference: "R-1",
      submissionKey: staff.submissionKey,
    };
    await staff.post(`/bookings/${id}/payments`, fields, json);
    await staff.post(`/bookings/${id}/payments`, fields, json);
    expect(Number((await paid(id)).n)).toBe(1);
  });

  it("S5b: concurrent full payments never exceed the charge", async () => {
    for (let round = 0; round < 10; round += 1) {
      const { id } = await newBooking();
      await staff.get(`/bookings/${id}/payments/new`);
      const results = await Promise.all(
        Array.from({ length: 4 }, () =>
          staff.post(
            `/bookings/${id}/payments`,
            { intent: "record", amount: "2000.00", method: "cash", submissionKey: randomUUID() },
            json,
          ),
        ),
      );
      expect(results.filter((r) => r.status === 303)).toHaveLength(1);
      expect(results.filter((r) => r.status >= 500)).toHaveLength(0);
      expect((await paid(id)).s).toBe("2000.00");
    }
  });

  it("S7: overlap is rejected, back-to-back stays are allowed", async () => {
    const { room } = await newBooking(5, 8);
    const guest = await makeGuest(h, staff);
    for (const [from, to] of [
      [5, 8],
      [4, 6],
      [7, 9],
      [6, 7],
      [4, 9],
    ]) {
      expect((await book(h, staff, guest.id, room.id, from, to)).response.status).toBe(409);
    }
    expect((await book(h, staff, guest.id, room.id, 3, 5)).response.status).toBe(303);
    expect((await book(h, staff, guest.id, room.id, 8, 9)).response.status).toBe(303);
  });

  it("S8: inactive rooms, over-capacity and inactive guests are refused", async () => {
    const room = await makeRoom(h, admin, "1000.00", "2");
    const guest = await makeGuest(h, staff);
    await staff.get("/bookings/new");
    expect((await staff.post("/bookings", { ...bookingFields(guest.id, room.id), adultCount: "3" }, json)).status).toBe(
      400,
    );
    await h.sql("UPDATE rooms SET is_active = 0 WHERE id = ?", [room.id]);
    expect((await staff.post("/bookings", bookingFields(guest.id, room.id), json)).status).toBe(409);
    await h.sql("UPDATE rooms SET is_active = 1 WHERE id = ?", [room.id]);
    await staff.get(`/guests/${guest.id}`);
    await staff.post(`/guests/${guest.id}/status`, {
      intent: "deactivate",
      action: "deactivate",
      status: "deactivated",
    });
    await staff.get("/bookings/new");
    expect((await staff.post("/bookings", bookingFields(guest.id, room.id), json)).status).toBe(409);
  });

  it("S8b: a room with a future booking cannot be deactivated", async () => {
    const { room } = await newBooking(3, 5);
    await admin.get(`/rooms/${room.id}/deactivate`);
    const response = await admin.post(
      `/rooms/${room.id}/status`,
      { action: "confirm-deactivation", status: "deactivated" },
      json,
    );
    expect(response.status).toBe(409);
  });

  it("S8c: room capacity cannot be reduced below the people already booked", async () => {
    const room = await makeRoom(h, admin, "1000.00", "3");
    const guest = await makeGuest(h, staff);
    await staff.get("/bookings/new");
    await staff.post("/bookings", { ...bookingFields(guest.id, room.id), adultCount: "3" }, json);
    await admin.get(`/rooms/${room.id}/edit`);
    const response = await admin.post(
      `/rooms/${room.id}`,
      { action: "save", roomNumber: room.number, roomType: "Deluxe", capacity: "1", baseNightlyRate: "1000" },
      json,
    );
    expect(response.status).toBe(409);
  });

  it("S9: one guest with several bookings, and a multi-room bill", async () => {
    const guest = await makeGuest(h, staff);
    const a = await makeRoom(h, admin);
    const b = await makeRoom(h, admin, "1500.00");
    await staff.get("/bookings/new");
    const response = await staff.post("/bookings", { ...bookingFields(guest.id, [a.id, b.id]), adultCount: "2" }, json);
    expect(response.status).toBe(303);
    await book(h, staff, guest.id, a.id, 10, 11);
    const rows = await h.sql(
      "SELECT id, accommodation_total t FROM bookings WHERE guest_id = ? ORDER BY arrival_date, t",
      [guest.id],
    );
    expect(rows.map((r) => r.t)).toEqual(["2000.00", "3000.00", "1000.00"]);
    const bill = await staff.get(`/bookings/${rows[0].id}/bill`);
    expect(bill.text).toContain("5,000.00");
    expect((await staff.get(`/guests/${guest.id}`)).status).toBe(200);
  });

  it("S9b: a multi-room booking saves nothing when one room is taken", async () => {
    const taken = await newBooking(0, 2);
    const free = await makeRoom(h, admin);
    const guest = await makeGuest(h, staff);
    await staff.get("/bookings/new");
    const response = await staff.post(
      "/bookings",
      { ...bookingFields(guest.id, [free.id, taken.room.id]), adultCount: "2" },
      json,
    );
    expect(response.status).toBe(409);
    const [{ n }] = await h.sql("SELECT COUNT(*) n FROM bookings WHERE room_id = ?", [free.id]);
    expect(Number(n)).toBe(0);
  });

  it("S10: several partial payments keep exact decimals and stop at the total", async () => {
    const { id } = await newBooking(0, 1, "0.30");
    expect((await pay(staff, id, "0.10")).status).toBe(303);
    for (const amount of ["0.10", "0.10"]) expect((await payAgain(staff, id, amount)).status).toBe(303);
    expect((await paid(id)).s).toBe("0.30");
    expect((await pay(staff, id, "0.01")).status).toBe(409);
  });

  it.each(["0", "0.00", "-1", "1.001", "1e3", "abc", "", " ", "10000000.00", "2000.01", "1,000"])(
    "S10b: payment amount %j is rejected",
    async (amount) => {
      const { id } = await newBooking();
      const response = await pay(staff, id, amount);
      expect([400, 409]).toContain(response.status);
      expect(Number((await paid(id)).n)).toBe(0);
    },
  );

  it("S11: cancellation after partial payment shows money to return", async () => {
    const { id } = await newBooking(5, 7);
    await pay(staff, id, "700.00");
    await staff.get(`/bookings/${id}/cancel`);
    await staff.post(`/bookings/${id}/cancel`, { confirm: "yes" }, json);
    expect((await booking(id)).charge).toBe("0.00");
    expect((await paid(id)).s).toBe("700.00");
    const page = await staff.get(`/bookings/${id}`);
    expect(page.text).toContain("700.00");
    expect((await pay(staff, id, "1.00")).status).toBe(409);
  });

  it("S11b: a late cancellation charges the snapshotted 100%", async () => {
    const { id } = await newBooking(0, 2);
    await staff.get(`/bookings/${id}/cancel`);
    await staff.post(`/bookings/${id}/cancel`, { confirm: "yes" }, json);
    expect((await booking(id)).charge).toBe("2000.00");
  });

  it("S11c: cancellation racing a payment stays consistent", async () => {
    for (let round = 0; round < 10; round += 1) {
      const { id } = await newBooking(5, 7);
      const one = await h.staff();
      const two = await h.admin();
      await one.get(`/bookings/${id}/payments/new`);
      await two.get(`/bookings/${id}/cancel`);
      const [payment, cancel] = await Promise.all([
        one.post(
          `/bookings/${id}/payments`,
          { intent: "record", amount: "100.00", method: "cash", submissionKey: randomUUID() },
          json,
        ),
        two.post(`/bookings/${id}/cancel`, { confirm: "yes" }, json),
      ]);
      expect(cancel.status).toBe(303);
      expect([303, 409]).toContain(payment.status);
      expect(Number((await paid(id)).n)).toBe(payment.status === 303 ? 1 : 0);
    }
  });

  it("S11d: a date change racing a payment never leaves a server error", async () => {
    for (let round = 0; round < 10; round += 1) {
      const { id, room } = await newBooking(5, 8);
      const one = await h.staff();
      const two = await h.admin();
      await one.get(`/bookings/${id}/payments/new`);
      await two.get(`/bookings/${id}/edit`);
      const results = await Promise.all([
        one.post(
          `/bookings/${id}/payments`,
          { intent: "record", amount: "3000.00", method: "cash", submissionKey: randomUUID() },
          json,
        ),
        two.post(
          `/bookings/${id}/edit`,
          { arrivalDate: day(5), departureDate: day(6), roomId: room.id, intent: "confirm" },
          json,
        ),
      ]);
      expect(results.filter((r) => r.status >= 500)).toHaveLength(0);
      expect((await booking(id)).total).toBe("1000.00");
    }
  });

  it("S12: an overstaying guest can be extended to today and checked out", async () => {
    const { id } = await newBooking(0, 1);
    await act(staff, id, "check-in", { action: "confirm" });
    await h.sql("UPDATE bookings SET arrival_date = ?, departure_date = ? WHERE id = ?", [day(-3), day(-1), id]);
    await h.sql("DELETE FROM booking_nightly_rates WHERE booking_id = ?", [id]);
    await h.sql("INSERT INTO booking_nightly_rates VALUES (?, ?, 1000.00), (?, ?, 1000.00)", [
      id,
      day(-3),
      id,
      day(-2),
    ]);
    await h.sql("UPDATE bookings SET accommodation_total = 2000.00 WHERE id = ?", [id]);
    expect((await act(staff, id, "check-out", { action: "confirm" })).status).toBe(409);
    await staff.get(`/bookings/${id}/extend`);
    const extend = await staff.post(`/bookings/${id}/extend`, { departureDate: day(0), intent: "confirm" }, json);
    expect(extend.status).toBeLessThan(400);
    expect((await act(staff, id, "check-out", { action: "confirm" })).status).toBe(303);
    expect((await booking(id)).total).toBe("3000.00");
  });

  it("S12b: an overstayed room cannot be given to a new guest", async () => {
    const { id, room } = await newBooking(0, 1);
    await act(staff, id, "check-in", { action: "confirm" });
    await h.sql("UPDATE bookings SET arrival_date = ?, departure_date = ? WHERE id = ?", [day(-2), day(-1), id]);
    const guest = await makeGuest(h, staff);
    await staff.get("/bookings/walk-in");
    const { arrivalDate: _omit, ...fields } = bookingFields(guest.id, room.id, 0, 1);
    const response = await staff.post("/bookings/walk-in", fields, json);
    const [{ n }] = await h.sql("SELECT COUNT(*) n FROM bookings WHERE room_id = ? AND status = 'checked_in'", [
      room.id,
    ]);
    expect({ status: response.status, checkedIn: Number(n) }).toEqual({ status: 409, checkedIn: 1 });
  });

  it.each([1, 3])(
    "S13: same-day check-out of a %i-night booking is an explicit option that keeps one night",
    async (length) => {
      const { id, room } = await newBooking(0, length);
      await act(staff, id, "check-in", { action: "confirm" });
      // Normal check-out stays limited to the departure date.
      expect((await act(staff, id, "check-out", { action: "confirm" })).status).toBe(409);
      const review = await staff.get(`/bookings/${id}/early-check-out`);
      expect(review.status).toBe(200);
      expect(review.text).toContain("Same-day check-out.");
      expect((await booking(id)).status).toBe("checked_in");
      expect((await staff.post(`/bookings/${id}/early-check-out`, { intent: "confirm" }, json)).status).toBe(303);
      expect(await booking(id)).toMatchObject({ status: "checked_out", total: "1000.00", a: day(0), d: day(1) });
      expect(await nights(id)).toBe(1);
      // The room is free again today.
      const guest = await makeGuest(h, staff);
      expect((await book(h, staff, guest.id, room.id, 0, 2)).response.status).toBe(303);
    },
  );
  it("early check-out reprices and keeps payments", async () => {
    const { id } = await newBooking(0, 3);
    await act(staff, id, "check-in", { action: "confirm" });
    await pay(staff, id, "3000.00");
    await h.sql("UPDATE bookings SET arrival_date = ?, departure_date = ? WHERE id = ?", [day(-1), day(2), id]);
    await h.sql(
      "UPDATE booking_nightly_rates SET stay_date = DATE_SUB(stay_date, INTERVAL 1 DAY) " +
        "WHERE booking_id = ? ORDER BY stay_date",
      [id],
    );
    await staff.get(`/bookings/${id}/early-check-out`);
    expect((await staff.post(`/bookings/${id}/early-check-out`, { intent: "confirm" }, json)).status).toBeLessThan(400);
    expect(await booking(id)).toMatchObject({ status: "checked_out", total: "1000.00", d: day(0) });
    expect((await paid(id)).s).toBe("3000.00");
  });

  it("no-show is allowed once the arrival date is reached, not before", async () => {
    const future = await newBooking(5, 7);
    await staff.get("/");
    expect((await staff.post(`/bookings/${future.id}/no-show`, { confirm: "yes" }, json)).status).toBe(409);
    const past = await newBooking(0, 2);
    await h.sql("UPDATE bookings SET arrival_date = ? WHERE id = ?", [day(-1), past.id]);
    await staff.get("/");
    expect((await staff.post(`/bookings/${past.id}/no-show`, { confirm: "yes" }, json)).status).toBe(303);
  });

  it("closed bookings refuse further transitions", async () => {
    const { id, room } = await newBooking(5, 7);
    await staff.get(`/bookings/${id}/cancel`);
    await staff.post(`/bookings/${id}/cancel`, { confirm: "yes" }, json);
    for (const [path, fields] of [
      ["check-in", { action: "confirm" }],
      ["check-out", { action: "confirm" }],
      ["cancel", { confirm: "yes" }],
      ["no-show", { confirm: "yes" }],
      ["edit", { intent: "confirm", arrivalDate: day(5), departureDate: day(8), roomId: room.id }],
      ["extend", { intent: "confirm", departureDate: day(9) }],
      ["early-check-out", { intent: "confirm" }],
    ] as const) {
      await staff.get("/");
      expect((await staff.post(`/bookings/${id}/${path}`, fields, json)).status).toBe(409);
    }
  });

  it.each<[Record<string, string>, string]>([
    [{ departureDate: day(0) }, "same-day departure"],
    [{ arrivalDate: day(-1) }, "past arrival"],
    [{ departureDate: day(400) }, "over 366 nights"],
    [{ arrivalDate: "2027-02-30" }, "impossible date"],
    [{ adultCount: "0" }, "no adults"],
    [{ childCount: "-1" }, "negative children"],
    [{ cancellationPolicyId: "" }, "missing policy"],
    [{ guestId: "nope" }, "bad guest id"],
    [{ roomId: "" }, "no room"],
  ])("booking validation rejects %j (%s)", async (override: Record<string, string>) => {
    const room = await makeRoom(h, admin);
    const guest = await makeGuest(h, staff);
    await staff.get("/bookings/new");
    const response = await staff.post("/bookings", { ...bookingFields(guest.id, room.id), ...override }, json);
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
  });

  it("tax added: stored total, payment ceiling and bill agree; later rate changes do not reprice", async () => {
    expect(
      (await setTax({ taxMode: "added", taxName: "GST", taxPercent: "5", taxHighAbove: "7500", taxHighPercent: "18" }))
        .status,
    ).toBe(303);
    const low = await newBooking(20, 22);
    const high = await newBooking(20, 21, "8000.00");
    expect((await booking(low.id)).total).toBe("2100.00");
    expect((await booking(high.id)).total).toBe("9440.00");
    await setTax({ taxMode: "added", taxPercent: "12" });
    await staff.get(`/bookings/${low.id}/extend`);
    await staff.post(`/bookings/${low.id}/extend`, { departureDate: day(23), intent: "confirm" }, json);
    expect((await booking(low.id)).total).toBe("3150.00");
    const bill = await staff.get(`/bookings/${low.id}/bill`);
    expect(bill.text).toContain("3,150.00");
    expect(bill.text).toContain("150.00");
    await setTax({ taxMode: "included", taxPercent: "5" });
    const inc = await newBooking(20, 21, "1050.00");
    expect((await booking(inc.id)).total).toBe("1050.00");
    await setTax({ taxMode: "none" });
  });

  it("price override applies to new bookings only and overlap is refused", async () => {
    const before = await newBooking(30, 32);
    const add = async (from: number, to: number, rate: string) => {
      await admin.get(`/rooms/${before.room.id}/prices/new`);
      return admin.post(
        `/rooms/${before.room.id}/prices`,
        { action: "create", startDate: day(from), endDate: day(to), nightlyRate: rate },
        json,
      );
    };
    expect((await add(30, 40, "1500.00")).status).toBe(303);
    expect((await add(35, 45, "1700.00")).status).toBe(409);
    expect((await add(50, 45, "1700.00")).status).toBe(400);
    expect((await booking(before.id)).total).toBe("2000.00");
    const guest = await makeGuest(h, staff);
    const after = await book(h, staff, guest.id, before.room.id, 39, 41);
    expect((await booking(after.id)).total).toBe("2500.00");
  });

  it("availability and room options exclude booked rooms", async () => {
    const { room } = await newBooking(60, 62);
    const options = await staff.get(`/bookings/rooms?arrivalDate=${day(60)}&departureDate=${day(61)}`, json);
    expect(options.status).toBe(200);
    expect(options.json.rooms.find((r: { id: string }) => r.id === room.id).available).toBe(false);
    const page = await staff.get(`/bookings/availability?arrivalDate=${day(62)}&departureDate=${day(63)}&occupants=1`);
    expect(page.status).toBe(200);
    expect(page.text).toContain(room.number);
  });

  it("every GET screen renders for an administrator with data", async () => {
    const { id, room, guest } = await newBooking(70, 72);
    const paths = [
      "/",
      "/bookings",
      "/bookings/availability",
      "/bookings/new",
      "/bookings/walk-in",
      `/bookings/${id}`,
      `/bookings/${id}/bill`,
      `/bookings/${id}/cancel`,
      `/bookings/${id}/edit`,
      `/bookings/${id}/extend`,
      `/bookings/${id}/food-notes`,
      `/bookings/${id}/payments/new`,
      "/payments",
      "/guests",
      "/guests/new",
      `/guests/${guest.id}`,
      `/guests/${guest.id}/edit`,
      "/rooms",
      "/rooms/new",
      `/rooms/${room.id}/edit`,
      `/rooms/${room.id}/prices/new`,
      `/rooms/${room.id}/deactivate`,
      "/cancellation-policies",
      "/cancellation-policies/new",
      `/cancellation-policies/${POLICY_ID}/edit`,
      "/staff",
      "/staff/new",
      "/activity-log",
      "/settings",
      "/account/password",
      "/logout",
      `/bookings/created?ids=${id}`,
      "/bookings?status=confirmed",
      `/bookings?arrivalDate=${day(70)}`,
    ];
    const failed: string[] = [];
    for (const path of paths) {
      const response = await admin.get(path);
      if (response.status !== 200) failed.push(`${path} ${response.status}`);
    }
    expect(failed).toEqual([]);
  });

  it("database invariants hold after all workflows", async () => {
    expect(
      await h.sql(`SELECT a.id FROM bookings a JOIN bookings b ON a.room_id = b.room_id AND a.id < b.id
      AND a.arrival_date < b.departure_date AND b.arrival_date < a.departure_date
      WHERE a.status IN ('confirmed','checked_in') AND b.status IN ('confirmed','checked_in')`),
    ).toEqual([]);
    expect(
      await h.sql(`SELECT b.id FROM bookings b LEFT JOIN booking_nightly_rates n ON n.booking_id = b.id
      WHERE b.status IN ('confirmed','checked_in') GROUP BY b.id HAVING COUNT(n.stay_date) = 0`),
    ).toEqual([]);
  });
});

suite("administration workflows", () => {
  let h: Harness;
  let admin: Client;
  beforeAll(async () => {
    h = await startHarness();
    admin = await h.admin();
  });
  afterAll(async () => h?.close());
  const count = async (table: string, where = "1", params: unknown[] = []) =>
    Number((await h.sql(`SELECT COUNT(*) n FROM ${table} WHERE ${where}`, params))[0].n);

  it("rooms: create, validate, duplicate, update, deactivate, reactivate", async () => {
    const room = await makeRoom(h, admin);
    const create = async (fields: Record<string, string>) => {
      await admin.get("/rooms/new");
      return admin.post(
        "/rooms",
        { action: "create", roomNumber: "V1", roomType: "", capacity: "2", baseNightlyRate: "100", ...fields },
        json,
      );
    };
    for (const bad of [
      { roomNumber: "" },
      { capacity: "0" },
      { capacity: "21" },
      { capacity: "1.5" },
      { baseNightlyRate: "-1" },
      { baseNightlyRate: "1.999" },
      { roomNumber: "x".repeat(21) },
    ]) {
      expect((await create(bad as unknown as Record<string, string>)).status).toBe(400);
    }
    expect((await create({ roomNumber: room.number.toLowerCase() })).status).toBe(409);
    const codes = await Promise.all([1, 2, 3].map(() => create({ roomNumber: "RACE" })));
    expect(codes.map((r) => r.status).sort()).toEqual([303, 409, 409]);
    await admin.get(`/rooms/${room.id}/edit`);
    await admin.post(`/rooms/${room.id}`, {
      action: "save",
      roomNumber: room.number,
      roomType: "Suite",
      capacity: "4",
      baseNightlyRate: "1200",
    });
    expect(await count("rooms", "id = ? AND room_type = 'Suite' AND capacity = 4", [room.id])).toBe(1);
    await admin.get(`/rooms/${room.id}/deactivate`);
    await admin.post(`/rooms/${room.id}/status`, { action: "confirm-deactivation", status: "deactivated" });
    expect(await count("rooms", "id = ? AND is_active = 0", [room.id])).toBe(1);
    await admin.get("/rooms");
    await admin.post(`/rooms/${room.id}/status`, { intent: "activate", action: "activate", status: "active" });
    expect(await count("rooms", "id = ? AND is_active = 1", [room.id])).toBe(1);
  });

  it("guests: create, validate, update, search, preferences", async () => {
    const guest = await makeGuest(h, admin, "Anita Search");
    await admin.get("/guests/new");
    expect((await admin.post("/guests", { action: "create", fullName: "" }, json)).status).toBe(400);
    expect((await admin.post("/guests", { action: "create", fullName: "Bad Mail", email: "nope" }, json)).status).toBe(
      400,
    );
    await admin.get(`/guests/${guest.id}/edit`);
    await admin.post(`/guests/${guest.id}`, {
      action: "save",
      fullName: "Anita Search",
      phone: "9333333333",
      email: "a@example.invalid",
    });
    expect(await count("guests", "id = ? AND phone = '9333333333'", [guest.id])).toBe(1);
    expect((await admin.get("/guests?q=Anita")).text).toContain("Anita Search");
    expect((await admin.get("/guests?q=933333")).text).toContain("Anita Search");
    await admin.get(`/guests/${guest.id}`);
    await admin.post(`/guests/${guest.id}/preferences`, { intent: "create", category: "dietary", details: "No nuts" });
    const [pref] = await h.sql("SELECT id FROM guest_preferences WHERE guest_id = ?", [guest.id]);
    await admin.post(`/guests/${guest.id}/preferences/${pref.id}`, {
      intent: "save",
      category: "room",
      details: "High floor",
    });
    expect(await count("guest_preferences", "details = 'High floor'")).toBe(1);
    const other = await makeGuest(h, admin, "Other Person");
    await admin.get(`/guests/${other.id}`);
    const idor = await admin.post(`/guests/${other.id}/preferences/${pref.id}/delete`, { intent: "delete" }, json);
    expect(idor.status).toBe(404);
    await admin.get(`/guests/${guest.id}`);
    await admin.post(`/guests/${guest.id}/preferences/${pref.id}/delete`, { intent: "delete" });
    expect(await count("guest_preferences")).toBe(0);
  });

  it("food notes: create, update, delete, ownership and locked bookings", async () => {
    const room = await makeRoom(h, admin);
    const guest = await makeGuest(h, admin);
    const a = await book(h, admin, guest.id, room.id, 0, 2);
    const b = await book(h, admin, guest.id, room.id, 5, 7);
    await admin.get(`/bookings/${a.id}/food-notes`);
    await admin.post(`/bookings/${a.id}/food-notes`, { intent: "create", noteText: "Tea", serviceDate: day(0) });
    expect((await admin.post(`/bookings/${a.id}/food-notes`, { intent: "create", noteText: "" }, json)).status).toBe(
      400,
    );
    expect(
      (
        await admin.post(
          `/bookings/${a.id}/food-notes`,
          { intent: "create", noteText: "x", serviceDate: day(20) },
          json,
        )
      ).status,
    ).toBe(400);
    const [note] = await h.sql("SELECT id FROM booking_food_notes");
    expect(
      (await admin.post(`/bookings/${b.id}/food-notes/${note.id}/delete`, { intent: "delete" }, json)).status,
    ).toBe(404);
    await admin.post(`/bookings/${a.id}/food-notes/${note.id}`, {
      intent: "save",
      noteText: "Coffee",
      serviceDate: "",
    });
    expect(await count("booking_food_notes", "note_text = 'Coffee'")).toBe(1);
    await admin.post(`/bookings/${a.id}/food-notes/${note.id}/delete`, { intent: "delete" });
    expect(await count("booking_food_notes")).toBe(0);
  });

  it("cancellation policies: create, validate, default, deactivate", async () => {
    const create = async (fields: Record<string, string>) => {
      await admin.get("/cancellation-policies/new");
      return admin.post(
        "/cancellation-policies",
        { action: "create", name: "QA", cutoffDays: "2", lateChargeType: "fixed", lateChargeValue: "500", ...fields },
        json,
      );
    };
    for (const bad of [
      { name: "" },
      { cutoffDays: "-1" },
      { lateChargeType: "x" },
      { lateChargeType: "percent", lateChargeValue: "101" },
      { lateChargeValue: "-5" },
    ]) {
      expect((await create(bad as unknown as Record<string, string>)).status).toBe(400);
    }
    expect((await create({})).status).toBe(303);
    const [policy] = await h.sql("SELECT id FROM cancellation_policies WHERE name = 'QA'");
    await admin.get("/cancellation-policies");
    await admin.post(`/cancellation-policies/${policy.id}/default`, { intent: "default", action: "default" });
    expect(await count("cancellation_policies", "is_default = 1")).toBe(1);
    expect(
      (
        await admin.post(
          `/cancellation-policies/${policy.id}/status`,
          { action: "deactivate", status: "deactivated" },
          json,
        )
      ).status,
    ).toBe(409);
  });

  it("staff: create, forced password change, reset, deactivate, last-admin protection", async () => {
    const login = "desk@example.invalid";
    await admin.get("/staff/new");
    await admin.post("/staff", {
      intent: "create",
      loginIdentifier: login,
      displayName: "Desk",
      role: "Staff",
      status: "active",
      initialPassword: "Initial-pass-1",
    });
    const [account] = await h.sql("SELECT id, password_hash h FROM staff_accounts WHERE login_identifier = ?", [login]);
    expect(account.h).toMatch(/^\$argon2id\$/);
    expect(
      (
        await admin.post(
          "/staff",
          {
            intent: "create",
            loginIdentifier: login.toUpperCase(),
            displayName: "Dup",
            role: "Staff",
            status: "active",
            initialPassword: "Initial-pass-1",
          },
          json,
        )
      ).status,
    ).toBe(409);

    const desk = h.client();
    const signIn = await desk.login(login, "Initial-pass-1", "staff");
    expect(signIn.location).toBe("/account/password");
    expect((await desk.get("/bookings")).status).toBe(403);
    await desk.get("/account/password");
    expect(
      (
        await desk.post(
          "/account/password",
          { currentPassword: "wrong-one", newPassword: "Brand-new-pass-2", confirmPassword: "Brand-new-pass-2" },
          json,
        )
      ).status,
    ).toBeGreaterThanOrEqual(400);
    expect(
      (
        await desk.post(
          "/account/password",
          { currentPassword: "Initial-pass-1", newPassword: "Brand-new-pass-2", confirmPassword: "Brand-new-pass-2" },
          json,
        )
      ).status,
    ).toBe(303);
    expect((await desk.get("/bookings")).status).toBe(200);

    await admin.get(`/staff/${account.id}/edit`);
    await admin.post(`/staff/${account.id}/password`, {
      intent: "confirm-password-reset",
      newPassword: "Reset-pass-333",
    });
    expect((await desk.get("/bookings")).status).toBe(302);

    const again = h.client();
    await again.login(login, "Reset-pass-333", "staff");
    await admin.get(`/staff/${account.id}/edit`);
    await admin.post(`/staff/${account.id}`, {
      intent: "confirm-deactivation",
      displayName: "Desk",
      role: "Staff",
      status: "deactivated",
    });
    expect((await again.get("/account/password")).status).toBe(302);
    expect((await h.client().login(login, "Reset-pass-333", "staff")).status).toBe(401);

    const [me] = await h.sql("SELECT id FROM staff_accounts WHERE role = 'Admin'");
    await admin.get(`/staff/${me.id}/edit`);
    expect(
      (
        await admin.post(
          `/staff/${me.id}`,
          { intent: "confirm-deactivation", displayName: "QA Admin", role: "Admin", status: "deactivated" },
          json,
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await admin.post(
          `/staff/${me.id}`,
          { intent: "confirm-demotion", displayName: "QA Admin", role: "Staff", status: "active" },
          json,
        )
      ).status,
    ).toBe(409);
  });

  it("settings: validation and persistence", async () => {
    await admin.get("/settings");
    expect((await admin.post("/settings", { hotelName: "", accommodationSacCode: "996311" }, json)).status).toBe(400);
    expect(
      (
        await admin.post(
          "/settings",
          { hotelName: "H", accommodationSacCode: "996311", taxMode: "added", taxPercent: "150" },
          json,
        )
      ).status,
    ).toBe(400);
    expect((await admin.post("/settings", { hotelName: "H", accommodationSacCode: "99A311" }, json)).status).toBe(400);
    expect(
      (
        await admin.post(
          "/settings",
          { hotelName: "QA Inn", hotelAddress: "Line1\r\nLine2", accommodationSacCode: "996311" },
          json,
        )
      ).status,
    ).toBe(303);
    expect(await count("property_settings", "hotel_name = 'QA Inn' AND accommodation_sac_code = '996311'")).toBe(1);
  });

  it("audit trail records actions and holds no secrets", async () => {
    expect(await count("audit_events")).toBeGreaterThan(10);
    const rows = await h.sql("SELECT metadata FROM audit_events");
    expect(JSON.stringify(rows)).not.toMatch(/Brand-new-pass|Reset-pass|argon2|csrf/i);
    expect((await admin.get("/activity-log?outcome=failure")).status).toBe(200);
  });
});
