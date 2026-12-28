import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { prisma, type Invitation, type MembershipRole } from '@revn/db';
import { MailerService } from '../mail/mailer.service';
import { assertMayManage, belongsElsewhere, lockTenant } from '../members/members.service';
import { generateOpaqueToken, hashToken } from '../../../common/opaque-token';
import { withReason } from '../../../common/reason';
import { INVITATION_TTL_SECONDS } from './invitations.constants';
import { recordAuditEvent } from '../../audit-operations/audit.service';

export interface InviteResult {
  /** The link, only when no email can carry it: the inviter passes it on. */
  acceptUrl?: string;
  /** A removed member came back at once; there is nothing to accept. */
  restored?: true;
}

@Injectable()
export class InvitationsService {
  constructor(private readonly mailerService: MailerService) {}

  list(tenantId: string): Promise<Invitation[]> {
    return prisma.invitation.findMany({
      where: { tenantId, status: 'PENDING' },
      orderBy: { createdAt: 'desc' },
    });
  }

  async create(
    tenantId: string,
    email: string,
    role: MembershipRole,
    invitedById: string,
    acceptUrlBase: string,
  ): Promise<InviteResult> {
    const normalizedEmail = email.toLowerCase();
    const rawToken = generateOpaqueToken();

    const { invitation, expired, before, restored } = await prisma.$transaction(async (tx) => {
      await lockTenant(tx, tenantId);

      const user = await tx.user.findUnique({ where: { email: normalizedEmail } });
      const former = user
        ? await tx.membership.findUnique({
            where: { tenantId_userId: { tenantId, userId: user.id } },
          })
        : null;
      await assertMayManage(tx, tenantId, invitedById, [role, former?.role]);

      if (user) {
        if (former?.status !== 'REMOVED' || (await belongsElsewhere(tx, tenantId, user.id))) {
          throw new ConflictException(
            withReason(
              'identity.hasAccount',
              'This person already has an account. Joining an existing account is not supported yet.',
            ),
          );
        }
        const restored = await tx.membership.update({
          where: { id: former.id },
          data: { role, status: 'ACTIVE' },
        });
        return { before: former, restored };
      }

      const pending = await tx.invitation.findMany({
        where: { tenantId, email: normalizedEmail, status: 'PENDING' },
      });
      if (pending.some((earlier) => earlier.expiresAt > new Date())) {
        throw new ConflictException(
          withReason('identity.invitationPending', 'This email already has a pending invitation.'),
        );
      }
      await tx.invitation.updateMany({
        where: { id: { in: pending.map((earlier) => earlier.id) } },
        data: { status: 'REVOKED' },
      });
      const invitation = await tx.invitation.create({
        data: {
          tenantId,
          email: normalizedEmail,
          role,
          tokenHash: hashToken(rawToken),
          invitedById,
          expiresAt: new Date(Date.now() + INVITATION_TTL_SECONDS * 1000),
        },
      });
      return { invitation, expired: pending };
    });

    if (restored) {
      await recordAuditEvent(tenantId, {
        actorId: invitedById,
        action: 'membership_restored',
        objectType: 'Membership',
        objectId: restored.id,
        before,
        after: restored,
      });
      return { restored: true };
    }

    for (const earlier of expired) {
      await this.recordRevoked(earlier, { ...earlier, status: 'REVOKED' }, invitedById);
    }
    await recordAuditEvent(tenantId, {
      actorId: invitedById,
      action: 'invitation_created',
      objectType: 'Invitation',
      objectId: invitation.id,
      after: { ...invitation, tokenHash: undefined },
    });

    const acceptUrl = `${acceptUrlBase}?token=${rawToken}`;
    this.mailerService.sendInvitationEmail(normalizedEmail, acceptUrl);
    return this.mailerService.isConfigured ? {} : { acceptUrl };
  }

  async revoke(tenantId: string, invitationId: string, actingUserId: string): Promise<void> {
    const invitation = await prisma.invitation.findFirst({ where: { id: invitationId, tenantId } });
    // Conditional, so an invitation accepted a moment ago stays accepted.
    const { count } = await prisma.invitation.updateMany({
      where: { id: invitationId, tenantId, status: 'PENDING' },
      data: { status: 'REVOKED' },
    });
    if (!invitation || count === 0) {
      throw new NotFoundException(
        withReason('identity.invitationNotFound', 'Invitation not found.'),
      );
    }
    await this.recordRevoked(invitation, { ...invitation, status: 'REVOKED' }, actingUserId);
  }

  private recordRevoked(before: Invitation, after: Invitation, actorId: string): Promise<void> {
    return recordAuditEvent(before.tenantId, {
      actorId,
      action: 'invitation_revoked',
      objectType: 'Invitation',
      objectId: before.id,
      before: { ...before, tokenHash: undefined },
      after: { ...after, tokenHash: undefined },
    });
  }
}
