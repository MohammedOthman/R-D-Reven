import 'reflect-metadata';
import { plainToInstance, type ClassConstructor } from 'class-transformer';
import { validateSync } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { UpdateActionDto } from '../src/modules/execution/actions/dto/update-action.dto';
import { UpdateDecisionDto } from '../src/modules/execution/decisions/dto/update-decision.dto';
import { CreateInitiativeDto } from '../src/modules/execution/initiatives/dto/create-initiative.dto';
import { UpdateInitiativeDto } from '../src/modules/execution/initiatives/dto/update-initiative.dto';
import { CreateMilestoneDto } from '../src/modules/execution/milestones/dto/create-milestone.dto';
import { UpdateMilestoneDto } from '../src/modules/execution/milestones/dto/update-milestone.dto';
import { UpdateReviewDto } from '../src/modules/execution/reviews/dto/update-review.dto';
import { UpdateContributionDto } from '../src/modules/evidence-outcomes/contributions/dto/update-contribution.dto';
import { UpdateOutcomeDto } from '../src/modules/evidence-outcomes/outcomes/dto/update-outcome.dto';

const wrongFields = (dto: ClassConstructor<object>, body: object) =>
  validateSync(plainToInstance(dto, body), { whitelist: true, forbidNonWhitelisted: true }).map(
    (error) => error.property,
  );

// Each of these reached Postgres before and came back as a 500, or was saved
// as something else.
const cases: [string, ClassConstructor<object>, string[], string[]][] = [
  // [name, dto, fields null must be refused on, fields null clears]
  [
    'initiative',
    UpdateInitiativeDto,
    ['stage', 'objective', 'visibility'],
    ['successMeasure', 'health', 'ownerId', 'startDate', 'targetDate'],
  ],
  [
    'milestone',
    UpdateMilestoneDto,
    ['title', 'targetDate', 'order', 'completed'],
    ['ownerId', 'completionRule'],
  ],
  [
    'action',
    UpdateActionDto,
    ['status', 'title', 'blockerReason'],
    ['completionNote', 'milestoneId', 'assigneeUserId', 'assigneeExternalName', 'dueDate'],
  ],
  [
    'review',
    UpdateReviewDto,
    ['stage', 'scheduledFor', 'participantUserIds', 'notesClassification', 'nextReviewAt'],
    ['period', 'ownerId', 'notes'],
  ],
  [
    'decision',
    UpdateDecisionDto,
    ['status', 'rationale', 'effectiveDate'],
    ['type', 'alternatives', 'impact'],
  ],
  [
    'outcome',
    UpdateOutcomeDto,
    ['status', 'verifierId', 'type', 'claimedResult'],
    ['value', 'unit', 'period'],
  ],
  [
    'contribution',
    UpdateContributionDto,
    ['type', 'observedAt', 'narrative', 'classification'],
    [],
  ],
];

describe('Execution and evidence request bodies', () => {
  it.each(cases)('%s: null clears only what can be empty', (_name, dto, required, clearable) => {
    const nulls = (fields: string[]) => Object.fromEntries(fields.map((field) => [field, null]));
    expect(wrongFields(dto, { version: 1, ...nulls(required) }).sort()).toEqual(
      [...required].sort(),
    );
    expect(wrongFields(dto, { version: 1, ...nulls(clearable) })).toEqual([]);
    expect(wrongFields(dto, { version: 1 })).toEqual([]);
    expect(wrongFields(dto, { version: 2_147_483_648 })).toEqual(['version']);
  });

  it('refuses dates that do not exist', () => {
    const body = { partnershipId: 'f3f0a3c8-6f0f-4d57-9d3a-0f3f1c5a7b11', objective: 'o' };
    for (const targetDate of ['2026-02-31', '2026-W05', '']) {
      expect(wrongFields(CreateInitiativeDto, { ...body, targetDate })).toEqual(['targetDate']);
    }
    expect(wrongFields(CreateInitiativeDto, { ...body, targetDate: '2026-02-28' })).toEqual([]);
  });

  it('keeps an outcome value within numeric(18,4)', () => {
    const valid = (value: string) =>
      wrongFields(UpdateOutcomeDto, { version: 1, value }).length === 0;
    expect(['0', '-12.5', '.5', '99999999999999.9999'].filter((v) => !valid(v))).toEqual([]);
    expect(['', '1e5', '1,000', '100000000000000', '1.00001', 'NaN'].filter(valid)).toEqual([]);
  });

  it('bounds the position of a milestone', () => {
    const body = { title: 'm', targetDate: '2027-01-01' };
    expect(wrongFields(CreateMilestoneDto, { ...body, order: 2_147_483_647 })).toEqual(['order']);
    expect(wrongFields(CreateMilestoneDto, { ...body, order: null })).toEqual(['order']);
    expect(wrongFields(CreateMilestoneDto, { ...body, order: 3 })).toEqual([]);
  });
});
