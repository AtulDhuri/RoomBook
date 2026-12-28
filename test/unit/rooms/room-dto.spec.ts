import "reflect-metadata";

import {
  RoomRequestValidationError,
  isRoomUuid,
  parseCreateRoomDto,
  parseRoomId,
  parseRoomStatusDto,
  parseUpdateRoomDto,
} from "../../../src/rooms/room.dto";
import {
  parseExactRoomRate,
  parseRoomCapacity,
} from "../../../src/rooms/room-validation";

const ROOM_ID = "6f0f7d6f-56f3-4c9a-a6f6-1f0b4f57e010";

function validCreateBody(): Record<string, string> {
  return {
    roomNumber: "  A-101  ",
    roomType: "  Deluxe  ",
    capacity: "2",
    baseNightlyRate: "1250.5",
  };
}

function expectBadRequest(action: () => unknown): RoomRequestValidationError {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(RoomRequestValidationError);
    const validation = error as RoomRequestValidationError;
    expect(validation.getStatus()).toBe(400);
    return validation;
  }

  throw new Error("Expected the input to be rejected with HTTP 400.");
}

describe("Room DTO validation", () => {
  it("parses trimmed values and an exact two-decimal rate", () => {
    expect(parseCreateRoomDto(validCreateBody())).toEqual({
      roomNumber: "A-101",
      roomType: "Deluxe",
      capacity: 2,
      baseNightlyRate: "1250.50",
    });
  });

  it("rejects unknown fields", () => {
    const result = expectBadRequest(() =>
      parseCreateRoomDto({
        ...validCreateBody(),
        isActive: "true",
      }),
    );

    expect(result.issues).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: "form" })]),
    );
  });

  it("rejects malformed room numbers and room types", () => {
    expectBadRequest(() =>
      parseCreateRoomDto({ ...validCreateBody(), roomNumber: "   " }),
    );
    expectBadRequest(() =>
      parseCreateRoomDto({
        ...validCreateBody(),
        roomNumber: "R".repeat(21),
      }),
    );
    expectBadRequest(() =>
      parseCreateRoomDto({
        ...validCreateBody(),
        roomType: "T".repeat(61),
      }),
    );

    expect(
      parseCreateRoomDto({ ...validCreateBody(), roomType: "   " }).roomType,
    ).toBeNull();
  });

  it("accepts only whole-number capacity from 1 through 20", () => {
    expect(parseRoomCapacity(" 1 ")).toBe(1);
    expect(parseRoomCapacity("20")).toBe(20);

    for (const capacity of ["0", "21", "1.5", "1e1", "-1", "abc"]) {
      expectBadRequest(() =>
        parseCreateRoomDto({ ...validCreateBody(), capacity }),
      );
    }
  });

  it("accepts exact rates within range and rejects float-like input", () => {
    expect(parseExactRoomRate("0")?.normalized).toBe("0.00");
    expect(parseExactRoomRate("0.00")?.normalized).toBe("0.00");
    expect(parseExactRoomRate("9999999.99")?.normalized).toBe(
      "9999999.99",
    );

    for (const rate of [
      "-1.00",
      "9999999.999",
      "10000000.00",
      "1.2.3",
      ".50",
      "1.",
      "1e2",
      "1,000.00",
    ]) {
      expectBadRequest(() =>
        parseCreateRoomDto({
          ...validCreateBody(),
          baseNightlyRate: rate,
        }),
      );
    }
  });

  it("preserves omitted edit fields and rejects empty edits", () => {
    expect(parseUpdateRoomDto({ capacity: "4" })).toEqual({
      capacity: 4,
    });
    expect(
      parseUpdateRoomDto({ roomType: "" }).roomType,
    ).toBeNull();

    expectBadRequest(() => parseUpdateRoomDto({}));
    expectBadRequest(() =>
      parseUpdateRoomDto({ baseNightlyRate: "12.345" }),
    );
  });

  it("parses status from the status field or action intent", () => {
    expect(parseRoomStatusDto({ status: "deactivated" })).toEqual({
      status: "deactivated",
    });
    expect(parseRoomStatusDto({ intent: "activate" })).toEqual({
      status: "active",
    });

    expectBadRequest(() => parseRoomStatusDto({}));
    expectBadRequest(() =>
      parseRoomStatusDto({ status: "active", intent: "deactivate" }),
    );
    expectBadRequest(() => parseRoomStatusDto({ status: "deleted" }));
  });

  it("accepts only canonical UUIDs", () => {
    expect(parseRoomId(ROOM_ID.toUpperCase())).toBe(ROOM_ID);
    expect(isRoomUuid(ROOM_ID)).toBe(true);
    expectBadRequest(() => parseRoomId("not-a-uuid"));
  });
});