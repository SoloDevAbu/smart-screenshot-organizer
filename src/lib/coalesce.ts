/**
 * Runs `task` one at a time. Calls during a run do not start another run next to it. They make it
 * repeat once at the end, so that no change that happened in between is missed.
 */
export function coalesce<A extends unknown[]>(
  task: (...args: A) => Promise<void>,
): (...args: A) => Promise<void> {
  let running: Promise<void> | null = null;
  let next: A | null = null;

  async function run() {
    try {
      while (next) {
        const args = next;
        next = null;
        await task(...args);
      }
    } finally {
      next = null;
      running = null;
    }
  }

  return (...args) => {
    next = args;
    running ??= run();
    return running;
  };
}
