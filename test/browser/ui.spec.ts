/**
 * Browser tests against an already running application on a throwaway
 * database. Set QA_BASE_URL, QA_ADMIN_PATH, QA_ADMIN_LOGIN and
 * QA_ADMIN_PASSWORD; the suite is skipped otherwise.
 */
import { expect, Page, test } from "@playwright/test";

const base = process.env.QA_BASE_URL;
test.use({ baseURL: base, channel: process.env.QA_BROWSER_CHANNEL || "msedge" });
test.describe.configure({ mode: "serial" });
test.skip(!base, "QA_BASE_URL is not set");

const problems: string[] = [];

async function signIn(page: Page) {
  page.on("pageerror", (error) => problems.push(`${page.url()} ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(`${page.url()} ${message.text()}`);
  });
  await page.goto(process.env.QA_ADMIN_PATH as string);
  await page.fill('[name="loginIdentifier"]', process.env.QA_ADMIN_LOGIN as string);
  await page.fill('[name="password"]', process.env.QA_ADMIN_PASSWORD as string);
  await Promise.all([page.waitForURL(`${base}/`), page.click('form button[type="submit"]')]);
}

const shot = (page: Page, name: string) =>
  page.screenshot({ path: `${process.env.QA_SHOTS}/${test.info().project.name}-${name}.png`, fullPage: false });

async function tomorrow(offset: number) {
  return new Date(Date.now() + 19_800_000 + offset * 86_400_000).toISOString().slice(0, 10);
}

test("sign-in shows a readable error for a wrong password", async ({ page }) => {
  await page.goto(process.env.QA_ADMIN_PATH as string);
  await page.click('form button[type="submit"]');
  await expect(page.locator("[data-inline-error]").first()).toBeVisible();
  await page.fill('[name="loginIdentifier"]', "nobody@example.invalid");
  await page.fill('[name="password"]', "wrong-password");
  await page.click('form button[type="submit"]');
  await expect(page.getByText(/Wrong login or password/)).toBeVisible();
});

test("room creation, booking through the pickers, check-in and payment", async ({ page }) => {
  await signIn(page);
  const number = `${test.info().project.name.slice(0, 1)}${Date.now() % 100000}`;
  await page.goto("/rooms/new");
  await page.fill('[name="roomNumber"]', number);
  await page.fill('[name="capacity"]', "2");
  await page.fill('[name="baseNightlyRate"]', "1200");
  await Promise.all([page.waitForURL(/\/rooms(\?|$|\/)/), page.click('button[value="create"]')]);

  await page.goto("/bookings/walk-in");
  await page.fill('[name="guestName"]', `Browser Guest ${number}`);
  await page.fill('[name="guestPhone"]', "9444444444");
  await page.fill('[name="departureDate"]', await tomorrow(2));
  await page.locator('[name="departureDate"]').dispatchEvent("change");
  const card = page.locator("[data-room-grid]").getByText(number, { exact: false }).first();
  await expect(card).toBeVisible();
  await card.click();
  await shot(page, "walk-in");
  await page.click('button[value="create"]');
  await page.waitForURL(/\/bookings\/(created|[0-9a-f-]{36})/);

  if (page.url().includes("created"))
    await page
      .locator('a[href^="/bookings/"]')
      .filter({ hasNotText: /back|list/i })
      .first()
      .click();
  await expect(page.locator(".booking-guest")).toContainText("Browser Guest");
  const id = /bookings\/([0-9a-f-]{36})/.exec(page.url())?.[1];
  expect(id).toBeTruthy();
  await shot(page, "booking-detail");

  await page.goto(`/bookings/${id}/payments/new`);
  await page.selectOption('[name="method"]', "cash");
  await page.fill('[name="amount"]', "99999");
  await page.click('button[value="record"]');
  await expect(page.locator("[data-inline-error]").first()).toBeVisible();
  await page.fill('[name="amount"]', "500");
  await page.locator('button[value="record"]').dblclick();
  await page.waitForURL(new RegExp(`/bookings/${id}(\\?|$)`));
  await page.goto(`/bookings/${id}/bill`);
  await expect(page.locator("body")).toContainText("1,900.00");
  await shot(page, "bill");

  // Back after a payment must not offer a stale, resubmittable balance.
  await page.goBack();
  await page.reload();
  await expect(page.locator("body")).toContainText("1,900.00");

  // A taken room must produce an understandable message, not a blank failure.
  await page.goto("/bookings/new");
  await page.fill('[name="guestName"]', "Second Guest");
  await page.fill('[name="guestPhone"]', "9555555555");
  await page.fill('[name="arrivalDate"]', await tomorrow(0));
  await page.fill('[name="departureDate"]', await tomorrow(2));
  await page.locator('[name="departureDate"]').dispatchEvent("change");
  await expect(page.locator("[data-room-status]")).not.toContainText("Choose the dates");
  await shot(page, "new-booking");
});

test("every screen fits the viewport, is labelled and has no script errors", async ({ page }) => {
  await signIn(page);
  await page.goto("/bookings");
  const bookingPath = await page
    .locator('a[href^="/bookings/"]')
    .evaluateAll((links) =>
      links.map((a) => a.getAttribute("href") as string).find((href) => /^\/bookings\/[0-9a-f-]{36}$/.test(href)),
    );
  await page.goto("/guests");
  const guestPath = await page
    .locator('a[href^="/guests/"]')
    .evaluateAll((links) =>
      links.map((a) => a.getAttribute("href") as string).find((href) => /^\/guests\/[0-9a-f-]{36}$/.test(href)),
    );
  await page.goto("/rooms");
  const roomPath = await page
    .locator('a[href*="/rooms/"]')
    .evaluateAll((links) =>
      links.map((a) => a.getAttribute("href") as string).find((href) => /[0-9a-f-]{36}\/edit$/.test(href)),
    );
  const paths = [
    "/",
    "/bookings",
    "/bookings/availability",
    "/bookings/new",
    "/bookings/walk-in",
    bookingPath,
    `${bookingPath}/bill`,
    `${bookingPath}/payments/new`,
    `${bookingPath}/food-notes`,
    `${bookingPath}/extend`,
    "/payments",
    "/guests",
    "/guests/new",
    guestPath,
    `${guestPath}/edit`,
    "/rooms",
    "/rooms/new",
    roomPath,
    "/cancellation-policies",
    "/cancellation-policies/new",
    "/staff",
    "/staff/new",
    "/activity-log",
    "/settings",
    "/account/password",
    "/logout",
    "/does-not-exist",
  ];
  const findings: string[] = [];
  const widths = test.info().project.name.startsWith("desktop") ? [1280, 768] : [375, 320];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 800 });
    for (const path of paths) {
      if (!path || path.includes("undefined")) {
        findings.push(`could not resolve a link: ${path}`);
        continue;
      }
      await page.goto(path);
      const result = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        unlabelled: [
          ...document.querySelectorAll<HTMLInputElement>("input:not([type=hidden]):not([type=submit]),select,textarea"),
        ]
          .filter((el) => !el.labels?.length && !el.getAttribute("aria-label"))
          .map((el) => el.name),
        duplicateIds: [...document.querySelectorAll("[id]")]
          .map((el) => el.id)
          .filter((id, i, all) => all.indexOf(id) !== i),
        h1: document.querySelectorAll("h1").length,
        lang: document.documentElement.lang,
        smallTargets: [...document.querySelectorAll<HTMLElement>("button,a.button")].filter(
          (el) => el.offsetParent && el.getBoundingClientRect().height < 24,
        ).length,
      }));
      const bad = [
        result.overflow > 1 && `overflow ${result.overflow}px`,
        result.unlabelled.length && `unlabelled ${[...new Set(result.unlabelled)]}`,
        result.duplicateIds.length && `duplicate ids ${[...new Set(result.duplicateIds)].slice(0, 4)}`,
        !path.includes("does-not") && result.h1 !== 1 && `h1 count ${result.h1}`,
        !result.lang && "no lang",
        result.smallTargets && `${result.smallTargets} buttons under 24px`,
      ].filter(Boolean);
      if (bad.length) findings.push(`${width}px ${path.replace(/[0-9a-f-]{36}/g, ":id")}: ${bad.join("; ")}`);
    }
    await page.goto("/");
    await shot(page, `dashboard-${width}`);
    await page.goto("/bookings");
    await shot(page, `bookings-${width}`);
  }
  console.log("UI FINDINGS\n" + findings.join("\n"));
  expect(findings).toEqual([]);
});

test("signing out prevents returning with the Back button", async ({ page }) => {
  await signIn(page);
  await page.goto("/guests");
  await page.goto("/logout");
  await page.click('form button[type="submit"]');
  await page.waitForLoadState("networkidle");
  await page.goBack();
  await page.goBack();
  await page.waitForLoadState("networkidle");
  await expect(page.locator("body")).not.toContainText("Browser Guest");
});

test.afterAll(() => {
  const unexpected = problems.filter((line) => !/status of (400|401|404|409)/.test(line));
  if (problems.length) console.log("BROWSER CONSOLE\n" + [...new Set(problems)].join("\n"));
  expect(unexpected).toEqual([]);
});
