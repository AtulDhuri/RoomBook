/**
 * Shared deadlock detection and backoff for short write transactions.
 *
 * MySQL rolls the whole transaction back when it reports a deadlock, so the
 * caller may safely run it again from the start. Callers bound the number of
 * attempts.
 */
export const DEADLOCK_ATTEMPTS = 4;

const BASE_BACKOFF_MILLISECONDS = 10;

export function isDeadlockError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }

  const candidate = error as {
    code?: unknown;
    errno?: unknown;
    sqlState?: unknown;
    driverError?: unknown;
  };

  if (
    candidate.code === "ER_LOCK_DEADLOCK" ||
    candidate.errno === 1213 ||
    candidate.sqlState === "40001"
  ) {
    return true;
  }

  return (
    candidate.driverError !== undefined &&
    candidate.driverError !== error &&
    isDeadlockError(candidate.driverError)
  );
}

/**
 * Waits before the next attempt. The delay doubles each time and is jittered
 * so that transactions which collided do not restart together.
 */
export function deadlockBackoff(failedAttempt: number): Promise<void> {
  const ceiling = BASE_BACKOFF_MILLISECONDS * 2 ** failedAttempt;
  const delay = ceiling / 2 + Math.random() * (ceiling / 2);

  return new Promise((resolve) => setTimeout(resolve, delay));
}
