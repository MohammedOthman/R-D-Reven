import { describe, expect, it, vi, beforeEach } from 'vitest';
import { ConflictException, NotFoundException } from '@nestjs/common';

const membershipFindFirst = vi.fn();
// Whoever makes the change is an active Owner unless a test says otherwise.
const membershipFindUnique = vi.fn(async () => ({ role: 'OWNER', status: 'ACTIVE' }));
const membershipCount = vi.fn();
const membershipUpdate = vi.fn();
const membershipFindMany = vi.fn();

const txClient = {
  $queryRaw: vi.fn(async () => []),
  membership: {
    findUnique: membershipFindUnique,
    findFirst: (...args: unknown[]) => membershipFindFirst(...args),
    count: (...args: unknown[]) => membershipCount(...args),
    update: (...args: unknown[]) => membershipUpdate(...args),
  },
};

vi.mock('@revn/db', () => ({
  prisma: {
    $transaction: (run: (tx: typeof txClient) => Promise<unknown>) => run(txClient),
    membership: {
      findMany: (...args: unknown[]) => membershipFindMany(...args),
      findFirst: (...args: unknown[]) => membershipFindFirst(...args),
      count: (...args: unknown[]) => membershipCount(...args),
      update: (...args: unknown[]) => membershipUpdate(...args),
    },
  },
}));

const { MembersService } = await import('../src/modules/identity-tenant/members/members.service');

describe('MembersService.directory', () => {
  it('returns everyone with a role and status, and nobody with a disabled account as active', async () => {
    const reviewer = { id: 'r1', name: 'Reviewer', email: 'reviewer@test.example' };
    const former = { id: 'f1', name: 'Former', email: 'former@test.example' };
    const disabled = { id: 'd1', name: 'Disabled', email: 'disabled@test.example' };
    membershipFindMany.mockResolvedValue([
      { role: 'REVIEWER', status: 'ACTIVE', user: { ...reviewer, status: 'ACTIVE' } },
      { role: 'MANAGER', status: 'REMOVED', user: { ...former, status: 'ACTIVE' } },
      { role: 'REVIEWER', status: 'ACTIVE', user: { ...disabled, status: 'DISABLED' } },
    ]);
    const result = await new MembersService().directory('tenant-1');
    expect(membershipFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantId: 'tenant-1' },
      }),
    );
    expect(result).toEqual([
      { ...reviewer, role: 'REVIEWER', status: 'ACTIVE' },
      { ...former, role: 'MANAGER', status: 'REMOVED' },
      { ...disabled, role: 'REVIEWER', status: 'SUSPENDED' },
    ]);
  });
});

describe('MembersService.update — last-active-owner invariant (ADM-03)', () => {
  beforeEach(() => {
    membershipFindFirst.mockReset();
    membershipCount.mockReset();
    membershipUpdate.mockReset();
  });

  it('throws when the target membership does not belong to the tenant', async () => {
    membershipFindFirst.mockResolvedValue(null);
    const service = new MembersService();

    await expect(
      service.update('tenant-1', 'membership-1', { role: 'ADMIN' }, 'user-1'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects demoting the sole active owner', async () => {
    membershipFindFirst.mockResolvedValue({ id: 'm1', role: 'OWNER', status: 'ACTIVE' });
    membershipCount.mockResolvedValue(0); // no other active owners

    const service = new MembersService();
    await expect(
      service.update('tenant-1', 'm1', { role: 'ADMIN' }, 'user-1'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(membershipUpdate).not.toHaveBeenCalled();
  });

  it('rejects suspending the sole active owner', async () => {
    membershipFindFirst.mockResolvedValue({ id: 'm1', role: 'OWNER', status: 'ACTIVE' });
    membershipCount.mockResolvedValue(0);

    const service = new MembersService();
    await expect(
      service.update('tenant-1', 'm1', { status: 'SUSPENDED' }, 'user-1'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('allows demoting an owner when another active owner exists', async () => {
    membershipFindFirst.mockResolvedValue({ id: 'm1', role: 'OWNER', status: 'ACTIVE' });
    membershipCount.mockResolvedValue(1); // one other active owner
    membershipUpdate.mockResolvedValue({ id: 'm1', role: 'ADMIN' });

    const service = new MembersService();
    await expect(service.update('tenant-1', 'm1', { role: 'ADMIN' }, 'user-1')).resolves.toEqual({
      id: 'm1',
      role: 'ADMIN',
    });
  });

  it('allows changing a non-owner freely without checking the owner count', async () => {
    membershipFindFirst.mockResolvedValue({ id: 'm2', role: 'MANAGER', status: 'ACTIVE' });
    membershipUpdate.mockResolvedValue({ id: 'm2', role: 'REVIEWER' });

    const service = new MembersService();
    await expect(service.update('tenant-1', 'm2', { role: 'REVIEWER' }, 'user-1')).resolves.toEqual(
      {
        id: 'm2',
        role: 'REVIEWER',
      },
    );
    expect(membershipCount).not.toHaveBeenCalled();
  });

  it('allows editing an already-suspended owner (no active ownership to lose)', async () => {
    membershipFindFirst.mockResolvedValue({ id: 'm1', role: 'OWNER', status: 'SUSPENDED' });
    membershipUpdate.mockResolvedValue({ id: 'm1', role: 'ADMIN', status: 'SUSPENDED' });

    const service = new MembersService();
    await expect(
      service.update('tenant-1', 'm1', { role: 'ADMIN' }, 'user-1'),
    ).resolves.toBeDefined();
    expect(membershipCount).not.toHaveBeenCalled();
  });
});
