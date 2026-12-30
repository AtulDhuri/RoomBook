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
import { And, In, LessThan, MoreThanOrEqual, Repository } from "typeorm";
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
import { paginate, parsePagination } from "../common/pagination";
import { DEFAULT_PRODUCT_NAME } from "../common/views/handlebars-view";
import { Payment } from "../payments/payment.entity";
import { PaymentService } from "../payments/payment.service";
import { PropertySettings } from "../property/property-settings.entity";
import {
  PROPERTY_SETTINGS_SINGLETON_ID,
  PropertySettingsService,
} from "../property/property-settings.service";
import { StaffRole } from "../staff/staff-account.entity";
import { isCanonicalDate } from "../rooms/room-validation";
import { buildBill, METHOD_LABELS } from "./bill-model";
import { parseHotelDetails } from "./hotel-details.dto";
import { InvoiceService } from "./invoice.service";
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
    private readonly paymentService: PaymentService,
    private readonly invoiceService: InvoiceService,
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
          metadata: { changedFields: ["hotelDetails", "accommodationSacCode"] },
        },
        manager,
      );
    });
    response.redirect(303, "/settings?saved=1");
  }

  /** Prototype-style booking balances plus the append-only daily ledger. */
  @Get("payments")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render("payments/list")
  async paymentList(
    @Req() request: Request,
    @Query() query: Readonly<Record<string, unknown>>,
  ) {
    const businessDate = await this.settings.getBusinessDate();
    const requestedSearch = query.q;
    const requestedFilter = query.filter;
    const requestedDate = query.date;
    const balancePage = parsePagination(query, "page", 25);
    const dayPage = parsePagination(query, "dayPage", 25);
    const q = typeof requestedSearch === "string"
      ? requestedSearch.trim().slice(0, 120)
      : "";
    const filter = ["due", "paid", "overpaid", "all"].includes(String(requestedFilter))
      ? String(requestedFilter)
      : "due";
    const date = typeof requestedDate === "string" && isCanonicalDate(requestedDate)
      ? requestedDate
      : businessDate;
    const bookings = await this.bookings.find({
      relations: { guest: true, room: true },
      order: { arrivalDate: "DESC", bookingReference: "DESC" },
    });
    const balances = bookings.length
      ? await this.paymentService.projectBalances(bookings.map((booking) => booking.id))
      : [];
    const byId = new Map(balances.map((balance) => [balance.bookingId, balance]));
    const matches = (booking: Booking): boolean => {
      if (!q) return true;
      const needle = q.toLocaleLowerCase();
      const digits = q.replace(/\D/g, "");
      return booking.bookingReference.toLocaleLowerCase().includes(needle) ||
        (booking.guest?.fullName ?? "").toLocaleLowerCase().includes(needle) ||
        (digits.length >= 3 && (booking.guest?.phone ?? "").replace(/\D/g, "").includes(digits)) ||
        (booking.room?.roomNumber ?? "").toLocaleLowerCase().includes(needle);
    };
    const kind = (booking: Booking): "due" | "paid" | "overpaid" | "none" => {
      const balance = byId.get(booking.id)!;
      if (balance.overpaymentAmount !== "0.00") return "overpaid";
      if (balance.outstandingBalance !== "0.00") return "due";
      if (balance.effectiveCharge === "0.00" && balance.paymentTotal === "0.00") return "none";
      return "paid";
    };
    const count = (key: string) => bookings.filter((booking) => key === "all" || kind(booking) === key).length;
    const visible = bookings.filter(matches).filter((booking) => filter === "all" || kind(booking) === filter);
    const items = visible.map((booking) => {
      const balance = byId.get(booking.id)!;
      const paymentKind = kind(booking);
      return {
        id: booking.id,
        bookingReference: booking.bookingReference,
        guestName: booking.guest?.fullName ?? "-",
        guestPhone: booking.guest?.phone ?? "",
        roomNumber: booking.room?.roomNumber ?? "-",
        total: balance.effectiveCharge,
        paid: balance.paymentTotal,
        balance: balance.outstandingBalance,
        overpaid: balance.overpaymentAmount,
        hasBalance: paymentKind === "due",
        hasOverpayment: paymentKind === "overpaid",
        paymentStatus: paymentKind,
        paymentStatusLabel:
          paymentKind === "due"
            ? balance.paymentTotal === "0.00" ? "Not paid" : "Partly paid"
            : paymentKind === "overpaid" ? "Overpaid"
              : paymentKind === "paid" ? "Paid" : "No charge",
      };
    });
    const sum = (key: "outstandingBalance" | "overpaymentAmount") =>
      balances.reduce((total, balance) => total + (parseFloat(balance[key]) || 0), 0).toFixed(2);

    const start = new Date(`${date}T00:00:00+05:30`);
    const next = new Date(start.getTime() + 86_400_000);
    const dayRows = await this.payments.find({
      where: { paidAt: And(MoreThanOrEqual(start), LessThan(next)) },
      relations: { booking: { guest: true, room: true } },
      order: { paidAt: "DESC", createdAt: "DESC", id: "ASC" },
    });
    const dailyPayments = dayRows.filter((payment) => payment.paidAt < next);
    const todayStart = new Date(`${businessDate}T00:00:00+05:30`);
    const todayEnd = new Date(todayStart.getTime() + 86_400_000);
    const todayPayments = date === businessDate
      ? dailyPayments
      : await this.payments.find({ where: { paidAt: And(MoreThanOrEqual(todayStart), LessThan(todayEnd)) } });
    const paymentTotal = (rows: readonly Payment[]) =>
      rows.reduce((total, payment) => total + (parseFloat(payment.amount) || 0), 0).toFixed(2);
    const dailyItems = dailyPayments.map((payment) => ({
      bookingId: payment.bookingId,
      bookingReference: payment.booking.bookingReference,
      guestName: payment.booking.guest?.fullName ?? "-",
      roomNumber: payment.booking.room?.roomNumber ?? "-",
      method: METHOD_LABELS[payment.method],
      reference: payment.externalReference,
      amount: payment.amount,
      paidAt: payment.paidAt,
    }));
    const filterOptions = [
      { value: "due", label: "Balance Due", count: count("due"), active: filter === "due" },
      { value: "paid", label: "Fully Paid", count: count("paid"), active: filter === "paid" },
      { value: "overpaid", label: "Overpaid", count: count("overpaid"), active: filter === "overpaid" },
      { value: "all", label: "All Bookings", count: count("all"), active: filter === "all" },
    ];
    const stats = {
      collectedToday: paymentTotal(todayPayments),
      collectedTodayCount: todayPayments.length,
      balanceDue: sum("outstandingBalance"),
      balanceDueCount: count("due"),
      overpaid: sum("overpaymentAmount"),
      overpaidCount: count("overpaid"),
    };
    const dailyTotal = paymentTotal(dailyPayments);
    const canonicalQuery = {
      q,
      filter,
      date,
      page: String(balancePage.page),
      dayPage: String(dayPage.page),
    };
    const paginatedBalances = paginate(items, balancePage, {
      basePath: "/payments",
      query: canonicalQuery,
      pageParam: "page",
      label: "Booking payment balances",
    });
    const paginatedDailyPayments = paginate(dailyItems, dayPage, {
      basePath: "/payments",
      query: canonicalQuery,
      pageParam: "dayPage",
      label: "Payments for selected date",
    });

    return {
      ...this.layout(request, "/payments"),
      pageTitle: "Payments",
      q,
      filter,
      date,
      businessDate,
      isToday: date === businessDate,
      isFiltered: Boolean(q || filter !== "due"),
      items: paginatedBalances.items,
      balancesPagination: paginatedBalances.pagination,
      resultCount: items.length,
      filterOptions,
      stats,
      dailyTotal,
      dailyPayments: paginatedDailyPayments.items,
      dailyPagination: paginatedDailyPayments.pagination,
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
    const issued = await this.invoiceService.findByBookingId(id);
    if (issued !== null) {
      const taxAmount = parseFloat(issued.taxTotal);
      return {
        ...this.layout(request, `/bookings/${id}/bill`),
        pageTitle: `Tax invoice ${issued.invoiceNumber}`,
        bookingId: id,
        billNumber: issued.invoiceNumber,
        billDate: issued.invoiceDate,
        hotel: {
          hotelName: issued.snapshot.hotel.name,
          hotelAddress: issued.snapshot.hotel.address,
          hotelPhone: issued.snapshot.hotel.phone,
          hotelEmail: issued.snapshot.hotel.email,
          hotelTaxId: issued.snapshot.hotel.gstin,
          billNote: issued.snapshot.hotel.billNote,
        },
        guest: { fullName: issued.snapshot.guest.name, phone: issued.snapshot.guest.phone, address: issued.snapshot.guest.address },
        bill: {
          rooms: issued.snapshot.rooms.map((room) => ({ ...room, nights: room.nights.map((night) => ({ stayDate: night.stayDate, nightlyRate: night.amount })) })),
          payments: issued.snapshot.payments.map((payment) => ({ paidAt: new Date(payment.paidAt), method: payment.method, amount: payment.amount, reference: payment.reference })),
          total: issued.grandTotal,
          tax: taxAmount > 0 ? { name: issued.snapshot.taxName || "GST", included: issued.snapshot.taxIncluded, amount: issued.taxTotal, beforeTax: issued.taxableTotal, halves: { central: issued.cgstTotal, state: issued.sgstTotal } } : null,
          paid: issued.paidAtIssue,
          balance: issued.outstandingAtIssue,
          hasExtra: false,
          extra: "0.00",
        },
        isIssued: true,
        invoiceNumber: issued.invoiceNumber,
        invoiceDate: issued.invoiceDate,
        bookingReferences: issued.snapshot.rooms.map((room) => room.bookingReference).join(", "),
        sacCode: issued.snapshot.sac,
        limitations: issued.snapshot.limitations,
        isAdmin: getRequestSession(request)?.account?.role === StaffRole.Admin,
      };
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
      isIssued: false,
      issueRooms: single ? "one" : "all",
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
