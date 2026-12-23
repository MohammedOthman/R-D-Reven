import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { prisma, type Membership, type MembershipRole, type MembershipStatus } from '@revn/db';
import { recordAuditEvent } from '../../audit-operations/audit.service';

export interface MemberWithUser extends Membership {
  user: { id: string; name: string; email: string };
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

  /** Active accounts/members only. Roles support eligible assignee pickers; this grants no member-management access. */
  async directory(
    tenantId: string,
  ): Promise<{ id: string; name: string; email: string; role: MembershipRole }[]> {
    const memberships = await prisma.membership.findMany({
      where: { tenantId, status: 'ACTIVE', user: { status: 'ACTIVE' } },
      include: { user: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return memberships.map((m) => ({ ...m.user, role: m.role }));
  }

  async update(
    tenantId: string,
    membershipId: string,
    data: { role?: MembershipRole; status?: MembershipStatus },
    actingUserId: string,
  ): Promise<Membership> {
    const { membership, updated } = await prisma.$transaction(async (tx) => {
      // One membership change per organization at a time. Without the lock two
      // owners stepping down together each see the other as the one remaining.
      await tx.$queryRaw`SELECT 1 FROM "tenants" WHERE "id" = ${tenantId} FOR UPDATE`;

      const membership = await tx.membership.findFirst({ where: { id: membershipId, tenantId } });
      if (!membership) {
        throw new NotFoundException('Member not found.');
      }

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
            'An organization must always have at least one active owner.',
          );
        }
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
