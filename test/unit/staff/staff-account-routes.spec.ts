import "reflect-metadata";

import {
  GUARDS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
  RENDER_METADATA,
} from "@nestjs/common/constants";
import { RequestMethod } from "@nestjs/common";
import type { Request, Response } from "express";

import { CsrfGuard } from "../../../src/auth/csrf.guard";
import {
  PERMISSION_MAP,
  PERMISSION_METADATA_KEY,
} from "../../../src/auth/permissions";
import { StaffRole } from "../../../src/staff/staff-account.entity";
import {
  StaffAccountRequestValidationError,
  isStaffAccountUuid,
  parseCreateStaffAccountDto,
  parseStaffAccountId,
  parseStaffPasswordResetDto,
  parseUpdateStaffAccountDto,
} from "../../../src/staff/staff-account.dto";
import { StaffController } from "../../../src/staff/staff.controller";
import {
  DuplicateStaffLoginError,
  LastActiveAdministratorError,
  StaffAccountService,
  StaffAccountView,
} from "../../../src/staff/staff.service";

const ACCOUNT_ID = "6f0f7d6f-56f3-4c9a-a6f6-1f0b4f57e001";

function account(overrides: Partial<StaffAccountView> = {}): StaffAccountView {
  return {
    id: ACCOUNT_ID,
    loginIdentifier: "staff@example.test",
    loginDisplay: "staff@example.test",
    displayName: "Sam Staff",
    role: StaffRole.Admin,
    status: "active",
    isActive: true,
    mustChangePassword: false,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    passwordChangedAt: null,
    ...overrides,
  };
}

function requestDouble(): Request {
  return {
    ip: "127.0.0.1",
    socket: { remoteAddress: "127.0.0.1" },
    session: {
      staffAccountId: "admin-id",
      account: {
        id: "admin-id",
        displayName: "Ada Admin",
        role: StaffRole.Admin,
        mustChangePassword: false,
      },
    },
  } as unknown as Request;
}

function responseDouble() {
  const response = {
    status: jest.fn(),
    render: jest.fn(),
    redirect: jest.fn(),
  };
  response.status.mockReturnValue(response);
  return response;
}

type ResponseDouble = ReturnType<typeof responseDouble>;

function controllerWith(staff: Record<string, jest.Mock>): StaffController {
  const csrf = {
    createToken: jest.fn().mockReturnValue("csrf-token"),
  };

  return new StaffController(
    staff as unknown as StaffAccountService,
    csrf as never,
  );
}

function validCreateBody(): Record<string, string> {
  return {
    intent: "create",
    loginIdentifier: "new.staff",
    displayName: "New Staff",
    role: "Staff",
    initialPassword: "a-secure-password",
  };
}

function expectBadRequest(action: () => unknown): StaffAccountRequestValidationError {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(StaffAccountRequestValidationError);
    const validation = error as StaffAccountRequestValidationError;
    expect(validation.getStatus()).toBe(400);
    return validation;
  }

  throw new Error("Expected the input to be rejected with HTTP 400.");
}

describe("staff-account DTO allowlists", () => {
  it("rejects unknown create fields", () => {
    const result = expectBadRequest(() =>
      parseCreateStaffAccountDto({
        ...validCreateBody(),
        passwordHash: "must-not-be-accepted",
      }),
    );

    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "form" }),
      ]),
    );
  });

  it("rejects invalid identifiers, roles, statuses, and UUIDs", () => {
    expectBadRequest(() =>
      parseCreateStaffAccountDto({
        ...validCreateBody(),
        loginIdentifier: "x",
      }),
    );
    expectBadRequest(() =>
      parseCreateStaffAccountDto({
        ...validCreateBody(),
        role: "Owner",
      }),
    );
    expectBadRequest(() =>
      parseUpdateStaffAccountDto({
        intent: "save",
        status: "disabled",
      }),
    );
    expectBadRequest(() => parseStaffAccountId("not-a-uuid"));
    expect(isStaffAccountUuid(ACCOUNT_ID)).toBe(true);
  });

  it("rejects a boolean confirmation field instead of trusting it", () => {
    expectBadRequest(() =>
      parseUpdateStaffAccountDto({
        intent: "save",
        status: "deactivated",
        confirmed: true,
      }),
    );
  });

  it("keeps unconfirmed and confirmed reset intents distinct", () => {
    const unconfirmed = parseStaffPasswordResetDto({
      intent: "reset-password",
      newPassword: "another-secure-password",
    });
    const confirmed = parseStaffPasswordResetDto({
      intent: "confirm-password-reset",
      newPassword: "another-secure-password",
    });

    expect(unconfirmed.intent).toBe("reset-password");
    expect(confirmed.intent).toBe("confirm-password-reset");
  });
});

describe("staff route metadata", () => {
  const routes = [
    ["list", RequestMethod.GET, "/"],
    ["newAccount", RequestMethod.GET, "/new"],
    ["create", RequestMethod.POST, "/"],
    ["edit", RequestMethod.GET, "/:id/edit"],
    ["update", RequestMethod.POST, "/:id"],
    ["resetPassword", RequestMethod.POST, "/:id/password"],
  ] as const;

  it.each(routes)(
    "%s declares its path, HTTP method, and Admin permission",
    (handler, method, path) => {
      const target = StaffController.prototype[handler];
      const permission = Reflect.getMetadata(
        PERMISSION_METADATA_KEY,
        target,
      );
      const guards = (Reflect.getMetadata(GUARDS_METADATA, target) ??
        []) as unknown[];

      expect(Reflect.getMetadata(PATH_METADATA, target)).toBe(path);
      expect(Reflect.getMetadata(METHOD_METADATA, target)).toBe(method);
      expect(permission).toBe(PERMISSION_MAP.admin);

      if (method === RequestMethod.POST) {
        expect(guards).toContain(CsrfGuard);
      } else {
        expect(guards).not.toContain(CsrfGuard);
        expect(Reflect.getMetadata(RENDER_METADATA, target)).toBeDefined();
      }
    },
  );
});

describe("staff controller action state machine", () => {
  it("does not mutate for unconfirmed deactivation", async () => {
    const staff = {
      getAccount: jest.fn().mockResolvedValue(account()),
      updateAccount: jest.fn(),
    };
    const controller = controllerWith(staff);
    const response = responseDouble();

    await controller.update(
      ACCOUNT_ID,
      { intent: "deactivate" },
      requestDouble(),
      response as unknown as Response,
    );

    expect(staff.updateAccount).not.toHaveBeenCalled();
    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.render).toHaveBeenCalledWith(
      "staff/confirm",
      expect.objectContaining({
        account: expect.objectContaining({ displayName: "Sam Staff" }),
        confirmation: expect.objectContaining({
          action: "deactivation",
          confirmIntent: "confirm-deactivation",
          cancelIntent: "cancel",
          requiresPassword: false,
        }),
      }),
    );
  });

  it("does not mutate when Save changes requests a demotion", async () => {
    const staff = {
      getAccount: jest.fn().mockResolvedValue(account()),
      updateAccount: jest.fn(),
    };
    const controller = controllerWith(staff);
    const response = responseDouble();

    await controller.update(
      ACCOUNT_ID,
      { intent: "save", role: "Staff" },
      requestDouble(),
      response as unknown as Response,
    );

    expect(staff.updateAccount).not.toHaveBeenCalled();
    expect(response.render).toHaveBeenCalledWith(
      "staff/confirm",
      expect.objectContaining({
        confirmation: expect.objectContaining({
          action: "demotion",
          confirmIntent: "confirm-demotion",
        }),
        form: { role: "Staff" },
      }),
    );
  });

  it("does not invoke a password mutation before confirmation", async () => {
    const staff = {
      getAccount: jest.fn().mockResolvedValue(account()),
      resetInitialPassword: jest.fn(),
    };
    const controller = controllerWith(staff);
    const response = responseDouble();

    await controller.resetPassword(
      ACCOUNT_ID,
      {
        intent: "reset-password",
        newPassword: "a-new-secure-password",
      },
      requestDouble(),
      response as unknown as Response,
    );

    expect(staff.resetInitialPassword).not.toHaveBeenCalled();
    expect(response.render).toHaveBeenCalledWith(
      "staff/confirm",
      expect.objectContaining({
        confirmation: expect.objectContaining({
          action: "password_reset",
          confirmIntent: "confirm-password-reset",
          requiresPassword: true,
        }),
      }),
    );
    const renderedModel = response.render.mock.calls[0][1];
    expect(JSON.stringify(renderedModel)).not.toContain(
      "a-new-secure-password",
    );
  });

  it("makes cancellation a non-mutating redirect", async () => {
    const staff = {
      getAccount: jest.fn(),
      updateAccount: jest.fn(),
      resetInitialPassword: jest.fn(),
    };
    const controller = controllerWith(staff);
    const response = responseDouble();

    await controller.update(
      ACCOUNT_ID,
      { intent: "cancel", displayName: "ignored" },
      requestDouble(),
      response as unknown as Response,
    );

    expect(staff.getAccount).not.toHaveBeenCalled();
    expect(staff.updateAccount).not.toHaveBeenCalled();
    expect(staff.resetInitialPassword).not.toHaveBeenCalled();
    expect(response.redirect).toHaveBeenCalledWith(
      303,
      "/admin/staff?notice=staff-cancelled",
    );
  });

  it("passes confirmed intent to the mutation only for confirmed actions", async () => {
    const staff = {
      updateAccount: jest.fn().mockResolvedValue(account()),
    };
    const controller = controllerWith(staff);
    const response = responseDouble();

    await controller.update(
      ACCOUNT_ID,
      { intent: "confirm-deactivation", status: "deactivated" },
      requestDouble(),
      response as unknown as Response,
    );

    expect(staff.updateAccount).toHaveBeenCalledWith(
      ACCOUNT_ID,
      { status: "deactivated", confirmed: true },
      expect.any(Object),
      { confirmed: true },
    );
    expect(response.redirect).toHaveBeenCalledWith(
      303,
      "/admin/staff?notice=staff-updated",
    );
  });

  it("preserves HTTP 409 service errors", async () => {
    const duplicate = new DuplicateStaffLoginError();
    const lastAdmin = new LastActiveAdministratorError();

    const createController = controllerWith({
      createAccount: jest.fn().mockRejectedValue(duplicate),
    });
    await expect(
      createController.create(
        validCreateBody(),
        requestDouble(),
        responseDouble() as unknown as Response,
      ),
    ).rejects.toBe(duplicate);
    expect(duplicate.getStatus()).toBe(409);

    const updateController = controllerWith({
      updateAccount: jest.fn().mockRejectedValue(lastAdmin),
    });
    await expect(
      updateController.update(
        ACCOUNT_ID,
        { intent: "confirm-deactivation", status: "deactivated" },
        requestDouble(),
        responseDouble() as unknown as Response,
      ),
    ).rejects.toBe(lastAdmin);
    expect(lastAdmin.getStatus()).toBe(409);
  });

  it("rejects malformed ids and unknown fields before service calls", async () => {
    const staff = {
      getAccount: jest.fn(),
      updateAccount: jest.fn(),
      createAccount: jest.fn(),
    };
    const controller = controllerWith(staff);

    await expect(
      controller.update(
        "bad-id",
        { intent: "deactivate" },
        requestDouble(),
        responseDouble() as unknown as Response,
      ),
    ).rejects.toBeInstanceOf(StaffAccountRequestValidationError);

    await expect(
      controller.create(
        { ...validCreateBody(), unexpected: "value" },
        requestDouble(),
        responseDouble() as unknown as Response,
      ),
    ).rejects.toBeInstanceOf(StaffAccountRequestValidationError);

    expect(staff.getAccount).not.toHaveBeenCalled();
    expect(staff.updateAccount).not.toHaveBeenCalled();
    expect(staff.createAccount).not.toHaveBeenCalled();
  });
});