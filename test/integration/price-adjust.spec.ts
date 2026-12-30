/** Agreed total and advance at booking, and changing the total later. */
import { bookingFields, Harness, makeGuest, makeRoom, startHarness, suite } from "./harness";

suite("price adjustment", () => {
  let h: Harness;
  const json = { accept: "application/json" };

  beforeAll(async () => {
    h = await startHarness();
  }, 120_000);
  afterAll(async () => {
    await h?.close();
  });

  const row = async (roomId: string) =>
    (
      await h.sql(
        "SELECT id, accommodation_total AS total, agreed_nightly_rate AS rate FROM bookings WHERE room_id = ?",
        [roomId],
      )
    )[0];

  it("books at the agreed total, split across rooms, with an advance", async () => {
    const admin = await h.admin();
    const a = await makeRoom(h, admin);
    const b = await makeRoom(h, admin);
    const guest = await makeGuest(h, admin);
    await admin.get("/bookings/new");
    const response = await admin.post(
      "/bookings",
      {
        ...bookingFields(guest.id, [a.id, b.id]),
        adultCount: "2",
        agreedTotal: "3000",
        advanceAmount: "2000",
        advanceMethod: "upi",
      },
      json,
    );
    expect(response.status).toBe(303);
    expect(await row(a.id)).toMatchObject({ total: "1500.00", rate: "750.00" });
    expect(await row(b.id)).toMatchObject({ total: "1500.00", rate: "750.00" });
    const paid = await h.sql(
      "SELECT b.room_id AS room, p.amount, p.method FROM payments p " +
        "JOIN bookings b ON b.id = p.booking_id WHERE b.room_id IN (?, ?)",
      [a.id, b.id],
    );
    expect(paid).toHaveLength(2);
    expect(paid).toEqual(
      expect.arrayContaining([
        { room: a.id, amount: "1500.00", method: "upi" },
        { room: b.id, amount: "500.00", method: "upi" },
      ]),
    );
  });

  it("saves nothing when the advance is more than the total", async () => {
    const admin = await h.admin();
    const room = await makeRoom(h, admin);
    const guest = await makeGuest(h, admin);
    await admin.get("/bookings/new");
    const response = await admin.post(
      "/bookings",
      {
        ...bookingFields(guest.id, room.id),
        advanceAmount: "5000",
        advanceMethod: "cash",
      },
      json,
    );
    expect(response.status).toBe(400);
    expect(await row(room.id)).toBeUndefined();
  });

  it("lets only an administrator set or change a price", async () => {
    const admin = await h.admin();
    const staff = await h.staff();
    const room = await makeRoom(h, admin);
    const guest = await makeGuest(h, admin);
    await staff.get("/bookings/new");
    const refused = await staff.post("/bookings", { ...bookingFields(guest.id, room.id), agreedTotal: "1000" }, json);
    expect(refused.status).toBe(403);
    expect(await row(room.id)).toBeUndefined();

    await staff.post("/bookings", bookingFields(guest.id, room.id), json);
    const { id } = await row(room.id);
    expect((await staff.get(`/bookings/${id}/price`, json)).status).toBe(403);
    expect((await staff.post(`/bookings/${id}/price`, { agreedTotal: "1000" }, json)).status).toBe(403);

    await admin.get("/bookings/new");
    const quote = await admin.get(`/bookings/${id}/price?agreedTotal=1400`, json);
    expect(quote.json).toMatchObject({ currentTotal: "2000.00", newTotal: "1400.00", balance: "1400.00" });
    expect((await admin.post(`/bookings/${id}/price`, { agreedTotal: "1" }, json)).status).toBe(400);
    expect((await admin.post(`/bookings/${id}/price`, { agreedTotal: "1400" }, json)).status).toBe(303);
    expect(await row(room.id)).toMatchObject({ total: "1400.00", rate: "700.00" });

    // Extending keeps the agreed price for the added night.
    await admin.get(`/bookings/${id}/extend`);
    const departure = bookingFields(guest.id, room.id, 0, 3).departureDate;
    const extended = await admin.post(`/bookings/${id}/extend`, { intent: "confirm", departureDate: departure }, json);
    expect(extended.status).toBe(303);
    expect((await row(room.id)).total).toBe("2100.00");

    // Back to the standard price.
    await admin.get("/bookings/new");
    expect((await admin.post(`/bookings/${id}/price`, { agreedTotal: "standard" }, json)).status).toBe(303);
    expect(await row(room.id)).toMatchObject({ total: "3000.00", rate: null });
  });

  it("charges exactly the agreed total when tax is added on top", async () => {
    await h.sql("UPDATE property_settings SET tax_rule = ?", [
      JSON.stringify({ mode: "added", name: "GST", rate: 500, freeUpTo: 0, highAbove: 7500, highRate: 1800 }),
    ]);
    const admin = await h.admin();
    const room = await makeRoom(h, admin, "1500.00");
    const other = await makeRoom(h, admin, "1500.00");
    const guest = await makeGuest(h, admin);
    await admin.get("/bookings/new");
    const booked = await admin.post(
      "/bookings",
      { ...bookingFields(guest.id, room.id, 0, 3), agreedTotal: "4000" },
      json,
    );
    expect(booked.status).toBe(303);
    const { id } = await row(room.id);
    expect(await row(room.id)).toMatchObject({ total: "4000.00", rate: "1333.00" });
    const nights = await h.sql(
      "SELECT nightly_rate AS rate FROM booking_nightly_rates WHERE booking_id = ? ORDER BY stay_date",
      [id],
    );
    expect(nights.map((n: { rate: string }) => n.rate)).toEqual(["1334.00", "1333.00", "1333.00"]);

    // Moving to another room returns to the standard price plus tax.
    await admin.get(`/bookings/${id}/edit`);
    const { arrivalDate, departureDate } = bookingFields(guest.id, other.id, 0, 3);
    const moved = await admin.post(
      `/bookings/${id}/edit`,
      { intent: "confirm", arrivalDate, departureDate, roomId: other.id },
      json,
    );
    expect(moved.status).toBe(303);
    expect(await row(other.id)).toMatchObject({ total: "4725.00", rate: null });
  });
});
