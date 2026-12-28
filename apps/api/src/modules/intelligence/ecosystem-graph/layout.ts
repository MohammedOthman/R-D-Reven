import type { MapWorld, SimilarityEdge } from './ecosystem-graph.types';
import type { Steps } from './steps';

/** The smallest map, and the shape of every larger one. */
const MIN_WIDTH = 1000;
const MIN_HEIGHT = 680;
const ASPECT = MIN_WIDTH / MIN_HEIGHT;
/** Clear space between the outermost circle and the edge of the map. */
const MARGIN = 48;
/** Clear space between two circles, enough to tell them apart and to draw a line through. */
const GAP = 20;
/** How far a circle pushes others away, in map units. Beyond it they do not feel each other. */
const REACH = 260;

export interface LayoutNode {
  id: string;
  radius: number;
}

export interface Layout {
  world: MapWorld;
  positions: Map<string, { x: number; y: number }>;
}

/** The size a company is drawn at. The map is laid out around it, so both sides must agree on it. */
export function nodeRadius(headcount: number | null | undefined): number {
  return Math.round((12 + 4.4 * Math.log10((headcount ?? 50) + 1)) * 10) / 10;
}

/** Calls `visit` once for each pair of points that could be within `reach` of each other. */
function forNearPairs(
  x: Float64Array,
  y: Float64Array,
  reach: number,
  visit: (i: number, j: number) => void,
) {
  const n = x.length;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    minX = Math.min(minX, x[i]!);
    maxX = Math.max(maxX, x[i]!);
    minY = Math.min(minY, y[i]!);
    maxY = Math.max(maxY, y[i]!);
  }
  // Far-flung points must not make a grid larger than the points deserve.
  const cell = Math.max(reach, Math.sqrt(((maxX - minX) * (maxY - minY)) / (4 * n + 1)));
  const columns = Math.floor((maxX - minX) / cell) + 1;
  const rows = Math.floor((maxY - minY) / cell) + 1;
  const first = new Int32Array(columns * rows).fill(-1);
  const next = new Int32Array(n);
  for (let i = n - 1; i >= 0; i--) {
    const at = Math.floor((y[i]! - minY) / cell) * columns + Math.floor((x[i]! - minX) / cell);
    next[i] = first[at]!;
    first[at] = i;
  }
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      for (let i = first[row * columns + column]!; i >= 0; i = next[i]!) {
        for (let j = next[i]!; j >= 0; j = next[j]!) visit(i, j);
        for (const [dx, dy] of FORWARD) {
          const c = column + dx;
          const r = row + dy;
          if (c < 0 || c >= columns || r >= rows) continue;
          for (let j = first[r * columns + c]!; j >= 0; j = next[j]!) visit(i, j);
        }
      }
    }
  }
}
const FORWARD = [
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
] as const;

/** Moves circles apart until no two are closer than `gap`. Returns how many pairs still were. */
function separate(x: Float64Array, y: Float64Array, radius: Float64Array, gap: number): number {
  let largest = 0;
  for (const r of radius) largest = Math.max(largest, r);
  let touching = 0;
  forNearPairs(x, y, 2 * largest + gap, (i, j) => {
    const wanted = radius[i]! + radius[j]! + gap;
    let dx = x[j]! - x[i]!;
    let dy = y[j]! - y[i]!;
    let distance = Math.hypot(dx, dy);
    if (distance >= wanted) return;
    touching++;
    if (distance < 0.01) {
      // Two circles in one spot: any direction will do, as long as it is always the same one.
      dx = Math.cos(i + j);
      dy = Math.sin(i + j);
      distance = 1;
    }
    const push = (wanted - distance) / distance / 2 + 0.001;
    x[i]! -= dx * push;
    y[i]! -= dy * push;
    x[j]! += dx * push;
    y[j]! += dy * push;
  });
  return touching;
}

/**
 * Places companies so that connected ones sit near each other, groups stay
 * together, and no two circles overlap. Nothing is held inside a box while
 * the forces run: that is what used to line everybody up along its edges. The
 * map is measured afterwards and made as large as the companies need.
 *
 * The same companies and connections always give the same map.
 */
export function* layoutSteps(
  nodes: readonly LayoutNode[],
  edges: readonly SimilarityEdge[],
  groups: ReadonlyMap<string, number>,
): Steps<Layout> {
  const sorted = [...nodes].sort((a, b) => (a.id < b.id ? -1 : 1));
  const n = sorted.length;
  const positions: Layout['positions'] = new Map();
  if (n === 0) return { world: { width: MIN_WIDTH, height: MIN_HEIGHT }, positions };

  const at = new Map(sorted.map((node, i) => [node.id, i]));
  const radius = Float64Array.from(sorted, (node) => node.radius);
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const vx = new Float64Array(n);
  const vy = new Float64Array(n);

  // Start with every group in its own neighbourhood, largest in the middle.
  const members = new Map<number, number[]>();
  sorted.forEach((node, i) => {
    const group = groups.get(node.id) ?? 0;
    const list = members.get(group);
    if (list) list.push(i);
    else members.set(group, [i]);
  });
  const ordered = [...members.values()].sort((a, b) => b.length - a.length || a[0]! - b[0]!);
  const spacing = 2 * (radius.reduce((sum, r) => sum + r, 0) / n) + 48;
  let placed = 0;
  ordered.forEach((list, turn) => {
    const away = turn === 0 ? 0 : spacing * 0.75 * Math.sqrt(placed + list.length / 2);
    const cx = away * Math.cos(turn * GOLDEN_ANGLE);
    const cy = away * Math.sin(turn * GOLDEN_ANGLE);
    list.forEach((i, member) => {
      const out = spacing * 0.55 * Math.sqrt(member);
      x[i] = cx + out * Math.cos(member * GOLDEN_ANGLE);
      y[i] = cy + out * Math.sin(member * GOLDEN_ANGLE);
    });
    placed += list.length;
  });

  const links: { from: number; to: number; length: number; pull: number }[] = [];
  const degree = new Int32Array(n);
  for (const edge of edges) {
    const from = at.get(edge.source);
    const to = at.get(edge.target);
    if (from === undefined || to === undefined || from === to) continue;
    degree[from]!++;
    degree[to]!++;
    const near = groups.get(edge.source) === groups.get(edge.target);
    links.push({
      from,
      to,
      length: radius[from]! + radius[to]! + (near ? 56 : 150),
      pull: (near ? 0.6 : 0.15) * (0.4 + edge.score),
    });
  }
  for (const link of links) link.pull /= Math.sqrt(Math.min(degree[link.from]!, degree[link.to]!));

  const ticks = n <= 300 ? 260 : n <= 1000 ? 180 : 130;
  const cooling = Math.pow(0.02, 1 / ticks);
  for (let tick = 0, heat = 1; tick < ticks; tick++, heat *= cooling) {
    forNearPairs(x, y, REACH, (i, j) => {
      const dx = x[j]! - x[i]!;
      const dy = y[j]! - y[i]!;
      const squared = Math.max(400, dx * dx + dy * dy);
      if (squared > REACH * REACH) return;
      const push = (heat * 900) / squared;
      vx[i]! -= dx * push;
      vy[i]! -= dy * push;
      vx[j]! += dx * push;
      vy[j]! += dy * push;
    });
    for (const { from, to, length, pull } of links) {
      const dx = x[to]! - x[from]!;
      const dy = y[to]! - y[from]!;
      const distance = Math.max(1, Math.hypot(dx, dy));
      const move = ((distance - length) / distance) * pull * heat * 0.5;
      vx[from]! += dx * move;
      vy[from]! += dy * move;
      vx[to]! -= dx * move;
      vy[to]! -= dy * move;
    }
    for (const list of ordered) {
      let cx = 0;
      let cy = 0;
      for (const i of list) {
        cx += x[i]! / list.length;
        cy += y[i]! / list.length;
      }
      for (const i of list) {
        vx[i]! += (cx - x[i]!) * 0.12 * heat;
        vy[i]! += (cy - y[i]!) * 0.12 * heat;
      }
    }
    for (let i = 0; i < n; i++) {
      // The map is wider than it is tall, so companies are held closer vertically.
      vx[i]! -= x[i]! * 0.035 * heat;
      vy[i]! -= y[i]! * 0.035 * ASPECT * ASPECT * heat;
      vx[i]! *= 0.6;
      vy[i]! *= 0.6;
      x[i]! += vx[i]!;
      y[i]! += vy[i]!;
    }
    separate(x, y, radius, GAP);
    yield;
  }

  // Whatever is still too close is pushed apart. In a jam, give everyone more
  // room and carry on, so this always ends with no circle on another.
  for (let round = 1; separate(x, y, radius, GAP) > 0; round++) {
    if (round % 40 === 0) {
      for (let i = 0; i < n; i++) {
        x[i]! *= 1.06;
        y[i]! *= 1.06;
      }
    }
    yield;
  }

  const world = fitWorld(x, y, radius);
  sorted.forEach((node, i) =>
    positions.set(node.id, { x: Math.round(x[i]! * 10) / 10, y: Math.round(y[i]! * 10) / 10 }),
  );
  return { world, positions };
}
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/** Sizes the map to its companies and moves them into it, spreading a small group out. */
function fitWorld(x: Float64Array, y: Float64Array, radius: Float64Array): MapWorld {
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  let largest = 0;
  for (let i = 0; i < x.length; i++) {
    left = Math.min(left, x[i]!);
    right = Math.max(right, x[i]!);
    top = Math.min(top, y[i]!);
    bottom = Math.max(bottom, y[i]!);
    largest = Math.max(largest, radius[i]!);
  }
  const inset = 2 * (largest + MARGIN);
  const across = Math.max(1, right - left);
  const down = Math.max(1, bottom - top);
  const width = Math.ceil(Math.max(MIN_WIDTH, across + inset, (down + inset) * ASPECT));
  const height = Math.round(width / ASPECT);

  // Only ever outwards: moving circles closer could make them overlap again.
  const roomX = Math.max(1, (width - inset) / across);
  const roomY = Math.max(1, (height - inset) / down);
  const spread = Math.min(roomX, roomY, 2.4);
  const stretchX = Math.min(roomX, spread * 1.25);
  const stretchY = Math.min(roomY, spread * 1.25);
  for (let i = 0; i < x.length; i++) {
    x[i] = width / 2 + (x[i]! - (left + right) / 2) * stretchX;
    y[i] = height / 2 + (y[i]! - (top + bottom) / 2) * stretchY;
  }
  return { width, height };
}
