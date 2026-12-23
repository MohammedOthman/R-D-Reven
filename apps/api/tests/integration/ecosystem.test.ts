import { describe, expect, it } from 'vitest';
import { createWorkspace, hasTestDatabase, prisma } from './helpers';
import { EcosystemGraphService } from '../../src/modules/intelligence/ecosystem-graph/ecosystem-graph.service';

const service = new EcosystemGraphService();

describe.skipIf(!hasTestDatabase)('Ecosystem graph against Postgres', () => {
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
});
