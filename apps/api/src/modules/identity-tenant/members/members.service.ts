import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  prisma,
  type Membership,
  type MembershipRole,
  type MembershipStatus,
  type Prisma,
} from '@revn/db';
import { withReason } from '../../../common/reason';
import { recordAuditEvent } from '../../audit-operations/audit.service';

export interface MemberWithUser extends Membership {
  user: { id: string; name: string; email: string };
}

export interface DirectoryEntry {
  id: string;
  name: string;
  email: string;
  role: MembershipRole;
  status: MembershipStatus;
}

/**
 * Membership and invitation changes take turns per organization: checks such
 * as "is there another owner?" stay true until the change is saved.
 */
export async function lockTenant(tx: Prisma.TransactionClient, tenantId: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM "tenants" WHERE "id" = ${tenantId} FOR UPDATE`;
}

/**
 * Only an Owner grants, invites or changes an Owner. Without this an Admin
 * could promote themselves and remove the founder. Call it under `lockTenant`:
 * the role is read again there, because the route's guard ran before the lock
 * and the caller may have been demoted since.
 */
export async function assertMayManage(
  tx: Prisma.TransactionClient,
  tenantId: string,
  actingUserId: string,
  roles: (MembershipRole | undefined)[],
): Promise<void> {
  const actor = await tx.membership.findUnique({
    where: { tenantId_userId: { tenantId, userId: actingUserId } },
  });
  if (actor?.status === 'ACTIVE') {
    if (actor.role === 'OWNER') return;
    if (actor.role === 'ADMIN') {
      if (!roles.includes('OWNER')) return;
      throw new ForbiddenException(
        withReason('identity.ownerOnly', 'Only an Owner can add, change or remove an Owner.'),
      );
    }
  }
  throw new ForbiddenException(
    withReason('common.noPermission', 'You do not have permission to perform this action.'),
  );
}

/**
 * A person belongs to one organization at a time (there is no switcher), so
 * someone who has moved on cannot be made active here again. Locks the user,
 * as creating an organization does, so the two cannot both succeed.
 */
export async function belongsElsewhere(
  tx: Prisma.TransactionClient,
  tenantId: string,
  userId: string,
): Promise<boolean> {
  await tx.$queryRaw`SELECT 1 FROM "users" WHERE "id" = ${userId} FOR UPDATE`;
  const elsewhere = await tx.membership.findFirst({
    where: { userId, status: 'ACTIVE', tenantId: { not: tenantId } },
    select: { id: true },
  });
  return elsewhere !== null;
}

@Injectable()
export class MembersService {
  /** Excludes REMOVED — a removed membership isn't "a member" any more, just a historical record (ADM-02: authorship must survive, but they no longer appear as active/suspended staff). */
  list(tenantId: string): Promise<MemberWithUser[]> {
    return prisma.membership.findMany({
      where: { tenantId, status: { in: ['ACTIVE', 'SUSPENDED'] } },
      include: { user: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: 'asc' },
    });
  }

  /**
   * Everyone who is or was a member, because records keep naming people after
   * they leave. Pickers offer only the active ones. Grants no member-management
   * access.
   */
  async directory(tenantId: string): Promise<DirectoryEntry[]> {
    const memberships = await prisma.membership.findMany({
      where: { tenantId },
      include: { user: { select: { id: true, name: true, email: true, status: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return memberships.map(({ role, status, user: { status: account, ...user } }) => ({
      ...user,
      role,
      // A disabled account cannot sign in, so nothing should be assigned to it.
      status: status === 'ACTIVE' && account !== 'ACTIVE' ? 'SUSPENDED' : status,
    }));
  }

  async update(
    tenantId: string,
    membershipId: string,
    data: { role?: MembershipRole; status?: MembershipStatus },
    actingUserId: string,
  ): Promise<Membership> {
    const { membership, updated } = await prisma.$transaction(async (tx) => {
      // Without the lock two owners stepping down together each see the other
      // as the one remaining.
      await lockTenant(tx, tenantId);

      const membership = await tx.membership.findFirst({ where: { id: membershipId, tenantId } });
      if (!membership) {
        throw new NotFoundException(withReason('identity.memberNotFound', 'Member not found.'));
      }
      await assertMayManage(tx, tenantId, actingUserId, [membership.role, data.role]);

      const losesOwnership =
        membership.role === 'OWNER' &&
        membership.status === 'ACTIVE' &&
        ((data.role && data.role !== 'OWNER') || (data.status && data.status !== 'ACTIVE'));

      if (losesOwnership) {
        const otherActiveOwners = await tx.membership.count({
          where: { tenantId, role: 'OWNER', status: 'ACTIVE', id: { not: membershipId } },
        });
        if (otherActiveOwners === 0) {
          throw new ConflictException(
            withReason(
              'identity.lastOwner',
              'An organization must always have at least one active owner.',
            ),
          );
        }
      }

      const reactivates = data.status === 'ACTIVE' && membership.status !== 'ACTIVE';
      if (reactivates && (await belongsElsewhere(tx, tenantId, membership.userId))) {
        throw new ConflictException(
          withReason(
            'identity.inAnotherOrganization',
            'This person now belongs to another organization.',
          ),
        );
      }

      return {
        membership,
        updated: await tx.membership.update({ where: { id: membershipId }, data }),
      };
    });
    await recordAuditEvent(tenantId, {
      actorId: actingUserId,
      action: 'membership_updated',
      objectType: 'Membership',
      objectId: updated.id,
      before: membership,
      after: updated,
    });
    return updated;
  }
}
