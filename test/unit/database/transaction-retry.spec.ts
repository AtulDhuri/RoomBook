import {
  InventoryLockConflictError,
  InventoryLockService,
} from "../../../src/bookings/inventory-lock.service";

const ROOM = "00000000-0000-4000-8000-000000000001";
const deadlock = () => Object.assign(new Error("deadlock"), { code: "ER_LOCK_DEADLOCK", errno: 1213 });
const lockTimeout = () => Object.assign(new Error("timeout"), { code: "ER_LOCK_WAIT_TIMEOUT", errno: 1205 });

/** A data source whose transaction fails with the given errors, then succeeds. */
function serviceFailing(...errors: Error[]) {
  const transaction = jest.fn(async (_isolation: string, _work: unknown) => {
    const error = errors.shift();
    if (error) throw error;
    return "saved";
  });
  const service = new InventoryLockService({ transaction } as never);
  const run = () => service.runWithInventoryLocks([ROOM], null, async () => "saved");
  return { run, transaction };
}

describe("inventory transaction retries", () => {
  it("retries a deadlock and returns the committed result", async () => {
    const { run, transaction } = serviceFailing(deadlock(), deadlock(), deadlock());
    await expect(run()).resolves.toBe("saved");
    expect(transaction).toHaveBeenCalledTimes(4);
    expect(transaction.mock.calls[0][0]).toBe("READ COMMITTED");
  });

  it("stops after four deadlocks with a 409", async () => {
    const { run, transaction } = serviceFailing(deadlock(), deadlock(), deadlock(), deadlock(), deadlock());
    await expect(run()).rejects.toBeInstanceOf(InventoryLockConflictError);
    expect(transaction).toHaveBeenCalledTimes(4);
  });

  it("retries a lock-wait timeout once only", async () => {
    const { run, transaction } = serviceFailing(lockTimeout(), lockTimeout(), lockTimeout());
    await expect(run()).rejects.toBeInstanceOf(InventoryLockConflictError);
    expect(transaction).toHaveBeenCalledTimes(2);
  });

  it("does not retry other errors", async () => {
    const { run, transaction } = serviceFailing(new Error("boom"));
    await expect(run()).rejects.toThrow("boom");
    expect(transaction).toHaveBeenCalledTimes(1);
  });
});
