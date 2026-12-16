import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { useGlobalWaveMotion } from '../utils/waveMotion';

interface PhasorDiagramProps {
  amplitude: number;
  frequencyHz: number;
  phaseDeg: number;
  timeOffsetSec?: number;
}

/**
 * Interactive SVG Phasor Explorer showing magnitude, angle, and real/imaginary components.
 * Consistent with x(t) = A * sin(2*pi*f*t + phi) = Im{ A * e^{j*(2*pi*f*t + phi)} }.
 */
export const PhasorDiagram: React.FC<PhasorDiagramProps> = ({
  amplitude,
  frequencyHz,
  phaseDeg,
  timeOffsetSec = 0,
}) => {
  const { globalPlaying, speed } = useGlobalWaveMotion();
  const [localPlaying, setLocalPlaying] = useState(true);
  const livePhaseRadRef = useRef(0);

  const projXRef = useRef<SVGLineElement>(null);
  const projYRef = useRef<SVGLineElement>(null);
  const vectorRef = useRef<SVGLineElement>(null);
  const tipRef = useRef<SVGCircleElement>(null);
  const angleTextRef = useRef<HTMLSpanElement>(null);
  const realTextRef = useRef<HTMLSpanElement>(null);
  const imagTextRef = useRef<HTMLSpanElement>(null);
  const timeTextRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    setLocalPlaying(globalPlaying);
  }, [globalPlaying]);

  const cx = 130;
  const cy = 120;
  const maxRadius = 86;

  const applyPhasorGeometry = (extraRad: number) => {
    const baseRad = 2 * Math.PI * frequencyHz * timeOffsetSec + (phaseDeg * Math.PI) / 180;
    const totalPhaseRad = baseRad + extraRad;
    const realComp = amplitude * Math.cos(totalPhaseRad);
    const imagComp = amplitude * Math.sin(totalPhaseRad);

    const normR = amplitude > 0 ? maxRadius : 0;
    const tipX = cx + normR * Math.cos(totalPhaseRad);
    const tipY = cy - normR * Math.sin(totalPhaseRad);
    const normalizedDeg = (((totalPhaseRad * 180) / Math.PI) % 360 + 360) % 360;
    const displayTimeSec =
      frequencyHz > 0 ? timeOffsetSec + extraRad / (2 * Math.PI * frequencyHz) : timeOffsetSec;

    if (projXRef.current) {
      projXRef.current.setAttribute('x1', tipX.toFixed(2));
      projXRef.current.setAttribute('y1', tipY.toFixed(2));
      projXRef.current.setAttribute('x2', tipX.toFixed(2));
      projXRef.current.setAttribute('y2', String(cy));
    }
    if (projYRef.current) {
      projYRef.current.setAttribute('x1', tipX.toFixed(2));
      projYRef.current.setAttribute('y1', tipY.toFixed(2));
      projYRef.current.setAttribute('x2', String(cx));
      projYRef.current.setAttribute('y2', tipY.toFixed(2));
    }
    if (vectorRef.current) {
      vectorRef.current.setAttribute('x2', tipX.toFixed(2));
      vectorRef.current.setAttribute('y2', tipY.toFixed(2));
    }
    if (tipRef.current) {
      tipRef.current.setAttribute('cx', tipX.toFixed(2));
      tipRef.current.setAttribute('cy', tipY.toFixed(2));
    }
    if (angleTextRef.current) {
      angleTextRef.current.textContent = `${normalizedDeg.toFixed(1)}° (${(
        (normalizedDeg * Math.PI) /
        180
      ).toFixed(3)} rad)`;
    }
    if (realTextRef.current) {
      realTextRef.current.textContent = `${realComp.toFixed(3)} V`;
    }
    if (imagTextRef.current) {
      imagTextRef.current.textContent = `${imagComp.toFixed(3)} V`;
    }
    if (timeTextRef.current) {
      timeTextRef.current.textContent = `t = ${(displayTimeSec * 1000).toFixed(2)} ms`;
    }
  };

  useEffect(() => {
    applyPhasorGeometry(livePhaseRadRef.current);
  }, [amplitude, frequencyHz, phaseDeg, timeOffsetSec]);

  useEffect(() => {
    if (!localPlaying || frequencyHz <= 0) return;
    let rafId = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dtSec = Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;
      // Scale angular velocity visually so low and high frequencies rotate smoothly without aliasing
      const visualRevPerSec = Math.min(2.2, Math.max(0.2, frequencyHz / 140)) * speed;
      livePhaseRadRef.current = (livePhaseRadRef.current + 2 * Math.PI * visualRevPerSec * dtSec) % (2 * Math.PI * 1000);
      applyPhasorGeometry(livePhaseRadRef.current);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [localPlaying, speed, amplitude, frequencyHz, phaseDeg, timeOffsetSec]);

  const initialRad = 2 * Math.PI * frequencyHz * timeOffsetSec + (phaseDeg * Math.PI) / 180;
  const realComp = amplitude * Math.cos(initialRad);
  const imagComp = amplitude * Math.sin(initialRad);
  const normR = amplitude > 0 ? maxRadius : 0;
  const tipX = cx + normR * Math.cos(initialRad);
  const tipY = cy - normR * Math.sin(initialRad);
  const normalizedDeg = (((initialRad * 180) / Math.PI) % 360 + 360) % 360;

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <h3 className="text-sm font-semibold text-slate-900">Phasor Explorer</h3>
        <div className="flex items-center gap-2">
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {amplitude.toFixed(2)}∠{phaseDeg.toFixed(0)}° V
          </span>
          <button
            type="button"
            onClick={() => setLocalPlaying((p) => !p)}
            title={localPlaying ? 'Pause phasor rotation' : 'Play phasor rotation'}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              localPlaying
                ? 'border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100'
                : 'border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            {localPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            {localPlaying ? 'Live' : 'Paused'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
        <svg viewBox="0 0 260 240" className="w-full max-w-[240px] mx-auto">
          {/* Reference circles */}
          <circle cx={cx} cy={cy} r={maxRadius} fill="none" stroke="#E2E8F0" strokeWidth="1" />
          <circle
            cx={cx}
            cy={cy}
            r={maxRadius * 0.5}
            fill="none"
            stroke="#F1F5F9"
            strokeDasharray="3 3"
          />

          {/* Real and Imaginary axes */}
          <line x1={20} y1={cy} x2={240} y2={cy} stroke="#CBD5E1" strokeWidth="1" />
          <line x1={cx} y1={18} x2={cx} y2={222} stroke="#CBD5E1" strokeWidth="1" />

          <text x={236} y={cy - 6} fontSize="10" fill="#64748B" textAnchor="end">
            Re
          </text>
          <text x={cx + 6} y={24} fontSize="10" fill="#64748B">
            Im
          </text>

          {/* Projections */}
          <line
            ref={projXRef}
            x1={tipX}
            y1={tipY}
            x2={tipX}
            y2={cy}
            stroke="#0284C7"
            strokeDasharray="3 3"
            strokeWidth="1.2"
          />
          <line
            ref={projYRef}
            x1={tipX}
            y1={tipY}
            x2={cx}
            y2={tipY}
            stroke="#059669"
            strokeDasharray="3 3"
            strokeWidth="1.2"
          />

          {/* Phasor vector */}
          <line ref={vectorRef} x1={cx} y1={cy} x2={tipX} y2={tipY} stroke="#0F172A" strokeWidth="2.5" />
          <circle ref={tipRef} cx={tipX} cy={tipY} r="4.5" fill="#0284C7" />
          <circle cx={cx} cy={cy} r="3" fill="#0F172A" />
        </svg>

        <div className="space-y-2 text-xs">
          <div className="p-2.5 bg-slate-50 rounded border border-slate-200 space-y-1.5 font-mono tabular-nums">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Magnitude |X|</span>
              <span className="font-semibold text-slate-900 text-right">{amplitude.toFixed(3)} V</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Angle θ</span>
              <span ref={angleTextRef} className="font-semibold text-slate-900 text-right">
                {normalizedDeg.toFixed(1)}° ({initialRad.toFixed(3)} rad)
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-sky-700">Re&#123;X&#125; = A cos(θ)</span>
              <span ref={realTextRef} className="font-semibold text-sky-700 text-right">
                {realComp.toFixed(3)} V
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-emerald-700">Im&#123;X&#125; = A sin(θ)</span>
              <span ref={imagTextRef} className="font-semibold text-emerald-700 text-right">
                {imagComp.toFixed(3)} V
              </span>
            </div>
          </div>
          <p className="text-slate-600 leading-relaxed">
            Sine convention: <span className="font-mono">x(t) = Im&#123;A e^(j(2πft + φ))&#125;</span>.
            The vertical (imaginary) projection equals the instantaneous waveform height at{' '}
            <span ref={timeTextRef} className="font-mono tabular-nums">
              t = {(timeOffsetSec * 1000).toFixed(2)} ms
            </span>
            .
          </p>
        </div>
      </div>
    </div>
  );
};
