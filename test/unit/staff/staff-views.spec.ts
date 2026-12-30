import "reflect-metadata";

import { join } from "node:path";

import express = require("express");

import { configureHandlebarsViews } from "../../../src/common/views/handlebars-view";
import { StaffRole } from "../../../src/staff/staff-account.entity";

const ACCOUNT_ID = "6f0f7d6f-56f3-4c9a-a6f6-1f0b4f57e001";

function render(view: string, model: unknown): Promise<string> {
  const app = express();
  (
    app as unknown as {
      setLocal(key: string, value: unknown): unknown;
    }
  ).setLocal = (key, value) => app.set(key, value);
  configureHandlebarsViews(app as never, {
    viewsDirectory: join(__dirname, "..", "..", "..", "views"),
  });

  return new Promise((resolve, reject) => {
    app.render(view, model as Record<string, unknown>, (error, html) => {
      if (error) {
        reject(error);
        return;
      }

      resolve(html ?? "");
    });
  });
}

const layout = {
  productName: "Room Booking and Guest Management",
  displayName: "Ada Admin",
  role: StaffRole.Admin,
  navigation: [
    { label: "Home", href: "/", active: false },
    { label: "Staff", href: "/staff", active: true },
  ],
  csrfToken: "csrf-token",
};

function account(overrides: Record<string, unknown> = {}) {
  return {
    id: ACCOUNT_ID,
    loginIdentifier: "sam@example.test",
    loginDisplay: "sam@example.test",
    displayName: "Sam Staff",
    role: StaffRole.Staff,
    status: "active",
    isActive: true,
    mustChangePassword: false,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    passwordChangedAt: null,
    ...overrides,
  };
}

function confirmation(overrides: Record<string, unknown> = {}) {
  return {
    action: "deactivation",
    title: "Deactivate this staff member?",
    consequence: "They will no longer be able to sign in, and their current sessions will end.",
    confirmLabel: "Deactivate staff member",
    cancelLabel: "Cancel",
    confirmIntent: "confirm-deactivation",
    cancelIntent: "cancel",
    requiresPassword: false,
    ...overrides,
  };
}

describe("staff-account administration pages", () => {
  it("renders the staff list with one primary action and escaped records", async () => {
    const html = await render("staff/list", {
      ...layout,
      pageTitle: "Staff members",
      accounts: [account({ displayName: "Sam <script>alert('x')</script>" })],
      feedback: { kind: "success", text: "Staff member added." },
    });

    expect(html).toContain("Staff member added.");
    expect(html).toContain(">Add staff member</a>");
    expect(html).toContain('href="/staff/new"');
    expect(html).toContain("staff-table");
    expect(html).toContain("Sam &lt;script&gt;alert(&#x27;x&#x27;)&lt;/script&gt;");
    expect(html).not.toContain("<script>alert('x')</script>");
    expect(html.match(/button button-primary/g)).toHaveLength(1);
  });

  it("renders new-account defaults, safe preserved values, and field errors", async () => {
    const html = await render("staff/new", {
      ...layout,
      pageTitle: "Add staff member",
      form: {
        loginIdentifier: "sam <script>",
        displayName: "Sam <script>alert('x')</script>",
        role: StaffRole.Staff,
        status: "active",
      },
      fieldErrors: [{ field: "loginIdentifier", message: "Enter a staff login." }],
    });

    expect(html).toMatch(/method="post"\s+action="\/staff"/);
    expect(html).toMatch(/name="_csrf"\s+value="csrf-token"/);
    expect(html).toMatch(/name="action"\s+value="create"/);
    expect(html).toMatch(/name="intent"\s+value="create"/);
    expect(html).toMatch(/<option\s+value="Staff"\s+selected\s*>/);
    expect(html).toMatch(/<option\s+value="active"\s+selected\s*>/);
    expect(html).toContain("Sam &lt;script&gt;alert(&#x27;x&#x27;)&lt;/script&gt;");
    expect(html).not.toContain("<script>alert('x')</script>");
    expect(html).toContain("Login identifier: Enter a staff login.");
    expect(html).toContain('id="loginIdentifier-error"');
    expect(html).not.toMatch(/name="initialPassword"[^>]*value=/);
    expect(html.match(/button button-primary/g)).toHaveLength(1);
  });

  it("renders edit actions with the current role and status selected", async () => {
    const html = await render("staff/edit", {
      ...layout,
      pageTitle: "Edit staff member",
      account: account({ role: StaffRole.Admin }),
      form: {
        displayName: "Sam Staff",
        role: StaffRole.Admin,
        status: "deactivated",
      },
      fieldErrors: [{ field: "displayName", message: "Enter a display name." }],
    });

    expect(html).toMatch(new RegExp(`method="post"\\s+action="/staff/${ACCOUNT_ID}"`));
    expect(html).toMatch(/name="action"\s+value="save"/);
    expect(html).toMatch(/name="intent"\s+value="save"/);
    expect(html).toContain(">Save changes</button>");
    expect(html).toMatch(/name="intent"\s+value="deactivate"/);
    expect(html).toMatch(/name="intent"\s+value="demote"/);
    expect(html).toContain(`action="/staff/${ACCOUNT_ID}/password"`);
    expect(html).toMatch(/name="intent"\s+value="reset-password"/);
    expect(html).toMatch(/<option\s+value="Admin"\s+selected\s*>/);
    expect(html).toMatch(/<option\s+value="deactivated"\s+selected\s*>/);
    expect(html).not.toMatch(/name="newPassword"[^>]*value=/);
    expect(html.match(/button button-primary/g)).toHaveLength(1);
  });

  it("renders a named, non-mutating confirmation with safe hidden fields", async () => {
    const html = await render("staff/confirm", {
      ...layout,
      pageTitle: "Deactivate this staff member?",
      account: account({ displayName: "Sam <script>alert('x')</script>" }),
      confirmation: confirmation(),
      form: {
        displayName: "Sam <script>alert('x')</script>",
        role: StaffRole.Staff,
        status: "deactivated",
      },
    });

    expect(html).toContain("Deactivate this staff member?");
    expect(html).toContain("Staff member:</strong> Sam &lt;script&gt;alert(&#x27;x&#x27;)&lt;/script&gt;");
    expect(html).toContain("no longer be able to sign in");
    expect(html).toMatch(/name="action"\s+value="confirm-deactivation"/);
    expect(html).toMatch(/name="intent"\s+value="confirm-deactivation"/);
    expect(html).toMatch(/name="displayName"\s+value="Sam &lt;script&gt;/);
    expect(html).toMatch(/name="status"\s+value="deactivated"/);
    expect(html).toMatch(/name="intent"\s+value="cancel"/);
    expect(html).toContain(">Cancel</button>");
    expect(html).toContain("data-confirmation-cancel");
    expect(html).not.toContain("<script>alert('x')</script>");
    expect(html.match(/button button-primary/g)).toHaveLength(1);
  });

  it("collects a password only on the password-reset confirmation", async () => {
    const html = await render("staff/confirm", {
      ...layout,
      pageTitle: "Set a new initial password?",
      account: account(),
      confirmation: confirmation({
        action: "password_reset",
        title: "Set a new initial password?",
        consequence: "They will be signed out and must change this password the next time they sign in.",
        confirmLabel: "Set new initial password",
        confirmIntent: "confirm-password-reset",
        requiresPassword: true,
      }),
      form: {},
    });

    expect(html).toContain(`action="/staff/${ACCOUNT_ID}/password"`);
    expect(html).toMatch(/name="action"\s+value="confirm-password-reset"/);
    expect(html).toMatch(/name="intent"\s+value="confirm-password-reset"/);
    expect(html).toContain('name="newPassword"');
    expect(html).toContain('autocomplete="new-password"');
    expect(html).not.toMatch(/name="newPassword"[^>]*value=/);
    expect(html).not.toContain("passwordHash");
    expect(html).toContain("must change this password");
  });
});
