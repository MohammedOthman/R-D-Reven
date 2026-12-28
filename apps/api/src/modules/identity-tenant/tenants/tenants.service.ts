import { ConflictException, Injectable } from '@nestjs/common';
import { prisma, type Tenant, type Membership, type MembershipRole, type Prisma } from '@revn/db';
import { slugify } from './slugify';
import { withReason } from '../../../common/reason';
import { recordAuditEvent } from '../../audit-operations/audit.service';

export interface TenantWithRole {
  tenant: Tenant;
  role: MembershipRole;
}

@Injectable()
export class TenantsService {
  /** A user's one active membership — the only shape this phase's UI (no tenant switcher yet) needs. */
  async findForUser(userId: string): Promise<TenantWithRole | null> {
    const membership = await prisma.membership.findFirst({
      where: { userId, status: 'ACTIVE' },
      include: { tenant: true },
      orderBy: { createdAt: 'asc' },
    });
    if (!membership) return null;
    return { tenant: membership.tenant, role: membership.role };
  }

  /** The organization that has suspended this person, if that is why they have none to work in. */
  async pausedIn(userId: string): Promise<string | null> {
    const membership = await prisma.membership.findFirst({
      where: { userId, status: 'SUSPENDED' },
      select: { tenant: { select: { name: true } } },
      orderBy: { updatedAt: 'desc' },
    });
    return membership?.tenant.name ?? null;
  }

  async findById(id: string): Promise<Tenant | null> {
    return prisma.tenant.findUnique({ where: { id } });
  }

  async membershipFor(tenantId: string, userId: string): Promise<Membership | null> {
    return prisma.membership.findUnique({
      where: { tenantId_userId: { tenantId, userId } },
    });
  }

  /** The signing-up-first-user-creates-the-org path — no invitations exist yet, so a user with an active membership can't create a second tenant this way. */
  async create(name: string, ownerUserId: string): Promise<TenantWithRole> {
    const tenant = await prisma.$transaction(async (tx) => {
      // A double click sends two of these. The second waits here, then finds
      // the first one's membership.
      await tx.$queryRaw`SELECT 1 FROM "users" WHERE "id" = ${ownerUserId} FOR UPDATE`;
      const existing = await tx.membership.findFirst({
        where: { userId: ownerUserId, status: { in: ['ACTIVE', 'SUSPENDED'] } },
        // ACTIVE sorts before SUSPENDED.
        orderBy: { status: 'asc' },
      });
      // An owner elsewhere can no longer be reactivated, and suspending someone
      // promises that they can be.
      if (existing?.status === 'SUSPENDED') {
        throw new ConflictException(
          withReason(
            'identity.accessPaused',
            'Your access to an organization is paused. Ask one of its owners or admins to restore it.',
          ),
        );
      }
      if (existing) {
        throw new ConflictException(
          withReason('identity.alreadyInOrganization', 'You already belong to an organization.'),
        );
      }
      return tx.tenant.create({
        data: {
          name,
          slug: await this.uniqueSlug(tx, name),
          memberships: {
            create: { userId: ownerUserId, role: 'OWNER', status: 'ACTIVE' },
          },
        },
      });
    });

    await recordAuditEvent(tenant.id, {
      actorId: ownerUserId,
      action: 'tenant_created',
      objectType: 'Tenant',
      objectId: tenant.id,
      after: tenant,
    });

    return { tenant, role: 'OWNER' };
  }

  /** Authorization (owner/admin only) is `RoleGuard`'s job, via `@RequireRole` on the controller route — this only does the update. */
  async update(
    tenantId: string,
    data: { name?: string; timezone?: string; locale?: string },
  ): Promise<Tenant> {
    return prisma.tenant.update({ where: { id: tenantId }, data });
  }

  /**
   * Slugs are handed out one at a time until the creating transaction ends.
   * Every Arabic name starts from the same "organization", so without the lock
   * two organizations created together would pick the same number.
   */
  private async uniqueSlug(tx: Prisma.TransactionClient, name: string): Promise<string> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('tenant-slug'))`;
    const base = slugify(name);
    const similar = await tx.tenant.findMany({
      where: { slug: { startsWith: base } },
      select: { slug: true },
    });
    const taken = new Set(similar.map((tenant) => tenant.slug));
    let candidate = base;
    for (let suffix = 2; taken.has(candidate); suffix += 1) candidate = `${base}-${suffix}`;
    return candidate;
  }
}
