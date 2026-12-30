import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from "@nestjs/common";
import type { Request } from "express";
import { mergeMap, Observable } from "rxjs";
import { paginate } from "../common/pagination";
import type { HomePageModel } from "../home/home.controller";
import type { RoomListPageModel } from "../rooms/rooms.controller";
import { StaffRole } from "../staff/staff-account.entity";
import type { RoomState } from "./dashboard-model";
import { DashboardService } from "./dashboard.service";

const ROOM_FILTERS: readonly { value: RoomState | "all"; label: string }[] = [
  { value: "all", label: "All rooms" },
  { value: "available", label: "Available" },
  { value: "reserved", label: "Reserved" },
  { value: "occupied", label: "Occupied" },
  { value: "deactivated", label: "Deactivated" },
];

/** Adds the live dashboard to the authenticated landing page. */
@Injectable()
export class DashboardInterceptor implements NestInterceptor {
  constructor(private readonly dashboards: DashboardService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<Request>();
    return next.handle().pipe(
      mergeMap(async (model: HomePageModel) => {
        // The dashboard supplies its own page heading.
        const { pageHeading: _heading, pageIntro: _intro, ...page } = model;
        return {
          ...page,
          isAdmin: model.role === StaffRole.Admin,
          firstName: model.displayName.trim().split(/\s+/)[0],
          dashboard: await this.dashboards.dashboard(request.query?.date),
        };
      }),
    );
  }
}

/** Adds live occupancy and status filters to the room cards. */
@Injectable()
export class RoomStatusInterceptor implements NestInterceptor {
  constructor(private readonly dashboards: DashboardService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<Request>();
    return next.handle().pipe(
      mergeMap(async (model: RoomListPageModel) => {
        const occupancy = await this.dashboards.occupancyByRoom(model.rooms);
        const rooms = model.rooms.map((room) => ({
          ...room,
          occupancy: occupancy.get(room.id)!,
        }));
        const selected =
          ROOM_FILTERS.find(
            (filter) => filter.value === request.query?.status,
          )?.value ?? "all";
        const matching = (value: RoomState | "all") =>
          value === "all"
            ? rooms
            : rooms.filter((room) => room.occupancy.state === value);
        const paginated = paginate(matching(selected), model.paginationRequest, {
          basePath: "/rooms",
          query: { status: selected },
          label: "Rooms",
        });
        const { paginationRequest: _paginationRequest, ...page } = model;
        return {
          ...page,
          rooms: paginated.items,
          pagination: paginated.pagination,
          hasAnyRooms: rooms.length > 0,
          statusFilters: ROOM_FILTERS.map((filter) => ({
            ...filter,
            count: matching(filter.value).length,
            active: filter.value === selected,
          })),
        };
      }),
    );
  }
}
