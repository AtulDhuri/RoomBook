/** Visits every screen at each project's size and records layout and labelling problems. */
import { Page } from "@playwright/test";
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
  recordPayment,
  shot,
  signIn,
  sql,
  test,
  url,
} from "./qa-helpers";

test.skip(!info, "start test/browser/qa-server.js first");

const LONG_GUEST = "Venkatanarasimharajuvaripeta Subramaniam-Chaturvedi";
const LONG_EMAIL = "venkatanarasimharajuvaripeta.subramaniam@exampledomain-hospitality.invalid";

async function seed(page: Page) {
  if (await count("guests", "full_name = ?", [LONG_GUEST])) return;
  await page.goto(url("/guests/new"));
  await page.fill('[name="fullName"]', LONG_GUEST);
  await page.fill('[name="phone"]', "+91 98765 43210");
  await page.fill('[name="email"]', LONG_EMAIL);
  await page.fill(
    '[name="address"]',
    "Flat 14B, Sri Lakshmi Narasimha Residency, Opposite Municipal Water Tank Road, Visakhapatnam",
  );
  await page.locator("form.form-region button[type=submit]").click();
  await page.waitForURL((u) => u.pathname !== "/guests/new");
  const rooms = [
    await createRoom(page, "1250000.50", "4"),
    await createRoom(page),
    await createRoom(page),
    await createRoom(page),
  ];
  await createBooking(page, [rooms[0]], { walkIn: true, to: 3, guest: LONG_GUEST });
  await createBooking(page, [rooms[1]], { from: 2, to: 4 });
  const [first] = await sql(
    "SELECT b.id FROM bookings b JOIN guests g ON g.id = b.guest_id WHERE g.full_name = ? LIMIT 1",
    [LONG_GUEST],
  );
  await recordPayment(page, first.id, "1000000");
  await page.goto(url(`/bookings/${first.id}/food-notes`));
  await page.fill("#noteText", "Strictly vegetarian, no onion or garlic, breakfast at 6:30 in the room please.");
  await button(page, "Add note").click();
  await page.goto(url(`/rooms/${rooms[2].id}/prices/new`));
  await page.fill('[name="startDate"]', day(40));
  await page.fill('[name="endDate"]', day(45));
  await page.fill('[name="nightlyRate"]', "2500");
  await button(page, "Add price override").click();
  await expect.poll(() => count("room_price_overrides")).toBeGreaterThan(0);
}

async function screens(): Promise<[string, string][]> {
  const one = async (query: string, params: unknown[] = []) => (await sql(query, params))[0]?.id as string;
  const inHouse = await one(
    "SELECT b.id FROM bookings b JOIN guests g ON g.id = b.guest_id " +
      "WHERE g.full_name = ? AND b.status = 'checked_in' LIMIT 1",
    [LONG_GUEST],
  );
  const confirmed = await one(
    "SELECT id FROM bookings WHERE status = 'confirmed' AND arrival_date > CURDATE() LIMIT 1",
  );
  const guest = await one("SELECT id FROM guests WHERE full_name = ?", [LONG_GUEST]);
  const [override] = await sql("SELECT id, room_id AS room FROM room_price_overrides LIMIT 1");
  const policy = await one("SELECT id FROM cancellation_policies LIMIT 1");
  const staff = await one("SELECT id FROM staff_accounts LIMIT 1");
  const booking = `/bookings/${inHouse}`;
  const room = `/rooms/${override.room}`;
  return [
    ["home", "/"],
    ["bookings", "/bookings"],
    ["availability", `/bookings/availability?arrivalDate=${day(1)}&departureDate=${day(3)}&occupants=2`],
    ["booking-new", "/bookings/new"],
    ["walk-in", "/bookings/walk-in"],
    ["booking-detail", booking],
    ["bill", `${booking}/bill`],
    ["payment-new", `${booking}/payments/new`],
    ["food-notes", `${booking}/food-notes`],
    ["extend", `${booking}/extend`],
    ["early-check-out", `${booking}/early-check-out`],
    ["check-out", `${booking}/check-out`],
    ["edit", `/bookings/${confirmed}/edit`],
    ["cancel", `/bookings/${confirmed}/cancel`],
    ["no-show", `/bookings/${confirmed}/no-show`],
    ["created", `/bookings/created?ids=${inHouse},${confirmed}`],
    ["payments", "/payments"],
    ["guests", "/guests"],
    ["guest-new", "/guests/new"],
    ["guest-detail", `/guests/${guest}`],
    ["guest-edit", `/guests/${guest}/edit`],
    ["rooms", "/rooms"],
    ["room-new", "/rooms/new"],
    ["room-edit", `${room}/edit`],
    ["room-deactivate", `${room}/deactivate`],
    ["price-new", `${room}/prices/new`],
    ["price-edit", `${room}/prices/${override.id}/edit`],
    ["price-delete", `${room}/prices/${override.id}/delete`],
    ["policies", "/cancellation-policies"],
    ["policy-new", "/cancellation-policies/new"],
    ["policy-edit", `/cancellation-policies/${policy}/edit`],
    ["staff", "/staff"],
    ["staff-new", "/staff/new"],
    ["staff-edit", `/staff/${staff}/edit`],
    ["activity-log", "/activity-log"],
    ["settings", "/settings"],
    ["password", "/account/password"],
    ["logout", "/logout"],
    ["not-found", "/no-such-page"],
    ["bad-booking-id", "/bookings/abc"],
  ];
}

test("every screen: fits, labelled, tappable, and free of script errors", async ({ page }, testInfo) => {
  test.setTimeout(300_000);
  const project = testInfo.project.name;
  await page.goto(url(info.adminPath));
  await shot(page, `${project}--sign-in`);
  await signIn(page);
  await seed(page);
  const touch = !["desktop-chromium", "firefox"].includes(project);
  for (const [name, path] of await screens()) {
    const response = await page.goto(url(path), { waitUntil: "load" });
    await page.waitForTimeout(150);
    const result = await page.evaluate((isTouch) => {
      const width = document.documentElement.clientWidth;
      const visible = (el: Element) => {
        const box = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return (
          box.width > 1 && box.height > 1 && style.visibility !== "hidden" && !el.closest(".visually-hidden,.skip-link")
        );
      };
      const label = (el: Element) => {
        const text = (el.textContent || (el as HTMLInputElement).name || "").trim().replace(/\s+/g, " ").slice(0, 40);
        return `${el.tagName.toLowerCase()} "${text}"`;
      };
      const scrolls = (el: Element) => {
        for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
          if (["auto", "scroll"].includes(getComputedStyle(node).overflowX)) return true;
        }
        return false;
      };
      const controls = [
        ...document.querySelectorAll("a[href],button,input:not([type=hidden]),select,textarea,summary"),
      ].filter(visible);
      return {
        pageOverflow: document.documentElement.scrollWidth - width,
        offScreen: [...document.querySelectorAll("main *,header *")]
          .filter(
            (el) =>
              visible(el) &&
              !scrolls(el) &&
              (el.getBoundingClientRect().right > width + 1 || el.getBoundingClientRect().left < -1),
          )
          .slice(0, 4)
          .map(label),
        clipped: [...document.querySelectorAll<HTMLElement>("main *,header *")]
          .filter(
            (el) =>
              visible(el) &&
              el.children.length === 0 &&
              el.scrollWidth > el.clientWidth + 2 &&
              getComputedStyle(el).overflowX === "hidden",
          )
          .slice(0, 4)
          .map(label),
        unlabelled: [
          ...document.querySelectorAll<HTMLInputElement>("input:not([type=hidden]):not([type=submit]),select,textarea"),
        ]
          .filter((el) => !el.labels?.length && !el.getAttribute("aria-label"))
          .map((el) => el.name),
        duplicateIds: [
          ...new Set(
            [...document.querySelectorAll("[id]")].map((el) => el.id).filter((id, i, all) => all.indexOf(id) !== i),
          ),
        ],
        headings: document.querySelectorAll("h1").length,
        smallTargets: !isTouch
          ? []
          : controls
              .filter((el) => {
                const inline = el.tagName === "A" && getComputedStyle(el).display === "inline";
                const box = el.getBoundingClientRect();
                const target =
                  (el as HTMLInputElement).type === "checkbox" ? el.closest("label")!.getBoundingClientRect() : box;
                return !inline && (target.height < 40 || target.width < 24);
              })
              .map((el) => {
                const box = el.getBoundingClientRect();
                return `${label(el)} ${Math.round(box.width)}x${Math.round(box.height)}`;
              })
              .slice(0, 8),
        zoomInputs: !isTouch
          ? []
          : [...document.querySelectorAll<HTMLElement>("input:not([type=hidden]):not([type=checkbox]),select,textarea")]
              .filter((el) => visible(el) && parseFloat(getComputedStyle(el).fontSize) < 16)
              .map((el) => (el as HTMLInputElement).name)
              .slice(0, 5),
        smallText: !isTouch
          ? []
          : [...document.querySelectorAll("main *")]
              .filter(
                (el) =>
                  visible(el) &&
                  el.children.length === 0 &&
                  el.textContent!.trim() &&
                  parseFloat(getComputedStyle(el).fontSize) < 12,
              )
              .map(label)
              .slice(0, 4),
        height: document.documentElement.scrollHeight,
      };
    }, touch);
    record("layout", { project, screen: name, status: response!.status(), ...result });
    await shot(page, `${project}--${name}`);
  }
});

test("navigation and primary actions are reachable", async ({ page }, testInfo) => {
  await signIn(page);
  await seed(page);
  await page.goto(url("/"));
  const summary = page.locator(".nav-summary");
  const collapsible = await summary.isVisible();
  const open = await page.locator("[data-navigation]").evaluate((el) => (el as HTMLDetailsElement).open);
  const header = await page.locator(".site-header").boundingBox();
  const heading = await page.locator("main h1, .topbar-heading").first().boundingBox();
  const viewport = page.viewportSize()!;
  const headerHeight = Math.round(header!.height);
  const headingY = Math.round(heading?.y ?? -1);
  record("observations", {
    topic: `navigation on ${testInfo.project.name}`,
    text:
      `menu toggle visible=${collapsible}, open on load=${open}, ` +
      `header height=${headerHeight} of ${viewport.height}, page title at y=${headingY}`,
  });
  await shot(page, `${testInfo.project.name}--home-fold`, false);
  await page.goto(url("/bookings/walk-in"));
  await page.fill('[name="departureDate"]', day(2));
  await page.locator('[name="departureDate"]').blur();
  await expect(page.locator(".pick-card").first()).toBeVisible();
  const free = page.locator(".pick-card:not(.is-unavailable)").first();
  if (await free.count()) {
    await free.click();
    await expect(page.locator("[data-room-summary]")).toContainText("selected");
  }
  await shot(page, `${testInfo.project.name}--walk-in-rooms`);
  void chooseRoom;
});
