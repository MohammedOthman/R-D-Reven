import { describe, expect, it } from 'vitest';
import {
  closestPairs,
  closestToSteps,
  coListing,
  idfCosine,
  idfWeights,
  jaccard,
  normalizeFeatures,
  pairKey,
} from '../src/modules/intelligence/ecosystem-graph/coupling';
import { EXAMPLE_ACCOUNTS } from '../src/modules/intelligence/ecosystem-graph/example-data';
import {
  buildGraph,
  communities,
  pageRank,
} from '../src/modules/intelligence/ecosystem-graph/graph';
import { finish, finishGently } from '../src/modules/intelligence/ecosystem-graph/steps';
import {
  SIMILARITY_WEIGHTS,
  type FeatureAccount,
  type SimilarityEdge,
} from '../src/modules/intelligence/ecosystem-graph/ecosystem-graph.types';

const account = (id: string, overrides: Partial<FeatureAccount> = {}): FeatureAccount => ({
  id,
  name: id,
  technologies: [],
  keywords: [],
  industryCodes: [],
  lists: [],
  ...overrides,
});

/** Repeatable stand-in data: sectors with their own words, plus words everyone uses. */
function syntheticCompanies(count: number): FeatureAccount[] {
  let seed = count;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const whole = (below: number) => Math.floor(random() * below);
  const sectors = 6;
  return Array.from({ length: count }, (_, i) => {
    const sector = whole(sectors);
    const words = (kind: string, howMany: number) =>
      Array.from({ length: howMany }, () =>
        random() < 0.6 ? `${kind} ${sector}-${whole(12)}` : `${kind} ${whole(40)}`,
      );
    return account(`id-${String(i).padStart(5, '0')}`, {
      technologies: [...words('tool', 7), 'email'],
      keywords: words('topic', 5),
      industryCodes: [`51${sector}`],
      lists: random() < 0.2 ? [`list ${whole(4)}`] : [],
      headcount: 5 + whole(random() < 0.05 ? 200_000 : 5_000),
    });
  });
}

/**
 * The method as documented, written the slow and obvious way: score every
 * pair, then keep each company's k best. The real code has to agree with it.
 */
function closestPairsByHand(accounts: readonly FeatureAccount[], k: number): SimilarityEdge[] {
  const all = accounts.map((a) => ({
    id: a.id,
    technologies: normalizeFeatures(a.technologies),
    keywords: normalizeFeatures(a.keywords),
    industries: normalizeFeatures(a.industryCodes),
    lists: normalizeFeatures(a.lists),
  }));
  const tools = idfWeights(all.map((a) => a.technologies));
  const topics = idfWeights(all.map((a) => a.keywords));
  const onList = new Map<string, number>();
  for (const { lists } of all) for (const l of lists) onList.set(l, (onList.get(l) ?? 0) + 1);

  const scored: SimilarityEdge[] = [];
  all.forEach((a, i) =>
    all.slice(i + 1).forEach((b) => {
      const components = [
        { family: 'technologies' as const, ...idfCosine(a.technologies, b.technologies, tools) },
        { family: 'keywords' as const, ...idfCosine(a.keywords, b.keywords, topics) },
        { family: 'industries' as const, ...jaccard(a.industries, b.industries) },
        { family: 'lists' as const, ...coListing(a.lists, b.lists, onList, all.length) },
      ];
      const score = components.reduce((sum, c) => sum + SIMILARITY_WEIGHTS[c.family] * c.score, 0);
      if (score > 0) scored.push({ source: a.id, target: b.id, score, components });
    }),
  );
  const kept = new Set(
    all.flatMap(({ id }) =>
      scored
        .filter((e) => e.source === id || e.target === id)
        .sort((x, y) => y.score - x.score || (keyOf(x) < keyOf(y) ? -1 : 1))
        .slice(0, k),
    ),
  );
  return [...kept];
}
const keyOf = (e: SimilarityEdge) => pairKey(e.source, e.target);
const inOrder = (edges: SimilarityEdge[]) =>
  [...edges].sort((a, b) => (keyOf(a) < keyOf(b) ? -1 : 1));

const edge = (source: string, target: string, score: number): SimilarityEdge => ({
  source,
  target,
  score,
  components: [],
});

describe('feature normalisation and IDF coupling', () => {
  it('lowercases, trims, drops blanks and dedupes', () => {
    expect(normalizeFeatures([' Salesforce ', 'salesforce', '', 'AWS'])).toEqual([
      'salesforce',
      'aws',
    ]);
  });

  it('gives a feature every account has zero weight', () => {
    const weights = idfWeights([['java', 'taleo'], ['java'], ['java', 'kubernetes']]);
    expect(weights.get('java')).toBeCloseTo(0);
    expect(weights.get('taleo')).toBeGreaterThan(0);
    expect(weights.get('kubernetes')).toBeGreaterThan(0);
  });

  it('scores a rare shared tool above a common one', () => {
    const sets = [['java', 'taleo'], ['java', 'taleo'], ['java'], ['java']];
    const weights = idfWeights(sets);
    const rare = idfCosine(['taleo'], ['taleo'], weights);
    const common = idfCosine(['java'], ['java'], weights);
    expect(rare.score).toBeGreaterThan(common.score);
    expect(rare.evidence).toEqual(['taleo']);
  });

  it('computes Jaccard overlap with sorted evidence', () => {
    const result = jaccard(['5415', '5182'], ['5415', '7372']);
    expect(result.score).toBeCloseTo(1 / 3);
    expect(result.evidence).toEqual(['5415']);
  });

  it('ignores a list every account is on, and counts a discriminating one', () => {
    const df = new Map([
      ['everyone', 4],
      ['batch-3', 2],
    ]);
    const universal = coListing(['everyone'], ['everyone'], df, 4);
    expect(universal.score).toBe(0);
    const discriminating = coListing(['everyone', 'batch-3'], ['everyone', 'batch-3'], df, 4);
    expect(discriminating.score).toBe(1);
    expect(discriminating.evidence).toEqual(['batch-3']);
  });
});

describe('account pair scoring', () => {
  it('keeps every weighted component and sums to the weighted total', () => {
    const a = account('a', {
      technologies: ['taleo', 'eslint'],
      keywords: ['payments', 'fintech'],
      industryCodes: ['5223'],
    });
    const b = account('b', {
      technologies: ['taleo', 'eslint'],
      keywords: ['payments', 'lending'],
      industryCodes: ['5223'],
    });
    const [pair] = closestPairs([a, b], 3);
    expect(pair!.components.map((component) => component.family)).toEqual([
      'technologies',
      'keywords',
      'industries',
      'lists',
    ]);
    expect(pair!.score).toBeGreaterThan(0);
    expect(pair!.score).toBeLessThanOrEqual(1);
    const recomputed = pair!.components.reduce((sum, component) => {
      const weight =
        component.family === 'technologies'
          ? 0.4
          : component.family === 'keywords'
            ? 0.35
            : component.family === 'industries'
              ? 0.15
              : 0.1;
      return sum + weight * component.score;
    }, 0);
    expect(pair!.score).toBeCloseTo(recomputed);
  });

  it('returns an empty list for fewer than two accounts', () => {
    expect(closestPairs([account('only')], 3)).toEqual([]);
  });

  it('gives exactly what scoring every pair by hand gives', () => {
    for (const count of [2, 3, 17, 120]) {
      const companies = syntheticCompanies(count);
      expect(inOrder(closestPairs(companies, 3))).toEqual(
        inOrder(closestPairsByHand(companies, 3)),
      );
    }
  });

  it('finds one company its own matches without scoring the others', () => {
    const companies = syntheticCompanies(60);
    const id = companies[31]!.id;
    const own = inOrder(closestPairsByHand(companies, 60))
      .filter((e) => e.source === id || e.target === id)
      .sort((a, b) => b.score - a.score || (keyOf(a) < keyOf(b) ? -1 : 1));
    expect(finish(closestToSteps(companies, id, 3))).toEqual(own.slice(0, 3));
  });
});

describe('graph structure', () => {
  it('keeps the strongest k edges per node without duplicates', () => {
    // a–b share two rare tools, b–c one, a–c only a common topic.
    const kept = closestPairs(
      [
        account('a', { technologies: ['x', 'y'], keywords: ['t'] }),
        account('b', { technologies: ['x', 'y', 'z'] }),
        account('c', { technologies: ['z'], keywords: ['t', 'u', 'v', 'w'] }),
        account('d'),
      ],
      1,
    );
    expect(kept).toHaveLength(2);
    expect(kept.some((item) => item.source === 'a' && item.target === 'b')).toBe(true);
    expect(kept.some((item) => item.source === 'b' && item.target === 'c')).toBe(true);
  });

  it('finds communities deterministically', () => {
    const ids = ['a', 'b', 'c', 'd'];
    const edges = [edge('a', 'b', 0.9), edge('c', 'd', 0.9), edge('b', 'c', 0.05)];
    const first = communities(ids, edges);
    const second = communities(ids, edges);
    expect([...first.entries()]).toEqual([...second.entries()]);
    expect(first.get('a')).toBe(first.get('b'));
    expect(first.get('c')).toBe(first.get('d'));
  });

  it('normalises PageRank and ranks the hub above a leaf', () => {
    const ids = ['hub', 'a', 'b', 'c'];
    const edges = [edge('hub', 'a', 0.9), edge('hub', 'b', 0.8), edge('hub', 'c', 0.7)];
    const rank = pageRank(ids, edges);
    const total = [...rank.values()].reduce((sum, value) => sum + value, 0);
    expect(total).toBeCloseTo(1);
    expect(rank.get('hub')!).toBeGreaterThan(rank.get('a')!);
  });

  it('builds a readable graph with group labels from shared terms', () => {
    const accounts = [
      account('a', { name: 'A', technologies: ['taleo'], keywords: ['payments'], headcount: 10 }),
      account('b', { name: 'B', technologies: ['taleo'], keywords: ['payments'], headcount: 20 }),
      account('c', {
        name: 'C',
        technologies: ['snowflake'],
        keywords: ['analytics'],
        headcount: 30,
      }),
      account('d', {
        name: 'D',
        technologies: ['snowflake'],
        keywords: ['analytics'],
        headcount: 40,
      }),
    ];
    const edges = [edge('a', 'b', 0.9), edge('c', 'd', 0.9)];
    const graph = buildGraph(accounts, edges);
    expect(graph.nodes).toHaveLength(4);
    expect(graph.groups).toHaveLength(2);
    expect(graph.provenance.weights).toMatchObject({ technologies: 0.4, keywords: 0.35 });
    expect(graph.groups.map((group) => group.label).sort()).toEqual(['Snowflake', 'Taleo']);
  });

  it('leaves a group nobody can name without a label, for the web app to number', () => {
    const graph = buildGraph([account('a'), account('b')], []);
    expect(graph.groups.map((group) => group.label)).toEqual([null, null]);
  });
});

describe('map layout', () => {
  const draw = (count: number) => {
    const companies = syntheticCompanies(count);
    return buildGraph(companies, closestPairs(companies, 3));
  };

  it.each([1, 2, 5, 16, 50, 100, 300])(
    'keeps %i companies apart, inside the map and off its border',
    (count) => {
      const { nodes, world } = draw(count);
      const gaps = nodes.flatMap((a, i) =>
        nodes.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y) - a.radius - b.radius),
      );
      // Zero of all pairs overlap, so zero of the neighbouring ones do.
      expect(gaps.filter((gap) => gap < 10)).toEqual([]);
      for (const { x, y, radius } of nodes) {
        expect(x - radius).toBeGreaterThan(40);
        expect(y - radius).toBeGreaterThan(40);
        expect(world.width - x - radius).toBeGreaterThan(40);
        expect(world.height - y - radius).toBeGreaterThan(40);
      }
    },
  );

  it('uses the middle of the map, not its edges', () => {
    for (const count of [50, 100, 300]) {
      const { nodes, world } = draw(count);
      const central = nodes.filter(
        ({ x, y }) =>
          Math.abs(x / world.width - 0.5) < 0.25 && Math.abs(y / world.height - 0.5) < 0.25,
      );
      expect(central.length / count).toBeGreaterThan(0.2);
    }
  });

  it('grows with the number of companies and keeps its shape', () => {
    const [small, large] = [draw(16).world, draw(300).world];
    expect(small).toEqual({ width: 1000, height: 680 });
    expect(large.width).toBeGreaterThan(1500);
    expect(large.width / large.height).toBeCloseTo(1000 / 680, 2);
  });

  it('draws the same map from the same companies, in whatever order they arrive', () => {
    const companies = syntheticCompanies(80);
    const edges = closestPairs(companies, 3);
    const refreshedAt = new Date(0);
    const map = buildGraph(companies, edges, { refreshedAt });
    expect(buildGraph(companies, edges, { refreshedAt })).toEqual(map);
    expect(buildGraph([...companies].reverse(), [...edges].reverse(), { refreshedAt })).toEqual(
      map,
    );
  });
});

describe('long calculations', () => {
  it('let other work in while they run', async () => {
    let turns = 0;
    const slow = function* () {
      for (let i = 0; i < 20; i++) {
        const until = performance.now() + 3;
        while (performance.now() < until);
        yield;
      }
      return 'done';
    };
    let running = true;
    const others = (async () => {
      while (running) {
        await new Promise((resolve) => setImmediate(resolve));
        turns++;
      }
    })();
    expect(await finishGently(slow(), 5)).toBe('done');
    running = false;
    await others;
    expect(turns).toBeGreaterThan(5);
  });
});

describe('example companies', () => {
  const companies = EXAMPLE_ACCOUNTS.map((a) => account(a.name, a));
  const edges = closestPairs(companies, 3);

  it('have details in every part of the profile that a match can be based on', () => {
    for (const company of EXAMPLE_ACCOUNTS) {
      expect(company.technologies.length, company.name).toBeGreaterThan(3);
      expect(company.keywords.length, company.name).toBeGreaterThan(3);
      expect(company.industryCodes.length, company.name).toBeGreaterThan(0);
    }
  });

  it('match for reasons their own details show', () => {
    const byName = new Map(EXAMPLE_ACCOUNTS.map((a) => [a.name, a]));
    const field = {
      technologies: 'technologies',
      keywords: 'keywords',
      industries: 'industryCodes',
      lists: 'lists',
    } as const;
    for (const { source, target, components } of edges) {
      for (const { family, score, evidence } of components) {
        expect(evidence.length > 0).toBe(score > 0);
        for (const item of evidence) {
          for (const name of [source, target]) {
            expect(normalizeFeatures(byName.get(name)![field[family]])).toContain(item);
          }
        }
      }
    }
  });

  it('give everyone a match worth showing', () => {
    for (const { id } of companies) {
      const best = Math.max(
        ...edges.filter((e) => e.source === id || e.target === id).map((e) => e.score),
      );
      expect(best, id).toBeGreaterThan(0.2);
    }
  });
});
