import React from 'react';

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
  const totalPhaseRad = 2 * Math.PI * frequencyHz * timeOffsetSec + (phaseDeg * Math.PI) / 180;
  const realComp = amplitude * Math.cos(totalPhaseRad);
  const imagComp = amplitude * Math.sin(totalPhaseRad);

  const cx = 130;
  const cy = 120;
  const maxRadius = 86;
  const normR = amplitude > 0 ? maxRadius : 0;
  const tipX = cx + normR * Math.cos(totalPhaseRad);
  const tipY = cy - normR * Math.sin(totalPhaseRad);

  const normalizedDeg = (((totalPhaseRad * 180) / Math.PI) % 360 + 360) % 360;

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-4">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-sm font-semibold text-slate-900">Phasor Explorer</h3>
        <span className="text-xs font-mono tabular-nums text-slate-500">
          {amplitude.toFixed(2)}∠{phaseDeg.toFixed(0)}° V
        </span>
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
            x1={tipX}
            y1={tipY}
            x2={tipX}
            y2={cy}
            stroke="#0284C7"
            strokeDasharray="3 3"
            strokeWidth="1.2"
          />
          <line
            x1={tipX}
            y1={tipY}
            x2={cx}
            y2={tipY}
            stroke="#059669"
            strokeDasharray="3 3"
            strokeWidth="1.2"
          />

          {/* Phasor vector */}
          <line x1={cx} y1={cy} x2={tipX} y2={tipY} stroke="#0F172A" strokeWidth="2.5" />
          <circle cx={tipX} cy={tipY} r="4.5" fill="#0284C7" />
          <circle cx={cx} cy={cy} r="3" fill="#0F172A" />
        </svg>

        <div className="space-y-2 text-xs">
          <div className="p-2.5 bg-slate-50 rounded border border-slate-200 space-y-1.5 font-mono tabular-nums">
            <div className="flex justify-between">
              <span className="text-slate-500">Magnitude |X|</span>
              <span className="font-semibold text-slate-900">{amplitude.toFixed(3)} V</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Angle φ</span>
              <span className="font-semibold text-slate-900">
                {normalizedDeg.toFixed(1)}° ({totalPhaseRad.toFixed(3)} rad)
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-sky-700">Re&#123;X&#125; = A cos(θ)</span>
              <span className="font-semibold text-sky-700">{realComp.toFixed(3)} V</span>
            </div>
            <div className="flex justify-between">
              <span className="text-emerald-700">Im&#123;X&#125; = A sin(θ)</span>
              <span className="font-semibold text-emerald-700">{imagComp.toFixed(3)} V</span>
            </div>
          </div>
          <p className="text-slate-600 leading-relaxed">
            Sine convention: <span className="font-mono">x(t) = Im&#123;A e^(j(2πft + φ))&#125;</span>.
            The vertical (imaginary) projection equals the instantaneous waveform height at{' '}
            <span className="font-mono">t = {(timeOffsetSec * 1000).toFixed(2)} ms</span>.
          </p>
        </div>
      </div>
    </div>
  );
};
