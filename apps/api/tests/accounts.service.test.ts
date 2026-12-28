import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConflictException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  count: vi.fn(),
  audit: vi.fn(),
  PrismaError: class extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  },
}));

vi.mock('@revn/db', () => ({
  Prisma: { PrismaClientKnownRequestError: mocks.PrismaError },
  prisma: {
    account: {
      findFirst: mocks.findFirst,
      create: mocks.create,
      update: mocks.update,
      count: mocks.count,
    },
  },
}));

vi.mock('../src/modules/audit-operations/audit.service', () => ({
  recordAuditEvent: mocks.audit,
}));

import {
  AccountsService,
  MAX_COMPANIES_ON_MAP,
} from '../src/modules/portfolio/accounts/accounts.service';
import { UpdateAccountDto } from '../src/modules/portfolio/accounts/dto/update-account.dto';
import { CreateAccountDto } from '../src/modules/portfolio/accounts/dto/create-account.dto';

const reasonOf = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: { getResponse(): { reason: string } }) => error.getResponse().reason,
  );

describe('AccountsService', () => {
  const service = new AccountsService();

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.audit.mockResolvedValue(undefined);
    mocks.count.mockResolvedValue(3);
  });

  it('rejects a second account with the same normalized domain', async () => {
    mocks.create.mockRejectedValue(new mocks.PrismaError('P2002'));

    const attempt = service.create(
      'tenant-1',
      { name: 'Acme', domain: 'https://www.Acme.com/path' },
      'user-1',
    );
    await expect(attempt).rejects.toBeInstanceOf(ConflictException);
    expect(await reasonOf(attempt)).toBe('ecosystem.domainTaken');
    expect(mocks.create.mock.calls[0]![0].data.normalizedDomain).toBe('acme.com');
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it('creates a tenant-owned account with normalized identity and an audit event', async () => {
    mocks.create.mockResolvedValue({
      id: 'account-1',
      tenantId: 'tenant-1',
      name: 'Acme',
      normalizedDomain: 'acme.com',
      domains: ['acme.com'],
    });

    const account = await service.create(
      'tenant-1',
      {
        name: '  Acme  ',
        domain: 'www.acme.com/about',
        headcount: 120,
        technologies: ['Salesforce'],
        keywords: ['payments'],
      },
      'user-1',
    );

    expect(account.id).toBe('account-1');
    expect(mocks.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenantId: 'tenant-1',
        name: 'Acme',
        normalizedDomain: 'acme.com',
        domains: ['acme.com'],
        headcount: 120,
        technologies: ['Salesforce'],
        keywords: ['payments'],
        source: 'MANUAL',
        createdById: 'user-1',
        updatedById: 'user-1',
      }),
    });
    expect(mocks.audit).toHaveBeenCalledWith(
      'tenant-1',
      expect.objectContaining({
        actorId: 'user-1',
        action: 'account_created',
        objectType: 'Account',
        objectId: 'account-1',
      }),
    );
  });

  it('keeps accounts with no domain distinct', async () => {
    mocks.create.mockResolvedValue({ id: 'account-2', domains: [] });

    await service.create('tenant-1', { name: 'No Domain Co' }, 'user-1');

    expect(mocks.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ normalizedDomain: null, domains: [] }),
    });
  });

  it('refuses a company the map has no room for, and says what to do', async () => {
    mocks.count.mockResolvedValue(MAX_COMPANIES_ON_MAP);
    expect(await reasonOf(service.create('tenant-1', { name: 'One more' }, 'user-1'))).toBe(
      'ecosystem.mapFull',
    );
    mocks.findFirst.mockResolvedValue({ id: 'a', status: 'ARCHIVED', version: 1, domains: [] });
    expect(
      await reasonOf(service.update('tenant-1', 'a', { version: 1, status: 'ACTIVE' }, 'user-1')),
    ).toBe('ecosystem.mapFull');
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('changes only the fields it was given, and clears the ones sent as null', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'a',
      status: 'ACTIVE',
      version: 4,
      domains: ['acme.com'],
    });
    mocks.update.mockResolvedValue({ id: 'a' });
    await service.update(
      'tenant-1',
      'a',
      { version: 4, name: ' Acme Pay ', headcount: null, keywords: null, hqCity: '  ' },
      'user-1',
    );
    const { where, data } = mocks.update.mock.calls[0]![0];
    expect(where).toEqual({ id: 'a', tenantId: 'tenant-1', version: 4 });
    expect(data).toMatchObject({
      name: 'Acme Pay',
      headcount: null,
      keywords: [],
      hqCity: null,
      normalizedDomain: 'acme.com',
      domains: ['acme.com'],
    });
    expect(data.technologies).toBeUndefined();
    expect(data.hqCountry).toBeUndefined();
  });

  it('will not edit an archived company', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'a', status: 'ARCHIVED', version: 2, domains: [] });
    expect(
      await reasonOf(service.update('tenant-1', 'a', { version: 2, name: 'New' }, 'user-1')),
    ).toBe('ecosystem.accountArchived');
  });
});

describe('company details from outside', () => {
  const problems = (type: new () => object, body: object) =>
    validateSync(plainToInstance(type, body)).map((error) => error.property);
  const create = (body: object) => problems(CreateAccountDto, { name: 'Acme', ...body });
  const update = (body: object) => problems(UpdateAccountDto, { version: 1, ...body });

  it('are checked the same way when adding and when editing', () => {
    for (const check of [create, update]) {
      expect(check({ name: '   ' })).toEqual(['name']);
      expect(check({ headcount: 2_147_483_647 })).toEqual([]);
      expect(check({ headcount: 2_147_483_648 })).toEqual(['headcount']);
      expect(check({ headcount: -1 })).toEqual(['headcount']);
      expect(check({ headcount: 1.5 })).toEqual(['headcount']);
      expect(check({ technologies: 'AWS' })).toEqual(['technologies']);
      expect(check({ technologies: [7] })).toEqual(['technologies']);
      expect(check({ keywords: ['x'.repeat(121)] })).toEqual(['keywords']);
    }
  });

  it('may be cleared with null, except the name and the status', () => {
    expect(update({ domain: null, headcount: null, hqCity: null, lists: null })).toEqual([]);
    expect(update({ name: null })).toEqual(['name']);
    expect(update({ status: null })).toEqual(['status']);
    expect(problems(UpdateAccountDto, { name: 'No version' })).toEqual(['version']);
  });

  it('lose blank and repeated entries', () => {
    const { technologies } = plainToInstance(CreateAccountDto, {
      name: 'Acme',
      technologies: [' AWS ', 'aws', '', 'Snowflake'],
    });
    expect(technologies).toEqual(['AWS', 'Snowflake']);
  });
});
