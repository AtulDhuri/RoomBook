import { expect, info, signIn, test, url } from "./qa-helpers";

test.skip(!info, "start test/browser/qa-server.js first");

test("pages cause no Content-Security-Policy violations on their own", async ({ page }) => {
  const violations: string[] = [];
  page.on("console", (message) => {
    if (/Content.Security.Policy/i.test(message.text())) violations.push(new URL(page.url()).pathname);
  });
  await signIn(page);
  for (const path of [
    "/",
    "/bookings",
    "/bookings/new",
    "/bookings/walk-in",
    "/guests",
    "/rooms",
    "/rooms/new",
    "/settings",
    "/activity-log",
    "/payments",
  ]) {
    await page.goto(url(path));
    await page.waitForTimeout(250);
  }
  const before = violations.length;
  await page.screenshot();
  await page.waitForTimeout(250);
  const screenshotViolations = violations.length - before;
  const ownViolations = [...new Set(violations.slice(0, before))].join(",");
  process.stdout.write(`CSP own=${before} after-screenshot=${screenshotViolations} ${ownViolations}\n`);
  expect(before).toBe(0);
});
