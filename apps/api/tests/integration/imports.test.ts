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

describe.skipIf(!hasTestDatabase)('CSV import against Postgres', { timeout: 30_000 }, () => {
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
  }, 20_000);

  it('says when a named owner or sponsor is not an active member', async () => {
    const batch = await staged(
      `Company,Owner\nNewco,gone@example.test\n${ws.partner.legalName},gone@example.test\nOther,\n`,
      { legalName: 'Company', ownerEmail: 'Owner' },
    );
    expect(batch.rows.map((r) => [r.disposition, r.reasonCode, r.reasonParams])).toEqual([
      ['CREATE', 'portfolio.importPeopleUnknown', { people: 'gone@example.test' }],
      [
        'UPDATE',
        'portfolio.importNameMatchPeopleUnknown',
        { name: ws.partner.legalName, people: 'gone@example.test' },
      ],
      ['CREATE', null, null],
    ]);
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

  it('forgets a forced row when the columns are matched again', async () => {
    await addPartner('Globex', { domains: ['globex.com'] });
    const file = 'A,B,Web\nSame,One,\nTwo,One,globex.com\n';
    const first = await staged(file, { legalName: 'A', domains: 'Web' });
    await service.updateRow(ws.tenantId, first.id, first.rows[1]!.id, true);
    const second = await service.setMapping(ws.tenantId, first.id, {
      version: first.version,
      mapping: { legalName: 'B' },
    });
    expect(second.rows[1]).toMatchObject({
      reasonCode: 'portfolio.importNameInFile',
      forceCreate: false,
    });
    expect(await service.commit(ws.tenantId, first.id, ws.owner.id)).toMatchObject({
      createdCount: 1,
      skippedCount: 1,
      rejectedCount: 0,
    });
  });

  const addPartner = (legalName: string, data: { domains?: string[] } = {}) =>
    prisma.partner.create({
      data: { ...ws.by, tenantId: ws.tenantId, legalName, displayName: legalName, ...data },
    });

  it('says why each row was matched, skipped or rejected, in words and by id', async () => {
    const acme = await addPartner('Acme Ltd');
    // Stored before domains were normalized.
    const globex = await addPartner('Globex', { domains: ['https://www.Globex.com/'] });
    const batch = await staged(
      [
        'Company,Web,Tier',
        'ACME  ltd,,',
        'New Co,,',
        'new co,,',
        'Globex Arabia,globex.com,',
        ',,',
        `Long Tier,,${'x'.repeat(101)}`,
      ].join('\n'),
      { legalName: 'Company', domains: 'Web', segment: 'Tier' },
    );
    expect(
      batch.rows.map((r) => [r.disposition, r.reasonCode, r.reasonParams, r.matchedPartnerId]),
    ).toEqual([
      ['UPDATE', 'portfolio.importNameMatch', { name: 'Acme Ltd' }, acme.id],
      ['CREATE', null, null, null],
      ['SKIP', 'portfolio.importNameInFile', { row: 2 }, null],
      ['SKIP', 'portfolio.importDomainMatch', { name: 'Globex' }, globex.id],
      ['REJECT', 'portfolio.importNameMissing', null, null],
      ['REJECT', 'portfolio.importFieldTooLong', { field: 'segment', limit: 100 }, null],
    ]);
    expect(batch.rows[5]).toMatchObject({
      matchReason: null,
      rejectReason: 'The segment is longer than 100 characters.',
    });
    const force = (row: number) =>
      service.updateRow(ws.tenantId, batch.id, batch.rows[row]!.id, true);
    await expect(force(2)).rejects.toMatchObject({
      response: { reason: 'portfolio.importRepeatedName' },
    });
    await force(3);
    const done = await service.commit(ws.tenantId, batch.id, ws.owner.id);
    expect(done).toMatchObject({
      createdCount: 2,
      updatedCount: 1,
      skippedCount: 1,
      rejectedCount: 2,
    });
    expect(
      await prisma.partner.findUniqueOrThrow({ where: { id: done.rows[3]!.committedPartnerId! } }),
    ).toMatchObject({ domains: ['globex.com'] });
  });

  it('rejects a row whose name was taken after the preview, however it is spelled', async () => {
    const batch = await staged('Company\nLate Co\nFine Co\n', { legalName: 'Company' });
    await addPartner('LATE  co');
    const done = await service.commit(ws.tenantId, batch.id, ws.owner.id);
    expect(done).toMatchObject({ createdCount: 1, rejectedCount: 1 });
    expect(done.rows[0]).toMatchObject({
      disposition: 'REJECT',
      reasonCode: 'portfolio.importNameTaken',
      reasonParams: { name: 'LATE  co' },
    });
  });

  it('fills partnership fields on a matched partner and leaves its stage alone', async () => {
    const existing = await prisma.partnership.update({
      where: { id: ws.partnership.id },
      data: { stage: 'QUALIFIED', ownerId: ws.owner.id, cadence: 'Monthly' },
    });
    const bare = await addPartner('No Partnership Yet');
    const untouched = await addPartner('Nothing To Fill');
    const email = async (id: string) =>
      (await prisma.user.findUniqueOrThrow({ where: { id } })).email.toUpperCase();
    const batch = await staged(
      [
        'Company,Motion,Goal,Cadence,Owner,Sponsor',
        `${ws.partner.legalName},Co-sell,,,${await email(ws.manager.id)},${await email(ws.outsider.id)}`,
        'No Partnership Yet,,Grow pipeline,,,',
        'Nothing To Fill,,,,,',
      ].join('\n'),
      {
        legalName: 'Company',
        motion: 'Motion',
        objective: 'Goal',
        cadence: 'Cadence',
        ownerEmail: 'Owner',
        sponsorEmail: 'Sponsor',
      },
    );
    const done = await service.commit(ws.tenantId, batch.id, ws.owner.id);
    expect(done).toMatchObject({ updatedCount: 3, rejectedCount: 0 });

    expect(
      await prisma.partnership.findUniqueOrThrow({ where: { id: existing.id } }),
    ).toMatchObject({
      stage: 'QUALIFIED',
      motion: 'Co-sell',
      cadence: 'Monthly',
      ownerId: ws.manager.id,
      // Not a member of this organization.
      sponsorId: null,
      version: existing.version + 1,
    });
    const [event] = await prisma.auditEvent.findMany({ where: { objectId: existing.id } });
    expect(event).toMatchObject({
      action: 'partnership_updated',
      before: { motion: null, ownerId: ws.owner.id },
      after: { motion: 'Co-sell', ownerId: ws.manager.id },
    });

    const started = await prisma.partnership.findUniqueOrThrow({ where: { partnerId: bare.id } });
    expect(started).toMatchObject({ stage: 'PROSPECT', objective: 'Grow pipeline' });
    expect(await auditActions(started.id)).toEqual(['partnership_created']);
    expect(done.rows.map((r) => r.committedPartnershipId)).toEqual([existing.id, started.id, null]);
    expect(await prisma.partnership.count({ where: { partnerId: untouched.id } })).toBe(0);
  });

  it('can upload its own rejected-rows file again and again', async () => {
    const first = await staged('Company,Tier\n,Gold\n', { legalName: 'Company' });
    const again = await staged((await service.rejectedCsv(ws.tenantId, first.id)).csv, {
      legalName: 'Company',
    });
    expect(again.columnHeaders).toEqual(['rowNumber', 'reason', 'Company', 'Tier']);
    const third = await staged((await service.rejectedCsv(ws.tenantId, again.id)).csv, {
      legalName: 'Company',
    });
    expect(third.columnHeaders).toEqual([
      'rowNumber 2',
      'reason 2',
      'rowNumber',
      'reason',
      'Company',
      'Tier',
    ]);
  });
});
