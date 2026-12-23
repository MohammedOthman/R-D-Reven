import { beforeEach, describe, expect, it } from 'vitest';
import { ConflictException, UnprocessableEntityException } from '@nestjs/common';
import {
  auditActions,
  createWorkspace,
  hasTestDatabase,
  outcomes,
  prisma,
  type Workspace,
} from './helpers';
import { ActionsService } from '../../src/modules/execution/actions/actions.service';
import { DecisionsService } from '../../src/modules/execution/decisions/decisions.service';
import { InitiativesService } from '../../src/modules/execution/initiatives/initiatives.service';
import { MilestonesService } from '../../src/modules/execution/milestones/milestones.service';
import { ReviewsService } from '../../src/modules/execution/reviews/reviews.service';
import { ContributionsService } from '../../src/modules/evidence-outcomes/contributions/contributions.service';
import { EvidenceService } from '../../src/modules/evidence-outcomes/evidence/evidence.service';
import { PartnershipsService } from '../../src/modules/portfolio/partnerships/partnerships.service';
import { DashboardService } from '../../src/modules/intelligence/dashboard/dashboard.service';

const actions = new ActionsService();
const decisions = new DecisionsService();
const initiatives = new InitiativesService();
const milestones = new MilestonesService();
const reviews = new ReviewsService();
const contributions = new ContributionsService();
const evidence = new EvidenceService();
const partnerships = new PartnershipsService();

describe.skipIf(!hasTestDatabase)('Execution and evidence against Postgres', () => {
  let ws: Workspace;
  beforeEach(async () => {
    ws = await createWorkspace();
  });

  const newReview = () =>
    reviews.create(
      ws.tenantId,
      { partnershipId: ws.partnership.id, scheduledFor: '2027-01-01' },
      ws.manager.id,
    );
  const newInitiative = (extra = {}) =>
    initiatives.create(
      ws.tenantId,
      {
        partnershipId: ws.partnership.id,
        objective: 'Grow',
        successMeasure: { type: 'KPI', target: '5' },
        ...extra,
      },
      ws.manager.id,
    );
  const activate = async (id: string) => {
    let current = await prisma.initiative.findUniqueOrThrow({ where: { id } });
    for (const stage of ['PROPOSED', 'APPROVED', 'ACTIVE'] as const) {
      const { version } = current;
      current = await initiatives.update(ws.tenantId, id, { version, stage }, ws.manager.id);
    }
    return current;
  };
  const pendingDecision = async () =>
    decisions.createForReview(
      ws.tenantId,
      (await newReview()).id,
      { rationale: 'Invest 10k', effectiveDate: '2027-01-01', requiresApproval: true },
      ws.manager.id,
    );

  it('refuses to edit a decision once it has been approved', async () => {
    const decision = await pendingDecision();
    const approved = await decisions.update(
      ws.tenantId,
      decision.id,
      { version: 1, status: 'APPROVED' },
      ws.executive.id,
    );
    await expect(
      decisions.update(
        ws.tenantId,
        decision.id,
        { version: approved.version, rationale: 'Invest 10 MILLION' },
        ws.manager.id,
      ),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect((await decisions.get(ws.tenantId, decision.id)).rationale).toBe('Invest 10k');
  });

  it('refuses to rewrite a decision in the request that approves it', async () => {
    const decision = await pendingDecision();
    await expect(
      decisions.update(
        ws.tenantId,
        decision.id,
        { version: 1, status: 'APPROVED', rationale: 'Owner-written' },
        ws.owner.id,
      ),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('audits an edit made while a decision awaits approval', async () => {
    const decision = await pendingDecision();
    await decisions.update(
      ws.tenantId,
      decision.id,
      { version: 1, rationale: 'Invest 12k' },
      ws.manager.id,
    );
    expect(await auditActions(decision.id)).toEqual(['decision_recorded', 'decision_updated']);
  });

  it('refuses people and records from outside the organization', async () => {
    const foreign = await createWorkspace();
    const foreignInitiative = await initiatives.create(
      foreign.tenantId,
      { partnershipId: foreign.partnership.id, objective: 'Theirs' },
      foreign.manager.id,
    );
    const outsider = ws.outsider.id;
    const review = await newReview();
    const initiative = await newInitiative();
    const base = { rationale: 'r', effectiveDate: '2027-01-01' };
    const partner = await prisma.partner.create({
      data: { ...ws.by, tenantId: ws.tenantId, legalName: 'P2', displayName: 'P2' },
    });
    const { tenantId } = ws;
    const actor = ws.manager.id;

    const attempts: Record<string, () => Promise<unknown>> = {
      'partnership create': () =>
        partnerships.create(tenantId, partner.id, { ownerId: outsider }, actor),
      'partnership update': () =>
        partnerships.update(tenantId, ws.partner.id, { version: 1, sponsorId: outsider }, actor),
      'initiative create': () => newInitiative({ ownerId: outsider }),
      'initiative update': () =>
        initiatives.update(tenantId, initiative.id, { version: 1, ownerId: outsider }, actor),
      'milestone create': () =>
        milestones.create(
          tenantId,
          initiative.id,
          { title: 'm', targetDate: '2027-01-01', ownerId: outsider },
          actor,
        ),
      'review create': () =>
        reviews.create(
          tenantId,
          {
            partnershipId: ws.partnership.id,
            scheduledFor: '2027-01-01',
            participantUserIds: [ws.owner.id, outsider],
          },
          actor,
        ),
      'review update': () =>
        reviews.update(tenantId, review.id, { version: 1, ownerId: outsider }, actor),
      'decision decider': () =>
        decisions.createForReview(tenantId, review.id, { ...base, deciderId: outsider }, actor),
      'contribution actor': () =>
        contributions.create(
          tenantId,
          {
            partnershipId: ws.partnership.id,
            type: 't',
            narrative: 'n',
            observedAt: '2026-01-01',
            actorId: outsider,
          },
          actor,
        ),
    };
    for (const [name, attempt] of Object.entries(attempts)) {
      await expect(attempt(), name).rejects.toBeInstanceOf(UnprocessableEntityException);
    }
    await expect(
      decisions.createForReview(
        tenantId,
        review.id,
        { ...base, initiativeId: foreignInitiative.id },
        actor,
      ),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('never completes an initiative that holds a newly blocked action', async () => {
    for (let round = 0; round < 8; round++) {
      const initiative = await newInitiative();
      const active = await activate(initiative.id);
      const action = await actions.create(
        ws.tenantId,
        { initiativeId: initiative.id, title: 'a', assigneeUserId: ws.manager.id },
        ws.manager.id,
      );
      await Promise.allSettled([
        initiatives.update(
          ws.tenantId,
          initiative.id,
          {
            version: active.version,
            stage: 'COMPLETED',
            completionDisposition: 'ACHIEVED',
            remainingActionsTreatment: 'CANCEL_REMAINING',
          },
          ws.manager.id,
        ),
        actions.update(
          ws.tenantId,
          action.id,
          { version: 1, status: 'BLOCKED', blockerReason: 'legal' },
          ws.manager.id,
        ),
      ]);
      const [after, blocked] = await Promise.all([
        prisma.initiative.findUniqueOrThrow({ where: { id: initiative.id } }),
        prisma.action.count({ where: { initiativeId: initiative.id, status: 'BLOCKED' } }),
      ]);
      expect(after.stage === 'COMPLETED' && blocked > 0).toBe(false);
    }
  });

  it('keeps the original completion time and result when a finished initiative is edited', async () => {
    const initiative = await newInitiative();
    const active = await activate(initiative.id);
    const done = await initiatives.update(
      ws.tenantId,
      initiative.id,
      {
        version: active.version,
        stage: 'COMPLETED',
        completionDisposition: 'ACHIEVED',
        remainingActionsTreatment: 'LEAVE_OPEN',
      },
      ws.manager.id,
    );
    const edited = await initiatives.update(
      ws.tenantId,
      initiative.id,
      { version: done.version, health: 'HEALTHY' },
      ws.manager.id,
    );
    expect(edited.completedAt).toEqual(done.completedAt);
    expect(edited.completionDisposition).toBe('ACHIEVED');
  });

  it('stores one file when several uploads race for one evidence record', async () => {
    const record = await evidence.create(
      ws.tenantId,
      {
        contributionId: (
          await contributions.create(
            ws.tenantId,
            {
              partnershipId: ws.partnership.id,
              type: 't',
              narrative: 'n',
              observedAt: '2026-01-01',
            },
            ws.manager.id,
          )
        ).id,
        source: 's',
        observedAt: '2026-01-01',
      },
      ws.manager.id,
    );
    const upload = (n: number) =>
      evidence.attachFile(
        ws.tenantId,
        record.id,
        { filename: `${n}.pdf`, mimetype: 'application/pdf', buffer: Buffer.from(`file ${n}`) },
        ws.manager.id,
      );
    const uploads = outcomes(await Promise.allSettled([1, 2, 3, 4, 5].map(upload)));
    expect(uploads.fulfilled).toBe(1);
    expect(
      uploads.rejected.every(
        (e) => e instanceof ConflictException || e instanceof UnprocessableEntityException,
      ),
    ).toBe(true);
    expect(await prisma.evidenceFile.count({ where: { tenantId: ws.tenantId } })).toBe(1);

    const replace = () =>
      evidence.replace(
        ws.tenantId,
        record.id,
        { source: 'new', observedAt: '2026-01-01' },
        ws.manager.id,
      );
    const replacements = outcomes(await Promise.allSettled([replace(), replace(), replace()]));
    expect(replacements.fulfilled).toBe(1);
    expect(replacements.rejected.every((e) => e instanceof UnprocessableEntityException)).toBe(
      true,
    );
  });

  it('keeps finished work off the dashboard and never lets blocked work hide overdue work', async () => {
    const { tenantId } = ws;
    await prisma.partnership.update({
      where: { id: ws.partnership.id },
      data: { stage: 'ARCHIVED', nextReviewAt: new Date('2020-01-01') },
    });
    const row = { ...ws.by, tenantId, partnershipId: ws.partnership.id, objective: 'o' };
    await prisma.initiative.createMany({
      data: Array.from({ length: 12 }, () => ({ ...row, stage: 'BLOCKED' as const })),
    });
    await prisma.initiative.create({
      data: { ...row, objective: 'late', stage: 'ACTIVE', targetDate: new Date('2020-01-01') },
    });
    const cancelled = await prisma.initiative.create({ data: { ...row, stage: 'CANCELLED' } });
    await prisma.action.create({
      data: {
        ...ws.by,
        tenantId,
        initiativeId: cancelled.id,
        title: 'stale',
        assigneeUserId: ws.manager.id,
        status: 'BLOCKED',
        blockerReason: 'x',
      },
    });

    const dashboard = await new DashboardService().get(tenantId);
    expect(dashboard.kpis.reviewsDue).toBe(0);
    expect(dashboard.reviewsDue).toEqual([]);
    expect(dashboard.exceptions.blockedActions).toEqual([]);
    expect(dashboard.initiativesNeedingAttention.map((i) => i.objective)).toContain('late');
  });
});

describe.skipIf(!hasTestDatabase)('Clearing optional fields', () => {
  it('stores nothing, not a placeholder, when a field is set to null', async () => {
    const ws = await createWorkspace();
    const partner = await prisma.partner.create({
      data: { ...ws.by, tenantId: ws.tenantId, legalName: 'P2', displayName: 'P2' },
    });
    const created = await partnerships.create(
      ws.tenantId,
      partner.id,
      { ownerId: ws.manager.id, objective: 'Grow', nextReviewAt: '2027-03-01' },
      ws.owner.id,
    );
    expect(created.nextReviewAt).toEqual(new Date('2027-03-01'));
    const cleared = await partnerships.update(
      ws.tenantId,
      partner.id,
      { version: 1, ownerId: null, objective: null, nextReviewAt: null },
      ws.owner.id,
    );
    expect(cleared).toMatchObject({ ownerId: null, objective: null, nextReviewAt: null });

    const initiative = await initiatives.create(
      ws.tenantId,
      {
        partnershipId: created.id,
        objective: 'Grow',
        ownerId: ws.manager.id,
        targetDate: '2027-03-01',
        successMeasure: { type: 'KPI' },
      },
      ws.owner.id,
    );
    expect(
      await initiatives.update(
        ws.tenantId,
        initiative.id,
        { version: 1, ownerId: null, targetDate: null, successMeasure: null },
        ws.owner.id,
      ),
    ).toMatchObject({ ownerId: null, targetDate: null, successMeasure: null });
  });
});
