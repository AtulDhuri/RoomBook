import {
  button,
  chooseRoom,
  count,
  createBooking,
  createRoom,
  day,
  expect,
  info,
  record,
  shot,
  signIn,
  test,
  unique,
  url,
} from "./qa-helpers";

test.skip(!info, "start test/browser/qa-server.js first");

const errors = (page: any) => page.locator("[data-inline-error]");
const observe = async (page: any, topic: string) =>
  record("observations", {
    topic,
    text: (await errors(page).allTextContents()).join(" | ") || `(no message) ${new URL(page.url()).pathname}`,
  });
const fillPayment = async (page: any, amount = "300") => {
  await page.fill('[name="amount"]', amount);
  await page.selectOption('[name="method"]', "cash");
};

test.describe("network interruptions", () => {
  test.beforeEach(async ({ page }) => signIn(page));

  test("offline submit keeps the typed values and can be retried", async ({ page, context }) => {
    const room = await createRoom(page);
    const made = await createBooking(page, [room], { to: 2 });
    await page.goto(url(`/bookings/${made.id}/payments/new`));
    await fillPayment(page);
    await context.setOffline(true);
    await button(page, "Record payment").click();
    await expect(errors(page).first()).toContainText("No connection");
    await expect(page.locator('[name="amount"]')).toHaveValue("300");
    await expect(button(page, "Record payment")).toBeEnabled();
    await shot(page, "offline-payment", false);
    await context.setOffline(false);
    await button(page, "Record payment").click();
    await page.waitForURL(new RegExp(`/bookings/${made.id}$`));
    expect(await count("payments", "booking_id = ?", [made.id])).toBe(1);
  });

  test("payment saved but reply lost: retrying records it once", async ({ page }) => {
    const room = await createRoom(page);
    const made = await createBooking(page, [room], { to: 2 });
    await page.goto(url(`/bookings/${made.id}/payments/new`));
    await fillPayment(page);
    let lost = false;
    await page.route("**/payments", async (route) => {
      if (route.request().method() !== "POST" || lost) return route.continue();
      lost = true;
      await route.fetch({ maxRedirects: 0 });
      await route.abort("connectionreset");
    });
    await button(page, "Record payment").click();
    await expect(errors(page).first()).toContainText("No connection");
    await button(page, "Record payment").click();
    await page.waitForURL(new RegExp(`/bookings/${made.id}$`));
    expect(await count("payments", "booking_id = ?", [made.id])).toBe(1);
  });

  test("booking saved but reply lost: retrying does not book twice", async ({ page }) => {
    const room = await createRoom(page);
    const name = unique("Lost ");
    await page.goto(url("/bookings/walk-in"));
    await page.fill('[name="departureDate"]', day(2));
    await page.locator('[name="departureDate"]').blur();
    await chooseRoom(page, room.number);
    await page.fill('[name="guestName"]', name);
    await page.fill('[name="guestPhone"]', "9333300000");
    let lost = false;
    await page.route("**/bookings/walk-in", async (route) => {
      if (route.request().method() !== "POST" || lost) return route.continue();
      lost = true;
      await route.fetch({ maxRedirects: 0 });
      await route.abort("connectionreset");
    });
    await page.locator('form button[value="create"]').click();
    await expect(errors(page).first()).toContainText("may already be saved");
    await page.locator('form button[value="create"]').click();
    await expect(errors(page).first()).toContainText("This booking already exists");
    await observe(page, "retry after a lost booking reply says");
    await shot(page, "lost-booking-retry");
    expect(await count("bookings", "room_id = ?", [room.id])).toBe(1);
    expect(await count("guests", "full_name = ?", [name])).toBe(1);
  });

  test("slow server: the button is disabled while sending", async ({ page }) => {
    const room = await createRoom(page);
    const made = await createBooking(page, [room], { to: 2 });
    await page.goto(url(`/bookings/${made.id}/payments/new`));
    await fillPayment(page);
    await page.route("**/payments", async (route) => {
      await new Promise((r) => setTimeout(r, 2000));
      await route.continue();
    });
    await button(page, "Record payment").click();
    await expect(button(page, "Record payment")).toBeDisabled();
    await shot(page, "slow-send", false);
    await page.waitForURL(new RegExp(`/bookings/${made.id}$`));
  });

  test("room list cannot load: a message, and choosing the date again recovers", async ({ page }) => {
    await createRoom(page);
    await page.goto(url("/bookings/walk-in"));
    await page.route("**/bookings/rooms*", (route) => route.abort());
    await page.fill('[name="departureDate"]', day(2));
    await page.locator('[name="departureDate"]').blur();
    await expect(page.locator("[data-room-status]")).toContainText("Could not load rooms");
    await page.unroute("**/bookings/rooms*");
    await page.fill('[name="departureDate"]', day(3));
    await page.locator('[name="departureDate"]').blur();
    await expect(page.locator(".pick-card").first()).toBeVisible();
  });

  test("an unexpected server error on save shows a message", async ({ page }) => {
    await page.goto(url("/guests/new"));
    await page.fill('[name="fullName"]', "Server Error Person");
    await page.route("**/guests", (route) =>
      route.fulfill({ status: 502, contentType: "text/html", body: "<h1>Bad gateway</h1>" }),
    );
    await page.locator("form.form-region button[type=submit]").click();
    await expect(errors(page).first()).toContainText("Something went wrong");
    await expect(page.locator('[name="fullName"]')).toHaveValue("Server Error Person");
  });

  test("refreshing a half-filled form and a review screen", async ({ page }) => {
    const room = await createRoom(page);
    const made = await createBooking(page, [room], { from: 4, to: 6 });
    await page.goto(url(`/bookings/${made.id}/edit`));
    await page.fill('[name="departureDate"]', day(7));
    await page.locator('[name="departureDate"]').blur();
    await button(page, "Review changes").click();
    await expect(button(page, "Confirm changes")).toBeVisible();
    await page.reload();
    await expect(button(page, "Review changes")).toBeVisible();
    expect(await count("bookings", "id = ? AND accommodation_total = 2000", [made.id])).toBe(1);
    await page.goto(url(`/bookings/${made.id}`));
    await page.goto(url(`/bookings/${made.id}/edit`));
    await page.fill('[name="departureDate"]', day(7));
    await page.locator('[name="departureDate"]').blur();
    await button(page, "Review changes").click();
    await page.goBack();
    await page.waitForLoadState("load");
    record("observations", {
      topic: "Back on the edit review screen goes to",
      text: new URL(page.url()).pathname.replace(made.id, ":id"),
    });
  });
});

test.describe("signing out", () => {
  for (const [label, act] of [
    ["the top bar button", async (page: any) => page.locator(".topbar .logout-form button").click()],
    [
      "the sign-out page",
      async (page: any) => {
        await page.goto(url("/logout"));
        await button(page, "Sign out").click();
      },
    ],
  ] as const) {
    test(`signing out with ${label}: Back and direct links show no data`, async ({ page, context }) => {
      await signIn(page);
      const name = unique("Secret ");
      await page.goto(url("/guests/new"));
      await page.fill('[name="fullName"]', name);
      await page.locator("form.form-region button[type=submit]").click();
      await page.waitForURL((u) => u.pathname !== "/guests/new");
      await page.goto(url("/guests"));
      if (!(await page.locator(".topbar .logout-form button").isVisible())) await page.goto(url("/logout"));
      const other = await context.newPage();
      await other.goto(url("/guests/new"));
      await act(page);
      await page.waitForURL((u) => u.pathname !== "/guests" && u.pathname !== "/logout");
      record("observations", { topic: `after sign-out via ${label}`, text: new URL(page.url()).pathname });
      await page.goBack();
      await page.waitForTimeout(500);
      await expect(page.locator("body")).not.toContainText(name);
      await page.goto(url("/guests"));
      await expect(page.locator("body")).not.toContainText(name);
      await expect(page.locator(".site-navigation")).toHaveCount(0);
      // A second tab that was open must not be able to save.
      const stale = unique("Stale ");
      await other.fill('[name="fullName"]', stale);
      await other.locator("form.form-region button[type=submit]").click();
      await expect(errors(other).first()).toBeVisible();
      await observe(other, "saving from a second tab after sign-out says");
      expect(await count("guests", "full_name = ?", [stale])).toBe(0);
    });
  }
});

test.describe("session expiry (6 s idle, 25 s absolute on the second instance)", () => {
  const start = (page: any) => signIn(page, info.admin, "admin", "expiry");
  const at = (path: string) => url(path, "expiry");

  test("an idle session cannot open pages", async ({ page }) => {
    await start(page);
    await page.waitForTimeout(8000);
    await page.goto(at("/guests"));
    record("observations", {
      topic: "opening a page after idle timeout lands on",
      text: `${new URL(page.url()).pathname} | ${await page.locator("h1").textContent()}`,
    });
    await expect(page.locator(".site-navigation")).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe(info.adminPath);
  });

  test("saving a form after the session expired explains what to do, and keeps nothing", async ({ page }) => {
    await start(page);
    await page.goto(at("/guests/new"));
    const name = unique("Expired ");
    await page.fill('[name="fullName"]', name);
    await page.waitForTimeout(8000);
    await page.locator("form.form-region button[type=submit]").click();
    await expect(errors(page).first()).toBeVisible();
    await observe(page, "saving after expiry says");
    await shot(page, "expired-save", false);
    await expect
      .soft(errors(page).first(), "the message should say to sign in again")
      .toContainText(/sign in|signed out|session/i);
    await page.reload();
    record("observations", {
      topic: "after following 'reload the page'",
      text: `${new URL(page.url()).pathname} | ${await page.locator("h1").textContent()}`,
    });
    expect(await count("guests", "full_name = ?", [name])).toBe(0);
  });

  test("choosing dates after the session expired", async ({ page }) => {
    await start(page);
    await page.goto(at("/bookings/walk-in"));
    await page.waitForTimeout(8000);
    await page.fill('[name="departureDate"]', day(2));
    await page.locator('[name="departureDate"]').blur();
    await page.waitForTimeout(2000);
    const text = await page.locator("[data-room-status]").textContent();
    record("observations", { topic: "room cards after expiry say", text });
    await shot(page, "expired-room-picker", false);
    expect
      .soft(text, "the message should not blame the network or dates for an expired session")
      .toMatch(/sign in|signed out|session/i);
  });

  test("an active session still ends at the absolute limit", async ({ page }) => {
    await start(page);
    const began = Date.now();
    let signedOutAt = 0;
    while (Date.now() - began < 40_000 && !signedOutAt) {
      await page.waitForTimeout(3000);
      await page.goto(at("/guests"));
      if (!(await page.locator(".site-navigation").count())) signedOutAt = Date.now() - began;
    }
    record("observations", { topic: "active session ended after (ms)", text: String(signedOutAt) });
    expect(signedOutAt).toBeGreaterThan(18_000);
    expect(signedOutAt).toBeLessThan(33_000);
  });
});
