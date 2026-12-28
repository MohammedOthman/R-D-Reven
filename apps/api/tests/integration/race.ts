import type { Prisma } from '@revn/db';
import { prisma } from './helpers';

/**
 * Forces one order on two racing writes. `first` holds `lock`'s row while
 * `second` starts; once Postgres reports `second` waiting on that lock, `first`
 * writes and commits. So `second` always began before the change it must see.
 */
export async function raceBehindLock<T>(
  lock: (tx: Prisma.TransactionClient) => Promise<unknown>,
  first: (tx: Prisma.TransactionClient) => Promise<unknown>,
  second: () => Promise<T>,
): Promise<PromiseSettledResult<T>> {
  let pending!: Promise<PromiseSettledResult<T>[]>;
  await prisma.$transaction(
    async (tx) => {
      await lock(tx);
      const [{ pid }] = await tx.$queryRaw<[{ pid: number }]>`SELECT pg_backend_pid() AS pid`;
      pending = Promise.allSettled([second()]);
      for (let tries = 0; ; tries++) {
        const [{ waiting }] = await prisma.$queryRaw<[{ waiting: bigint }]>`
          SELECT count(*) AS waiting FROM pg_stat_activity
          WHERE ${pid}::int = ANY(pg_blocking_pids(pid))`;
        if (waiting > 0n) break;
        if (tries === 500) throw new Error('The second write never waited for the lock.');
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      await first(tx);
    },
    { timeout: 15_000 },
  );
  return (await pending)[0]!;
}
