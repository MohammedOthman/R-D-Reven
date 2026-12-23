import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { Prisma, prisma, type ImportBatch, type ImportRowDisposition } from '@revn/db';
import { parseCsv } from './imports.csv';
import {
  ALLOWED_IMPORT_MIME_TYPES,
  MAX_IMPORT_ROWS,
  type ImportFieldMapping,
  type ImportTargetField,
} from './imports.constants';
import { recordAuditEvent } from '../../audit-operations/audit.service';
import { toReimportableCsv } from '../../../common/csv';

interface UploadedFile {
  filename: string;
  mimetype: string;
  buffer: Buffer;
}

interface EvaluatedRow {
  id: string;
  disposition: ImportRowDisposition;
  matchReason?: string;
  rejectReason?: string;
  matchedPartnerId?: string;
}

function normalizeName(value: string): string {
  return value.trim().toLowerCase();
}

function extractDomains(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
}

function fieldGetter(rawData: unknown, mapping: ImportFieldMapping) {
  const data = (rawData ?? {}) as Record<string, string>;
  return (field: ImportTargetField): string | undefined => {
    const column = mapping[field];
    if (!column) return undefined;
    const value = data[column];
    const trimmed = typeof value === 'string' ? value.trim() : undefined;
    return trimmed || undefined;
  };
}

/**
 * PRD IMP-05: "detect exact and probable duplicates with explainable match
 * reasons." Exact = normalized legal name matches an existing partner, or an
 * earlier row already in this same file (a within-batch duplicate is just as
 * real as a cross-batch one). Probable = no name match, but a mapped domain
 * overlaps an existing partner's domains — a real, explainable signal
 * without a fuzzy-matching engine (out of scope; see docs/DECISIONS.md).
 */
function evaluateRows(
  rows: { id: string; rowNumber: number; rawData: unknown }[],
  mapping: ImportFieldMapping,
  existingPartners: { id: string; legalName: string; domains: string[] }[],
): {
  evaluated: EvaluatedRow[];
  counts: Record<ImportRowDisposition, number>;
} {
  const existingByName = new Map(existingPartners.map((p) => [normalizeName(p.legalName), p]));
  const existingByDomain = new Map<string, { id: string; legalName: string }>();
  for (const partner of existingPartners) {
    for (const domain of partner.domains) existingByDomain.set(domain.toLowerCase(), partner);
  }

  const seenInBatch = new Map<string, number>();
  const counts: Record<ImportRowDisposition, number> = {
    PENDING: 0,
    CREATE: 0,
    UPDATE: 0,
    SKIP: 0,
    REJECT: 0,
  };
  const evaluated: EvaluatedRow[] = [];

  for (const row of rows) {
    const get = fieldGetter(row.rawData, mapping);
    const legalName = get('legalName');
    const domains = extractDomains(get('domains'));

    let result: EvaluatedRow;

    if (!legalName) {
      result = { id: row.id, disposition: 'REJECT', rejectReason: 'Legal name is required.' };
    } else if (legalName.length > 200) {
      result = {
        id: row.id,
        disposition: 'REJECT',
        rejectReason: 'Legal name exceeds 200 characters.',
      };
    } else {
      const normalized = normalizeName(legalName);
      const existingMatch = existingByName.get(normalized);
      const duplicateRowNumber = seenInBatch.get(normalized);

      if (existingMatch) {
        result = {
          id: row.id,
          disposition: 'UPDATE',
          matchedPartnerId: existingMatch.id,
          matchReason: `Exact legal name match with an existing partner ("${existingMatch.legalName}").`,
        };
      } else if (duplicateRowNumber !== undefined) {
        result = {
          id: row.id,
          disposition: 'SKIP',
          matchReason: `Duplicate legal name already used by row ${duplicateRowNumber} in this file.`,
        };
      } else {
        const domainMatch = domains.map((d) => existingByDomain.get(d)).find((m) => m);
        if (domainMatch) {
          result = {
            id: row.id,
            disposition: 'SKIP',
            matchedPartnerId: domainMatch.id,
            matchReason: `Domain overlap with an existing partner ("${domainMatch.legalName}").`,
          };
        } else {
          result = { id: row.id, disposition: 'CREATE' };
          seenInBatch.set(normalized, row.rowNumber);
        }
      }
    }

    counts[result.disposition]++;
    evaluated.push(result);
  }

  return { evaluated, counts };
}

// One small write per row, up to MAX_IMPORT_ROWS. Prisma's default of 5 s is
// meant for short transactions and could cut a full-size file off.
const MAPPING_TRANSACTION = { timeout: 30_000 };

/**
 * Marks a staged row as applied. The conditional write locks the row, so a
 * second commit waits here, then finds it taken and leaves it alone.
 *
 * Sharing a lock on the batch first keeps its mapping still while the row is
 * written: a mapping change either finished before this and is refused here,
 * or waits and is refused there because a row has landed.
 */
async function claimRow(
  tx: Prisma.TransactionClient,
  rowId: string,
  batch: ImportBatch,
): Promise<boolean> {
  await assertBatchUnchanged(tx, batch);
  const { count } = await tx.importRow.updateMany({
    where: { id: rowId, committedAt: null },
    data: { committedAt: new Date() },
  });
  return count === 1;
}

async function assertBatchUnchanged(tx: Prisma.TransactionClient, batch: ImportBatch) {
  const current = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM "import_batches" WHERE "id" = ${batch.id} AND "version" = ${batch.version} FOR SHARE`;
  if (current.length === 0) throw mappingChanged();
}

const mappingChanged = () =>
  new ConflictException(
    'The mapping changed while this import was starting. Review the preview and commit again.',
  );

@Injectable()
export class ImportsService {
  private readonly logger = new Logger(ImportsService.name);

  list(tenantId: string) {
    return prisma.importBatch.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' } });
  }

  async get(tenantId: string, batchId: string) {
    const batch = await prisma.importBatch.findFirst({
      where: { id: batchId, tenantId },
      include: { rows: { orderBy: { rowNumber: 'asc' } } },
    });
    if (!batch) {
      throw new NotFoundException('Import batch not found.');
    }
    return batch;
  }

  private async getBatchOnly(tenantId: string, batchId: string): Promise<ImportBatch> {
    const batch = await prisma.importBatch.findFirst({ where: { id: batchId, tenantId } });
    if (!batch) {
      throw new NotFoundException('Import batch not found.');
    }
    return batch;
  }

  async upload(tenantId: string, file: UploadedFile, actingUserId: string) {
    if (!ALLOWED_IMPORT_MIME_TYPES.includes(file.mimetype)) {
      throw new UnsupportedMediaTypeException('Only CSV files are accepted.');
    }

    const { headers, rows } = parseCsv(file.buffer);
    if (rows.length > MAX_IMPORT_ROWS) {
      throw new UnprocessableEntityException(
        `This file has ${rows.length} rows, over the ${MAX_IMPORT_ROWS}-row limit.`,
      );
    }

    const batch = await prisma.importBatch.create({
      data: {
        tenantId,
        fileName: file.filename,
        rowCount: rows.length,
        columnHeaders: headers,
        createdById: actingUserId,
      },
    });

    await prisma.importRow.createMany({
      data: rows.map((row, index) => ({
        batchId: batch.id,
        tenantId,
        rowNumber: index + 1,
        rawData: row,
      })),
    });

    // PRD-required analytics event (§5.1's event schema).
    this.logger.log(
      `portfolio_import_started batch_id=${batch.id} source=csv row_count=${rows.length} mapping_id=(none)`,
    );

    return this.get(tenantId, batch.id);
  }

  async setMapping(
    tenantId: string,
    batchId: string,
    { version, mapping }: { version: number; mapping: ImportFieldMapping },
  ) {
    const batch = await this.getBatchOnly(tenantId, batchId);
    if (batch.status === 'COMMITTED') {
      throw new ConflictException('This import has already been committed.');
    }
    if (!mapping.legalName) {
      throw new UnprocessableEntityException(
        'Map a source column to Legal name before continuing.',
      );
    }

    const rows = await prisma.importRow.findMany({
      where: { batchId, tenantId },
      orderBy: { rowNumber: 'asc' },
      select: { id: true, rowNumber: true, rawData: true },
    });
    const existingPartners = await prisma.partner.findMany({
      where: { tenantId },
      select: { id: true, legalName: true, domains: true },
    });

    const { evaluated, counts } = evaluateRows(rows, mapping, existingPartners);

    try {
      await prisma.$transaction(async (tx) => {
        // Waits out any row a commit is writing right now. The check for
        // landed rows has to be its own statement after the lock: inside this
        // one it would still see the table as it was before the wait.
        await tx.$queryRaw`SELECT 1 FROM "import_batches" WHERE "id" = ${batchId} FOR UPDATE`;
        const landed = await tx.importRow.count({
          where: { batchId, tenantId, committedAt: { not: null } },
        });
        if (landed > 0) {
          throw new ConflictException('This import is already being committed.');
        }
        // Before the rows, so a stale version changes nothing.
        await tx.importBatch.update({
          where: { id: batchId, tenantId, version, status: { not: 'COMMITTED' } },
          data: {
            fieldMapping: mapping as Prisma.InputJsonValue,
            status: 'MAPPED',
            mappedAt: new Date(),
            createdCount: counts.CREATE,
            updatedCount: counts.UPDATE,
            skippedCount: counts.SKIP,
            rejectedCount: counts.REJECT,
            version: { increment: 1 },
          },
        });
        for (const r of evaluated) {
          await tx.importRow.update({
            where: { id: r.id },
            data: {
              disposition: r.disposition,
              // null, not undefined: a remapped row must lose its old reasons.
              matchReason: r.matchReason ?? null,
              rejectReason: r.rejectReason ?? null,
              matchedPartnerId: r.matchedPartnerId ?? null,
            },
          });
        }
      }, MAPPING_TRANSACTION);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new ConflictException(
          'This import was changed by someone else. Refresh and try again.',
        );
      }
      throw error;
    }

    return this.get(tenantId, batchId);
  }

  async updateRow(
    tenantId: string,
    batchId: string,
    rowId: string,
    forceCreate: boolean,
  ): Promise<void> {
    const batch = await this.getBatchOnly(tenantId, batchId);
    if (batch.status === 'COMMITTED') {
      throw new ConflictException('This import has already been committed.');
    }
    const row = await prisma.importRow.findFirst({ where: { id: rowId, batchId, tenantId } });
    if (!row) {
      throw new NotFoundException('Import row not found.');
    }
    if (row.disposition !== 'SKIP') {
      throw new UnprocessableEntityException('Only a skipped row can be forced.');
    }
    await prisma.importRow.update({ where: { id: rowId }, data: { forceCreate } });
  }

  async commit(tenantId: string, batchId: string, actingUserId: string) {
    const batch = await this.getBatchOnly(tenantId, batchId);

    // T-003: re-committing an already-committed batch returns the existing
    // result rather than reprocessing or erroring. The same holds for two
    // commits at once and for a retry after a crash: each row is claimed and
    // written in one transaction, so exactly one commit ever applies it, and
    // the totals are read back from the rows rather than counted in memory.
    if (batch.status === 'COMMITTED') {
      return this.get(tenantId, batchId);
    }
    if (batch.status !== 'MAPPED') {
      throw new ConflictException('Set a field mapping and review the preview before committing.');
    }

    const mapping = (batch.fieldMapping ?? {}) as ImportFieldMapping;
    const rows = await prisma.importRow.findMany({
      where: { batchId, tenantId },
      orderBy: { rowNumber: 'asc' },
    });
    const members = await prisma.membership.findMany({
      where: { tenantId, status: 'ACTIVE' },
      include: { user: { select: { id: true, email: true } } },
    });
    const memberIdByEmail = new Map(members.map((m) => [m.user.email.toLowerCase(), m.user.id]));

    for (const row of rows) {
      const willCommit =
        row.disposition === 'CREATE' ||
        row.disposition === 'UPDATE' ||
        (row.disposition === 'SKIP' && row.forceCreate);
      if (!willCommit || row.committedAt) continue;

      const get = fieldGetter(row.rawData, mapping);
      try {
        if (row.disposition === 'UPDATE' && row.matchedPartnerId) {
          await this.commitUpdate(batch, row.id, row.matchedPartnerId, get, actingUserId);
        } else {
          await this.commitCreate(batch, row.id, get, memberIdByEmail, actingUserId);
        }
      } catch (error) {
        if (error instanceof ConflictException) throw error;
        // FLOW-A explicitly allows partial commit — a row that validated
        // cleanly at preview time but fails here (e.g. another row in the
        // same batch just took the same legal name) doesn't fail the whole
        // batch; it's recorded as rejected instead.
        await prisma.$transaction(async (tx) => {
          await assertBatchUnchanged(tx, batch);
          await tx.importRow.updateMany({
            where: { id: row.id, committedAt: null },
            data: {
              disposition: 'REJECT',
              rejectReason: 'Failed during commit — likely a duplicate created since preview.',
            },
          });
        });
      }
    }

    const settled = await prisma.importRow.findMany({
      where: { batchId, tenantId },
      select: { disposition: true, committedAt: true },
    });
    const committed = settled.filter((r) => r.committedAt);
    const updated = committed.filter((r) => r.disposition === 'UPDATE').length;
    const created = committed.length - updated;
    const rejected = settled.filter((r) => r.disposition === 'REJECT').length;
    const skipped = settled.length - committed.length - rejected;

    const { count: finalized } = await prisma.importBatch.updateMany({
      where: { id: batchId, tenantId, status: 'MAPPED', version: batch.version },
      data: {
        status: 'COMMITTED',
        committedAt: new Date(),
        committedById: actingUserId,
        createdCount: created,
        updatedCount: updated,
        skippedCount: skipped,
        rejectedCount: rejected,
      },
    });
    // Zero means a simultaneous commit finished first and already reported,
    // or, when no row needed writing, that the mapping changed underneath.
    if (finalized === 1) {
      this.logger.log(
        `portfolio_import_completed batch_id=${batchId} created=${created} updated=${updated} skipped=${skipped} rejected=${rejected}`,
      );
      await recordAuditEvent(tenantId, {
        actorId: actingUserId,
        action: 'import_batch_committed',
        objectType: 'ImportBatch',
        objectId: batchId,
        after: await this.getBatchOnly(tenantId, batchId),
      });
    }

    const result = await this.get(tenantId, batchId);
    if (result.status !== 'COMMITTED') throw mappingChanged();
    return result;
  }

  /** Writes only what the file supplied: an unmapped column or an empty cell leaves the partner's own value alone. */
  private async commitUpdate(
    batch: ImportBatch,
    rowId: string,
    partnerId: string,
    get: (field: ImportTargetField) => string | undefined,
    actingUserId: string,
  ): Promise<void> {
    const { tenantId } = batch;
    const domains = extractDomains(get('domains'));
    const change = await prisma.$transaction(async (tx) => {
      if (!(await claimRow(tx, rowId, batch))) return null;
      const before = await tx.partner.findFirstOrThrow({ where: { id: partnerId, tenantId } });
      const after = await tx.partner.update({
        where: { id: partnerId, tenantId },
        data: {
          displayName: get('displayName'),
          segment: get('segment'),
          domains: domains.length > 0 ? domains : undefined,
          updatedById: actingUserId,
          version: { increment: 1 },
        },
      });
      await tx.importRow.update({ where: { id: rowId }, data: { committedPartnerId: partnerId } });
      return { before, after };
    });
    if (!change) return;
    await recordAuditEvent(tenantId, {
      actorId: actingUserId,
      action: 'partner_updated',
      objectType: 'Partner',
      objectId: partnerId,
      ...change,
    });
  }

  private async commitCreate(
    batch: ImportBatch,
    rowId: string,
    get: (field: ImportTargetField) => string | undefined,
    memberIdByEmail: Map<string, string>,
    actingUserId: string,
  ): Promise<void> {
    const { tenantId } = batch;
    const legalName = get('legalName')!;
    const motion = get('motion');
    const ownerId = memberIdByEmail.get(get('ownerEmail')?.toLowerCase() ?? '');
    const sponsorId = memberIdByEmail.get(get('sponsorEmail')?.toLowerCase() ?? '');

    const partnership = await prisma.$transaction(async (tx) => {
      if (!(await claimRow(tx, rowId, batch))) return null;
      const partner = await tx.partner.create({
        data: {
          tenantId,
          legalName,
          displayName: get('displayName') || legalName,
          segment: get('segment'),
          domains: extractDomains(get('domains')),
          createdById: actingUserId,
          updatedById: actingUserId,
        },
      });
      const created = await tx.partnership.create({
        data: {
          tenantId,
          partnerId: partner.id,
          motion,
          objective: get('objective'),
          cadence: get('cadence'),
          ownerId,
          sponsorId,
          createdById: actingUserId,
          updatedById: actingUserId,
        },
      });
      await tx.importRow.update({
        where: { id: rowId },
        data: { committedPartnerId: partner.id, committedPartnershipId: created.id },
      });
      return created;
    });
    if (!partnership) return;

    // PRD-required analytics event, same shape as the manual-create path.
    this.logger.log(
      `partnership_created relationship_id=${partnership.id} source=csv owner=${ownerId ?? '(none)'} motion=${motion ?? '(none)'}`,
    );
    await recordAuditEvent(tenantId, {
      actorId: actingUserId,
      action: 'partnership_created',
      objectType: 'Partnership',
      objectId: partnership.id,
      after: partnership,
    });
  }

  async rejectedCsv(tenantId: string, batchId: string): Promise<{ fileName: string; csv: string }> {
    const batch = await this.get(tenantId, batchId);
    const rejectedRows = batch.rows.filter((r) => r.disposition === 'REJECT');

    const headers = ['rowNumber', 'reason', ...batch.columnHeaders];
    const rows = rejectedRows.map((row) => {
      const raw = (row.rawData ?? {}) as Record<string, string>;
      return [
        String(row.rowNumber),
        row.rejectReason ?? '',
        ...batch.columnHeaders.map((h) => raw[h] ?? ''),
      ];
    });

    return {
      fileName: `${batch.fileName.replace(/\.csv$/i, '')}-rejected.csv`,
      csv: toReimportableCsv(headers, rows),
    };
  }
}
