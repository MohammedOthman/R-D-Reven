/**
 * Every organization shares one event loop, so a calculation that runs for a
 * second makes everyone wait a second. The slow parts of the map are written
 * as generators that `yield` between small pieces of work.
 */
export type Steps<T> = Generator<void, T, void>;

/** Run to the end without pausing. For tests and small inputs. */
export function finish<T>(steps: Steps<T>): T {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/** Run to the end, letting other requests in whenever a slice has used its time. */
export async function finishGently<T>(steps: Steps<T>, sliceMs = 12): Promise<T> {
  let sliceStart = performance.now();
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
    if (performance.now() - sliceStart < sliceMs) continue;
    await pause();
    sliceStart = performance.now();
  }
}

/** Lets everything already waiting run first: requests, timers and database answers. */
export const pause = () => new Promise<void>((resolve) => setImmediate(resolve));
