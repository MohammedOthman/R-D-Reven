export interface AttemptLimit {
  key: string;
  max: number;
  windowMs: number;
}

/**
 * Counts attempts per key in memory, in windows that start at the first
 * attempt. Each app runs as one container, so there is no other process to
 * share counts with; a restart forgets them.
 */
export class AttemptLimiter {
  private readonly entries = new Map<string, { count: number; expiresAt: number }>();
  private nextSweepAt = 0;

  constructor(
    private readonly maxEntries = 50_000,
    private readonly now: () => number = Date.now,
  ) {}

  get size(): number {
    return this.entries.size;
  }

  /**
   * Counts one attempt against every limit and returns 0. If any of them is
   * used up it counts nothing and returns the seconds until all have room.
   * Counting comes before the attempt: a check that waited for the outcome
   * would let a burst of simultaneous guesses through.
   */
  take(limits: AttemptLimit[]): number {
    const now = this.now();
    let retryAt = 0;
    for (const { key, max } of limits) {
      const entry = this.live(key, now);
      if (entry && entry.count >= max) retryAt = Math.max(retryAt, entry.expiresAt);
    }
    if (retryAt) return Math.ceil((retryAt - now) / 1000);

    for (const { key, windowMs } of limits) {
      const entry = this.live(key, now);
      if (entry) {
        entry.count += 1;
      } else {
        this.makeRoom(now);
        this.entries.set(key, { count: 1, expiresAt: now + windowMs });
      }
    }
    return 0;
  }

  /** Takes back one attempt that should not have counted. */
  refund(limits: AttemptLimit[]): void {
    for (const { key } of limits) {
      const entry = this.entries.get(key);
      if (!entry) continue;
      entry.count -= 1;
      if (entry.count <= 0) this.entries.delete(key);
    }
  }

  clear(limit: AttemptLimit): void {
    this.entries.delete(limit.key);
  }

  private live(key: string, now: number) {
    const entry = this.entries.get(key);
    if (entry && entry.expiresAt <= now) {
      this.entries.delete(key);
      return undefined;
    }
    return entry;
  }

  /** Drops expired entries once a minute, or sooner when full; then the oldest, if it must. */
  private makeRoom(now: number): void {
    if (now >= this.nextSweepAt || this.entries.size >= this.maxEntries) {
      this.nextSweepAt = now + 60_000;
      for (const [key, entry] of this.entries) {
        if (entry.expiresAt <= now) this.entries.delete(key);
      }
    }
    if (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next();
      if (!oldest.done) this.entries.delete(oldest.value);
    }
  }
}
