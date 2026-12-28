import type { Prisma } from '@revn/db';

/** Names that differ only by case or by extra spaces are the same company. */
export const partnerNameKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * The name, as spelled, of a partner that already has it, if any. The database
 * only enforces the exact spelling, so the check holds a lock on the tenant
 * until the caller's transaction ends: of two people adding "Acme" and "ACME"
 * at once, the second waits and then finds the first.
 *
 * NO KEY UPDATE is enough for that, and does not block the many inserts whose
 * foreign key points at the tenant. The names come back as one array because
 * an import asks once per row.
 */
export async function findTakenName(
  tx: Prisma.TransactionClient,
  tenantId: string,
  name: string,
): Promise<string | undefined> {
  await tx.$queryRaw`SELECT 1 FROM "tenants" WHERE "id" = ${tenantId} FOR NO KEY UPDATE`;
  const [row] = await tx.$queryRaw<{ names: string[] | null }[]>`
    SELECT array_agg("legalName") AS "names" FROM "partners" WHERE "tenantId" = ${tenantId}`;
  const key = partnerNameKey(name);
  return row?.names?.find((existing) => partnerNameKey(existing) === key);
}
