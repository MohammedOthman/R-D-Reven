import type {
  EcosystemGraph,
  FeatureAccount,
  GraphGroup,
  GraphNode,
  SimilarityEdge,
} from './ecosystem-graph.types';
import { CALCULATION_VERSION, SIMILARITY_WEIGHTS } from './ecosystem-graph.types';
import { pairKey } from './coupling';
import { layoutSteps, nodeRadius } from './layout';
import { finish, type Steps } from './steps';

/**
 * Greedy modularity optimisation (the local-moving phase of Louvain).
 *
 * Plain label propagation collapses a connected similarity graph into one
 * community, which is useless on this data. Moving each node to the
 * neighbouring community with the best modularity gain keeps genuine
 * clusters (payments vs. commerce vs. government) separate. Deterministic:
 * nodes are visited in sorted order and ties keep the current community.
 */
export function* communitySteps(
  nodeIds: readonly string[],
  edges: readonly SimilarityEdge[],
  maxIterations = 50,
): Steps<Map<string, number>> {
  const order = [...nodeIds].sort();
  if (order.length === 0) return new Map();

  const adjacency = new Map<string, Map<string, number>>(
    order.map((id) => [id, new Map<string, number>()]),
  );
  let totalWeight = 0;
  for (const edge of edges) {
    if (edge.source === edge.target) continue;
    if (!adjacency.has(edge.source) || !adjacency.has(edge.target)) continue;
    const weight = Math.max(0, edge.score);
    if (weight === 0) continue;
    const from = adjacency.get(edge.source)!;
    const to = adjacency.get(edge.target)!;
    from.set(edge.target, (from.get(edge.target) ?? 0) + weight);
    to.set(edge.source, (to.get(edge.source) ?? 0) + weight);
    totalWeight += weight;
  }
  const m = totalWeight || 1;

  const degree = new Map(
    order.map((id) => [
      id,
      [...(adjacency.get(id)?.values() ?? [])].reduce((sum, weight) => sum + weight, 0),
    ]),
  );
  const community = new Map(order.map((id) => [id, id]));
  const totals = new Map(order.map((id) => [id, degree.get(id) ?? 0]));

  for (let iteration = 0; iteration < maxIterations; iteration++) {
    let improved = false;
    for (const id of order) {
      const current = community.get(id)!;
      const strength = degree.get(id) ?? 0;
      if (strength === 0) continue;

      const weights = new Map<string, number>();
      for (const [neighbour, weight] of adjacency.get(id) ?? []) {
        const target = community.get(neighbour)!;
        weights.set(target, (weights.get(target) ?? 0) + weight);
      }

      totals.set(current, (totals.get(current) ?? 0) - strength);
      let best = current;
      let bestGain =
        (weights.get(current) ?? 0) - (strength * (totals.get(current) ?? 0)) / (2 * m);
      for (const [candidate, weight] of weights) {
        const gain = weight - (strength * (totals.get(candidate) ?? 0)) / (2 * m);
        if (gain > bestGain + 1e-12) {
          bestGain = gain;
          best = candidate;
        }
      }
      totals.set(best, (totals.get(best) ?? 0) + strength);
      if (best !== current) {
        community.set(id, best);
        improved = true;
      }
      yield;
    }
    if (!improved) break;
  }

  const ids = new Map<string, number>();
  const result = new Map<string, number>();
  for (const id of order) {
    const label = community.get(id)!;
    if (!ids.has(label)) ids.set(label, ids.size);
    result.set(id, ids.get(label)!);
  }
  return result;
}

export const communities = (nodeIds: readonly string[], edges: readonly SimilarityEdge[]) =>
  finish(communitySteps(nodeIds, edges));

/** Weighted PageRank on the undirected similarity graph, normalised to sum 1. */
export function* pageRankSteps(
  nodeIds: readonly string[],
  edges: readonly SimilarityEdge[],
  damping = 0.85,
  iterations = 60,
): Steps<Map<string, number>> {
  const n = nodeIds.length;
  if (n === 0) return new Map();
  const index = new Map(nodeIds.map((id, i) => [id, i]));
  const strength = new Array<number>(n).fill(0);
  for (const edge of edges) {
    const source = index.get(edge.source);
    const target = index.get(edge.target);
    if (source === undefined || target === undefined) continue;
    strength[source] = (strength[source] ?? 0) + edge.score;
    strength[target] = (strength[target] ?? 0) + edge.score;
  }
  let rank = new Array<number>(n).fill(1 / n);
  for (let iteration = 0; iteration < iterations; iteration++) {
    const next = new Array<number>(n).fill((1 - damping) / n);
    let dangling = 0;
    for (let i = 0; i < n; i++) {
      if (strength[i] === 0) dangling += rank[i]!;
    }
    for (let i = 0; i < n; i++) {
      if (strength[i] === 0) continue;
      next[i]! += (damping * dangling) / n;
    }
    for (const edge of edges) {
      const source = index.get(edge.source)!;
      const target = index.get(edge.target)!;
      if ((strength[source] ?? 0) > 0) {
        next[target]! += (damping * rank[source]! * edge.score) / strength[source]!;
      }
      if ((strength[target] ?? 0) > 0) {
        next[source]! += (damping * rank[target]! * edge.score) / strength[target]!;
      }
    }
    rank = next;
    yield;
  }
  const total = rank.reduce((sum, value) => sum + value, 0) || 1;
  return new Map(nodeIds.map((id, i) => [id, rank[i]! / total]));
}

export const pageRank = (nodeIds: readonly string[], edges: readonly SimilarityEdge[]) =>
  finish(pageRankSteps(nodeIds, edges));

const TERM_DISPLAY: Record<string, string> = {
  ai: 'AI',
  saas: 'SaaS',
  pos: 'POS',
  qa: 'QA',
  sme: 'SME',
  api: 'API',
  crm: 'CRM',
  erp: 'ERP',
  pif: 'PIF',
};

function displayTerm(term: string): string {
  return TERM_DISPLAY[term] ?? term.charAt(0).toUpperCase() + term.slice(1);
}

function sharedTerms(members: readonly FeatureAccount[], family: 'keywords' | 'technologies') {
  const counts = new Map<string, number>();
  for (const member of members) {
    for (const term of new Set(member[family])) {
      const normalized = term.trim().toLowerCase();
      if (!normalized) continue;
      counts.set(normalized, (counts.get(normalized) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .filter(([, count]) => count > 1)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([term]) => term);
}

function groupLabels(
  accounts: readonly FeatureAccount[],
  groups: Map<string, number>,
): GraphGroup[] {
  const byGroup = new Map<number, FeatureAccount[]>();
  for (const account of accounts) {
    const group = groups.get(account.id) ?? 0;
    const list = byGroup.get(group) ?? [];
    list.push(account);
    byGroup.set(group, list);
  }
  return [...byGroup.entries()]
    .sort(([a], [b]) => a - b)
    .map(([id, members]) => {
      // Topics read better than tool names ("Government · Cloud" rather than
      // "cisco webex control hub"). Fall back to tools when a group has too
      // few shared topics to name itself.
      const keywordTerms = sharedTerms(members, 'keywords');
      const topTerms = (
        keywordTerms.length >= 2 ? keywordTerms : sharedTerms(members, 'technologies')
      ).slice(0, 3);
      return {
        id,
        // No shared words to name it by. The web app numbers it, in the reader's language.
        label: topTerms.length ? topTerms.map(displayTerm).join(' · ') : null,
        members: members.length,
        topTerms,
      };
    });
}

export interface GraphOptions {
  refreshedAt?: Date;
  source?: 'stored' | 'computed';
}

export function* buildGraphSteps(
  accounts: readonly FeatureAccount[],
  unordered: readonly SimilarityEdge[],
  options: GraphOptions = {},
): Steps<EcosystemGraph> {
  // Sums of fractions depend on their order. The database does not promise
  // one, and the map must not shift because of it.
  const edges = unordered
    .map((edge) => ({ key: pairKey(edge.source, edge.target), edge }))
    .sort((a, b) => (a.key < b.key ? -1 : 1))
    .map(({ edge }) => edge);
  const nodeIds = accounts.map((account) => account.id).sort();
  yield;
  const groups = yield* communitySteps(nodeIds, edges);
  const rank = yield* pageRankSteps(nodeIds, edges);
  const { world, positions } = yield* layoutSteps(
    accounts.map((account) => ({ id: account.id, radius: nodeRadius(account.headcount) })),
    edges,
    groups,
  );

  const nodes: GraphNode[] = accounts
    .map((account) => ({
      id: account.id,
      name: account.name,
      group: groups.get(account.id)!,
      headcount: account.headcount ?? null,
      hqCity: account.hqCity ?? null,
      hqCountry: account.hqCountry ?? null,
      centrality: rank.get(account.id)!,
      radius: nodeRadius(account.headcount),
      ...positions.get(account.id)!,
    }))
    .sort((a, b) => b.centrality - a.centrality || a.name.localeCompare(b.name));
  yield;

  return {
    world,
    nodes,
    edges,
    groups: groupLabels(accounts, groups),
    provenance: {
      calculationVersion: CALCULATION_VERSION,
      refreshedAt: (options.refreshedAt ?? new Date()).toISOString(),
      weights: { ...SIMILARITY_WEIGHTS },
      source: options.source ?? 'computed',
    },
  };
}

export const buildGraph = (
  accounts: readonly FeatureAccount[],
  edges: readonly SimilarityEdge[],
  options?: GraphOptions,
) => finish(buildGraphSteps(accounts, edges, options));
