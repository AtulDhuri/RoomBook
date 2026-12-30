/** Targeted mobile checks: the bottom menu and amounts in the balance boxes. */
import { expect, info, record, shot, signIn, sql, test, url } from "./qa-helpers";

test.skip(!info, "start test/browser/qa-server.js first");

test("every menu item is visible without sideways scrolling", async ({ page }, testInfo) => {
  await signIn(page);
  if (await page.locator(".nav-summary").isVisible()) await page.locator(".nav-summary").click();
  await expect(page.locator(".site-navigation a").last()).toBeVisible();
  const result = await page.locator(".site-navigation .nav-list").evaluate((list) => {
    const width = document.documentElement.clientWidth;
    const hidden = [...list.querySelectorAll("a")]
      .filter((a) => a.getBoundingClientRect().right > width + 1)
      .map((a) => a.textContent!.trim());
    return {
      hidden,
      scrollable: list.scrollWidth - list.clientWidth,
      scrollbar: getComputedStyle(list).scrollbarWidth,
    };
  });
  record("observations", { topic: `menu on ${testInfo.project.name}`, text: JSON.stringify(result) });
  await shot(page, `menu-${testInfo.project.name}`, false);
  expect(result.hidden, "menu items off screen").toEqual([]);
});

test("amounts in the balance boxes are not split across lines", async ({ page }, testInfo) => {
  await signIn(page);
  const [row] = await sql("SELECT id FROM bookings ORDER BY created_at LIMIT 1");
  await page.goto(url(`/bookings/${row.id}`));
  const section = page.locator("main", { hasText: "Balance" });
  await expect(section).toBeVisible();
  // Replace the displayed amounts with ordinary hotel values, on screen only.
  const split: string[] = [];
  for (const amount of ["INR 4,500.00", "INR 45,000.00", "INR 1,25,000.00", "INR 12,50,000.00"]) {
    const broken = await page.evaluate((value) => {
      const nodes = [...document.querySelectorAll("main *")].filter(
        (el) => el.children.length === 0 && /^INR [\d,]+\.\d\d$/.test(el.textContent!.trim()) && el.closest("aside"),
      );
      return nodes.slice(0, 3).some((el) => {
        el.textContent = value;
        const range = document.createRange();
        const text = el.firstChild!;
        const tops = new Set<number>();
        for (let i = 4; i < value.length; i += 1) {
          range.setStart(text, i);
          range.setEnd(text, i + 1);
          tops.add(Math.round(range.getBoundingClientRect().top));
        }
        return tops.size > 1;
      });
    }, amount);
    if (broken) split.push(amount);
  }
  record("observations", { topic: `amounts split on ${testInfo.project.name}`, text: split.join(", ") || "none" });
  await page
    .locator("aside")
    .first()
    .screenshot({ path: `${process.env.TEMP}/rb-browser-qa/shots/balance-${testInfo.project.name}.png` });
  expect(split).toEqual([]);
});
