import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download } from 'lucide-react';

export interface ConstellationPoint {
  i: number;
  q: number;
  label?: string;
  isError?: boolean;
}

interface ConstellationPlotProps {
  title: string;
  subtitle?: string;
  description?: string;
  idealPoints: ConstellationPoint[];
  receivedPoints: ConstellationPoint[];
  decisionThresholds?: number[];
  height?: number;
}

export const ConstellationPlot: React.FC<ConstellationPlotProps> = ({
  title,
  subtitle,
  description,
  idealPoints,
  receivedPoints,
  decisionThresholds = [0],
  height = 290,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(380);
  const effectiveHeight = Math.min(height, Math.max(220, Math.round(width * 0.92)));

  const axisLimit = useMemo(() => {
    let maxVal = 1.2;
    for (const p of idealPoints) {
      maxVal = Math.max(maxVal, Math.abs(p.i), Math.abs(p.q));
    }
    for (const p of receivedPoints) {
      if (Number.isFinite(p.i) && Number.isFinite(p.q)) {
        maxVal = Math.max(maxVal, Math.abs(p.i), Math.abs(p.q));
      }
    }
    return Math.ceil(maxVal * 12) / 10;
  }, [idealPoints, receivedPoints]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const obs = new ResizeObserver((entries) => {
      for (const e of entries) {
        const w = Math.floor(e.contentRect.width);
        if (w > 120) setWidth(w);
      }
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const renderCanvas = (
    canvas: HTMLCanvasElement,
    w: number,
    h: number,
    dpr: number,
    withTitle: boolean
  ) => {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const extraTop = withTitle ? 30 : 0;
    canvas.width = w * dpr;
    canvas.height = (h + extraTop) * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h + extraTop);

    if (withTitle) {
      ctx.fillStyle = '#0F172A';
      ctx.font = '600 13px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(title, 16, 20);
    }

    const pad = 34;
    const side = Math.min(w - pad * 2, h - pad * 2);
    const left = (w - side) / 2;
    const top = extraTop + (h - side) / 2;

    const mapI = (v: number) => left + ((v + axisLimit) / (2 * axisLimit)) * side;
    const mapQ = (v: number) => top + side - ((v + axisLimit) / (2 * axisLimit)) * side;

    // Background grid
    ctx.strokeStyle = '#F1F5F9';
    ctx.lineWidth = 1;
    const steps = 4;
    ctx.beginPath();
    for (let k = 0; k <= steps; k++) {
      const val = -axisLimit + (2 * axisLimit * k) / steps;
      const px = mapI(val);
      const py = mapQ(val);
      ctx.moveTo(px, top);
      ctx.lineTo(px, top + side);
      ctx.moveTo(left, py);
      ctx.lineTo(left + side, py);
    }
    ctx.stroke();

    // Decision thresholds
    ctx.strokeStyle = '#CBD5E1';
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    for (const th of decisionThresholds) {
      if (Math.abs(th) < axisLimit) {
        const px = mapI(th);
        const py = mapQ(th);
        ctx.moveTo(px, top);
        ctx.lineTo(px, top + side);
        ctx.moveTo(left, py);
        ctx.lineTo(left + side, py);
      }
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // Axes
    const x0 = mapI(0);
    const y0 = mapQ(0);
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(left, y0);
    ctx.lineTo(left + side, y0);
    ctx.moveTo(x0, top);
    ctx.lineTo(x0, top + side);
    ctx.stroke();

    ctx.strokeStyle = '#CBD5E1';
    ctx.strokeRect(left, top, side, side);

    // Clip scatter inside square plot
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, side, side);
    ctx.clip();

    // Received scatter points
    for (const pt of receivedPoints) {
      if (!Number.isFinite(pt.i) || !Number.isFinite(pt.q)) continue;
      ctx.fillStyle = pt.isError ? 'rgba(220, 38, 38, 0.72)' : 'rgba(2, 132, 199, 0.45)';
      ctx.beginPath();
      ctx.arc(mapI(pt.i), mapQ(pt.q), 2.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Ideal reference constellation points
    for (const pt of idealPoints) {
      const px = mapI(pt.i);
      const py = mapQ(pt.q);
      ctx.fillStyle = '#0F172A';
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px, py, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      if (pt.label) {
        ctx.fillStyle = '#0F172A';
        ctx.font = '600 10px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(pt.label, px, py - 8);
      }
    }
    ctx.restore();

    // Axis labels
    ctx.fillStyle = '#475569';
    ctx.font = '500 11px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('In-Phase (I)', left + side / 2, top + side + 18);

    ctx.save();
    ctx.translate(left - 18, top + side / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('Quadrature (Q)', 0, 0);
    ctx.restore();
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderCanvas(canvas, width, effectiveHeight, dpr, false);
  });

  const handleExport = () => {
    const offscreen = document.createElement('canvas');
    renderCanvas(offscreen, width, height, 2, true);
    const a = document.createElement('a');
    a.href = offscreen.toDataURL('image/png');
    a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2 mb-2">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-slate-900 leading-snug">{title}</h3>
          {subtitle && <p className="text-xs text-slate-500 mt-0.5 break-words">{subtitle}</p>}
        </div>
        <button
          type="button"
          onClick={handleExport}
          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 shrink-0 whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          PNG
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3 sm:gap-4 text-xs text-slate-700 mb-2">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-2.5 h-2.5 rounded-full bg-slate-900" />
          Ideal Symbol
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-2.5 h-2.5 rounded-full bg-sky-600/70" />
          Correct Rx Symbol
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-2.5 h-2.5 rounded-full bg-rose-600/80" />
          Symbol Error
        </span>
      </div>

      <div ref={containerRef} className="w-full">
        <canvas
          ref={canvasRef}
          style={{ width: '100%', height: `${effectiveHeight}px` }}
          className="block touch-pan-y"
        />
      </div>

      {description && (
        <p className="mt-2 pt-2 border-t border-slate-100 text-xs text-slate-600 leading-relaxed">
          {description}
        </p>
      )}
    </div>
  );
};
