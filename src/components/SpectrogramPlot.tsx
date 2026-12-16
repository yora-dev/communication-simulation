import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { computeComplexFft } from '../dsp/fft';
import { generateWindow } from '../dsp/windows';
import type { SignalData, WindowType } from '../types/signal';

interface SpectrogramPlotProps {
  title: string;
  subtitle?: string;
  description?: string;
  signal: SignalData;
  fftSize?: number;
  hopRatio?: number;
  windowType?: WindowType;
  maxFreqHz?: number;
  height?: number;
}

/**
 * Maps normalized dB value u in [0, 1] to a clean scientific perceptually uniform palette
 * (deep slate-navy -> teal -> amber -> crisp ivory) without neon clichés.
 */
function colorMapViridisLike(u: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, u));
  if (t < 0.25) {
    const k = t / 0.25;
    return [
      Math.round(15 + k * 12),
      Math.round(23 + k * 55),
      Math.round(42 + k * 75),
    ];
  }
  if (t < 0.55) {
    const k = (t - 0.25) / 0.3;
    return [
      Math.round(27 + k * 14),
      Math.round(78 + k * 82),
      Math.round(117 + k * 25),
    ];
  }
  if (t < 0.82) {
    const k = (t - 0.55) / 0.27;
    return [
      Math.round(41 + k * 185),
      Math.round(160 + k * 35),
      Math.round(142 - k * 95),
    ];
  }
  const k = (t - 0.82) / 0.18;
  return [
    Math.round(226 + k * 27),
    Math.round(195 + k * 50),
    Math.round(47 + k * 120),
  ];
}

export const SpectrogramPlot: React.FC<SpectrogramPlotProps> = ({
  title,
  subtitle,
  description,
  signal,
  fftSize = 256,
  hopRatio = 0.25,
  windowType = 'hann',
  maxFreqHz,
  height = 250,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(720);
  const [hoverData, setHoverData] = useState<{
    t: number;
    f: number;
    db: number;
    px: number;
    py: number;
  } | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const obs = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width);
        if (w > 120) setWidth(w);
      }
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const stft = useMemo(() => {
    const samples = signal.samples;
    const nTotal = samples.length;
    const fs = signal.samplingRate;
    const nyquist = fs / 2;
    const effectiveFft = Math.min(
      Math.max(64, fftSize),
      Math.max(64, 1 << Math.floor(Math.log2(Math.max(64, nTotal))))
    );
    const hop = Math.max(8, Math.floor(effectiveFft * hopRatio));
    const win = generateWindow(effectiveFft, windowType);

    const numFrames =
      nTotal <= effectiveFft ? 1 : Math.max(1, Math.floor((nTotal - effectiveFft) / hop) + 1);
    // Cap rendered time columns to 240 for responsive performance on long audio
    const frameStride = Math.max(1, Math.ceil(numFrames / 240));
    const sampledFrames: number[] = [];
    for (let f = 0; f < numFrames; f += frameStride) {
      sampledFrames.push(f);
    }

    const freqLimit = maxFreqHz ? Math.min(nyquist, maxFreqHz) : nyquist;
    const binSpacing = fs / effectiveFft;
    const maxBin = Math.min(
      Math.floor(effectiveFft / 2),
      Math.max(2, Math.ceil(freqLimit / binSpacing))
    );
    const numCols = sampledFrames.length;
    const numRows = maxBin + 1;

    const dbGrid = new Float32Array(numCols * numRows);
    const frameTimes = new Float64Array(numCols);
    let globalMaxDb = -140;

    const buf = new Float64Array(effectiveFft);
    for (let c = 0; c < numCols; c++) {
      const fIdx = sampledFrames[c];
      const start = Math.min(Math.max(0, nTotal - effectiveFft), fIdx * hop);
      frameTimes[c] = (start + effectiveFft / 2) / fs;

      buf.fill(0);
      const copyLen = Math.min(effectiveFft, nTotal - start);
      let winSum = 0;
      for (let i = 0; i < copyLen; i++) {
        const w = win.coefficients[i];
        buf[i] = samples[start + i] * w;
        winSum += w;
      }
      if (winSum <= 0) winSum = 1;

      const { re, im } = computeComplexFft(buf);
      for (let k = 0; k <= maxBin; k++) {
        const scale = k === 0 || k === effectiveFft / 2 ? 1 / winSum : 2 / winSum;
        const mag = Math.hypot(re[k], im[k]) * scale;
        const db = 20 * Math.log10(Math.max(mag, 1e-7));
        dbGrid[c * numRows + k] = db;
        if (db > globalMaxDb) globalMaxDb = db;
      }
    }

    const minDb = Math.max(-110, globalMaxDb - 75);
    return {
      dbGrid,
      frameTimes,
      numCols,
      numRows,
      binSpacing,
      freqLimit,
      durationSec: nTotal / fs,
      minDb,
      maxDb: Math.max(minDb + 10, globalMaxDb),
      effectiveFft,
    };
  }, [signal, fftSize, hopRatio, windowType, maxFreqHz]);

  const margin = { top: 16, right: 64, bottom: 40, left: 58 };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
      canvas.width = width * dpr;
      canvas.height = height * dpr;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);

    const plotLeft = margin.left;
    const plotTop = margin.top;
    const plotWidth = Math.max(40, width - margin.left - margin.right);
    const plotHeight = Math.max(40, height - margin.top - margin.bottom);

    // Draw STFT cells into offscreen image buffer for crisp nearest/bilinear scaling
    const offscreen = document.createElement('canvas');
    offscreen.width = Math.max(1, stft.numCols);
    offscreen.height = Math.max(1, stft.numRows);
    const offCtx = offscreen.getContext('2d');
    if (offCtx) {
      const img = offCtx.createImageData(stft.numCols, stft.numRows);
      const spanDb = stft.maxDb - stft.minDb;
      for (let c = 0; c < stft.numCols; c++) {
        for (let r = 0; r < stft.numRows; r++) {
          const db = stft.dbGrid[c * stft.numRows + r];
          const u = (db - stft.minDb) / spanDb;
          const [R, G, B] = colorMapViridisLike(u);
          // Flip vertically so row 0 (0 Hz) sits at bottom
          const yImg = stft.numRows - 1 - r;
          const p = (yImg * stft.numCols + c) * 4;
          img.data[p] = R;
          img.data[p + 1] = G;
          img.data[p + 2] = B;
          img.data[p + 3] = 255;
        }
      }
      offCtx.putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = stft.numCols < 80;
      ctx.drawImage(offscreen, plotLeft, plotTop, plotWidth, plotHeight);
    }

    // Border
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1;
    ctx.strokeRect(plotLeft, plotTop, plotWidth, plotHeight);

    // Ticks
    ctx.fillStyle = '#475569';
    ctx.font = '400 10px "IBM Plex Mono", monospace';

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const xCount = 5;
    for (let i = 0; i <= xCount; i++) {
      const frac = i / xCount;
      const tVal = frac * stft.durationSec;
      const px = plotLeft + frac * plotWidth;
      ctx.fillText(
        stft.durationSec < 0.5 ? tVal.toFixed(3) : tVal.toFixed(2),
        px,
        plotTop + plotHeight + 6
      );
    }

    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const yCount = 4;
    for (let i = 0; i <= yCount; i++) {
      const frac = i / yCount;
      const fVal = frac * stft.freqLimit;
      const py = plotTop + plotHeight - frac * plotHeight;
      ctx.fillText(fVal >= 1000 ? `${(fVal / 1000).toFixed(1)}k` : `${Math.round(fVal)}`, plotLeft - 6, py);
    }

    // Colorbar legend on right
    const barX = plotLeft + plotWidth + 12;
    const barW = 12;
    for (let y = 0; y < plotHeight; y++) {
      const u = 1 - y / Math.max(1, plotHeight - 1);
      const [R, G, B] = colorMapViridisLike(u);
      ctx.fillStyle = `rgb(${R},${G},${B})`;
      ctx.fillRect(barX, plotTop + y, barW, 1.5);
    }
    ctx.strokeStyle = '#CBD5E1';
    ctx.strokeRect(barX, plotTop, barW, plotHeight);

    ctx.fillStyle = '#475569';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(`${Math.round(stft.maxDb)} dB`, barX + barW + 4, plotTop);
    ctx.textBaseline = 'bottom';
    ctx.fillText(`${Math.round(stft.minDb)} dB`, barX + barW + 4, plotTop + plotHeight);

    // Axis Labels
    ctx.fillStyle = '#334155';
    ctx.font = '500 11px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText('Time (s)', plotLeft + plotWidth / 2, height - 4);

    ctx.save();
    ctx.translate(14, plotTop + plotHeight / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('Frequency (Hz)', 0, 0);
    ctx.restore();
  }, [stft, width, height, margin.bottom, margin.left, margin.right, margin.top]);

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const plotLeft = margin.left;
    const plotTop = margin.top;
    const plotWidth = Math.max(40, width - margin.left - margin.right);
    const plotHeight = Math.max(40, height - margin.top - margin.bottom);

    if (
      px >= plotLeft &&
      px <= plotLeft + plotWidth &&
      py >= plotTop &&
      py <= plotTop + plotHeight
    ) {
      const uX = (px - plotLeft) / plotWidth;
      const uY = 1 - (py - plotTop) / plotHeight;
      const col = Math.min(stft.numCols - 1, Math.max(0, Math.floor(uX * stft.numCols)));
      const row = Math.min(stft.numRows - 1, Math.max(0, Math.floor(uY * stft.numRows)));
      const db = stft.dbGrid[col * stft.numRows + row];
      setHoverData({
        t: uX * stft.durationSec,
        f: row * stft.binSpacing,
        db,
        px,
        py,
      });
    } else {
      setHoverData(null);
    }
  };

  const handleExportPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-slate-900 leading-snug">{title}</h3>
          {subtitle && <p className="text-xs text-slate-500 mt-0.5 break-words">{subtitle}</p>}
        </div>
        <button
          type="button"
          onClick={handleExportPng}
          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          PNG
        </button>
      </div>

      <div ref={containerRef} className="relative w-full">
        <canvas
          ref={canvasRef}
          style={{ width: '100%', height: `${height}px` }}
          className="cursor-crosshair block select-none touch-pan-y"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverData(null)}
        />
        {hoverData && (
          <div className="pointer-events-none absolute top-2 right-2 sm:right-16 max-w-[calc(100%-16px)] bg-white/95 border border-slate-200 rounded px-2.5 py-1.5 text-[11px] font-mono tabular-nums text-slate-700 shadow-sm">
            <div>t = {hoverData.t.toFixed(3)} s</div>
            <div>f = {hoverData.f.toFixed(1)} Hz</div>
            <div>|X| = {hoverData.db.toFixed(1)} dBV</div>
          </div>
        )}
      </div>

      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[11px] text-slate-400">
        <span>STFT Waterfall · FFT = {stft.effectiveFft} pts · {windowType} window</span>
        <span className="font-mono tabular-nums">Δf = {stft.binSpacing.toFixed(1)} Hz</span>
      </div>

      {description && (
        <p className="mt-2.5 pt-2.5 border-t border-slate-100 text-xs text-slate-600 leading-relaxed">
          {description}
        </p>
      )}
    </div>
  );
};
