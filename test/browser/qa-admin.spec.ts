import {
  another,
  button,
  count,
  createBooking,
  createRoom,
  day,
  expect,
  info,
  record,
  shot,
  signIn,
  sql,
  test,
  unique,
  url,
} from "./qa-helpers";

test.skip(!info, "start test/browser/qa-server.js first");
test.beforeEach(async ({ page }) => signIn(page));

const errors = (page: any) => page.locator("[data-inline-error]");
const done = (page: any, path: RegExp) => page.waitForURL((u: URL) => path.test(u.pathname));
const note = async (page: any, topic: string) =>
  record("observations", { topic, text: (await errors(page).allTextContents()).join(" | ") });

test("rooms: validation, duplicate, edit, filters, deactivate and reactivate", async ({ page }) => {
  await page.goto(url("/rooms/new"));
  await button(page, "Add room").click();
  await expect(errors(page).first()).toBeVisible();
  await shot(page, "room-validation");
  const room = await createRoom(page);
  await page.goto(url("/rooms/new"));
  await page.fill('[name="roomNumber"]', room.number.toLowerCase());
  await page.fill('[name="capacity"]', "2");
  await page.fill('[name="baseNightlyRate"]', "900");
  await button(page, "Add room").click();
  await expect(errors(page).first()).toContainText("already exists");

  await page.goto(url(`/rooms/${room.id}/edit`));
  await page.fill('[name="capacity"]', "99");
  await button(page, "Save changes").click();
  await expect(errors(page).first()).toBeVisible();
  await page.fill('[name="capacity"]', "4");
  await button(page, "Save changes").click();
  await expect.poll(() => count("rooms", "id = ? AND capacity = 4", [room.id])).toBe(1);

  await page.goto(url(`/rooms/${room.id}/deactivate`));
  await page.getByRole("link", { name: "Cancel", exact: true }).click();
  await done(page, /edit$/);
  await page.goto(url(`/rooms/${room.id}/deactivate`));
  await page.keyboard.press("Escape");
  await done(page, /edit$/);
  await page.goto(url(`/rooms/${room.id}/deactivate`));
  await button(page, "Deactivate room").click();
  await expect.poll(() => count("rooms", "id = ? AND is_active = 0", [room.id])).toBe(1);
  await page.goto(url("/rooms"));
  for (const chip of await page.locator("a.chip").all()) {
    const href = (await chip.getAttribute("href"))!;
    expect((await page.request.get(url(href))).status()).toBe(200);
  }
  await page
    .getByRole("button", { name: `Reactivate room ${room.number}` })
    .or(page.locator(`form[aria-label="Reactivate room ${room.number}"] button`))
    .first()
    .click();
  await expect.poll(() => count("rooms", "id = ? AND is_active = 1", [room.id])).toBe(1);
});

test("rooms in use cannot be deactivated or shrunk, with a readable reason", async ({ page }) => {
  const room = await createRoom(page);
  await createBooking(page, [room], { from: 2, to: 4, adults: "3" });
  await page.goto(url(`/rooms/${room.id}/deactivate`));
  await button(page, "Deactivate room").click();
  await expect(errors(page).first()).toContainText("confirmed or checked-in booking");
  await shot(page, "room-deactivate-refused");
  await page.goto(url(`/rooms/${room.id}/edit`));
  await page.fill('[name="capacity"]', "1");
  await button(page, "Save changes").click();
  await expect(errors(page).first()).toContainText("3 people");
});

test("price overrides: add, overlap refused, edit and remove", async ({ page }) => {
  const room = await createRoom(page);
  const open = () => page.goto(url(`/rooms/${room.id}/prices/new`));
  await open();
  await button(page, "Add price override").click();
  await expect(errors(page).first()).toBeVisible();
  const fill = async (from: number, to: number, rate: string) => {
    await page.fill('[name="startDate"]', day(from));
    await page.fill('[name="endDate"]', day(to));
    await page.fill('[name="nightlyRate"]', rate);
  };
  await fill(20, 25, "1800");
  await button(page, "Add price override").click();
  await expect.poll(() => count("room_price_overrides", "room_id = ?", [room.id])).toBe(1);
  await open();
  await fill(22, 27, "1900");
  await button(page, "Add price override").click();
  await expect(errors(page).first()).toBeVisible();
  await note(page, "overlapping price message");
  const [row] = await sql("SELECT id FROM room_price_overrides WHERE room_id = ?", [room.id]);
  await page.goto(url(`/rooms/${room.id}/prices/${row.id}/edit`));
  await page.fill('[name="nightlyRate"]', "2000");
  await button(page, "Save changes").click();
  await expect.poll(() => count("room_price_overrides", "id = ? AND nightly_rate = 2000", [row.id])).toBe(1);
  await page.goto(url(`/rooms/${room.id}/prices/${row.id}/delete`));
  await button(page, "Remove price override").click();
  await expect.poll(() => count("room_price_overrides", "room_id = ?", [room.id])).toBe(0);
});

test("guests: validation, search, edit, preferences, deactivate and reactivate", async ({ page }) => {
  const name = unique("Meera ");
  await page.goto(url("/guests/new"));
  await button(page, /guest/i).click();
  await expect(errors(page).first()).toBeVisible();
  await page.fill('[name="fullName"]', name);
  await page.fill('[name="email"]', "not-an-email");
  await page.locator("form.form-region button[type=submit]").click();
  await expect(errors(page).first()).toBeVisible();
  await page.fill('[name="email"]', "meera@example.invalid");
  await page.fill('[name="phone"]', "9123456780");
  await page.fill('[name="address"]', "12 Lake Road");
  await page.fill('[name="identityReference"]', "ID-998877");
  await page.locator("form.form-region button[type=submit]").click();
  await expect.poll(() => count("guests", "full_name = ?", [name])).toBe(1);
  const [{ id }] = await sql("SELECT id FROM guests WHERE full_name = ?", [name]);

  await page.goto(url("/guests"));
  await page.fill("#guest-search-q", name);
  await button(page, "Search").click();
  await page.waitForURL(/q=/);
  await expect(page.locator("main")).toContainText(name);
  await page.getByRole("link", { name: "Clear search" }).click();
  await page.goto(url(`/guests/${id}/edit`));
  await page.fill('[name="phone"]', "9000011111");
  await page.locator("form.form-region button[type=submit]").click();
  await expect.poll(() => count("guests", "id = ? AND phone = '9000011111'", [id])).toBe(1);

  await page.goto(url(`/guests/${id}`));
  await button(page, "Add preference").click();
  await expect(errors(page).first()).toBeVisible();
  await page.locator("#new-preference-category").selectOption({ index: 1 });
  await page.fill("#new-preference-details", "Quiet floor");
  await button(page, "Add preference").click();
  await expect.poll(() => count("guest_preferences", "guest_id = ?", [id])).toBe(1);
  await page.goto(url(`/guests/${id}`));
  await page.locator("textarea[id^=preference-details-]").fill("High floor");
  await button(page, "Save preference").click();
  await expect.poll(() => count("guest_preferences", "guest_id = ? AND details = 'High floor'", [id])).toBe(1);
  await page.goto(url(`/guests/${id}`));
  await button(page, "Remove").click();
  await expect.poll(() => count("guest_preferences", "guest_id = ?", [id])).toBe(0);
  await page.goto(url(`/guests/${id}`));
  await button(page, "Deactivate guest").click();
  await expect.poll(() => count("guests", "id = ? AND is_active = 0", [id])).toBe(1);
  await page.goto(url(`/guests/${id}`));
  await button(page, "Reactivate guest").click();
  await expect.poll(() => count("guests", "id = ? AND is_active = 1", [id])).toBe(1);
});

test("cancellation policies: validation, create, edit, default, deactivate, reactivate", async ({ page }) => {
  const name = unique("Flexible ");
  await page.goto(url("/cancellation-policies/new"));
  await page.locator("form.form-region button[type=submit]").click();
  await expect(errors(page).first()).toBeVisible();
  await page.fill('[name="name"]', name);
  await page.fill('[name="cutoffDays"]', "3");
  await page.selectOption('[name="lateChargeType"]', "percent");
  await page.fill('[name="lateChargeValue"]', "250");
  await page.locator("form.form-region button[type=submit]").click();
  await expect(errors(page).first()).toBeVisible();
  await page.fill('[name="lateChargeValue"]', "50");
  await page.locator("form.form-region button[type=submit]").click();
  await expect.poll(() => count("cancellation_policies", "name = ?", [name])).toBe(1);
  const [{ id }] = await sql("SELECT id FROM cancellation_policies WHERE name = ?", [name]);
  const [{ id: original }] = await sql("SELECT id FROM cancellation_policies WHERE is_default = 1");
  const list = () => page.goto(url("/cancellation-policies"));
  await list();
  await page.locator(`form[aria-label="Make ${name} the default policy"] button`).click();
  await expect.poll(() => count("cancellation_policies", "id = ? AND is_default = 1", [id])).toBe(1);
  await page.goto(url(`/cancellation-policies/${original}/edit`));
  await button(page, "Make default").click();
  await expect.poll(() => count("cancellation_policies", "id = ? AND is_default = 1", [original])).toBe(1);
  await list();
  await page.locator(`form[aria-label="Deactivate ${name}"] button`).click();
  await expect.poll(() => count("cancellation_policies", "id = ? AND is_active = 0", [id])).toBe(1);
  await list();
  await page.locator(`form[aria-label="Reactivate ${name}"] button`).click();
  await expect.poll(() => count("cancellation_policies", "id = ? AND is_active = 1", [id])).toBe(1);
});

test("staff: password rules, edit, reset, deactivate with confirmation, last administrator", async ({ page }) => {
  const login = `${unique("desk")}@example.invalid`;
  await page.goto(url("/staff/new"));
  await button(page, "Add staff member").click();
  await expect(errors(page).first()).toBeVisible();
  await page.fill('[name="loginIdentifier"]', login);
  await page.fill('[name="displayName"]', "Front Desk");
  await page.selectOption('[name="role"]', "Staff");
  for (const weak of ["123456", "1234567", "password123", "Welcome@2026", "aaaaaaaa"]) {
    await page.fill('[name="initialPassword"]', weak);
    await button(page, "Add staff member").click();
    await expect(errors(page).first(), weak).toBeVisible();
    record("observations", { topic: `message for ${weak}`, text: (await errors(page).allTextContents()).join(" | ") });
  }
  await shot(page, "staff-weak-password");
  expect(await count("staff_accounts", "login_identifier = ?", [login])).toBe(0);
  await page.fill('[name="initialPassword"]', "Maple-Stairs-42");
  await button(page, "Add staff member").click();
  await done(page, /\/staff$/);
  await expect.poll(() => count("staff_accounts", "login_identifier = ?", [login])).toBe(1);
  const [{ id }] = await sql("SELECT id FROM staff_accounts WHERE login_identifier = ?", [login]);
  const edit = () => page.goto(url(`/staff/${id}/edit`));
  const saved = () => page.waitForURL(/\/staff(\?.*)?$/);
  await edit();
  await page.fill('form.form-region [name="displayName"]', "Night Desk");
  await button(page, "Save changes").click();
  await saved();
  await expect.poll(() => count("staff_accounts", "id = ? AND display_name = 'Night Desk'", [id])).toBe(1);

  await edit();
  await page.fill('[name="newPassword"]', "password123");
  await button(page, "Reset password").click();
  await expect(errors(page).first()).toBeVisible();
  await page.fill('[name="newPassword"]', "Copper-Lantern-7");
  await button(page, "Reset password").click();
  await expect(page.locator("main [data-confirmation-cancel]")).toBeVisible();
  await shot(page, "reset-confirm");
  const before = await sql("SELECT password_hash FROM staff_accounts WHERE id = ?", [id]);
  const again = page.locator('main [name="newPassword"]');
  if (await again.isVisible()) await again.fill("Copper-Lantern-7");
  await page.locator("main button.button-primary").click();
  await saved();
  await expect
    .poll(async () => (await sql("SELECT password_hash FROM staff_accounts WHERE id = ?", [id]))[0].password_hash)
    .not.toBe(before[0].password_hash);

  await edit();
  await button(page, "Deactivate account").click();
  await expect(page.locator("main [data-confirmation-cancel]")).toBeVisible();
  await page.locator("main [data-confirmation-cancel]").click();
  await saved();
  await expect.poll(() => count("staff_accounts", "id = ? AND is_active = 1", [id])).toBe(1);
  await edit();
  await button(page, "Deactivate account").click();
  await expect(page.locator("main [data-confirmation-cancel]")).toBeVisible();
  await page.locator("main button.button-primary").click();
  await saved();
  await expect.poll(() => count("staff_accounts", "id = ? AND is_active = 0", [id])).toBe(1);
  await edit();
  await button(page, "Activate account").click();
  const confirm = page.locator("main button.button-primary");
  await page.waitForTimeout(1500);
  if (await page.locator("main [data-confirmation-cancel]").isVisible()) await confirm.click();
  await saved();
  await expect.poll(() => count("staff_accounts", "id = ? AND is_active = 1", [id])).toBe(1);

  const [{ id: me }] = await sql("SELECT id FROM staff_accounts WHERE login_identifier = ?", [info.admin.login]);
  if ((await count("staff_accounts", "role = 'Admin' AND is_active = 1")) === 1) {
    await page.goto(url(`/staff/${me}/edit`));
    await button(page, "Deactivate account").click();
    await expect(page.locator("main [data-confirmation-cancel]")).toBeVisible();
    await page.locator("main button.button-primary").click();
    await expect(errors(page).first()).toBeVisible();
    await note(page, "last administrator message");
    expect(await count("staff_accounts", "id = ? AND is_active = 1", [me])).toBe(1);
  }
});

test("Escape cancels the account confirmation screen", async ({ page }) => {
  const [{ id: me }] = await sql("SELECT id FROM staff_accounts WHERE login_identifier = ?", [info.admin.login]);
  await page.goto(url(`/staff/${me}/edit`));
  await button(page, "Deactivate account").click();
  await expect(page.locator("main [data-confirmation-cancel]")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(1200);
  await shot(page, "escape-staff-confirm", false);
  await expect(page.locator("main [data-confirmation-cancel]"), "the button advertises Escape").toBeHidden();
});

test("own password change: every rule, then the new password works", async ({ page, browser }) => {
  const who = { login: `${unique("pw")}@example.invalid`, password: "Saffron-Gate-19" };
  await page.goto(url("/staff/new"));
  await page.fill('[name="loginIdentifier"]', who.login);
  await page.fill('[name="displayName"]', "Password Person");
  await page.selectOption('[name="role"]', "Staff");
  await page.fill('[name="initialPassword"]', who.password);
  await button(page, "Add staff member").click();
  await done(page, /\/staff$/);
  await sql("UPDATE staff_accounts SET must_change_password = 0 WHERE login_identifier = ?", [who.login]);
  const user = await another(browser, who, "staff");
  const submit = async (current: string, next: string, again = next) => {
    await user.goto(url("/account/password"));
    await user.fill('[name="currentPassword"]', current);
    await user.fill('[name="newPassword"]', next);
    await user.fill('[name="confirmPassword"]', again);
    await button(user, "Save new password").click();
  };
  await submit("wrong-current", "Indigo-River-83");
  await expect(errors(user).first()).toContainText("current password");
  await submit(who.password, "12345678");
  await expect(errors(user).first()).toBeVisible();
  await note(user, "weak new password message");
  await submit(who.password, "Indigo-River-83", "Indigo-River-84");
  await expect(errors(user).first()).toContainText("same");
  await submit(who.password, "Indigo-River-83");
  await user.waitForURL(/notice=password-changed/);
  await expect(user.locator("main")).toContainText("Your password has been changed.");
  await user.context().close();
  await (await another(browser, { login: who.login, password: "Indigo-River-83" }, "staff")).context().close();
});

test("settings: validation, hotel details and tax appear on the bill", async ({ page }) => {
  await page.goto(url("/settings"));
  await page.fill("#hotelName", "");
  await button(page, "Save").click();
  await expect(errors(page).first()).toBeVisible();
  await page.fill("#hotelName", "Lakeview Residency");
  await page.fill("#hotelEmail", "bad");
  await button(page, "Save").click();
  await expect(errors(page).first()).toBeVisible();
  await page.fill("#hotelEmail", "desk@example.invalid");
  await page.locator("#taxMode").selectOption({ index: 1 });
  await page.fill("#taxName", "GST");
  await page.fill("#taxPercent", "abc");
  await button(page, "Save").click();
  await expect(errors(page).first()).toBeVisible();
  await note(page, "invalid tax percent message");
  await page.fill("#taxPercent", "12");
  await button(page, "Save").click();
  await page.waitForURL(/saved=1/);
  await shot(page, "settings-saved");
  const room = await createRoom(page);
  const made = await createBooking(page, [room], { from: 1, to: 2 });
  await page.goto(url(`/bookings/${made.id}/bill`));
  await expect(page.locator("main")).toContainText("Lakeview Residency");
  await expect(page.locator("main")).toContainText("GST");
  await shot(page, "bill-with-tax");
  await page.goto(url("/settings"));
  await page.locator("#taxMode").selectOption({ index: 0 });
  await button(page, "Save").click();
  await page.waitForURL(/saved=1/);
});

test("activity log filters and payments list", async ({ page }) => {
  await page.goto(url("/activity-log"));
  await page.selectOption('[name="outcome"]', { index: 1 });
  await page.locator("form.audit-filters button[type=submit]").click();
  await page.waitForURL(/outcome=/);
  await expect(page.locator("main")).toContainText(/success|failure/i);
  await page.fill('[name="from"]', day(5));
  await page.fill('[name="to"]', day(1));
  await page.locator("form.audit-filters button[type=submit]").click();
  await page.waitForTimeout(800);
  record("observations", {
    topic: "activity log with From after To",
    text: (await errors(page).allTextContents()).join(" | ") || "(no message)",
  });
  await shot(page, "audit-reversed-dates", false);
  await page.goto(url("/activity-log"));
  await page.goto(url("/payments"));
  await expect(page.locator("h1")).toBeVisible();
});

test("dashboard cards and date filter lead somewhere sensible", async ({ page }) => {
  await page.goto(url("/"));
  const targets = await page.locator("a.stat").evaluateAll((all) => all.map((a) => a.getAttribute("href")!));
  expect(targets).toHaveLength(7);
  for (const href of targets) {
    if (!href.startsWith("#")) expect((await page.request.get(url(href))).status(), href).toBe(200);
    else await expect(page.locator(href)).toHaveCount(1);
  }
  await page.fill("#dashboard-date", day(2));
  await button(page, "Show").click();
  await page.waitForURL(/date=/);
  await page.getByRole("link", { name: "Back to today" }).click();
  await expect(page).toHaveURL(url("/"));
});
