import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, prisma, type Milestone } from '@revn/db';
import { withReason } from '../../../common/reason';
import { assertActiveMembers } from '../../../common/tenant-checks';
import { recordAuditEvent } from '../../audit-operations/audit.service';
import { lockOpenInitiative } from '../parents';

export interface CreateMilestoneInput {
  title: string;
  targetDate: string;
  ownerId?: string;
  completionRule?: string;
  order?: number;
}

export interface UpdateMilestoneInput {
  version: number;
  title?: string;
  targetDate?: string;
  ownerId?: string | null;
  completionRule?: string | null;
  order?: number;
  completed?: boolean;
}

@Injectable()
export class MilestonesService {
  async create(
    tenantId: string,
    initiativeId: string,
    input: CreateMilestoneInput,
    actingUserId: string,
  ): Promise<Milestone> {
    await assertActiveMembers(tenantId, [input.ownerId]);

    const milestone = await prisma.$transaction(async (tx) => {
      // Also what makes the next order number unique: one milestone at a time.
      await lockOpenInitiative(tx, tenantId, initiativeId);
      let order = input.order;
      if (order === undefined) {
        const last = await tx.milestone.findFirst({
          where: { initiativeId, tenantId },
          orderBy: { order: 'desc' },
          select: { order: true },
        });
        order = (last?.order ?? -1) + 1;
      }
      return tx.milestone.create({
        data: {
          tenantId,
          initiativeId,
          title: input.title,
          targetDate: new Date(input.targetDate),
          ownerId: input.ownerId,
          completionRule: input.completionRule,
          order,
          createdById: actingUserId,
          updatedById: actingUserId,
        },
      });
    });
    await recordAuditEvent(tenantId, {
      actorId: actingUserId,
      action: 'milestone_created',
      objectType: 'Milestone',
      objectId: milestone.id,
      after: milestone,
    });
    return milestone;
  }

  async update(
    tenantId: string,
    initiativeId: string,
    milestoneId: string,
    { version, completed, ...data }: UpdateMilestoneInput,
    actingUserId: string,
  ): Promise<Milestone> {
    const existing = await prisma.milestone.findFirst({
      where: { id: milestoneId, initiativeId, tenantId },
    });
    if (!existing) {
      throw new NotFoundException(
        withReason('execution.milestoneNotFound', 'Milestone not found.'),
      );
    }
    if (data.ownerId !== existing.ownerId) await assertActiveMembers(tenantId, [data.ownerId]);

    try {
      const updated = await prisma.$transaction(async (tx) => {
        await lockOpenInitiative(tx, tenantId, initiativeId);
        return tx.milestone.update({
          where: { id: milestoneId, initiativeId, tenantId, version },
          data: {
            ...data,
            targetDate: data.targetDate ? new Date(data.targetDate) : undefined,
            completedAt: completed === undefined ? undefined : completed ? new Date() : null,
            updatedById: actingUserId,
            version: { increment: 1 },
          },
        });
      });
      if (completed !== undefined && completed !== !!existing.completedAt) {
        await recordAuditEvent(tenantId, {
          actorId: actingUserId,
          action: 'milestone_completion_changed',
          objectType: 'Milestone',
          objectId: updated.id,
          before: existing,
          after: updated,
        });
      }
      return updated;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new ConflictException(
          withReason(
            'execution.milestoneChanged',
            'This milestone was changed by someone else. Refresh and try again.',
          ),
        );
      }
      throw error;
    }
  }
}
