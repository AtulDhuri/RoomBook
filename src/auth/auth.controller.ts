import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpException,
  Inject,
  Post,
  Render,
  Req,
  Res,
  UnauthorizedException,
} from "@nestjs/common";
import { isAdministratorPath } from "./admin-path-authorization.middleware";
import {
  clearReturnState,
  readReturnState,
  SESSION_EXPIRED_MESSAGE,
} from "./session-return";
import type { Request, Response } from "express";

import { getRequestId } from "../common/http/request-id";
import { DEFAULT_PRODUCT_NAME } from "../common/views/handlebars-view";
import {
  ErrorSummaryViewModel,
  FeedbackViewModel,
  FieldErrorViewModel,
  NavigationItem,
} from "../common/views/view-models";
import { AppConfig } from "../config/app-config";
import { APP_CONFIG } from "../config/config.tokens";
import { StaffRole } from "../staff/staff-account.entity";
import {
  AuthRequestValidationError,
  LoginDto,
  PasswordChangeDto,
  parseLoginDto,
  parseLogoutDto,
  parsePasswordChangeDto,
} from "./auth.dto";
import {
  AuthService,
  InvalidCurrentPasswordError,
  LoginResult,
  PasswordChangeNotPermittedError,
  PasswordChangeResult,
} from "./auth.service";
import { CsrfProtected } from "./csrf.guard";
import { CsrfService } from "./csrf.service";
import { navigationForSession } from "./navigation-policy";
import { Authenticated, Public } from "./permissions";
import {
  SessionMode,
} from "./session-record.entity";
import {
  clearSessionCookie,
  getRequestSession,
  parseSessionCookie,
  setSessionCookie,
} from "./session.middleware";
import {
  RequestContext,
  ResolvedSession,
  SessionService,
} from "./session.service";

/** Root-relative browser destinations for the authentication routes. */
export const AUTH_ROUTES = Object.freeze({
  login: "/login",
  adminLogin: "/login/admin",
  staffLogin: "/login/staff",
  logout: "/logout",
  password: "/account/password",
  home: "/",
} as const);

/** View names completed by the authentication view task (16.2). */
export const AUTH_VIEWS = Object.freeze({
  chooser: "auth/login-chooser",
  login: "auth/login",
  logout: "auth/logout",
  password: "auth/password",
} as const);

/** Fixed post/redirect/get notice codes; query text is never rendered. */
export const AUTH_NOTICES = Object.freeze({
  "password-changed": "Your password has been changed.",
} as const);

export type AuthNotice = keyof typeof AUTH_NOTICES;

interface LoginScreen {
  readonly title: string;
  readonly intro: string;
  readonly action: string;
}

/** Wording and form target for each role-specific sign-in screen. */
const LOGIN_SCREENS = Object.freeze({
  admin: Object.freeze({
    title: "Administrator sign in",
    intro: "Use your Administrator login and password.",
    action: AUTH_ROUTES.adminLogin,
  }),
  staff: Object.freeze({
    title: "Staff sign in",
    intro: "Use your staff login and password.",
    action: AUTH_ROUTES.staffLogin,
  }),
} satisfies Record<string, LoginScreen>);

export const INVALID_LOGIN_CREDENTIALS_MESSAGE =
  "Invalid login credentials";

/** Generic HTTP 401. The message does not reveal account state. */
export class InvalidLoginCredentialsException extends UnauthorizedException {
  constructor() {
    super(INVALID_LOGIN_CREDENTIALS_MESSAGE);
    this.name = "InvalidLoginCredentialsException";
  }
}

/** HTTP 429 carrying the positive Retry-After interval. */
export class LoginRateLimitedException extends HttpException {
  readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number) {
    super(
      {
        statusCode: 429,
        error: "Too Many Requests",
        message: "Too many login attempts. Try again later.",
        retryAfter: retryAfterSeconds,
      },
      429,
    );

    this.name = "LoginRateLimitedException";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** HTTP 400 for a wrong current password. No credential state changes. */
export class InvalidCurrentPasswordException extends BadRequestException {
  constructor() {
    super({
      statusCode: 400,
      error: "Bad Request",
      message: "The current password is incorrect.",
      fieldErrors: [
        {
          field: "currentPassword",
          message: "The current password is incorrect.",
        },
      ],
    });

    this.name = "InvalidCurrentPasswordException";
  }
}

interface AuthLayoutModel {
  readonly productName: string;
  readonly pageTitle: string;
  readonly csrfToken: string;
  readonly displayName: string;
  readonly role: StaffRole;
  readonly navigation: NavigationItem[];
}

export interface LoginChooserPageModel {
  readonly productName: string;
  readonly pageTitle: string;
}

export interface LoginPageModel {
  readonly productName: string;
  readonly pageTitle: string;
  readonly loginIntro: string;
  readonly formAction: string;
  readonly csrfToken: string;
  readonly loginIdentifier: string;
  readonly errorSummary?: ErrorSummaryViewModel;
  readonly fieldErrors?: FieldErrorViewModel[];
  readonly feedback?: FeedbackViewModel;
  readonly loginIdentifierError?: string;
  readonly passwordError?: string;
}

export interface LogoutPageModel extends AuthLayoutModel {
  readonly cancelHref?: string;
  readonly cancelLabel?: string;
}

export interface PasswordPageModel extends AuthLayoutModel {
  readonly feedback?: FeedbackViewModel;
  readonly errorSummary?: ErrorSummaryViewModel;
  readonly fieldErrors?: FieldErrorViewModel[];
  readonly currentPasswordError?: string;
  readonly newPasswordError?: string;
  readonly confirmPasswordError?: string;
}

function isAuthNotice(value: unknown): value is AuthNotice {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(AUTH_NOTICES, value)
  );
}

function sourceIp(request: Request): string {
  return (
    request.ip ??
    request.socket?.remoteAddress ??
    "unknown"
  );
}

/**
 * Browser authentication, logout, and own-password-change endpoints.
 *
 * Every route declares its permission metadata explicitly. State-changing
 * handlers use the route-bound CSRF guard so unmatched method/path
 * combinations continue to normal 404 handling rather than being treated as
 * CSRF failures.
 */
@Controller()
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly csrf: CsrfService,
    private readonly sessions: SessionService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Get("login")
  @Public()
  @Render(AUTH_VIEWS.chooser)
  showLoginChooser(): LoginChooserPageModel {
    return {
      productName: DEFAULT_PRODUCT_NAME,
      pageTitle: "Sign in",
    };
  }

  @Get("login/admin")
  @Public()
  @Render(AUTH_VIEWS.login)
  showAdminLogin(
    @Req() request: Request,
    @Res({ passthrough: true }) response?: Response,
  ): Promise<LoginPageModel> {
    return this.loginForm(request, response, LOGIN_SCREENS.admin);
  }

  @Post("login/admin")
  @Public()
  @CsrfProtected()
  adminLogin(
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    return this.performLogin(body, request, response, StaffRole.Admin);
  }

  @Get("login/staff")
  @Public()
  @Render(AUTH_VIEWS.login)
  showStaffLogin(
    @Req() request: Request,
    @Res({ passthrough: true }) response?: Response,
  ): Promise<LoginPageModel> {
    return this.loginForm(request, response, LOGIN_SCREENS.staff);
  }

  @Post("login/staff")
  @Public()
  @CsrfProtected()
  staffLogin(
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    return this.performLogin(body, request, response, StaffRole.Staff);
  }

  private async loginForm(
    request: Request,
    response: Response | undefined,
    screen: LoginScreen,
  ): Promise<LoginPageModel> {
    const session = await this.sessionForLoginForm(request, response);
    const csrfToken = this.csrfTokenFor(session);

    this.setCsrfLocal(response, csrfToken);

    return {
      productName: DEFAULT_PRODUCT_NAME,
      pageTitle: screen.title,
      loginIntro: screen.intro,
      formAction: screen.action,
      csrfToken,
      loginIdentifier: "",
      ...(readReturnState(request).expired
        ? { feedback: { kind: "error" as const, text: SESSION_EXPIRED_MESSAGE } }
        : {}),
    };
  }

  private async performLogin(
    body: unknown,
    request: Request,
    response: Response,
    requiredRole: StaffRole,
  ): Promise<void> {
    const dto: LoginDto = parseLoginDto(body);
    const result: LoginResult = await this.auth.login(
      {
        loginIdentifier: dto.loginIdentifier,
        password: dto.password,
        requiredRole,
        anonymousToken: this.presentedSessionToken(request),
      },
      this.requestContext(request),
    );

    if (result.status === "invalidCredentials") {
      throw new InvalidLoginCredentialsException();
    }

    if (result.status === "rateLimited") {
      this.setRetryAfter(response, result.retryAfterSeconds);
      throw new LoginRateLimitedException(result.retryAfterSeconds);
    }

    this.setSessionCookie(response, result.session.rawToken);
    const { path } = readReturnState(request);
    clearReturnState(request, response);

    if (result.status === "passwordChangeRequired") {
      response.redirect(303, AUTH_ROUTES.password);
      return;
    }

    // Staff are never sent on to an Administrator page.
    const allowed =
      path !== null && (requiredRole === StaffRole.Admin || !isAdministratorPath(path));
    response.redirect(303, allowed ? path : AUTH_ROUTES.home);
  }
  @Get("logout")
  @Authenticated({ allowRestricted: true })
  @Render(AUTH_VIEWS.logout)
  logoutForm(
    @Req() request: Request,
    @Res({ passthrough: true }) response?: Response,
  ): LogoutPageModel {
    const session = getRequestSession(request);
    const model: LogoutPageModel = {
      ...this.layoutModel(
        request,
        AUTH_ROUTES.logout,
        "Sign out",
        session,
      ),
      cancelHref:
        session?.mode === SessionMode.Restricted
          ? AUTH_ROUTES.password
          : AUTH_ROUTES.home,
      cancelLabel: "Cancel",
    };

    this.setCsrfLocal(response, model.csrfToken);

    return model;
  }

  @Post("logout")
  @Authenticated({ allowRestricted: true })
  @CsrfProtected()
  async logout(
    @Req() request: Request,
    @Res() response: Response,
    @Body() body: unknown = {},
  ): Promise<void> {
    const session = this.requireAuthenticatedSession(request);
    parseLogoutDto(body);

    await this.auth.logout(
      session.id,
      this.requestContext(request),
    );

    this.clearSessionCookie(response);
    clearReturnState(request, response);
    response.redirect(303, AUTH_ROUTES.login);
  }

  @Get("account/password")
  @Authenticated({ allowRestricted: true })
  @Render(AUTH_VIEWS.password)
  passwordForm(
    @Req() request: Request,
    @Res({ passthrough: true }) response?: Response,
  ): PasswordPageModel {
    const session = getRequestSession(request);
    const model = this.layoutModel(
      request,
      AUTH_ROUTES.password,
      "Change password",
      session,
    );

    this.setCsrfLocal(response, model.csrfToken);

    const notice = request.query?.notice;

    if (!isAuthNotice(notice)) {
      return model;
    }

    return {
      ...model,
      feedback: {
        kind: "success",
        text: AUTH_NOTICES[notice],
      },
    };
  }

  @Post("account/password")
  @Authenticated({ allowRestricted: true })
  @CsrfProtected()
  async changePassword(
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const session = this.requireAuthenticatedSession(request);
    const dto: PasswordChangeDto = parsePasswordChangeDto(body);

    let result: PasswordChangeResult;

    try {
      result = await this.auth.changePassword(
        {
          accountId: session.staffAccountId as string,
          sessionId: session.id,
          currentPassword: dto.currentPassword,
          newPassword: dto.newPassword,
          currentSessionToken: this.presentedSessionToken(request),
          sessionMode: session.mode,
        },
        this.requestContext(request),
      );
    } catch (error) {
      if (error instanceof InvalidCurrentPasswordError) {
        throw new InvalidCurrentPasswordException();
      }

      if (error instanceof PasswordChangeNotPermittedError) {
        throw new ForbiddenException();
      }

      throw error;
    }

    if (result.session !== null) {
      this.setSessionCookie(response, result.session.rawToken);
    }

    const destination = result.replacedRestrictedSession
      ? `${AUTH_ROUTES.home}?notice=password-changed`
      : `${AUTH_ROUTES.password}?notice=password-changed`;

    response.redirect(303, destination);
  }

  private async sessionForLoginForm(
    request: Request,
    response: Response | undefined,
  ): Promise<ResolvedSession> {
    const existing = getRequestSession(request);

    if (existing !== null) {
      return existing;
    }

    const issue = await this.sessions.createAnonymous(
      this.requestContext(request),
    );

    if (response && typeof response.setHeader === "function") {
      setSessionCookie(response, issue.rawToken, this.config);
    }

    return issue.session;
  }

  private requireAuthenticatedSession(request: Request): ResolvedSession {
    const session = getRequestSession(request);

    if (
      session === null ||
      session.staffAccountId === null ||
      session.account === null ||
      (session.mode !== SessionMode.Authenticated &&
        session.mode !== SessionMode.Restricted)
    ) {
      throw new ForbiddenException();
    }

    return session;
  }

  private layoutModel(
    request: Request,
    currentPath: string,
    pageTitle: string,
    session: ResolvedSession | null,
  ): AuthLayoutModel {
    return {
      productName: DEFAULT_PRODUCT_NAME,
      pageTitle,
      csrfToken: session === null ? "" : this.csrfTokenFor(session),
      displayName: session?.account?.displayName ?? "",
      role: session?.account?.role ?? StaffRole.Staff,
      navigation: navigationForSession(session, currentPath),
    };
  }

  private csrfTokenFor(session: ResolvedSession): string {
    try {
      return this.csrf.createToken(session);
    } catch {
      return "";
    }
  }

  private presentedSessionToken(request: Request): string | null {
    const cookie = parseSessionCookie(request.headers?.cookie);

    return cookie.status === "present" ? cookie.token : null;
  }

  private requestContext(request: Request): RequestContext {
    return {
      sourceIp: sourceIp(request),
      requestId: getRequestId(request),
    };
  }

  private setCsrfLocal(
    response: Response | undefined,
    token: string,
  ): void {
    if (response && response.locals) {
      response.locals.csrfToken = token;
    }
  }

  private setSessionCookie(response: Response, rawToken: string): void {
    setSessionCookie(response, rawToken, this.config);
  }

  private clearSessionCookie(response: Response): void {
    clearSessionCookie(response, this.config);
  }

  private setRetryAfter(response: Response, retryAfterSeconds: number): void {
    if (typeof response.setHeader === "function") {
      response.setHeader("Retry-After", String(retryAfterSeconds));
    }
  }
}

// Keep the DTO error type visible to callers that catch validation failures
// alongside the controller's HTTP-specific exceptions.
export { AuthRequestValidationError };
export type { LoginDto, PasswordChangeDto };