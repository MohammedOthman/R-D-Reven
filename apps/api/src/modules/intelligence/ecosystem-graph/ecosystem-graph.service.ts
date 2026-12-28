import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, prisma } from '@revn/db';
import { withReason } from '../../../common/reason';
import { recordAuditEvent } from '../../audit-operations/audit.service';
import { closestPairsSteps, closestToSteps, pairKey } from './coupling';
import { EXAMPLE_ACCOUNTS } from './example-data';
import { buildGraphSteps } from './graph';
import { finishGently, pause } from './steps';
import type {
  EcosystemGraph,
  EdgeComponent,
  FeatureAccount,
  GraphGroup,
  GraphNode,
  SimilarityEdge,
} from './ecosystem-graph.types';
import { CALCULATION_VERSION } from './ecosystem-graph.types';

/** How many of its strongest connections each company brings to the map. */
const CONNECTIONS_EACH = 3;
/** Change this when the layout or the shape of the stored map changes, so stored maps are rebuilt. */
const MAP_VERSION = `${CALCULATION_VERSION}+map/2`;
/** Rows read or written at once. Turning rows into objects also holds the event loop. */
const BATCH = 500;

type StampedAccount = FeatureAccount & { updatedAt: Date };
type StoredEdge = SimilarityEdge & { id: string; refreshedAt: Date };

function toComponents(value: unknown): EdgeComponent[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return [];
    const record = entry as Record<string, unknown>;
    const family = record.family;
    if (
      family !== 'technologies' &&
      family !== 'keywords' &&
      family !== 'industries' &&
      family !== 'lists'
    ) {
      return [];
    }
    return [
      {
        family: family as EdgeComponent['family'],
        score: typeof record.score === 'number' ? record.score : 0,
        evidence: Array.isArray(record.evidence)
          ? record.evidence.filter((item): item is string => typeof item === 'string')
          : [],
      },
    ];
  });
}

@Injectable()
export class EcosystemGraphService {
  /** Work under way, by what it will produce. Whoever asks for the same thing waits for it. */
  private readonly running = new Map<string, Promise<unknown>>();

  private shared<T>(key: string, work: () => Promise<T>): Promise<T> {
    const existing = this.running.get(key) as Promise<T> | undefined;
    if (existing) return existing;
    const started = work().finally(() => this.running.delete(key));
    this.running.set(key, started);
    return started;
  }

  /** The map, as stored if nothing it was built from has changed since. */
  async getGraph(tenantId: string): Promise<EcosystemGraph> {
    const fingerprint = await this.fingerprint(tenantId);
    const stored = await prisma.ecosystemGraphSnapshot.findFirst({
      where: { tenantId, fingerprint },
      select: { graph: true },
    });
    if (stored) return stored.graph as unknown as EcosystemGraph;
    return this.shared(`map:${tenantId}:${fingerprint}`, () => this.draw(tenantId, fingerprint));
  }

  /** Changes whenever a company on the map or a stored connection does. */
  private async fingerprint(tenantId: string): Promise<string> {
    const [row] = await prisma.$queryRaw<{ accounts: string; edges: string }[]>`
      SELECT
        (SELECT md5(coalesce(string_agg("id" || ':' || "version" || ':' || "updatedAt", ',' ORDER BY "id"), ''))
           FROM "accounts" WHERE "tenantId" = ${tenantId} AND "status" = 'ACTIVE') AS "accounts",
        (SELECT md5(coalesce(string_agg("id" || ':' || "refreshedAt", ',' ORDER BY "id"), ''))
           FROM "account_similarity_edges" WHERE "tenantId" = ${tenantId}) AS "edges"`;
    return `${MAP_VERSION}:${row!.accounts}:${row!.edges}`;
  }

  private async draw(tenantId: string, fingerprint: string): Promise<EcosystemGraph> {
    // Read after the fingerprint was taken. A change in between is stored under
    // the older fingerprint, which the next reader will no longer be looking for.
    const accounts = await this.loadAccounts(tenantId);
    const { edges, stored, refreshedAt } = await this.connections(tenantId, accounts);
    const graph = await finishGently(
      buildGraphSteps(accounts, edges, {
        source: stored ? 'stored' : 'computed',
        refreshedAt,
      }),
    );
    await pause();
    const json = JSON.stringify(graph);
    // Raw, because Prisma would copy the whole map value by value on the way in.
    await prisma.$executeRaw`
      INSERT INTO "ecosystem_graph_snapshots" ("tenantId", "fingerprint", "graph", "computedAt")
      VALUES (${tenantId}, ${fingerprint}, ${json}::jsonb, now() AT TIME ZONE 'UTC')
      ON CONFLICT ("tenantId") DO UPDATE
        SET "fingerprint" = excluded."fingerprint",
            "graph" = excluded."graph",
            "computedAt" = excluded."computedAt"`;
    return graph;
  }

  /**
   * Stored connections, plus fresh ones for any company that has none that
   * still hold: one that is new, was edited since, or lost its only
   * connection. Everyone else's stay as they were until the next refresh.
   */
  private async connections(tenantId: string, accounts: StampedAccount[]) {
    const byId = new Map(accounts.map((account) => [account.id, account]));
    const current = (await this.loadEdges(tenantId)).filter((edge) => stillHolds(edge, byId));
    const connected = new Set(current.flatMap((edge) => [edge.source, edge.target]));
    const edges: SimilarityEdge[] = current.map(({ source, target, score, components }) => ({
      source,
      target,
      score,
      components,
    }));
    if (connected.size < accounts.length) {
      const seen = new Set(edges.map((edge) => pairKey(edge.source, edge.target)));
      for (const edge of await finishGently(closestPairsSteps(accounts, CONNECTIONS_EACH))) {
        if (connected.has(edge.source) && connected.has(edge.target)) continue;
        if (!seen.has(pairKey(edge.source, edge.target))) edges.push(edge);
      }
    }
    // The map is as old as its oldest stored connection, not as this request.
    const oldest = current.reduce<Date | undefined>(
      (earliest, { refreshedAt }) => (earliest && earliest <= refreshedAt ? earliest : refreshedAt),
      undefined,
    );
    return { edges, stored: current.length > 0, refreshedAt: oldest };
  }

  private async loadAccounts(tenantId: string): Promise<StampedAccount[]> {
    const accounts: StampedAccount[] = [];
    for (;;) {
      const page = await prisma.account.findMany({
        where: { tenantId, status: 'ACTIVE', id: { gt: accounts.at(-1)?.id ?? '' } },
        orderBy: { id: 'asc' },
        take: BATCH,
        select: {
          id: true,
          name: true,
          technologies: true,
          keywords: true,
          industryCodes: true,
          lists: true,
          headcount: true,
          hqCity: true,
          hqCountry: true,
          updatedAt: true,
        },
      });
      accounts.push(...page);
      if (page.length < BATCH) return accounts;
    }
  }

  private async loadEdges(tenantId: string): Promise<StoredEdge[]> {
    const edges: StoredEdge[] = [];
    for (;;) {
      const page = await prisma.accountSimilarityEdge.findMany({
        // Connections from an earlier formula, and the invented ones the
        // example data used to carry, cannot be explained by today's.
        where: {
          tenantId,
          score: { gt: 0 },
          calculationVersion: CALCULATION_VERSION,
          id: { gt: edges.at(-1)?.id ?? '' },
        },
        orderBy: { id: 'asc' },
        take: BATCH,
      });
      for (const row of page) {
        edges.push({
          id: row.id,
          source: row.sourceAccountId,
          target: row.targetAccountId,
          score: row.score,
          components: toComponents(row.components),
          refreshedAt: row.refreshedAt,
        });
      }
      if (page.length < BATCH) return edges;
    }
  }

  async getAccount(tenantId: string, accountId: string) {
    const account = await prisma.account.findFirst({
      where: { tenantId, id: accountId },
      include: {
        partnerLinks: {
          include: {
            partner: { include: { partnership: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!account) {
      throw new NotFoundException(
        withReason('ecosystem.accountNotFound', 'This company was not found.'),
      );
    }

    const { node, group, edges } =
      account.status === 'ACTIVE'
        ? await this.placeOf(tenantId, account)
        : { node: null, group: null, edges: [] };

    const otherId = (edge: SimilarityEdge) =>
      edge.source === accountId ? edge.target : edge.source;
    const others = new Map(
      (
        await prisma.account.findMany({
          where: { tenantId, id: { in: edges.map(otherId) } },
          select: { id: true, name: true, headcount: true },
        })
      ).map((row) => [row.id, row]),
    );
    const neighbours = edges
      .flatMap((edge) => {
        const other = others.get(otherId(edge));
        return other ? [{ ...other, score: edge.score, components: edge.components }] : [];
      })
      .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));

    const partners = account.partnerLinks.map((link) => ({
      partnerId: link.partnerId,
      name: link.partner.displayName,
      relationship: link.relationship,
      stage: link.partner.partnership?.stage ?? null,
      health: link.partner.partnership?.health ?? null,
    }));

    return {
      account: {
        id: account.id,
        name: account.name,
        domains: account.domains,
        headcount: account.headcount,
        hqCity: account.hqCity,
        hqCountry: account.hqCountry,
        parentName: account.parentName,
        revenue: account.revenue ? account.revenue.toString() : null,
        technologies: account.technologies,
        keywords: account.keywords,
        industryCodes: account.industryCodes,
        lists: account.lists,
        source: account.source,
        status: account.status,
        version: account.version,
        updatedAt: account.updatedAt.toISOString(),
      },
      group,
      centrality: node?.centrality ?? 0,
      neighbours,
      partners,
      missing: {
        technologies: account.technologies.length === 0,
        keywords: account.keywords.length === 0,
        industries: account.industryCodes.length === 0,
      },
    };
  }

  /**
   * Where one company sits, without drawing the map. If the stored map is up
   * to date, its answer is read out of it. If not, the group is the last one
   * known and the connections follow the same rule the next map will use:
   * the stored ones while they hold, otherwise this company's own.
   */
  private async placeOf(tenantId: string, account: { id: string; updatedAt: Date }) {
    const fingerprint = await this.fingerprint(tenantId);
    const [last] = await prisma.$queryRaw<
      {
        fingerprint: string;
        node: GraphNode | null;
        edges: SimilarityEdge[];
        groups: GraphGroup[];
      }[]
    >`
      SELECT "fingerprint",
        jsonb_path_query_first("graph", '$.nodes[*] ? (@.id == $id)', "vars") AS "node",
        jsonb_path_query_array("graph", '$.edges[*] ? (@.source == $id || @.target == $id)', "vars") AS "edges",
        "graph" -> 'groups' AS "groups"
      FROM "ecosystem_graph_snapshots",
        LATERAL (SELECT jsonb_build_object('id', ${account.id}::text) AS "vars") v
      WHERE "tenantId" = ${tenantId}`;
    const node = last?.node ?? null;
    const group = node ? (last!.groups.find((entry) => entry.id === node.group) ?? null) : null;
    if (last?.fingerprint === fingerprint) return { node, group, edges: last.edges };

    const stored = await prisma.accountSimilarityEdge.findMany({
      where: {
        tenantId,
        score: { gt: 0 },
        calculationVersion: CALCULATION_VERSION,
        refreshedAt: { gte: account.updatedAt },
        OR: [{ sourceAccountId: account.id }, { targetAccountId: account.id }],
        sourceAccount: { status: 'ACTIVE' },
        targetAccount: { status: 'ACTIVE' },
      },
      include: {
        sourceAccount: { select: { updatedAt: true } },
        targetAccount: { select: { updatedAt: true } },
      },
    });
    const edges = stored
      .filter(
        (edge) =>
          edge.refreshedAt >= edge.sourceAccount.updatedAt &&
          edge.refreshedAt >= edge.targetAccount.updatedAt,
      )
      .map((edge) => ({
        source: edge.sourceAccountId,
        target: edge.targetAccountId,
        score: edge.score,
        components: toComponents(edge.components),
      }));
    if (edges.length > 0) return { node, group, edges };

    const accounts = await this.loadAccounts(tenantId);
    return {
      node,
      group,
      edges: await finishGently(closestToSteps(accounts, account.id, CONNECTIONS_EACH)),
    };
  }

  /**
   * Pilot-only example data. Idempotent: accounts are matched by name. The
   * connections are worked out from the companies' own details like anyone
   * else's, so refreshing the map afterwards changes nothing.
   */
  async seedExample(tenantId: string, actorId: string) {
    await prisma.$transaction(async (tx) => {
      // Loading it twice at once must not add every company twice.
      await lockEcosystem(tx, tenantId);
      for (const { name, ...details } of EXAMPLE_ACCOUNTS) {
        const data = {
          ...details,
          parentName: details.parentName ?? null,
          source: 'SEED' as const,
          status: 'ACTIVE' as const,
          updatedById: actorId,
        };
        const existing = await tx.account.findFirst({
          where: { tenantId, name },
          select: { id: true },
        });
        if (existing) {
          await tx.account.update({
            where: { id: existing.id },
            data: { ...data, version: { increment: 1 } },
          });
        } else {
          await tx.account.create({ data: { ...data, name, tenantId, createdById: actorId } });
        }
      }
    });
    const result = await this.recompute(tenantId);

    await recordAuditEvent(tenantId, {
      actorId,
      action: 'ecosystem_example_seeded',
      objectType: 'Account',
      objectId: tenantId,
      after: {
        accounts: EXAMPLE_ACCOUNTS.length,
        edges: result.edges,
        calculationVersion: CALCULATION_VERSION,
      },
    });

    return { accounts: EXAMPLE_ACCOUNTS.length, edges: result.edges };
  }

  /** Recompute every edge from account features. Owner/Admin only. */
  async rebuild(tenantId: string, actorId: string) {
    const result = await this.shared(`rebuild:${tenantId}`, () => this.recompute(tenantId));

    await recordAuditEvent(tenantId, {
      actorId,
      action: 'ecosystem_graph_rebuilt',
      objectType: 'AccountSimilarityEdge',
      objectId: tenantId,
      after: result,
    });

    return result;
  }

  private async recompute(tenantId: string) {
    // Stamped before the companies are read: an edit made meanwhile is then
    // newer than its connections, and they are worked out again.
    const refreshedAt = new Date();
    const accounts = await this.loadAccounts(tenantId);
    const edges = await finishGently(closestPairsSteps(accounts, CONNECTIONS_EACH));

    await prisma.$transaction(
      async (tx) => {
        // Two rebuilds at once would each delete the old edges, then collide
        // inserting the same new ones. The second waits and replaces the first.
        await lockEcosystem(tx, tenantId);
        await tx.accountSimilarityEdge.deleteMany({ where: { tenantId } });
        for (let from = 0; from < edges.length; from += BATCH) {
          const rows = JSON.stringify(
            edges.slice(from, from + BATCH).map(({ source, target, score, components }) => ({
              a: source < target ? source : target,
              b: source < target ? target : source,
              score,
              components,
            })),
          );
          // Raw, because `createMany` copies every value on the way in and
          // held the event loop for over 100 ms at 2,000 companies.
          await tx.$executeRaw`
            INSERT INTO "account_similarity_edges"
              ("id", "tenantId", "sourceAccountId", "targetAccountId", "score", "components",
               "calculationVersion", "refreshedAt")
            SELECT gen_random_uuid(), ${tenantId}, "a", "b", "score", "components",
              ${CALCULATION_VERSION}, ${refreshedAt.toISOString()}::timestamp
            FROM jsonb_to_recordset(${rows}::jsonb)
              AS r("a" text, "b" text, "score" float8, "components" jsonb)`;
        }
      },
      { timeout: 30_000 },
    );

    return { accounts: accounts.length, edges: edges.length };
  }
}

/** Both companies are on the map, and neither has changed since they were compared. */
function stillHolds(edge: StoredEdge, accounts: ReadonlyMap<string, StampedAccount>): boolean {
  const source = accounts.get(edge.source);
  const target = accounts.get(edge.target);
  return (
    source !== undefined &&
    target !== undefined &&
    source.updatedAt <= edge.refreshedAt &&
    target.updatedAt <= edge.refreshedAt
  );
}

/** One change to an organization's map at a time. Adding other records does not have to wait. */
function lockEcosystem(tx: Prisma.TransactionClient, tenantId: string) {
  return tx.$queryRaw`SELECT 1 FROM "tenants" WHERE "id" = ${tenantId} FOR NO KEY UPDATE`;
}
