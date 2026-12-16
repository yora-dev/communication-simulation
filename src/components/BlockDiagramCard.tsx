import React, { useState } from 'react';
import { ArrowDown, ChevronLeft, ChevronRight } from 'lucide-react';

export type DiagramTone = 'slate' | 'sky' | 'emerald' | 'violet' | 'amber' | 'rose';
export type DiagramNodeKind = 'block' | 'summer' | 'mixer' | 'comparator';

export type DiagramGlyph =
  | 'wave'
  | 'oscillator'
  | 'lpf'
  | 'bpf'
  | 'hpf'
  | 'amp'
  | 'diode'
  | 'pll'
  | 'vco'
  | 'diff'
  | 'integ'
  | 'sampler'
  | 'quantizer'
  | 'encoder'
  | 'fft'
  | 'ifft'
  | 'antenna'
  | 'noise'
  | 'delay'
  | 'constellation'
  | 'codec'
  | 'threshold';

export interface DiagramNode {
  id: string;
  title: string;
  metric?: string;
  subtext?: string;
  formula?: string;
  domain?: string;
  glyph?: DiagramGlyph;
  kind?: DiagramNodeKind;
  tone?: DiagramTone;
  arrowLabel?: string; // Primary label above arrow leaving this node
  arrowSubLabel?: string; // Secondary detail below arrow leaving this node
  detailTitle: string;
  detailText: string;
}

export interface DiagramSideBranch {
  targetNodeId: string; // Node above which/into which the vertical branch connects
  id: string;
  title: string;
  metric?: string;
  subtext?: string;
  formula?: string;
  glyph?: DiagramGlyph;
  tone?: DiagramTone;
  direction?: 'up_to_target' | 'down_from_target';
  detailTitle: string;
  detailText: string;
}

export interface DiagramFeedbackLoop {
  fromNodeId: string;
  toNodeId: string;
  id: string;
  title: string;
  metric?: string;
  formula?: string;
  tone?: DiagramTone;
  detailTitle: string;
  detailText: string;
}

export interface BlockDiagramCardProps {
  title: string;
  subtitle?: string;
  rightBadge?: string;
  nodes: DiagramNode[];
  sideBranches?: DiagramSideBranch[];
  feedbackLoops?: DiagramFeedbackLoop[];
  secondaryBranch?: {
    label: string;
    nodes: DiagramNode[];
  };
  primaryBranchLabel?: string;
  defaultSelectedId?: string;
}

const TONE_PALETTE: Record<
  DiagramTone,
  { fill: string; stroke: string; metric: string; sub: string; glyph: string }
> = {
  slate: { fill: '#F8FAFC', stroke: '#64748B', metric: '#334155', sub: '#475569', glyph: '#64748B' },
  sky: { fill: '#F0F9FF', stroke: '#0284C7', metric: '#0369A1', sub: '#075985', glyph: '#0284C7' },
  emerald: { fill: '#ECFDF5', stroke: '#059669', metric: '#047857', sub: '#065F46', glyph: '#059669' },
  violet: { fill: '#F5F3FF', stroke: '#7C3AED', metric: '#6D28D9', sub: '#5B21B6', glyph: '#7C3AED' },
  amber: { fill: '#FFFBEB', stroke: '#D97706', metric: '#B45309', sub: '#92400E', glyph: '#D97706' },
  rose: { fill: '#FFF1F2', stroke: '#E11D48', metric: '#BE123C', sub: '#9F1239', glyph: '#E11D48' },
};

function inferGlyph(title: string, id: string): DiagramGlyph {
  const s = `${id} ${title}`.toLowerCase();
  if (s.includes('ifft')) return 'ifft';
  if (s.includes('fft')) return 'fft';
  if (s.includes('osc') || s.includes('carrier')) return 'oscillator';
  if (s.includes('vco')) return 'vco';
  if (s.includes('pll') || s.includes('costas')) return 'pll';
  if (s.includes('bpf') || s.includes('bandpass') || s.includes('preselector') || s.includes('carson')) return 'bpf';
  if (s.includes('pre-emphasis') || s.includes('hpf') || s.includes('highpass')) return 'hpf';
  if (s.includes('lpf') || s.includes('de-emphasis') || s.includes('sinc') || s.includes('dac') || s.includes('filter')) return 'lpf';
  if (s.includes('diode') || s.includes('envelope') || s.includes('discrim')) return 'diode';
  if (s.includes('lna') || s.includes('amp') || s.includes('agc') || s.includes('eirp') || s.includes('tx output')) return 'amp';
  if (s.includes('quant') || s.includes('1-bit')) return 'quantizer';
  if (s.includes('samp') || s.includes('pam') || s.includes('pwm') || s.includes('ppm') || s.includes('clock')) return 'sampler';
  if (s.includes('encod') || s.includes('bits') || s.includes('s/p') || s.includes('p/s')) return 'encoder';
  if (s.includes('constel') || s.includes('mapper') || s.includes('qpsk') || s.includes('bpsk') || s.includes('qam') || s.includes('ml')) return 'constellation';
  if (s.includes('dct') || s.includes('codec') || s.includes('video') || s.includes('decod')) return 'codec';
  if (s.includes('integ') || s.includes('accum')) return 'integ';
  if (s.includes('diff')) return 'diff';
  if (s.includes('predict') || s.includes('delay') || s.includes('cp')) return 'delay';
  if (s.includes('noise') || s.includes('awgn') || s.includes('loss') || s.includes('fspl')) return 'noise';
  if (s.includes('ant')) return 'antenna';
  if (s.includes('sensit') || s.includes('margin') || s.includes('thresh')) return 'threshold';
  return 'wave';
}

const renderBlockGlyph = (glyph: DiagramGlyph, x: number, y: number, color: string) => {
  switch (glyph) {
    case 'lpf':
      return (
        <g stroke={color} strokeWidth="1.3" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d={`M ${x} ${y + 3} L ${x + 8} ${y + 3} Q ${x + 12} ${y + 3} ${x + 16} ${y + 11}`} />
          <line x1={x} y1={y + 12} x2={x + 17} y2={y + 12} strokeOpacity="0.35" strokeWidth="1" />
        </g>
      );
    case 'hpf':
      return (
        <g stroke={color} strokeWidth="1.3" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d={`M ${x} ${y + 11} Q ${x + 5} ${y + 3} ${x + 9} ${y + 3} L ${x + 16} ${y + 3}`} />
          <line x1={x} y1={y + 12} x2={x + 17} y2={y + 12} strokeOpacity="0.35" strokeWidth="1" />
        </g>
      );
    case 'bpf':
      return (
        <g stroke={color} strokeWidth="1.3" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d={`M ${x} ${y + 11} Q ${x + 4} ${y + 2} ${x + 8.5} ${y + 2} Q ${x + 13} ${y + 2} ${x + 17} ${y + 11}`} />
          <line x1={x} y1={y + 12} x2={x + 17} y2={y + 12} strokeOpacity="0.35" strokeWidth="1" />
        </g>
      );
    case 'oscillator':
    case 'vco':
      return (
        <g stroke={color} strokeWidth="1.2" fill="none">
          <circle cx={x + 8.5} cy={y + 6.5} r="6.5" />
          <path d={`M ${x + 4} ${y + 6.5} Q ${x + 6.2} ${y + 2.5} ${x + 8.5} ${y + 6.5} T ${x + 13} ${y + 6.5}`} />
        </g>
      );
    case 'amp':
      return (
        <g stroke={color} strokeWidth="1.25" fill="none" strokeLinejoin="round">
          <polygon points={`${x + 2},${y + 1} ${x + 2},${y + 12} ${x + 15},${y + 6.5}`} />
        </g>
      );
    case 'diode':
      return (
        <g stroke={color} strokeWidth="1.2" fill="none" strokeLinejoin="round">
          <polygon points={`${x + 2},${y + 2} ${x + 2},${y + 11} ${x + 10},${y + 6.5}`} />
          <line x1={x + 10} y1={y + 2} x2={x + 10} y2={y + 11} />
          <line x1={x + 10} y1={y + 6.5} x2={x + 16} y2={y + 6.5} />
        </g>
      );
    case 'quantizer':
      return (
        <g stroke={color} strokeWidth="1.25" fill="none" strokeLinecap="square">
          <path d={`M ${x + 1} ${y + 11} H ${x + 5} V ${y + 7.5} H ${x + 9.5} V ${y + 4} H ${x + 14} V ${y + 1.5} H ${x + 16}`} />
        </g>
      );
    case 'sampler':
      return (
        <g stroke={color} strokeWidth="1.25" fill="none">
          <line x1={x + 1} y1={y + 11} x2={x + 16} y2={y + 11} strokeOpacity="0.4" />
          <line x1={x + 4} y1={y + 11} x2={x + 4} y2={y + 5} />
          <circle cx={x + 4} cy={y + 4.5} r="1.2" fill={color} />
          <line x1={x + 9} y1={y + 11} x2={x + 9} y2={y + 2} />
          <circle cx={x + 9} cy={y + 1.8} r="1.2" fill={color} />
          <line x1={x + 14} y1={y + 11} x2={x + 14} y2={y + 6} />
          <circle cx={x + 14} cy={y + 5.5} r="1.2" fill={color} />
        </g>
      );
    case 'constellation':
      return (
        <g fill={color} stroke={color}>
          <line x1={x + 8.5} y1={y + 1} x2={x + 8.5} y2={y + 12} strokeWidth="0.9" strokeOpacity="0.4" />
          <line x1={x + 2} y1={y + 6.5} x2={x + 15} y2={y + 6.5} strokeWidth="0.9" strokeOpacity="0.4" />
          <circle cx={x + 5} cy={y + 3.5} r="1.3" />
          <circle cx={x + 12} cy={y + 3.5} r="1.3" />
          <circle cx={x + 5} cy={y + 9.5} r="1.3" />
          <circle cx={x + 12} cy={y + 9.5} r="1.3" />
        </g>
      );
    case 'fft':
    case 'ifft':
      return (
        <g stroke={color} strokeWidth="1.2" fill="none">
          <line x1={x + 2} y1={y + 2} x2={x + 15} y2={y + 11} />
          <line x1={x + 2} y1={y + 11} x2={x + 15} y2={y + 2} />
          <circle cx={x + 2} cy={y + 2} r="1.2" fill={color} />
          <circle cx={x + 2} cy={y + 11} r="1.2" fill={color} />
          <circle cx={x + 15} cy={y + 2} r="1.2" fill={color} />
          <circle cx={x + 15} cy={y + 11} r="1.2" fill={color} />
        </g>
      );
    case 'antenna':
      return (
        <g stroke={color} strokeWidth="1.25" fill="none" strokeLinecap="round">
          <line x1={x + 8.5} y1={y + 12} x2={x + 8.5} y2={y + 2} />
          <line x1={x + 3.5} y1={y + 2} x2={x + 8.5} y2={y + 7} />
          <line x1={x + 13.5} y1={y + 2} x2={x + 8.5} y2={y + 7} />
        </g>
      );
    case 'noise':
      return (
        <g stroke={color} strokeWidth="1.2" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d={`M ${x + 1} ${y + 7} L ${x + 4} ${y + 2} L ${x + 7} ${y + 11} L ${x + 10} ${y + 3} L ${x + 13} ${y + 10} L ${x + 16} ${y + 6}`} />
        </g>
      );
    case 'pll':
      return (
        <g stroke={color} strokeWidth="1.15" fill="none">
          <rect x={x + 2} y={y + 1.5} width="13" height="7" rx="1.5" />
          <path d={`M ${x + 12} ${y + 8.5} V ${y + 12} H ${x + 5} V ${y + 8.5}`} />
        </g>
      );
    case 'encoder':
    case 'codec':
      return (
        <text
          x={x + 8.5}
          y={y + 9.5}
          textAnchor="middle"
          fontSize="8"
          fontFamily="ui-monospace, monospace"
          fontWeight="700"
          fill={color}
        >
          01
        </text>
      );
    case 'delay':
      return (
        <text
          x={x + 8.5}
          y={y + 9.5}
          textAnchor="middle"
          fontSize="8.5"
          fontFamily="ui-monospace, monospace"
          fontWeight="700"
          fill={color}
        >
          z⁻¹
        </text>
      );
    case 'integ':
      return (
        <text
          x={x + 8.5}
          y={y + 10}
          textAnchor="middle"
          fontSize="10"
          fontFamily="serif"
          fontWeight="700"
          fill={color}
        >
          ∫dt
        </text>
      );
    case 'diff':
      return (
        <text
          x={x + 8.5}
          y={y + 9.5}
          textAnchor="middle"
          fontSize="8"
          fontFamily="ui-monospace, monospace"
          fontWeight="700"
          fill={color}
        >
          d/dt
        </text>
      );
    case 'threshold':
      return (
        <g stroke={color} strokeWidth="1.2" fill="none">
          <line x1={x + 1} y1={y + 6.5} x2={x + 16} y2={y + 6.5} strokeDasharray="2 1.5" />
          <path d={`M ${x + 2} ${y + 11} L ${x + 8} ${y + 4} L ${x + 15} ${y + 2}`} />
        </g>
      );
    case 'wave':
    default:
      return (
        <g stroke={color} strokeWidth="1.3" fill="none" strokeLinecap="round">
          <path d={`M ${x + 1} ${y + 6.5} Q ${x + 4.8} ${y + 1.5} ${x + 8.5} ${y + 6.5} T ${x + 16} ${y + 6.5}`} />
        </g>
      );
  }
};

function layoutRow(nodes: DiagramNode[], yCenter: number, targetWidth = 1080) {
  const margin = 16;
  const n = nodes.length;
  const isCircleNode = (node: DiagramNode) =>
    node.kind === 'summer' || node.kind === 'mixer' || node.kind === 'comparator';
  const circleCount = nodes.filter(isCircleNode).length;
  const blockCount = n - circleCount;
  const circleW = 60;
  const gap = n <= 3 ? 96 : n === 4 ? 72 : 52;
  const totalGap = gap * Math.max(0, n - 1);
  const availForBlocks = targetWidth - 2 * margin - circleCount * circleW - totalGap;
  const blockW =
    blockCount > 0 ? Math.max(156, Math.min(276, Math.floor(availForBlocks / blockCount))) : 180;

  const usedWidth = circleCount * circleW + blockCount * blockW + totalGap;
  let x = Math.max(margin, (targetWidth - usedWidth) / 2);

  const positions: Record<string, { cx: number; cy: number; x: number; w: number; h: number }> = {};

  for (const node of nodes) {
    const isCircle = isCircleNode(node);
    const w = isCircle ? circleW : blockW;
    const h = isCircle ? circleW : 88;
    positions[node.id] = {
      cx: x + w / 2,
      cy: yCenter,
      x,
      w,
      h,
    };
    x += w + gap;
  }

  return { positions, totalWidth: Math.max(targetWidth, x - gap + margin) };
}

export const BlockDiagramCard: React.FC<BlockDiagramCardProps> = ({
  title,
  subtitle,
  rightBadge,
  nodes,
  sideBranches = [],
  feedbackLoops = [],
  secondaryBranch,
  primaryBranchLabel,
  defaultSelectedId,
}) => {
  const [selectedId, setSelectedId] = useState<string>(
    defaultSelectedId ?? nodes[Math.min(1, nodes.length - 1)]?.id ?? ''
  );

  const hasBottom = sideBranches.length > 0 || feedbackLoops.length > 0;
  const hasSecondary = Boolean(secondaryBranch && secondaryBranch.nodes.length > 0);
  const topOffset = primaryBranchLabel ? 68 : 60;
  const row1 = layoutRow(nodes, topOffset, 1080);
  const row2 = hasSecondary
    ? layoutRow(secondaryBranch!.nodes, topOffset + 132, 1080)
    : null;

  const viewWidth = Math.max(row1.totalWidth, row2?.totalWidth ?? 0);
  const viewHeight = hasSecondary
    ? topOffset + 196
    : hasBottom
    ? 236
    : 126;

  // Ordered stage IDs for Prev/Next inspection stepping
  const selectableOrder: string[] = [
    ...nodes.map((n) => n.id),
    ...sideBranches.map((b) => b.id),
    ...feedbackLoops.map((f) => f.id),
    ...(secondaryBranch ? secondaryBranch.nodes.map((n) => n.id) : []),
  ];

  // Build rich metadata lookup including In->Out signal names & formula
  const allDetails = new Map<
    string,
    {
      detailTitle: string;
      detailText: string;
      formula?: string;
      ioFlow?: string;
    }
  >();

  const registerRowDetails = (rowNodes: DiagramNode[]) => {
    rowNodes.forEach((n, idx) => {
      const prevArrow = idx > 0 ? rowNodes[idx - 1].arrowLabel : undefined;
      const nextArrow = n.arrowLabel;
      const ioFlow =
        prevArrow && nextArrow
          ? `${prevArrow}  →  ${nextArrow}`
          : prevArrow
          ? `In: ${prevArrow}`
          : nextArrow
          ? `Out: ${nextArrow}`
          : undefined;
      allDetails.set(n.id, {
        detailTitle: n.detailTitle,
        detailText: n.detailText,
        formula: n.formula,
        ioFlow,
      });
    });
  };

  registerRowDetails(nodes);
  for (const b of sideBranches) {
    const tgt = nodes.find((n) => n.id === b.targetNodeId);
    allDetails.set(b.id, {
      detailTitle: b.detailTitle,
      detailText: b.detailText,
      formula: b.formula,
      ioFlow: tgt ? `Feeds → ${tgt.title}` : undefined,
    });
  }
  for (const f of feedbackLoops) {
    const fromN = nodes.find((n) => n.id === f.fromNodeId);
    const toN = nodes.find((n) => n.id === f.toNodeId);
    allDetails.set(f.id, {
      detailTitle: f.detailTitle,
      detailText: f.detailText,
      formula: f.formula,
      ioFlow: fromN && toN ? `Feedback: ${fromN.title} → ${toN.title}` : undefined,
    });
  }
  if (secondaryBranch) {
    registerRowDetails(secondaryBranch.nodes);
  }

  const activeId = allDetails.has(selectedId) ? selectedId : nodes[0]?.id ?? '';
  const activeDetail = allDetails.get(activeId) ?? {
    detailTitle: title,
    detailText: subtitle ?? '',
  };
  const currentIdx = selectableOrder.indexOf(activeId);
  const stepStage = (delta: number) => {
    if (selectableOrder.length === 0) return;
    const nextIdx =
      (Math.max(0, currentIdx) + delta + selectableOrder.length) % selectableOrder.length;
    setSelectedId(selectableOrder[nextIdx]);
  };

  const renderNodeRow = (
    rowNodes: DiagramNode[],
    positions: Record<string, { cx: number; cy: number; x: number; w: number; h: number }>
  ) => (
    <>
      {rowNodes.map((node, idx) => {
        const pos = positions[node.id];
        const pal = TONE_PALETTE[node.tone ?? 'slate'];
        const isSel = activeId === node.id;
        const fill = isSel ? '#E0F2FE' : pal.fill;
        const stroke = isSel ? '#0284C7' : pal.stroke;
        const isCircle =
          node.kind === 'summer' || node.kind === 'mixer' || node.kind === 'comparator';
        const nextNode = rowNodes[idx + 1];
        const nextPos = nextNode ? positions[nextNode.id] : null;
        const glyph = node.glyph ?? inferGlyph(node.title, node.id);

        return (
          <React.Fragment key={node.id}>
            <g onClick={() => setSelectedId(node.id)} className="cursor-pointer">
              {isCircle ? (
                <>
                  <circle
                    cx={pos.cx}
                    cy={pos.cy}
                    r={24}
                    fill={isSel ? '#E0F2FE' : '#FFFFFF'}
                    stroke={stroke}
                    strokeWidth={isSel ? 2.3 : 1.7}
                  />
                  {node.kind === 'mixer' ? (
                    <>
                      <line
                        x1={pos.cx - 8}
                        y1={pos.cy - 8}
                        x2={pos.cx + 8}
                        y2={pos.cy + 8}
                        stroke="#0F172A"
                        strokeWidth="2"
                      />
                      <line
                        x1={pos.cx + 8}
                        y1={pos.cy - 8}
                        x2={pos.cx - 8}
                        y2={pos.cy + 8}
                        stroke="#0F172A"
                        strokeWidth="2"
                      />
                    </>
                  ) : node.kind === 'summer' ? (
                    <>
                      <line
                        x1={pos.cx - 9}
                        y1={pos.cy}
                        x2={pos.cx + 9}
                        y2={pos.cy}
                        stroke="#0F172A"
                        strokeWidth="2"
                      />
                      <line
                        x1={pos.cx}
                        y1={pos.cy - 9}
                        x2={pos.cx}
                        y2={pos.cy + 9}
                        stroke="#0F172A"
                        strokeWidth="2"
                      />
                    </>
                  ) : (
                    <text
                      x={pos.cx}
                      y={pos.cy + 5}
                      textAnchor="middle"
                      fontSize="14"
                      fontWeight="700"
                      fill="#0F172A"
                    >
                      +/−
                    </text>
                  )}
                  <text
                    x={pos.cx}
                    y={pos.cy - 32}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="700"
                    fill="#0F172A"
                  >
                    {node.title}
                  </text>
                  {node.metric && (
                    <text
                      x={pos.cx}
                      y={pos.cy + 37}
                      textAnchor="middle"
                      fontSize="9"
                      fontFamily="ui-monospace, monospace"
                      fill={pal.metric}
                      stroke="#FFFFFF"
                      strokeWidth="3.5"
                      paintOrder="stroke"
                    >
                      {node.metric}
                    </text>
                  )}
                </>
              ) : (
                <>
                  <rect
                    x={pos.x}
                    y={pos.cy - pos.h / 2}
                    width={pos.w}
                    height={pos.h}
                    rx="6"
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={isSel ? 2.3 : 1.4}
                  />
                  {/* Subtle top header divider inside block */}
                  <line
                    x1={pos.x + 8}
                    y1={pos.cy - pos.h / 2 + 23}
                    x2={pos.x + pos.w - 8}
                    y2={pos.cy - pos.h / 2 + 23}
                    stroke={stroke}
                    strokeOpacity="0.22"
                    strokeWidth="1"
                  />
                  {/* Terminal I/O connection ports */}
                  {idx > 0 && (
                    <circle cx={pos.x} cy={pos.cy} r="2.6" fill="#FFFFFF" stroke="#475569" strokeWidth="1.2" />
                  )}
                  {nextPos && (
                    <circle cx={pos.x + pos.w} cy={pos.cy} r="2.6" fill="#FFFFFF" stroke="#475569" strokeWidth="1.2" />
                  )}

                  {/* Stage title + Schematic glyph in top row */}
                  <text
                    x={pos.x + 10}
                    y={pos.cy - pos.h / 2 + 15.5}
                    textAnchor="start"
                    fontSize="10.5"
                    fontWeight="700"
                    fill="#0F172A"
                  >
                    {node.title}
                  </text>
                  {renderBlockGlyph(
                    glyph,
                    pos.x + pos.w - 25,
                    pos.cy - pos.h / 2 + 5.5,
                    isSel ? '#0284C7' : pal.glyph
                  )}

                  {/* Primary live metric */}
                  {node.metric && (
                    <text
                      x={pos.cx}
                      y={pos.cy - 2}
                      textAnchor="middle"
                      fontSize="10"
                      fontFamily="ui-monospace, monospace"
                      fontWeight="700"
                      fill={pal.metric}
                    >
                      {node.metric}
                    </text>
                  )}

                  {/* Secondary parameter / subtext */}
                  {node.subtext && (
                    <text
                      x={pos.cx}
                      y={pos.cy + 14}
                      textAnchor="middle"
                      fontSize="9"
                      fontFamily="ui-monospace, monospace"
                      fill={pal.sub}
                    >
                      {node.subtext}
                    </text>
                  )}

                  {/* Formula or domain footer line inside block */}
                  {(node.formula || node.domain) && (
                    <text
                      x={pos.cx}
                      y={pos.cy + pos.h / 2 - 8}
                      textAnchor="middle"
                      fontSize="8.3"
                      fontFamily="ui-monospace, monospace"
                      fill="#64748B"
                    >
                      {node.formula ?? node.domain}
                    </text>
                  )}
                </>
              )}
            </g>

            {nextPos && (
              <>
                <line
                  x1={pos.x + pos.w + (isCircle ? 0 : 2)}
                  y1={pos.cy}
                  x2={nextPos.x - 4}
                  y2={nextPos.cy}
                  stroke="#475569"
                  strokeWidth="1.7"
                  markerEnd="url(#bd-arrow)"
                />
                {node.arrowLabel && (
                  <text
                    x={(pos.x + pos.w + nextPos.x) / 2}
                    y={pos.cy - 8}
                    textAnchor="middle"
                    fontSize="9"
                    fontWeight="600"
                    fontFamily="ui-monospace, monospace"
                    fill="#334155"
                  >
                    {node.arrowLabel}
                  </text>
                )}
                {node.arrowSubLabel && (
                  <text
                    x={(pos.x + pos.w + nextPos.x) / 2}
                    y={pos.cy + 13}
                    textAnchor="middle"
                    fontSize="7.8"
                    fontFamily="ui-monospace, monospace"
                    fill="#64748B"
                  >
                    {node.arrowSubLabel}
                  </text>
                )}
              </>
            )}
          </React.Fragment>
        );
      })}
    </>
  );

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-900 leading-snug">{title}</h2>
          {subtitle && <p className="text-[11px] text-slate-500 break-words">{subtitle}</p>}
        </div>
        {rightBadge && (
          <div className="text-[11px] font-mono tabular-nums text-slate-700 break-words">
            {rightBadge}
          </div>
        )}
      </div>

      {/* Mobile Compact Vertical Signal Flow (< 640px) for crisp readable typography */}
      <div className="sm:hidden space-y-2">
        {primaryBranchLabel && (
          <div className="text-[10px] font-mono font-bold text-amber-700">
            {primaryBranchLabel}
          </div>
        )}
        <div className="space-y-1">
          {nodes.map((node, idx) => {
            const isSel = activeId === node.id;
            const attachedBranches = sideBranches.filter((b) => b.targetNodeId === node.id);
            return (
              <React.Fragment key={node.id}>
                <button
                  type="button"
                  onClick={() => setSelectedId(node.id)}
                  className={`w-full text-left rounded-md border px-3 py-2 transition-colors ${
                    isSel
                      ? 'bg-sky-50 border-sky-600 ring-1 ring-sky-600/20'
                      : 'bg-slate-50/70 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">{node.title}</span>
                    {node.metric && (
                      <span className="text-[11px] font-mono tabular-nums font-semibold text-sky-700 text-right">
                        {node.metric}
                      </span>
                    )}
                  </div>
                  {(node.subtext || node.formula || node.domain) && (
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 mt-0.5 text-[11px] font-mono text-slate-500">
                      {node.subtext && <span>{node.subtext}</span>}
                      {(node.formula || node.domain) && (
                        <span className="text-slate-400">{node.formula ?? node.domain}</span>
                      )}
                    </div>
                  )}
                </button>

                {attachedBranches.map((branch) => {
                  const bSel = activeId === branch.id;
                  return (
                    <button
                      key={branch.id}
                      type="button"
                      onClick={() => setSelectedId(branch.id)}
                      className={`ml-4 w-[calc(100%-1rem)] text-left rounded-md border px-2.5 py-1.5 transition-colors ${
                        bSel
                          ? 'bg-sky-50 border-sky-600'
                          : 'bg-white border-dashed border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-slate-800">
                          ↳ {branch.title}
                        </span>
                        {branch.metric && (
                          <span className="text-[10px] font-mono tabular-nums text-sky-700">
                            {branch.metric}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}

                {idx < nodes.length - 1 && (
                  <div className="flex items-center justify-center gap-1.5 py-0.5 text-[10px] font-mono text-slate-500">
                    <ArrowDown className="w-3 h-3 text-slate-400 shrink-0" />
                    {node.arrowLabel && <span>{node.arrowLabel}</span>}
                    {node.arrowSubLabel && (
                      <span className="text-slate-400">({node.arrowSubLabel})</span>
                    )}
                  </div>
                )}
              </React.Fragment>
            );
          })}
        </div>

        {feedbackLoops.length > 0 && (
          <div className="space-y-1 pt-1">
            {feedbackLoops.map((loop) => {
              const lSel = activeId === loop.id;
              return (
                <button
                  key={loop.id}
                  type="button"
                  onClick={() => setSelectedId(loop.id)}
                  className={`w-full text-left rounded-md border px-2.5 py-1.5 text-[11px] transition-colors ${
                    lSel
                      ? 'bg-sky-50 border-sky-600'
                      : 'bg-violet-50/60 border-violet-200 hover:bg-violet-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">↺ Feedback: {loop.title}</span>
                    {loop.metric && (
                      <span className="font-mono text-[10px] text-violet-700">{loop.metric}</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {secondaryBranch && (
          <div className="pt-2 border-t border-slate-200 space-y-1">
            <div className="text-[10px] font-mono font-bold text-emerald-700">
              {secondaryBranch.label}
            </div>
            {secondaryBranch.nodes.map((node, idx) => {
              const isSel = activeId === node.id;
              return (
                <React.Fragment key={node.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(node.id)}
                    className={`w-full text-left rounded-md border px-3 py-2 transition-colors ${
                      isSel
                        ? 'bg-sky-50 border-sky-600'
                        : 'bg-emerald-50/50 border-emerald-200 hover:bg-emerald-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900">{node.title}</span>
                      {node.metric && (
                        <span className="text-[11px] font-mono tabular-nums font-semibold text-emerald-700">
                          {node.metric}
                        </span>
                      )}
                    </div>
                  </button>
                  {idx < secondaryBranch.nodes.length - 1 && (
                    <div className="flex items-center justify-center gap-1.5 py-0.5 text-[10px] font-mono text-slate-500">
                      <ArrowDown className="w-3 h-3 text-slate-400 shrink-0" />
                      {node.arrowLabel && <span>{node.arrowLabel}</span>}
                    </div>
                  )}
                </React.Fragment>
              );
            })}
          </div>
        )}
      </div>

      {/* Tablet & Desktop Full-Width Horizontal SVG Schematic */}
      <div className="hidden sm:block w-full">
        <svg
          viewBox={`0 0 ${viewWidth} ${viewHeight}`}
          className="w-full h-auto select-none block"
          role="img"
          aria-label={title}
        >
          <defs>
            <marker
              id="bd-arrow"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#475569" />
            </marker>
          </defs>

          {primaryBranchLabel && (
            <text
              x="18"
              y="15"
              fontSize="10"
              fontWeight="700"
              fontFamily="ui-monospace, monospace"
              fill="#B45309"
            >
              {primaryBranchLabel}
            </text>
          )}

          {renderNodeRow(nodes, row1.positions)}

          {/* Side branches (e.g. Carrier LO, AWGN noise generator, Clock) */}
          {sideBranches.map((branch) => {
            const target = row1.positions[branch.targetNodeId];
            const targetNode = nodes.find((n) => n.id === branch.targetNodeId);
            if (!target) return null;
            const isCircleTarget =
              targetNode?.kind === 'summer' ||
              targetNode?.kind === 'mixer' ||
              targetNode?.kind === 'comparator';
            const targetEdgeY = isCircleTarget
              ? target.cy + 26
              : target.cy + target.h / 2 + 2;
            const pal = TONE_PALETTE[branch.tone ?? 'sky'];
            const isSel = activeId === branch.id;
            const bw = 154;
            const bh = 62;
            const bx = Math.max(10, Math.min(viewWidth - bw - 10, target.cx - bw / 2));
            const by = 160;
            const isDown = branch.direction === 'down_from_target';
            const branchGlyph = branch.glyph ?? inferGlyph(branch.title, branch.id);

            return (
              <g key={branch.id} onClick={() => setSelectedId(branch.id)} className="cursor-pointer">
                {isDown ? (
                  <line
                    x1={target.cx}
                    y1={targetEdgeY}
                    x2={target.cx}
                    y2={by - 3}
                    stroke="#475569"
                    strokeWidth="1.6"
                    markerEnd="url(#bd-arrow)"
                  />
                ) : (
                  <line
                    x1={target.cx}
                    y1={by}
                    x2={target.cx}
                    y2={targetEdgeY}
                    stroke="#475569"
                    strokeWidth="1.6"
                    markerEnd="url(#bd-arrow)"
                  />
                )}
                <rect
                  x={bx}
                  y={by}
                  width={bw}
                  height={bh}
                  rx="6"
                  fill={isSel ? '#E0F2FE' : pal.fill}
                  stroke={isSel ? '#0284C7' : pal.stroke}
                  strokeWidth={isSel ? 2.2 : 1.4}
                />
                <text
                  x={bx + 10}
                  y={by + 17}
                  textAnchor="start"
                  fontSize="10"
                  fontWeight="700"
                  fill="#0F172A"
                >
                  {branch.title}
                </text>
                {renderBlockGlyph(
                  branchGlyph,
                  bx + bw - 24,
                  by + 6,
                  isSel ? '#0284C7' : pal.glyph
                )}
                {branch.metric && (
                  <text
                    x={bx + bw / 2}
                    y={by + 36}
                    textAnchor="middle"
                    fontSize="9.5"
                    fontFamily="ui-monospace, monospace"
                    fontWeight="600"
                    fill={pal.metric}
                  >
                    {branch.metric}
                  </text>
                )}
                {branch.subtext && (
                  <text
                    x={bx + bw / 2}
                    y={by + 51}
                    textAnchor="middle"
                    fontSize="8.6"
                    fontFamily="ui-monospace, monospace"
                    fill={pal.sub}
                  >
                    {branch.subtext}
                  </text>
                )}
              </g>
            );
          })}

          {/* Feedback Loops (e.g. DPCM/DM Predictor) */}
          {feedbackLoops.map((loop) => {
            const fromPos = row1.positions[loop.fromNodeId];
            const toPos = row1.positions[loop.toNodeId];
            const fromNode = nodes.find((n) => n.id === loop.fromNodeId);
            const toNode = nodes.find((n) => n.id === loop.toNodeId);
            if (!fromPos || !toPos) return null;
            const isFromCircle =
              fromNode?.kind === 'summer' ||
              fromNode?.kind === 'mixer' ||
              fromNode?.kind === 'comparator';
            const isToCircle =
              toNode?.kind === 'summer' ||
              toNode?.kind === 'mixer' ||
              toNode?.kind === 'comparator';
            const fromX =
              !isFromCircle && fromPos.cx > toPos.cx
                ? fromPos.x + fromPos.w - 20
                : fromPos.cx;
            const fromStartY = isFromCircle ? fromPos.cy + 26 : fromPos.cy + fromPos.h / 2;
            const toEndY = isToCircle ? toPos.cy + 26 : toPos.cy + toPos.h / 2 + 2;
            const pal = TONE_PALETTE[loop.tone ?? 'violet'];
            const isSel = activeId === loop.id;
            const span = Math.abs(fromX - toPos.cx);
            const bw = Math.max(126, Math.min(170, span - 24));
            const bh = 50;
            const midX = (fromX + toPos.cx) / 2;
            const by = 164;
            const bx = midX - bw / 2;

            return (
              <g key={loop.id} onClick={() => setSelectedId(loop.id)} className="cursor-pointer">
                <path
                  d={`M ${fromX} ${fromStartY} L ${fromX} ${by + bh / 2} L ${bx + bw} ${by + bh / 2}`}
                  fill="none"
                  stroke="#475569"
                  strokeWidth="1.5"
                  markerEnd="url(#bd-arrow)"
                />
                <path
                  d={`M ${bx} ${by + bh / 2} L ${toPos.cx} ${by + bh / 2} L ${toPos.cx} ${toEndY}`}
                  fill="none"
                  stroke="#475569"
                  strokeWidth="1.5"
                  markerEnd="url(#bd-arrow)"
                />
                <rect
                  x={bx}
                  y={by}
                  width={bw}
                  height={bh}
                  rx="6"
                  fill={isSel ? '#E0F2FE' : pal.fill}
                  stroke={isSel ? '#0284C7' : pal.stroke}
                  strokeWidth={isSel ? 2.2 : 1.4}
                />
                <text
                  x={midX}
                  y={by + 19}
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight="700"
                  fill="#0F172A"
                >
                  {loop.title}
                </text>
                {loop.metric && (
                  <text
                    x={midX}
                    y={by + 36}
                    textAnchor="middle"
                    fontSize="9"
                    fontFamily="ui-monospace, monospace"
                    fontWeight="600"
                    fill={pal.metric}
                  >
                    {loop.metric}
                  </text>
                )}
              </g>
            );
          })}

          {/* Secondary Branch Row (used for dual-path FM Pre/De-Emphasis comparison) */}
          {secondaryBranch && row2 && (
            <>
              <text
                x="18"
                y={topOffset + 80}
                fontSize="10"
                fontWeight="700"
                fontFamily="ui-monospace, monospace"
                fill="#047857"
              >
                {secondaryBranch.label}
              </text>
              {renderNodeRow(secondaryBranch.nodes, row2.positions)}
            </>
          )}
        </svg>
      </div>

      {/* Detailed Stage Inspector with I/O Flow, Transfer Formula & Stage Stepper */}
      <div className="bg-slate-50 border border-slate-200 rounded-md px-3 sm:px-3.5 py-2.5 text-xs space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="font-semibold text-slate-900">{activeDetail.detailTitle}</span>
            {activeDetail.ioFlow && (
              <>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span className="font-mono text-[11px] text-sky-700 break-words">
                  {activeDetail.ioFlow}
                </span>
              </>
            )}
          </div>
          {selectableOrder.length > 1 && (
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => stepStage(-1)}
                className="inline-flex items-center gap-0.5 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded transition-colors whitespace-nowrap shrink-0"
                aria-label="Inspect previous block diagram stage"
              >
                <ChevronLeft className="w-3 h-3" />
                Prev
              </button>
              <button
                type="button"
                onClick={() => stepStage(1)}
                className="inline-flex items-center gap-0.5 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded transition-colors whitespace-nowrap shrink-0"
                aria-label="Inspect next block diagram stage"
              >
                Next
                <ChevronRight className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>
        {activeDetail.formula && (
          <div className="font-mono text-[11px] text-slate-800 bg-white border border-slate-200 rounded px-2.5 py-1 overflow-x-auto">
            {activeDetail.formula}
          </div>
        )}
        <div className="text-slate-600 leading-relaxed">{activeDetail.detailText}</div>
      </div>
    </div>
  );
};
