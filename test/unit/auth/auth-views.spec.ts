import "reflect-metadata";

import { join } from "node:path";

import express = require("express");
import type { Request, Response } from "express";

import { AuthController } from "../../../src/auth/auth.controller";
import { SessionMode } from "../../../src/auth/session-record.entity";
import { configureHandlebarsViews } from "../../../src/common/views/handlebars-view";
import { StaffRole } from "../../../src/staff/staff-account.entity";

function session(overrides: Record<string, unknown> = {}) {
  return {
    id: "session-id",
    publicTokenId: "public-id",
    csrfSecret: Buffer.alloc(32, 7),
    staffAccountId: "account-id",
    account: {
      id: "account-id",
      displayName: "Ada Admin",
      role: StaffRole.Admin,
      mustChangePassword: false,
    },
    mode: SessionMode.Authenticated,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    lastActivityAt: new Date("2026-01-01T00:00:00.000Z"),
    absoluteExpiresAt: new Date("2026-01-01T12:00:00.000Z"),
    ...overrides,
  };
}

function requestDouble(
  resolvedSession: unknown = session(),
  query: Record<string, unknown> = {},
): Request {
  return {
    ip: "127.0.0.1",
    socket: { remoteAddress: "127.0.0.1" },
    headers: {},
    session: resolvedSession,
    query,
  } as unknown as Request;
}

function responseDouble() {
  const response = {
    headersSent: false,
    locals: {},
    status: jest.fn(),
    render: jest.fn(),
    redirect: jest.fn(),
    setHeader: jest.fn(),
    getHeader: jest.fn(),
  };
  response.status.mockReturnValue(response);
  return response;
}

function controllerWith(): AuthController {
  return new AuthController(
    {
      login: jest.fn(),
      logout: jest.fn(),
      changePassword: jest.fn(),
    } as never,
    {
      createToken: jest.fn().mockReturnValue("csrf-token"),
    } as never,
    {
      createAnonymous: jest.fn(),
    } as never,
    { nodeEnv: "test", session: { cookieSecure: false } } as never,
  );
}

function render(view: string, model: unknown): Promise<string> {
  const app = express();
  (app as unknown as {
    setLocal(key: string, value: unknown): unknown;
  }).setLocal = (key, value) => app.set(key, value);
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

describe("authentication pages", () => {
  it("renders a no-JavaScript login form with CSRF, labels, and autocomplete", async () => {
    const model = await controllerWith().showStaffLogin(
      requestDouble(),
      responseDouble() as unknown as Response,
    );
    const html = await render("auth/login", model);

    expect(html).toContain("<h1 id=\"login-page-title\">Staff sign in</h1>");
    expect(html).toContain("Use your staff login and password.");
    expect(html).toContain('method="post" action="/login/staff"');
    expect(html).toContain('name="_csrf" value="csrf-token"');
    expect(html).toContain('for="loginIdentifier"');
    expect(html).toContain('name="loginIdentifier"');
    expect(html).toContain('autocomplete="username"');
    expect(html).toContain('for="password"');
    expect(html).toContain('autocomplete="current-password"');
    expect(html.match(/class="button button-primary"/g)).toHaveLength(1);
    expect(html).toContain(">Sign in</button>");
    expect(html).not.toContain('href="/staff"');
    expect(html).not.toMatch(/name="password"[^>]*\svalue=/);
  });

  it("escapes the preserved login identifier and renders field and summary errors", async () => {
    const model = {
      productName: "Room Booking and Guest Management",
      pageTitle: "Staff sign in",
      csrfToken: "csrf-token",
      loginIdentifier: 'sam <script>alert("x")</script>',
      fieldErrors: [
        { field: "loginIdentifier", message: "Enter your staff login." },
      ],
      feedback: { kind: "error", text: "Check your details." },
    };
    const html = await render("auth/login", model);

    expect(html).toContain(
      "sam &lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;",
    );
    expect(html).not.toContain('<script>alert("x")</script>');
    expect(html).toContain("There is a problem");
    expect(html).toContain("Login identifier: Enter your staff login.");
    expect(html).toContain('id="loginIdentifier-error"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('aria-describedby="loginIdentifier-error"');
    expect(html).toContain("Check your details.");
    expect(html).not.toContain("passwordError");
  });

  it("renders the password form with new-password autocomplete and no password values", async () => {
    const model = {
      ...controllerWith().passwordForm(requestDouble()),
      currentPassword: "current-secret",
      newPassword: "new-secret-password",
      confirmPassword: "new-secret-password",
      fieldErrors: [
        {
          field: "currentPassword",
          message: "The current password is incorrect.",
        },
      ],
    };
    const html = await render("auth/password", model);

    expect(html).toContain(
      "<h1 id=\"password-page-title\">Change password</h1>",
    );
    expect(html).toContain("Enter your current password, then choose a new one.");
    expect(html).toContain('method="post" action="/account/password"');
    expect(html).toContain('name="_csrf" value="csrf-token"');
    expect(html).toContain('autocomplete="current-password"');
    expect(html).toContain('autocomplete="new-password"');
    expect(html).toContain('for="confirmPassword"');
    expect(html).toContain("Current password: The current password is incorrect.");
    expect(html).toContain("Save new password");
    expect(html.match(/class="button button-primary"/g)).toHaveLength(1);
    expect(html).not.toContain("current-secret");
    expect(html).not.toContain("new-secret-password");
    expect(html).not.toMatch(/name="currentPassword"[^>]*\svalue=/);
    expect(html).not.toMatch(/name="newPassword"[^>]*\svalue=/);
    expect(html).not.toMatch(/name="confirmPassword"[^>]*\svalue=/);
  });

  it("limits restricted-session navigation to password change and sign out", async () => {
    const restricted = session({
      mode: SessionMode.Restricted,
      account: {
        id: "account-id",
        displayName: "Ada Admin",
        role: StaffRole.Staff,
        mustChangePassword: true,
      },
    });
    const html = await render(
      "auth/password",
      controllerWith().passwordForm(requestDouble(restricted)),
    );

    expect(html).toContain('href="/account/password"');
    expect(html).toContain('href="/logout"');
    expect(html).not.toContain('href="/staff"');
    expect(html).not.toContain('href="/activity-log"');
    expect(html).not.toContain('href="/"');
  });

  it("renders success feedback from the fixed password notice", async () => {
    const model = controllerWith().passwordForm(
      requestDouble(session(), { notice: "password-changed" }),
    );
    const html = await render("auth/password", model);

    expect(html).toContain("Success");
    expect(html).toContain("Your password has been changed.");
  });

  it("renders a CSRF-protected logout form with a secondary cancel action", async () => {
    const model = controllerWith().logoutForm(
      requestDouble(),
      responseDouble() as unknown as Response,
    );
    const html = await render("auth/logout", model);

    expect(html).toContain("<h1 id=\"logout-page-title\">Sign out</h1>");
    expect(html).toContain('method="post" action="/logout"');
    expect(html).toContain('name="_csrf" value="csrf-token"');
    expect(html.match(/class="button button-primary"/g)).toHaveLength(1);
    expect(html).toContain(">Sign out</button>");
    expect(html).toContain(
      'class="button button-secondary" href="/">Cancel</a>',
    );
  });

  it("sends restricted-session logout cancellation back to password change", async () => {
    const restricted = session({ mode: SessionMode.Restricted });
    const model = controllerWith().logoutForm(
      requestDouble(restricted),
      responseDouble() as unknown as Response,
    );
    const html = await render("auth/logout", model);

    expect(html).toContain(
      'class="button button-secondary" href="/account/password">Cancel</a>',
    );
  });
});
