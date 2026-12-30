/** Desktop-only access, the duplicate-payment warning and the desktop usability fixes. */
import { Browser, devices } from "@playwright/test";
import {
  button,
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
  url,
} from "./qa-helpers";

test.skip(!info, "start test/browser/qa-server.js first");

/** A page that identifies itself as the given device. */
async function device(browser: Browser, name: string, storageState?: any) {
  const { defaultBrowserType: _ignored, ...options } = devices[name];
  const context = await browser.newContext({ ...options, ignoreHTTPSErrors: true, storageState });
  return context.newPage();
}

test.describe("phones are asked to use a desktop", () => {
  for (const name of ["iPhone 13", "Pixel 7", "iPhone SE", "Galaxy S9+", "Pixel 7 landscape"]) {
    test(`${name}: notice on sign-in and on signed-in pages, with no data`, async ({ page, context, browser }) => {
      await signIn(page);
      const phone = await device(browser, name, await context.storageState());
      const problems: string[] = [];
      phone.on("console", (m) => m.type() === "error" && problems.push(m.text()));
      phone.on("pageerror", (e) => problems.push(e.message));
      for (const path of [info.adminPath, info.staffPath, "/", "/bookings", "/guests", "/settings", "/nowhere"]) {
        const response = await phone.goto(url(path));
        expect(response!.status(), path).toBe(200);
        await expect(phone.getByRole("heading", { level: 1 })).toHaveText("Desktop Version Required");
        await expect(phone.locator("main")).toContainText("This application is not available on mobile phones.");
        await expect(phone.locator("main")).toContainText(
          "Please use a desktop, laptop, or large-screen tablet to continue.",
        );
        await expect(phone.locator("form, input, nav, script, .site-navigation")).toHaveCount(0);
        await expect(phone.locator("body")).not.toContainText("QA Admin");
      }
      expect(problems).toEqual([]);
      // After the check: WebKit logs a CSP message of its own when taking a screenshot.
      if (name === "iPhone 13") await shot(phone, `phone-notice-${test.info().project.name}`, false);
      await phone.context().close();
    });
  }

  for (const name of ["iPad (gen 7)", "iPad Pro 11", "Galaxy Tab S4"]) {
    test(`${name}: tablet behaviour is unchanged`, async ({ browser }) => {
      const tablet = await device(browser, name);
      await signIn(tablet);
      await expect(tablet.locator(".site-navigation")).toHaveCount(1);
      await expect(tablet.locator("body")).not.toContainText("Desktop Version Required");
      await tablet.context().close();
    });
  }

  test("a narrow desktop window is not treated as a phone", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 700 });
    await signIn(page);
    await expect(page.locator(".nav-summary")).toBeVisible();
    await expect(page.locator("body")).not.toContainText("Desktop Version Required");
  });

  test("with MOBILE_ACCESS_ENABLED=true the mobile layout works as before", async ({ browser }) => {
    const phone = await device(browser, "Pixel 7");
    await signIn(phone, info.admin, "admin", "mobile");
    await phone.locator(".nav-summary").click();
    await expect(phone.locator(".site-navigation a")).toHaveCount(11);
    await phone.locator(".site-navigation a", { hasText: "Rooms" }).click();
    await expect(phone.locator("h1")).toHaveCount(1);
    await phone.context().close();
  });
});

test.describe("possible duplicate payment", () => {
  test.beforeEach(async ({ page }) => signIn(page));

  test("warning can be cancelled, or confirmed to record exactly one more", async ({ page }) => {
    const room = await createRoom(page);
    const made = await createBooking(page, [room], { to: 3 });
    const payments = () => count("payments", "booking_id = ?", [made.id]);
    const pay = async () => {
      await page.goto(url(`/bookings/${made.id}/payments/new`));
      await page.fill('[name="amount"]', "300");
      await page.selectOption('[name="method"]', "cash");
      await button(page, "Record payment").click();
    };
    const warning = page.getByRole("heading", { name: "Possible Duplicate Payment" });
    await pay();
    await page.waitForURL(url(`/bookings/${made.id}`));

    await pay();
    await expect(warning).toBeVisible();
    await expect(page.locator("main")).toContainText(
      "A similar payment was recently recorded for this booking. Do you want to record another payment?",
    );
    await shot(page, `duplicate-warning-${test.info().project.name}`, false);
    await page.getByRole("link", { name: "Cancel", exact: true }).click();
    await page.waitForURL(url(`/bookings/${made.id}`));
    expect(await payments()).toBe(1);

    await pay();
    await expect(warning).toBeVisible();
    await page.keyboard.press("Escape");
    await page.waitForURL(url(`/bookings/${made.id}`));
    expect(await payments()).toBe(1);

    await pay();
    await button(page, "Record Another Payment").dblclick();
    await page.waitForURL(url(`/bookings/${made.id}`));
    expect(await payments()).toBe(2);
  });
});

test.describe("desktop usability", () => {
  test.beforeEach(async ({ page }) => signIn(page));

  test("no-show is offered only from the arrival date", async ({ page }) => {
    const room = await createRoom(page);
    const later = await createBooking(page, [room], { from: 5, to: 7 });
    await page.goto(url(`/bookings/${later.id}`));
    await expect(page.getByRole("link", { name: "Cancel booking" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Mark as no-show" })).toHaveCount(0);
    await expect(page.locator("main")).toContainText("A no-show can be recorded from the arrival date");
    const today = await createBooking(page, [room], { to: 2 });
    await page.goto(url(`/bookings/${today.id}`));
    await expect(page.getByRole("link", { name: "Mark as no-show" })).toBeVisible();
  });

  test("an overdue check-out leads to the extension screen", async ({ page }) => {
    const room = await createRoom(page);
    const made = await createBooking(page, [room], { walkIn: true, to: 1 });
    await sql("UPDATE bookings SET arrival_date = ?, departure_date = ? WHERE id = ?", [day(-3), day(-1), made.id]);
    await page.goto(url(`/bookings/${made.id}/check-out`));
    await expect(page.locator("main")).toContainText("The departure date has passed");
    await page.locator("main").getByRole("link", { name: "Extend stay" }).click();
    await page.waitForURL(url(`/bookings/${made.id}/extend`));
  });

  test("a reversed date range is explained", async ({ page }) => {
    await page.goto(url("/activity-log"));
    await page.fill('[name="from"]', day(5));
    await page.fill('[name="to"]', day(1));
    await page.locator("form.audit-filters button[type=submit]").click();
    await expect(page.locator("[data-inline-error]").first()).toHaveText(
      "The To date must be the same as or after the From date.",
    );
  });

  test("form pages have unique HTML ids", async ({ page }) => {
    const [booking] = await sql("SELECT id FROM bookings WHERE status = 'confirmed' LIMIT 1");
    for (const path of [
      "/bookings/new",
      "/bookings/walk-in",
      "/guests/new",
      "/rooms/new",
      "/staff/new",
      "/cancellation-policies/new",
      ...(booking ? [`/bookings/${booking.id}/edit`, `/bookings/${booking.id}/extend`] : []),
    ]) {
      await page.goto(url(path));
      expect(
        await page.evaluate(() =>
          [...document.querySelectorAll("[id]")].map((e) => e.id).filter((id, i, all) => all.indexOf(id) !== i),
        ),
        path,
      ).toEqual([]);
    }
  });

  test("guest and dashboard name links are comfortable targets", async ({ page }) => {
    const room = await createRoom(page);
    await createBooking(page, [room], { to: 2 });
    for (const [path, selector] of [
      ["/guests", ".guest-name-link"],
      ["/", ".dash-main a"],
    ]) {
      await page.goto(url(path));
      const box = await page.locator(selector).first().boundingBox();
      expect(box!.height, selector).toBeGreaterThanOrEqual(30);
    }
  });
});
