/** Shared fixtures for the browser QA run against test/browser/qa-server.js. */
import { Browser, expect, Page, test as base } from "@playwright/test";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createConnection } from "mysql2/promise";

export const WORK = path.join(os.tmpdir(), "rb-browser-qa");
export const SHOTS = path.join(WORK, "shots");
const INFO = path.join(WORK, "info.json");
export const info = existsSync(INFO) ? JSON.parse(readFileSync(INFO, "utf8")) : undefined;
mkdirSync(SHOTS, { recursive: true });

export async function sql<T = any>(query: string, params: unknown[] = [], database = info.main.database): Promise<T[]> {
  const db = await createConnection({ host: "127.0.0.1", port: info.dbPort, user: "root", database, timezone: "Z" });
  try {
    return (await db.query(query, params))[0] as T[];
  } finally {
    await db.end();
  }
}
export const count = async (table: string, where = "1", params: unknown[] = []) =>
  Number((await sql(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`, params))[0].n);

/** Business date (Asia/Kolkata) plus a number of days. */
export function day(offset = 0): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

let sequence = 0;
export const unique = (prefix: string) => `${prefix}${Date.now().toString(36).slice(-5)}${++sequence}`;

export function record(kind: string, data: Record<string, unknown>) {
  appendFileSync(path.join(WORK, `${kind}.jsonl`), JSON.stringify(data) + "\n");
}

/**
 * A successful save ends in a full navigation that starts after the database
 * has changed. Let it finish before the test navigates somewhere else.
 */
function settleBeforeGoto(page: Page) {
  const goto = page.goto.bind(page);
  page.goto = async (...args) => {
    await page
      .waitForFunction(() => !document.querySelector("form[data-sending]"), undefined, { timeout: 10_000 })
      .catch(() => undefined);
    return goto(...args);
  };
}

/** Every test records script errors, console errors and failed requests. */
export const test = base.extend<{ monitor: void }>({
  monitor: [
    async ({ context }, use, testInfo) => {
      const watch = (page: Page) => {
        const where = () => ({
          project: testInfo.project.name,
          test: testInfo.title,
          page: page.url().replace(/[0-9a-f-]{36}/g, ":id"),
        });
        page.on("pageerror", (error) => record("problems", { type: "script-error", text: error.message, ...where() }));
        page.on("console", (message) => {
          if (message.type() === "error" || message.type() === "warning") {
            record("problems", { type: `console-${message.type()}`, text: message.text(), ...where() });
          }
        });
        page.on("requestfailed", (request) =>
          record("problems", {
            type: "request-failed",
            text: `${request.method()} ${new URL(request.url()).pathname} ${request.failure()?.errorText}`,
            ...where(),
          }),
        );
        page.on("response", (response) => {
          if (response.status() >= 400) {
            const requestPath = new URL(response.url()).pathname.replace(/[0-9a-f-]{36}/g, ":id");
            record("problems", {
              type: "http",
              text: `${response.status()} ${response.request().method()} ${requestPath}`,
              ...where(),
            });
          }
        });
      };
      context.on("page", watch);
      context.on("page", settleBeforeGoto);
      context.pages().forEach(watch);
      context.pages().forEach(settleBeforeGoto);
      await use();
    },
    { auto: true },
  ],
});
export { expect };

export const url = (pathname: string, instance: "main" | "expiry" | "mobile" = "main") => info[instance].url + pathname;

export async function signIn(
  page: Page,
  who = info.admin,
  portal: "admin" | "staff" = "admin",
  instance: "main" | "expiry" | "mobile" = "main",
) {
  await page.goto(url(portal === "admin" ? info.adminPath : info.staffPath, instance));
  await page.fill('[name="loginIdentifier"]', who.login);
  await page.fill('[name="password"]', who.password);
  await page.click("form.form-region button[type=submit]");
  await page.waitForURL((u) => !u.pathname.startsWith("/qa-"));
}

/** A signed-in page in its own context, for a second user. */
export async function another(browser: Browser, who = info.admin, portal: "admin" | "staff" = "admin") {
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await context.newPage();
  settleBeforeGoto(page);
  await signIn(page, who, portal);
  return page;
}

export const button = (page: Page, name: string | RegExp) =>
  page.locator("main").getByRole("button", { name, exact: typeof name === "string" });

export async function createRoom(page: Page, rate = "1000", capacity = "3") {
  const number = unique("R");
  await page.goto(url("/rooms/new"));
  await page.fill('[name="roomNumber"]', number);
  await page.fill('[name="roomType"]', "Deluxe");
  await page.fill('[name="capacity"]', capacity);
  await page.fill('[name="baseNightlyRate"]', rate);
  await button(page, "Add room").click();
  await page.waitForURL(/\/rooms(\?.*)?$/);
  const [row] = await sql("SELECT id FROM rooms WHERE room_number = ?", [number]);
  return { id: row.id as string, number };
}

export async function chooseRoom(page: Page, number: string) {
  await page.locator(".pick-card", { hasText: `Room ${number}` }).click();
}

/** Books through the real form and returns the booking id. */
export async function createBooking(
  page: Page,
  rooms: { id: string; number: string }[],
  options: { walkIn?: boolean; from?: number; to?: number; adults?: string; guest?: string } = {},
) {
  const { walkIn = false, from = 0, to = 2, adults = String(rooms.length), guest = unique("Guest ") } = options;
  await page.goto(url(walkIn ? "/bookings/walk-in" : "/bookings/new"));
  if (!walkIn) await page.fill('[name="arrivalDate"]', day(from));
  await page.fill('[name="departureDate"]', day(to));
  await page.locator('[name="departureDate"]').blur();
  for (const room of rooms) await chooseRoom(page, room.number);
  await page.fill('[name="guestName"]', guest);
  await page.fill('[name="guestPhone"]', "9876500000");
  await page.fill('[name="adultCount"]', adults);
  await page.locator('form button[value="create"]').click();
  await page.waitForURL(/\/bookings\/(created|[0-9a-f-]{36})/);
  const rows = await sql(
    "SELECT id, booking_reference AS reference FROM bookings WHERE room_id = ? ORDER BY created_at DESC",
    [rooms[0].id],
  );
  return { id: rows[0].id as string, reference: rows[0].reference as string, guest };
}

export async function recordPayment(page: Page, id: string, amount: string) {
  await page.goto(url(`/bookings/${id}/payments/new`));
  await page.fill('[name="amount"]', amount);
  await page.selectOption('[name="method"]', "cash");
  await button(page, "Record payment").click();
  await page.waitForURL(new RegExp(`/bookings/${id}(\\?.*)?$`));
}

export const booking = async (id: string) =>
  (
    await sql(
      "SELECT status, CAST(arrival_date AS CHAR) AS a, CAST(departure_date AS CHAR) AS d, " +
        "accommodation_total AS total FROM bookings WHERE id = ?",
      [id],
    )
  )[0];

export async function shot(page: Page, name: string, fullPage = true) {
  const file = path.join(SHOTS, `${name}.png`);
  const tall = (await page.evaluate(() => document.documentElement.scrollHeight * window.devicePixelRatio)) > 16000;
  await page.screenshot({ path: file, fullPage: fullPage && !tall });
  return file;
}
