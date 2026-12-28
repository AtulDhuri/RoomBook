export interface RoomGuestCount {
  readonly adultCount: number;
  readonly childCount: number;
}

/**
 * Shares one party across several rooms. Every room gets at least one adult,
 * because each room is saved as its own booking; the rest fill the rooms in
 * the order chosen, adults first. Returns null when the party cannot fit.
 */
export function allocateGuests(
  capacities: readonly number[],
  adultCount: number,
  childCount: number,
): RoomGuestCount[] | null {
  const totalCapacity = capacities.reduce((sum, value) => sum + value, 0);
  if (
    adultCount < capacities.length ||
    adultCount + childCount > totalCapacity ||
    capacities.some((capacity) => capacity < 1)
  ) {
    return null;
  }

  let adultsLeft = adultCount - capacities.length;
  let childrenLeft = childCount;
  return capacities.map((capacity) => {
    const moreAdults = Math.min(adultsLeft, capacity - 1);
    adultsLeft -= moreAdults;
    const children = Math.min(childrenLeft, capacity - 1 - moreAdults);
    childrenLeft -= children;
    return { adultCount: 1 + moreAdults, childCount: children };
  });
}
