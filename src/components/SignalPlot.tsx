import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Pause, Play, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { useGlobalWaveMotion } from '../utils/waveMotion';

export interface PlotTrace {
  id: string;
  label: string;
  x: number[];
  y: number[];
  color: string;
  lineWidth?: number;
  dashed?: boolean;
  showPoints?: boolean;
  stem?: boolean;
}

interface SignalPlotProps {
  title: string;
  xLabel: string;
  yLabel: string;
  traces: PlotTrace[];
  height?: number;
  defaultXRange?: [number, number] | null;
  yZeroLine?: boolean;
  xPrecision?: number;
  yPrecision?: number;
  subtitle?: string;
  description?: string;
  animateWave?: boolean;
}

function niceTicks(min: number, max: number, targetCount = 6): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0];
  if (Math.abs(max - min) < 1e-12) {
    return [min - 1, min, min + 1];
  }
  const range = max - min;
  const roughStep = range / Math.max(2, targetCount);
  const mag = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const norm = roughStep / mag;
  let step: number;
  if (norm < 1.5) step = 1 * mag;
  else if (norm < 3) step = 2 * mag;
  else if (norm < 7) step = 5 * mag;
  else step = 10 * mag;

  const start = Math.ceil(min / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max + step * 1e-6; v += step) {
    ticks.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  }
  return ticks;
}

function formatTick(val: number, span: number): string {
  if (Math.abs(val) < 1e-12) return '0';
  if (Math.abs(val) >= 10000 || (Math.abs(val) > 0 && Math.abs(val) < 0.001)) {
    return val.toExponential(2);
  }
  if (span < 0.05) return val.toFixed(4);
  if (span < 0.5) return val.toFixed(3);
  if (span < 5) return val.toFixed(2);
  if (span < 100) return val.toFixed(1);
  return Math.round(val).toString();
}

export const SignalPlot: React.FC<SignalPlotProps> = ({
  title,
  xLabel,
  yLabel,
  traces,
  height = 280,
  defaultXRange = null,
  yZeroLine = true,
  subtitle,
  description,
  animateWave,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 720, height });
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set());

  const { globalPlaying, speed } = useGlobalWaveMotion();
  const isWavePlot = animateWave ?? xLabel.toLowerCase().includes('time');
  const [localPlaying, setLocalPlaying] = useState(true);
  const scrollFracRef = useRef(0);

  useEffect(() => {
    setLocalPlaying(globalPlaying);
  }, [globalPlaying]);

  const isAnimating = isWavePlot && localPlaying;

  const visibleTraces = useMemo(
    () => traces.filter((t) => !hiddenIds.has(t.id) && t.x.length > 0 && t.y.length > 0),
    [traces, hiddenIds]
  );

  // Compute natural data bounds
  const naturalBounds = useMemo(() => {
    let xMin = Infinity;
    let xMax = -Infinity;
    let yMin = Infinity;
    let yMax = -Infinity;

    for (const trace of visibleTraces) {
      const len = Math.min(trace.x.length, trace.y.length);
      for (let i = 0; i < len; i++) {
        const xv = trace.x[i];
        const yv = trace.y[i];
        if (Number.isFinite(xv)) {
          if (xv < xMin) xMin = xv;
          if (xv > xMax) xMax = xv;
        }
        if (Number.isFinite(yv)) {
          if (yv < yMin) yMin = yv;
          if (yv > yMax) yMax = yv;
        }
      }
    }

    if (!Number.isFinite(xMin) || !Number.isFinite(xMax)) {
      xMin = 0;
      xMax = 1;
    }
    if (xMax === xMin) xMax = xMin + 1;

    if (!Number.isFinite(yMin) || !Number.isFinite(yMax)) {
      yMin = -1;
      yMax = 1;
    }
    if (Math.abs(yMax - yMin) < 1e-9) {
      yMin -= 1;
      yMax += 1;
    } else {
      const pad = (yMax - yMin) * 0.1;
      yMin -= pad;
      yMax += pad;
    }

    if (defaultXRange) {
      xMin = Math.max(xMin, defaultXRange[0]);
      xMax = Math.min(xMax, defaultXRange[1]);
      if (xMax <= xMin) xMax = xMin + 0.01;
    }

    return { xMin, xMax, yMin, yMax };
  }, [visibleTraces, defaultXRange]);

  const [xRange, setXRange] = useState<[number, number] | null>(null);
  const [yRange, setYRange] = useState<[number, number] | null>(null);
  const [hoverInfo, setHoverInfo] = useState<{
    x: number;
    y: number;
    pixelX: number;
    pixelY: number;
    nearest: { label: string; color: string; y: number }[];
  } | null>(null);

  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    startXRange: [number, number];
    startYRange: [number, number];
  } | null>(null);

  // Reset manual zoom if default bounds shift drastically (e.g. switching signals)
  const boundsKey = `${naturalBounds.xMin.toFixed(6)}_${naturalBounds.xMax.toFixed(6)}`;
  useEffect(() => {
    setXRange(null);
    setYRange(null);
  }, [boundsKey]);

  const activeXRange: [number, number] = useMemo(
    () => xRange ?? [naturalBounds.xMin, naturalBounds.xMax],
    [xRange, naturalBounds.xMin, naturalBounds.xMax]
  );
  const activeYRange: [number, number] = useMemo(
    () => yRange ?? [naturalBounds.yMin, naturalBounds.yMax],
    [yRange, naturalBounds.yMin, naturalBounds.yMax]
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width);
        if (w > 100) {
          setSize({ width: w, height });
        }
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [height]);

  const margin = { top: 18, right: 18, bottom: 42, left: 62 };

  const renderToCanvas = useCallback(
    (
      canvas: HTMLCanvasElement,
      w: number,
      h: number,
      dpr: number,
      includeHeaderForExport = false
    ) => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const topExtra = includeHeaderForExport ? 36 : 0;
      const totalH = h + topExtra;
      if (canvas.width !== w * dpr || canvas.height !== totalH * dpr) {
        canvas.width = w * dpr;
        canvas.height = totalH * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Background
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, totalH);

      if (includeHeaderForExport) {
        ctx.fillStyle = '#0F172A';
        ctx.font = '600 14px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(title, margin.left, 24);
      }

      const plotLeft = margin.left;
      const plotTop = margin.top + topExtra;
      const plotWidth = Math.max(40, w - margin.left - margin.right);
      const plotHeight = Math.max(40, h - margin.top - margin.bottom);

      const [x0, x1] = activeXRange;
      const [y0, y1] = activeYRange;
      const xSpan = x1 - x0;
      const ySpan = y1 - y0;

      const mapX = (val: number) => plotLeft + ((val - x0) / xSpan) * plotWidth;
      const mapY = (val: number) => plotTop + plotHeight - ((val - y0) / ySpan) * plotHeight;

      // Grid lines
      const xTicks = niceTicks(x0, x1, Math.min(8, Math.floor(plotWidth / 85)));
      const yTicks = niceTicks(y0, y1, Math.min(6, Math.floor(plotHeight / 42)));

      ctx.strokeStyle = '#F1F5F9';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const xt of xTicks) {
        const px = mapX(xt);
        ctx.moveTo(px, plotTop);
        ctx.lineTo(px, plotTop + plotHeight);
      }
      for (const yt of yTicks) {
        const py = mapY(yt);
        ctx.moveTo(plotLeft, py);
        ctx.lineTo(plotLeft + plotWidth, py);
      }
      ctx.stroke();

      // Zero reference line
      if (yZeroLine && y0 < 0 && y1 > 0) {
        const pyZero = mapY(0);
        ctx.strokeStyle = '#CBD5E1';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(plotLeft, pyZero);
        ctx.lineTo(plotLeft + plotWidth, pyZero);
        ctx.stroke();
      }

      // Clip to plot area before drawing traces
      ctx.save();
      ctx.beginPath();
      ctx.rect(plotLeft, plotTop, plotWidth, plotHeight);
      ctx.clip();

      const scrollFrac = isWavePlot ? scrollFracRef.current : 0;

      for (const trace of visibleTraces) {
        const len = Math.min(trace.x.length, trace.y.length);
        ctx.strokeStyle = trace.color;
        ctx.fillStyle = trace.color;
        ctx.lineWidth = trace.lineWidth ?? 1.75;
        ctx.setLineDash(trace.dashed ? [5, 4] : []);

        if (trace.stem) {
          const baseY = mapY(Math.max(y0, 0));
          const tx0 = trace.x[0];
          const tx1 = trace.x[len - 1];
          const tSpan = Math.max(1e-12, tx1 - tx0);
          const dtShift = scrollFrac * tSpan;

          ctx.beginPath();
          for (let i = 0; i < len; i++) {
            const rawX = trace.x[i];
            const xv =
              scrollFrac > 0 && len > 2
                ? tx0 + ((((rawX - tx0 - dtShift) % tSpan) + tSpan) % tSpan)
                : rawX;
            if (xv < x0 || xv > x1) continue;
            const px = mapX(xv);
            const py = mapY(trace.y[i]);
            ctx.moveTo(px, baseY);
            ctx.lineTo(px, py);
          }
          ctx.stroke();

          if (len <= 300) {
            for (let i = 0; i < len; i++) {
              const rawX = trace.x[i];
              const xv =
                scrollFrac > 0 && len > 2
                  ? tx0 + ((((rawX - tx0 - dtShift) % tSpan) + tSpan) % tSpan)
                  : rawX;
              if (xv < x0 || xv > x1) continue;
              ctx.beginPath();
              ctx.arc(mapX(xv), mapY(trace.y[i]), 2.5, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        } else {
          ctx.beginPath();
          let started = false;
          const wrapPeriod = Math.max(1, len - 1);
          const fShift = scrollFrac > 0 && len > 2 ? scrollFrac * wrapPeriod : 0;
          let prevIdx = -1;

          for (let i = 0; i < len; i++) {
            const xv = trace.x[i];
            let yv: number;
            let srcIdx = i;

            if (fShift > 0) {
              const fIdx = (i + fShift) % wrapPeriod;
              const i0 = Math.floor(fIdx);
              const i1 = (i0 + 1) % len;
              const frac = fIdx - i0;
              const yA = trace.y[i0];
              const yB = trace.y[i1];
              srcIdx = i0;
              // Avoid false interpolation jump only if endpoints differ sharply across wrap seam
              if (i0 === len - 1 && Math.abs(yB - yA) > ySpan * 0.2) {
                yv = yA;
              } else {
                yv = yA + (yB - yA) * frac;
              }
            } else {
              yv = trace.y[i];
            }

            if (!Number.isFinite(xv) || !Number.isFinite(yv)) {
              started = false;
              prevIdx = srcIdx;
              continue;
            }

            const px = mapX(xv);
            const py = mapY(yv);
            const wrapped = fShift > 0 && prevIdx > srcIdx;

            if (!started || (wrapped && Math.abs(trace.y[len - 1] - trace.y[0]) > ySpan * 0.12)) {
              ctx.moveTo(px, py);
              started = true;
            } else {
              ctx.lineTo(px, py);
            }
            prevIdx = srcIdx;
          }
          ctx.stroke();

          if (trace.showPoints) {
            const visibleCount = trace.x.filter((xv) => xv >= x0 && xv <= x1).length;
            if (visibleCount <= 220) {
              for (let i = 0; i < len; i++) {
                const xv = trace.x[i];
                if (xv < x0 || xv > x1) continue;
                let yv = trace.y[i];
                if (fShift > 0) {
                  const fIdx = (i + fShift) % wrapPeriod;
                  const i0 = Math.floor(fIdx);
                  const i1 = (i0 + 1) % len;
                  yv = trace.y[i0] + (trace.y[i1] - trace.y[i0]) * (fIdx - i0);
                }
                ctx.beginPath();
                ctx.arc(mapX(xv), mapY(yv), 2.5, 0, Math.PI * 2);
                ctx.fill();
              }
            }
          }
        }
      }

      ctx.setLineDash([]);

      // Hover crosshair
      if (hoverInfo && !includeHeaderForExport) {
        ctx.strokeStyle = '#64748B';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(hoverInfo.pixelX, plotTop);
        ctx.lineTo(hoverInfo.pixelX, plotTop + plotHeight);
        ctx.moveTo(plotLeft, hoverInfo.pixelY);
        ctx.lineTo(plotLeft + plotWidth, hoverInfo.pixelY);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      ctx.restore();

      // Plot border
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 1;
      ctx.strokeRect(plotLeft, plotTop, plotWidth, plotHeight);

      // Axis ticks & labels
      ctx.fillStyle = '#475569';
      ctx.font = '400 11px "IBM Plex Mono", monospace';

      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (const xt of xTicks) {
        const px = mapX(xt);
        if (px >= plotLeft - 4 && px <= plotLeft + plotWidth + 4) {
          ctx.fillText(formatTick(xt, xSpan), px, plotTop + plotHeight + 6);
        }
      }

      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (const yt of yTicks) {
        const py = mapY(yt);
        if (py >= plotTop - 4 && py <= plotTop + plotHeight + 4) {
          ctx.fillText(formatTick(yt, ySpan), plotLeft - 7, py);
        }
      }

      // Axis titles
      ctx.fillStyle = '#334155';
      ctx.font = '500 11px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(xLabel, plotLeft + plotWidth / 2, totalH - 4);

      ctx.save();
      ctx.translate(14, plotTop + plotHeight / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(yLabel, 0, 0);
      ctx.restore();
    },
    [
      title,
      activeXRange,
      activeYRange,
      yZeroLine,
      visibleTraces,
      hoverInfo,
      xLabel,
      yLabel,
      isWavePlot,
      margin.bottom,
      margin.left,
      margin.right,
      margin.top,
    ]
  );

  // Immediate render on static/param updates
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderToCanvas(canvas, size.width, size.height, dpr, false);
  }, [renderToCanvas, size.width, size.height]);

  // Continuous 60fps requestAnimationFrame loop for moving time-domain waves
  useEffect(() => {
    if (!isAnimating) return;
    let rafId = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dtSec = Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;
      const cycleDurationSec = 4.0 / Math.max(0.25, speed);
      scrollFracRef.current = (scrollFracRef.current + dtSec / cycleDurationSec) % 1;

      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        renderToCanvas(canvas, size.width, size.height, dpr, false);
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isAnimating, speed, renderToCanvas, size.width, size.height]);

  const zoomBy = (factor: number) => {
    const [x0, x1] = activeXRange;
    const cx = (x0 + x1) / 2;
    const half = ((x1 - x0) * factor) / 2;
    setXRange([cx - half, cx + half]);
  };

  const resetZoom = () => {
    setXRange(null);
    setYRange(null);
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (e.ctrlKey || e.shiftKey || Math.abs(e.deltaY) > 0) {
      if (!e.ctrlKey && !e.altKey) return;
      e.preventDefault();
      const rect = e.currentTarget.getBoundingClientRect();
      const relX = Math.max(
        0,
        Math.min(1, (e.clientX - rect.left - margin.left) / (size.width - margin.left - margin.right))
      );
      const [x0, x1] = activeXRange;
      const factor = e.deltaY > 0 ? 1.2 : 0.82;
      const anchor = x0 + relX * (x1 - x0);
      const newSpan = (x1 - x0) * factor;
      setXRange([anchor - relX * newSpan, anchor + (1 - relX) * newSpan]);
    }
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      startXRange: activeXRange,
      startYRange: activeYRange,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const plotWidth = Math.max(40, size.width - margin.left - margin.right);
    const plotHeight = Math.max(40, size.height - margin.top - margin.bottom);

    if (dragRef.current?.active) {
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      const [sx0, sx1] = dragRef.current.startXRange;
      const [sy0, sy1] = dragRef.current.startYRange;
      const xShift = -(dx / plotWidth) * (sx1 - sx0);
      const yShift = (dy / plotHeight) * (sy1 - sy0);
      setXRange([sx0 + xShift, sx1 + xShift]);
      setYRange([sy0 + yShift, sy1 + yShift]);
      return;
    }

    if (
      px >= margin.left &&
      px <= size.width - margin.right &&
      py >= margin.top &&
      py <= size.height - margin.bottom
    ) {
      const [x0, x1] = activeXRange;
      const [y0, y1] = activeYRange;
      const dataX = x0 + ((px - margin.left) / plotWidth) * (x1 - x0);
      const dataY = y1 - ((py - margin.top) / plotHeight) * (y1 - y0);
      const scrollFrac = isWavePlot ? scrollFracRef.current : 0;

      const nearest: { label: string; color: string; y: number }[] = [];
      for (const t of visibleTraces) {
        const len = Math.min(t.x.length, t.y.length);
        let bestIdx = 0;
        let bestDist = Infinity;
        for (let i = 0; i < len; i++) {
          const d = Math.abs(t.x[i] - dataX);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = i;
          }
        }
        let yVal = t.y[bestIdx];
        if (scrollFrac > 0 && len > 2 && !t.stem) {
          const wrapPeriod = Math.max(1, len - 1);
          const fIdx = (bestIdx + scrollFrac * wrapPeriod) % wrapPeriod;
          const i0 = Math.floor(fIdx);
          const i1 = (i0 + 1) % len;
          yVal = t.y[i0] + (t.y[i1] - t.y[i0]) * (fIdx - i0);
        }
        if (Number.isFinite(yVal)) {
          nearest.push({ label: t.label, color: t.color, y: yVal });
        }
      }

      setHoverInfo({ x: dataX, y: dataY, pixelX: px, pixelY: py, nearest });
    } else {
      setHoverInfo(null);
    }
  };

  const handleMouseUp = () => {
    if (dragRef.current) dragRef.current.active = false;
  };

  const handleExportPng = () => {
    const offscreen = document.createElement('canvas');
    renderToCanvas(offscreen, size.width, size.height, 2, true);
    const url = offscreen.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const toggleTrace = (id: string) => {
    setHiddenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-slate-900 leading-snug">{title}</h3>
          {subtitle && <p className="text-xs text-slate-500 mt-0.5 break-words">{subtitle}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-1 shrink-0">
          {isWavePlot && (
            <button
              type="button"
              onClick={() => setLocalPlaying((p) => !p)}
              title={localPlaying ? 'Pause wave motion' : 'Play moving wave'}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-xs font-medium transition-colors whitespace-nowrap ${
                localPlaying
                  ? 'border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              {localPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              {localPlaying ? 'Live' : 'Paused'}
            </button>
          )}
          <button
            type="button"
            onClick={() => zoomBy(0.65)}
            title="Zoom in X-axis"
            className="p-1.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => zoomBy(1.5)}
            title="Zoom out X-axis"
            className="p-1.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={resetZoom}
            title="Reset zoom and pan"
            className="p-1.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleExportPng}
            title="Export plot as PNG"
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            PNG
          </button>
        </div>
      </div>

      {traces.length > 1 && (
        <div className="flex flex-wrap items-center gap-3 mb-2 text-xs">
          {traces.map((trace) => {
            const isHidden = hiddenIds.has(trace.id);
            return (
              <button
                key={trace.id}
                type="button"
                onClick={() => toggleTrace(trace.id)}
                className={`inline-flex items-center gap-1.5 transition-opacity whitespace-nowrap ${
                  isHidden ? 'opacity-40 line-through' : 'opacity-100'
                }`}
              >
                <span
                  className="inline-block w-3 h-0.5 rounded-full"
                  style={{
                    backgroundColor: trace.color,
                    borderBottom: trace.dashed ? `2px dashed ${trace.color}` : undefined,
                  }}
                />
                <span className="text-slate-700 font-medium">{trace.label}</span>
              </button>
            );
          })}
        </div>
      )}

      <div ref={containerRef} className="relative w-full">
        <canvas
          ref={canvasRef}
          style={{ width: '100%', height: `${height}px` }}
          className="cursor-crosshair block select-none touch-pan-y"
          onWheel={handleWheel}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={() => {
            handleMouseUp();
            setHoverInfo(null);
          }}
          onDoubleClick={resetZoom}
        />

        {hoverInfo && (
          <div className="pointer-events-none absolute top-2 right-2 sm:right-5 max-w-[calc(100%-16px)] bg-white/95 border border-slate-200 rounded px-2.5 py-1.5 text-[11px] font-mono tabular-nums text-slate-700 shadow-sm">
            <div>
              x = {formatTick(hoverInfo.x, activeXRange[1] - activeXRange[0])}
            </div>
            {hoverInfo.nearest.map((n) => (
              <div key={n.label} className="flex items-center gap-1.5">
                <span
                  className="inline-block w-2 h-2 rounded-xs shrink-0"
                  style={{ backgroundColor: n.color }}
                />
                <span className="truncate max-w-[140px]">{n.label}:</span>
                <span className="font-semibold">{n.y.toFixed(4)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[11px] text-slate-400">
        <span>Drag to pan · Ctrl+Wheel or buttons to zoom · Double-click to reset</span>
        {traces[0]?.x.length ? (
          <span className="font-mono tabular-nums">{traces[0].x.length} pts</span>
        ) : null}
      </div>

      {description && (
        <p className="mt-2.5 pt-2.5 border-t border-slate-100 text-xs text-slate-600 leading-relaxed">
          {description}
        </p>
      )}
    </div>
  );
};
