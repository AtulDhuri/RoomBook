import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { In, Repository } from "typeorm";
import { Booking } from "../bookings/booking.entity";
import { Payment } from "../payments/payment.entity";
import { PaymentService } from "../payments/payment.service";
import { PropertySettingsService } from "../property/property-settings.service";
import { Room } from "../rooms/room.entity";
import { isCanonicalDate } from "../rooms/room-validation";
import { buildDashboard, roomOccupancy, RoomOccupancy } from "./dashboard-model";

/** Read-only queries behind the dashboard and the room status cards. */
@Injectable()
export class DashboardService {
  constructor(
    @InjectRepository(Booking)
    private readonly bookings: Repository<Booking>,
    @InjectRepository(Room)
    private readonly rooms: Repository<Room>,
    @InjectRepository(Payment)
    private readonly payments: Repository<Payment>,
    private readonly paymentService: PaymentService,
    private readonly settings: PropertySettingsService,
  ) {}

  /** `requestedDate` only picks which day's arrivals and departures to list. */
  async dashboard(requestedDate: unknown) {
    const businessDate = await this.settings.getBusinessDate();
    const [rooms, bookings, recentPayments] = await Promise.all([
      this.rooms.find(),
      this.bookings.find({ relations: { guest: true, room: true } }),
      this.payments.find({
        relations: { booking: { guest: true } },
        order: { paidAt: "DESC", createdAt: "DESC" },
        take: 6,
      }),
    ]);
    const balances = await this.paymentService.projectBalances(
      bookings.map((booking) => booking.id),
    );
    return buildDashboard({
      businessDate,
      selectedDate: isCanonicalDate(requestedDate)
        ? (requestedDate as string)
        : businessDate,
      rooms,
      bookings,
      balances,
      recentPayments,
    });
  }

  async occupancyByRoom(
    rooms: readonly { readonly id: string; readonly isActive: boolean }[],
  ): Promise<Map<string, RoomOccupancy>> {
    const businessDate = await this.settings.getBusinessDate();
    const bookings = await this.bookings.find({
      where: { status: In(["confirmed", "checked_in"]) },
      relations: { guest: true },
    });
    return new Map(
      rooms.map((room) => [
        room.id,
        roomOccupancy(room, bookings, businessDate),
      ]),
    );
  }
}
