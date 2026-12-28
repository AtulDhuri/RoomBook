import "reflect-metadata";

import { AuditAction } from "../../../src/audit/audit.service";
import { AuditOutcome } from "../../../src/audit/audit-event.entity";
import { Room } from "../../../src/rooms/room.entity";
import {
  DuplicateRoomNumberError,
  RoomNotFoundError,
  RoomService,
  RoomValidationError,
  RoomView,
} from "../../../src/rooms/room.service";

const ROOM_ID = "6f0f7d6f-56f3-4c9a-a6f6-1f0b4f57e010";
const OTHER_ROOM_ID = "6f0f7d6f-56f3-4c9a-a6f6-1f0b4f57e011";
const ACTOR = {
  actorStaffAccountId: "admin-id",
  actorLoginIdentifier: "admin@example.test",
  sourceIp: "127.0.0.1",
  requestId: "request-id",
};

function storedRoom(overrides: Partial<Room> = {}): Room {
  return Object.assign(new Room(), {
    id: ROOM_ID,
    roomNumber: "A-101",
    roomType: "Deluxe",
    capacity: 2,
    baseNightlyRate: "1250.50",
    isActive: true,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    ...overrides,
  });
}

function harness(initialRooms: Room[] = []) {
  const store = { rooms: [...initialRooms] };

  const manager = {
    findOne: jest.fn(
      async (
        _entity: unknown,
        options: { where: { id?: string; roomNumber?: string } },
      ) => {
        if (options.where.id !== undefined) {
          return (
            store.rooms.find(
              (room) => room.id === options.where.id,
            ) ?? null
          );
        }

        if (options.where.roomNumber !== undefined) {
          const roomNumber = options.where.roomNumber.toLowerCase();
          return (
            store.rooms.find(
              (room) =>
                room.roomNumber.toLowerCase() === roomNumber,
            ) ?? null
          );
        }

        return null;
      },
    ),
    save: jest.fn(async (room: Room) => {
      const index = store.rooms.findIndex(
        (candidate) => candidate.id === room.id,
      );
      if (index === -1) {
        store.rooms.push(room);
      } else {
        store.rooms[index] = room;
      }
      return room;
    }),
  };

  const dataSource = {
    transaction: jest.fn(
      async (callback: (entityManager: typeof manager) => unknown) =>
        callback(manager),
    ),
  };

  const repository = {
    find: jest.fn(async () =>
      [...store.rooms].sort(
        (left, right) =>
          left.roomNumber.localeCompare(right.roomNumber) ||
          left.id.localeCompare(right.id),
      ),
    ),
    findOne: jest.fn(
      async (options: { where: { id: string } }) =>
        store.rooms.find((room) => room.id === options.where.id) ?? null,
    ),
  };

  const audit = {
    record: jest.fn().mockResolvedValue({}),
  };

  const service = new RoomService(
    repository as never,
    dataSource as never,
    audit as never,
  );

  return { service, store, manager, dataSource, repository, audit };
}

function lastAuditCommand(audit: { record: jest.Mock }) {
  return audit.record.mock.calls[audit.record.mock.calls.length - 1][0];
}

describe("RoomService", () => {
  it("creates an active room and audits it in the same transaction", async () => {
    const { service, store, manager, dataSource, audit } = harness();

    const room = await service.createRoom(
      {
        roomNumber: "  A-101  ",
        roomType: "  Deluxe  ",
        capacity: "2",
        baseNightlyRate: "1250.5",
      },
      ACTOR,
    );

    expect(room).toMatchObject({
      roomNumber: "A-101",
      roomType: "Deluxe",
      capacity: 2,
      baseNightlyRate: "1250.50",
      isActive: true,
    });
    expect(store.rooms).toHaveLength(1);
    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AuditAction.RoomCreated,
        outcome: AuditOutcome.Success,
        metadata: {
          roomId: room.id,
          changedFields: [
            "roomNumber",
            "roomType",
            "capacity",
            "baseNightlyRate",
            "status",
          ],
        },
      }),
      manager,
    );
  });

  it("rejects a case-insensitive duplicate room number", async () => {
    const { service, store, audit } = harness([
      storedRoom({ roomNumber: "a-101" }),
    ]);

    await expect(
      service.createRoom(
        {
          roomNumber: "A-101",
          capacity: 2,
          baseNightlyRate: "100.00",
        },
        ACTOR,
      ),
    ).rejects.toBeInstanceOf(DuplicateRoomNumberError);

    expect(store.rooms).toHaveLength(1);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it("rejects invalid service commands before any write", async () => {
    const { service, dataSource, audit } = harness();

    await expect(
      service.createRoom(
        {
          roomNumber: "A-101",
          capacity: 0,
          baseNightlyRate: "1.234",
        },
        ACTOR,
      ),
    ).rejects.toBeInstanceOf(RoomValidationError);

    expect(dataSource.transaction).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it("updates only supplied fields and preserves room identity", async () => {
    const { service, manager, audit } = harness([storedRoom()]);

    const updated = await service.updateRoom(
      ROOM_ID,
      { capacity: 5, baseNightlyRate: "999.9" },
      ACTOR,
    );

    expect(updated).toMatchObject({
      id: ROOM_ID,
      roomNumber: "A-101",
      roomType: "Deluxe",
      capacity: 5,
      baseNightlyRate: "999.90",
    });
    expect(lastAuditCommand(audit)).toMatchObject({
      action: AuditAction.RoomUpdated,
      metadata: {
        roomId: ROOM_ID,
        changedFields: ["capacity", "baseNightlyRate"],
      },
    });
    expect(audit.record.mock.calls[0][1]).toBe(manager);
  });

  it("rejects an edit that duplicates another room number", async () => {
    const { service, audit } = harness([
      storedRoom(),
      storedRoom({
        id: OTHER_ROOM_ID,
        roomNumber: "B-202",
      }),
    ]);

    await expect(
      service.updateRoom(ROOM_ID, { roomNumber: "b-202" }, ACTOR),
    ).rejects.toBeInstanceOf(DuplicateRoomNumberError);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it("deactivates and reactivates without changing room identity", async () => {
    const { service, store, audit } = harness([storedRoom()]);

    const deactivated = await service.deactivateRoom(ROOM_ID, ACTOR);
    expect(deactivated.isActive).toBe(false);
    expect(lastAuditCommand(audit)).toMatchObject({
      action: AuditAction.RoomDeactivated,
      metadata: { roomId: ROOM_ID, changedFields: ["status"] },
    });

    const reactivated = await service.activateRoom(ROOM_ID, ACTOR);
    expect(reactivated.isActive).toBe(true);
    expect(lastAuditCommand(audit)).toMatchObject({
      action: AuditAction.RoomReactivated,
      metadata: { roomId: ROOM_ID, changedFields: ["status"] },
    });
    expect(store.rooms[0].id).toBe(ROOM_ID);
    expect(store.rooms[0].roomNumber).toBe("A-101");
  });

  it("does not write an audit event when status is unchanged", async () => {
    const { service, audit } = harness([storedRoom()]);

    const room: RoomView = await service.setRoomStatus(
      ROOM_ID,
      "active",
      ACTOR,
    );

    expect(room.isActive).toBe(true);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it("lists and loads rooms, rejecting malformed or missing ids", async () => {
    const { service } = harness([
      storedRoom({ roomNumber: "B-202", id: OTHER_ROOM_ID }),
      storedRoom(),
    ]);

    const rooms = await service.listRooms();
    expect(rooms.map((room) => room.roomNumber)).toEqual([
      "A-101",
      "B-202",
    ]);
    await expect(service.getRoom(ROOM_ID)).resolves.toMatchObject({
      id: ROOM_ID,
    });
    await expect(service.getRoom("bad-id")).rejects.toBeInstanceOf(
      RoomValidationError,
    );
    await expect(
      service.getRoom("6f0f7d6f-56f3-4c9a-a6f6-1f0b4f57e0ff"),
    ).rejects.toBeInstanceOf(RoomNotFoundError);
  });
});