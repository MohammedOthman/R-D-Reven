import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConflictException, UnprocessableEntityException } from '@nestjs/common';
import {
  auditActions,
  createWorkspace,
  hasTestDatabase,
  outcomes,
  prisma,
  type Workspace,
} from './helpers';
import { raceBehindLock } from './race';
import { ActionsService } from '../../src/modules/execution/actions/actions.service';
import { DecisionsService } from '../../src/modules/execution/decisions/decisions.service';
import { InitiativesService } from '../../src/modules/execution/initiatives/initiatives.service';
import { MilestonesService } from '../../src/modules/execution/milestones/milestones.service';
import { ReviewsService } from '../../src/modules/execution/reviews/reviews.service';
import { ContributionsService } from '../../src/modules/evidence-outcomes/contributions/contributions.service';
import { EvidenceService } from '../../src/modules/evidence-outcomes/evidence/evidence.service';
import { startOfToday } from '../../src/common/calendar-day';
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

// Several tests wait on locks, which takes longer on a busy machine.
vi.setConfig({ testTimeout: 20_000 });

describe.skipIf(!hasTestDatabase)(
  'Execution and evidence against Postgres',
  { timeout: 30_000 },
  () => {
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

    it('closes a review with its decisions, and lets an author withdraw one that is pending', async () => {
      const review = await newReview();
      const recorded = await decisions.createForReview(
        ws.tenantId,
        review.id,
        { rationale: 'Meet monthly', effectiveDate: '2027-01-01' },
        ws.manager.id,
      );
      const pending = await decisions.createForReview(
        ws.tenantId,
        review.id,
        { rationale: 'Invest 10k', effectiveDate: '2027-01-01', requiresApproval: true },
        ws.owner.id,
      );
      const rule = (status: 'APPROVED' | 'REJECTED') =>
        decisions.update(ws.tenantId, pending.id, { version: 1, status }, ws.owner.id);
      await expect(rule('APPROVED')).rejects.toMatchObject({ status: 403 });
      expect((await rule('REJECTED')).status).toBe('REJECTED');

      await prisma.review.update({ where: { id: review.id }, data: { stage: 'COMPLETED' } });
      await expect(
        decisions.update(
          ws.tenantId,
          recorded.id,
          { version: 1, rationale: 'Meet yearly' },
          ws.manager.id,
        ),
      ).rejects.toMatchObject({ response: { reason: 'execution.reviewClosed' } });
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

    it('closes a finished initiative, except for the actions left open', async () => {
      const initiative = await newInitiative();
      const active = await activate(initiative.id);
      const milestone = await milestones.create(
        ws.tenantId,
        initiative.id,
        { title: 'm', targetDate: '2027-01-01' },
        ws.manager.id,
      );
      const open = await actions.create(
        ws.tenantId,
        { initiativeId: initiative.id, title: 'a', assigneeUserId: ws.manager.id },
        ws.manager.id,
      );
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
      const { tenantId } = ws;
      const by = ws.manager.id;
      const refused: Record<string, () => Promise<unknown>> = {
        'field edit': () =>
          initiatives.update(
            tenantId,
            initiative.id,
            { version: done.version, health: 'HEALTHY' },
            by,
          ),
        'new milestone': () =>
          milestones.create(tenantId, initiative.id, { title: 'm', targetDate: '2027-01-01' }, by),
        'milestone completion': () =>
          milestones.update(
            tenantId,
            initiative.id,
            milestone.id,
            { version: 1, completed: true },
            by,
          ),
        'new action': () =>
          actions.create(
            tenantId,
            { initiativeId: initiative.id, title: 'a', assigneeUserId: by },
            by,
          ),
      };
      for (const [name, attempt] of Object.entries(refused)) {
        await expect(attempt(), name).rejects.toMatchObject({
          status: 422,
          response: { reason: 'execution.initiativeClosed' },
        });
      }
      expect(await prisma.initiative.findUniqueOrThrow({ where: { id: initiative.id } })).toEqual(
        done,
      );
      expect(
        await actions.update(tenantId, open.id, { version: 1, status: 'IN_PROGRESS' }, by),
      ).toMatchObject({ status: 'IN_PROGRESS' });
    });

    // Each write starts while the parent is open and waits; the parent is closed
    // before it gets its turn.
    it('refuses work that was waiting while its initiative was closed', async () => {
      const attempts: Record<string, (initiativeId: string) => Promise<unknown>> = {
        milestone: (id) =>
          milestones.create(
            ws.tenantId,
            id,
            { title: 'm', targetDate: '2027-01-01' },
            ws.manager.id,
          ),
        action: (initiativeId) =>
          actions.create(
            ws.tenantId,
            { initiativeId, title: 'a', assigneeUserId: ws.manager.id },
            ws.manager.id,
          ),
      };
      for (const [name, attempt] of Object.entries(attempts)) {
        const { id } = await newInitiative();
        const result = await raceBehindLock(
          (tx) => tx.$queryRaw`SELECT 1 FROM "initiatives" WHERE "id" = ${id} FOR UPDATE`,
          (tx) => tx.initiative.update({ where: { id }, data: { stage: 'CANCELLED' } }),
          () => attempt(id),
        );
        expect(result, name).toMatchObject({
          status: 'rejected',
          reason: { response: { reason: 'execution.initiativeClosed' } },
        });
      }
    });

    const reviewInProgress = async () => {
      const { id } = await newReview();
      return prisma.review.update({ where: { id }, data: { stage: 'IN_PROGRESS' } });
    };
    const complete = (id: string, nextReviewAt = '2999-01-01') =>
      reviews.update(
        ws.tenantId,
        id,
        { version: 1, stage: 'COMPLETED', nextReviewAt },
        ws.owner.id,
      );
    const decide = (reviewId: string, extra = {}) =>
      decisions.createForReview(
        ws.tenantId,
        reviewId,
        { rationale: 'r', effectiveDate: '2027-01-01', requiresApproval: true, ...extra },
        ws.manager.id,
      );
    const followUp = (reviewId: string) =>
      actions.create(
        ws.tenantId,
        { reviewId, title: 'a', assigneeUserId: ws.manager.id },
        ws.manager.id,
      );

    it('closes a completed review to edits, decisions and actions', async () => {
      const review = await reviewInProgress();
      const done = await complete(review.id);
      const attempts: Record<string, () => Promise<unknown>> = {
        edit: () =>
          reviews.update(
            ws.tenantId,
            review.id,
            { version: done.version, notes: 'x' },
            ws.manager.id,
          ),
        decision: () => decide(review.id),
        action: () => followUp(review.id),
      };
      for (const [name, attempt] of Object.entries(attempts)) {
        await expect(attempt(), name).rejects.toMatchObject({
          status: 422,
          response: { reason: 'execution.reviewClosed' },
        });
      }
      expect(await prisma.review.findUniqueOrThrow({ where: { id: review.id } })).toEqual(done);
    });

    it('refuses decisions and actions that were waiting while their review was completed', async () => {
      for (const attempt of [decide, followUp]) {
        const { id } = await reviewInProgress();
        const result = await raceBehindLock(
          (tx) => tx.$queryRaw`SELECT 1 FROM "reviews" WHERE "id" = ${id} FOR UPDATE`,
          (tx) => tx.review.update({ where: { id }, data: { stage: 'COMPLETED' } }),
          () => attempt(id) as Promise<unknown>,
        );
        expect(result).toMatchObject({
          status: 'rejected',
          reason: { response: { reason: 'execution.reviewClosed' } },
        });
      }
    });

    it('counts a decision recorded while completion was waiting, and undoes the completion', async () => {
      const review = await reviewInProgress();
      const result = await raceBehindLock(
        (tx) => tx.$queryRaw`SELECT 1 FROM "reviews" WHERE "id" = ${review.id} FOR UPDATE`,
        (tx) =>
          tx.decision.create({
            data: {
              ...ws.by,
              tenantId: ws.tenantId,
              partnershipId: ws.partnership.id,
              reviewId: review.id,
              rationale: 'r',
              deciderId: ws.owner.id,
              effectiveDate: new Date('2027-01-01'),
              status: 'PENDING_APPROVAL',
            },
          }),
        () => complete(review.id),
      );
      expect(result).toMatchObject({
        status: 'rejected',
        reason: {
          response: {
            reason: 'execution.reviewHasOpenItems',
            params: { pendingDecisions: 1, openActions: 0 },
          },
        },
      });
      expect(await prisma.review.findUniqueOrThrow({ where: { id: review.id } })).toEqual(review);
    });

    it('wants the next review after today, by the organization’s calendar', async () => {
      const review = await reviewInProgress();
      // UTC+14: the calendar there is a day ahead of UTC for most of the day.
      const timezone = 'Pacific/Kiritimati';
      await prisma.tenant.update({ where: { id: ws.tenantId }, data: { timezone } });
      const today = startOfToday(new Date(), timezone);
      const day = (offset: number) =>
        new Date(today.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
      for (const date of [day(-1), day(0), `${day(0)}T10:00:00Z`]) {
        await expect(complete(review.id, date), date).rejects.toMatchObject({
          response: { reason: 'execution.nextReviewNotAhead' },
        });
      }
      await complete(review.id, day(1));
      expect(
        (await prisma.partnership.findUniqueOrThrow({ where: { id: ws.partnership.id } }))
          .nextReviewAt,
      ).toEqual(new Date(day(1)));
    });

    it('bars anyone who edited a decision from approving it', async () => {
      const decision = await pendingDecision();
      expect(decision.contentEditorIds).toEqual([ws.manager.id]);
      const edited = await decisions.update(
        ws.tenantId,
        decision.id,
        { version: 1, rationale: 'Owner-written' },
        ws.owner.id,
      );
      expect(edited.contentEditorIds).toEqual([ws.manager.id, ws.owner.id]);
      const approve = (by: string) =>
        decisions.update(ws.tenantId, decision.id, { version: 2, status: 'APPROVED' }, by);
      await expect(approve(ws.owner.id)).rejects.toMatchObject({
        status: 403,
        response: { reason: 'execution.ownDecision' },
      });
      const empty = { version: 2, approvalNote: 'x' };
      await expect(
        decisions.update(ws.tenantId, decision.id, empty, ws.executive.id),
      ).rejects.toMatchObject({ status: 403 });
      await expect(
        decisions.update(ws.tenantId, decision.id, empty, ws.owner.id),
      ).rejects.toMatchObject({ response: { reason: 'execution.nothingToChange' } });
      expect(await approve(ws.executive.id)).toMatchObject({ approvedById: ws.executive.id });
    });

    it('refuses a decision about an initiative from another partnership', async () => {
      const partner = await prisma.partner.create({
        data: { ...ws.by, tenantId: ws.tenantId, legalName: 'P2', displayName: 'P2' },
      });
      const other = await prisma.partnership.create({
        data: { ...ws.by, tenantId: ws.tenantId, partnerId: partner.id },
      });
      const initiative = await newInitiative({ partnershipId: other.id });
      await expect(
        decide((await newReview()).id, { initiativeId: initiative.id }),
      ).rejects.toMatchObject({
        status: 422,
        response: { reason: 'execution.initiativeOtherPartnership' },
      });
    });

    it('numbers milestones created together one after another, and reads ties oldest first', async () => {
      const initiative = await newInitiative();
      const add = (title: string, order?: number) =>
        milestones.create(
          ws.tenantId,
          initiative.id,
          { title, targetDate: '2027-01-01', order },
          ws.manager.id,
        );
      await Promise.all(['a', 'b', 'c', 'd'].map((title) => add(title)));
      const read = async () => (await initiatives.get(ws.tenantId, initiative.id)).milestones;
      expect((await read()).map((m) => m.order)).toEqual([0, 1, 2, 3]);
      await add('tie 1', 1);
      await add('tie 2', 1);
      expect((await read()).filter((m) => m.order === 1).map((m) => m.title)).toEqual([
        expect.stringMatching(/^[a-d]$/),
        'tie 1',
        'tie 2',
      ]);
    });

    it('clears dates with null', async () => {
      const initiative = await newInitiative({ startDate: '2027-01-01', targetDate: '2027-03-01' });
      expect(
        await initiatives.update(
          ws.tenantId,
          initiative.id,
          { version: 1, startDate: null, targetDate: null },
          ws.manager.id,
        ),
      ).toMatchObject({ startDate: null, targetDate: null });
      const action = await actions.create(
        ws.tenantId,
        {
          initiativeId: initiative.id,
          title: 'a',
          assigneeUserId: ws.manager.id,
          dueDate: '2027-01-01',
        },
        ws.manager.id,
      );
      expect(
        await actions.update(ws.tenantId, action.id, { version: 1, dueDate: null }, ws.manager.id),
      ).toMatchObject({ dueDate: null });
      await expect(
        newInitiative({ startDate: '2027-03-02', targetDate: '2027-03-01' }),
      ).rejects.toMatchObject({ response: { reason: 'execution.startAfterTarget' } });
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

      const dashboard = await new DashboardService().get(tenantId, 'OWNER');
      expect(dashboard.kpis.reviewsDue).toBe(0);
      expect(dashboard.reviewsDue).toEqual([]);
      expect(dashboard.exceptions.blockedActions).toEqual([]);
      expect(dashboard.initiativesNeedingAttention.map((i) => i.objective)).toContain('late');
      // Only what the page shows: no success measure, no blocker reason.
      expect(Object.keys(dashboard.initiativesNeedingAttention[0]!).sort()).toEqual([
        'id',
        'objective',
        'stage',
      ]);

      const forReviewer = await new DashboardService().get(tenantId, 'REVIEWER');
      expect(forReviewer.kpis.openInitiatives).toBeNull();
      expect(forReviewer.initiativesNeedingAttention).toEqual([]);
      expect(forReviewer.exceptions).toMatchObject({ blockedInitiatives: [], blockedActions: [] });
    });
  },
);

describe.skipIf(!hasTestDatabase)('Clearing optional fields', { timeout: 30_000 }, () => {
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
