import "reflect-metadata";

import {
  GUARDS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
  RENDER_METADATA,
} from "@nestjs/common/constants";
import { RequestMethod } from "@nestjs/common";
import type { Request, Response } from "express";

import {
  AUTH_ROUTES,
  AUTH_VIEWS,
  AuthController,
  InvalidCurrentPasswordException,
  InvalidLoginCredentialsException,
  LoginRateLimitedException,
} from "../../../src/auth/auth.controller";
import {
  AuthRequestValidationError,
  parseLoginDto,
  parsePasswordChangeDto,
} from "../../../src/auth/auth.dto";
import { CsrfGuard } from "../../../src/auth/csrf.guard";
import {
  PERMISSION_MAP,
  PERMISSION_METADATA_KEY,
} from "../../../src/auth/permissions";
import { SessionMode } from "../../../src/auth/session-record.entity";
import { StaffRole } from "../../../src/staff/staff-account.entity";

const CONFIG = {
  nodeEnv: "test",
  session: { cookieSecure: false },
} as const;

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
  cookie?: string,
): Request {
  return {
    ip: "127.0.0.1",
    socket: { remoteAddress: "127.0.0.1" },
    headers: cookie === undefined ? {} : { cookie },
    session: resolvedSession,
    query: {},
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

type ResponseDouble = ReturnType<typeof responseDouble>;

function controllerWith(overrides: {
  auth?: Record<string, jest.Mock>;
  csrf?: Record<string, jest.Mock>;
  sessions?: Record<string, jest.Mock>;
} = {}): AuthController {
  return new AuthController(
    {
      login: jest.fn(),
      logout: jest.fn(),
      changePassword: jest.fn(),
      ...overrides.auth,
    } as never,
    {
      createToken: jest.fn().mockReturnValue("csrf-token"),
      ...overrides.csrf,
    } as never,
    {
      createAnonymous: jest.fn(),
      ...overrides.sessions,
    } as never,
    CONFIG as never,
  );
}

function expectHttpError(
  action: () => Promise<unknown>,
  status: number,
): Promise<unknown> {
  return action().then(
    () => {
      throw new Error(`Expected HTTP ${status}.`);
    },
    (error: unknown) => {
      expect(error).toMatchObject({ status });
      return error;
    },
  );
}

describe("authentication route metadata", () => {
  const routes = [
    ["showLoginChooser", RequestMethod.GET, "login", "public"],
    ["showAdminLogin", RequestMethod.GET, "login/admin", "public"],
    ["adminLogin", RequestMethod.POST, "login/admin", "public"],
    ["showStaffLogin", RequestMethod.GET, "login/staff", "public"],
    ["staffLogin", RequestMethod.POST, "login/staff", "public"],
    ["logoutForm", RequestMethod.GET, "logout", "restricted"],
    ["logout", RequestMethod.POST, "logout", "restricted"],
    [
      "passwordForm",
      RequestMethod.GET,
      "account/password",
      "restricted",
    ],
    [
      "changePassword",
      RequestMethod.POST,
      "account/password",
      "restricted",
    ],
  ] as const;

  it.each(routes)(
    "%s declares path, method, permission, and view/CSRF behavior",
    (handler, method, path, permission) => {
      const target = AuthController.prototype[handler];
      const actualPermission = Reflect.getMetadata(
        PERMISSION_METADATA_KEY,
        target,
      );
      const guards = (Reflect.getMetadata(GUARDS_METADATA, target) ??
        []) as unknown[];

      expect(Reflect.getMetadata(PATH_METADATA, target)).toBe(path);
      expect(Reflect.getMetadata(METHOD_METADATA, target)).toBe(method);
      expect(actualPermission).toBe(
        permission === "public"
          ? PERMISSION_MAP.public
          : PERMISSION_MAP.restrictedSession,
      );
      expect(PERMISSION_MAP.restrictedSession.allowRestricted).toBe(true);

      if (method === RequestMethod.POST) {
        expect(guards).toContain(CsrfGuard);
      } else {
        expect(guards).not.toContain(CsrfGuard);
        expect(Reflect.getMetadata(RENDER_METADATA, target)).toBeDefined();
      }
    },
  );
});

describe("authentication DTO allowlists", () => {
  const validLogin = {
    _csrf: "token",
    loginIdentifier: "staff@example.test",
    password: "a-password",
  };

  it("rejects unknown login fields", () => {
    expect(() =>
      parseLoginDto({ ...validLogin, role: "Admin" }),
    ).toThrow(AuthRequestValidationError);
  });

  it("accepts credentials without applying new-password rules to login", () => {
    expect(
      parseLoginDto({
        ...validLogin,
        password: "short",
      }),
    ).toEqual({
      loginIdentifier: "staff@example.test",
      password: "short",
    });
  });

  it("rejects malformed identifiers and empty passwords", () => {
    expect(() =>
      parseLoginDto({ ...validLogin, loginIdentifier: "x" }),
    ).toThrow(AuthRequestValidationError);
    expect(() =>
      parseLoginDto({ ...validLogin, password: "" }),
    ).toThrow(AuthRequestValidationError);
  });

  it("rejects unknown password fields and weak replacement passwords", () => {
    expect(() =>
      parsePasswordChangeDto({
        _csrf: "token",
        currentPassword: "old-password",
        newPassword: "a-new-secure-password",
        isAdmin: "true",
      }),
    ).toThrow(AuthRequestValidationError);
    expect(() =>
      parsePasswordChangeDto({
        _csrf: "token",
        currentPassword: "old-password",
        newPassword: "short",
      }),
    ).toThrow(AuthRequestValidationError);
  });

  it("enforces a matching confirmation when one is submitted", () => {
    expect(
      parsePasswordChangeDto({
        _csrf: "token",
        currentPassword: "old-password",
        newPassword: "a-new-secure-password",
        confirmPassword: "a-new-secure-password",
      }),
    ).toEqual({
      currentPassword: "old-password",
      newPassword: "a-new-secure-password",
    });
    expect(() =>
      parsePasswordChangeDto({
        _csrf: "token",
        currentPassword: "old-password",
        newPassword: "a-new-secure-password",
        confirmPassword: "different-password",
      }),
    ).toThrow(AuthRequestValidationError);
  });
});

describe("authentication controller behavior", () => {
  it("creates an anonymous session and CSRF token for the login form", async () => {
    const anonymous = session({
      staffAccountId: null,
      account: null,
      mode: SessionMode.Anonymous,
    });
    const sessions = {
      createAnonymous: jest.fn().mockResolvedValue({
        rawToken: "anonymous-token",
        session: anonymous,
      }),
    };
    const controller = controllerWith({ sessions });
    const response = responseDouble();

    const model = await controller.showStaffLogin(
      requestDouble(null),
      response as unknown as Response,
    );

    expect(sessions.createAnonymous).toHaveBeenCalledTimes(1);
    expect(response.setHeader).toHaveBeenCalledWith(
      "Set-Cookie",
      expect.stringContaining("rbs_session=anonymous-token"),
    );
    expect(model).toMatchObject({
      pageTitle: "Staff sign in",
      csrfToken: "csrf-token",
    });
  });

  it("redirects a successful full login to home with a new cookie", async () => {
    const anonymousToken = Buffer.alloc(32, 7).toString("base64url");
    const auth = {
      login: jest.fn().mockResolvedValue({
        status: "authenticated",
        accountId: "account-id",
        csrfToken: "new-csrf",
        session: {
          rawToken: "new-token",
          sessionId: "new-session",
          publicTokenId: "new-public",
          mode: SessionMode.Authenticated,
          session: session({ id: "new-session" }),
        },
      }),
    };
    const controller = controllerWith({ auth });
    const response = responseDouble();

    await controller.staffLogin(
      {
        _csrf: "token",
        loginIdentifier: "staff@example.test",
        password: "a-password",
      },
      requestDouble(session(), `rbs_session=${anonymousToken}`),
      response as unknown as Response,
    );

    expect(auth.login).toHaveBeenCalledWith(
      {
        loginIdentifier: "staff@example.test",
        password: "a-password",
        requiredRole: StaffRole.Staff,
        anonymousToken,
      },
      expect.any(Object),
    );
    expect(response.setHeader).toHaveBeenCalledWith(
      "Set-Cookie",
      expect.stringContaining("rbs_session=new-token"),
    );
    expect(response.redirect).toHaveBeenCalledWith(303, AUTH_ROUTES.home);
  });

  it("requires the Administrator role on the Administrator page", async () => {
    const login = jest.fn().mockResolvedValue({ status: "invalidCredentials" });
    const controller = controllerWith({ auth: { login } });

    await expectHttpError(
      () =>
        controller.adminLogin(
          {
            _csrf: "token",
            loginIdentifier: "admin@example.test",
            password: "a-password",
          },
          requestDouble(),
          responseDouble() as unknown as Response,
        ),
      401,
    );

    expect(login).toHaveBeenCalledWith(
      expect.objectContaining({ requiredRole: StaffRole.Admin }),
      expect.any(Object),
    );
  });

  it("redirects a restricted login to password change", async () => {
    const controller = controllerWith({
      auth: {
        login: jest.fn().mockResolvedValue({
          status: "passwordChangeRequired",
          accountId: "account-id",
          csrfToken: "new-csrf",
          session: {
            rawToken: "restricted-token",
            sessionId: "restricted-session",
            publicTokenId: "public",
            mode: SessionMode.Restricted,
            session: session({ mode: SessionMode.Restricted }),
          },
        }),
      },
    });
    const response = responseDouble();

    await controller.staffLogin(
      {
        _csrf: "token",
        loginIdentifier: "staff@example.test",
        password: "a-password",
      },
      requestDouble(),
      response as unknown as Response,
    );

    expect(response.redirect).toHaveBeenCalledWith(
      303,
      AUTH_ROUTES.password,
    );
  });

  it("maps invalid credentials to the exact generic HTTP 401", async () => {
    const controller = controllerWith({
      auth: {
        login: jest.fn().mockResolvedValue({ status: "invalidCredentials" }),
      },
    });
    const response = responseDouble();

    const error = (await expectHttpError(
      () =>
        controller.staffLogin(
          {
            _csrf: "token",
            loginIdentifier: "missing@example.test",
            password: "wrong-password",
          },
          requestDouble(),
          response as unknown as Response,
        ),
      401,
    )) as InvalidLoginCredentialsException;

    expect(error.message).toBe("Invalid login credentials");
    expect(error.getResponse()).toMatchObject({
      message: "Invalid login credentials",
    });
    expect(response.setHeader).not.toHaveBeenCalledWith(
      "Set-Cookie",
      expect.stringContaining("rbs_session="),
    );
  });

  it("maps throttling to HTTP 429 with Retry-After", async () => {
    const controller = controllerWith({
      auth: {
        login: jest.fn().mockResolvedValue({
          status: "rateLimited",
          retryAfterSeconds: 42,
        }),
      },
    });
    const response = responseDouble();

    const error = (await expectHttpError(
      () =>
        controller.staffLogin(
          {
            _csrf: "token",
            loginIdentifier: "staff@example.test",
            password: "wrong-password",
          },
          requestDouble(),
          response as unknown as Response,
        ),
      429,
    )) as LoginRateLimitedException;

    expect(error.retryAfterSeconds).toBe(42);
    expect(response.setHeader).toHaveBeenCalledWith("Retry-After", "42");
  });

  it("revokes logout, clears the cookie, and returns to login", async () => {
    const auth = { logout: jest.fn().mockResolvedValue(undefined) };
    const controller = controllerWith({ auth });
    const response = responseDouble();

    await controller.logout(
      requestDouble(),
      response as unknown as Response,
    );

    expect(auth.logout).toHaveBeenCalledWith(
      "session-id",
      expect.any(Object),
    );
    expect(response.setHeader).toHaveBeenCalledWith(
      "Set-Cookie",
      expect.stringContaining("Expires=Thu, 01 Jan 1970 00:00:00 GMT"),
    );
    expect(response.redirect).toHaveBeenCalledWith(303, AUTH_ROUTES.login);
  });

  it("maps a wrong current password to HTTP 400", async () => {
    const { InvalidCurrentPasswordError } = await import(
      "../../../src/auth/auth.service"
    );
    const controller = controllerWith({
      auth: {
        changePassword: jest
          .fn()
          .mockRejectedValue(new InvalidCurrentPasswordError()),
      },
    });
    const response = responseDouble();

    const error = (await expectHttpError(
      () =>
        controller.changePassword(
          {
            _csrf: "token",
            currentPassword: "wrong-password",
            newPassword: "a-new-secure-password",
          },
          requestDouble(),
          response as unknown as Response,
        ),
      400,
    )) as InvalidCurrentPasswordException;

    expect(error.getResponse()).toMatchObject({
      fieldErrors: [
        {
          field: "currentPassword",
          message: "The current password is incorrect.",
        },
      ],
    });
  });

  it("rotates a restricted session after a successful password change", async () => {
    const replacement = session({
      id: "full-session",
      mode: SessionMode.Authenticated,
    });
    const controller = controllerWith({
      auth: {
        changePassword: jest.fn().mockResolvedValue({
          session: {
            rawToken: "full-token",
            sessionId: "full-session",
            publicTokenId: "full-public",
            mode: SessionMode.Authenticated,
            session: replacement,
          },
          csrfToken: "full-csrf",
          replacedRestrictedSession: true,
        }),
      },
    });
    const response = responseDouble();

    await controller.changePassword(
      {
        _csrf: "token",
        currentPassword: "old-password",
        newPassword: "a-new-secure-password",
      },
      requestDouble(
        session({ mode: SessionMode.Restricted, mustChangePassword: true }),
        "rbs_session=restricted-token",
      ),
      response as unknown as Response,
    );

    expect(response.setHeader).toHaveBeenCalledWith(
      "Set-Cookie",
      expect.stringContaining("rbs_session=full-token"),
    );
    expect(response.redirect).toHaveBeenCalledWith(
      303,
      "/?notice=password-changed",
    );
  });

  it("renders CSRF, navigation, and fixed notice text for password pages", async () => {
    const controller = controllerWith();
    const request = requestDouble();
    request.query = { notice: "password-changed" };

    const model = await controller.passwordForm(request);

    expect(model).toMatchObject({
      pageTitle: "Change password",
      csrfToken: "csrf-token",
      feedback: {
        kind: "success",
        text: "Your password has been changed.",
      },
    });
    expect(model.navigation).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          label: "Change password",
          active: true,
        }),
      ]),
    );
    expect(AUTH_VIEWS.login).toBe("auth/login");
    expect(AUTH_VIEWS.logout).toBe("auth/logout");
    expect(AUTH_VIEWS.password).toBe("auth/password");
  });
});