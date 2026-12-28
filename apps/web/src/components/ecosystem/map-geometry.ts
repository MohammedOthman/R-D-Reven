import type { GraphNode, MapWorld } from '@/src/lib/ecosystem/types';

/** What the map shows: a point in map units and how many units wide the view is. */
export interface Camera {
  cx: number;
  cy: number;
  w: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

const CLOSEST_VIEW = 280;

export function wholeMap(world: MapWorld): Camera {
  return { cx: world.width / 2, cy: world.height / 2, w: world.width };
}

export function viewHeight(camera: Camera, world: MapWorld): number {
  return (camera.w * world.height) / world.width;
}

/** Map units covered by one screen pixel. The view is fitted inside the stage, never cropped. */
export function unitsPerPixel(camera: Camera, world: MapWorld, stage: Size): number {
  return Math.max(camera.w / stage.width, viewHeight(camera, world) / stage.height);
}

/** Keeps the view between one company's surroundings and the whole map, and near the map. */
export function clampCamera(camera: Camera, world: MapWorld): Camera {
  const w = Math.min(world.width, Math.max(CLOSEST_VIEW, camera.w));
  const h = (w * world.height) / world.width;
  const within = (value: number, view: number, full: number) =>
    Math.min(full - view * 0.22, Math.max(view * 0.22, value));
  return { cx: within(camera.cx, w, world.width), cy: within(camera.cy, h, world.height), w };
}

export interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The part of the map that can be seen. */
export function visibleArea(camera: Camera, world: MapWorld, stage: Size): Bounds {
  const units = unitsPerPixel(camera, world, stage);
  return {
    left: camera.cx - (stage.width / 2) * units,
    right: camera.cx + (stage.width / 2) * units,
    top: camera.cy - (stage.height / 2) * units,
    bottom: camera.cy + (stage.height / 2) * units,
  };
}

/** Where a point on the stage, measured from its middle in pixels, is on the map. */
export function toMap(camera: Camera, units: number, fromMiddle: Point): Point {
  return { x: camera.cx + fromMiddle.x * units, y: camera.cy + fromMiddle.y * units };
}

/** Zooms so that the map point under `fromMiddle` stays under it. */
export function zoomAt(
  camera: Camera,
  world: MapWorld,
  stage: Size,
  factor: number,
  fromMiddle: Point,
): Camera {
  const held = toMap(camera, unitsPerPixel(camera, world, stage), fromMiddle);
  const next = clampCamera({ ...camera, w: camera.w / factor }, world);
  const units = unitsPerPixel(next, world, stage);
  return clampCamera(
    { cx: held.x - fromMiddle.x * units, cy: held.y - fromMiddle.y * units, w: next.w },
    world,
  );
}

/** The closest view that shows all these points with some room around them. */
export function frame(
  points: readonly Point[],
  world: MapWorld,
  stage: Size,
  padding: number,
): Camera {
  if (points.length === 0) return wholeMap(world);
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
  const units = Math.max(
    (right - left + 2 * padding) / stage.width,
    (bottom - top + 2 * padding) / stage.height,
  );
  const w = units * Math.min(stage.width, (stage.height * world.width) / world.height);
  return clampCamera({ cx: (left + right) / 2, cy: (top + bottom) / 2, w }, world);
}

/**
 * The company an arrow key leads to: the nearest one in that direction, with
 * those straight ahead preferred over those off to the side.
 */
export function companyInDirection(
  from: string,
  key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown',
  points: ReadonlyMap<string, Point>,
): string | null {
  const origin = points.get(from);
  if (!origin) return null;
  const sideways = key === 'ArrowLeft' || key === 'ArrowRight';
  const sign = key === 'ArrowRight' || key === 'ArrowDown' ? 1 : -1;
  let best: string | null = null;
  let bestCost = Infinity;
  for (const [id, point] of points) {
    if (id === from) continue;
    const dx = point.x - origin.x;
    const dy = point.y - origin.y;
    const ahead = (sideways ? dx : dy) * sign;
    const aside = Math.abs(sideways ? dy : dx);
    if (ahead <= 0) continue;
    const cost = ahead + aside * 2;
    if (cost < bestCost) {
      best = id;
      bestCost = cost;
    }
  }
  return best;
}

export function arcGeometry(from: Point, to: Point, key: string) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy) || 1;
  // Deterministic sign so arcs curve gracefully without oscillating
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) | 0;
  }
  const sign = hash % 2 === 0 ? 1 : -1;
  const offset = Math.min(44, Math.max(12, dist * 0.14)) * sign;
  const cx = (from.x + to.x) / 2 - (dy / dist) * offset;
  const cy = (from.y + to.y) / 2 + (dx / dist) * offset;
  return {
    d: `M ${from.x.toFixed(1)} ${from.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${to.x.toFixed(1)} ${to.y.toFixed(1)}`,
    // Exact quadratic Bezier point at t = 0.5
    mx: 0.25 * from.x + 0.5 * cx + 0.25 * to.x,
    my: 0.25 * from.y + 0.5 * cy + 0.25 * to.y,
  };
}

// --- Labels ---------------------------------------------------------------
// Labels are drawn at the same size on screen at every zoom, so how many fit
// depends on the zoom. Everything below is in screen pixels.

export const LABEL_HEIGHT = 22;
const LABEL_GAP = 5;
/** How many labels may lie over circles when there is no free space. */
const MAX_OVERLAID = 6;

export function shortLabel(value: string): string {
  return value.length > 22 ? `${value.slice(0, 21)}…` : value;
}

export function labelWidth(text: string): number {
  return Math.max(48, text.length * 6.7 + 18);
}

export interface PlacedLabel {
  /** Middle of the label, in pixels from its company's centre. */
  dx: number;
  dy: number;
}

interface Box extends Bounds {
  owner: string;
}

/** Finds boxes that overlap another without comparing it to all of them. */
class BoxIndex {
  private readonly cells = new Map<string, Box[]>();

  private *cellsOf({ left, top, right, bottom }: Box) {
    for (let column = Math.floor(left / 96); column <= Math.floor(right / 96); column++) {
      for (let row = Math.floor(top / 96); row <= Math.floor(bottom / 96); row++) {
        yield `${column},${row}`;
      }
    }
  }

  add(box: Box) {
    for (const cell of this.cellsOf(box)) {
      const list = this.cells.get(cell);
      if (list) list.push(box);
      else this.cells.set(cell, [box]);
    }
  }

  overlaps(box: Box): boolean {
    for (const cell of this.cellsOf(box)) {
      for (const other of this.cells.get(cell) ?? []) {
        if (
          other.owner !== box.owner &&
          other.left < box.right &&
          other.right > box.left &&
          other.top < box.bottom &&
          other.bottom > box.top
        ) {
          return true;
        }
      }
    }
    return false;
  }
}

/** Something else written on the map that a label must not cover, in pixels. */
export interface Reserved {
  x: number;
  y: number;
  halfWidth: number;
}

/**
 * Decides which companies show their name. `always` ones do whatever the
 * crowding. The rest, in the order given, only where they cover no other label
 * and no circle. A few of those in `near`, the ones the reader is looking at,
 * may lie over a less important company's circle. A label goes under
 * its circle, else above or to one side, and never past the edge of `area`, the
 * part of the map being shown.
 */
export function placeLabels(
  nodes: readonly Pick<GraphNode, 'id' | 'name' | 'radius'>[],
  positions: ReadonlyMap<string, Point>,
  area: Bounds,
  units: number,
  always: ReadonlySet<string>,
  near: ReadonlySet<string> = always,
  reserved: readonly Reserved[] = [],
): Map<string, PlacedLabel> {
  const circles = new BoxIndex();
  const nearCircles = new BoxIndex();
  const labels = new BoxIndex();
  const placed = new Map<string, PlacedLabel>();
  const left = area.left / units;
  const right = area.right / units;
  const top = area.top / units;
  const bottom = area.bottom / units;

  for (const node of nodes) {
    const { x, y } = positions.get(node.id)!;
    const r = node.radius / units;
    const box = {
      left: x / units - r,
      right: x / units + r,
      top: y / units - r,
      bottom: y / units + r,
      owner: node.id,
    };
    circles.add(box);
    if (near.has(node.id) || always.has(node.id)) nearCircles.add(box);
  }
  for (const { x, y, halfWidth } of reserved) {
    labels.add({
      left: x - halfWidth,
      right: x + halfWidth,
      top: y - LABEL_HEIGHT / 2,
      bottom: y + LABEL_HEIGHT / 2,
      owner: '',
    });
  }

  let overlaid = 0;
  const place = (node: (typeof nodes)[number], forced: boolean) => {
    const point = positions.get(node.id)!;
    const x = point.x / units;
    const y = point.y / units;
    const r = node.radius / units;
    const half = labelWidth(shortLabel(node.name)) / 2;
    if (x < left || x > right || y < top || y > bottom) return;
    const middle = Math.min(right - half - 2, Math.max(left + half + 2, x));
    const away = r + LABEL_GAP + LABEL_HEIGHT / 2;
    const beside = r + LABEL_GAP + half;
    const spots = [
      { cx: middle, cy: y + away },
      { cx: middle, cy: y - away },
      { cx: x + beside, cy: y },
      { cx: x - beside, cy: y },
    ]
      .filter(
        ({ cx, cy }) =>
          cx - half >= left &&
          cx + half <= right &&
          cy - LABEL_HEIGHT / 2 >= top &&
          cy + LABEL_HEIGHT / 2 <= bottom,
      )
      .map(({ cx, cy }) => ({
        cx,
        cy,
        box: {
          left: cx - half - 2,
          right: cx + half + 2,
          top: cy - LABEL_HEIGHT / 2 - 1,
          bottom: cy + LABEL_HEIGHT / 2 + 1,
          owner: node.id,
        },
      }));
    const free = spots.filter(({ box }) => !labels.overlaps(box));
    let spot = free.find(({ box }) => !circles.overlaps(box));
    if (!spot && (forced || (near.has(node.id) && overlaid < MAX_OVERLAID))) {
      spot = free.find(({ box }) => !nearCircles.overlaps(box));
      if (spot) overlaid++;
    }
    if (!spot && forced) spot = free[0] ?? spots[0];
    if (!spot) return;
    labels.add(spot.box);
    placed.set(node.id, { dx: spot.cx - x, dy: spot.cy - y });
  };

  for (const node of nodes) if (always.has(node.id)) place(node, true);
  for (const node of nodes) if (!always.has(node.id)) place(node, false);
  return placed;
}

/**
 * Rounds the zoom up to a nearby step. Labels placed for the rounded value
 * have a little room to spare at the real one, and stay put while it changes.
 */
export function zoomStep(units: number): number {
  return 2 ** (Math.ceil(Math.log2(units) * 6) / 6);
}
