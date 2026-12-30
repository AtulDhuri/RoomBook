/** Regression tests for the high-priority browser defects D1 to D4. */
import {
  another,
  button,
  chooseRoom,
  count,
  createBooking,
  createRoom,
  day,
  expect,
  info,
  shot,
  signIn,
  sql,
  test,
  unique,
  url,
} from "./qa-helpers";

test.skip(!info, "start test/browser/qa-server.js first");

const EXPIRED = "Your session has expired. Please sign in again.";
const errors = (page: any) => page.locator("[data-inline-error]");
/** Ends every signed-in session of one instance, as an idle timeout would. */
const expire = () =>
  sql("UPDATE session_records SET revoked_at = UTC_TIMESTAMP(3) WHERE revoked_at IS NULL AND mode <> 'anonymous'");
const signInHere = async (page: any) => {
  await page.fill('[name="loginIdentifier"]', info.admin.login);
  await page.fill('[name="password"]', info.admin.password);
  await page.click("form.form-region button[type=submit]");
};
const pathOf = (page: any) => new URL(page.url()).pathname;

test.describe("D1: expired session", () => {
  test.beforeEach(async ({ page }) => signIn(page));

  test("saving a form: message, sign in, and back to the same page", async ({ page }) => {
    await page.goto(url("/guests/new"));
    await page.fill('[name="fullName"]', "Expired Guest");
    await expire();
    await page.locator("form.form-region button[type=submit]").click();
    await expect(errors(page).first()).toContainText(EXPIRED);
    await expect(errors(page).first()).not.toContainText(/network|connection|old/i);
    await shot(page, `d1-save-${test.info().project.name}`, false);
    await errors(page).first().getByRole("link", { name: "Sign in again" }).click();
    await expect(page.locator("main")).toContainText(EXPIRED);
    await signInHere(page);
    await page.waitForURL(url("/guests/new"));
    expect(await count("guests", "full_name = 'Expired Guest'")).toBe(0);
  });

  test("choosing dates: the room list says the session expired", async ({ page }) => {
    await page.goto(url("/bookings/walk-in"));
    await expire();
    await page.fill('[name="departureDate"]', day(2));
    await page.locator('[name="departureDate"]').blur();
    const status = page.locator("[data-room-status]");
    await expect(status).toContainText(EXPIRED);
    await expect(status).not.toContainText(/network|dates/i);
    await status.getByRole("link", { name: "Sign in again" }).click();
    await signInHere(page);
    await page.waitForURL(url("/bookings/walk-in"));
  });

  test("opening a page: sign-in explains and returns to it", async ({ page }) => {
    await expire();
    await page.goto(url("/bookings?status=confirmed"));
    await expect(page.locator("main")).toContainText(EXPIRED);
    await signInHere(page);
    await page.waitForURL(url("/bookings?status=confirmed"));
  });

  test("a genuinely lost connection is still reported as one", async ({ page, context }) => {
    await page.goto(url("/guests/new"));
    await page.fill('[name="fullName"]', "Offline Guest");
    await context.setOffline(true);
    await page.locator("form.form-region button[type=submit]").click();
    await expect(errors(page).first()).toContainText("No connection");
  });
});

test.describe("D2: navigation on every screen size", () => {
  const EVERY = [
    "Dashboard",
    "Guests",
    "Bookings",
    "Payments",
    "Staff",
    "Rooms",
    "Cancellation policies",
    "Settings",
    "Activity log",
    "Change password",
    "Sign out",
  ];

  for (const width of [null, 320]) {
    test(`all admin destinations are reachable at ${width ?? "the device"} width`, async ({ page }) => {
      if (width) await page.setViewportSize({ width, height: 568 });
      await signIn(page);
      const narrow = page.viewportSize()!.width <= 900;
      const toggle = page.locator(".nav-summary");
      const links = page.locator(".site-navigation a");
      if (narrow) {
        await expect(toggle).toBeVisible();
        await expect(toggle).toHaveText("Menu");
        await expect(links.first()).toBeHidden();
        await toggle.click();
      } else {
        await expect(toggle).toBeHidden();
      }
      await expect(links).toHaveText(EVERY);
      for (const link of await links.all()) {
        await link.scrollIntoViewIfNeeded();
        await expect(link).toBeInViewport({ ratio: 0.99 });
        // Nothing covers it: a tap at its centre lands on the link itself.
        expect(
          await link.evaluate((a) => {
            const box = a.getBoundingClientRect();
            return a.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
          }),
          (await link.textContent()) ?? "",
        ).toBe(true);
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
      ).toBeLessThanOrEqual(1);
      await shot(page, `d2-menu-${test.info().project.name}-${width ?? "device"}`, false);
      await links.filter({ hasText: "Settings" }).click();
      await page.waitForURL(url("/settings"));
      if (narrow) {
        await expect(links.first()).toBeHidden();
        await toggle.click();
        await page.keyboard.press("Escape");
        await expect(links.first()).toBeHidden();
      }
    });
  }

  test("the menu stays closed on a review screen that loads in place", async ({ page }) => {
    await signIn(page);
    const room = await createRoom(page);
    const made = await createBooking(page, [room], { from: 4, to: 6 });
    await page.goto(url(`/bookings/${made.id}/edit`));
    await page.fill('[name="departureDate"]', day(7));
    await page.locator('[name="departureDate"]').blur();
    await button(page, "Review changes").click();
    await expect(button(page, "Confirm changes")).toBeVisible();
    const narrow = page.viewportSize()!.width <= 900;
    await expect(page.locator(".site-navigation a").first()).toBeVisible({ visible: !narrow });
  });
});

test.describe("D3: booking saved but the reply lost", () => {
  test.beforeEach(async ({ page }) => signIn(page));
  const walkIn = async (page: any, name: string) => {
    const room = await createRoom(page);
    await page.goto(url("/bookings/walk-in"));
    await page.fill('[name="departureDate"]', day(2));
    await page.locator('[name="departureDate"]').blur();
    await chooseRoom(page, room.number);
    await page.fill('[name="guestName"]', name);
    await page.fill('[name="guestPhone"]', "9333300000");
    return room;
  };
  const failFirstReply = async (page: any, how: "drop" | "gateway") => {
    let failed = false;
    await page.route("**/bookings/walk-in", async (route: any) => {
      if (route.request().method() !== "POST" || failed) return route.continue();
      failed = true;
      await route.fetch({ maxRedirects: 0 });
      if (how === "drop") return route.abort("connectionreset");
      await route.fulfill({ status: 502, contentType: "text/html", body: "Bad gateway" });
    });
  };
  const submit = (page: any) => page.locator('form button[value="create"]').click();

  for (const how of ["drop", "gateway"] as const) {
    const failure = how === "drop" ? "dropped connection" : "gateway error";
    test(`${failure}: warned, verifiable, and not booked twice`, async ({ page, context }) => {
      const name = unique("Lost ");
      const room = await walkIn(page, name);
      await failFirstReply(page, how);
      await submit(page);
      const alert = errors(page).first();
      await expect(alert).toContainText(how === "drop" ? "may already be saved" : "Check if it was saved");
      const [checking] = await Promise.all([
        context.waitForEvent("page"),
        alert.getByRole("link", { name: /Check bookings/ }).click(),
      ]);
      await expect(checking.locator("main")).toContainText(name);
      await checking.close();

      await submit(page);
      await expect(errors(page).first()).toContainText(/This booking already exists: BK-/);
      await expect(page.locator("main")).not.toContainText("Nothing was saved");
      await shot(page, `d3-${how}-${test.info().project.name}`, false);
      const [view] = await Promise.all([
        context.waitForEvent("page"),
        errors(page).first().getByRole("link", { name: "View booking" }).click(),
      ]);
      await expect(view.locator("main")).toContainText(name);
      expect(await count("bookings", "room_id = ?", [room.id])).toBe(1);
      expect(await count("guests", "full_name = ?", [name])).toBe(1);
    });
  }
});

test.describe("D4: mandatory password change", () => {
  test("every other page leads back to the change, which cannot be skipped", async ({ page, browser }) => {
    const who = { login: `${unique("first")}@example.invalid`, password: "Start-Pass-314" };
    const admin = await another(browser);
    await admin.goto(url("/staff/new"));
    await admin.fill('[name="loginIdentifier"]', who.login);
    await admin.fill('[name="displayName"]', "First Timer");
    await admin.selectOption('[name="role"]', "Staff");
    await admin.fill('[name="initialPassword"]', who.password);
    await button(admin, "Add staff member").click();
    await admin.waitForURL(/\/staff(\?.*)?$/);
    await admin.context().close();

    await signIn(page, who, "staff");
    expect(pathOf(page)).toBe("/account/password");
    for (const path of ["/", "/bookings", "/guests", "/rooms"]) {
      expect((await page.goto(url(path)))!.status(), path).toBe(403);
      await expect(page.locator("h1")).toHaveText("Change your password first");
    }
    await shot(page, `d4-${test.info().project.name}`, false);
    await page.getByRole("link", { name: "Sign out" }).click();
    await expect(button(page, "Sign out")).toBeVisible();
    await page.getByRole("link", { name: "Cancel" }).click();
    await page.waitForURL(url("/account/password"));

    await page.goto(url("/bookings"));
    await page.getByRole("link", { name: "Change password" }).click();
    await page.fill('[name="currentPassword"]', who.password);
    await page.fill('[name="newPassword"]', "Teak-Window-77");
    await page.fill('[name="confirmPassword"]', "Teak-Window-77");
    await button(page, "Save new password").click();
    await page.waitForURL(/notice=password-changed/);
    expect((await page.goto(url("/bookings")))!.status()).toBe(200);
  });
});
