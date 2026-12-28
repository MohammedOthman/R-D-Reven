import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma, prisma, type Action, type ActionStatus } from '@revn/db';
import { toDate } from '../../../common/calendar-day';
import { withReason } from '../../../common/reason';
import { recordAuditEvent } from '../../audit-operations/audit.service';
import { lockOpenInitiative, lockOpenReview } from '../parents';

export interface CreateActionInput {
  initiativeId?: string;
  reviewId?: string;
  title: string;
  milestoneId?: string;
  assigneeUserId?: string;
  assigneeExternalName?: string;
  dueDate?: string;
}

/** On the clearable fields null removes the value and undefined leaves it alone. */
export interface UpdateActionInput {
  version: number;
  status?: ActionStatus;
  blockerReason?: string;
  completionNote?: string | null;
  title?: string;
  milestoneId?: string | null;
  assigneeUserId?: string | null;
  assigneeExternalName?: string | null;
  dueDate?: string | null;
}

/**
 * Same documented deviation as Initiative/Partnership: Table 13 draws no
 * reverse arrow, but an Action stuck at Blocked forever (no way back to In
 * Progress) would defeat the point of unblocking it.
 */
const VALID_TRANSITIONS: Record<ActionStatus, ActionStatus[]> = {
  OPEN: ['IN_PROGRESS', 'BLOCKED', 'CANCELLED'],
  IN_PROGRESS: ['BLOCKED', 'DONE', 'CANCELLED'],
  BLOCKED: ['IN_PROGRESS', 'DONE', 'CANCELLED'],
  DONE: [],
  CANCELLED: [],
};

const assigneeRequired = () =>
  new UnprocessableEntityException(
    withReason(
      'execution.assigneeRequired',
      'An action needs an assignee: a member of this organization or a named counterpart.',
    ),
  );

@Injectable()
export class ActionsService {
  private async assertAssignable(
    tenantId: string,
    initiativeId: string | undefined,
    milestoneId?: string | null,
    assigneeUserId?: string | null,
  ): Promise<void> {
    if (milestoneId) {
      if (!initiativeId) {
        throw new UnprocessableEntityException(
          withReason(
            'execution.milestoneNeedsInitiative',
            'A milestone can only be linked through its own initiative.',
          ),
        );
      }
      const milestone = await prisma.milestone.findFirst({
        where: { id: milestoneId, initiativeId, tenantId },
        select: { id: true },
      });
      if (!milestone) {
        throw new UnprocessableEntityException(
          withReason(
            'execution.milestoneOtherInitiative',
            'This milestone does not belong to this initiative.',
          ),
        );
      }
    }
    if (assigneeUserId) {
      const membership = await prisma.membership.findFirst({
        where: { tenantId, userId: assigneeUserId, status: 'ACTIVE' },
        select: { id: true },
      });
      if (!membership) {
        throw new UnprocessableEntityException(
          withReason(
            'execution.assigneeNotMember',
            'The assignee must be an active member of this organization.',
          ),
        );
      }
    }
  }

  async create(tenantId: string, input: CreateActionInput, actingUserId: string): Promise<Action> {
    if (!input.initiativeId && !input.reviewId) {
      throw new UnprocessableEntityException(
        withReason(
          'execution.actionNeedsParent',
          'An action needs to belong to an initiative or a review.',
        ),
      );
    }
    if (!input.assigneeUserId && !input.assigneeExternalName?.trim()) {
      throw assigneeRequired();
    }
    await this.assertAssignable(
      tenantId,
      input.initiativeId,
      input.milestoneId,
      input.assigneeUserId,
    );

    const action = await prisma.$transaction(async (tx) => {
      if (input.initiativeId) await lockOpenInitiative(tx, tenantId, input.initiativeId);
      if (input.reviewId) await lockOpenReview(tx, tenantId, input.reviewId);
      return tx.action.create({
        data: {
          tenantId,
          initiativeId: input.initiativeId,
          reviewId: input.reviewId,
          milestoneId: input.milestoneId,
          title: input.title,
          assigneeUserId: input.assigneeUserId,
          assigneeExternalName: input.assigneeExternalName,
          dueDate: toDate(input.dueDate),
          createdById: actingUserId,
          updatedById: actingUserId,
        },
      });
    });
    await recordAuditEvent(tenantId, {
      actorId: actingUserId,
      action: 'action_created',
      objectType: 'Action',
      objectId: action.id,
      after: action,
    });
    return action;
  }

  async update(
    tenantId: string,
    actionId: string,
    { version, status, blockerReason, ...data }: UpdateActionInput,
    actingUserId: string,
  ): Promise<Action> {
    const current = await prisma.action.findFirst({ where: { id: actionId, tenantId } });
    if (!current) {
      throw new NotFoundException(withReason('execution.actionNotFound', 'Action not found.'));
    }

    if (status && status !== current.status) {
      if (!VALID_TRANSITIONS[current.status].includes(status)) {
        throw new UnprocessableEntityException(
          withReason(
            'execution.invalidActionTransition',
            `Cannot move an action from ${current.status} to ${status}.`,
            { from: current.status, to: status },
          ),
        );
      }
      if (status === 'BLOCKED' && !blockerReason?.trim()) {
        throw new UnprocessableEntityException(
          withReason(
            'execution.blockerReasonRequired',
            'Moving an action to Blocked requires a reason.',
          ),
        );
      }
    }

    const effectiveAssigneeUserId =
      data.assigneeUserId !== undefined ? data.assigneeUserId : current.assigneeUserId;
    const effectiveExternalName =
      data.assigneeExternalName !== undefined
        ? data.assigneeExternalName
        : current.assigneeExternalName;
    if (!effectiveAssigneeUserId && !effectiveExternalName?.trim()) {
      throw assigneeRequired();
    }
    if (data.milestoneId !== undefined || data.assigneeUserId !== undefined) {
      await this.assertAssignable(
        tenantId,
        current.initiativeId ?? undefined,
        data.milestoneId,
        data.assigneeUserId,
      );
    }

    try {
      const updated = await prisma.$transaction(async (tx) => {
        // Takes turns with InitiativesService completing the parent: see the
        // blocked-actions check there.
        if (status && current.initiativeId) {
          await tx.$queryRaw`SELECT 1 FROM "initiatives" WHERE "id" = ${current.initiativeId} FOR UPDATE`;
        }
        return tx.action.update({
          where: { id: actionId, tenantId, version },
          data: {
            ...data,
            dueDate: toDate(data.dueDate),
            status,
            blockerReason:
              status === 'BLOCKED' ? blockerReason : status ? null : (blockerReason ?? undefined),
            completedAt: status === 'DONE' ? new Date() : undefined,
            updatedById: actingUserId,
            version: { increment: 1 },
          },
        });
      });
      if (status && status !== current.status) {
        await recordAuditEvent(tenantId, {
          actorId: actingUserId,
          action: 'action_status_changed',
          objectType: 'Action',
          objectId: updated.id,
          before: current,
          after: updated,
        });
      }
      return updated;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new ConflictException(
          withReason(
            'execution.actionChanged',
            'This action was changed by someone else. Refresh and try again.',
          ),
        );
      }
      throw error;
    }
  }
}
