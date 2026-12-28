import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma, prisma } from '@revn/db';
import { normalizeDomain } from '../../../common/domain';
import { withReason } from '../../../common/reason';
import { recordAuditEvent } from '../../audit-operations/audit.service';

export interface CreateAccountInput {
  name: string;
  domain?: string;
  headcount?: number;
  hqCity?: string;
  hqCountry?: string;
  parentName?: string;
  technologies?: string[];
  keywords?: string[];
  industryCodes?: string[];
  lists?: string[];
}

/** A field left out stays as it is. Null clears it. */
export interface UpdateAccountInput {
  version: number;
  name?: string;
  domain?: string | null;
  headcount?: number | null;
  hqCity?: string | null;
  hqCountry?: string | null;
  parentName?: string | null;
  technologies?: string[] | null;
  keywords?: string[] | null;
  industryCodes?: string[] | null;
  lists?: string[] | null;
  status?: 'ACTIVE' | 'ARCHIVED';
}

/**
 * The most companies one map holds. Measured at this size: about a second to
 * draw, in slices of under 50 ms, and still workable in a browser. Refusing the
 * next company with a reason is kinder than a map that no longer opens.
 */
export const MAX_COMPANIES_ON_MAP = 2000;

const text = (value: string | null | undefined) =>
  value === undefined ? undefined : value?.trim() || null;
const list = (value: string[] | null | undefined) =>
  value === undefined ? undefined : (value ?? []);

/**
 * Account is the ecosystem's source-of-truth company record. The derived
 * similarity graph lives in `intelligence/ecosystem-graph`; this service only
 * owns the tenant's data. A company that is new, edited or restored is newer
 * than any connection stored for it, which is how the graph knows to compare
 * it again on its next read, so this module never needs to call into the read
 * model.
 */
@Injectable()
export class AccountsService {
  async create(tenantId: string, input: CreateAccountInput, actingUserId: string) {
    await this.assertRoomOnMap(tenantId);
    const normalizedDomain = normalizeDomain(input.domain);
    const account = await prisma.account
      .create({
        data: {
          tenantId,
          name: input.name.trim(),
          normalizedDomain,
          domains: normalizedDomain ? [normalizedDomain] : [],
          headcount: input.headcount ?? null,
          hqCity: text(input.hqCity) ?? null,
          hqCountry: text(input.hqCountry) ?? null,
          parentName: text(input.parentName) ?? null,
          technologies: input.technologies ?? [],
          keywords: input.keywords ?? [],
          industryCodes: input.industryCodes ?? [],
          lists: input.lists ?? [],
          source: 'MANUAL',
          status: 'ACTIVE',
          createdById: actingUserId,
          updatedById: actingUserId,
        },
      })
      .catch((error: unknown) => {
        // The unique index decides, not a look beforehand: two people can add
        // the same company at the same moment.
        if (isCode(error, 'P2002')) throw domainTaken(normalizedDomain!);
        throw error;
      });

    await recordAuditEvent(tenantId, {
      actorId: actingUserId,
      action: 'account_created',
      objectType: 'Account',
      objectId: account.id,
      after: account,
    });

    return account;
  }

  listArchived(tenantId: string) {
    return prisma.account.findMany({
      where: { tenantId, status: 'ARCHIVED' },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: { id: true, name: true, domains: true, version: true, updatedAt: true },
    });
  }

  /**
   * Edits a company, archives it, or restores it. Archiving frees the domain
   * for another record but keeps it on this one, so restoring can take it back.
   */
  async update(
    tenantId: string,
    accountId: string,
    input: UpdateAccountInput,
    actingUserId: string,
  ) {
    const current = await prisma.account.findFirst({ where: { id: accountId, tenantId } });
    if (!current) {
      throw new NotFoundException(
        withReason('ecosystem.accountNotFound', 'This company was not found.'),
      );
    }

    // Checked here for a true `before`, and again in the write for safety.
    if (current.version !== input.version) throw changedByOther();

    const status = input.status ?? current.status;
    const { version, domain, ...fields } = input;
    const edited = Object.entries({ ...fields, domain }).some(
      ([key, value]) => key !== 'status' && value !== undefined,
    );
    if (edited && status === 'ARCHIVED') {
      throw new UnprocessableEntityException(
        withReason('ecosystem.accountArchived', 'Restore this company before you edit it.'),
      );
    }
    const restoring = current.status === 'ARCHIVED' && status === 'ACTIVE';
    if (restoring) await this.assertRoomOnMap(tenantId);

    const domains =
      domain === undefined ? current.domains : [normalizeDomain(domain)].filter((d) => d !== null);
    const normalizedDomain = status === 'ACTIVE' ? (domains[0] ?? null) : null;

    const account = await prisma.account
      .update({
        // The version in the WHERE and its increment are one statement, so
        // there is no gap for another edit to slip into.
        where: { id: accountId, tenantId, version },
        data: {
          name: input.name?.trim(),
          domains,
          normalizedDomain,
          headcount: input.headcount,
          hqCity: text(input.hqCity),
          hqCountry: text(input.hqCountry),
          parentName: text(input.parentName),
          technologies: list(input.technologies),
          keywords: list(input.keywords),
          industryCodes: list(input.industryCodes),
          lists: list(input.lists),
          status,
          updatedById: actingUserId,
          version: { increment: 1 },
        },
      })
      .catch((error: unknown) => {
        if (isCode(error, 'P2025')) throw changedByOther();
        if (isCode(error, 'P2002')) {
          throw restoring ? restoreDomainTaken(normalizedDomain!) : domainTaken(normalizedDomain!);
        }
        throw error;
      });

    await recordAuditEvent(tenantId, {
      actorId: actingUserId,
      action:
        status === current.status
          ? 'account_updated'
          : restoring
            ? 'account_restored'
            : 'account_archived',
      objectType: 'Account',
      objectId: accountId,
      before: current,
      after: account,
    });

    return account;
  }

  private async assertRoomOnMap(tenantId: string) {
    const onMap = await prisma.account.count({ where: { tenantId, status: 'ACTIVE' } });
    if (onMap >= MAX_COMPANIES_ON_MAP) {
      throw new UnprocessableEntityException(
        withReason(
          'ecosystem.mapFull',
          `The map holds up to ${MAX_COMPANIES_ON_MAP} companies. Archive one you no longer follow, then try again.`,
          { limit: MAX_COMPANIES_ON_MAP },
        ),
      );
    }
  }
}

const isCode = (error: unknown, code: string) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;

const changedByOther = () =>
  new ConflictException(
    withReason(
      'ecosystem.accountChanged',
      'Someone else changed this company. Refresh and try again.',
    ),
  );

const domainTaken = (domain: string) =>
  new ConflictException(
    withReason('ecosystem.domainTaken', `Another company on the map already uses ${domain}.`, {
      domain,
    }),
  );

const restoreDomainTaken = (domain: string) =>
  new ConflictException(
    withReason(
      'ecosystem.restoreDomainTaken',
      `Another company now uses ${domain}. Remove it there first, then restore this one.`,
      { domain },
    ),
  );
