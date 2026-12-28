import { describe, expect, it, vi, beforeEach } from 'vitest';
import { NotFoundException, UnprocessableEntityException } from '@nestjs/common';

const partnershipFindFirst = vi.fn();
const initiativeFindFirst = vi.fn();
const actionFindFirst = vi.fn();
/** The locked outcome row, or nothing when it does not exist. */
const lockOutcome = vi.fn();
const outcomeUpdate = vi.fn();
const contributionCreate = vi.fn();

const txClient = {
  $queryRaw: (...args: unknown[]) => lockOutcome(...args),
  outcome: { update: (...args: unknown[]) => outcomeUpdate(...args) },
  contribution: { create: (...args: unknown[]) => contributionCreate(...args) },
};

vi.mock('@revn/db', () => ({
  prisma: {
    $transaction: (run: (tx: typeof txClient) => Promise<unknown>) => run(txClient),
    partnership: { findFirst: (...args: unknown[]) => partnershipFindFirst(...args) },
    initiative: { findFirst: (...args: unknown[]) => initiativeFindFirst(...args) },
    action: { findFirst: (...args: unknown[]) => actionFindFirst(...args) },
  },
  Prisma: { PrismaClientKnownRequestError: class extends Error {} },
}));

const { ContributionsService } =
  await import('../src/modules/evidence-outcomes/contributions/contributions.service');

describe('ContributionsService.create — EVD-01', () => {
  beforeEach(() => {
    partnershipFindFirst.mockReset();
    initiativeFindFirst.mockReset();
    actionFindFirst.mockReset();
    lockOutcome.mockReset();
    outcomeUpdate.mockReset();
    contributionCreate.mockReset();
  });

  it('rejects a contribution with no link at all', async () => {
    const service = new ContributionsService();

    await expect(
      service.create(
        'tenant-1',
        { type: 'Meeting', observedAt: '2026-01-01', narrative: 'Discussed rollout.' },
        'user-1',
      ),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(contributionCreate).not.toHaveBeenCalled();
  });

  it('rejects when the linked outcome does not exist', async () => {
    lockOutcome.mockResolvedValue([]);
    const service = new ContributionsService();

    await expect(
      service.create(
        'tenant-1',
        {
          outcomeId: 'missing',
          type: 'Meeting',
          observedAt: '2026-01-01',
          narrative: 'Discussed rollout.',
        },
        'user-1',
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(contributionCreate).not.toHaveBeenCalled();
  });

  it('creates a contribution linked to an outcome, defaulting actor to the acting user', async () => {
    lockOutcome.mockResolvedValue([{ status: 'DRAFT', contentEditorIds: [] }]);
    contributionCreate.mockResolvedValue({ id: 'contribution-1' });
    const service = new ContributionsService();

    await service.create(
      'tenant-1',
      {
        outcomeId: 'outcome-1',
        type: 'Meeting',
        observedAt: '2026-01-01',
        narrative: 'Discussed rollout.',
      },
      'user-1',
    );

    expect(contributionCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ outcomeId: 'outcome-1', actorId: 'user-1' }),
      }),
    );
  });
});
