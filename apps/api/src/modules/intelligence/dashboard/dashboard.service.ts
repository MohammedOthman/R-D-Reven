import { Injectable } from '@nestjs/common';
import {
  prisma,
  type Prisma,
  type Action,
  type Decision,
  type Initiative,
  type Outcome,
  type Partnership,
} from '@revn/db';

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

/**
 * Date-only fields are stored as midnight UTC of the calendar day, so "today"
 * has to be expressed the same way: the organization's own calendar date, at
 * midnight UTC. Work due today is not overdue until that day has ended there.
 */
export function startOfToday(now: Date, timezone: string): Date {
  const dayIn = (timeZone: string) =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  let today: string;
  try {
    today = dayIn(timezone);
  } catch {
    // A zone saved before the settings endpoint checked it. The dashboard is
    // the home page, so an unreadable setting must not take it down.
    today = dayIn('UTC');
  }
  return new Date(`${today}T00:00:00.000Z`);
}

export interface DashboardResponse {
  kpis: {
    activePartnerships: number;
    atRiskPartnerships: number;
    openInitiatives: number;
    pendingDecisions: number;
    reviewsDue: number;
    outcomesAwaitingVerification: number;
  };
  exceptions: {
    atRiskPartnerships: Partnership[];
    blockedInitiatives: Initiative[];
    blockedActions: Action[];
    rejectedOutcomes: Outcome[];
  };
  reviewsDue: Partnership[];
  pendingDecisions: Decision[];
  initiativesNeedingAttention: Initiative[];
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
   */
  async get(tenantId: string): Promise<DashboardResponse> {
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
        orderBy: { updatedAt: 'desc' },
        take: LIST_LIMIT,
      }),
      prisma.initiative.count({ where: { tenantId, stage: { in: ['ACTIVE', 'BLOCKED'] } } }),
      prisma.decision.count({ where: { tenantId, status: 'PENDING_APPROVAL' } }),
      prisma.decision.findMany({
        where: { tenantId, status: 'PENDING_APPROVAL' },
        orderBy: { createdAt: 'asc' },
        take: LIST_LIMIT,
      }),
      prisma.partnership.count({ where: reviewsDueWhere }),
      prisma.partnership.findMany({
        where: reviewsDueWhere,
        orderBy: { nextReviewAt: 'asc' },
        take: LIST_LIMIT,
      }),
      prisma.outcome.count({
        where: { tenantId, status: { in: ['SUBMITTED', 'VERIFICATION_REQUIRED'] } },
      }),
      prisma.initiative.findMany({
        where: { tenantId, stage: 'BLOCKED' },
        orderBy: { updatedAt: 'desc' },
        take: LIST_LIMIT,
      }),
      prisma.action.findMany({
        where: {
          tenantId,
          status: 'BLOCKED',
          OR: [
            { initiativeId: null },
            { initiative: { stage: { notIn: ['COMPLETED', 'CANCELLED'] } } },
          ],
        },
        orderBy: { updatedAt: 'desc' },
        take: LIST_LIMIT,
      }),
      prisma.outcome.findMany({
        where: { tenantId, status: 'REJECTED' },
        orderBy: { updatedAt: 'desc' },
        take: LIST_LIMIT,
      }),
      prisma.initiative.findMany({
        where: { tenantId, stage: 'ACTIVE', targetDate: { lt: today } },
        orderBy: { targetDate: 'asc' },
        take: LIST_LIMIT,
      }),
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
