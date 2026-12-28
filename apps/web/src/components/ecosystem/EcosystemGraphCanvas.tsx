'use client';

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';
import { useTranslations } from 'next-intl';
import { Crosshair, Maximize2, Minus, Plus } from 'lucide-react';
import type { EcosystemGraph, GraphEdge, GraphNode } from '@/src/lib/ecosystem/types';
import {
  arcGeometry,
  clampCamera,
  companyInDirection,
  frame,
  placeLabels,
  toMap,
  unitsPerPixel,
  viewHeight,
  visibleArea,
  wholeMap,
  zoomAt,
  zoomStep,
  type Camera,
  type Point,
  type Reserved,
  type Size,
} from './map-geometry';
import {
  MapBackdrop,
  MapEdge,
  MapLabel,
  MapNode,
  MapTerritories,
  MinimapScene,
  type EdgeKind,
  type Territory,
} from './MapScene';
import {
  computeHubIds,
  groupName,
  groupTone,
  isolate,
  matchesGroup,
  type GroupFilter,
} from './ecosystem-visuals';

export type GraphLens = 'focus' | 'full';

/** Roughly the desktop stage, until the real one has been measured in the browser. */
const EXPECTED_STAGE: Size = { width: 700, height: 476 };
/** Groups that get their own patch of colour, and how many of those are named. */
const MAX_TERRITORIES = 12;
const MAX_NAMED_TERRITORIES = 6;
/** Below this many pixels the whole map is too small to read, so it opens on the selected company. */
const NARROW_STAGE = 480;
/** A match percentage needs this much line between two circles to sit on. */
const ROOM_FOR_BADGE = 48;
/** From here on, companies and lines change at once instead of fading: too many would fade together. */
const DENSE_MAP = 150;
const HOVER_CARD_WIDTH = 236;

function edgeKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function subscribeReducedMotion(callback: () => void) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
  const media = window.matchMedia('(prefers-reduced-motion: reduce)');
  media.addEventListener?.('change', callback);
  return () => media.removeEventListener?.('change', callback);
}

function getReducedMotionSnapshot(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** The whole map, or on a phone the selected company and its matches. */
function openingView(graph: EcosystemGraph, selectedId: string | null, stage: Size): Camera {
  if (stage.width >= NARROW_STAGE || !selectedId) return wholeMap(graph.world);
  const near = new Set([selectedId]);
  for (const { source, target } of graph.edges) {
    if (source === selectedId) near.add(target);
    if (target === selectedId) near.add(source);
  }
  return frame(
    graph.nodes.filter((node) => near.has(node.id)),
    graph.world,
    stage,
    70,
  );
}

export function EcosystemGraphCanvas({
  graph,
  selectedId,
  comparedId,
  filteredIds,
  group,
  focusRequest,
  onSelect,
  onCompareEdge,
  onResetFilters,
}: {
  graph: EcosystemGraph;
  selectedId: string | null;
  comparedId: string | null;
  filteredIds: ReadonlySet<string>;
  group: GroupFilter;
  focusRequest?: { id: string; nonce: number } | null;
  onSelect: (id: string) => void;
  onCompareEdge: (sourceId: string, targetId: string) => void;
  onResetFilters?: () => void;
}) {
  const t = useTranslations('ecosystem');
  const hintId = useId();
  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    () => false,
  );
  const { world } = graph;

  const svgRef = useRef<SVGSVGElement>(null);
  const rafRef = useRef<number | null>(null);
  const [stage, setStage] = useState<Size>(EXPECTED_STAGE);
  const [measured, setMeasured] = useState(false);
  const [camera, setCamera] = useState<Camera>(() => wholeMap(world));
  const cameraRef = useRef(camera);
  const [lens, setLens] = useState<GraphLens>('focus');
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [hoveredEdgeKey, setHoveredEdgeKey] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [draggedPositions, setDraggedPositions] = useState<Record<string, Point>>({});

  // A press that turned into a drag must not also count as a click, and a tap
  // must not leave the hover card behind.
  const drag = useRef<
    | { kind: 'pan'; pointer: Point; from: Camera; moved: boolean }
    | { kind: 'node'; pointer: Point; id: string; from: Point; moved: boolean }
    | null
  >(null);
  const justDragged = useRef(false);
  const touching = useRef(false);

  // The map grows and shrinks with its companies. Start from the whole of the new one.
  const [knownWorld, setKnownWorld] = useState(world);
  if (knownWorld.width !== world.width || knownWorld.height !== world.height) {
    setKnownWorld(world);
    setCamera(openingView(graph, selectedId, stage));
  }

  // Everything that moves the view starts from where it is now.
  useEffect(() => {
    cameraRef.current = camera;
  }, [camera]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect;
      if (width && height) {
        setStage({ width, height });
        setMeasured(true);
      }
    });
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);

  // The server cannot know how wide the map will be. Once it is known, open it accordingly.
  const [opened, setOpened] = useState(false);
  if (measured && !opened) {
    setOpened(true);
    if (stage.width < NARROW_STAGE) setCamera(openingView(graph, selectedId, stage));
  }

  const cancelAnimation = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);
  useEffect(() => cancelAnimation, [cancelAnimation]);

  const moveTo = useCallback((next: Camera) => {
    cameraRef.current = next;
    setCamera(next);
  }, []);

  const glideTo = useCallback(
    (wanted: Camera) => {
      cancelAnimation();
      const target = clampCamera(wanted, world);
      const from = cameraRef.current;
      const startTime = performance.now();
      const duration = reducedMotion ? 0 : 220;

      const step = (now: number) => {
        const progress = duration === 0 ? 1 : Math.min(1, (now - startTime) / duration);
        // Smooth cubic-out ease matching cubic-bezier(0.2, 0.8, 0.2, 1)
        const eased = 1 - Math.pow(1 - progress, 3);
        moveTo({
          cx: from.cx + (target.cx - from.cx) * eased,
          cy: from.cy + (target.cy - from.cy) * eased,
          w: from.w + (target.w - from.w) * eased,
        });
        rafRef.current = progress < 1 ? requestAnimationFrame(step) : null;
      };
      rafRef.current = requestAnimationFrame(step);
    },
    [cancelAnimation, moveTo, reducedMotion, world],
  );

  // Precompute all graph lookups with Map / Set for O(1) render access
  const nodeById = useMemo(
    () => new Map(graph.nodes.map((node) => [node.id, node])),
    [graph.nodes],
  );
  const groupById = useMemo(
    () => new Map(graph.groups.map((entry) => [entry.id, entry])),
    [graph.groups],
  );
  const hubIds = useMemo(() => computeHubIds(graph.nodes), [graph.nodes]);

  const adjacency = useMemo(() => {
    const map = new Map<string, Map<string, GraphEdge>>();
    for (const node of graph.nodes) {
      map.set(node.id, new Map());
    }
    for (const edge of graph.edges) {
      if (!nodeById.has(edge.source) || !nodeById.has(edge.target)) continue;
      map.get(edge.source)?.set(edge.target, edge);
      map.get(edge.target)?.set(edge.source, edge);
    }
    return map;
  }, [graph.nodes, graph.edges, nodeById]);

  const positions = useMemo(
    () =>
      new Map<string, Point>(
        graph.nodes.map((node) => [node.id, draggedPositions[node.id] ?? { x: node.x, y: node.y }]),
      ),
    [graph.nodes, draggedPositions],
  );

  const anchorId = hoveredNodeId ?? selectedId;

  // 1-hop neighbours & 2nd-degree warm bridge paths from the active anchor
  const { directIds, secondDegreeIds, bridgeKeys } = useMemo(() => {
    const direct = new Set<string>(anchorId ? adjacency.get(anchorId)?.keys() : []);
    const second = new Set<string>();
    const bridges = new Set<string>();
    for (const viaId of direct) {
      for (const id of adjacency.get(viaId)?.keys() ?? []) {
        if (id === anchorId || direct.has(id)) continue;
        bridges.add(edgeKey(viaId, id));
        second.add(id);
      }
    }
    return { directIds: direct, secondDegreeIds: second, bridgeKeys: bridges };
  }, [anchorId, adjacency]);

  const comparedEdgeKey = selectedId && comparedId ? edgeKey(selectedId, comparedId) : null;

  // --- What is drawn, and how strongly ---

  const units = unitsPerPixel(camera, world, stage);
  const labelUnits = zoomStep(units);

  const territories = useMemo(
    () =>
      graph.groups
        .filter((entry) => entry.members > 2)
        .sort((a, b) => b.members - a.members || a.id - b.id)
        .filter((entry, rank) => rank < MAX_TERRITORIES || entry.id === group)
        .map((entry): Territory => {
          const points = graph.nodes
            .filter((node) => node.group === entry.id)
            .map((node) => ({ ...positions.get(node.id)!, radius: node.radius }));
          const cx = points.reduce((sum, pt) => sum + pt.x, 0) / points.length;
          const cy = points.reduce((sum, pt) => sum + pt.y, 0) / points.length;
          return {
            id: entry.id,
            // The full name is on the filter above. Here the first word of it has to do.
            label: groupName(entry, t).split(' · ')[0]!,
            cx,
            cy,
            radius:
              Math.max(...points.map((pt) => Math.hypot(pt.x - cx, pt.y - cy) + pt.radius)) + 34,
            tone: groupTone(entry.id),
            dimmed: group !== 'all' && group !== entry.id,
          };
        }),
    [graph.groups, graph.nodes, positions, group, t],
  );
  /** The selected company's matches: with it, what the reader is looking at. */
  const nearIds = useMemo(
    () => new Set(selectedId ? adjacency.get(selectedId)?.keys() : []),
    [selectedId, adjacency],
  );
  const namedTerritories = useMemo(() => {
    const inFront = graph.nodes.filter((node) => node.id === selectedId || nearIds.has(node.id));
    // Names that would run into each other are left out, smallest groups first.
    const named = new Map<number, Reserved>();
    for (const { id, label, cx, cy, radius } of territories) {
      const spot = {
        x: cx / labelUnits,
        y: (cy - radius) / labelUnits + 10,
        halfWidth: label.length * 4.2 + 6,
      };
      if (spot.y < 12 || spot.x < spot.halfWidth) continue;
      if (spot.x + spot.halfWidth > world.width / labelUnits) continue;
      const clear = [...named.values()].every(
        (other) =>
          Math.abs(other.y - spot.y) > 20 ||
          Math.abs(other.x - spot.x) > other.halfWidth + spot.halfWidth,
      );
      if (!clear) continue;
      const covered = inFront.some((node) => {
        const { x, y } = positions.get(node.id)!;
        const r = node.radius / labelUnits + 6;
        return (
          Math.abs(x / labelUnits - spot.x) < spot.halfWidth + r &&
          Math.abs(y / labelUnits - spot.y) < 8 + r
        );
      });
      if (covered) continue;
      named.set(id, spot);
      if (named.size === (stage.width < NARROW_STAGE ? 3 : MAX_NAMED_TERRITORIES)) break;
    }
    return named;
  }, [
    territories,
    labelUnits,
    world.width,
    stage.width,
    graph.nodes,
    selectedId,
    nearIds,
    positions,
  ]);

  const arcs = useMemo(
    () =>
      graph.edges.flatMap((edge) => {
        const from = positions.get(edge.source);
        const to = positions.get(edge.target);
        if (!from || !to) return [];
        const key = edgeKey(edge.source, edge.target);
        // How much of the line shows between the two circles.
        const open =
          Math.hypot(from.x - to.x, from.y - to.y) -
          nodeById.get(edge.source)!.radius -
          nodeById.get(edge.target)!.radius;
        return [{ edge, key, open, geometry: arcGeometry(from, to, key) }];
      }),
    [graph.edges, nodeById, positions],
  );

  // Names are arranged for the part of the map being shown, once it stops
  // moving. Rearranging them on every frame would make them jump about.
  const [settled, setSettled] = useState(camera);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(camera), 120);
    return () => clearTimeout(timer);
  }, [camera]);
  const area = useMemo(() => visibleArea(settled, world, stage), [settled, world, stage]);

  const labels = useMemo(() => {
    const always = new Set(selectedId ? [selectedId] : []);
    const rank = (node: GraphNode) => (node.id === comparedId ? 0 : nearIds.has(node.id) ? 1 : 2);
    const ordered = graph.nodes
      .filter((node) => filteredIds.has(node.id) || always.has(node.id))
      .sort((a, b) => rank(a) - rank(b));
    const badge = arcs.find(
      ({ key, open }) => key === comparedEdgeKey && open / labelUnits > ROOM_FOR_BADGE,
    )?.geometry;
    return placeLabels(ordered, positions, area, labelUnits, always, nearIds, [
      ...(badge ? [{ x: badge.mx / labelUnits, y: badge.my / labelUnits, halfWidth: 22 }] : []),
      ...namedTerritories.values(),
    ]);
  }, [
    graph.nodes,
    nearIds,
    selectedId,
    comparedId,
    comparedEdgeKey,
    filteredIds,
    positions,
    area,
    labelUnits,
    arcs,
    namedTerritories,
  ]);

  const hoveredLabel = useMemo(() => {
    const node = hoveredNodeId ? nodeById.get(hoveredNodeId) : undefined;
    if (!node || labels.has(node.id)) return null;
    const spot = placeLabels([node], positions, area, labelUnits, new Set([node.id]));
    const place = spot.get(node.id);
    return place ? { node, ...place } : null;
  }, [hoveredNodeId, nodeById, labels, positions, area, labelUnits]);

  const focusing = lens === 'focus' && anchorId !== null;

  // Connections of companies the filters leave out are not drawn.
  const shownArcs = useMemo(
    () => arcs.filter(({ edge }) => filteredIds.has(edge.source) && filteredIds.has(edge.target)),
    [arcs, filteredIds],
  );
  const backdrop = useMemo(
    () => shownArcs.map(({ geometry }) => geometry.d).join(' '),
    [shownArcs],
  );

  /** Null when the backdrop is all this connection gets. */
  const kindOf = (edge: GraphEdge, key: string): EdgeKind | null => {
    if (key === comparedEdgeKey) return 'compared';
    if (edge.source === anchorId || edge.target === anchorId) return 'direct';
    if (bridgeKeys.has(key)) return 'bridge';
    return focusing ? null : 'ambient';
  };

  const opacityOf = (id: string): number => {
    if (!filteredIds.has(id)) return 0.22;
    if (!focusing || id === selectedId || id === anchorId || directIds.has(id)) return 1;
    return secondDegreeIds.has(id) ? 0.78 : 0.3;
  };

  // The Tab key stops at one company: the last one visited, else the selected one.
  const reachableId = useMemo(() => {
    for (const id of [focusedId, selectedId]) if (id && filteredIds.has(id)) return id;
    return graph.nodes.find((node) => filteredIds.has(node.id))?.id ?? null;
  }, [focusedId, selectedId, filteredIds, graph.nodes]);

  // --- Moving the view ---

  const fitMap = useCallback(() => {
    if (group === 'all') {
      glideTo(wholeMap(world));
      return;
    }
    const members = graph.nodes.filter((node) => matchesGroup(node, group, groupById));
    glideTo(
      frame(
        members.map((node) => positions.get(node.id)!),
        world,
        stage,
        80,
      ),
    );
  }, [group, glideTo, world, stage, graph.nodes, groupById, positions]);

  // Auto-frame when switching group pills
  const previousGroupRef = useRef<GroupFilter>(group);
  useEffect(() => {
    if (previousGroupRef.current === group) return;
    previousGroupRef.current = group;
    fitMap();
  }, [group, fitMap]);

  const centerOn = useCallback(
    (id: string, widest: number) => {
      const point = positions.get(id);
      if (!point) return;
      glideTo({ cx: point.x, cy: point.y, w: Math.min(cameraRef.current.w, widest) });
    },
    [positions, glideTo],
  );

  /** Follows a company that was chosen, by keyboard or in the directory, outside the current view. */
  const bringIntoView = useCallback(
    (id: string) => {
      const point = positions.get(id);
      if (!point) return;
      const { cx, cy, w } = cameraRef.current;
      const h = viewHeight(cameraRef.current, world);
      if (Math.abs(point.x - cx) > w * 0.45 || Math.abs(point.y - cy) > h * 0.42) {
        glideTo({ cx: point.x, cy: point.y, w });
      }
    },
    [positions, world, glideTo],
  );
  const previousSelectedRef = useRef(selectedId);
  useEffect(() => {
    if (previousSelectedRef.current === selectedId) return;
    previousSelectedRef.current = selectedId;
    if (selectedId) bringIntoView(selectedId);
  }, [selectedId, bringIntoView]);

  // Smooth glide when inspector quick-focus requests focusing a company
  const lastFocusNonceRef = useRef<number>(0);
  useEffect(() => {
    if (!focusRequest || focusRequest.nonce === lastFocusNonceRef.current) return;
    lastFocusNonceRef.current = focusRequest.nonce;
    centerOn(focusRequest.id, 560);
  }, [focusRequest, centerOn]);

  const zoomBy = (factor: number) =>
    glideTo(zoomAt(cameraRef.current, world, stage, factor, { x: 0, y: 0 }));

  // Ctrl / Cmd + wheel, trackpad pinch and two fingers zoom. A plain wheel and
  // one finger are left to the browser, so the page scrolls past the map.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const fromMiddle = (x: number, y: number): Point => {
      const rect = svg.getBoundingClientRect();
      return { x: x - rect.left - rect.width / 2, y: y - rect.top - rect.height / 2 };
    };

    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      cancelAnimation();
      // A mouse wheel arrives in big steps and a trackpad pinch in tiny ones.
      const factor = Math.exp(-Math.max(-15, Math.min(15, event.deltaY)) * 0.01);
      moveTo(
        zoomAt(cameraRef.current, world, stage, factor, fromMiddle(event.clientX, event.clientY)),
      );
    };

    let pinch: { held: Point; distance: number; from: Camera } | null = null;
    const fingers = ([a, b]: TouchList) => ({
      middle: fromMiddle((a!.clientX + b!.clientX) / 2, (a!.clientY + b!.clientY) / 2),
      distance: Math.max(1, Math.hypot(a!.clientX - b!.clientX, a!.clientY - b!.clientY)),
    });
    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 2) {
        pinch = null;
        return;
      }
      if (event.cancelable) event.preventDefault();
      cancelAnimation();
      const { middle, distance } = fingers(event.touches);
      const from = cameraRef.current;
      pinch = { held: toMap(from, unitsPerPixel(from, world, stage), middle), distance, from };
    };
    const onTouchMove = (event: TouchEvent) => {
      // Not cancelable means the browser is already scrolling with these fingers.
      if (!pinch || event.touches.length !== 2 || !event.cancelable) return;
      event.preventDefault();
      const { middle, distance } = fingers(event.touches);
      const { w } = clampCamera(
        { ...pinch.from, w: (pinch.from.w * pinch.distance) / distance },
        world,
      );
      const units = unitsPerPixel({ ...pinch.from, w }, world, stage);
      moveTo(
        clampCamera(
          { cx: pinch.held.x - middle.x * units, cy: pinch.held.y - middle.y * units, w },
          world,
        ),
      );
    };
    const onTouchEnd = () => {
      pinch = null;
    };

    const active = { passive: false } as const;
    svg.addEventListener('wheel', onWheel, active);
    svg.addEventListener('touchstart', onTouchStart, active);
    svg.addEventListener('touchmove', onTouchMove, active);
    svg.addEventListener('touchend', onTouchEnd);
    svg.addEventListener('touchcancel', onTouchEnd);
    return () => {
      svg.removeEventListener('wheel', onWheel);
      svg.removeEventListener('touchstart', onTouchStart);
      svg.removeEventListener('touchmove', onTouchMove);
      svg.removeEventListener('touchend', onTouchEnd);
      svg.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [cancelAnimation, moveTo, world, stage]);

  // Dragging with a mouse or pen: the map from anywhere, or a single company.
  const handlePointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    touching.current = event.pointerType === 'touch';
    justDragged.current = false;
    if (touching.current || event.button !== 0) return;
    cancelAnimation();
    const pointer = { x: event.clientX, y: event.clientY };
    const id = (event.target as Element).closest('[data-node]')?.getAttribute('data-node');
    const from = id ? positions.get(id) : undefined;
    drag.current =
      id && from
        ? { kind: 'node', pointer, id, from, moved: false }
        : { kind: 'pan', pointer, from: cameraRef.current, moved: false };
  };

  const handlePointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const current = drag.current;
    if (!current) return;
    const dx = event.clientX - current.pointer.x;
    const dy = event.clientY - current.pointer.y;
    if (!current.moved) {
      if (Math.hypot(dx, dy) <= 4) return;
      current.moved = true;
      // Only now: capturing at once would take the click away from the company.
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }
    if (current.kind === 'pan') {
      const scale = unitsPerPixel(current.from, world, stage);
      moveTo(
        clampCamera(
          {
            ...current.from,
            cx: current.from.cx - dx * scale,
            cy: current.from.cy - dy * scale,
          },
          world,
        ),
      );
      return;
    }
    const inside = (value: number, full: number) => Math.min(full - 40, Math.max(40, value));
    const next = {
      x: inside(current.from.x + dx * units, world.width),
      y: inside(current.from.y + dy * units, world.height),
    };
    setDraggedPositions((previous) => ({ ...previous, [current.id]: next }));
  };

  const handlePointerUp = () => {
    justDragged.current = drag.current?.moved ?? false;
    drag.current = null;
  };

  const handleHoverNode = useCallback((id: string | null) => {
    if (touching.current || drag.current?.moved) return;
    setHoveredNodeId(id);
  }, []);
  const handleHoverEdge = useCallback((key: string | null) => {
    if (touching.current || drag.current?.moved) return;
    setHoveredEdgeKey(key);
  }, []);

  // The parent passes new functions on every render. The map's parts are given
  // ones that never change, or none of them could be skipped.
  const callbacks = useRef({ onSelect, onCompareEdge });
  useEffect(() => {
    callbacks.current = { onSelect, onCompareEdge };
  });
  const handleSelectNode = useCallback((id: string) => {
    if (!justDragged.current) callbacks.current.onSelect(id);
  }, []);
  const handleCompare = useCallback((edge: GraphEdge) => {
    if (!justDragged.current) callbacks.current.onCompareEdge(edge.source, edge.target);
  }, []);

  const handleFocusNode = useCallback(
    (id: string, byKeyboard: boolean) => {
      setFocusedId(id);
      if (!byKeyboard) return;
      setHoveredNodeId(id);
      bringIntoView(id);
    },
    [bringIntoView],
  );

  const handleKeyDown = (event: ReactKeyboardEvent<SVGSVGElement>) => {
    const id = (event.target as Element).closest('[data-node]')?.getAttribute('data-node');
    if (!id) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect(id);
      return;
    }
    if (
      event.key !== 'ArrowLeft' &&
      event.key !== 'ArrowRight' &&
      event.key !== 'ArrowUp' &&
      event.key !== 'ArrowDown'
    ) {
      return;
    }
    event.preventDefault();
    const shown = new Map([...positions].filter(([other]) => filteredIds.has(other)));
    shown.set(id, positions.get(id)!);
    const next = companyInDirection(id, event.key, shown);
    if (next) {
      event.currentTarget
        .querySelector<SVGGElement>(`[data-node=${JSON.stringify(next)}]`)
        ?.focus({ preventScroll: true });
    }
  };

  const handleBackgroundDoubleClick = (event: ReactMouseEvent<SVGSVGElement>) => {
    const target = event.target as Element;
    if (target.closest('[data-node]') || target.closest('[data-edge]')) return;
    fitMap();
  };

  const handleMinimapClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    glideTo({
      ...cameraRef.current,
      cx: ((event.clientX - rect.left) / rect.width) * world.width,
      cy: ((event.clientY - rect.top) / rect.height) * world.height,
    });
  };

  // How the pointed-at company relates to the selected one
  const hoveredCard = useMemo(() => {
    const node = hoveredNodeId ? nodeById.get(hoveredNodeId) : undefined;
    if (!node) return null;
    const own = adjacency.get(node.id)!;
    const direct = selectedId ? own.get(selectedId) : undefined;
    const via =
      selectedId && !direct && node.id !== selectedId
        ? [...(adjacency.get(selectedId)?.keys() ?? [])].find((id) => own.has(id))
        : undefined;
    return {
      node,
      directScore: direct ? Math.round(direct.score * 100) : null,
      viaName: via ? (nodeById.get(via)?.name ?? null) : null,
      connectionCount: own.size,
      groupLabel: groupName(groupById.get(node.group), t),
      tone: groupTone(node.group),
    };
  }, [hoveredNodeId, nodeById, adjacency, selectedId, groupById, t]);

  const cardPlace = (node: GraphNode): CSSProperties => {
    const point = positions.get(node.id)!;
    const x = (point.x - camera.cx) / units + stage.width / 2;
    const y = (point.y - camera.cy) / units + stage.height / 2;
    const beside = node.radius / units + 14;
    const fits = x + beside + HOVER_CARD_WIDTH < stage.width;
    return {
      left: Math.max(8, fits ? x + beside : x - beside - HOVER_CARD_WIDTH),
      top: Math.max(8, Math.min(stage.height - 120, y - 40)),
    };
  };

  const height = viewHeight(camera, world);
  const isZoomedIn = camera.w < world.width * 0.92;
  const noMatches = graph.nodes.length > 0 && filteredIds.size === 0;
  const badges = shownArcs.filter(
    ({ key, open }) =>
      key === hoveredEdgeKey || (key === comparedEdgeKey && open / labelUnits > ROOM_FOR_BADGE),
  );

  return (
    <div className="eco-stage-shell">
      {/* The controls have their own row, so nothing on the map can end up under them. */}
      <div className="eco-stage-bar">
        <div className="eco-lens-group" role="group" aria-label={t('lensLabel')}>
          <button
            type="button"
            className="eco-lens-btn"
            aria-pressed={lens === 'focus'}
            onClick={() => setLens('focus')}
          >
            {t('lensFocus')}
          </button>
          <button
            type="button"
            className="eco-lens-btn"
            aria-pressed={lens === 'full'}
            onClick={() => setLens('full')}
          >
            {t('lensFull')}
          </button>
        </div>

        <div className="eco-controls-group">
          <button
            type="button"
            className="eco-icon-btn"
            onClick={() => zoomBy(1.4)}
            aria-label={t('zoomIn')}
            title={t('zoomIn')}
          >
            <Plus className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="eco-icon-btn"
            onClick={() => zoomBy(1 / 1.4)}
            aria-label={t('zoomOut')}
            title={t('zoomOut')}
          >
            <Minus className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="eco-icon-btn"
            onClick={() => selectedId && centerOn(selectedId, 540)}
            disabled={!selectedId}
            aria-label={t('centerSelected')}
            title={t('centerSelected')}
          >
            <Crosshair className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="eco-icon-btn"
            onClick={fitMap}
            aria-label={t('fitMap')}
            title={t('fitMap')}
          >
            <Maximize2 className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="eco-stage-viewport">
        <p id={hintId} className="sr-only">
          {t('keyboardHint')}
        </p>

        {/* Main Interactive Constellation SVG */}
        <svg
          ref={svgRef}
          viewBox={`${camera.cx - camera.w / 2} ${camera.cy - height / 2} ${camera.w} ${height}`}
          className="eco-stage-svg"
          style={{ '--eco-unit': units } as CSSProperties}
          role="group"
          aria-label={t('graphLabel')}
          aria-describedby={hintId}
          data-lens={lens}
          data-dense={graph.nodes.length >= DENSE_MAP || undefined}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onKeyDown={handleKeyDown}
          onDoubleClick={handleBackgroundDoubleClick}
        >
          <defs>
            {/* Single emphasis aura for the selected company only (Brand System rule) */}
            <radialGradient id="eco-selected-aura" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#2C5BFF" stopOpacity="0.46" />
              <stop offset="55%" stopColor="#2C5BFF" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#2C5BFF" stopOpacity="0" />
            </radialGradient>
          </defs>

          <MapTerritories territories={territories} named={namedTerritories} />

          <g aria-hidden="true">
            <MapBackdrop path={backdrop} />
            {shownArcs.map(({ edge, key, geometry }) => {
              const kind = kindOf(edge, key);
              return kind === null ? null : (
                <MapEdge
                  key={key}
                  id={key}
                  edge={edge}
                  path={geometry.d}
                  kind={kind}
                  hovered={hoveredEdgeKey === key}
                  lively={!reducedMotion}
                  onHover={handleHoverEdge}
                  onCompare={handleCompare}
                />
              );
            })}
          </g>

          <g>
            {graph.nodes.map((node) => {
              const { x, y } = positions.get(node.id)!;
              return (
                <MapNode
                  key={node.id}
                  node={node}
                  x={x}
                  y={y}
                  ariaLabel={
                    node.headcount
                      ? `${node.name}, ${t('employees', { count: node.headcount })}`
                      : node.name
                  }
                  selected={node.id === selectedId}
                  hovered={node.id === hoveredNodeId}
                  hub={hubIds.has(node.id)}
                  opacity={opacityOf(node.id)}
                  showInitials={node.radius / labelUnits >= 9}
                  reachable={node.id === reachableId}
                  onHover={handleHoverNode}
                  onFocus={handleFocusNode}
                  onSelect={handleSelectNode}
                />
              );
            })}
          </g>

          <g pointerEvents="none" aria-hidden="true">
            {graph.nodes.map((node) => {
              const label = labels.get(node.id);
              if (!label) return null;
              const { x, y } = positions.get(node.id)!;
              return (
                <MapLabel
                  key={node.id}
                  name={node.name}
                  x={x}
                  y={y}
                  dx={label.dx}
                  dy={label.dy}
                  selected={node.id === selectedId}
                  opacity={opacityOf(node.id)}
                />
              );
            })}

            {/* Crisp Midpoint Match Percentage Pills at t = 0.5 of compared / hovered arc */}
            {badges.map(({ key, edge, geometry }) => (
              <g
                key={key}
                transform={`translate(${geometry.mx} ${geometry.my})`}
                data-midpoint-badge="true"
              >
                <g className="eco-screen-size">
                  <rect
                    x={-21}
                    y={-11}
                    width={42}
                    height={22}
                    rx={11}
                    fill="#0B1120"
                    stroke="#2C5BFF"
                    strokeWidth={1.5}
                  />
                  <text y={4} textAnchor="middle" className="eco-midpoint-text">
                    {t('signalScore', { score: Math.round(edge.score * 100) })}
                  </text>
                </g>
              </g>
            ))}

            {hoveredLabel && (
              <MapLabel
                name={hoveredLabel.node.name}
                {...positions.get(hoveredLabel.node.id)!}
                dx={hoveredLabel.dx}
                dy={hoveredLabel.dy}
                selected={false}
                opacity={1}
              />
            )}
          </g>
        </svg>

        {/* Floating Dark Glass Hover Preview Card */}
        {hoveredCard && (
          <div
            className="eco-hover-card"
            data-hover-card="true"
            style={cardPlace(hoveredCard.node)}
          >
            <p className="eco-hover-card-name" dir="auto">
              {hoveredCard.node.name}
            </p>
            <div className="eco-hover-card-meta">
              <span
                className="eco-group-dot"
                style={{ backgroundColor: hoveredCard.tone.fill }}
                aria-hidden="true"
              />
              <bdi>{hoveredCard.groupLabel}</bdi>
              {hoveredCard.node.hqCity && (
                <>
                  <span aria-hidden="true">·</span>
                  <bdi>{hoveredCard.node.hqCity}</bdi>
                </>
              )}
            </div>
            <div className="eco-hover-card-footer">
              <span>{t('connectionsCount', { count: hoveredCard.connectionCount })}</span>
              {hoveredCard.directScore !== null ? (
                <span className="eco-hover-badge">
                  {t('directMatchLabel', { score: hoveredCard.directScore })}
                </span>
              ) : hoveredCard.viaName !== null ? (
                <span className="eco-hover-badge eco-hover-badge--bridge">
                  {t('twoStepVia', { name: isolate(hoveredCard.viaName) })}
                </span>
              ) : null}
            </div>
          </div>
        )}

        {/* Clickable Translucent Radar Minimap (appears when zoomed in) */}
        {isZoomedIn && (
          <div
            className="eco-minimap"
            data-minimap="true"
            role="button"
            tabIndex={0}
            aria-label={t('minimapLabel')}
            onClick={handleMinimapClick}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                fitMap();
              }
            }}
          >
            <svg viewBox={`0 0 ${world.width} ${world.height}`} aria-hidden="true">
              <MinimapScene
                nodes={graph.nodes}
                edges={graph.edges}
                positions={positions}
                world={world}
                selectedId={selectedId}
                filteredIds={filteredIds}
              />
              <rect
                x={camera.cx - camera.w / 2}
                y={camera.cy - height / 2}
                width={camera.w}
                height={height}
                fill="rgba(44, 91, 255, 0.16)"
                stroke="#8DA4FF"
                strokeWidth={1.5}
                vectorEffect="non-scaling-stroke"
              />
            </svg>
          </div>
        )}

        {/* Empty-filter overlay with Show all companies reset */}
        {noMatches && (
          <div className="eco-stage-empty-overlay">
            <h3>{t('noFilterMatchesTitle')}</h3>
            <p>{t('noFilterMatchesDescription')}</p>
            {onResetFilters && (
              <button type="button" className="eco-btn-hero-primary mt-2" onClick={onResetFilters}>
                {t('resetFilters')}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Quiet Stage Legend & Interaction Hint */}
      <div className="eco-stage-footer">
        <div className="eco-legend-items" role="group" aria-label={t('legendTitle')}>
          <span className="eco-legend-item">
            <span className="eco-legend-swatch-direct" aria-hidden="true" />
            {t('legendDirect')}
          </span>
          <span className="eco-legend-item">
            <span className="eco-legend-swatch-bridge" aria-hidden="true" />
            {t('legendBridge')}
          </span>
          <span className="eco-legend-item">
            <span className="eco-legend-swatch-hub" aria-hidden="true" />
            {t('legendHub')}
          </span>
        </div>
        {/* Which one shows is up to the device: see ecosystem.css. */}
        <span className="eco-stage-hint eco-stage-hint--pointer">{t('dragHint')}</span>
        <span className="eco-stage-hint eco-stage-hint--touch">{t('touchHint')}</span>
      </div>
    </div>
  );
}
