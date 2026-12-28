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
import { AgreementsService } from '../../src/modules/commercial-governance/agreements/agreements.service';
import { CommercialRulesService } from '../../src/modules/commercial-governance/commercial-rules/commercial-rules.service';

const agreements = new AgreementsService();
const rules = new CommercialRulesService();
const definition = {
  combinator: 'AND',
  conditions: [{ field: 'amount', operator: 'gt', value: 1000 }],
};

describe.skipIf(!hasTestDatabase)(
  'Agreements and commercial rules against Postgres',
  { timeout: 30_000 },
  () => {
    let ws: Workspace;
    beforeEach(async () => {
      ws = await createWorkspace();
    });

    async function agreementInReview() {
      const created = await agreements.create(
        ws.tenantId,
        { partnershipId: ws.partnership.id },
        ws.manager.id,
      );
      return agreements.update(
        ws.tenantId,
        created.id,
        { version: created.version, status: 'IN_REVIEW' },
        ws.manager.id,
      );
    }
    const draft = (
      agreementId: string,
      from = '2027-01-01',
      to: string | undefined = '2027-12-31',
    ) =>
      agreements.createVersion(
        ws.tenantId,
        agreementId,
        { terms: '10% share', effectiveFrom: from, effectiveTo: to },
        ws.manager.id,
      );
    const approve = (agreementId: string, versionId: string, extra = {}) =>
      agreements.updateVersion(
        ws.tenantId,
        agreementId,
        versionId,
        { version: 1, approvalStatus: 'APPROVED', ...extra },
        ws.reviewer.id,
      );

    it('refuses an approval that also rewrites the agreement', async () => {
      const agreement = await agreementInReview();
      const version = await draft(agreement.id);
      await expect(
        approve(agreement.id, version.id, { terms: '90% share' }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(await prisma.agreementVersion.findUnique({ where: { id: version.id } })).toMatchObject(
        {
          approvalStatus: 'DRAFT',
          terms: '10% share',
        },
      );
    });

    it('bars the author even when the list of editors was never filled in', async () => {
      const agreement = await agreementInReview();
      const version = await agreements.createVersion(
        ws.tenantId,
        agreement.id,
        { effectiveFrom: '2027-01-01' },
        ws.owner.id,
      );
      await prisma.agreementVersion.update({
        where: { id: version.id },
        data: { contentEditorIds: [] },
      });
      await expect(
        agreements.updateVersion(
          ws.tenantId,
          agreement.id,
          version.id,
          { version: 1, approvalStatus: 'APPROVED' },
          ws.owner.id,
        ),
      ).rejects.toMatchObject({ response: { reason: 'commercial.ownDraft' } });
    });

    it('approves only one of two overlapping versions submitted at once', async () => {
      for (let round = 0; round < 5; round++) {
        const agreement = await agreementInReview();
        const [a, b] = [await draft(agreement.id), await draft(agreement.id)];
        const { fulfilled } = outcomes(
          await Promise.allSettled([approve(agreement.id, a.id), approve(agreement.id, b.id)]),
        );
        expect(fulfilled).toBe(1);
      }
    });

    it('never revives an agreement terminated while a version is being approved', async () => {
      const agreement = await agreementInReview();
      const version = await draft(agreement.id);
      let approval: Promise<unknown> | undefined;
      // Holding the row makes the order certain: the approval reads IN_REVIEW,
      // waits to write, and wakes up to a terminated agreement.
      await prisma.$transaction(async (tx) => {
        await tx.agreement.update({
          where: { id: agreement.id },
          data: { status: 'TERMINATED', version: { increment: 1 } },
        });
        approval = approve(agreement.id, version.id).catch((error: unknown) => error);
        await new Promise((resolve) => setTimeout(resolve, 300));
      });
      expect(await approval).toBeInstanceOf(ConflictException);
      expect((await agreements.get(ws.tenantId, agreement.id)).status).toBe('TERMINATED');
    });

    it('bumps the agreement version on approval so stale pages conflict', async () => {
      const agreement = await agreementInReview();
      await approve(agreement.id, (await draft(agreement.id)).id);
      expect((await agreements.get(ws.tenantId, agreement.id)).version).toBe(agreement.version + 1);
    });

    it('refuses an end date before the start date', async () => {
      const agreement = await agreementInReview();
      await expect(draft(agreement.id, '2027-12-31', '2027-01-01')).rejects.toBeInstanceOf(
        UnprocessableEntityException,
      );
      const version = await draft(agreement.id);
      await expect(
        agreements.updateVersion(
          ws.tenantId,
          agreement.id,
          version.id,
          { version: 1, effectiveTo: '2020-01-01' },
          ws.manager.id,
        ),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
    });

    async function ruleVersion(from = '2027-01-01', to = '2027-12-31') {
      const rule = await rules.create(
        ws.tenantId,
        { name: 'Rule', type: 'ELIGIBILITY' },
        ws.manager.id,
      );
      const create = () =>
        rules.createVersion(
          ws.tenantId,
          rule.id,
          { definition, effectiveFrom: from, effectiveTo: to },
          ws.manager.id,
        );
      return { rule, create, version: await create() };
    }
    const approveRule = (ruleId: string, versionId: string, extra = {}) =>
      rules.updateVersion(
        ws.tenantId,
        ruleId,
        versionId,
        { version: 1, approvalStatus: 'APPROVED', ...extra },
        ws.reviewer.id,
      );

    it('applies the same approval rules to commercial rules', async () => {
      const { rule, version } = await ruleVersion();
      await expect(approveRule(rule.id, version.id, { precedence: 9 })).rejects.toBeInstanceOf(
        UnprocessableEntityException,
      );
      await expect(ruleVersion('2027-12-31', '2027-01-01')).rejects.toBeInstanceOf(
        UnprocessableEntityException,
      );
      for (let round = 0; round < 5; round++) {
        const next = await ruleVersion();
        const other = await next.create();
        const { fulfilled } = outcomes(
          await Promise.allSettled([
            approveRule(next.rule.id, next.version.id),
            approveRule(next.rule.id, other.id),
          ]),
        );
        expect(fulfilled).toBe(1);
      }
    });

    it('drops test results when the definition changes and freezes them on approval', async () => {
      const { rule, version } = await ruleVersion();
      const cases = [{ input: { amount: 2000 }, expectedResult: true }];
      await rules.testVersion(ws.tenantId, rule.id, version.id, { cases }, ws.manager.id);
      const edited = await rules.updateVersion(
        ws.tenantId,
        rule.id,
        version.id,
        {
          version: 1,
          definition: {
            combinator: 'AND',
            conditions: [{ field: 'amount', operator: 'gt', value: 5 }],
          },
        },
        ws.manager.id,
      );
      expect(edited.testResults).toBeNull();

      await approveRule(rule.id, version.id, { version: edited.version });
      await expect(
        rules.testVersion(ws.tenantId, rule.id, version.id, { cases }, ws.reviewer.id),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
    });

    it('never stores test results on a version that changed or was approved meanwhile', async () => {
      const cases = [{ input: { amount: 2000 }, expectedResult: true }];
      const changes = [
        { approvalStatus: 'APPROVED' as const, version: { increment: 1 } },
        {
          definition: { ...definition, combinator: 'OR' },
          version: { increment: 1 },
        },
      ];
      for (const data of changes) {
        const { rule, version } = await ruleVersion();
        let test: Promise<unknown> | undefined;
        await prisma.$transaction(async (tx) => {
          await tx.commercialRuleVersion.update({ where: { id: version.id }, data });
          test = rules
            .testVersion(ws.tenantId, rule.id, version.id, { cases }, ws.owner.id)
            .catch((error: unknown) => error);
          await new Promise((resolve) => setTimeout(resolve, 300));
        });
        expect(await test).toBeInstanceOf(ConflictException);
        const after = await prisma.commercialRuleVersion.findUniqueOrThrow({
          where: { id: version.id },
        });
        expect(after.testResults).toBeNull();
      }
    });

    describe('who may approve', () => {
      const lastAudit = (objectId: string) =>
        prisma.auditEvent.findFirstOrThrow({ where: { objectId }, orderBy: { createdAt: 'desc' } });

      it('refuses everyone who wrote the agreement text, and lets the others approve', async () => {
        const agreement = await agreementInReview();
        const admin = await ws.member('ADMIN');
        const version = await agreements.createVersion(
          ws.tenantId,
          agreement.id,
          { terms: '10% share', effectiveFrom: '2027-01-01' },
          ws.owner.id,
        );
        expect(version.contentEditorIds).toEqual([ws.owner.id]);
        const edit = (by: string, at: number) =>
          agreements.updateVersion(
            ws.tenantId,
            agreement.id,
            version.id,
            { version: at, terms: '12% share' },
            by,
          );
        await edit(admin.id, 1);
        const edited = await edit(admin.id, 2);
        expect(edited.contentEditorIds).toEqual([ws.owner.id, admin.id]);

        const approveAs = (by: string) =>
          agreements.updateVersion(
            ws.tenantId,
            agreement.id,
            version.id,
            { version: 3, approvalStatus: 'APPROVED' },
            by,
          );
        for (const editor of [ws.owner.id, admin.id]) {
          await expect(approveAs(editor)).rejects.toMatchObject({
            status: 403,
            response: { reason: 'commercial.ownDraft' },
          });
        }
        expect((await approveAs(ws.reviewer.id)).approvalStatus).toBe('APPROVED');
        expect((await lastAudit(version.id)).after).not.toHaveProperty('soleApprover');
      });

      it('does not count running a test as writing the rule', async () => {
        const { rule, version } = await ruleVersion();
        const cases = [{ input: { amount: 2000 }, expectedResult: true }];
        await rules.testVersion(ws.tenantId, rule.id, version.id, { cases }, ws.reviewer.id);
        const approved = await approveRule(rule.id, version.id);
        expect(approved).toMatchObject({
          approvalStatus: 'APPROVED',
          contentEditorIds: [ws.manager.id],
        });
      });

      it('lets the only possible approver sign off their own draft, and records that', async () => {
        const agreement = await agreementInReview();
        const rule = await rules.create(
          ws.tenantId,
          { name: 'Rule', type: 'ELIGIBILITY' },
          ws.owner.id,
        );
        const window = { effectiveFrom: '2027-01-01' };
        const version = await agreements.createVersion(
          ws.tenantId,
          agreement.id,
          window,
          ws.owner.id,
        );
        const ruleDraft = await rules.createVersion(
          ws.tenantId,
          rule.id,
          { ...window, definition },
          ws.owner.id,
        );
        const approval = { version: 1, approvalStatus: 'APPROVED' as const };
        const approveBoth = () =>
          Promise.allSettled([
            agreements.updateVersion(ws.tenantId, agreement.id, version.id, approval, ws.owner.id),
            rules.updateVersion(ws.tenantId, rule.id, ruleDraft.id, approval, ws.owner.id),
          ]);

        expect(outcomes(await approveBoth()).fulfilled).toBe(0);
        // The reviewer still belongs to the organization but can no longer sign in.
        await prisma.user.update({ where: { id: ws.reviewer.id }, data: { status: 'DISABLED' } });
        expect(outcomes(await approveBoth()).fulfilled).toBe(2);
        for (const id of [version.id, ruleDraft.id]) {
          expect((await lastAudit(id)).after).toMatchObject({ soleApprover: true });
        }
      });
    });

    it('closes an open-ended version the day before the one that follows it', async () => {
      const agreement = await agreementInReview();
      const open = (from: string) =>
        agreements.createVersion(ws.tenantId, agreement.id, { effectiveFrom: from }, ws.manager.id);
      const first = await open('2027-01-01');
      await approve(agreement.id, first.id);
      const second = await open('2028-01-01');
      await approve(agreement.id, second.id);

      const { versions, status } = await agreements.get(ws.tenantId, agreement.id);
      expect(status).toBe('AMENDED');
      expect(versions.map((v) => [v.versionNumber, v.effectiveTo])).toEqual([
        [2, null],
        [1, new Date('2027-12-31')],
      ]);
      expect(await auditActions(first.id)).toEqual([
        'agreement_version_created',
        'agreement_version_approved',
        'agreement_version_closed',
      ]);

      // Starting before the open-ended one is still an overlap, and changes nothing.
      const earlier = await open('2026-06-01');
      await expect(approve(agreement.id, earlier.id)).rejects.toMatchObject({
        response: { reason: 'commercial.datesOverlap' },
      });
      expect((await agreements.get(ws.tenantId, agreement.id)).versions[1]?.effectiveTo).toBeNull();
    });

    it('closes an open-ended rule version the same way', async () => {
      const rule = await rules.create(
        ws.tenantId,
        { name: 'Rule', type: 'ELIGIBILITY' },
        ws.manager.id,
      );
      const open = (from: string) =>
        rules.createVersion(
          ws.tenantId,
          rule.id,
          { definition, effectiveFrom: from },
          ws.manager.id,
        );
      const first = await open('2027-01-01');
      await approveRule(rule.id, first.id);
      await approveRule(rule.id, (await open('2027-07-01')).id);
      expect(
        await prisma.commercialRuleVersion.findUniqueOrThrow({ where: { id: first.id } }),
      ).toMatchObject({ effectiveTo: new Date('2027-06-30'), version: 3 });
      expect(await auditActions(first.id)).toContain('commercial_rule_version_closed');
    });

    it('numbers simultaneous drafts 1, 2, 3', async () => {
      const agreement = await agreementInReview();
      const rule = await rules.create(
        ws.tenantId,
        { name: 'Rule', type: 'ELIGIBILITY' },
        ws.manager.id,
      );
      let drafts: Promise<{ versionNumber: number }[]>[] = [];
      // Holding both parents makes all of them arrive before any can be numbered.
      await prisma.$transaction(async (tx) => {
        await tx.agreement.update({ where: { id: agreement.id }, data: { sourceRef: 'held' } });
        await tx.commercialRule.update({ where: { id: rule.id }, data: { name: 'held' } });
        const three = <T>(run: () => Promise<T>) => Promise.all([run(), run(), run()]);
        drafts = [
          three(() => draft(agreement.id)),
          three(() =>
            rules.createVersion(
              ws.tenantId,
              rule.id,
              { definition, effectiveFrom: '2027-01-01' },
              ws.manager.id,
            ),
          ),
        ];
        await new Promise((resolve) => setTimeout(resolve, 300));
      });
      for (const created of await Promise.all(drafts)) {
        expect(created.map((v) => v.versionNumber).sort()).toEqual([1, 2, 3]);
      }
    });

    it('links a version only to an initiative of its own partnership, and says which', async () => {
      const agreement = await agreementInReview();
      const initiativeOf = (partnershipId: string) =>
        prisma.initiative.create({
          data: { ...ws.by, tenantId: ws.tenantId, partnershipId, objective: 'Launch bundle' },
        });
      const otherPartner = await prisma.partner.create({
        data: { ...ws.by, tenantId: ws.tenantId, legalName: 'Other', displayName: 'Other' },
      });
      const otherPartnership = await prisma.partnership.create({
        data: { ...ws.by, tenantId: ws.tenantId, partnerId: otherPartner.id },
      });
      const link = (initiativeId: string) =>
        agreements.createVersion(
          ws.tenantId,
          agreement.id,
          { effectiveFrom: '2027-01-01', initiativeId },
          ws.manager.id,
        );
      await expect(link((await initiativeOf(otherPartnership.id)).id)).rejects.toMatchObject({
        status: 422,
        response: { reason: 'commercial.initiativeElsewhere' },
      });
      const own = await initiativeOf(ws.partnership.id);
      const initiative = { id: own.id, objective: 'Launch bundle' };
      expect(await link(own.id)).toMatchObject({ initiative });
      await draft(agreement.id);
      const { versions } = await agreements.get(ws.tenantId, agreement.id);
      expect(versions.map((v) => v.initiative)).toEqual([null, initiative]);
    });

    it('keeps the reason given for a status change in the audit trail', async () => {
      const agreement = await agreementInReview();
      await agreements.update(
        ws.tenantId,
        agreement.id,
        { version: 2, status: 'TERMINATED', transitionReason: ' Partner withdrew ' },
        ws.manager.id,
      );
      const events = await prisma.auditEvent.findMany({
        where: { objectId: agreement.id, action: 'agreement_status_changed' },
        orderBy: { createdAt: 'asc' },
      });
      expect(events[0]?.after).not.toHaveProperty('transitionReason');
      expect(events[1]?.after).toMatchObject({
        status: 'TERMINATED',
        transitionReason: 'Partner withdrew',
      });
    });
  },
);
