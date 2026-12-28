import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Query,
  Render,
  Req,
  Res,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import type { Request, Response } from "express";
import { In, Repository } from "typeorm";
import { AuditOutcome } from "../audit/audit-event.entity";
import { AuditAction, AuditService } from "../audit/audit.service";
import { CsrfProtected } from "../auth/csrf.guard";
import { CsrfService } from "../auth/csrf.service";
import { navigationForSession } from "../auth/navigation-policy";
import { Roles } from "../auth/permissions";
import { getRequestSession } from "../auth/session.middleware";
import { BookingNightlyRate } from "../bookings/booking-nightly-rate.entity";
import { parseBookingId } from "../bookings/booking.dto";
import { Booking } from "../bookings/booking.entity";
import { DEFAULT_PRODUCT_NAME } from "../common/views/handlebars-view";
import { Payment } from "../payments/payment.entity";
import { PropertySettings } from "../property/property-settings.entity";
import {
  PROPERTY_SETTINGS_SINGLETON_ID,
  PropertySettingsService,
} from "../property/property-settings.service";
import { StaffRole } from "../staff/staff-account.entity";
import { buildBill, METHOD_LABELS } from "./bill-model";
import { parseHotelDetails } from "./hotel-details.dto";
import { DEFAULT_TAX_RULE, parseTaxRule } from "./tax";

/** Hotel details (Administrator) and the printable bill (both roles). */
@Controller()
export class BillingController {
  constructor(
    @InjectRepository(Booking)
    private readonly bookings: Repository<Booking>,
    @InjectRepository(BookingNightlyRate)
    private readonly nightlyRates: Repository<BookingNightlyRate>,
    @InjectRepository(Payment)
    private readonly payments: Repository<Payment>,
    @InjectRepository(PropertySettings)
    private readonly settingsRows: Repository<PropertySettings>,
    private readonly settings: PropertySettingsService,
    private readonly audit: AuditService,
    private readonly csrf: CsrfService,
  ) {}

  @Get("settings")
  @Roles(StaffRole.Admin)
  @Render("settings/hotel")
  async hotelForm(
    @Req() request: Request,
    @Query("saved") saved?: unknown,
  ) {
    return {
      ...this.layout(request, "/settings"),
      pageTitle: "Hotel details and tax",
      ...(await this.settingsModel()),
      ...(saved === "1"
        ? { feedback: { kind: "success", text: "Hotel details saved." } }
        : {}),
    };
  }

  @Post("settings")
  @Roles(StaffRole.Admin)
  @CsrfProtected()
  async saveHotel(
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const details = parseHotelDetails(body);
    const session = getRequestSession(request);
    const now = new Date();
    await this.settingsRows.manager.transaction(async (manager) => {
      await manager.update(
        PropertySettings,
        { id: PROPERTY_SETTINGS_SINGLETON_ID },
        { ...details, updatedAt: now },
      );
      await this.audit.record(
        {
          action: AuditAction.PropertySettingsUpdated,
          outcome: AuditOutcome.Success,
          sourceIp: request.ip ?? request.socket?.remoteAddress ?? "unknown",
          actorStaffAccountId: session?.staffAccountId ?? null,
          actorLoginIdentifier: null,
          occurredAt: now,
          metadata: { changedFields: ["hotelDetails"] },
        },
        manager,
      );
    });
    response.redirect(303, "/settings?saved=1");
  }

  /** Every payment received, newest first. */
  @Get("payments")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render("payments/list")
  async paymentList(
    @Req() request: Request,
    @Query("page") requested?: unknown,
  ) {
    const size = 25;
    const count = await this.payments.count();
    const pages = Math.max(1, Math.ceil(count / size));
    const page = Math.min(
      pages,
      Math.max(1, Number.parseInt(String(requested ?? "1"), 10) || 1),
    );
    const rows = await this.payments.find({
      relations: { booking: { guest: true, room: true } },
      order: { paidAt: "DESC", createdAt: "DESC", id: "ASC" },
      skip: (page - 1) * size,
      take: size,
    });
    return {
      ...this.layout(request, "/payments"),
      pageTitle: "Payments",
      count,
      page,
      pages,
      newerPage: page > 1 ? page - 1 : null,
      olderPage: page < pages ? page + 1 : null,
      payments: rows.map((payment) => ({
        bookingId: payment.bookingId,
        bookingReference: payment.booking.bookingReference,
        guestName: payment.booking.guest?.fullName ?? "-",
        roomNumber: payment.booking.room?.roomNumber ?? "-",
        method: METHOD_LABELS[payment.method],
        reference: payment.externalReference,
        amount: payment.amount,
        paidAt: payment.paidAt,
      })),
    };
  }

  /** Rooms booked together share one bill unless `rooms=one` is asked for. */
  @Get("bookings/:id/bill")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render("bookings/bill")
  async bill(
    @Param("id") rawId: string,
    @Req() request: Request,
    @Query("rooms") roomsQuery?: unknown,
  ) {
    const id = parseBookingId(rawId);
    const booking = await this.bookings.findOne({
      where: { id },
      relations: { guest: true, room: true },
    });
    if (booking === null) {
      throw new NotFoundException();
    }
    // Rooms saved in one step share the guest and the booking instant.
    const group = await this.bookings.find({
      where: { guestId: booking.guestId, bookedAt: booking.bookedAt },
      relations: { guest: true, room: true },
      order: { bookingReference: "ASC" },
    });
    const single = roomsQuery === "one";
    const billed = single || group.length === 0 ? [booking] : group;
    const ids = billed.map((item) => item.id);
    const [nightlyRates, payments, hotel, billDate] = await Promise.all([
      this.nightlyRates.find({
        where: { bookingId: In(ids) },
        order: { stayDate: "ASC" },
      }),
      this.payments.find({
        where: { bookingId: In(ids) },
        order: { paidAt: "ASC" },
      }),
      this.settings.getSettings(),
      this.settings.getBusinessDate(),
    ]);
    return {
      ...this.layout(request, `/bookings/${id}/bill`),
      pageTitle: `Bill ${billed[0].bookingReference}`,
      bookingId: id,
      billNumber: billed[0].bookingReference,
      billDate,
      hotel,
      guest: booking.guest,
      bill: buildBill(billed, nightlyRates, payments),
      isGroup: group.length > 1,
      single,
      roomCount: group.length,
      isAdmin: getRequestSession(request)?.account?.role === StaffRole.Admin,
    };
  }

  private async settingsModel() {
    const hotel = await this.settings.getSettings();
    const rule = parseTaxRule(hotel.taxRule) ?? DEFAULT_TAX_RULE;
    return {
      hotel,
      tax: {
        mode: rule.mode,
        name: rule.name,
        percent: String(rule.rate / 100),
        freeUpTo: String(rule.freeUpTo),
        highAbove: String(rule.highAbove),
        highPercent: String(rule.highRate / 100),
      },
    };
  }

  private layout(request: Request, path: string) {
    const session = getRequestSession(request);
    return {
      productName: DEFAULT_PRODUCT_NAME,
      displayName: session?.account?.displayName ?? "",
      role: session?.account?.role ?? StaffRole.Staff,
      navigation: navigationForSession(session, path),
      csrfToken: session ? this.csrf.createToken(session) : "",
    };
  }
}
