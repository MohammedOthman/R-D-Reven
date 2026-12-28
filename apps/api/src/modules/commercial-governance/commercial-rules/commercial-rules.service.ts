import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma, prisma, type CommercialRule, type CommercialRuleVersion } from '@revn/db';
import { recordAuditEvent } from '../../audit-operations/audit.service';
import { withReason } from '../../../common/reason';
import { assertValidRange, closeOpenEnded } from '../date-range';
import {
  assertIndependentApprover,
  assertMayChangeVersion,
  versionChanged,
  withEditor,
} from '../version-approval';
import { assertValidDefinition, evaluateRule, type RuleDefinition } from './rule-engine';

export interface CreateCommercialRuleInput {
  name: string;
  type: 'ELIGIBILITY' | 'ATTRIBUTION';
}

export interface UpdateCommercialRuleInput {
  version: number;
  name?: string;
}

export interface CreateCommercialRuleVersionInput {
  definition: unknown;
  precedence?: number;
  effectiveFrom: string;
  effectiveTo?: string;
}

export interface UpdateCommercialRuleVersionInput {
  version: number;
  approvalStatus?: 'APPROVED';
  definition?: unknown;
  precedence?: number;
  effectiveFrom?: string;
  effectiveTo?: string | null;
}

export interface TestCase {
  label?: string;
  input: Record<string, unknown>;
  expectedResult: boolean;
}

export interface TestCommercialRuleVersionInput {
  cases: TestCase[];
}

const ruleNotFound = () =>
  new NotFoundException(withReason('commercial.ruleNotFound', 'Commercial rule not found.'));

const versionNotFound = () =>
  new NotFoundException(withReason('commercial.versionNotFound', 'Version not found.'));

@Injectable()
export class CommercialRulesService {
  list(tenantId: string): Promise<CommercialRule[]> {
    return prisma.commercialRule.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' } });
  }

  async get(tenantId: string, ruleId: string) {
    const rule = await prisma.commercialRule.findFirst({
      where: { id: ruleId, tenantId },
      include: { versions: { orderBy: { versionNumber: 'desc' } } },
    });
    if (!rule) {
      throw ruleNotFound();
    }
    return rule;
  }

  private async getPlain(tenantId: string, ruleId: string): Promise<CommercialRule> {
    const rule = await prisma.commercialRule.findFirst({ where: { id: ruleId, tenantId } });
    if (!rule) {
      throw ruleNotFound();
    }
    return rule;
  }

  async create(
    tenantId: string,
    input: CreateCommercialRuleInput,
    actingUserId: string,
  ): Promise<CommercialRule> {
    const rule = await prisma.commercialRule.create({
      data: {
        tenantId,
        name: input.name,
        type: input.type,
        createdById: actingUserId,
        updatedById: actingUserId,
      },
    });
    await recordAuditEvent(tenantId, {
      actorId: actingUserId,
      action: 'commercial_rule_created',
      objectType: 'CommercialRule',
      objectId: rule.id,
      after: rule,
    });
    return rule;
  }

  async update(
    tenantId: string,
    ruleId: string,
    { version, name }: UpdateCommercialRuleInput,
    actingUserId: string,
  ): Promise<CommercialRule> {
    const current = await this.getPlain(tenantId, ruleId);
    try {
      const updated = await prisma.commercialRule.update({
        where: { id: ruleId, tenantId, version },
        data: { name, updatedById: actingUserId, version: { increment: 1 } },
      });
      await recordAuditEvent(tenantId, {
        actorId: actingUserId,
        action: 'commercial_rule_updated',
        objectType: 'CommercialRule',
        objectId: updated.id,
        before: current,
        after: updated,
      });
      return updated;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new ConflictException(
          withReason(
            'commercial.ruleChanged',
            'This commercial rule was changed by someone else. Refresh and try again.',
          ),
        );
      }
      throw error;
    }
  }

  async createVersion(
    tenantId: string,
    ruleId: string,
    input: CreateCommercialRuleVersionInput,
    actingUserId: string,
  ): Promise<CommercialRuleVersion> {
    const { definition } = input;
    assertValidDefinition(definition);
    const effectiveFrom = new Date(input.effectiveFrom);
    const effectiveTo = input.effectiveTo ? new Date(input.effectiveTo) : undefined;
    assertValidRange(effectiveFrom, effectiveTo);

    const created = await prisma.$transaction(async (tx) => {
      // One drafter at a time, so each reads the number the last one took.
      await tx.$queryRaw`SELECT 1 FROM "commercial_rules" WHERE "id" = ${ruleId} AND "tenantId" = ${tenantId} FOR UPDATE`;
      const rule = await tx.commercialRule.findFirst({ where: { id: ruleId, tenantId } });
      if (!rule) {
        throw ruleNotFound();
      }
      const last = await tx.commercialRuleVersion.findFirst({
        where: { commercialRuleId: ruleId, tenantId },
        orderBy: { versionNumber: 'desc' },
        select: { versionNumber: true },
      });
      return tx.commercialRuleVersion.create({
        data: {
          tenantId,
          commercialRuleId: ruleId,
          definition: definition as unknown as Prisma.InputJsonValue,
          precedence: input.precedence ?? 0,
          effectiveFrom,
          effectiveTo,
          versionNumber: (last?.versionNumber ?? 0) + 1,
          contentEditorIds: [actingUserId],
          createdById: actingUserId,
          updatedById: actingUserId,
        },
      });
    });
    await recordAuditEvent(tenantId, {
      actorId: actingUserId,
      action: 'commercial_rule_version_created',
      objectType: 'CommercialRuleVersion',
      objectId: created.id,
      after: created,
    });
    return created;
  }

  async updateVersion(
    tenantId: string,
    ruleId: string,
    versionId: string,
    {
      version,
      approvalStatus,
      definition,
      precedence,
      effectiveFrom,
      effectiveTo,
    }: UpdateCommercialRuleVersionInput,
    actingUserId: string,
  ): Promise<CommercialRuleVersion> {
    const current = await prisma.commercialRuleVersion.findFirst({
      where: { id: versionId, commercialRuleId: ruleId, tenantId },
    });
    if (!current) {
      throw versionNotFound();
    }
    const isApproving = approvalStatus === 'APPROVED';
    const editingContent =
      definition !== undefined ||
      precedence !== undefined ||
      effectiveFrom !== undefined ||
      effectiveTo !== undefined;
    await assertMayChangeVersion(tenantId, actingUserId, current, {
      approving: isApproving,
      editing: editingContent,
    });
    // Same reasoning as AgreementsService: `current` is now the row being changed.
    if (current.version !== version) throw versionChanged();
    if (definition !== undefined) {
      assertValidDefinition(definition);
    }
    const candidateFrom = effectiveFrom ? new Date(effectiveFrom) : current.effectiveFrom;
    const candidateTo =
      effectiveTo !== undefined
        ? effectiveTo
          ? new Date(effectiveTo)
          : null
        : current.effectiveTo;
    assertValidRange(candidateFrom, candidateTo);

    const data: Prisma.CommercialRuleVersionUncheckedUpdateInput = {
      definition:
        definition !== undefined ? (definition as unknown as Prisma.InputJsonValue) : undefined,
      // Results describe the definition they ran against, not this new one.
      testResults: definition !== undefined ? Prisma.DbNull : undefined,
      precedence,
      effectiveFrom: effectiveFrom ? candidateFrom : undefined,
      effectiveTo: effectiveTo !== undefined ? candidateTo : undefined,
      contentEditorIds: editingContent ? withEditor(current, actingUserId) : undefined,
      updatedById: actingUserId,
      version: { increment: 1 },
    };

    let exception: { soleApprover?: true } = {};
    if (isApproving) {
      exception = await assertIndependentApprover(tenantId, actingUserId, current);
      data.approvalStatus = 'APPROVED';
      data.approvedById = actingUserId;
      data.approvedAt = new Date();
    }

    try {
      const { updated, closed } = await prisma.$transaction(async (tx) => {
        const closed: { before: CommercialRuleVersion; after: CommercialRuleVersion }[] = [];
        if (isApproving) {
          // Locks the rule, so simultaneous approvals take turns and the
          // second one sees the first in the overlap check.
          await tx.commercialRule.update({
            where: { id: ruleId, tenantId },
            data: { updatedById: actingUserId, version: { increment: 1 } },
          });
          const siblings = await tx.commercialRuleVersion.findMany({
            where: {
              commercialRuleId: ruleId,
              tenantId,
              approvalStatus: 'APPROVED',
              id: { not: versionId },
            },
          });
          for (const { version: before, effectiveTo: lastDay } of closeOpenEnded(
            candidateFrom,
            candidateTo,
            siblings,
          )) {
            const after = await tx.commercialRuleVersion.update({
              where: { id: before.id, tenantId },
              data: {
                effectiveTo: lastDay,
                updatedById: actingUserId,
                version: { increment: 1 },
              },
            });
            closed.push({ before, after });
          }
        }
        const updated = await tx.commercialRuleVersion.update({
          where: { id: versionId, tenantId, version },
          data,
        });
        return { updated, closed };
      });
      for (const { before, after } of closed) {
        await recordAuditEvent(tenantId, {
          actorId: actingUserId,
          action: 'commercial_rule_version_closed',
          objectType: 'CommercialRuleVersion',
          objectId: after.id,
          before,
          after,
        });
      }
      await recordAuditEvent(tenantId, {
        actorId: actingUserId,
        action: isApproving
          ? 'commercial_rule_version_approved'
          : 'commercial_rule_version_updated',
        objectType: 'CommercialRuleVersion',
        objectId: updated.id,
        before: current,
        after: { ...updated, ...exception },
      });
      return updated;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw versionChanged();
      }
      throw error;
    }
  }

  /** RULE-02: test against sample cases before approval — see docs/DECISIONS.md for why "historical events" is scoped to user-supplied samples. */
  async testVersion(
    tenantId: string,
    ruleId: string,
    versionId: string,
    input: TestCommercialRuleVersionInput,
    actingUserId: string,
  ): Promise<CommercialRuleVersion> {
    const current = await prisma.commercialRuleVersion.findFirst({
      where: { id: versionId, commercialRuleId: ruleId, tenantId },
    });
    if (!current) {
      throw versionNotFound();
    }

    if (current.approvalStatus === 'APPROVED') {
      throw new UnprocessableEntityException(
        withReason(
          'commercial.testsLocked',
          'This version is already approved. Its test results are part of the approval record.',
        ),
      );
    }

    const definition = current.definition as unknown as RuleDefinition;
    const results = input.cases.map((testCase) => {
      const { result, trace } = evaluateRule(definition, testCase.input);
      return {
        label: testCase.label,
        input: testCase.input,
        expectedResult: testCase.expectedResult,
        actualResult: result,
        passed: result === testCase.expectedResult,
        trace,
      };
    });
    const testResults = { ranAt: new Date().toISOString(), cases: results };

    const updated = await prisma.commercialRuleVersion
      .update({
        // Only onto the draft these cases were evaluated against.
        where: { id: versionId, tenantId, version: current.version, approvalStatus: 'DRAFT' },
        data: {
          testResults: testResults as unknown as Prisma.InputJsonValue,
          updatedById: actingUserId,
        },
      })
      .catch((error: unknown) => {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
          throw new ConflictException(
            withReason(
              'commercial.changedDuringTest',
              'This version was changed or approved while the test ran. Refresh and try again.',
            ),
          );
        }
        throw error;
      });
    await recordAuditEvent(tenantId, {
      actorId: actingUserId,
      action: 'commercial_rule_version_tested',
      objectType: 'CommercialRuleVersion',
      objectId: updated.id,
      after: testResults,
    });
    return updated;
  }
}
