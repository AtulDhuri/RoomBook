import "reflect-metadata";
import {
  BookingRequestValidationError,
  parseCreateAdvanceBookingDto,
  parseCreateWalkInBookingDto,
} from "../../../src/bookings/booking.dto";
import { allocateGuests } from "../../../src/bookings/guest-allocation";

const ROOM_A = "11111111-1111-4111-8111-111111111111";
const ROOM_B = "22222222-2222-4222-8222-222222222222";

const form = {
  _csrf: "token",
  guestId: "33333333-3333-4333-8333-333333333333",
  cancellationPolicyId: "44444444-4444-4444-8444-444444444444",
  departureDate: "2027-01-05",
  adultCount: "2",
  childCount: "0",
};
const advance = { ...form, arrivalDate: "2027-01-02" };

function rules(action: () => unknown): string[] {
  try {
    action();
  } catch (error) {
    return (error as BookingRequestValidationError).issues.map(
      (issue) => issue.field,
    );
  }
  return [];
}

describe("room selection on booking forms", () => {
  it("accepts one room or several, without duplicates", () => {
    expect(
      parseCreateAdvanceBookingDto({ ...advance, roomId: ROOM_A }).roomIds,
    ).toEqual([ROOM_A]);
    expect(
      parseCreateWalkInBookingDto({
        ...form,
        roomId: [ROOM_A, ROOM_B, ROOM_A],
      }).roomIds,
    ).toEqual([ROOM_A, ROOM_B]);
  });

  it("requires at least one valid room", () => {
    expect(rules(() => parseCreateAdvanceBookingDto(advance))).toEqual([
      "roomId",
    ]);
    expect(
      rules(() =>
        parseCreateAdvanceBookingDto({ ...advance, roomId: [ROOM_A, "x"] }),
      ),
    ).toEqual(["roomId"]);
  });

  it("requires an adult for every room", () => {
    expect(
      rules(() =>
        parseCreateAdvanceBookingDto({
          ...advance,
          adultCount: "1",
          roomId: [ROOM_A, ROOM_B],
        }),
      ),
    ).toEqual(["adultCount"]);
  });
});

describe("sharing a party across rooms", () => {
  it("gives every room an adult and keeps the party size", () => {
    expect(allocateGuests([2, 3], 3, 2)).toEqual([
      { adultCount: 2, childCount: 0 },
      { adultCount: 1, childCount: 2 },
    ]);
  });

  it("returns null when the party cannot fit", () => {
    expect(allocateGuests([2, 2], 4, 1)).toBeNull();
    expect(allocateGuests([2, 2], 1, 1)).toBeNull();
  });
});
