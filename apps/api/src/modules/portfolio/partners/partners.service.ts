import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, prisma, type Partner } from '@revn/db';
import { normalizeDomain } from '../../../common/domain';
import { withReason } from '../../../common/reason';
import { recordAuditEvent } from '../../audit-operations/audit.service';
import { findTakenName, partnerNameKey } from './partner-name';

export interface CreatePartnerInput {
  legalName: string;
  displayName?: string;
  segment?: string;
  domains?: string[];
}

export interface UpdatePartnerInput {
  version: number;
  legalName?: string;
  displayName?: string;
  segment?: string | null;
  domains?: string[];
  status?: 'ACTIVE' | 'ARCHIVED';
}

/** Stored the way matching reads them, so `https://www.acme.com/` and `acme.com` are one domain. */
export function normalizeDomains(domains: string[]): string[] {
  const normalized = domains.map(normalizeDomain).filter((domain) => domain !== null);
  return [...new Set(normalized)];
}

const duplicatePartner = (name: string) =>
  new ConflictException(
    withReason('portfolio.duplicatePartner', `A partner named "${name}" already exists.`, { name }),
  );

const partnerChanged = () =>
  new ConflictException(
    withReason(
      'portfolio.partnerChanged',
      'This partner was changed by someone else. Refresh and try again.',
    ),
  );

@Injectable()
export class PartnersService {
  list(tenantId: string): Promise<Partner[]> {
    return prisma.partner.findMany({ where: { tenantId }, orderBy: { createdAt: 'asc' } });
  }

  async get(tenantId: string, partnerId: string): Promise<Partner> {
    const partner = await prisma.partner.findFirst({ where: { id: partnerId, tenantId } });
    if (!partner) {
      throw new NotFoundException(withReason('portfolio.partnerNotFound', 'Partner not found.'));
    }
    return partner;
  }

  async create(
    tenantId: string,
    input: CreatePartnerInput,
    actingUserId: string,
  ): Promise<Partner> {
    try {
      const partner = await prisma.$transaction(async (tx) => {
        const taken = await findTakenName(tx, tenantId, input.legalName);
        if (taken) throw duplicatePartner(taken);
        return tx.partner.create({
          data: {
            tenantId,
            legalName: input.legalName,
            displayName: input.displayName || input.legalName,
            segment: input.segment,
            domains: normalizeDomains(input.domains ?? []),
            createdById: actingUserId,
            updatedById: actingUserId,
          },
        });
      });
      await recordAuditEvent(tenantId, {
        actorId: actingUserId,
        action: 'partner_created',
        objectType: 'Partner',
        objectId: partner.id,
        after: partner,
      });
      return partner;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw duplicatePartner(input.legalName);
      }
      throw error;
    }
  }

  /**
   * PRD §4.1 optimistic concurrency: the version check and the increment
   * happen in the same `WHERE`, atomically — not a separate read-then-write,
   * which would leave a race window between the two. `get()` runs first
   * specifically so a nonexistent `partnerId` reports 404 — without it, a
   * missing row and a version mismatch would be indistinguishable (both are
   * "no row matched", Prisma's P2025), and a bad id would misleadingly
   * report 409 "someone else changed this" instead of "not found."
   */
  async update(
    tenantId: string,
    partnerId: string,
    { version, domains, ...data }: UpdatePartnerInput,
    actingUserId: string,
  ): Promise<Partner> {
    const current = await this.get(tenantId, partnerId);
    // Only a new name is checked: partners that already shared one before the
    // rule existed must stay editable. Reading `current` at the version being
    // edited is what makes the comparison safe.
    if (current.version !== version) throw partnerChanged();
    const { legalName } = data;
    const renamed =
      legalName !== undefined && partnerNameKey(legalName) !== partnerNameKey(current.legalName);

    try {
      const updated = await prisma.$transaction(async (tx) => {
        if (renamed) {
          const taken = await findTakenName(tx, tenantId, legalName);
          if (taken) throw duplicatePartner(taken);
        }
        return tx.partner.update({
          where: { id: partnerId, tenantId, version },
          data: {
            ...data,
            domains: domains && normalizeDomains(domains),
            updatedById: actingUserId,
            version: { increment: 1 },
          },
        });
      });
      await recordAuditEvent(tenantId, {
        actorId: actingUserId,
        action: 'partner_updated',
        objectType: 'Partner',
        objectId: updated.id,
        before: current,
        after: updated,
      });
      return updated;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw partnerChanged();
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw duplicatePartner(data.legalName ?? current.legalName);
      }
      throw error;
    }
  }
}
