import { beforeEach, describe, expect, it } from 'vitest';
import { UnprocessableEntityException } from '@nestjs/common';
import { createWorkspace, hasTestDatabase, outcomes, prisma, type Workspace } from './helpers';
import { AgreementsService } from '../../src/modules/commercial-governance/agreements/agreements.service';
import { CommercialRulesService } from '../../src/modules/commercial-governance/commercial-rules/commercial-rules.service';

const agreements = new AgreementsService();
const rules = new CommercialRulesService();
const definition = {
  combinator: 'AND',
  conditions: [{ field: 'amount', operator: 'gt', value: 1000 }],
};

describe.skipIf(!hasTestDatabase)('Agreements and commercial rules against Postgres', () => {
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
  const draft = (agreementId: string, from = '2027-01-01', to: string | undefined = '2027-12-31') =>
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
    await expect(approve(agreement.id, version.id, { terms: '90% share' })).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
    expect(await prisma.agreementVersion.findUnique({ where: { id: version.id } })).toMatchObject({
      approvalStatus: 'DRAFT',
      terms: '10% share',
    });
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
    for (let round = 0; round < 5; round++) {
      const agreement = await agreementInReview();
      const version = await draft(agreement.id);
      const terminate = agreements.update(
        ws.tenantId,
        agreement.id,
        { version: agreement.version, status: 'TERMINATED' },
        ws.manager.id,
      );
      const { fulfilled } = outcomes(
        await Promise.allSettled([approve(agreement.id, version.id), terminate]),
      );
      expect(fulfilled).toBe(1);
    }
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
});
