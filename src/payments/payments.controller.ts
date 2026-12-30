import { randomUUID } from "node:crypto";

import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Render,
  Req,
  Res,
} from "@nestjs/common";
import type { Request, Response } from "express";

import { CsrfProtected } from "../auth/csrf.guard";
import { CsrfService } from "../auth/csrf.service";
import { navigationForSession } from "../auth/navigation-policy";
import { Roles } from "../auth/permissions";
import { getRequestSession } from "../auth/session.middleware";
import {
  BookingQueryService,
  BookingWithDetails,
} from "../bookings/booking-query.service";
import { getRequestId } from "../common/http/request-id";
import { DEFAULT_PRODUCT_NAME } from "../common/views/handlebars-view";
import { NavigationItem } from "../common/views/view-models";
import { StaffRole } from "../staff/staff-account.entity";
import {
  parsePaymentBookingId,
  parseRecordPaymentDto,
  PaymentRequestValidationError,
} from "./payment.dto";
import { PAYMENT_METHODS, PaymentMethod } from "./payment.entity";
import {
  PaymentActorContext,
  PaymentBalanceProjection,
  PaymentNoBalanceError,
  PaymentService,
  PossibleDuplicatePaymentError,
} from "./payment.service";

/**
 * Booking-scoped manual Payment routes. Every route allows Admin and Staff.
 *
 * Payments are money already received outside the application, recorded in
 * INR. This controller registers exactly one GET form and one POST create
 * route. No payment initiation, processing, verification, collection,
 * update, delete, hosted-checkout, payment-link, gateway-webhook,
 * online-status, or automatic-refund route exists.
 */
export const PAYMENT_BOOKING_ROUTE = "bookings";
export const BOOKING_BASE_PATH = `/${PAYMENT_BOOKING_ROUTE}`;

export const PAYMENT_VIEWS = Object.freeze({
  new: "payments/new",
  duplicate: "payments/duplicate",
} as const);

const PAYMENT_METHOD_LABELS: Readonly<Record<PaymentMethod, string>> =
  Object.freeze({
    cash: "Cash",
    card_recorded: "Card (already received outside this application)",
    bank_transfer: "Bank transfer",
    other: "Other",
    upi: "UPI",
  });

export const PAYMENT_METHOD_OPTIONS = Object.freeze(
  PAYMENT_METHODS.map((method) =>
    Object.freeze({ value: method, label: PAYMENT_METHOD_LABELS[method] }),
  ),
);

interface PaymentLayoutModel {
  readonly productName: string;
  readonly displayName: string;
  readonly role: StaffRole;
  readonly navigation: NavigationItem[];
  readonly csrfToken?: string;
}

export interface RecordPaymentPageModel extends PaymentLayoutModel {
  readonly pageTitle: string;
  readonly formAction: string;
  readonly submitLabel: string;
  readonly booking: BookingWithDetails;
  readonly balance: PaymentBalanceProjection;
  readonly methodOptions: typeof PAYMENT_METHOD_OPTIONS;
  /** One-time key that makes a repeated submission harmless. */
  readonly submissionKey: string;
  readonly form: {
    readonly amount: string;
    readonly method: string;
    readonly externalReference: string;
  };
}

@Controller(PAYMENT_BOOKING_ROUTE)
export class PaymentsController {
  constructor(
    private readonly payments: PaymentService,
    private readonly bookings: BookingQueryService,
    private readonly csrf: CsrfService,
  ) {}

  @Get("/:id/payments/new")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render(PAYMENT_VIEWS.new)
  async newPayment(
    @Param("id") rawId: string,
    @Req() request: Request,
  ): Promise<RecordPaymentPageModel> {
    const bookingId = parsePaymentBookingId(rawId);
    const booking = await this.bookings.getBooking(bookingId);
    const balance = await this.payments.balanceFor(booking.id);

    if (!hasOutstandingBalance(balance)) {
      throw new PaymentNoBalanceError();
    }

    return {
      ...this.layoutModel(
        request,
        `${BOOKING_BASE_PATH}/${booking.id}/payments/new`,
      ),
      pageTitle: "Record payment",
      formAction: `${BOOKING_BASE_PATH}/${booking.id}/payments`,
      submitLabel: "Record payment",
      booking,
      balance,
      methodOptions: PAYMENT_METHOD_OPTIONS,
      submissionKey: randomUUID(),
      form: {
        amount: "",
        method: "",
        externalReference: "",
      },
    };
  }

  @Post("/:id/payments")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @CsrfProtected()
  async record(
    @Param("id") rawId: string,
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const bookingId = parsePaymentBookingId(rawId);
    const dto = parseRecordPaymentDto(body);
    try {
      const payment = await this.payments.recordPayment(
        bookingId,
        {
          amount: dto.amount,
          method: dto.method,
          externalReference: dto.externalReference,
          submissionKey: dto.submissionKey,
          confirmDuplicate: dto.confirmDuplicate,
        },
        this.actorContext(request),
      );

      response.redirect(303, `${BOOKING_BASE_PATH}/${payment.bookingId}`);
    } catch (error) {
      if (!(error instanceof PossibleDuplicatePaymentError)) {
        throw error;
      }
      // Nothing was saved. Ask before recording the second payment.
      const booking = await this.bookings.getBooking(bookingId);
      response.status(200).render(PAYMENT_VIEWS.duplicate, {
        ...this.layoutModel(
          request,
          `${BOOKING_BASE_PATH}/${booking.id}/payments/new`,
        ),
        pageTitle: "Possible Duplicate Payment",
        formAction: `${BOOKING_BASE_PATH}/${booking.id}/payments`,
        booking,
        earlier: {
          ...error.earlier,
          methodLabel: PAYMENT_METHOD_LABELS[error.earlier.method],
        },
        form: dto,
      });
    }
  }

  /** Payment recording requires an actor from the resolved session. */
  private actorContext(request: Request): PaymentActorContext {
    const session = getRequestSession(request);

    if (
      session === null ||
      typeof session.staffAccountId !== "string" ||
      session.staffAccountId.trim().length === 0
    ) {
      throw new PaymentRequestValidationError([
        {
          field: "actor",
          rule: "An authenticated staff account is required.",
        },
      ]);
    }

    return {
      actorStaffAccountId: session.staffAccountId,
      actorLoginIdentifier: null,
      sourceIp:
        request.ip ?? request.socket?.remoteAddress ?? "unknown",
      requestId: getRequestId(request),
    };
  }

  private layoutModel(
    request: Request,
    currentPath: string,
  ): PaymentLayoutModel {
    const session = getRequestSession(request);
    const csrfToken = this.csrfToken(request);

    return {
      productName: DEFAULT_PRODUCT_NAME,
      displayName: session?.account?.displayName ?? "",
      role: session?.account?.role ?? StaffRole.Staff,
      navigation: navigationForSession(session, currentPath),
      ...(csrfToken !== undefined ? { csrfToken } : {}),
    };
  }

  private csrfToken(request: Request): string | undefined {
    const session = getRequestSession(request);
    if (session === null) {
      return undefined;
    }

    try {
      return this.csrf.createToken(session);
    } catch {
      return undefined;
    }
  }
}

function hasOutstandingBalance(balance: PaymentBalanceProjection): boolean {
  return balance.outstandingBalance !== "0.00";
}

export { PaymentsController as PaymentController };
