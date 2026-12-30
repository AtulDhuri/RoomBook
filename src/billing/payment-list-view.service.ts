import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { And, LessThan, MoreThanOrEqual, Repository } from "typeorm";
import { Booking } from "../bookings/booking.entity";
import { paginate, PaginationViewModel, parsePagination } from "../common/pagination";
import { Payment } from "../payments/payment.entity";
import { PaymentBalanceProjection, PaymentService } from "../payments/payment.service";
import { PropertySettingsService } from "../property/property-settings.service";
import { isCanonicalDate } from "../rooms/room-validation";
import { METHOD_LABELS } from "./bill-model";

type PaymentListFilter = "due" | "paid" | "overpaid" | "all";
type PaymentKind = Exclude<PaymentListFilter, "all"> | "none";

export interface PaymentBalanceItem {
  id: string;
  bookingReference: string;
  guestName: string;
  guestPhone: string;
  roomNumber: string;
  total: string;
  paid: string;
  balance: string;
  overpaid: string;
  hasBalance: boolean;
  hasOverpayment: boolean;
  paymentStatus: PaymentKind;
  paymentStatusLabel: string;
}

export interface DailyPaymentItem {
  bookingId: string;
  bookingReference: string;
  guestName: string;
  roomNumber: string;
  method: string;
  reference: string | null;
  amount: string;
  paidAt: Date;
}

export interface PaymentListViewModel {
  pageTitle: "Payments";
  q: string;
  filter: PaymentListFilter;
  date: string;
  businessDate: string;
  isToday: boolean;
  isFiltered: boolean;
  items: readonly PaymentBalanceItem[];
  balancesPagination: PaginationViewModel;
  resultCount: number;
  filterOptions: Array<{ value: PaymentListFilter; label: string; count: number; active: boolean }>;
  stats: {
    collectedToday: string;
    collectedTodayCount: number;
    balanceDue: string;
    balanceDueCount: number;
    overpaid: string;
    overpaidCount: number;
  };
  dailyTotal: string;
  dailyPayments: readonly DailyPaymentItem[];
  dailyPagination: PaginationViewModel;
}

@Injectable()
export class PaymentListViewService {
  constructor(
    @InjectRepository(Booking) private readonly bookings: Repository<Booking>,
    @InjectRepository(Payment) private readonly payments: Repository<Payment>,
    private readonly paymentService: PaymentService,
    private readonly settings: PropertySettingsService,
  ) {}

  async build(query: Readonly<Record<string, unknown>>): Promise<PaymentListViewModel> {
    const businessDate = await this.settings.getBusinessDate();
    const balancePage = parsePagination(query, "page", 25);
    const dayPage = parsePagination(query, "dayPage", 25);
    const q = typeof query.q === "string" ? query.q.trim().slice(0, 120) : "";
    const filter = this.parseFilter(query.filter);
    const date = typeof query.date === "string" && isCanonicalDate(query.date) ? query.date : businessDate;
    const bookings = await this.bookings.find({
      relations: { guest: true, room: true },
      order: { arrivalDate: "DESC", bookingReference: "DESC" },
    });
    const balances = bookings.length
      ? await this.paymentService.projectBalances(bookings.map((booking) => booking.id))
      : [];
    const balanceByBookingId = new Map(balances.map((balance) => [balance.bookingId, balance]));
    const classify = (booking: Booking): PaymentKind => this.classifyPayment(balanceByBookingId.get(booking.id)!);
    const count = (kind: PaymentListFilter): number =>
      bookings.filter((booking) => kind === "all" || classify(booking) === kind).length;
    const visible = bookings
      .filter((booking) => this.matchesSearch(booking, q))
      .filter((booking) => filter === "all" || classify(booking) === filter);
    const items = visible.map((booking) =>
      this.toBalanceItem(booking, balanceByBookingId.get(booking.id)!, classify(booking)),
    );

    const daily = await this.loadDailyPayments(date, businessDate);
    const filterOptions = [
      { value: "due" as const, label: "Balance Due", count: count("due"), active: filter === "due" },
      { value: "paid" as const, label: "Fully Paid", count: count("paid"), active: filter === "paid" },
      {
        value: "overpaid" as const,
        label: "Overpaid",
        count: count("overpaid"),
        active: filter === "overpaid",
      },
      { value: "all" as const, label: "All Bookings", count: count("all"), active: filter === "all" },
    ];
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
    const paginatedDailyPayments = paginate(daily.items, dayPage, {
      basePath: "/payments",
      query: canonicalQuery,
      pageParam: "dayPage",
      label: "Payments for selected date",
    });

    return {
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
      stats: {
        collectedToday: this.paymentTotal(daily.todayPayments),
        collectedTodayCount: daily.todayPayments.length,
        balanceDue: this.balanceTotal(balances, "outstandingBalance"),
        balanceDueCount: count("due"),
        overpaid: this.balanceTotal(balances, "overpaymentAmount"),
        overpaidCount: count("overpaid"),
      },
      dailyTotal: this.paymentTotal(daily.payments),
      dailyPayments: paginatedDailyPayments.items,
      dailyPagination: paginatedDailyPayments.pagination,
    };
  }

  private parseFilter(value: unknown): PaymentListFilter {
    const filter = String(value);
    return filter === "due" || filter === "paid" || filter === "overpaid" || filter === "all" ? filter : "due";
  }

  private classifyPayment(balance: PaymentBalanceProjection): PaymentKind {
    if (balance.overpaymentAmount !== "0.00") return "overpaid";
    if (balance.outstandingBalance !== "0.00") return "due";
    if (balance.effectiveCharge === "0.00" && balance.paymentTotal === "0.00") return "none";
    return "paid";
  }

  private matchesSearch(booking: Booking, query: string): boolean {
    if (!query) return true;
    const needle = query.toLocaleLowerCase();
    const digits = query.replace(/\D/g, "");
    return (
      booking.bookingReference.toLocaleLowerCase().includes(needle) ||
      (booking.guest?.fullName ?? "").toLocaleLowerCase().includes(needle) ||
      (digits.length >= 3 && (booking.guest?.phone ?? "").replace(/\D/g, "").includes(digits)) ||
      (booking.room?.roomNumber ?? "").toLocaleLowerCase().includes(needle)
    );
  }

  private toBalanceItem(
    booking: Booking,
    balance: PaymentBalanceProjection,
    paymentKind: PaymentKind,
  ): PaymentBalanceItem {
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
          ? balance.paymentTotal === "0.00"
            ? "Not paid"
            : "Partly paid"
          : paymentKind === "overpaid"
            ? "Overpaid"
            : paymentKind === "paid"
              ? "Paid"
              : "No charge",
    };
  }

  private async loadDailyPayments(date: string, businessDate: string) {
    const start = new Date(`${date}T00:00:00+05:30`);
    const next = new Date(start.getTime() + 86_400_000);
    const dayRows = await this.payments.find({
      where: { paidAt: And(MoreThanOrEqual(start), LessThan(next)) },
      relations: { booking: { guest: true, room: true } },
      order: { paidAt: "DESC", createdAt: "DESC", id: "ASC" },
    });
    const payments = dayRows.filter((payment) => payment.paidAt < next);
    const todayStart = new Date(`${businessDate}T00:00:00+05:30`);
    const todayEnd = new Date(todayStart.getTime() + 86_400_000);
    const todayPayments =
      date === businessDate
        ? payments
        : await this.payments.find({
            where: { paidAt: And(MoreThanOrEqual(todayStart), LessThan(todayEnd)) },
          });
    const items = payments.map((payment) => ({
      bookingId: payment.bookingId,
      bookingReference: payment.booking.bookingReference,
      guestName: payment.booking.guest?.fullName ?? "-",
      roomNumber: payment.booking.room?.roomNumber ?? "-",
      method: METHOD_LABELS[payment.method],
      reference: payment.externalReference,
      amount: payment.amount,
      paidAt: payment.paidAt,
    }));
    return { items, payments, todayPayments };
  }

  private balanceTotal(balances: PaymentBalanceProjection[], key: "outstandingBalance" | "overpaymentAmount"): string {
    return balances.reduce((total, balance) => total + (parseFloat(balance[key]) || 0), 0).toFixed(2);
  }

  private paymentTotal(payments: readonly Payment[]): string {
    return payments.reduce((total, payment) => total + (parseFloat(payment.amount) || 0), 0).toFixed(2);
  }
}
