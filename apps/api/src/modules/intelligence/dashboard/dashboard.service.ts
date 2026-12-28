import { Injectable } from '@nestjs/common';
import {
  prisma,
  type Prisma,
  type Action,
  type Decision,
  type Initiative,
  type MembershipRole,
  type Outcome,
  type Partnership,
} from '@revn/db';
import { startOfToday } from '../../../common/calendar-day';

const LIST_LIMIT = 10;
/** Blocked work is listed first, but always leaves this much room for overdue work. */
const OVERDUE_RESERVE = LIST_LIMIT / 2;
// "Reviews due" reads Partnership.nextReviewAt directly — the field every
// prior feature already treats as the authoritative "when's the next
// review" signal (set on activation and propagated by Review completion) —
// rather than a separate query over Review.stage. Due soon = within a week;
// overdue = already past. No PRD-named cutoff exists for "soon," so a week
// is a documented, reasonable choice.
const DUE_SOON_WINDOW_DAYS = 7;

// Only what the Command Center shows. The full records carry success measures
// and blocker reasons that nobody opened the overview to read.
const INITIATIVE_FIELDS = { id: true, objective: true, stage: true } as const;
const ACTION_FIELDS = { id: true, title: true } as const;

type DashboardInitiative = Pick<Initiative, keyof typeof INITIATIVE_FIELDS>;
type DashboardAction = Pick<Action, keyof typeof ACTION_FIELDS>;

export interface DashboardResponse {
  kpis: {
    activePartnerships: number;
    atRiskPartnerships: number;
    /** Null for a Reviewer, who has no access to initiatives. */
    openInitiatives: number | null;
    pendingDecisions: number;
    reviewsDue: number;
    outcomesAwaitingVerification: number;
  };
  exceptions: {
    atRiskPartnerships: Partnership[];
    blockedInitiatives: DashboardInitiative[];
    blockedActions: DashboardAction[];
    rejectedOutcomes: Outcome[];
  };
  reviewsDue: Partnership[];
  pendingDecisions: Decision[];
  initiativesNeedingAttention: DashboardInitiative[];
}

@Injectable()
export class DashboardService {
  /**
   * S04's "KPI strip → exceptions → reviews due → decisions → initiatives →
   * integration health" — every section here except the last, which has no
   * data to aggregate: the `integrations` module is entirely reserved (no
   * connection has ever been created), so the web layer renders that
   * section's own "no data" empty state instead of this endpoint faking a
   * result. Same for finance-restricted data — Revenue Share doesn't exist
   * yet, so there's nothing to restrict. See docs/DECISIONS.md.
   *
   * §2.3 gives a Reviewer no access to initiatives or actions, so for that
   * role those parts are left empty here rather than hidden on the page.
   */
  async get(tenantId: string, role: MembershipRole): Promise<DashboardResponse> {
    const seesExecution = role !== 'REVIEWER';
    const now = new Date();
    const { timezone } = await prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: { timezone: true },
    });
    const today = startOfToday(now, timezone);
    const dueSoonCutoff = new Date(now.getTime() + DUE_SOON_WINDOW_DAYS * 24 * 60 * 60 * 1000);

    // A finished relationship has no next review, whatever date it last held.
    const reviewsDueWhere = {
      tenantId,
      stage: { notIn: ['TERMINATED', 'ARCHIVED'] },
      nextReviewAt: { lte: dueSoonCutoff },
    } satisfies Prisma.PartnershipWhereInput;

    const [
      activePartnerships,
      atRiskPartnershipsCount,
      atRiskPartnershipRecords,
      openInitiatives,
      pendingDecisionsCount,
      pendingDecisionRecords,
      reviewsDueCount,
      reviewsDueRecords,
      outcomesAwaitingVerification,
      blockedInitiativeRecords,
      blockedActionRecords,
      rejectedOutcomeRecords,
      overdueInitiativeRecords,
    ] = await Promise.all([
      prisma.partnership.count({ where: { tenantId, stage: 'ACTIVE' } }),
      prisma.partnership.count({ where: { tenantId, stage: 'AT_RISK' } }),
      prisma.partnership.findMany({
        where: { tenantId, stage: 'AT_RISK' },
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        take: LIST_LIMIT,
      }),
      seesExecution
        ? prisma.initiative.count({ where: { tenantId, stage: { in: ['ACTIVE', 'BLOCKED'] } } })
        : null,
      prisma.decision.count({ where: { tenantId, status: 'PENDING_APPROVAL' } }),
      prisma.decision.findMany({
        where: { tenantId, status: 'PENDING_APPROVAL' },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: LIST_LIMIT,
      }),
      prisma.partnership.count({ where: reviewsDueWhere }),
      prisma.partnership.findMany({
        where: reviewsDueWhere,
        orderBy: [{ nextReviewAt: 'asc' }, { id: 'asc' }],
        take: LIST_LIMIT,
      }),
      prisma.outcome.count({
        where: { tenantId, status: { in: ['SUBMITTED', 'VERIFICATION_REQUIRED'] } },
      }),
      seesExecution
        ? prisma.initiative.findMany({
            select: INITIATIVE_FIELDS,
            where: { tenantId, stage: 'BLOCKED' },
            orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
            take: LIST_LIMIT,
          })
        : [],
      seesExecution
        ? prisma.action.findMany({
            select: ACTION_FIELDS,
            where: {
              tenantId,
              status: 'BLOCKED',
              OR: [
                { initiativeId: null },
                { initiative: { stage: { notIn: ['COMPLETED', 'CANCELLED'] } } },
              ],
            },
            orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
            take: LIST_LIMIT,
          })
        : [],
      prisma.outcome.findMany({
        where: { tenantId, status: 'REJECTED' },
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        take: LIST_LIMIT,
      }),
      seesExecution
        ? prisma.initiative.findMany({
            select: INITIATIVE_FIELDS,
            where: { tenantId, stage: 'ACTIVE', targetDate: { lt: today } },
            orderBy: [{ targetDate: 'asc' }, { id: 'asc' }],
            take: LIST_LIMIT,
          })
        : [],
    ]);

    // "Needing attention" = blocked outright, or active with a missed target
    // date — deduplicated by id, since an initiative blocked between the two
    // queries can come back from both.
    const overdue = overdueInitiativeRecords.filter(
      (i) => !blockedInitiativeRecords.some((b) => b.id === i.id),
    );
    const overdueSlots = Math.min(overdue.length, OVERDUE_RESERVE);
    const initiativesNeedingAttention = [
      ...blockedInitiativeRecords.slice(0, LIST_LIMIT - overdueSlots),
      ...overdue,
    ].slice(0, LIST_LIMIT);

    return {
      kpis: {
        activePartnerships,
        atRiskPartnerships: atRiskPartnershipsCount,
        openInitiatives,
        pendingDecisions: pendingDecisionsCount,
        reviewsDue: reviewsDueCount,
        outcomesAwaitingVerification,
      },
      exceptions: {
        atRiskPartnerships: atRiskPartnershipRecords,
        blockedInitiatives: blockedInitiativeRecords,
        blockedActions: blockedActionRecords,
        rejectedOutcomes: rejectedOutcomeRecords,
      },
      reviewsDue: reviewsDueRecords,
      pendingDecisions: pendingDecisionRecords,
      initiativesNeedingAttention,
    };
  }
}
