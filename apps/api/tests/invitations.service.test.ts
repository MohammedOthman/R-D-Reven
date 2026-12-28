import { describe, expect, it, vi, beforeEach } from 'vitest';
import { ConflictException, NotFoundException } from '@nestjs/common';

const invitationFindFirst = vi.fn();
const invitationFindMany = vi.fn();
const invitationCreate = vi.fn();
const invitationUpdateMany = vi.fn();
const userFindUnique = vi.fn();
const membershipFindUnique = vi.fn();

const txClient = {
  $queryRaw: vi.fn(async () => []),
  user: { findUnique: (...args: unknown[]) => userFindUnique(...args) },
  membership: { findUnique: (...args: unknown[]) => membershipFindUnique(...args) },
  invitation: {
    findFirst: (...args: unknown[]) => invitationFindFirst(...args),
    findMany: (...args: unknown[]) => invitationFindMany(...args),
    create: (...args: unknown[]) => invitationCreate(...args),
    updateMany: (...args: unknown[]) => invitationUpdateMany(...args),
  },
};

vi.mock('@revn/db', () => ({
  prisma: {
    $transaction: (run: (tx: typeof txClient) => Promise<unknown>) => run(txClient),
    invitation: {
      findFirst: (...args: unknown[]) => invitationFindFirst(...args),
      updateMany: (...args: unknown[]) => invitationUpdateMany(...args),
    },
  },
}));

const { InvitationsService } =
  await import('../src/modules/identity-tenant/invitations/invitations.service');

function buildService(existingUser: unknown = null) {
  userFindUnique.mockResolvedValue(existingUser);
  // The inviter is an Admin; nobody else has a membership here.
  membershipFindUnique.mockImplementation(({ where }) =>
    where.tenantId_userId.userId === 'inviter-1' ? { role: 'ADMIN', status: 'ACTIVE' } : null,
  );
  const mailerService = { sendInvitationEmail: vi.fn(), isConfigured: true };
  const service = new InvitationsService(mailerService as never);
  return { service, mailerService };
}

describe('InvitationsService.create', () => {
  beforeEach(() => {
    invitationFindMany.mockReset();
    invitationCreate.mockReset();
    invitationUpdateMany.mockReset();
  });

  it('rejects inviting an email that already has an account', async () => {
    const { service } = buildService({ id: 'existing-user' });

    await expect(
      service.create('tenant-1', 'a@b.com', 'MANAGER', 'inviter-1', 'https://x/accept'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(invitationCreate).not.toHaveBeenCalled();
  });

  it('rejects a second invite while one is already pending for that email', async () => {
    const { service } = buildService(null);
    invitationFindMany.mockResolvedValue([
      { id: 'existing-invite', status: 'PENDING', expiresAt: new Date(Date.now() + 1000) },
    ]);

    await expect(
      service.create('tenant-1', 'a@b.com', 'MANAGER', 'inviter-1', 'https://x/accept'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(invitationCreate).not.toHaveBeenCalled();
  });

  it('creates the invitation and sends the email when nothing conflicts', async () => {
    const { service, mailerService } = buildService(null);
    invitationFindMany.mockResolvedValue([]);
    invitationCreate.mockResolvedValue({ id: 'new-invite' });

    await service.create('tenant-1', 'A@B.com', 'MANAGER', 'inviter-1', 'https://x/accept');

    expect(invitationCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ tenantId: 'tenant-1', email: 'a@b.com', role: 'MANAGER' }),
      }),
    );
    expect(mailerService.sendInvitationEmail).toHaveBeenCalledWith(
      'a@b.com',
      expect.stringContaining('https://x/accept?token='),
    );
  });
});

describe('InvitationsService.revoke', () => {
  beforeEach(() => {
    invitationFindFirst.mockReset();
    invitationUpdateMany.mockReset();
  });

  it('throws when the invitation does not belong to the tenant or is not pending', async () => {
    const { service } = buildService();
    invitationFindFirst.mockResolvedValue(null);
    invitationUpdateMany.mockResolvedValue({ count: 0 });

    await expect(service.revoke('tenant-1', 'invite-1', 'user-1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('marks a pending invitation revoked', async () => {
    const { service } = buildService();
    invitationFindFirst.mockResolvedValue({ id: 'invite-1', status: 'PENDING' });
    invitationUpdateMany.mockResolvedValue({ count: 1 });

    await service.revoke('tenant-1', 'invite-1', 'user-1');

    expect(invitationUpdateMany).toHaveBeenCalledWith({
      where: { id: 'invite-1', tenantId: 'tenant-1', status: 'PENDING' },
      data: { status: 'REVOKED' },
    });
  });
});
