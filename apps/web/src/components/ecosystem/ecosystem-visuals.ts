import type {
  EcosystemGraph,
  FeatureFamily,
  GraphGroup,
  GraphNode,
} from '@/src/lib/ecosystem/types';

export interface GroupTone {
  fill: string;
  /** Colour of the initials on `fill`: whichever of white and navy reads better. */
  ink: string;
  dot: string;
  territory: string;
}

const WHITE = '#FFFFFF';
const NAVY = '#0F1629';

/**
 * Brand-compliant single-hue group palette (docs/brand/BRAND_SYSTEM.md).
 * Accent Blue (#2C5BFF) and its pale tints (#8DA4FF, #AEC5FF) plus neutral
 * navy/slate tones — never a second saturated hue.
 */
export const GROUP_PALETTE: readonly GroupTone[] = [
  { fill: '#2C5BFF', ink: WHITE, dot: '#2C5BFF', territory: '#2C5BFF' },
  { fill: '#5B7EFF', ink: NAVY, dot: '#1E47E0', territory: '#8DA4FF' },
  { fill: '#8DA4FF', ink: NAVY, dot: '#5B7EFF', territory: '#AEC5FF' },
  { fill: '#64748B', ink: WHITE, dot: '#475569', territory: '#64748B' },
  { fill: '#94A3B8', ink: NAVY, dot: '#6B7180', territory: '#94A3B8' },
  { fill: '#334155', ink: WHITE, dot: '#0F1629', territory: '#475569' },
];

export function groupTone(groupId: number): GroupTone {
  const index = Math.abs(groupId) % GROUP_PALETTE.length;
  return GROUP_PALETTE[index] ?? GROUP_PALETTE[0]!;
}

/** A group of one is a company without a group. */
export type GroupFilter = number | 'all' | 'ungrouped';

export function matchesGroup(
  node: GraphNode,
  filter: GroupFilter,
  groups: ReadonlyMap<number, GraphGroup>,
): boolean {
  if (filter === 'all') return true;
  if (filter === 'ungrouped') return (groups.get(node.group)?.members ?? 1) < 2;
  return node.group === filter;
}

/** The parts of the ecosystem messages a group name needs. */
type GroupWords = (key: 'ungrouped' | 'groupNumber', values?: { number: number }) => string;

export function groupName(
  group: Pick<GraphGroup, 'id' | 'label' | 'members'> | null | undefined,
  t: GroupWords,
): string {
  if (!group || group.members < 2) return t('ungrouped');
  return group.label ?? t('groupNumber', { number: group.id + 1 });
}

/**
 * Wraps a name so that it keeps its own reading direction inside a sentence
 * in the other one. For text built by a message; in markup use `<bdi>`.
 */
export const isolate = (text: string) => `\u2068${text}\u2069`;

/**
 * Derive a crisp 2-letter monogram for a company name (Latin or Arabic).
 */
export function companyMonogram(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return '??';
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    const first = [...words[0]!][0] ?? '';
    const second = [...words[1]!][0] ?? '';
    return `${first}${second}`.toUpperCase();
  }
  const chars = [...cleaned];
  return chars.slice(0, 2).join('').toUpperCase();
}

/**
 * Compute the set of top-quartile centrality hubs ("Key hubs").
 */
export function computeHubIds({
  nodes: all,
  edges,
}: Pick<EcosystemGraph, 'nodes' | 'edges'>): Set<string> {
  // Centrality is a share of the whole map, so a company with no connection at
  // all still has some.
  const connected = new Set(edges.flatMap((edge) => [edge.source, edge.target]));
  const nodes = all.filter((node) => connected.has(node.id));
  if (nodes.length <= 1) return new Set();
  const sorted = [...nodes].sort((a, b) => a.centrality - b.centrality);
  const threshold = sorted[Math.floor(sorted.length * 0.75)]!.centrality;
  const hubs = new Set<string>();
  for (const node of nodes) {
    if (node.centrality >= threshold && node.centrality > 0) {
      hubs.add(node.id);
    }
  }
  return hubs;
}

export const FEATURE_FAMILIES: readonly FeatureFamily[] = [
  'technologies',
  'keywords',
  'industries',
  'lists',
];

/** The message that names each part of a match. */
export const FAMILY_LABEL = {
  technologies: 'tools',
  keywords: 'topics',
  industries: 'industry',
  lists: 'lists',
} as const satisfies Record<FeatureFamily, string>;
