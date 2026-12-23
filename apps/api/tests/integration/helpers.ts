import { randomUUID } from 'node:crypto';
import type { MembershipRole } from '@revn/db';

/**
 * These suites run the real services against a real, migrated Postgres. The
 * unit tests mock Prisma, so they cannot see races, foreign keys, unique
 * constraints or transaction boundaries. Without TEST_DATABASE_URL they are
 * skipped. Point it at a disposable database: rows are never cleaned up.
 */
export const hasTestDatabase = Boolean(process.env.TEST_DATABASE_URL);
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;

export const { prisma } = await import('@revn/db');

export async function createUser(name = 'User') {
  return prisma.user.create({
    data: { email: `${randomUUID()}@example.test`, name, passwordHash: 'not-a-real-hash' },
  });
}

/** An organization with one active member per requested role, plus an unrelated outsider. */
export async function createWorkspace() {
  const id = randomUUID();
  const tenant = await prisma.tenant.create({ data: { name: `Org ${id}`, slug: `org-${id}` } });
  const member = async (role: MembershipRole) => {
    const user = await createUser(role);
    const membership = await prisma.membership.create({
      data: { tenantId: tenant.id, userId: user.id, role, status: 'ACTIVE' },
    });
    return { id: user.id, membershipId: membership.id };
  };
  const owner = await member('OWNER');
  const by = { createdById: owner.id, updatedById: owner.id };
  const partner = await prisma.partner.create({
    data: { tenantId: tenant.id, legalName: `Partner ${id}`, displayName: `Partner ${id}`, ...by },
  });
  const partnership = await prisma.partnership.create({
    data: { tenantId: tenant.id, partnerId: partner.id, ...by },
  });
  return {
    tenantId: tenant.id,
    partner,
    partnership,
    /** Required authorship columns for rows a test inserts directly. */
    by,
    owner,
    manager: await member('MANAGER'),
    executive: await member('EXECUTIVE'),
    reviewer: await member('REVIEWER'),
    outsider: await createUser('Outsider'),
    member,
  };
}

export type Workspace = Awaited<ReturnType<typeof createWorkspace>>;

export function outcomes(results: PromiseSettledResult<unknown>[]) {
  return {
    fulfilled: results.filter((r) => r.status === 'fulfilled').length,
    rejected: results.filter((r) => r.status === 'rejected').map((r) => r.reason),
  };
}

export const auditActions = async (objectId: string) =>
  (await prisma.auditEvent.findMany({ where: { objectId }, orderBy: { createdAt: 'asc' } })).map(
    (e) => e.action,
  );
