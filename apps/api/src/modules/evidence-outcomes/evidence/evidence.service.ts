import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma, prisma, type Evidence } from '@revn/db';
import { withReason } from '../../../common/reason';
import { ALLOWED_EVIDENCE_MIME_TYPES } from '../evidence-outcomes.constants';
import { touchOutcomesForProof } from '../outcome-proof';
import { recordAuditEvent } from '../../audit-operations/audit.service';

export interface CreateEvidenceInput {
  contributionId?: string;
  outcomeId?: string;
  source: string;
  observedAt: string;
  classification?: 'INTERNAL' | 'SHAREABLE';
}

export interface ReplaceEvidenceInput {
  source: string;
  observedAt: string;
  classification?: 'INTERNAL' | 'SHAREABLE';
}

export interface UploadedFile {
  filename: string;
  mimetype: string;
  buffer: Buffer;
}

@Injectable()
export class EvidenceService {
  /** Every outcome this evidence supports: directly, or through its contribution. */
  private async supportedOutcomes(
    tenantId: string,
    { contributionId, outcomeId }: { contributionId?: string | null; outcomeId?: string | null },
  ): Promise<(string | null | undefined)[]> {
    if (!contributionId) return [outcomeId];
    // Read without a lock: a contribution never moves to another outcome.
    const contribution = await prisma.contribution.findFirst({
      where: { id: contributionId, tenantId },
      select: { outcomeId: true },
    });
    if (!contribution) {
      throw new NotFoundException(
        withReason('evidence.contributionNotFound', 'Contribution not found.'),
      );
    }
    return [outcomeId, contribution.outcomeId];
  }

  list(
    tenantId: string,
    filters: { contributionId?: string; outcomeId?: string },
  ): Promise<Evidence[]> {
    return prisma.evidence.findMany({
      where: { tenantId, ...filters },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }

  async get(tenantId: string, evidenceId: string): Promise<Evidence> {
    const evidence = await prisma.evidence.findFirst({ where: { id: evidenceId, tenantId } });
    if (!evidence) {
      throw new NotFoundException(withReason('evidence.evidenceNotFound', 'Evidence not found.'));
    }
    return evidence;
  }

  async getFile(tenantId: string, evidenceId: string, actingUserId: string) {
    const evidence = await this.get(tenantId, evidenceId);
    if (!evidence.storageKey) {
      throw new NotFoundException(
        withReason('evidence.noFile', 'No file is attached to this evidence.'),
      );
    }
    const file = await prisma.evidenceFile.findFirst({
      where: { storageKey: evidence.storageKey, tenantId },
    });
    if (!file) {
      throw new NotFoundException(
        withReason('evidence.fileNotFound', 'The file for this evidence could not be found.'),
      );
    }
    await recordAuditEvent(tenantId, {
      actorId: actingUserId,
      action: 'evidence_file_downloaded',
      objectType: 'Evidence',
      objectId: evidence.id,
    });
    return { content: Buffer.from(file.content), fileName: evidence.fileName ?? 'evidence' };
  }

  async create(
    tenantId: string,
    input: CreateEvidenceInput,
    actingUserId: string,
  ): Promise<Evidence> {
    // EVD-02/INV-003: evidence proves a contribution's claim, or backs an
    // outcome's verification directly — at least one link is required.
    if (!input.contributionId && !input.outcomeId) {
      throw new UnprocessableEntityException(
        withReason(
          'evidence.evidenceNeedsLink',
          'Evidence needs to link to a contribution or an outcome.',
        ),
      );
    }
    const outcomeIds = await this.supportedOutcomes(tenantId, input);
    // Evidence naming both speaks for one claim. A contribution made for
    // something else would bring in proof whose author and text the outcome's
    // own rules do not watch.
    if (
      input.contributionId &&
      input.outcomeId &&
      outcomeIds.some((id) => id !== input.outcomeId)
    ) {
      throw new UnprocessableEntityException(
        withReason(
          'evidence.contributionElsewhere',
          'This contribution does not belong to this outcome. Add one to the outcome first.',
        ),
      );
    }

    const evidence = await prisma.$transaction(async (tx) => {
      await touchOutcomesForProof(tx, tenantId, outcomeIds, actingUserId);
      return tx.evidence.create({
        data: {
          tenantId,
          contributionId: input.contributionId,
          outcomeId: input.outcomeId,
          source: input.source,
          observedAt: new Date(input.observedAt),
          classification: input.classification ?? 'INTERNAL',
          createdById: actingUserId,
          updatedById: actingUserId,
        },
      });
    });
    await recordAuditEvent(tenantId, {
      actorId: actingUserId,
      action: 'evidence_created',
      objectType: 'Evidence',
      objectId: evidence.id,
      after: evidence,
    });
    return evidence;
  }

  /**
   * EVD-02's "upload" path. A separate step from `create` (rather than one
   * multipart request mixing JSON fields and a file) — see docs/DECISIONS.md.
   * Only allowed once per evidence row — EVD-04 requires a *new* version
   * (via `replace`) rather than overwriting an attached file.
   */
  async attachFile(
    tenantId: string,
    evidenceId: string,
    file: UploadedFile,
    actingUserId: string,
  ): Promise<Evidence> {
    const evidence = await this.get(tenantId, evidenceId);
    if (evidence.storageKey) {
      throw new UnprocessableEntityException(
        withReason(
          'evidence.alreadyHasFile',
          'This evidence already has a file. Replace the evidence to attach a new one.',
        ),
      );
    }
    if (!ALLOWED_EVIDENCE_MIME_TYPES.includes(file.mimetype)) {
      throw new BadRequestException(
        withReason(
          'evidence.unsupportedFileType',
          'This file type is not supported. Use PDF, PNG, JPEG, Word (.docx), Excel (.xlsx), CSV or plain text.',
        ),
      );
    }

    if (file.buffer.byteLength === 0) {
      throw new BadRequestException(withReason('evidence.emptyFile', 'This file is empty.'));
    }
    const outcomeIds = await this.supportedOutcomes(tenantId, evidence);

    const checksum = createHash('sha256').update(file.buffer).digest('hex');
    const storageKey = `${evidenceId}-${Date.now()}`;

    // One transaction: the bytes and the pointer to them land together, so
    // an Evidence row never names a storageKey with no file behind it.
    // The `storageKey: null` condition is what makes "only once" true when
    // uploads race: one wins, the rest match nothing and store nothing.
    const updated = await prisma.$transaction(async (tx) => {
      await touchOutcomesForProof(tx, tenantId, outcomeIds, actingUserId);
      const { count } = await tx.evidence.updateMany({
        where: { id: evidenceId, tenantId, storageKey: null },
        data: {
          storageKey,
          fileName: file.filename,
          mimeType: file.mimetype,
          sizeBytes: file.buffer.byteLength,
          checksum,
          updatedById: actingUserId,
          version: { increment: 1 },
        },
      });
      if (count === 0) {
        throw new ConflictException(
          withReason(
            'evidence.fileAttachedFirst',
            'Another file was attached to this evidence first. Refresh and try again.',
          ),
        );
      }
      await tx.evidenceFile.create({
        data: { storageKey, tenantId, content: new Uint8Array(file.buffer) },
      });
      return tx.evidence.findUniqueOrThrow({ where: { id: evidenceId } });
    });
    await recordAuditEvent(tenantId, {
      actorId: actingUserId,
      action: 'evidence_file_uploaded',
      objectType: 'Evidence',
      objectId: updated.id,
      before: evidence,
      after: updated,
    });
    return updated;
  }

  /** EVD-04: create a new evidence version pointing back at the one it replaces — never overwrites. */
  async replace(
    tenantId: string,
    evidenceId: string,
    input: ReplaceEvidenceInput,
    actingUserId: string,
  ): Promise<Evidence> {
    const previous = await this.get(tenantId, evidenceId);
    const alreadyReplaced = () =>
      new UnprocessableEntityException(
        withReason('evidence.alreadyReplaced', 'This evidence has already been replaced.'),
      );
    const outcomeIds = await this.supportedOutcomes(tenantId, previous);

    const replacement = await prisma
      .$transaction(async (tx) => {
        await touchOutcomesForProof(tx, tenantId, outcomeIds, actingUserId);
        const existingReplacement = await tx.evidence.findUnique({
          where: { replacesEvidenceId: previous.id },
          select: { id: true },
        });
        if (existingReplacement) throw alreadyReplaced();
        return tx.evidence.create({
          data: {
            tenantId,
            contributionId: previous.contributionId,
            outcomeId: previous.outcomeId,
            source: input.source,
            observedAt: new Date(input.observedAt),
            classification: input.classification ?? previous.classification,
            replacesEvidenceId: previous.id,
            createdById: actingUserId,
            updatedById: actingUserId,
          },
        });
      })
      .catch((error: unknown) => {
        // Two replacements at once: the unique `replacesEvidenceId` decides.
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw alreadyReplaced();
        }
        throw error;
      });
    await recordAuditEvent(tenantId, {
      actorId: actingUserId,
      action: 'evidence_replaced',
      objectType: 'Evidence',
      objectId: replacement.id,
      before: previous,
      after: replacement,
    });
    return replacement;
  }
}
