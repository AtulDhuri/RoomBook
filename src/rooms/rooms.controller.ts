import {
  Body,
  Controller,
  Get,
  Optional,
  Param,
  Post,
  Query,
  Render,
  Req,
  Res,
  UseInterceptors,
} from "@nestjs/common";
import type { Request, Response } from "express";

import { CsrfProtected } from "../auth/csrf.guard";
import { CsrfService } from "../auth/csrf.service";
import { navigationForSession } from "../auth/navigation-policy";
import { Roles } from "../auth/permissions";
import { getRequestSession } from "../auth/session.middleware";
import { getRequestId } from "../common/http/request-id";
import {
  PaginationRequest,
  PaginationViewModel,
  parsePagination,
} from "../common/pagination";
import { DEFAULT_PRODUCT_NAME } from "../common/views/handlebars-view";
import {
  FeedbackViewModel,
  FieldErrorViewModel,
  NavigationItem,
} from "../common/views/view-models";
import { RoomStatusInterceptor } from "../dashboard/dashboard.interceptors";
import { StaffRole } from "../staff/staff-account.entity";
import {
  parseCreateRoomDto,
  parseRoomId,
  parseRoomStatusDto,
  parseUpdateRoomDto,
} from "./room.dto";
import {
  parseCreateRoomPriceOverrideDto,
  parseDeleteRoomPriceOverrideDto,
  parseRoomPriceOverrideId,
  parseUpdateRoomPriceOverrideDto,
} from "./room-price-override.dto";
import {
  RoomPriceOverrideService,
  RoomPriceOverrideView,
} from "./room-price-override.service";
import {
  RoomActorContext,
  RoomService,
  RoomView,
} from "./room.service";

/** Root-relative controller path. Every route is Administrator-only. */
export const ROOM_ROUTE = "rooms";
export const ROOM_BASE_PATH = `/${ROOM_ROUTE}`;

/** View names are completed by the Room administration view task. */
export const ROOM_VIEWS = Object.freeze({
  list: "rooms/list",
  new: "rooms/new",
  edit: "rooms/edit",
  deactivate: "rooms/deactivate",
  priceNew: "rooms/price-new",
  priceEdit: "rooms/price-edit",
  priceDelete: "rooms/price-delete",
} as const);

/** Fixed post/redirect/get notices. Query values never become display text. */
export const ROOM_NOTICES = Object.freeze({
  "room-created": "Room added.",
  "room-updated": "Room details saved.",
  "room-deactivated": "Room deactivated.",
  "room-reactivated": "Room reactivated.",
} as const);

export type RoomNotice = keyof typeof ROOM_NOTICES;

interface RoomLayoutModel {
  readonly productName: string;
  readonly displayName: string;
  readonly role: StaffRole;
  readonly navigation: NavigationItem[];
  readonly csrfToken?: string;
}

export interface RoomListPageModel extends RoomLayoutModel {
  readonly pageTitle: string;
  readonly rooms: readonly RoomView[];
  readonly paginationRequest: PaginationRequest;
  readonly pagination?: PaginationViewModel;
  readonly feedback?: FeedbackViewModel;
}

export interface RoomFormPageModel extends RoomLayoutModel {
  readonly pageTitle: string;
  readonly room?: RoomView;
  readonly priceOverrides?: readonly RoomPriceOverrideView[];
  readonly form: {
    readonly roomNumber: string;
    readonly roomType: string;
    readonly capacity: string;
    readonly baseNightlyRate: string;
  };
}

export interface RoomPriceOverrideFormPageModel
  extends RoomLayoutModel {
  readonly pageTitle: string;
  readonly room: RoomView;
  readonly override?: RoomPriceOverrideView;
  readonly fieldErrors?: FieldErrorViewModel[];
  readonly form: {
    readonly startDate: string;
    readonly endDate: string;
    readonly nightlyRate: string;
  };
}

export interface RoomPriceOverrideDeletePageModel
  extends RoomLayoutModel {
  readonly pageTitle: string;
  readonly room: RoomView;
  readonly override: RoomPriceOverrideView;
}

export interface RoomDeactivationPageModel extends RoomLayoutModel {
  readonly pageTitle: string;
  readonly room: RoomView;
}

function isRoomNotice(value: unknown): value is RoomNotice {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(ROOM_NOTICES, value)
  );
}

/**
 * Administrator-only Room pages and form endpoints.
 *
 * Handlers parse strict allowlisted DTOs, resolve the session actor, and
 * delegate Room writes to RoomService and price-override writes to
 * RoomPriceOverrideService. Rooms themselves deliberately have no delete
 * route: they are deactivated and reactivated to preserve history.
 */
@Controller(ROOM_ROUTE)
export class RoomsController {
  constructor(
    private readonly rooms: RoomService,
    private readonly csrf: CsrfService,
    @Optional()
    private readonly priceOverrides?: RoomPriceOverrideService,
  ) {}

  @Get()
  @Roles(StaffRole.Admin)
  @Render(ROOM_VIEWS.list)
  @UseInterceptors(RoomStatusInterceptor)
  async list(
    @Req() request: Request,
    @Query() query: Readonly<Record<string, unknown>>,
  ): Promise<RoomListPageModel> {
    const rooms = await this.rooms.listRooms();
    const notice = query.notice;
    const model: RoomListPageModel = {
      ...this.layoutModel(request, ROOM_BASE_PATH),
      pageTitle: "Rooms",
      rooms,
      paginationRequest: parsePagination(query),
    };

    if (isRoomNotice(notice)) {
      return {
        ...model,
        feedback: {
          kind: "success",
          text: ROOM_NOTICES[notice],
        },
      };
    }

    return model;
  }

  @Get("/new")
  @Roles(StaffRole.Admin)
  @Render(ROOM_VIEWS.new)
  newRoom(@Req() request: Request): RoomFormPageModel {
    return {
      ...this.layoutModel(request, `${ROOM_BASE_PATH}/new`),
      pageTitle: "Add room",
      form: {
        roomNumber: "",
        roomType: "",
        capacity: "",
        baseNightlyRate: "",
      },
    };
  }

  @Post()
  @Roles(StaffRole.Admin)
  @CsrfProtected()
  async create(
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const dto = parseCreateRoomDto(body);

    await this.rooms.createRoom(
      {
        roomNumber: dto.roomNumber,
        roomType: dto.roomType,
        capacity: dto.capacity,
        baseNightlyRate: dto.baseNightlyRate,
      },
      this.actorContext(request),
    );

    this.redirect(response, "room-created");
  }

  @Get("/:id/edit")
  @Roles(StaffRole.Admin)
  @Render(ROOM_VIEWS.edit)
  async edit(
    @Param("id") rawId: string,
    @Req() request: Request,
  ): Promise<RoomFormPageModel> {
    const roomId = parseRoomId(rawId);
    const room = await this.rooms.getRoom(roomId);

    return {
      ...this.layoutModel(
        request,
        `${ROOM_BASE_PATH}/${room.id}/edit`,
      ),
      pageTitle: "Edit room",
      room,
      priceOverrides: await this.overrideService().list(roomId),
      form: {
        roomNumber: room.roomNumber,
        roomType: room.roomType ?? "",
        capacity: String(room.capacity),
        baseNightlyRate: room.baseNightlyRate,
      },
    };
  }

  @Get("/:id/prices/new")
  @Roles(StaffRole.Admin)
  @Render(ROOM_VIEWS.priceNew)
  async newPriceOverride(
    @Param("id") rawId: string,
    @Req() request: Request,
  ): Promise<RoomPriceOverrideFormPageModel> {
    const roomId = parseRoomId(rawId);
    const room = await this.rooms.getRoom(roomId);

    return {
      ...this.layoutModel(
        request,
        `${ROOM_BASE_PATH}/${room.id}/edit`,
      ),
      pageTitle: "Add price override",
      room,
      form: {
        startDate: "",
        endDate: "",
        nightlyRate: "",
      },
    };
  }

  @Post("/:id/prices")
  @Roles(StaffRole.Admin)
  @CsrfProtected()
  async createPriceOverride(
    @Param("id") rawId: string,
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const roomId = parseRoomId(rawId);
    const dto = parseCreateRoomPriceOverrideDto(body);

    await this.overrideService().create(
      roomId,
      {
        startDate: dto.startDate,
        endDate: dto.endDate,
        nightlyRate: dto.nightlyRate,
      },
      this.actorContext(request),
    );

    this.redirectToRoomEdit(response, roomId);
  }

  @Get("/:id/prices/:overrideId/edit")
  @Roles(StaffRole.Admin)
  @Render(ROOM_VIEWS.priceEdit)
  async editPriceOverride(
    @Param("id") rawId: string,
    @Param("overrideId") rawOverrideId: string,
    @Req() request: Request,
  ): Promise<RoomPriceOverrideFormPageModel> {
    const roomId = parseRoomId(rawId);
    const overrideId = parseRoomPriceOverrideId(rawOverrideId);
    const room = await this.rooms.getRoom(roomId);
    const override = await this.overrideService().get(
      roomId,
      overrideId,
    );

    return {
      ...this.layoutModel(
        request,
        `${ROOM_BASE_PATH}/${room.id}/edit`,
      ),
      pageTitle: "Edit price override",
      room,
      override,
      form: {
        startDate: override.startDate,
        endDate: override.endDate,
        nightlyRate: override.nightlyRate,
      },
    };
  }

  @Post("/:id/prices/:overrideId")
  @Roles(StaffRole.Admin)
  @CsrfProtected()
  async updatePriceOverride(
    @Param("id") rawId: string,
    @Param("overrideId") rawOverrideId: string,
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const roomId = parseRoomId(rawId);
    const overrideId = parseRoomPriceOverrideId(rawOverrideId);
    const dto = parseUpdateRoomPriceOverrideDto(body);

    await this.overrideService().update(
      roomId,
      overrideId,
      {
        ...(dto.startDate !== undefined
          ? { startDate: dto.startDate }
          : {}),
        ...(dto.endDate !== undefined
          ? { endDate: dto.endDate }
          : {}),
        ...(dto.nightlyRate !== undefined
          ? { nightlyRate: dto.nightlyRate }
          : {}),
      },
      this.actorContext(request),
    );

    this.redirectToRoomEdit(response, roomId);
  }

  @Get("/:id/prices/:overrideId/delete")
  @Roles(StaffRole.Admin)
  @Render(ROOM_VIEWS.priceDelete)
  async confirmDeletePriceOverride(
    @Param("id") rawId: string,
    @Param("overrideId") rawOverrideId: string,
    @Req() request: Request,
  ): Promise<RoomPriceOverrideDeletePageModel> {
    const roomId = parseRoomId(rawId);
    const overrideId = parseRoomPriceOverrideId(rawOverrideId);
    const room = await this.rooms.getRoom(roomId);
    const override = await this.overrideService().get(
      roomId,
      overrideId,
    );

    return {
      ...this.layoutModel(
        request,
        `${ROOM_BASE_PATH}/${room.id}/edit`,
      ),
      pageTitle: "Remove price override",
      room,
      override,
    };
  }

  @Post("/:id/prices/:overrideId/delete")
  @Roles(StaffRole.Admin)
  @CsrfProtected()
  async removePriceOverride(
    @Param("id") rawId: string,
    @Param("overrideId") rawOverrideId: string,
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const roomId = parseRoomId(rawId);
    const overrideId = parseRoomPriceOverrideId(rawOverrideId);
    parseDeleteRoomPriceOverrideDto(body);

    await this.overrideService().remove(
      roomId,
      overrideId,
      this.actorContext(request),
    );

    this.redirectToRoomEdit(response, roomId);
  }

  @Get("/:id/deactivate")
  @Roles(StaffRole.Admin)
  @Render(ROOM_VIEWS.deactivate)
  async deactivate(
    @Param("id") rawId: string,
    @Req() request: Request,
  ): Promise<RoomDeactivationPageModel> {
    const roomId = parseRoomId(rawId);
    const room = await this.rooms.getRoom(roomId);

    return {
      ...this.layoutModel(
        request,
        `${ROOM_BASE_PATH}/${room.id}/edit`,
      ),
      pageTitle: "Deactivate room",
      room,
    };
  }

  @Post("/:id")
  @Roles(StaffRole.Admin)
  @CsrfProtected()
  async update(
    @Param("id") rawId: string,
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const roomId = parseRoomId(rawId);
    const dto = parseUpdateRoomDto(body);

    await this.rooms.updateRoom(
      roomId,
      {
        ...(dto.roomNumber !== undefined
          ? { roomNumber: dto.roomNumber }
          : {}),
        ...(dto.roomType !== undefined ? { roomType: dto.roomType } : {}),
        ...(dto.capacity !== undefined
          ? { capacity: dto.capacity }
          : {}),
        ...(dto.baseNightlyRate !== undefined
          ? { baseNightlyRate: dto.baseNightlyRate }
          : {}),
      },
      this.actorContext(request),
    );

    this.redirect(response, "room-updated");
  }

  @Post("/:id/status")
  @Roles(StaffRole.Admin)
  @CsrfProtected()
  async changeStatus(
    @Param("id") rawId: string,
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const roomId = parseRoomId(rawId);
    const dto = parseRoomStatusDto(body);
    const room = await this.rooms.setRoomStatus(
      roomId,
      dto.status,
      this.actorContext(request),
    );

    this.redirect(
      response,
      room.isActive ? "room-reactivated" : "room-deactivated",
    );
  }

  private overrideService(): RoomPriceOverrideService {
    if (this.priceOverrides === undefined) {
      throw new Error(
        "Room price-override service is not available.",
      );
    }

    return this.priceOverrides;
  }

  private actorContext(request: Request): RoomActorContext {
    const session = getRequestSession(request);

    return {
      actorStaffAccountId: session?.staffAccountId ?? null,
      actorLoginIdentifier: null,
      sourceIp:
        request.ip ?? request.socket?.remoteAddress ?? "unknown",
      requestId: getRequestId(request),
    };
  }

  private layoutModel(
    request: Request,
    currentPath: string,
  ): RoomLayoutModel {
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

  private redirect(response: Response, notice: RoomNotice): void {
    response.redirect(
      303,
      `${ROOM_BASE_PATH}?notice=${encodeURIComponent(notice)}`,
    );
  }

  private redirectToRoomEdit(
    response: Response,
    roomId: string,
  ): void {
    response.redirect(
      303,
      `${ROOM_BASE_PATH}/${roomId}/edit`,
    );
  }
}

/** Alias used by module and route registration code. */
export { RoomsController as RoomController };