import { beforeEach, describe, expect, it } from 'vitest';
import { ConflictException } from '@nestjs/common';
import { auditActions, createWorkspace, hasTestDatabase, prisma, type Workspace } from './helpers';
import { ImportsService } from '../../src/modules/portfolio/imports/imports.service';

const service = new ImportsService();
const csv = (text: string) => ({
  filename: 'partners.csv',
  mimetype: 'text/csv',
  buffer: Buffer.from(text),
});

describe.skipIf(!hasTestDatabase)('CSV import against Postgres', () => {
  let ws: Workspace;
  beforeEach(async () => {
    ws = await createWorkspace();
  });

  async function staged(text: string, mapping: Record<string, string>) {
    const batch = await service.upload(ws.tenantId, csv(text), ws.owner.id);
    return service.setMapping(ws.tenantId, batch.id, { version: batch.version, mapping });
  }

  it('changes only the fields the file supplies on a matched partner, and audits the change', async () => {
    const partner = await prisma.partner.create({
      data: {
        ...ws.by,
        tenantId: ws.tenantId,
        legalName: 'Acme Ltd',
        displayName: 'Acme (preferred)',
        segment: 'Gold',
        domains: ['acme.com', 'acme.sa'],
      },
    });
    const batch = await staged('Company,Tier,Web\nACME LTD,Silver,\n', {
      legalName: 'Company',
      segment: 'Tier',
      domains: 'Web',
    });
    await service.commit(ws.tenantId, batch.id, ws.owner.id);

    expect(await prisma.partner.findUnique({ where: { id: partner.id } })).toMatchObject({
      displayName: 'Acme (preferred)',
      domains: ['acme.com', 'acme.sa'],
      segment: 'Silver',
    });
    expect(await auditActions(partner.id)).toEqual(['partner_updated']);
  });

  it('reports the true result when the same batch is committed twice at once', async () => {
    const names = Array.from({ length: 40 }, (_, i) => `Company ${i}`);
    const batch = await staged(`Company\n${names.join('\n')}\n`, { legalName: 'Company' });
    await Promise.all([
      service.commit(ws.tenantId, batch.id, ws.owner.id),
      service.commit(ws.tenantId, batch.id, ws.owner.id),
    ]);

    const result = await service.get(ws.tenantId, batch.id);
    expect(result).toMatchObject({ status: 'COMMITTED', createdCount: 40, rejectedCount: 0 });
    expect(result.rows.every((r) => r.disposition === 'CREATE' && r.committedPartnerId)).toBe(true);
    expect(await prisma.partner.count({ where: { tenantId: ws.tenantId } })).toBe(41);
    expect(await auditActions(batch.id)).toEqual(['import_batch_committed']);
  });

  it('resumes an interrupted commit without rejecting rows that already landed', async () => {
    const batch = await staged('Company\nOne\nTwo\nThree\n', { legalName: 'Company' });
    await service.commit(ws.tenantId, batch.id, ws.owner.id);
    // What a crash before the final batch update leaves behind.
    await prisma.importBatch.update({ where: { id: batch.id }, data: { status: 'MAPPED' } });

    const result = await service.commit(ws.tenantId, batch.id, ws.owner.id);
    expect(result).toMatchObject({ status: 'COMMITTED', createdCount: 3, rejectedCount: 0 });
  });

  it('leaves staged rows alone when a stale mapping is refused', async () => {
    await prisma.partner.create({
      data: { ...ws.by, tenantId: ws.tenantId, legalName: 'Existing', displayName: 'Existing' },
    });
    const batch = await staged('A,B\nFresh,Existing\n', { legalName: 'A' });
    await expect(
      service.setMapping(ws.tenantId, batch.id, {
        version: batch.version - 1,
        mapping: { legalName: 'B' },
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect((await service.get(ws.tenantId, batch.id)).rows[0]).toMatchObject({
      disposition: 'CREATE',
      matchedPartnerId: null,
    });
  });

  it('never applies one mapping while recording another', async () => {
    for (let round = 0; round < 10; round++) {
      const ws2 = await createWorkspace();
      const rows = Array.from({ length: 10 }, (_, i) => `A${i},${i % 2 ? `B${i}` : ''}`);
      const upload = await service.upload(
        ws2.tenantId,
        csv(`A,B\n${rows.join('\n')}\n`),
        ws2.owner.id,
      );
      const batch = await service.setMapping(ws2.tenantId, upload.id, {
        version: upload.version,
        mapping: { legalName: 'A' },
      });
      await Promise.allSettled([
        service.commit(ws2.tenantId, batch.id, ws2.owner.id),
        service.setMapping(ws2.tenantId, batch.id, {
          version: batch.version,
          mapping: { legalName: 'B' },
        }),
      ]);
      const after = await service.get(ws2.tenantId, batch.id);
      const column = (after.fieldMapping as { legalName: string }).legalName;
      const imported = await prisma.partner.findMany({
        where: { tenantId: ws2.tenantId, id: { not: ws2.partner.id } },
      });
      expect(imported.every((p) => p.legalName.startsWith(column))).toBe(true);
      if (after.status === 'COMMITTED') expect(after.createdCount).toBe(imported.length);
      expect(after.skippedCount).toBeGreaterThanOrEqual(0);
    }
  });

  it('clears an old reject reason when a new mapping makes the row valid', async () => {
    const first = await staged('A,B\n,Fresh\n', { legalName: 'A' });
    expect(first.rows[0]?.rejectReason).toBeTruthy();
    const second = await service.setMapping(ws.tenantId, first.id, {
      version: first.version,
      mapping: { legalName: 'B' },
    });
    expect(second.rows[0]).toMatchObject({ disposition: 'CREATE', rejectReason: null });
  });
});
