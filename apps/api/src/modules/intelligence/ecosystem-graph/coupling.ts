import type { EdgeComponent, FeatureAccount, SimilarityEdge } from './ecosystem-graph.types';
import { SIMILARITY_WEIGHTS } from './ecosystem-graph.types';
import { finish, type Steps } from './steps';

/** Lowercase, trim, and dedupe a feature list — imports repeat entries within one row. */
export function normalizeFeatures(values: readonly string[]): string[] {
  return [...new Set(values.map((v) => v.trim().toLowerCase()).filter((v) => v.length > 0))];
}

/** ln(N / df) per feature. A feature every account has scores 0 and adds no signal. */
export function idfWeights(sets: readonly (readonly string[])[]): Map<string, number> {
  const n = sets.length;
  const df = new Map<string, number>();
  for (const set of sets) {
    for (const f of new Set(set)) df.set(f, (df.get(f) ?? 0) + 1);
  }
  const w = new Map<string, number>();
  for (const [f, d] of df) w.set(f, Math.log(n / d));
  return w;
}

/**
 * Bibliographic coupling with IDF weighting: cosine between two binary
 * feature sets, each feature weighted by its rarity. Returns the score and
 * the shared features ordered rarest first, as evidence.
 */
export function idfCosine(
  a: readonly string[],
  b: readonly string[],
  weights: Map<string, number>,
  evidenceLimit = 6,
): { score: number; evidence: string[] } {
  const A = new Set(a);
  const B = new Set(b);
  const shared = [...A].filter((f) => B.has(f));
  const sum = (xs: Iterable<string>) => {
    let s = 0;
    for (const x of xs) s += weights.get(x) ?? 0;
    return s;
  };
  const den = Math.sqrt(sum(A) * sum(B));
  const score = den === 0 ? 0 : sum(shared) / den;
  const evidence = shared
    .filter((f) => (weights.get(f) ?? 0) > 0)
    .sort((x, y) => (weights.get(y) ?? 0) - (weights.get(x) ?? 0) || x.localeCompare(y))
    .slice(0, evidenceLimit);
  return { score, evidence };
}

export function jaccard(
  a: readonly string[],
  b: readonly string[],
): { score: number; evidence: string[] } {
  const A = new Set(a);
  const B = new Set(b);
  const shared = [...A].filter((f) => B.has(f)).sort();
  const union = new Set([...A, ...B]).size;
  return { score: union === 0 ? 0 : shared.length / union, evidence: shared };
}

/**
 * Co-listing is the account graph's "co-citation" signal: a third party put
 * both accounts on the same list. A list that contains every account carries
 * no information, so it is not counted (the same rule the source analysis
 * used). Binary, matching the documented method.
 */
export function coListing(
  a: readonly string[],
  b: readonly string[],
  listDocumentFrequency: Map<string, number>,
  accountCount: number,
): { score: number; evidence: string[] } {
  const shared = [...new Set(a)].filter((list) => b.includes(list));
  const meaningful = shared
    .filter((list) => (listDocumentFrequency.get(list) ?? 0) < accountCount)
    .sort();
  return { score: meaningful.length > 0 ? 1 : 0, evidence: meaningful };
}

interface NormalizedAccount {
  id: string;
  technologies: string[];
  keywords: string[];
  industries: string[];
  lists: string[];
}

/** One feature family, turned around: which accounts carry each feature. */
interface Postings {
  /** Per account, the positions in `carriers` of the features it carries. */
  features: number[][];
  /** Per feature, the accounts that carry it, in ascending order. */
  carriers: number[][];
  /** Per feature, what sharing it adds. */
  weights: number[];
  /** Per account, the sum of its features' weights, or their count where every weight is 1. */
  totals: Float64Array;
}

interface FeatureIndex {
  accounts: NormalizedAccount[];
  technologyWeights: Map<string, number>;
  keywordWeights: Map<string, number>;
  listFrequency: Map<string, number>;
  technologies: Postings;
  keywords: Postings;
  industries: Postings;
  lists: Postings;
}

function postings(sets: readonly string[][], weightOf: (feature: string) => number): Postings {
  const positions = new Map<string, number>();
  const carriers: number[][] = [];
  const weights: number[] = [];
  const totals = new Float64Array(sets.length);
  const features = sets.map((set, account) => {
    const own: number[] = [];
    for (const feature of set) {
      const weight = weightOf(feature);
      // A feature every account has says nothing about any pair, and following
      // it would mean visiting all of them.
      if (weight === 0) continue;
      let position = positions.get(feature);
      if (position === undefined) {
        position = carriers.length;
        positions.set(feature, position);
        carriers.push([]);
        weights.push(weight);
      }
      carriers[position]!.push(account);
      totals[account]! += weight;
      own.push(position);
    }
    return own;
  });
  return { features, carriers, weights, totals };
}

function* indexFeatures(accounts: readonly FeatureAccount[]): Steps<FeatureIndex> {
  const normalized: NormalizedAccount[] = [];
  for (const account of accounts) {
    normalized.push({
      id: account.id,
      technologies: normalizeFeatures(account.technologies),
      keywords: normalizeFeatures(account.keywords),
      industries: normalizeFeatures(account.industryCodes),
      lists: normalizeFeatures(account.lists),
    });
    yield;
  }
  const technologyWeights = idfWeights(normalized.map((a) => a.technologies));
  yield;
  const keywordWeights = idfWeights(normalized.map((a) => a.keywords));
  yield;
  const listFrequency = new Map<string, number>();
  for (const { lists } of normalized) {
    for (const list of lists) listFrequency.set(list, (listFrequency.get(list) ?? 0) + 1);
  }
  const technologies = postings(
    normalized.map((a) => a.technologies),
    (feature) => technologyWeights.get(feature)!,
  );
  yield;
  const keywords = postings(
    normalized.map((a) => a.keywords),
    (feature) => keywordWeights.get(feature)!,
  );
  yield;
  return {
    accounts: normalized,
    technologyWeights,
    keywordWeights,
    listFrequency,
    technologies,
    keywords,
    industries: postings(
      normalized.map((a) => a.industries),
      () => 1,
    ),
    lists: postings(
      normalized.map((a) => a.lists),
      (list) => (listFrequency.get(list)! < normalized.length ? 1 : 0),
    ),
  };
}

function combine(technologies: number, keywords: number, industries: number, lists: number) {
  return (
    SIMILARITY_WEIGHTS.technologies * technologies +
    SIMILARITY_WEIGHTS.keywords * keywords +
    SIMILARITY_WEIGHTS.industries * industries +
    SIMILARITY_WEIGHTS.lists * lists
  );
}

/** The full record of one pair: each part's score and what was shared. */
function describePair(index: FeatureIndex, i: number, j: number): SimilarityEdge {
  const a = index.accounts[Math.min(i, j)]!;
  const b = index.accounts[Math.max(i, j)]!;
  const technologies = idfCosine(a.technologies, b.technologies, index.technologyWeights);
  const keywords = idfCosine(a.keywords, b.keywords, index.keywordWeights);
  const industries = jaccard(a.industries, b.industries);
  const lists = coListing(a.lists, b.lists, index.listFrequency, index.accounts.length);
  const components: EdgeComponent[] = [
    { family: 'technologies', ...technologies },
    { family: 'keywords', ...keywords },
    { family: 'industries', ...industries },
    { family: 'lists', ...lists },
  ];
  return {
    source: a.id,
    target: b.id,
    score: combine(technologies.score, keywords.score, industries.score, lists.score),
    components,
  };
}

/**
 * Scores one account against every other it shares something with, and hands
 * each to `visit`. Two companies with nothing in common are not weakly
 * connected, they are not connected: they never come up here.
 */
function pairScorer(index: FeatureIndex) {
  const n = index.accounts.length;
  const families = [index.technologies, index.keywords, index.industries, index.lists] as const;
  const shared = families.map(() => new Float64Array(n));
  const [technologies, keywords, industries, lists] = shared as [
    Float64Array,
    Float64Array,
    Float64Array,
    Float64Array,
  ];
  const seenBy = new Int32Array(n).fill(-1);
  const others = new Int32Array(n);

  const cosine = (sum: number, totals: Float64Array, i: number, j: number) =>
    sum === 0 ? 0 : sum / Math.sqrt(totals[i]! * totals[j]!);

  return (i: number, onlyLater: boolean, visit: (j: number, score: number) => void) => {
    let count = 0;
    families.forEach(({ features, carriers, weights }, family) => {
      const sums = shared[family]!;
      for (const feature of features[i]!) {
        const weight = weights[feature]!;
        const carrying = carriers[feature]!;
        // Carriers are ascending, so the later accounts are at the end.
        for (let at = carrying.length - 1; at >= 0; at--) {
          const j = carrying[at]!;
          if (j === i) {
            if (onlyLater) break;
            continue;
          }
          if (seenBy[j] !== i) {
            seenBy[j] = i;
            others[count++] = j;
            for (const reset of shared) reset[j] = 0;
          }
          sums[j]! += weight;
        }
      }
    });
    for (let at = 0; at < count; at++) {
      const j = others[at]!;
      const codes = industries[j]!;
      visit(
        j,
        combine(
          cosine(technologies[j]!, index.technologies.totals, i, j),
          cosine(keywords[j]!, index.keywords.totals, i, j),
          codes / (index.industries.totals[i]! + index.industries.totals[j]! - codes || 1),
          lists[j]! > 0 ? 1 : 0,
        ),
      );
    }
  };
}

/** The k best partners of each account so far, best first. */
class Shortlists {
  private readonly best: { other: number; score: number }[][];
  constructor(
    private readonly ids: readonly string[],
    private readonly k: number,
  ) {
    this.best = ids.map(() => []);
  }

  offer(account: number, other: number, score: number) {
    const list = this.best[account]!;
    const worst = list[list.length - 1];
    if (list.length === this.k && !this.beats(account, other, score, worst!)) return;
    let at = list.length;
    while (at > 0 && this.beats(account, other, score, list[at - 1]!)) at--;
    list.splice(at, 0, { other, score });
    if (list.length > this.k) list.pop();
  }

  of(account: number): number[] {
    return this.best[account]!.map((entry) => entry.other);
  }

  /** Equal scores are settled by id, so the same companies always give the same map. */
  private beats(
    account: number,
    other: number,
    score: number,
    against: { other: number; score: number },
  ) {
    if (score !== against.score) return score > against.score;
    const id = this.ids[account]!;
    return pairKey(id, this.ids[other]!) < pairKey(id, this.ids[against.other]!);
  }
}

export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/**
 * Each account's k strongest connections, together. The same result as scoring
 * every pair and keeping the best, but pairs that share nothing are never
 * looked at, and only the pairs that are kept get their evidence written out.
 */
export function* closestPairsSteps(
  accounts: readonly FeatureAccount[],
  k: number,
): Steps<SimilarityEdge[]> {
  const index = yield* indexFeatures(accounts);
  const n = accounts.length;
  const shortlists = new Shortlists(
    index.accounts.map((account) => account.id),
    k,
  );
  const scorePairs = pairScorer(index);
  for (let i = 0; i < n; i++) {
    scorePairs(i, true, (j, score) => {
      shortlists.offer(i, j, score);
      shortlists.offer(j, i, score);
    });
    yield;
  }
  const kept = new Set<number>();
  for (let i = 0; i < n; i++) {
    for (const j of shortlists.of(i)) kept.add(Math.min(i, j) * n + Math.max(i, j));
  }
  const edges: SimilarityEdge[] = [];
  for (const pair of kept) {
    edges.push(describePair(index, Math.floor(pair / n), pair % n));
    yield;
  }
  return edges;
}

export const closestPairs = (accounts: readonly FeatureAccount[], k: number) =>
  finish(closestPairsSteps(accounts, k));

/** One account's own k strongest connections, without scoring anybody else's. */
export function* closestToSteps(
  accounts: readonly FeatureAccount[],
  accountId: string,
  k: number,
): Steps<SimilarityEdge[]> {
  const i = accounts.findIndex((account) => account.id === accountId);
  if (i < 0) return [];
  const index = yield* indexFeatures(accounts);
  const shortlists = new Shortlists(
    index.accounts.map((account) => account.id),
    k,
  );
  pairScorer(index)(i, false, (j, score) => shortlists.offer(i, j, score));
  return shortlists.of(i).map((j) => describePair(index, i, j));
}
