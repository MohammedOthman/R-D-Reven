import {
  ConflictException,
  Injectable,
  Logger,
  UnprocessableEntityException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Prisma, prisma, type Initiative, type InitiativeStage } from '@revn/db';
import { toDate } from '../../../common/calendar-day';
import { withReason } from '../../../common/reason';
import { assertActiveMembers } from '../../../common/tenant-checks';
import { recordAuditEvent } from '../../audit-operations/audit.service';
import { assertInitiativeOpen, initiativeNotFound, partnershipNotFound } from '../parents';
import { toCsv } from '../../../common/csv';

export interface CreateInitiativeInput {
  partnershipId: string;
  objective: string;
  successMeasure?: Record<string, unknown>;
  visibility?: string;
  ownerId?: string;
  startDate?: string;
  targetDate?: string;
}

/** On the clearable fields `null` removes the value and `undefined` leaves it alone. */
export interface UpdateInitiativeInput {
  version: number;
  stage?: InitiativeStage;
  lastTransitionReason?: string;
  objective?: string;
  successMeasure?: Record<string, unknown> | null;
  visibility?: string;
  health?: string | null;
  ownerId?: string | null;
  startDate?: string | null;
  targetDate?: string | null;
  completionDisposition?: string;
  remainingActionsTreatment?: string;
  completionOverrideReason?: string;
}

/**
 * Table 13's arrow-chain draws no reverse move for Initiative either — see
 * the schema.prisma migration note. Active⇄Blocked is a recoverable pair;
 * Cancelled is reachable from any non-terminal stage (an initiative can be
 * abandoned at any point, not only right before completion); Completed is
 * reachable from Active or Blocked (T-007 is literally about completing
 * *while* Blocked).
 */
const VALID_TRANSITIONS: Record<InitiativeStage, InitiativeStage[]> = {
  DRAFT: ['PROPOSED', 'CANCELLED'],
  PROPOSED: ['APPROVED', 'CANCELLED'],
  APPROVED: ['ACTIVE', 'CANCELLED'],
  ACTIVE: ['BLOCKED', 'COMPLETED', 'CANCELLED'],
  BLOCKED: ['ACTIVE', 'COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

/** Units alone, or fields left blank, measure nothing. */
function hasSuccessMeasure(measure: unknown): boolean {
  const { type, target } = (measure ?? {}) as { type?: unknown; target?: unknown };
  return [type, target].some((value) => String(value ?? '').trim() !== '');
}

function assertDatesInOrder(
  startDate: Date | null | undefined,
  targetDate: Date | null | undefined,
): void {
  if (startDate && targetDate && startDate > targetDate) {
    throw new UnprocessableEntityException(
      withReason('execution.startAfterTarget', 'The start date must not be after the target date.'),
    );
  }
}

@Injectable()
export class InitiativesService {
  private readonly logger = new Logger(InitiativesService.name);

  list(tenantId: string, partnershipId?: string): Promise<Initiative[]> {
    return prisma.initiative.findMany({
      where: { tenantId, ...(partnershipId ? { partnershipId } : {}) },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  /** RPT-02 / PRD §2.2 — built on the identical `list` query the JSON list route serves. See PartnershipsService.exportCsv for the full reasoning. */
  async exportCsv(
    tenantId: string,
    actingUserId: string,
    partnershipId?: string,
  ): Promise<{ csv: string; recordCount: number }> {
    const startedAt = Date.now();
    const initiatives = await this.list(tenantId, partnershipId);

    const partnershipIds = [...new Set(initiatives.map((i) => i.partnershipId))];
    const ownerIds = [
      ...new Set(initiatives.map((i) => i.ownerId).filter((id): id is string => !!id)),
    ];
    const [partnerships, owners] = await Promise.all([
      prisma.partnership.findMany({ where: { id: { in: partnershipIds } } }),
      prisma.user.findMany({ where: { id: { in: ownerIds } } }),
    ]);
    const partnerIds = [...new Set(partnerships.map((p) => p.partnerId))];
    const partners = await prisma.partner.findMany({ where: { id: { in: partnerIds } } });
    const partnerById = new Map(partners.map((p) => [p.id, p]));
    const partnershipById = new Map(partnerships.map((p) => [p.id, p]));
    const ownerById = new Map(owners.map((u) => [u.id, u]));

    const headers = [
      'Partner',
      'Objective',
      'Stage',
      'Health',
      'Owner',
      'Start Date',
      'Target Date',
      'Created At',
    ];
    const rows = initiatives.map((i) => {
      const partnership = partnershipById.get(i.partnershipId);
      const partner = partnership ? partnerById.get(partnership.partnerId) : undefined;
      return [
        partner?.displayName ?? '',
        i.objective,
        i.stage,
        i.health ?? '',
        i.ownerId ? (ownerById.get(i.ownerId)?.name ?? '') : '',
        i.startDate ? i.startDate.toISOString() : '',
        i.targetDate ? i.targetDate.toISOString() : '',
        i.createdAt.toISOString(),
      ];
    });

    const exportId = randomUUID();
    this.logger.log(
      `export_completed export_id=${exportId} type=initiatives record_count=${initiatives.length} filter_hash=${partnershipId ?? 'none'} duration_ms=${Date.now() - startedAt}`,
    );
    await recordAuditEvent(tenantId, {
      actorId: actingUserId,
      action: 'export_completed',
      objectType: 'Initiative',
      objectId: exportId,
      after: {
        type: 'initiatives',
        recordCount: initiatives.length,
        partnershipId: partnershipId ?? null,
      },
    });

    return { csv: toCsv(headers, rows), recordCount: initiatives.length };
  }

  async get(tenantId: string, initiativeId: string) {
    const initiative = await prisma.initiative.findFirst({
      where: { id: initiativeId, tenantId },
      include: {
        milestones: { orderBy: [{ order: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }] },
        actions: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
      },
    });
    if (!initiative) throw initiativeNotFound();
    return initiative;
  }

  private async getPlain(tenantId: string, initiativeId: string): Promise<Initiative> {
    const initiative = await prisma.initiative.findFirst({
      where: { id: initiativeId, tenantId },
    });
    if (!initiative) throw initiativeNotFound();
    return initiative;
  }

  async create(
    tenantId: string,
    input: CreateInitiativeInput,
    actingUserId: string,
  ): Promise<Initiative> {
    const partnership = await prisma.partnership.findFirst({
      where: { id: input.partnershipId, tenantId },
    });
    if (!partnership) throw partnershipNotFound();
    const startDate = toDate(input.startDate);
    const targetDate = toDate(input.targetDate);
    assertDatesInOrder(startDate, targetDate);
    await assertActiveMembers(tenantId, [input.ownerId]);

    const initiative = await prisma.initiative.create({
      data: {
        tenantId,
        partnershipId: input.partnershipId,
        objective: input.objective,
        successMeasure: (input.successMeasure ?? undefined) as Prisma.InputJsonValue | undefined,
        visibility: input.visibility as Initiative['visibility'] | undefined,
        ownerId: input.ownerId,
        startDate,
        targetDate,
        createdById: actingUserId,
        updatedById: actingUserId,
      },
    });

    // PRD-required analytics event (§5.2's event schema). `objective_type`
    // isn't a modeled field — no PRD text elsewhere names a taxonomy for it
    // (same ADM-05-not-built reason Partner.segment stays free text) — logged
    // as untyped rather than invented.
    this.logger.log(
      `initiative_created initiative_id=${initiative.id} relationship_id=${initiative.partnershipId} objective_type=(untyped) visibility=${initiative.visibility}`,
    );
    await recordAuditEvent(tenantId, {
      actorId: actingUserId,
      action: 'initiative_created',
      objectType: 'Initiative',
      objectId: initiative.id,
      after: initiative,
    });

    return initiative;
  }

  async update(
    tenantId: string,
    initiativeId: string,
    {
      version,
      stage,
      lastTransitionReason,
      completionDisposition,
      remainingActionsTreatment,
      completionOverrideReason,
      ...data
    }: UpdateInitiativeInput,
    actingUserId: string,
  ): Promise<Initiative> {
    const current = await this.getPlain(tenantId, initiativeId);
    assertInitiativeOpen(current.stage);
    if (data.ownerId !== current.ownerId) await assertActiveMembers(tenantId, [data.ownerId]);

    const targetStage = stage ?? current.stage;
    const completing = targetStage === 'COMPLETED';
    if (stage && stage !== current.stage) {
      if (!VALID_TRANSITIONS[current.stage].includes(stage)) {
        throw new UnprocessableEntityException(
          withReason(
            'execution.invalidInitiativeTransition',
            `Cannot move an initiative from ${current.stage} to ${stage}.`,
            { from: current.stage, to: stage },
          ),
        );
      }
    }

    // Asked only when the stage or the measure changes, so an older active
    // initiative with a blank measure can still have its other fields edited.
    const effectiveSuccessMeasure =
      data.successMeasure !== undefined ? data.successMeasure : current.successMeasure;
    if (
      targetStage === 'ACTIVE' &&
      (current.stage !== 'ACTIVE' || data.successMeasure !== undefined) &&
      !hasSuccessMeasure(effectiveSuccessMeasure)
    ) {
      throw new UnprocessableEntityException(
        withReason(
          'execution.successMeasureRequired',
          'An active initiative needs a success measure with a type or a target.',
        ),
      );
    }

    const startDate = toDate(data.startDate);
    const targetDate = toDate(data.targetDate);
    if (startDate !== undefined || targetDate !== undefined) {
      assertDatesInOrder(
        startDate === undefined ? current.startDate : startDate,
        targetDate === undefined ? current.targetDate : targetDate,
      );
    }

    let cancelRemainingActions = false;
    if (completing) {
      if (!completionDisposition) {
        throw new UnprocessableEntityException(
          withReason(
            'execution.completionResultRequired',
            'Choose the result before completing this initiative.',
          ),
        );
      }
      if (!remainingActionsTreatment) {
        throw new UnprocessableEntityException(
          withReason(
            'execution.remainingActionsRequired',
            'Choose what happens to the remaining actions before completing this initiative.',
          ),
        );
      }
      cancelRemainingActions = remainingActionsTreatment === 'CANCEL_REMAINING';
    }

    try {
      const initiative = await prisma.$transaction(async (tx) => {
        const updated = await tx.initiative.update({
          where: { id: initiativeId, tenantId, version },
          data: {
            ...data,
            successMeasure:
              data.successMeasure === null
                ? Prisma.DbNull
                : (data.successMeasure as Prisma.InputJsonValue | undefined),
            visibility: data.visibility as Initiative['visibility'] | undefined,
            health: data.health as Initiative['health'] | undefined,
            startDate,
            targetDate,
            stage: targetStage,
            lastTransitionReason:
              stage && stage !== current.stage
                ? lastTransitionReason
                : current.lastTransitionReason,
            ...(completing
              ? {
                  completionDisposition:
                    completionDisposition as Initiative['completionDisposition'],
                  remainingActionsTreatment:
                    remainingActionsTreatment as Initiative['remainingActionsTreatment'],
                  completionOverrideReason,
                  completedAt: new Date(),
                }
              : {}),
            updatedById: actingUserId,
            version: { increment: 1 },
          },
        });

        // Counted after the update above has locked the initiative.
        // ActionsService takes the same lock before changing an action, so
        // none can become Blocked between this check and the commit.
        if (completing && !completionOverrideReason?.trim()) {
          const blockedActions = await tx.action.count({
            where: { initiativeId, tenantId, status: 'BLOCKED' },
          });
          if (blockedActions > 0) {
            throw new UnprocessableEntityException(
              withReason(
                'execution.blockedActionsRemain',
                'This initiative still has blocked actions. Resolve them, or give a reason for completing it anyway.',
              ),
            );
          }
        }

        if (cancelRemainingActions) {
          await tx.action.updateMany({
            where: { initiativeId, tenantId, status: { in: ['OPEN', 'IN_PROGRESS'] } },
            data: { status: 'CANCELLED', updatedById: actingUserId, version: { increment: 1 } },
          });
        }

        return updated;
      });

      if (stage && stage !== current.stage) {
        // PRD-required analytics event.
        this.logger.log(
          `initiative_status_changed initiative_id=${initiative.id} from=${current.stage} to=${initiative.stage} actor_role=(unknown) reason=${lastTransitionReason ?? '(none)'}`,
        );
      }
      await recordAuditEvent(tenantId, {
        actorId: actingUserId,
        action:
          stage && stage !== current.stage ? 'initiative_status_changed' : 'initiative_updated',
        objectType: 'Initiative',
        objectId: initiative.id,
        before: current,
        after: initiative,
      });

      return initiative;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new ConflictException(
          withReason(
            'execution.initiativeChanged',
            'This initiative was changed by someone else. Refresh and try again.',
          ),
        );
      }
      throw error;
    }
  }
}
