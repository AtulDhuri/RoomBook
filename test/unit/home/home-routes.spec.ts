import "reflect-metadata";

import { join } from "node:path";

import {
  METHOD_METADATA,
  PATH_METADATA,
  RENDER_METADATA,
} from "@nestjs/common/constants";
import { RequestMethod } from "@nestjs/common";
import express = require("express");
import type { Request } from "express";

import {
  HOME_ACTIONS,
  HOME_ROUTE,
  HOME_VIEW,
  HomeController,
} from "../../../src/home/home.controller";
import {
  PERMISSION_MAP,
  PERMISSION_METADATA_KEY,
} from "../../../src/auth/permissions";
import { SessionMode } from "../../../src/auth/session-record.entity";
import { configureHandlebarsViews } from "../../../src/common/views/handlebars-view";
import { StaffRole } from "../../../src/staff/staff-account.entity";

function session(role: StaffRole, displayName = "Ada Admin") {
  return {
    id: "session-id",
    publicTokenId: "public-id",
    csrfSecret: Buffer.alloc(32, 7),
    staffAccountId: "account-id",
    account: {
      id: "account-id",
      displayName,
      role,
      mustChangePassword: false,
    },
    mode: SessionMode.Authenticated,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    lastActivityAt: new Date("2026-01-01T00:00:00.000Z"),
    absoluteExpiresAt: new Date("2026-01-01T12:00:00.000Z"),
  };
}

function requestDouble(role: StaffRole, displayName?: string): Request {
  return {
    session: session(role, displayName),
    query: {},
  } as unknown as Request;
}

function controllerWith(): HomeController {
  return new HomeController({
    createToken: jest.fn().mockReturnValue("csrf-token"),
  } as never);
}

function renderHome(model: unknown): Promise<string> {
  const app = express();
  (app as unknown as {
    setLocal(key: string, value: unknown): unknown;
  }).setLocal = (key, value) => app.set(key, value);
  configureHandlebarsViews(app as never, {
    viewsDirectory: join(__dirname, "..", "..", "..", "views"),
  });

  return new Promise((resolve, reject) => {
    app.render("home/index", model as Record<string, unknown>, (error, html) => {
      if (error) {
        reject(error);
        return;
      }

      resolve(html ?? "");
    });
  });
}

describe("authenticated landing route", () => {
  it("declares GET / with explicit Admin and Staff permission", () => {
    const target = HomeController.prototype.landing;

    expect(Reflect.getMetadata(PATH_METADATA, target)).toBe(HOME_ROUTE);
    expect(Reflect.getMetadata(METHOD_METADATA, target)).toBe(
      RequestMethod.GET,
    );
    expect(Reflect.getMetadata(PERMISSION_METADATA_KEY, target)).toBe(
      PERMISSION_MAP.common,
    );
    expect(Reflect.getMetadata(RENDER_METADATA, target)).toBeDefined();
  });

  it("gives Admin one primary Manage staff action and role-permitted navigation", () => {
    const model = controllerWith().landing(requestDouble(StaffRole.Admin));

    expect(model).toMatchObject({
      pageTitle: "Dashboard",
      displayName: "Ada Admin",
      role: StaffRole.Admin,
      csrfToken: "csrf-token",
      primaryAction: {
        label: "Manage staff",
        href: HOME_ACTIONS.staff,
      },
      secondaryActions: [
        { label: "Change password", href: HOME_ACTIONS.password },
        { label: "Check availability", href: HOME_ACTIONS.availability },
        { label: "New advance booking", href: HOME_ACTIONS.newBooking },
        { label: "New walk-in booking", href: HOME_ACTIONS.walkInBooking },
        { label: "Guests", href: HOME_ACTIONS.guests },
        { label: "Rooms", href: HOME_ACTIONS.rooms },
        {
          label: "Cancellation policies",
          href: HOME_ACTIONS.cancellationPolicies,
        },
      ],
    });
    expect(model.navigation).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: "Dashboard", active: true }),
        expect.objectContaining({ label: "Staff", href: "/staff" }),
        expect.objectContaining({
          label: "Activity log",
          href: "/activity-log",
        }),
        expect.objectContaining({
          label: "Rooms",
          href: "/rooms",
        }),
      ]),
    );
  });

  it("gives Staff one primary Change password action and no Admin navigation", () => {
    const model = controllerWith().landing(requestDouble(StaffRole.Staff));

    expect(model.primaryAction).toEqual({
      label: "Change password",
      href: HOME_ACTIONS.password,
    });
    expect(model.secondaryActions.map((action) => action.href)).toEqual([
      HOME_ACTIONS.availability,
      HOME_ACTIONS.newBooking,
      HOME_ACTIONS.walkInBooking,
      HOME_ACTIONS.guests,
    ]);
    expect(model.navigation).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: "Dashboard", active: true }),
        expect.objectContaining({
          label: "Change password",
          href: "/account/password",
        }),
        expect.objectContaining({ label: "Sign out", href: "/logout" }),
      ]),
    );
    expect(model.navigation).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ href: "/staff" }),
      ]),
    );
    expect(model.navigation).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ href: "/activity-log" }),
      ]),
    );
  });

  it("renders Admin primary and secondary actions", async () => {
    const html = await renderHome(
      controllerWith().landing(requestDouble(StaffRole.Admin)),
    );

    expect(html.match(/button button-primary/g)).toHaveLength(1);
    expect(html).toContain(
      'class="button button-primary" href="/staff">Manage staff</a>',
    );
    expect(html).toContain(
      'class="button button-secondary" href="/account/password">Change password</a>',
    );
    expect(html).toContain('href="/activity-log"');
    expect(html).toContain('href="/rooms"');
    expect(html).toContain('href="/bookings/new"');
    expect(html).toContain('href="/guests"');
  });

  it("renders escaped identity, visible Menu text, current-page state, and logout CSRF", async () => {
    const displayName = "Ada <script>alert(1)</script> Admin";
    const model = controllerWith().landing(
      requestDouble(StaffRole.Staff, displayName),
    );
    const html = await renderHome(model);

    expect(html).toContain("Room Booking and Guest Management");
    expect(html).toContain("Ada &lt;script&gt;alert(1)&lt;/script&gt; Admin");
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("Menu");
    expect(html).toContain('aria-current="page"');
    expect(html).toContain('action="/logout"');
    expect(html).toContain('name="_csrf" value="csrf-token"');
    expect(html.match(/button button-primary/g)).toHaveLength(1);
    expect(html).toContain(">Change password</a>");
    expect(html).not.toContain("Manage staff");
    expect(html).not.toContain('href="/staff"');
    expect(html).not.toContain('href="/rooms"');
    expect(html).not.toContain('href="/activity-log"');
  });
});