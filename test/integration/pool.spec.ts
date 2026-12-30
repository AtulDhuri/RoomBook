import { bookingFields, Client, Harness, makeGuest, makeRoom, startHarness, suite } from "./harness";

jest.setTimeout(120_000);

/**
 * Regression test for connection-pool starvation. Opt in with QA_POOL_TEST=1 and run alone with --forceExit:
 * when it fails the application under test stays hung, so the process must be force-exited.
 */
(process.env.QA_POOL_TEST ? suite : describe.skip)("connection pool under concurrent bookings", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness();
  });

  const within = <T>(ms: number, work: Promise<T>) =>
    Promise.race([work, new Promise<"timeout">((done) => setTimeout(() => done("timeout"), ms).unref())]);

  it.each([8, 9, 10, 12])(
    "%i simultaneous bookings of different rooms finish and the app stays responsive",
    async (size) => {
      const admin = await h.admin();
      const items: { room: string; guest: string; client: Client }[] = [];
      for (let i = 0; i < size; i += 1) {
        const client = await h.staff();
        await client.get("/bookings/new");
        items.push({ room: (await makeRoom(h, admin)).id, guest: (await makeGuest(h, admin)).id, client });
      }
      const results = await within(
        20_000,
        Promise.all(
          items.map((item) =>
            item.client.post("/bookings", bookingFields(item.guest, item.room), { accept: "application/json" }),
          ),
        ),
      );
      const health = await within(10_000, h.client().get("/login/staff"));
      const bookings = results === "timeout" ? "HUNG" : results.map((r) => r.status).join("|");
      const newRequest = health === "timeout" ? "HUNG" : health.status;
      process.stdout.write(`POOL size=${size} bookings=${bookings} newRequest=${newRequest}\n`);
      expect(results).not.toBe("timeout");
      expect(health).not.toBe("timeout");
    },
  );
});
