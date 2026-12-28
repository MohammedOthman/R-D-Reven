'use client';

import { memo } from 'react';
import type { GraphEdge, GraphNode, MapWorld } from '@/src/lib/ecosystem/types';
import { LABEL_HEIGHT, labelWidth, shortLabel, type PlacedLabel } from './map-geometry';
import { companyMonogram, groupTone, type GroupTone } from './ecosystem-visuals';

/*
 * The parts of the map. Each is memoised and takes plain values, so moving
 * the view redraws none of them and pointing at a company only redraws the
 * ones that change. With 300 companies on the map that is the difference
 * between a smooth pan and a slideshow.
 */

export interface Territory {
  id: number;
  label: string;
  cx: number;
  cy: number;
  radius: number;
  tone: GroupTone;
  dimmed: boolean;
}

export const MapTerritories = memo(function MapTerritories({
  territories,
  named,
}: {
  territories: readonly Territory[];
  named: ReadonlyMap<number, unknown>;
}) {
  return (
    <g pointerEvents="none">
      <defs>
        {territories.map(({ id, tone }) => (
          <radialGradient key={id} id={`eco-terr-${id}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={tone.territory} stopOpacity="0.14" />
            <stop offset="72%" stopColor={tone.territory} stopOpacity="0.045" />
            <stop offset="100%" stopColor={tone.territory} stopOpacity="0" />
          </radialGradient>
        ))}
      </defs>
      {territories.map((territory) => (
        <g
          key={territory.id}
          opacity={territory.dimmed ? 0.22 : 1}
          data-territory={territory.id}
          transform={`translate(${territory.cx} ${territory.cy})`}
        >
          <circle
            r={territory.radius}
            fill={`url(#eco-terr-${territory.id})`}
            stroke={territory.tone.territory}
            strokeOpacity={0.18}
            strokeWidth={1}
            strokeDasharray="3 6"
            vectorEffect="non-scaling-stroke"
          />
          {named.has(territory.id) && (
            <g transform={`translate(0 ${-territory.radius})`}>
              <text className="eco-screen-size eco-territory-label" textAnchor="middle" y={14}>
                {territory.label}
              </text>
            </g>
          )}
        </g>
      ))}
    </g>
  );
});

export type EdgeKind = 'compared' | 'direct' | 'bridge' | 'ambient';

const EDGE_STYLE: Record<
  EdgeKind,
  { stroke: string; opacity: number; width: (score: number) => number; dash?: string }
> = {
  compared: { stroke: '#5B7EFF', opacity: 0.95, width: (score) => 1.8 + score * 2 },
  direct: { stroke: '#2C5BFF', opacity: 0.8, width: (score) => 1.3 + score * 2 },
  bridge: { stroke: '#8FA4C8', opacity: 0.42, width: () => 1, dash: '4 5' },
  ambient: { stroke: '#8FA4C8', opacity: 0.26, width: (score) => 0.8 + score * 1.4 },
};

/** Every connection, barely there, as one shape. Only the ones that matter are drawn again over it. */
export const MapBackdrop = memo(function MapBackdrop({ path }: { path: string }) {
  return (
    <path
      d={path}
      fill="none"
      stroke="#64748B"
      strokeOpacity={0.12}
      strokeWidth={0.8}
      vectorEffect="non-scaling-stroke"
      pointerEvents="none"
      data-edge-kind="backdrop"
    />
  );
});

/**
 * One connection. It can be clicked but takes no keyboard focus: the same
 * comparison is one button away in the list of closest matches.
 */
export const MapEdge = memo(function MapEdge({
  edge,
  id,
  path,
  kind,
  hovered,
  lively,
  onHover,
  onCompare,
}: {
  edge: GraphEdge;
  id: string;
  path: string;
  kind: EdgeKind;
  hovered: boolean;
  lively: boolean;
  onHover: (id: string | null) => void;
  onCompare: (edge: GraphEdge) => void;
}) {
  const bright = kind === 'compared' || hovered;
  const style = EDGE_STYLE[hovered ? 'compared' : kind];
  return (
    <g>
      <path
        d={path}
        fill="none"
        stroke={style.stroke}
        strokeOpacity={style.opacity}
        strokeWidth={style.width(edge.score)}
        strokeDasharray={style.dash}
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
        className="eco-arc"
        data-edge-kind={kind}
        pointerEvents="none"
      />
      {bright && (
        <path
          d={path}
          fill="none"
          stroke="#AEC5FF"
          strokeOpacity={0.85}
          strokeWidth={1.4}
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          className="eco-arc-flow"
          pointerEvents="none"
        />
      )}
      {lively && (bright || kind === 'direct') && (
        <circle
          r={bright ? 3.1 : 2.1}
          fill={bright ? '#FFFFFF' : '#AEC5FF'}
          fillOpacity={bright ? 0.95 : 0.75}
          pointerEvents="none"
        >
          <animateMotion dur={bright ? '2.4s' : '3.6s'} repeatCount="indefinite" path={path} />
        </circle>
      )}
      <path
        d={path}
        fill="none"
        stroke="transparent"
        strokeWidth={12}
        vectorEffect="non-scaling-stroke"
        className="cursor-pointer"
        data-edge={id}
        onMouseEnter={() => onHover(id)}
        onMouseLeave={() => onHover(null)}
        onClick={() => onCompare(edge)}
      />
    </g>
  );
});

export const MapNode = memo(function MapNode({
  node,
  x,
  y,
  ariaLabel,
  selected,
  hovered,
  hub,
  opacity,
  showInitials,
  reachable,
  onHover,
  onFocus,
  onSelect,
}: {
  node: GraphNode;
  x: number;
  y: number;
  ariaLabel: string;
  selected: boolean;
  hovered: boolean;
  hub: boolean;
  opacity: number;
  showInitials: boolean;
  /** The one company the Tab key stops at. The arrow keys move on from there. */
  reachable: boolean;
  onHover: (id: string | null) => void;
  onFocus: (id: string, byKeyboard: boolean) => void;
  onSelect: (id: string) => void;
}) {
  const { radius } = node;
  const tone = groupTone(node.group);
  return (
    <g
      data-node={node.id}
      transform={`translate(${x} ${y})`}
      className="eco-node-group"
      opacity={opacity}
      role="button"
      tabIndex={reachable ? 0 : -1}
      aria-label={ariaLabel}
      aria-pressed={selected}
      onClick={() => onSelect(node.id)}
      onMouseEnter={() => onHover(node.id)}
      onMouseLeave={() => onHover(null)}
      onFocus={(event) => onFocus(node.id, event.currentTarget.matches(':focus-visible'))}
      onBlur={() => onHover(null)}
    >
      {/* Single glowing emphasis aura + breathing focus ring on selected company only */}
      {selected && (
        <>
          <circle r={radius + 26} fill="url(#eco-selected-aura)" pointerEvents="none" />
          <circle
            r={radius + 9}
            fill="none"
            stroke="#8DA4FF"
            strokeWidth={1.6}
            vectorEffect="non-scaling-stroke"
            className="eco-breathe-ring"
            pointerEvents="none"
          />
        </>
      )}

      {/* Subtle dashed orbital ring on top-centrality hubs */}
      {hub && (
        <circle
          r={radius + 5.5}
          fill="none"
          stroke={selected ? '#AEC5FF' : '#8DA4FF'}
          strokeOpacity={selected ? 0.9 : 0.52}
          strokeWidth={1.1}
          strokeDasharray="3 4"
          vectorEffect="non-scaling-stroke"
          pointerEvents="none"
        />
      )}

      <circle
        r={radius}
        fill={tone.fill}
        stroke={selected ? '#FFFFFF' : hovered ? '#AEC5FF' : '#0F1629'}
        strokeWidth={selected ? 2.2 : 1.4}
        vectorEffect="non-scaling-stroke"
        className="eco-node-circle"
      />

      {/* A finger needs more to aim at than a small circle on a wide map. */}
      <circle r={13} className="eco-screen-size" fill="transparent" />

      {showInitials && (
        <text
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={radius * 0.58}
          fill={tone.ink}
          className="eco-node-monogram"
        >
          {companyMonogram(node.name)}
        </text>
      )}
    </g>
  );
});

export const MapLabel = memo(function MapLabel({
  name,
  x,
  y,
  dx,
  dy,
  selected,
  opacity,
}: { name: string; x: number; y: number; selected: boolean; opacity: number } & PlacedLabel) {
  const text = shortLabel(name);
  const width = labelWidth(text);
  return (
    <g transform={`translate(${x} ${y})`} opacity={opacity} data-label={name}>
      <g className="eco-screen-size">
        {/* Dark pill behind the name so crossing lines never reduce legibility */}
        <rect
          x={dx - width / 2}
          y={dy - LABEL_HEIGHT / 2}
          width={width}
          height={LABEL_HEIGHT}
          rx={10}
          fill={selected ? 'rgba(44, 91, 255, 0.95)' : 'rgba(11, 17, 32, 0.88)'}
          stroke={selected ? 'rgba(174, 197, 255, 0.7)' : 'rgba(148, 163, 184, 0.22)'}
          strokeWidth={1}
        />
        <text x={dx} y={dy + 4} textAnchor="middle" className="eco-node-label">
          {text}
        </text>
      </g>
    </g>
  );
});

/** The small overview. Above this many companies its lines would only be a smudge. */
const MINIMAP_LINES_UP_TO = 120;

export const MinimapScene = memo(function MinimapScene({
  nodes,
  edges,
  positions,
  world,
  selectedId,
  filteredIds,
}: {
  nodes: readonly GraphNode[];
  edges: readonly GraphEdge[];
  positions: ReadonlyMap<string, { x: number; y: number }>;
  world: MapWorld;
  selectedId: string | null;
  filteredIds: ReadonlySet<string>;
}) {
  const unit = world.width / 1000;
  const lines =
    nodes.length <= MINIMAP_LINES_UP_TO
      ? edges.map(({ source, target }) => {
          const from = positions.get(source);
          const to = positions.get(target);
          return from && to ? `M${from.x} ${from.y}L${to.x} ${to.y}` : '';
        })
      : [];
  return (
    <>
      <path d={lines.join('')} stroke="#64748B" strokeOpacity={0.35} strokeWidth={3 * unit} />
      {nodes.map((node) => {
        const point = positions.get(node.id)!;
        const selected = node.id === selectedId;
        return (
          <circle
            key={node.id}
            cx={point.x}
            cy={point.y}
            r={selected ? 18 * unit : Math.max(11, 7 * unit)}
            fill={selected ? '#FFFFFF' : groupTone(node.group).fill}
            opacity={filteredIds.has(node.id) ? 0.95 : 0.25}
          />
        );
      })}
    </>
  );
});
