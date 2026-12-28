import { describe, expect, it, vi } from 'vitest';
import { auditActions, createWorkspace, hasTestDatabase, outcomes, prisma } from './helpers';
import * as graphModule from '../../src/modules/intelligence/ecosystem-graph/graph';
import { EcosystemGraphService } from '../../src/modules/intelligence/ecosystem-graph/ecosystem-graph.service';
import { AccountsService } from '../../src/modules/portfolio/accounts/accounts.service';

const service = new EcosystemGraphService();
const accounts = new AccountsService();
const drawings = vi.spyOn(graphModule, 'buildGraphSteps');

const reasonOf = (error: unknown) =>
  (error as { getResponse(): { reason: string } }).getResponse().reason;
const refused = (promise: Promise<unknown>) => promise.then(() => null, reasonOf);

describe.skipIf(!hasTestDatabase)('Ecosystem graph against Postgres', { timeout: 30_000 }, () => {
  it('connects only companies that share something, and dates the map by its last rebuild', async () => {
    const ws = await createWorkspace();
    const account = (name: string, keywords: string[] = []) =>
      prisma.account.create({ data: { ...ws.by, tenantId: ws.tenantId, name, keywords } });
    const [a, b] = [await account('A', ['payments']), await account('B', ['payments'])];
    for (const name of ['C', 'D', 'E']) await account(name, [`only-${name}`]);

    expect((await service.getGraph(ws.tenantId)).edges).toHaveLength(1);
    await Promise.all(Array.from({ length: 4 }, () => service.rebuild(ws.tenantId, ws.owner.id)));

    const [first, second] = [
      await service.getGraph(ws.tenantId),
      await service.getGraph(ws.tenantId),
    ];
    expect(first.edges.map((e) => [e.source, e.target].sort())).toEqual([[a.id, b.id].sort()]);
    expect(first.provenance.refreshedAt).toBe(second.provenance.refreshedAt);
  });

  it('survives rebuilds that come from separate servers', async () => {
    const ws = await createWorkspace();
    await service.seedExample(ws.tenantId, ws.owner.id);
    const servers = Array.from({ length: 4 }, () => new EcosystemGraphService());
    const results = await Promise.all(servers.map((s) => s.rebuild(ws.tenantId, ws.owner.id)));
    expect(await prisma.accountSimilarityEdge.count({ where: { tenantId: ws.tenantId } })).toBe(
      results[0]!.edges,
    );
  });

  it('draws the map once, however many ask, until something on it changes', async () => {
    const ws = await createWorkspace();
    await service.seedExample(ws.tenantId, ws.owner.id);
    drawings.mockClear();

    const together = await Promise.all(
      Array.from({ length: 5 }, () => service.getGraph(ws.tenantId)),
    );
    expect(drawings).toHaveBeenCalledTimes(1);
    const later = await new EcosystemGraphService().getGraph(ws.tenantId);
    expect(drawings).toHaveBeenCalledTimes(1);
    expect(later).toEqual(together[0]);

    const added = await accounts.create(ws.tenantId, { name: 'Newcomer' }, ws.owner.id);
    const next = await service.getGraph(ws.tenantId);
    expect(drawings).toHaveBeenCalledTimes(2);
    expect(next.nodes.map((node) => node.id)).toContain(added.id);
  });

  it('opens one company without drawing the map', async () => {
    const ws = await createWorkspace();
    await service.seedExample(ws.tenantId, ws.owner.id);
    const salla = await prisma.account.findFirstOrThrow({
      where: { tenantId: ws.tenantId, name: 'Salla' },
    });
    drawings.mockClear();
    const before = await service.getAccount(ws.tenantId, salla.id);
    expect(before.neighbours.length).toBeGreaterThan(2);
    expect(drawings).not.toHaveBeenCalled();

    const map = await service.getGraph(ws.tenantId);
    drawings.mockClear();
    const after = await service.getAccount(ws.tenantId, salla.id);
    expect(drawings).not.toHaveBeenCalled();
    expect(after.group).toEqual(
      map.groups.find((g) => g.id === map.nodes.find((n) => n.id === salla.id)!.group),
    );
    expect(after.neighbours).toEqual(before.neighbours);
    expect(after.neighbours.map((n) => n.score)).toEqual(
      map.edges
        .filter((e) => e.source === salla.id || e.target === salla.id)
        .map((e) => e.score)
        .sort((a, b) => b - a),
    );
  });

  it('gives example companies the connections a refresh would give them', async () => {
    const ws = await createWorkspace();
    await Promise.all([
      service.seedExample(ws.tenantId, ws.owner.id),
      service.seedExample(ws.tenantId, ws.owner.id),
    ]);
    expect(await prisma.account.count({ where: { tenantId: ws.tenantId } })).toBe(13);
    const seeded = await service.getGraph(ws.tenantId);
    await service.rebuild(ws.tenantId, ws.owner.id);
    const refreshed = await service.getGraph(ws.tenantId);
    expect(refreshed.edges).toEqual(seeded.edges);
    expect(refreshed.nodes).toEqual(seeded.nodes);
  });

  it('ignores connections stored by an earlier formula', async () => {
    const ws = await createWorkspace();
    const [a, b] = [
      await accounts.create(ws.tenantId, { name: 'A', keywords: ['x'] }, ws.owner.id),
      await accounts.create(ws.tenantId, { name: 'B', keywords: ['y'] }, ws.owner.id),
    ];
    await prisma.accountSimilarityEdge.create({
      data: {
        tenantId: ws.tenantId,
        sourceAccountId: a.id,
        targetAccountId: b.id,
        score: 0.95,
        components: [{ family: 'industries', score: 0.67, evidence: [] }],
        calculationVersion: 'seed/account-graph/2026-11',
      },
    });
    expect((await service.getAccount(ws.tenantId, a.id)).neighbours).toEqual([]);
    expect((await service.getGraph(ws.tenantId)).edges).toEqual([]);
  });

  it('compares a company again after it is edited, and leaves the others alone', async () => {
    const ws = await createWorkspace();
    const add = (name: string, technologies: string[]) =>
      accounts.create(ws.tenantId, { name, technologies }, ws.owner.id);
    const a = await add('A', ['taleo', 'aws']);
    const b = await add('B', ['taleo', 'aws']);
    const c = await add('C', ['snowflake', 'dbt']);
    const d = await add('D', ['snowflake', 'dbt']);
    await service.rebuild(ws.tenantId, ws.owner.id);
    await service.getGraph(ws.tenantId);

    await accounts.update(
      ws.tenantId,
      a.id,
      { version: a.version, technologies: ['snowflake'] },
      ws.owner.id,
    );
    const names = async (id: string) =>
      (await service.getAccount(ws.tenantId, id)).neighbours.map((n) => n.name).sort();
    expect(await names(a.id)).toEqual(['C', 'D']);

    const map = await service.getGraph(ws.tenantId);
    const pairs = map.edges.map((e) => [e.source, e.target].sort().join());
    expect(pairs).not.toContain([a.id, b.id].sort().join());
    expect(pairs).toContain([a.id, c.id].sort().join());
    expect(pairs).toContain([c.id, d.id].sort().join());
    expect(await names(a.id)).toEqual(['C', 'D']);
    expect(await names(b.id)).toEqual([]);
  });
});

describe.skipIf(!hasTestDatabase)(
  'Editing and archiving companies against Postgres',
  { timeout: 30_000 },
  () => {
    it('saves one of two edits made from the same page', async () => {
      const ws = await createWorkspace();
      const account = await accounts.create(ws.tenantId, { name: 'Acme' }, ws.owner.id);
      const { fulfilled, rejected } = outcomes(
        await Promise.allSettled(
          ['One', 'Two'].map((name) =>
            accounts.update(ws.tenantId, account.id, { version: 1, name }, ws.owner.id),
          ),
        ),
      );
      expect(fulfilled).toBe(1);
      expect(rejected.map(reasonOf)).toEqual(['ecosystem.accountChanged']);
      expect(await auditActions(account.id)).toEqual(['account_created', 'account_updated']);
    });

    it('takes an archived company off the map, frees its domain, and gives both back', async () => {
      const ws = await createWorkspace();
      const details = { name: 'Acme', domain: 'acme.com', keywords: ['payments'] };
      const acme = await accounts.create(ws.tenantId, details, ws.owner.id);
      const other = await accounts.create(
        ws.tenantId,
        { name: 'Other', keywords: ['payments', 'pos'] },
        ws.owner.id,
      );
      await accounts.create(ws.tenantId, { name: 'Third', keywords: ['cloud'] }, ws.owner.id);
      await service.rebuild(ws.tenantId, ws.owner.id);
      expect(await refused(accounts.create(ws.tenantId, details, ws.owner.id))).toBe(
        'ecosystem.domainTaken',
      );

      const archived = await accounts.update(
        ws.tenantId,
        acme.id,
        { version: 1, status: 'ARCHIVED' },
        ws.owner.id,
      );
      expect(archived).toMatchObject({ normalizedDomain: null, domains: ['acme.com'] });
      expect((await service.getGraph(ws.tenantId)).nodes.map((n) => n.name).sort()).toEqual([
        'Other',
        'Third',
      ]);
      expect((await service.getAccount(ws.tenantId, other.id)).neighbours).toEqual([]);
      expect(await service.getAccount(ws.tenantId, acme.id)).toMatchObject({
        account: { status: 'ARCHIVED', version: 2 },
        neighbours: [],
      });
      expect((await accounts.listArchived(ws.tenantId)).map((a) => a.name)).toEqual(['Acme']);

      const replacement = await accounts.create(ws.tenantId, details, ws.owner.id);
      const restore = () =>
        accounts.update(ws.tenantId, acme.id, { version: 2, status: 'ACTIVE' }, ws.owner.id);
      expect(await refused(restore())).toBe('ecosystem.restoreDomainTaken');

      await accounts.update(ws.tenantId, replacement.id, { version: 1, domain: null }, ws.owner.id);
      expect(await restore()).toMatchObject({ normalizedDomain: 'acme.com', status: 'ACTIVE' });
      expect(
        (await service.getAccount(ws.tenantId, other.id)).neighbours.map((n) => n.name).sort(),
      ).toEqual(['Acme', 'Acme']);
      expect(await auditActions(acme.id)).toEqual([
        'account_created',
        'account_archived',
        'account_restored',
      ]);
    });

    it('never reaches a company in another organization', async () => {
      const [ws, elsewhere] = [await createWorkspace(), await createWorkspace()];
      const theirs = await accounts.create(elsewhere.tenantId, { name: 'Theirs' }, ws.owner.id);
      expect(
        await refused(
          accounts.update(ws.tenantId, theirs.id, { version: 1, name: 'Mine' }, ws.owner.id),
        ),
      ).toBe('ecosystem.accountNotFound');
      expect(await refused(service.getAccount(ws.tenantId, theirs.id))).toBe(
        'ecosystem.accountNotFound',
      );
    });
  },
);
