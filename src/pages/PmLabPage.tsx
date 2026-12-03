import React, { useEffect, useMemo, useState } from 'react';
import { Download, RotateCcw } from 'lucide-react';
import { AudioPlayerBar } from '../components/AudioPlayerBar';
import { SliderControl, ValidationBanner } from '../components/ControlDeck';
import { MeasurementsPanel } from '../components/MeasurementsPanel';
import { SignalPlot } from '../components/SignalPlot';
import { runSingleTonePmSimulation } from '../modulation/pm';
import {
  exportExperimentJson,
  exportSignalsToCsv,
  exportSpectrumToCsv,
  validateSamplingParameters,
} from '../utils/validation';

export interface PmLabPreset {
  carrierAmplitude?: number;
  carrierFrequency?: number;
  messageFrequency?: number;
  phaseDeviationRad?: number;
  samplingRate?: number;
  duration?: number;
}

export const PmLabPage: React.FC<{ preset?: PmLabPreset | null }> = ({ preset }) => {
  const [carrierAmplitude, setCarrierAmplitude] = useState(1.0);
  const [carrierFrequency, setCarrierFrequency] = useState(1500);
  const [messageFrequency, setMessageFrequency] = useState(100);
  const [phaseDeviationRad, setPhaseDeviationRad] = useState(2.0);
  const [samplingRate, setSamplingRate] = useState(20000);
  const [duration, setDuration] = useState(0.1);

  useEffect(() => {
    if (!preset) return;
    if (preset.carrierAmplitude !== undefined) setCarrierAmplitude(preset.carrierAmplitude);
    if (preset.carrierFrequency !== undefined) setCarrierFrequency(preset.carrierFrequency);
    if (preset.messageFrequency !== undefined) setMessageFrequency(preset.messageFrequency);
    if (preset.phaseDeviationRad !== undefined) setPhaseDeviationRad(preset.phaseDeviationRad);
    if (preset.samplingRate !== undefined) setSamplingRate(preset.samplingRate);
    if (preset.duration !== undefined) setDuration(preset.duration);
  }, [preset]);

  const handleReset = () => {
    setCarrierAmplitude(1.0);
    setCarrierFrequency(1500);
    setMessageFrequency(100);
    setPhaseDeviationRad(2.0);
    setSamplingRate(20000);
    setDuration(0.1);
  };

  const equivFreqDevHz = phaseDeviationRad * messageFrequency;
  const phaseDeviationDeg = (phaseDeviationRad * 180) / Math.PI;

  const validationIssues = useMemo(() => {
    const issues = validateSamplingParameters({
      signalFreqHz: messageFrequency,
      carrierFreqHz: carrierFrequency,
      samplingRateHz: samplingRate,
      durationSec: duration,
    });
    const carson = 2 * (equivFreqDevHz + messageFrequency);
    if (carrierFrequency + carson / 2 >= samplingRate / 2) {
      issues.push({
        severity: 'warning',
        code: 'PM_SIDEBAND_ALIASING',
        message: `Upper Carson sidebands (${(carrierFrequency + carson / 2).toFixed(0)} Hz) approach or exceed Nyquist (${samplingRate / 2} Hz). Increase fs or lower Δθ / fm.`,
      });
    }
    return issues;
  }, [messageFrequency, carrierFrequency, equivFreqDevHz, samplingRate, duration]);

  const hasFatal = validationIssues.some((v) => v.severity === 'error');

  const result = useMemo(() => {
    if (hasFatal) return null;
    try {
      return runSingleTonePmSimulation({
        carrierAmplitude,
        carrierFrequency,
        messageFrequency,
        phaseDeviationRad,
        samplingRate,
        duration,
      });
    } catch {
      return null;
    }
  }, [
    hasFatal,
    carrierAmplitude,
    carrierFrequency,
    messageFrequency,
    phaseDeviationRad,
    samplingRate,
    duration,
  ]);

  const besselStemSeries = useMemo(() => {
    if (!result) return { x: [], y: [] };
    const pts: { f: number; a: number }[] = [];
    for (const row of result.besselTable) {
      if (row.order === 0) {
        pts.push({ f: carrierFrequency, a: row.amplitudeVolts });
      } else {
        if (row.lowerFreqHz >= 0) pts.push({ f: row.lowerFreqHz, a: row.amplitudeVolts });
        if (row.upperFreqHz <= samplingRate / 2)
          pts.push({ f: row.upperFreqHz, a: row.amplitudeVolts });
      }
    }
    pts.sort((a, b) => a.f - b.f);
    return { x: pts.map((p) => p.f), y: pts.map((p) => p.a) };
  }, [result, carrierFrequency, samplingRate]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg px-4 py-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Module 4: Phase Modulation (PM) Lab</h1>
          <p className="text-xs text-slate-500">
            Single-tone PM · Phase deviation Δθ (k_p·A_m) · Instantaneous phase & frequency ·
            Bessel J_n(Δθ) spectrum · Coherent phase demodulation
          </p>
        </div>

        <button
          type="button"
          onClick={handleReset}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset
        </button>
      </div>

      <ValidationBanner messages={validationIssues} />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-4 space-y-4 bg-white border border-slate-200 rounded-lg p-4">
          <div className="p-2.5 rounded-md bg-slate-50 border border-slate-200 text-xs">
            <div className="font-mono text-slate-800 font-medium">
              s(t) = A_c cos[2πf_c t + Δθ cos(2πf_m t)]
            </div>
            <div className="text-slate-500 mt-1">
              {result?.theoretical.classification ?? '—'} · Δθ ={' '}
              <span className="font-mono font-semibold text-slate-900">
                {phaseDeviationRad.toFixed(2)} rad ({phaseDeviationDeg.toFixed(1)}°)
              </span>
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-700">
              Quick Phase Deviation Presets
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { label: '0.4 rad (NB)', val: 0.4 },
                { label: '2.4 rad (J₀≈0)', val: 2.4 },
                { label: '4.0 rad (WB)', val: 4.0 },
              ].map((p) => (
                <button
                  key={p.val}
                  type="button"
                  onClick={() => setPhaseDeviationRad(p.val)}
                  className={`py-1.5 px-2 text-xs font-medium rounded border transition-colors ${
                    Math.abs(phaseDeviationRad - p.val) < 0.05
                      ? 'bg-sky-600 border-sky-600 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <SliderControl
            label="Peak Phase Deviation (Δθ = k_p · A_m)"
            value={phaseDeviationRad}
            min={0.1}
            max={6.0}
            step={0.1}
            unit="rad"
            onChange={setPhaseDeviationRad}
            hint={`Equivalent peak freq deviation Δf_eq = Δθ · f_m = ${equivFreqDevHz.toFixed(1)} Hz`}
          />
          <SliderControl
            label="Message Frequency (f_m)"
            value={messageFrequency}
            min={20}
            max={400}
            step={10}
            unit="Hz"
            onChange={setMessageFrequency}
            hint="Increasing f_m increases Δf_eq and Carson bandwidth linearly in PM."
          />
          <SliderControl
            label="Carrier Frequency (f_c)"
            value={carrierFrequency}
            min={400}
            max={4000}
            step={50}
            unit="Hz"
            onChange={setCarrierFrequency}
          />
          <SliderControl
            label="Carrier Amplitude (A_c)"
            value={carrierAmplitude}
            min={0.2}
            max={5.0}
            step={0.1}
            unit="V"
            onChange={setCarrierAmplitude}
          />

          <div className="pt-3 border-t border-slate-200 space-y-3">
            <SliderControl
              label="Sampling Frequency (f_s)"
              value={samplingRate}
              min={5000}
              max={40000}
              step={1000}
              unit="Hz"
              onChange={setSamplingRate}
            />
            <SliderControl
              label="Simulation Duration"
              value={duration}
              min={0.02}
              max={0.2}
              step={0.01}
              unit="s"
              onChange={setDuration}
            />
          </div>

          <div className="p-3 rounded-md border border-slate-200 bg-slate-50 text-xs text-slate-700 leading-relaxed space-y-1.5">
            <div className="font-semibold text-slate-900">PM vs FM Relationship</div>
            <p>
              In PM, instantaneous phase deviation tracks the message directly (
              <span className="font-mono">Δφ(t) = k_p m(t)</span>), while instantaneous frequency
              tracks its derivative (
              <span className="font-mono">f_i(t) = f_c + (k_p/2π) dm/dt</span>).
            </p>
          </div>

          {result && (
            <div className="pt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  exportSignalsToCsv('pm_waveforms.csv', [
                    result.message,
                    result.modulated,
                    result.phaseDeviation,
                    result.instantaneousFrequency,
                    result.demodulated,
                  ])
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded"
              >
                <Download className="w-3.5 h-3.5" />
                Waveforms CSV
              </button>
              <button
                type="button"
                onClick={() => exportSpectrumToCsv('pm_spectrum.csv', result.modulatedSpectrum)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded"
              >
                <Download className="w-3.5 h-3.5" />
                Spectrum CSV
              </button>
              <button
                type="button"
                onClick={() =>
                  exportExperimentJson('pm_results.json', {
                    theoretical: result.theoretical,
                    measured: result.measured,
                    besselTable: result.besselTable,
                  })
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded"
              >
                <Download className="w-3.5 h-3.5" />
                Results JSON
              </button>
            </div>
          )}
        </div>

        <div className="xl:col-span-8 space-y-4">
          {result && (
            <>
              <AudioPlayerBar
                signals={[
                  { id: 'msg', label: 'Message m(t)', signal: result.message },
                  { id: 'pm', label: 'PM Signal s(t)', signal: result.modulated },
                  { id: 'dem', label: 'Demodulated m̂(t)', signal: result.demodulated },
                ]}
              />

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <SignalPlot
                  title="PM Modulated Waveform (Constant Envelope)"
                  subtitle="Maximum cycle compression occurs on steepest positive slope of m(t)"
                  description={`Shows s(t) = Ac cos[2πfct + Δθ cos(2πfmt)] with constant peak amplitude ${carrierAmplitude.toFixed(2)} V. Unlike FM, peak carrier frequency compression occurs where dm/dt is steepest rather than at the peaks of m(t).`}
                  xLabel="Time (s)"
                  yLabel="Amplitude (V)"
                  defaultXRange={[0, Math.min(duration, 2 / messageFrequency)]}
                  traces={[
                    {
                      id: 'pm',
                      label: 'PM Waveform s(t)',
                      x: result.modulated.time,
                      y: result.modulated.samples,
                      color: '#0284C7',
                      lineWidth: 1.4,
                    },
                  ]}
                  height={230}
                />

                <SignalPlot
                  title="Phase Deviation Δφ(t) & Original Message m(t)"
                  subtitle={`Δθ = ±${phaseDeviationRad.toFixed(2)} rad · Δf_eq = ±${equivFreqDevHz.toFixed(1)} Hz`}
                  description="Overlays carrier phase deviation Δφ(t) = kp·m(t) (purple) against the modulating message m(t) (dashed black), confirming that phase varies directly in lockstep with message amplitude."
                  xLabel="Time (s)"
                  yLabel="Amplitude / Phase (V, rad)"
                  defaultXRange={[0, Math.min(duration, 2.5 / messageFrequency)]}
                  traces={[
                    {
                      id: 'phi',
                      label: 'Phase Deviation Δφ(t) (rad)',
                      x: result.phaseDeviation.time,
                      y: result.phaseDeviation.samples,
                      color: '#7C3AED',
                      lineWidth: 2,
                    },
                    {
                      id: 'msg',
                      label: 'Message m(t) (V)',
                      x: result.message.time,
                      y: result.message.samples,
                      color: '#0F172A',
                      dashed: true,
                      lineWidth: 1.5,
                    },
                  ]}
                  height={230}
                />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <SignalPlot
                  title="PM Spectrum vs Theoretical Bessel Sidebands"
                  subtitle={`Carson’s Rule B_T = 2(Δθ + 1)f_m = ${result.theoretical.carsonBandwidthHz.toFixed(0)} Hz`}
                  description="Compares the numerical FFT magnitude spectrum (black) with theoretical Bessel sideband heights Ac|Jn(Δθ)| (red) at fc ± n·fm. Bandwidth grows linearly with fm because Δθ stays fixed."
                  xLabel="Frequency (Hz)"
                  yLabel="Magnitude (V)"
                  defaultXRange={[
                    Math.max(0, carrierFrequency - result.theoretical.carsonBandwidthHz * 0.85),
                    Math.min(
                      samplingRate / 2,
                      carrierFrequency + result.theoretical.carsonBandwidthHz * 0.85
                    ),
                  ]}
                  traces={[
                    {
                      id: 'fft',
                      label: 'Numerical FFT |S(f)|',
                      x: result.modulatedSpectrum.frequencies,
                      y: result.modulatedSpectrum.magnitudes,
                      color: '#0F172A',
                      lineWidth: 1.5,
                    },
                    {
                      id: 'bessel',
                      label: 'Theoretical A_c|J_n(Δθ)|',
                      x: besselStemSeries.x,
                      y: besselStemSeries.y,
                      color: '#DC2626',
                      stem: true,
                      lineWidth: 1.5,
                    },
                  ]}
                  height={250}
                />

                <SignalPlot
                  title="Original vs PM Demodulated Message"
                  subtitle={`Correlation r = ${result.measured.reconstructionCorrelation.toFixed(4)} · RMSE = ${result.measured.reconstructionRmse.toFixed(4)} V`}
                  description="Compares the original message m(t) against the waveform recovered by subtracting the carrier phase 2πfct from the unwrapped analytic phase and low-pass filtering."
                  xLabel="Time (s)"
                  yLabel="Amplitude (V)"
                  traces={[
                    {
                      id: 'orig',
                      label: 'Original Message m(t)',
                      x: result.message.time,
                      y: result.message.samples,
                      color: '#0F172A',
                      lineWidth: 2,
                    },
                    {
                      id: 'dem',
                      label: 'PM Demodulated m̂(t)',
                      x: result.demodulated.time,
                      y: result.demodulated.samples,
                      color: '#059669',
                      dashed: true,
                      lineWidth: 2,
                    },
                  ]}
                  height={250}
                />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <MeasurementsPanel
                  title="PM Theoretical vs Measured Metrics"
                  showTheoreticalColumn
                  rows={[
                    {
                      label: 'Peak Phase Deviation (Δθ)',
                      theoretical: `${result.theoretical.phaseDeviationRad.toFixed(3)} rad (${result.theoretical.phaseDeviationDeg.toFixed(1)}°)`,
                      measured: `${result.measured.peakPhaseDeviationRad.toFixed(3)} rad`,
                    },
                    {
                      label: 'Equivalent Peak Freq Deviation (Δf_eq = Δθ·f_m)',
                      theoretical: `${result.theoretical.equivalentFreqDeviationHz.toFixed(1)} Hz`,
                      measured: `${result.measured.peakFreqDeviationHz.toFixed(1)} Hz`,
                    },
                    {
                      label: 'Carson’s Rule Bandwidth (B_T)',
                      theoretical: `${result.theoretical.carsonBandwidthHz.toFixed(1)} Hz`,
                      measured: `2(${equivFreqDevHz.toFixed(0)} + ${messageFrequency}) = ${result.theoretical.carsonBandwidthHz.toFixed(0)} Hz`,
                    },
                    {
                      label: 'Envelope Ripple (Constant-Envelope Check)',
                      theoretical: '0.0000 Vpp',
                      measured: `${result.measured.envelopeRippleVpp.toFixed(4)} Vpp`,
                    },
                    {
                      label: 'Carrier Power (A_c² / 2)',
                      theoretical: `${result.theoretical.carrierPower.toFixed(4)} W`,
                      measured: `${result.theoretical.carrierPower.toFixed(4)} W`,
                    },
                    {
                      label: 'PM Demodulation Fidelity',
                      theoretical: 'r = 1.0000',
                      measured: `r = ${result.measured.reconstructionCorrelation.toFixed(4)} · RMSE = ${result.measured.reconstructionRmse.toFixed(4)} V`,
                    },
                  ]}
                />

                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <h3 className="text-sm font-semibold text-slate-900 mb-1">
                    Bessel-Spectrum Explorer: J_n(Δθ = {phaseDeviationRad.toFixed(2)})
                  </h3>
                  <p className="text-[11px] text-slate-500 mb-2.5">
                    Like FM, single-tone PM sidebands follow A_c|J_n(Δθ)| at f_c ± n·f_m.
                  </p>
                  <div className="max-h-[260px] overflow-y-auto">
                    <table className="w-full text-xs font-mono tabular-nums">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 text-left">
                          <th className="py-1 pr-2">n</th>
                          <th className="py-1 px-2 text-right">J_n(Δθ)</th>
                          <th className="py-1 px-2 text-right">A_c|J_n| (V)</th>
                          <th className="py-1 pl-2 text-right">f_c ± n·f_m (Hz)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {result.besselTable.map((row) => (
                          <tr key={row.order} className="hover:bg-slate-50">
                            <td className="py-1.5 pr-2 font-semibold text-slate-800">{row.order}</td>
                            <td className="py-1.5 px-2 text-right text-slate-700">
                              {row.jn.toFixed(4)}
                            </td>
                            <td className="py-1.5 px-2 text-right font-semibold text-sky-700">
                              {row.amplitudeVolts.toFixed(4)}
                            </td>
                            <td className="py-1.5 pl-2 text-right text-slate-600">
                              {row.order === 0
                                ? `${carrierFrequency}`
                                : `${row.lowerFreqHz}, ${row.upperFreqHz}`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
