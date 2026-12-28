import { maxLength } from 'class-validator';
import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import {
  Prisma,
  prisma,
  type ImportBatch,
  type ImportRowDisposition,
  type Partnership,
} from '@revn/db';
import { parseCsv } from './imports.csv';
import {
  ALLOWED_IMPORT_MIME_TYPES,
  MAX_IMPORT_ROWS,
  type ImportFieldMapping,
  type ImportTargetField,
} from './imports.constants';
import { recordAuditEvent } from '../../audit-operations/audit.service';
import { toReimportableCsv } from '../../../common/csv';
import { normalizeDomain } from '../../../common/domain';
import { withReason, type ReasonParams } from '../../../common/reason';
import { FIELD_LIMITS } from '../field-limits';
import { findTakenName, partnerNameKey } from '../partners/partner-name';
import { normalizeDomains } from '../partners/partners.service';

interface UploadedFile {
  filename: string;
  mimetype: string;
  buffer: Buffer;
}

/** Why a row was matched, skipped or rejected: the English sentence, and its id for the web app to translate. */
interface RowReason {
  message: string;
  reason: string;
  params?: ReasonParams;
}

interface EvaluatedRow {
  id: string;
  disposition: ImportRowDisposition;
  why?: RowReason;
  matchedPartnerId?: string;
}

/** The columns that hold a row's reason. Null, not undefined: a remapped row must lose its old one. */
function reasonColumns(disposition: ImportRowDisposition, why?: RowReason) {
  const rejected = disposition === 'REJECT';
  return {
    matchReason: rejected ? null : (why?.message ?? null),
    rejectReason: rejected ? (why?.message ?? null) : null,
    reasonCode: why?.reason ?? null,
    reasonParams: why?.params ?? Prisma.DbNull,
  };
}

function extractDomains(raw?: string): string[] {
  return raw ? normalizeDomains(raw.split(/[,;]/)) : [];
}

const FIELD_LABELS: Record<keyof typeof FIELD_LIMITS, string> = {
  legalName: 'legal name',
  displayName: 'display name',
  segment: 'segment',
  motion: 'motion',
  objective: 'objective',
  cadence: 'cadence',
};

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

type RowGetter = ReturnType<typeof fieldGetter>;

/** The same required name and lengths the manual forms ask for. */
function invalidField(get: RowGetter): RowReason | undefined {
  if (!get('legalName')) {
    return withReason('portfolio.importNameMissing', 'Legal name is required.');
  }
  for (const field of Object.keys(FIELD_LIMITS) as (keyof typeof FIELD_LIMITS)[]) {
    const limit = FIELD_LIMITS[field];
    const value = get(field);
    if (value && !maxLength(value, limit)) {
      return withReason(
        'portfolio.importFieldTooLong',
        `The ${FIELD_LABELS[field]} is longer than ${limit} characters.`,
        { field, limit },
      );
    }
  }
  return undefined;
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
  memberEmails: Set<string>,
): {
  evaluated: EvaluatedRow[];
  counts: Record<ImportRowDisposition, number>;
} {
  // Partners that shared a name before names were compared loosely still
  // exist, so the exact spelling is tried first.
  const existingByExactName = new Map(existingPartners.map((p) => [p.legalName, p]));
  const existingByName = new Map(existingPartners.map((p) => [partnerNameKey(p.legalName), p]));
  const existingByDomain = new Map<string, { id: string; legalName: string }>();
  for (const partner of existingPartners) {
    for (const domain of partner.domains) {
      const normalized = normalizeDomain(domain);
      if (normalized) existingByDomain.set(normalized, partner);
    }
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
    const invalid = invalidField(get);
    let result: EvaluatedRow;

    if (invalid) {
      result = { id: row.id, disposition: 'REJECT', why: invalid };
    } else {
      const legalName = get('legalName')!;
      const key = partnerNameKey(legalName);
      const existingMatch = existingByExactName.get(legalName) ?? existingByName.get(key);
      const duplicateRowNumber = seenInBatch.get(key);
      // The row still goes in, without them, so the preview has to say so.
      const people = (['ownerEmail', 'sponsorEmail'] as const)
        .map(get)
        .filter((email) => email && !memberEmails.has(email.toLowerCase()))
        .join(', ');

      if (existingMatch) {
        result = {
          id: row.id,
          disposition: 'UPDATE',
          matchedPartnerId: existingMatch.id,
          why: people
            ? withReason(
                'portfolio.importNameMatchPeopleUnknown',
                `Same legal name as an existing partner ("${existingMatch.legalName}"). Not an active member here, so left out: ${people}.`,
                { name: existingMatch.legalName, people },
              )
            : withReason(
                'portfolio.importNameMatch',
                `Same legal name as an existing partner ("${existingMatch.legalName}").`,
                { name: existingMatch.legalName },
              ),
        };
      } else if (duplicateRowNumber !== undefined) {
        result = {
          id: row.id,
          disposition: 'SKIP',
          why: withReason(
            'portfolio.importNameInFile',
            `Row ${duplicateRowNumber} in this file has the same legal name.`,
            { row: duplicateRowNumber },
          ),
        };
      } else {
        const domainMatch = extractDomains(get('domains'))
          .map((d) => existingByDomain.get(d))
          .find((m) => m);
        // A row skipped for its domain can still be forced, so its name is
        // taken too: a later row with the same name could only fail.
        seenInBatch.set(key, row.rowNumber);
        result = domainMatch
          ? {
              id: row.id,
              disposition: 'SKIP',
              matchedPartnerId: domainMatch.id,
              why: withReason(
                'portfolio.importDomainMatch',
                `Shares a domain with an existing partner ("${domainMatch.legalName}").`,
                { name: domainMatch.legalName },
              ),
            }
          : {
              id: row.id,
              disposition: 'CREATE',
              why: people
                ? withReason(
                    'portfolio.importPeopleUnknown',
                    `Not an active member here, so left out: ${people}.`,
                    { people },
                  )
                : undefined,
            };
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
    withReason(
      'portfolio.importMappingChanged',
      'The columns were matched again while this import was starting. Review the preview, then import again.',
    ),
  );

const alreadyCommitted = () =>
  new ConflictException(
    withReason('portfolio.importCommitted', 'This file has already been imported.'),
  );

const importNotFound = () =>
  new NotFoundException(withReason('portfolio.importNotFound', 'Import not found.'));

/** A row that was fine in the preview but can no longer be applied. */
class RowRefusedError extends Error {
  constructor(readonly why: RowReason) {
    super(why.message);
  }
}

const nameTaken = (name: string): RowReason =>
  withReason(
    'portfolio.importNameTaken',
    `A partner named "${name}" was added after the preview.`,
    { name },
  );

function commitFailure(error: unknown): RowReason {
  if (error instanceof RowRefusedError) return error.why;
  return withReason(
    'portfolio.importRowFailed',
    'This row could not be saved. Download the rejected rows and import them again.',
  );
}

/** Active members only, matched by email. An unknown address leaves the field alone. */
function partnershipFields(get: RowGetter, memberIdByEmail: Map<string, string>) {
  return {
    motion: get('motion'),
    objective: get('objective'),
    cadence: get('cadence'),
    ownerId: memberIdByEmail.get(get('ownerEmail')?.toLowerCase() ?? ''),
    sponsorId: memberIdByEmail.get(get('sponsorEmail')?.toLowerCase() ?? ''),
  };
}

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
      throw importNotFound();
    }
    return batch;
  }

  private async getBatchOnly(tenantId: string, batchId: string): Promise<ImportBatch> {
    const batch = await prisma.importBatch.findFirst({ where: { id: batchId, tenantId } });
    if (!batch) {
      throw importNotFound();
    }
    return batch;
  }

  async upload(tenantId: string, file: UploadedFile, actingUserId: string) {
    if (!ALLOWED_IMPORT_MIME_TYPES.includes(file.mimetype)) {
      throw new UnsupportedMediaTypeException(
        withReason('portfolio.importNotCsv', 'Only CSV files are accepted.'),
      );
    }

    const { headers, rows } = parseCsv(file.buffer);
    if (rows.length > MAX_IMPORT_ROWS) {
      throw new UnprocessableEntityException(
        withReason(
          'portfolio.importTooManyRows',
          `This file has ${rows.length} rows. The limit is ${MAX_IMPORT_ROWS}. Split it and upload each part.`,
          { rows: rows.length, limit: MAX_IMPORT_ROWS },
        ),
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
      throw alreadyCommitted();
    }
    if (!mapping.legalName) {
      throw new UnprocessableEntityException(
        withReason(
          'portfolio.importNameUnmapped',
          'Choose the column that holds the legal name before continuing.',
        ),
      );
    }
    const unknownColumn = Object.values(mapping).find(
      (column) => column && !batch.columnHeaders.includes(column),
    );
    if (unknownColumn) {
      throw new UnprocessableEntityException(
        withReason(
          'portfolio.importUnknownColumn',
          `This file has no column named "${unknownColumn}".`,
          { column: unknownColumn },
        ),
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

    const members = await prisma.membership.findMany({
      where: { tenantId, status: 'ACTIVE' },
      include: { user: { select: { email: true } } },
    });
    const memberEmails = new Set(members.map((m) => m.user.email.toLowerCase()));

    const { evaluated, counts } = evaluateRows(rows, mapping, existingPartners, memberEmails);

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
          throw new ConflictException(
            withReason('portfolio.importCommitting', 'This file is already being imported.'),
          );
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
              ...reasonColumns(r.disposition, r.why),
              matchedPartnerId: r.matchedPartnerId ?? null,
              // Chosen for the reason shown at the time, which may be gone.
              forceCreate: false,
            },
          });
        }
      }, MAPPING_TRANSACTION);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new ConflictException(
          withReason(
            'portfolio.importChanged',
            'This import was changed by someone else. Refresh and try again.',
          ),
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
      throw alreadyCommitted();
    }
    const row = await prisma.importRow.findFirst({ where: { id: rowId, batchId, tenantId } });
    if (!row) {
      throw new NotFoundException(
        withReason('portfolio.importRowNotFound', 'Import row not found.'),
      );
    }
    if (row.disposition !== 'SKIP') {
      throw new UnprocessableEntityException(
        withReason('portfolio.importRowNotSkipped', 'Only a skipped row can be added anyway.'),
      );
    }
    // Skipped for repeating a name in the same file. Names are unique, so
    // adding it anyway could only fail once the first row lands.
    if (forceCreate && !row.matchedPartnerId) {
      throw new UnprocessableEntityException(
        withReason(
          'portfolio.importRepeatedName',
          'Another row in this file has the same legal name, so this one cannot be added too.',
        ),
      );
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
      throw new ConflictException(
        withReason('portfolio.importNotMapped', 'Match the columns and review the preview first.'),
      );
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
          await this.commitUpdate(
            batch,
            row.id,
            row.matchedPartnerId,
            get,
            memberIdByEmail,
            actingUserId,
          );
        } else {
          await this.commitCreate(batch, row.id, get, memberIdByEmail, actingUserId);
        }
      } catch (error) {
        if (error instanceof ConflictException) throw error;
        // FLOW-A explicitly allows partial commit — a row that validated
        // cleanly at preview time but fails here (e.g. another row in the
        // same batch just took the same legal name) doesn't fail the whole
        // batch; it's recorded as rejected instead.
        if (!(error instanceof RowRefusedError)) {
          this.logger.warn(
            `import_row_failed batch_id=${batchId} row_id=${row.id}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
        await prisma.$transaction(async (tx) => {
          await assertBatchUnchanged(tx, batch);
          await tx.importRow.updateMany({
            where: { id: row.id, committedAt: null },
            data: { disposition: 'REJECT', ...reasonColumns('REJECT', commitFailure(error)) },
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

  /** Writes only what the file supplied: an unmapped column or an empty cell leaves the record's own value alone. */
  private async commitUpdate(
    batch: ImportBatch,
    rowId: string,
    partnerId: string,
    get: RowGetter,
    memberIdByEmail: Map<string, string>,
    actingUserId: string,
  ): Promise<void> {
    const { tenantId } = batch;
    const domains = extractDomains(get('domains'));
    const fields = partnershipFields(get, memberIdByEmail);
    const hasPartnershipFields = Object.values(fields).some((value) => value !== undefined);

    const change = await prisma.$transaction(async (tx) => {
      if (!(await claimRow(tx, rowId, batch))) return null;
      // Also holds off a partnership being started for this partner right now,
      // so the lookup below settles whether there is one.
      await tx.$queryRaw`SELECT 1 FROM "partners" WHERE "id" = ${partnerId} AND "tenantId" = ${tenantId} FOR UPDATE`;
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
      const partnership = hasPartnershipFields
        ? await this.fillPartnership(tx, tenantId, partnerId, fields, actingUserId)
        : null;
      await tx.importRow.update({
        where: { id: rowId },
        data: { committedPartnerId: partnerId, committedPartnershipId: partnership?.after.id },
      });
      return { partner: { before, after }, partnership };
    });
    if (!change) return;
    await recordAuditEvent(tenantId, {
      actorId: actingUserId,
      action: 'partner_updated',
      objectType: 'Partner',
      objectId: partnerId,
      ...change.partner,
    });
    if (!change.partnership) return;
    const { before, after } = change.partnership;
    if (before) {
      await recordAuditEvent(tenantId, {
        actorId: actingUserId,
        action: 'partnership_updated',
        objectType: 'Partnership',
        objectId: after.id,
        before,
        after,
      });
    } else {
      await this.recordPartnershipCreated(after, actingUserId);
    }
  }

  /** Never touches the stage: moving a partnership on stays a manual, checked step. */
  private async fillPartnership(
    tx: Prisma.TransactionClient,
    tenantId: string,
    partnerId: string,
    fields: ReturnType<typeof partnershipFields>,
    actingUserId: string,
  ): Promise<{ before: Partnership | null; after: Partnership }> {
    await tx.$queryRaw`SELECT 1 FROM "partnerships" WHERE "partnerId" = ${partnerId} FOR UPDATE`;
    const before = await tx.partnership.findFirst({ where: { partnerId, tenantId } });
    const after = before
      ? await tx.partnership.update({
          where: { id: before.id, tenantId },
          data: { ...fields, updatedById: actingUserId, version: { increment: 1 } },
        })
      : await tx.partnership.create({
          data: {
            tenantId,
            partnerId,
            ...fields,
            createdById: actingUserId,
            updatedById: actingUserId,
          },
        });
    return { before, after };
  }

  private async commitCreate(
    batch: ImportBatch,
    rowId: string,
    get: RowGetter,
    memberIdByEmail: Map<string, string>,
    actingUserId: string,
  ): Promise<void> {
    const { tenantId } = batch;
    const legalName = get('legalName')!;

    const partnership = await prisma.$transaction(async (tx) => {
      if (!(await claimRow(tx, rowId, batch))) return null;
      const taken = await findTakenName(tx, tenantId, legalName);
      if (taken) throw new RowRefusedError(nameTaken(taken));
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
          ...partnershipFields(get, memberIdByEmail),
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
    if (partnership) await this.recordPartnershipCreated(partnership, actingUserId);
  }

  private async recordPartnershipCreated(partnership: Partnership, actingUserId: string) {
    // PRD-required analytics event, same shape as the manual-create path.
    this.logger.log(
      `partnership_created relationship_id=${partnership.id} source=csv owner=${partnership.ownerId ?? '(none)'} motion=${partnership.motion ?? '(none)'}`,
    );
    await recordAuditEvent(partnership.tenantId, {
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

    // A corrected rejected-rows file that is rejected again already has these
    // two columns, and a file with a repeated header can't be uploaded.
    const unusedHeader = (name: string) => {
      let header = name;
      for (let n = 2; batch.columnHeaders.includes(header); n++) header = `${name} ${n}`;
      return header;
    };
    const headers = [unusedHeader('rowNumber'), unusedHeader('reason'), ...batch.columnHeaders];
    const rows = rejectedRows.map((row) => {
      const raw = (row.rawData ?? {}) as Record<string, string>;
      return [
        String(row.rowNumber),
        row.rejectReason ?? '',
        ...batch.columnHeaders.map((h) => raw[h] ?? ''),
      ];
    });

    return {
      fileName: `${batch.fileName.replace(/\.(csv|tsv|txt)$/i, '')}-rejected.csv`,
      csv: toReimportableCsv(headers, rows),
    };
  }
}
