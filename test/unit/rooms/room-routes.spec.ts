import "reflect-metadata";

import { RequestMethod } from "@nestjs/common";
import {
  GUARDS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
  RENDER_METADATA,
} from "@nestjs/common/constants";
import type { Request, Response } from "express";

import { CsrfGuard } from "../../../src/auth/csrf.guard";
import {
  PERMISSION_MAP,
  PERMISSION_METADATA_KEY,
} from "../../../src/auth/permissions";
import { StaffRole } from "../../../src/staff/staff-account.entity";
import { RoomsController } from "../../../src/rooms/rooms.controller";

const ROOM_ID = "6f0f7d6f-56f3-4c9a-a6f6-1f0b4f57e010";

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

function controllerWith(rooms: Record<string, jest.Mock>) {
  const csrf = {
    createToken: jest.fn().mockReturnValue("csrf-token"),
  };

  return new RoomsController(rooms as never, csrf as never);
}

describe("Room route metadata", () => {
  const routes = [
    ["list", RequestMethod.GET, "/"],
    ["newRoom", RequestMethod.GET, "/new"],
    ["create", RequestMethod.POST, "/"],
    ["edit", RequestMethod.GET, "/:id/edit"],
    ["update", RequestMethod.POST, "/:id"],
    ["changeStatus", RequestMethod.POST, "/:id/status"],
  ] as const;

  it.each(routes)(
    "%s declares its path, HTTP method, Admin permission, and CSRF policy",
    (handler, method, path) => {
      const target = RoomsController.prototype[handler];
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

  it("registers no delete route", () => {
    const methods = Object.getOwnPropertyNames(
      RoomsController.prototype,
    ).filter(
      (name) =>
        typeof RoomsController.prototype[
          name as keyof RoomsController
        ] === "function",
    );

    expect(methods).not.toContain("delete");
    expect(methods).not.toContain("remove");
  });
});

describe("Room controller delegation", () => {
  it("creates a room and redirects to the fixed notice", async () => {
    const rooms = {
      createRoom: jest.fn().mockResolvedValue({}),
    };
    const controller = controllerWith(rooms);
    const response = responseDouble();

    await controller.create(
      {
        roomNumber: " A-101 ",
        roomType: " Deluxe ",
        capacity: "2",
        baseNightlyRate: "1250.5",
      },
      requestDouble(),
      response as unknown as Response,
    );

    expect(rooms.createRoom).toHaveBeenCalledWith(
      {
        roomNumber: "A-101",
        roomType: "Deluxe",
        capacity: 2,
        baseNightlyRate: "1250.50",
      },
      expect.objectContaining({
        actorStaffAccountId: "admin-id",
        sourceIp: "127.0.0.1",
      }),
    );
    expect(response.redirect).toHaveBeenCalledWith(
      303,
      "/admin/rooms?notice=room-created",
    );
  });

  it("updates only supplied edit fields", async () => {
    const rooms = {
      updateRoom: jest.fn().mockResolvedValue({}),
    };
    const controller = controllerWith(rooms);
    const response = responseDouble();

    await controller.update(
      ROOM_ID,
      { capacity: "4" },
      requestDouble(),
      response as unknown as Response,
    );

    expect(rooms.updateRoom).toHaveBeenCalledWith(
      ROOM_ID,
      { capacity: 4 },
      expect.objectContaining({ actorStaffAccountId: "admin-id" }),
    );
  });

  it("redirects with the resulting status notice", async () => {
    const rooms = {
      setRoomStatus: jest.fn().mockResolvedValue({
        id: ROOM_ID,
        isActive: false,
      }),
    };
    const controller = controllerWith(rooms);
    const response = responseDouble();

    await controller.changeStatus(
      ROOM_ID,
      { status: "deactivated" },
      requestDouble(),
      response as unknown as Response,
    );

    expect(rooms.setRoomStatus).toHaveBeenCalledWith(
      ROOM_ID,
      "deactivated",
      expect.anything(),
    );
    expect(response.redirect).toHaveBeenCalledWith(
      303,
      "/admin/rooms?notice=room-deactivated",
    );
  });
});