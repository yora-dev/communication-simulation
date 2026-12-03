import React, { useEffect, useMemo, useState } from 'react';
import { Download, RotateCcw } from 'lucide-react';
import { AudioPlayerBar } from '../components/AudioPlayerBar';
import { SliderControl, ValidationBanner } from '../components/ControlDeck';
import { MeasurementsPanel } from '../components/MeasurementsPanel';
import { SignalPlot } from '../components/SignalPlot';
import { runSingleToneFmSimulation } from '../modulation/fm';
import {
  exportExperimentJson,
  exportSignalsToCsv,
  exportSpectrumToCsv,
  validateSamplingParameters,
} from '../utils/validation';

export interface FmLabPreset {
  carrierAmplitude?: number;
  carrierFrequency?: number;
  messageFrequency?: number;
  frequencyDeviationHz?: number;
  samplingRate?: number;
  duration?: number;
}

export const FmLabPage: React.FC<{ preset?: FmLabPreset | null }> = ({ preset }) => {
  const [carrierAmplitude, setCarrierAmplitude] = useState(1.0);
  const [carrierFrequency, setCarrierFrequency] = useState(1500);
  const [messageFrequency, setMessageFrequency] = useState(100);
  const [frequencyDeviationHz, setFrequencyDeviationHz] = useState(300);
  const [samplingRate, setSamplingRate] = useState(20000);
  const [duration, setDuration] = useState(0.1);

  useEffect(() => {
    if (!preset) return;
    if (preset.carrierAmplitude !== undefined) setCarrierAmplitude(preset.carrierAmplitude);
    if (preset.carrierFrequency !== undefined) setCarrierFrequency(preset.carrierFrequency);
    if (preset.messageFrequency !== undefined) setMessageFrequency(preset.messageFrequency);
    if (preset.frequencyDeviationHz !== undefined)
      setFrequencyDeviationHz(preset.frequencyDeviationHz);
    if (preset.samplingRate !== undefined) setSamplingRate(preset.samplingRate);
    if (preset.duration !== undefined) setDuration(preset.duration);
  }, [preset]);

  const handleReset = () => {
    setCarrierAmplitude(1.0);
    setCarrierFrequency(1500);
    setMessageFrequency(100);
    setFrequencyDeviationHz(300);
    setSamplingRate(20000);
    setDuration(0.1);
  };

  const beta = messageFrequency > 0 ? frequencyDeviationHz / messageFrequency : 0;

  const validationIssues = useMemo(() => {
    const issues = validateSamplingParameters({
      signalFreqHz: messageFrequency,
      carrierFreqHz: carrierFrequency,
      samplingRateHz: samplingRate,
      durationSec: duration,
    });
    const carson = 2 * (frequencyDeviationHz + messageFrequency);
    if (carrierFrequency + carson / 2 >= samplingRate / 2) {
      issues.push({
        severity: 'warning',
        code: 'FM_SIDEBAND_ALIASING',
        message: `Upper Carson sidebands (${(carrierFrequency + carson / 2).toFixed(0)} Hz) approach or exceed Nyquist (${samplingRate / 2} Hz). Increase fs or lower Δf.`,
      });
    }
    return issues;
  }, [messageFrequency, carrierFrequency, frequencyDeviationHz, samplingRate, duration]);

  const hasFatal = validationIssues.some((v) => v.severity === 'error');

  const result = useMemo(() => {
    if (hasFatal) return null;
    try {
      return runSingleToneFmSimulation({
        carrierAmplitude,
        carrierFrequency,
        messageFrequency,
        frequencyDeviationHz,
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
    frequencyDeviationHz,
    samplingRate,
    duration,
  ]);

  // Build theoretical Bessel sideband line overlay across [fc - N*fm, fc + N*fm]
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
          <h1 className="text-lg font-bold text-slate-900">Module 3: FM Modulation & Demodulation</h1>
          <p className="text-xs text-slate-500">
            Single-tone FM · Frequency deviation Δf · Modulation index β · Bessel J_n(β) spectrum ·
            Carson’s rule · Analytic FM demodulation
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
              s(t) = A_c cos[2πf_c t + β sin(2πf_m t)]
            </div>
            <div className="text-slate-500 mt-1">
              {result?.theoretical.classification ?? '—'} · β = Δf / f_m ={' '}
              <span className="font-mono font-semibold text-slate-900">{beta.toFixed(2)}</span>
            </div>
          </div>

          <SliderControl
            label="Frequency Deviation (Δf)"
            value={frequencyDeviationHz}
            min={10}
            max={1000}
            step={10}
            unit="Hz"
            onChange={setFrequencyDeviationHz}
          />
          <SliderControl
            label="Modulation Index (β = Δf / f_m)"
            value={Number(beta.toFixed(2))}
            min={0.1}
            max={10}
            step={0.1}
            unit="rad"
            onChange={(newBeta) => setFrequencyDeviationHz(Math.round(newBeta * messageFrequency))}
            hint="Adjusting β updates Δf = β · f_m automatically."
          />
          <SliderControl
            label="Message Frequency (f_m)"
            value={messageFrequency}
            min={20}
            max={400}
            step={10}
            unit="Hz"
            onChange={setMessageFrequency}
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

          <div className="p-3 rounded-md border border-slate-200 bg-slate-50 text-xs text-slate-700 leading-relaxed">
            <strong>Constant Envelope Property:</strong> Ideal FM maintains constant peak amplitude{' '}
            <span className="font-mono">A_c = {carrierAmplitude.toFixed(2)} V</span> while encoding
            the message inside instantaneous frequency{' '}
            <span className="font-mono">f_i(t) = f_c + Δf·m(t)</span>.
          </div>

          {result && (
            <div className="pt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  exportSignalsToCsv('fm_waveforms.csv', [
                    result.message,
                    result.modulated,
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
                onClick={() => exportSpectrumToCsv('fm_spectrum.csv', result.modulatedSpectrum)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded"
              >
                <Download className="w-3.5 h-3.5" />
                Spectrum CSV
              </button>
              <button
                type="button"
                onClick={() =>
                  exportExperimentJson('fm_results.json', {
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
                  { id: 'fm', label: 'FM Signal s(t)', signal: result.modulated },
                  { id: 'dem', label: 'Demodulated m̂(t)', signal: result.demodulated },
                ]}
              />

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <SignalPlot
                  title="FM Modulated Waveform (Constant Envelope)"
                  subtitle="Notice frequency compression on positive peaks and expansion on negative troughs"
                  description={`Shows s(t) = Ac cos[2πfct + β sin(2πfmt)] with constant peak amplitude ${carrierAmplitude.toFixed(2)} V. Information is carried solely in zero-crossing spacing rather than amplitude height.`}
                  xLabel="Time (s)"
                  yLabel="Amplitude (V)"
                  defaultXRange={[0, Math.min(duration, 2 / messageFrequency)]}
                  traces={[
                    {
                      id: 'fm',
                      label: 'FM Waveform s(t)',
                      x: result.modulated.time,
                      y: result.modulated.samples,
                      color: '#0284C7',
                      lineWidth: 1.4,
                    },
                  ]}
                  height={230}
                />

                <SignalPlot
                  title="Instantaneous Frequency f_i(t)"
                  subtitle={`f_c = ${carrierFrequency} Hz ± Δf = ${frequencyDeviationHz} Hz`}
                  description={`Tracks the carrier frequency swinging symmetrically around fc = ${carrierFrequency} Hz between ${carrierFrequency - frequencyDeviationHz} Hz and ${carrierFrequency + frequencyDeviationHz} Hz in direct proportion to m(t).`}
                  xLabel="Time (s)"
                  yLabel="Frequency (Hz)"
                  yZeroLine={false}
                  defaultXRange={[0, Math.min(duration, 2.5 / messageFrequency)]}
                  traces={[
                    {
                      id: 'fi',
                      label: 'f_i(t) = f_c + Δf cos(2πf_mt)',
                      x: result.instantaneousFrequency.time,
                      y: result.instantaneousFrequency.samples,
                      color: '#D97706',
                      lineWidth: 2,
                    },
                  ]}
                  height={230}
                />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <SignalPlot
                  title="FM Spectrum vs Theoretical Bessel Sidebands"
                  subtitle={`Carson’s Rule B_T = 2(Δf + f_m) = ${result.theoretical.carsonBandwidthHz.toFixed(0)} Hz`}
                  description="Overlays the numerical FFT (black) with theoretical Bessel sideband stems Ac|Jn(β)| (red) at fc ± n·fm. Notice how higher β spreads energy across more sidebands and can null the carrier near β ≈ 2.405."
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
                      label: 'Theoretical A_c|J_n(β)|',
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
                  title="Original vs FM Demodulated Message"
                  subtitle={`Correlation r = ${result.measured.reconstructionCorrelation.toFixed(4)} · RMSE = ${result.measured.reconstructionRmse.toFixed(4)} V`}
                  description="Compares the original message m(t) against the output recovered by unwrapping the analytic signal phase, differentiating to estimate fi(t), subtracting fc, and low-pass filtering."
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
                      label: 'FM Demodulated m̂(t)',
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
                  title="FM Theoretical vs Measured Metrics"
                  showTheoreticalColumn
                  rows={[
                    {
                      label: 'Modulation Index (β = Δf / f_m)',
                      theoretical: `${result.theoretical.modulationIndexBeta.toFixed(3)} rad`,
                      measured: `${result.theoretical.classification}`,
                    },
                    {
                      label: 'Peak Frequency Deviation (Δf)',
                      theoretical: `${result.theoretical.frequencyDeviationHz.toFixed(1)} Hz`,
                      measured: `${result.measured.peakFreqDeviationHz.toFixed(1)} Hz`,
                    },
                    {
                      label: 'Carson’s Rule Bandwidth (B_T)',
                      theoretical: `${result.theoretical.carsonBandwidthHz.toFixed(1)} Hz`,
                      measured: `2(${frequencyDeviationHz} + ${messageFrequency}) = ${result.theoretical.carsonBandwidthHz.toFixed(0)} Hz`,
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
                      label: 'FM Demodulation Fidelity',
                      theoretical: 'r = 1.0000',
                      measured: `r = ${result.measured.reconstructionCorrelation.toFixed(4)} · RMSE = ${result.measured.reconstructionRmse.toFixed(4)} V`,
                    },
                  ]}
                />

                {/* Bessel-Spectrum Explorer Table */}
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <h3 className="text-sm font-semibold text-slate-900 mb-1">
                    Bessel-Spectrum Explorer: J_n(β = {beta.toFixed(2)})
                  </h3>
                  <p className="text-[11px] text-slate-500 mb-2.5">
                    Analytical infinite-signal line amplitudes A_c|J_n(β)| vs finite-observation FFT
                    bins (subject to Δf = 1/T_obs = {(1 / duration).toFixed(1)} Hz).
                  </p>
                  <div className="max-h-[260px] overflow-y-auto">
                    <table className="w-full text-xs font-mono tabular-nums">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 text-left">
                          <th className="py-1 pr-2">n</th>
                          <th className="py-1 px-2 text-right">J_n(β)</th>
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
