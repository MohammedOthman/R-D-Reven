import { beforeEach, describe, expect, it } from 'vitest';
import { createWorkspace, hasTestDatabase, outcomes, prisma, type Workspace } from './helpers';
import { PartnersService } from '../../src/modules/portfolio/partners/partners.service';

const service = new PartnersService();
const duplicate = { status: 409, response: { reason: 'portfolio.duplicatePartner' } };

describe.skipIf(!hasTestDatabase)('Partner names against Postgres', { timeout: 30_000 }, () => {
  let ws: Workspace;
  beforeEach(async () => {
    ws = await createWorkspace();
  });
  const create = (legalName: string, tenantId = ws.tenantId) =>
    service.create(tenantId, { legalName }, ws.owner.id);
  const rename = (id: string, legalName: string) =>
    service.update(ws.tenantId, id, { version: 1, legalName }, ws.owner.id);

  it('treats case and extra spaces as the same name, within one organization', async () => {
    await create('Acme Trading');
    for (const variant of ['acme trading', 'ACME  Trading', 'Acme\u00a0Trading']) {
      await expect(create(variant)).rejects.toMatchObject(duplicate);
    }
    const other = await create('Globex');
    await expect(rename(other.id, 'ACME TRADING')).rejects.toMatchObject(duplicate);
    await create('Acme Trading', (await createWorkspace()).tenantId);
  });

  it('accepts only one of several spellings added or renamed to at once', async () => {
    const other = await create('Globex');
    let attempts: Promise<PromiseSettledResult<unknown>[]> | undefined;
    // All of them are waiting before any can look for the name.
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "tenants" WHERE "id" = ${ws.tenantId} FOR UPDATE`;
      attempts = Promise.allSettled([
        create('Initech'),
        create('INITECH'),
        rename(other.id, 'initech'),
      ]);
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    const { fulfilled, rejected } = outcomes(await attempts!);
    expect(fulfilled).toBe(1);
    for (const error of rejected) expect(error).toMatchObject(duplicate);
  });

  it('keeps partners that already share a name editable', async () => {
    const add = (legalName: string) =>
      prisma.partner.create({
        data: { ...ws.by, tenantId: ws.tenantId, legalName, displayName: legalName },
      });
    await add('CaseCo');
    const twin = await add('caseco');
    const updated = await service.update(
      ws.tenantId,
      twin.id,
      { version: 1, legalName: 'caseco', segment: 'Gold', domains: ['https://www.CaseCo.com/'] },
      ws.owner.id,
    );
    expect(updated).toMatchObject({ segment: 'Gold', domains: ['caseco.com'] });
    // Fixing the spelling is fine, except to the other one's exact name.
    await expect(
      service.update(ws.tenantId, twin.id, { version: 2, legalName: 'CaseCo' }, ws.owner.id),
    ).rejects.toMatchObject(duplicate);
  });
});
