import {
  another,
  booking,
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
  unique,
  url,
} from "./qa-helpers";

test.skip(!info, "start test/browser/qa-server.js first");

const inlineErrors = (page: any) => page.locator("[data-inline-error]");

test.describe("sign-in and access", () => {
  test("private sign-in pages, hidden public addresses, and wrong-password messages", async ({ page }) => {
    for (const path of ["/", "/bookings", "/login", "/login/admin", "/login/staff"]) {
      expect((await page.goto(url(path)))!.status(), path).toBe(200);
      expect(new URL(page.url()).pathname, path).toBe("/");
      await expect(page.getByText("Hello World", { exact: true })).toBeVisible();
    }
    await page.goto(url(info.adminPath));
    await expect(page.locator("h1")).toHaveText("Administrator sign in");
    await button(page, "Sign in").click();
    await expect(inlineErrors(page)).toHaveCount(2);
    await page.fill('[name="loginIdentifier"]', "nobody@example.invalid");
    await page.fill('[name="password"]', "wrong-password");
    await button(page, "Sign in").click();
    await expect(page.getByText("Wrong login or password. Try again.")).toBeVisible();
    await expect(page.locator('[name="loginIdentifier"]')).toHaveValue("nobody@example.invalid");
    // The remembered portal brings a returning browser back to its sign-in page.
    await page.goto(url("/login"));
    expect(new URL(page.url()).pathname).toBe(info.adminPath);
  });

  test("repeated wrong passwords show a wait message", async ({ page }) => {
    await page.goto(url(info.staffPath));
    await page.fill('[name="loginIdentifier"]', `${unique("lock")}@example.invalid`);
    await page.fill('[name="password"]', "wrong-password");
    for (let i = 0; i < 6; i += 1) {
      const reply = page.waitForResponse((r) => r.request().method() === "POST");
      await button(page, "Sign in").click();
      await reply;
    }
    await expect(page.getByText("Too many tries. Wait a few minutes, then try again.")).toBeVisible();
  });

  test("a new account must change its password before anything else", async ({ page }) => {
    await signIn(page);
    const who = { login: `${unique("new")}@example.invalid`, password: "Start-Pass-314" };
    await page.goto(url("/staff/new"));
    await page.fill('[name="loginIdentifier"]', who.login);
    await page.fill('[name="displayName"]', "New Person");
    await page.selectOption('[name="role"]', "Staff");
    await page.fill('[name="initialPassword"]', who.password);
    await button(page, "Add staff member").click();
    await page.waitForURL(/\/staff(\?.*)?$/);
    await page.context().clearCookies();
    await signIn(page, who, "staff");
    await shot(page, "first-sign-in");
    record("observations", {
      topic: "first sign-in lands on",
      text: new URL(page.url()).pathname + " | " + (await page.locator("h1").textContent()),
    });
    for (const path of ["/", "/bookings", "/guests"]) {
      expect((await page.goto(url(path)))!.status(), path).toBe(403);
    }
    await shot(page, "first-sign-in-blocked-page");
    record("observations", {
      topic: "links offered on the blocked page",
      text: (await page.locator("a, button").allTextContents()).join(", "),
    });
  });

  for (const role of ["admin", "staff"] as const) {
    test(`every navigation link works for ${role}`, async ({ page }) => {
      if (role === "admin") await signIn(page);
      else await signIn(page, await ensureStaff(page), "staff");
      const links = await page
        .locator(".site-navigation a")
        .evaluateAll((all) => all.map((a) => [a.textContent!.trim(), a.getAttribute("href")!]));
      const expected = [
        "Dashboard",
        ...(role === "admin" ? ["Rooms"] : []),
        "Bookings",
        "Guests",
        "Payments",
        ...(role === "admin" ? ["Settings", "Staff", "Cancellation policies", "Activity log"] : []),
        "Change password",
        "Sign out",
      ];
      expect(links.map(([label]) => label)).toEqual(expected);
      for (const [label, href] of links) {
        const link = page.locator(".site-navigation a", { hasText: label });
        if (!(await link.isVisible())) await page.locator(".nav-summary").click();
        await link.click();
        await page.waitForURL((u) => u.pathname === href);
        await expect(page.locator("h1"), label).toHaveCount(1);
        await expect(page.locator(".site-navigation a[aria-current=page]"), label).toHaveText(label);
      }
    });
  }

  test("staff are refused administrator pages with a readable message", async ({ page }) => {
    await signIn(page, await ensureStaff(page), "staff");
    for (const path of ["/staff", "/rooms", "/settings", "/activity-log", "/cancellation-policies"]) {
      expect((await page.goto(url(path)))!.status(), path).toBe(403);
      await expect(page.locator("h1")).toBeVisible();
    }
    await shot(page, "staff-403");
  });
});

/** A staff account that has completed its first password change. */
async function ensureStaff(page: any) {
  const who = { login: "qa.desk@example.invalid", password: "Teak-Window-77" };
  if (await count("staff_accounts", "login_identifier = ?", [who.login])) return who;
  const admin = await another(page.context().browser());
  await admin.goto(url("/staff/new"));
  await admin.fill('[name="loginIdentifier"]', who.login);
  await admin.fill('[name="displayName"]', "Desk Staff");
  await admin.selectOption('[name="role"]', "Staff");
  await admin.fill('[name="initialPassword"]', "Start-Pass-314");
  await button(admin, "Add staff member").click();
  await admin.waitForURL(/\/staff(\?.*)?$/);
  await admin.context().close();
  const first = await another(page.context().browser(), { login: who.login, password: "Start-Pass-314" }, "staff");
  await first.goto(url("/account/password"));
  await first.fill('[name="currentPassword"]', "Start-Pass-314");
  await first.fill('[name="newPassword"]', who.password);
  await first.fill('[name="confirmPassword"]', who.password);
  await button(first, "Save new password").click();
  await first.waitForURL((u: URL) => u.pathname !== "/account/password" || u.search.includes("notice"));
  await first.context().close();
  return who;
}

test.describe("booking to check-out", () => {
  test.beforeEach(async ({ page }) => signIn(page));

  test("advance booking, check-in, partial payments, check-out and bill", async ({ page }) => {
    const room = await createRoom(page);
    const made = await createBooking(page, [room], { to: 1 });
    await page.goto(url(`/bookings/${made.id}`));
    await button(page, "Check in").click();
    await expect.poll(async () => (await booking(made.id)).status).toBe("checked_in");
    await recordPayment(page, made.id, "400");
    await recordPayment(page, made.id, "350.50");
    await expect(page.locator("main")).toContainText("249.50");
    await page.goto(url(`/bookings/${made.id}/payments/new`));
    await page.fill('[name="amount"]', "250");
    await page.selectOption('[name="method"]', "cash");
    await button(page, "Record payment").click();
    await expect(inlineErrors(page).first()).toContainText("more than the outstanding balance");
    await recordPayment(page, made.id, "249.50");
    expect(await count("payments", "booking_id = ?", [made.id])).toBe(3);
    // The departure date is tomorrow, so move this synthetic stay back one day.
    await sql("UPDATE bookings SET arrival_date = ?, departure_date = ? WHERE id = ?", [day(-1), day(0), made.id]);
    await sql("UPDATE booking_nightly_rates SET stay_date = ? WHERE booking_id = ?", [day(-1), made.id]);
    await page.goto(url("/"));
    const departure = page.locator(".dash-row", { hasText: made.guest }).locator("a", { hasText: "Check out" });
    await departure.click();
    await button(page, "Confirm check-out").click();
    await expect.poll(async () => (await booking(made.id)).status).toBe("checked_out");
    await page.goto(url(`/bookings/${made.id}/bill`));
    await expect(page.locator("main")).toContainText("1,000.00");
    await page.evaluate(() => {
      (window as any).printed = 0;
      window.print = () => {
        (window as any).printed += 1;
      };
    });
    await button(page, "Print or save as PDF").click();
    expect(await page.evaluate(() => (window as any).printed)).toBe(1);
    await shot(page, "bill-paid");
  });

  test("multi-room booking shows one combined bill", async ({ page }) => {
    const rooms = [await createRoom(page), await createRoom(page, "1500")];
    const made = await createBooking(page, rooms, { from: 3, to: 5 });
    await expect(page.locator("main")).toContainText("Rooms booked");
    await page.getByRole("link", { name: "Print one bill for all rooms" }).click();
    await expect(page.locator("main")).toContainText("5,000.00");
    expect(await count("bookings", "room_id IN (?)", [[rooms[0].id, rooms[1].id]])).toBe(2);
    await page.goto(url(`/bookings/${made.id}/bill?rooms=one`));
    await expect(page.locator("main")).not.toContainText("5,000.00");
  });

  test("date change and extension are reviewed before saving; Escape and buttons cancel", async ({ page }) => {
    const room = await createRoom(page);
    const made = await createBooking(page, [room], { from: 4, to: 6 });
    await page.goto(url(`/bookings/${made.id}/edit`));
    await page.fill('[name="departureDate"]', day(7));
    await page.locator('[name="departureDate"]').blur();
    await button(page, "Review changes").click();
    await expect(button(page, "Confirm changes")).toBeVisible();
    expect((await booking(made.id)).total).toBe("2000.00");
    await button(page, "Confirm changes").click();
    await expect.poll(async () => (await booking(made.id)).total).toBe("3000.00");
    await page.goto(url(`/bookings/${made.id}/extend`));
    await page.fill('[name="departureDate"]', day(8));
    await page.locator('[name="departureDate"]').blur();
    await button(page, "Review extension").click();
    await expect(button(page, "Confirm extension")).toBeVisible();
    await button(page, "Confirm extension").click();
    await expect.poll(async () => (await booking(made.id)).total).toBe("4000.00");
  });

  for (const flow of [
    { path: "edit", field: '[name="departureDate"]', review: "Review changes", confirm: "Confirm changes" },
    { path: "extend", field: '[name="departureDate"]', review: "Review extension", confirm: "Confirm extension" },
  ]) {
    test(`Escape leaves the ${flow.path} review screen without saving`, async ({ page }) => {
      const room = await createRoom(page);
      const made = await createBooking(page, [room], { from: 4, to: 6 });
      await page.goto(url(`/bookings/${made.id}/${flow.path}`));
      await page.fill(flow.field, day(7));
      await button(page, flow.review).click();
      await expect(button(page, flow.confirm)).toBeVisible();
      await page.keyboard.press("Escape");
      await page.waitForTimeout(1200);
      await shot(page, `escape-${flow.path}`, false);
      await expect(button(page, flow.confirm), "Escape should cancel, as the Cancel link advertises").toBeHidden();
      expect((await booking(made.id)).total).toBe("2000.00");
    });
  }

  test("cancel and no-show confirmations: keeping the booking, Escape, and confirming", async ({ page }) => {
    const room = await createRoom(page);
    const made = await createBooking(page, [room], { from: 6, to: 8 });
    await page.goto(url(`/bookings/${made.id}/cancel`));
    await page.getByRole("link", { name: "Keep booking" }).click();
    expect((await booking(made.id)).status).toBe("confirmed");
    await page.goto(url(`/bookings/${made.id}/cancel`));
    await page.keyboard.press("Escape");
    await page.waitForURL(new RegExp(`/bookings/${made.id}$`));
    await page.goto(url(`/bookings/${made.id}/cancel`));
    await button(page, "Confirm cancellation").click();
    await expect.poll(async () => (await booking(made.id)).status).toBe("cancelled");

    const second = await createBooking(page, [room], { from: 0, to: 2 });
    await sql("UPDATE bookings SET arrival_date = ? WHERE id = ?", [day(-1), second.id]);
    await page.goto(url(`/bookings/${second.id}/no-show`));
    await button(page, "Confirm no-show").click();
    await expect.poll(async () => (await booking(second.id)).status).toBe("no_show");
  });

  test("food notes can be added, edited and removed", async ({ page }) => {
    const room = await createRoom(page);
    const made = await createBooking(page, [room], { to: 2 });
    await page.goto(url(`/bookings/${made.id}/food-notes`));
    await button(page, "Add note").click();
    await expect(inlineErrors(page).first()).toBeVisible();
    await page.fill("#noteText", "No peanuts <b>please</b>");
    await button(page, "Add note").click();
    const saved = page.locator("textarea[id^=food-note-text-]");
    await expect(saved).toHaveValue("No peanuts <b>please</b>");
    await saved.fill("Vegetarian breakfast");
    await button(page, /^Save note/).click();
    await expect
      .poll(() => count("booking_food_notes", "booking_id = ? AND note_text = 'Vegetarian breakfast'", [made.id]))
      .toBe(1);
    await page.goto(url(`/bookings/${made.id}/food-notes`));
    await button(page, /^Remove note/).click();
    await expect.poll(() => count("booking_food_notes", "booking_id = ?", [made.id])).toBe(0);
  });

  test("availability search, list filters and booking validation", async ({ page }) => {
    const room = await createRoom(page);
    await page.goto(url("/bookings/availability"));
    await button(page, "Check availability").click();
    await expect(inlineErrors(page).first()).toBeVisible();
    await page.fill('[name="arrivalDate"]', day(30));
    await page.fill('[name="departureDate"]', day(32));
    await page.locator('[name="departureDate"]').blur();
    await page.fill('[name="occupants"]', "2");
    await button(page, "Check availability").click();
    await expect(page.locator("main")).toContainText(room.number);

    await page.goto(url("/bookings/new"));
    await page.locator('form button[value="create"]').click();
    await expect(inlineErrors(page).first()).toBeVisible();
    await shot(page, "booking-empty-validation");
    await page.fill('[name="arrivalDate"]', day(-2));
    await page.fill('[name="departureDate"]', day(-1));
    await page.locator('[name="departureDate"]').blur();
    await expect(page.locator("[data-room-status]")).toContainText("cannot be before today");
    await page.fill('[name="arrivalDate"]', day(5));
    await page.fill('[name="departureDate"]', day(3));
    await page.locator('[name="departureDate"]').blur();
    await expect(page.locator("[data-room-status]")).toContainText("Check-out must be after check-in");

    // No room chosen, then too many people; typed values must survive.
    await page.fill('[name="departureDate"]', day(7));
    await page.locator('[name="departureDate"]').blur();
    await page.fill('[name="guestName"]', "Validation Person");
    await page.fill('[name="guestPhone"]', "9000000001");
    await page.locator('form button[value="create"]').click();
    await expect(inlineErrors(page).first()).toContainText(/room/i);
    await chooseRoom(page, room.number);
    await page.fill('[name="adultCount"]', "9");
    await page.locator('form button[value="create"]').click();
    await expect(inlineErrors(page).first()).toContainText(/people|cannot take/i);
    await expect(page.locator('[name="guestName"]')).toHaveValue("Validation Person");
    expect(await count("guests", "full_name = 'Validation Person'")).toBe(0);

    await page.goto(url("/bookings"));
    await page.selectOption('[name="status"]', "checked_out");
    await button(page, "Apply filters").click();
    await page.waitForURL(/status=checked_out/);
    await expect(page.locator(".status-badge", { hasText: /confirmed/i })).toHaveCount(0);
    await page.getByRole("link", { name: "Clear filters" }).click();
    await expect(page).toHaveURL(url("/bookings"));
  });

  test("a room taken by someone else gives a clear message and refreshes the room cards", async ({ page, browser }) => {
    const room = await createRoom(page);
    await page.goto(url("/bookings/new"));
    await page.fill('[name="arrivalDate"]', day(10));
    await page.fill('[name="departureDate"]', day(12));
    await page.locator('[name="departureDate"]').blur();
    await chooseRoom(page, room.number);
    await page.fill('[name="guestName"]', "Late Person");
    await page.fill('[name="guestPhone"]', "9000000002");
    const other = await another(browser);
    await createBooking(other, [room], { from: 10, to: 12 });
    await other.context().close();
    await page.locator('form button[value="create"]').click();
    await expect(inlineErrors(page).first()).toContainText("no longer free");
    await expect(page.locator(".pick-card", { hasText: room.number })).toContainText("Not available");
    await shot(page, "room-taken");
    expect(await count("guests", "full_name = 'Late Person'")).toBe(0);
  });

  test("overstayed guest is shown as overdue and can be extended", async ({ page }) => {
    const room = await createRoom(page);
    const made = await createBooking(page, [room], { walkIn: true, to: 1 });
    await sql("UPDATE bookings SET arrival_date = ?, departure_date = ? WHERE id = ?", [day(-3), day(-1), made.id]);
    await page.goto(url("/"));
    await expect(
      page.locator("section[aria-labelledby=departures-title] .dash-row", { hasText: made.guest }),
    ).toContainText("Overdue since");
    await shot(page, "overdue-dashboard");
    await page.goto(url(`/bookings/${made.id}/check-out`));
    await button(page, "Confirm check-out").click();
    await expect(inlineErrors(page).first()).toBeVisible();
    await shot(page, "overdue-checkout");
    record("observations", {
      topic: "overdue check-out message",
      text: await inlineErrors(page).first().textContent(),
    });
  });
});

test.describe("duplicate submissions", () => {
  test.beforeEach(async ({ page }) => signIn(page));

  test("double-clicking Create booking saves one booking and one guest", async ({ page }) => {
    const room = await createRoom(page);
    const name = unique("Double ");
    await page.goto(url("/bookings/walk-in"));
    await page.fill('[name="departureDate"]', day(2));
    await page.locator('[name="departureDate"]').blur();
    await chooseRoom(page, room.number);
    await page.fill('[name="guestName"]', name);
    await page.fill('[name="guestPhone"]', "9111100000");
    await page.locator('form button[value="create"]').dblclick();
    await page.waitForURL(/\/bookings\/(created|[0-9a-f-]{36})/);
    expect(await count("bookings", "room_id = ?", [room.id])).toBe(1);
    expect(await count("guests", "full_name = ?", [name])).toBe(1);
  });

  test("double click, a second tab, and Back-and-resubmit record one payment each form", async ({ page, context }) => {
    const room = await createRoom(page);
    const made = await createBooking(page, [room], { to: 3 });
    const form = url(`/bookings/${made.id}/payments/new`);
    const fill = async (target: typeof page, amount: string) => {
      await target.fill('[name="amount"]', amount);
      await target.selectOption('[name="method"]', "cash");
    };
    await page.goto(form);
    await fill(page, "100");
    await button(page, "Record payment").dblclick();
    await page.waitForURL(new RegExp(`/bookings/${made.id}$`));
    expect(await count("payments", "booking_id = ?", [made.id])).toBe(1);

    await page.goBack();
    await page.waitForLoadState("load");
    await fill(page, "100");
    await button(page, "Record payment").click();
    const warning = page.getByRole("heading", { name: "Possible Duplicate Payment" });
    await expect(warning).toBeVisible();
    expect(await count("payments", "booking_id = ?", [made.id])).toBe(1);

    // Two tabs record the same payment at once: one saves, the other is asked.
    const tab = await context.newPage();
    await page.goto(form);
    await tab.goto(form);
    await fill(page, "50");
    await fill(tab, "50");
    await Promise.all([button(page, "Record payment").click(), button(tab, "Record payment").click()]);
    await expect
      .poll(
        async () =>
          (await warning.count()) + (await tab.getByRole("heading", { name: "Possible Duplicate Payment" }).count()),
      )
      .toBe(1);
    expect(await count("payments", "booking_id = ?", [made.id])).toBe(2);
  });

  test("refreshing after saving does not save twice", async ({ page }) => {
    const room = await createRoom(page);
    const made = await createBooking(page, [room], { to: 2 });
    await recordPayment(page, made.id, "100");
    await page.reload();
    await page.reload();
    expect(await count("payments", "booking_id = ?", [made.id])).toBe(1);
  });
});

test.describe("same-day early check-out", () => {
  test.beforeEach(async ({ page }) => signIn(page));

  for (const nights of [1, 3]) {
    test(`${nights}-night stay: warned, can be cancelled, keeps one night`, async ({ page }) => {
      const room = await createRoom(page);
      const made = await createBooking(page, [room], { walkIn: true, to: nights });
      await page.goto(url(`/bookings/${made.id}/check-out`));
      await button(page, "Confirm check-out").click();
      await expect(inlineErrors(page).first()).toContainText("early check-out");
      expect((await booking(made.id)).status).toBe("checked_in");

      await page.goto(url(`/bookings/${made.id}`));
      await page.getByRole("link", { name: "Early check-out" }).click();
      await expect(page.locator(".form-alert")).toContainText("first night is still charged");
      await shot(page, `same-day-${nights}-nights`);
      await page.keyboard.press("Escape");
      await page.waitForURL(new RegExp(`/bookings/${made.id}$`));
      expect((await booking(made.id)).status).toBe("checked_in");

      await page.getByRole("link", { name: "Early check-out" }).click();
      await button(page, "Confirm early check-out").click();
      await expect.poll(async () => (await booking(made.id)).status).toBe("checked_out");
      expect(await booking(made.id)).toMatchObject({ d: day(1), total: "1000.00" });
      await createBooking(page, [room], { walkIn: true, to: 1 });
    });
  }

  test("ordinary early check-out after two nights charges only those nights", async ({ page }) => {
    const room = await createRoom(page);
    const made = await createBooking(page, [room], { walkIn: true, to: 3 });
    await sql("UPDATE bookings SET arrival_date = ?, departure_date = ? WHERE id = ?", [day(-2), day(1), made.id]);
    await sql(
      "UPDATE booking_nightly_rates SET stay_date = DATE_SUB(stay_date, INTERVAL 2 DAY) " +
        "WHERE booking_id = ? ORDER BY stay_date",
      [made.id],
    );
    await page.goto(url(`/bookings/${made.id}/early-check-out`));
    await expect(page.locator(".form-alert")).toHaveCount(0);
    await button(page, "Confirm early check-out").click();
    await expect.poll(async () => (await booking(made.id)).total).toBe("2000.00");
  });
});
