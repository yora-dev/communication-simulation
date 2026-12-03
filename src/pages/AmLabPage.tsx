import React, { useEffect, useMemo, useState } from 'react';
import { Download, RotateCcw } from 'lucide-react';
import { AudioPlayerBar } from '../components/AudioPlayerBar';
import { SelectControl, SliderControl, ValidationBanner } from '../components/ControlDeck';
import { MeasurementsPanel } from '../components/MeasurementsPanel';
import { SignalPlot } from '../components/SignalPlot';
import { runSingleToneAmSimulation } from '../modulation/am';
import type { AmMode } from '../types/signal';
import {
  exportExperimentJson,
  exportSignalsToCsv,
  exportSpectrumToCsv,
  validateSamplingParameters,
} from '../utils/validation';

export interface AmLabPreset {
  mode?: AmMode;
  carrierAmplitude?: number;
  carrierFrequency?: number;
  messageFrequency?: number;
  modulationIndex?: number;
  samplingRate?: number;
  duration?: number;
}

export const AmLabPage: React.FC<{ preset?: AmLabPreset | null }> = ({ preset }) => {
  const [mode, setMode] = useState<AmMode>('conventional');
  const [carrierAmplitude, setCarrierAmplitude] = useState(1.0);
  const [carrierFrequency, setCarrierFrequency] = useState(1000);
  const [messageFrequency, setMessageFrequency] = useState(100);
  const [modulationIndex, setModulationIndex] = useState(0.5);
  const [samplingRate, setSamplingRate] = useState(20000);
  const [duration, setDuration] = useState(0.05);
  const [phaseErrorDeg, setPhaseErrorDeg] = useState(0);

  useEffect(() => {
    if (!preset) return;
    if (preset.mode) setMode(preset.mode);
    if (preset.carrierAmplitude !== undefined) setCarrierAmplitude(preset.carrierAmplitude);
    if (preset.carrierFrequency !== undefined) setCarrierFrequency(preset.carrierFrequency);
    if (preset.messageFrequency !== undefined) setMessageFrequency(preset.messageFrequency);
    if (preset.modulationIndex !== undefined) setModulationIndex(preset.modulationIndex);
    if (preset.samplingRate !== undefined) setSamplingRate(preset.samplingRate);
    if (preset.duration !== undefined) setDuration(preset.duration);
  }, [preset]);

  const handleReset = () => {
    setMode('conventional');
    setCarrierAmplitude(1.0);
    setCarrierFrequency(1000);
    setMessageFrequency(100);
    setModulationIndex(0.5);
    setSamplingRate(20000);
    setDuration(0.05);
    setPhaseErrorDeg(0);
  };

  const validationIssues = useMemo(
    () =>
      validateSamplingParameters({
        signalFreqHz: messageFrequency,
        carrierFreqHz: carrierFrequency,
        samplingRateHz: samplingRate,
        durationSec: duration,
      }),
    [messageFrequency, carrierFrequency, samplingRate, duration]
  );

  const hasFatal = validationIssues.some((v) => v.severity === 'error');

  const result = useMemo(() => {
    if (hasFatal) return null;
    try {
      return runSingleToneAmSimulation({
        mode,
        carrierAmplitude,
        carrierFrequency,
        messageFrequency,
        modulationIndex,
        samplingRate,
        duration,
        phaseErrorDeg,
      });
    } catch {
      return null;
    }
  }, [
    hasFatal,
    mode,
    carrierAmplitude,
    carrierFrequency,
    messageFrequency,
    modulationIndex,
    samplingRate,
    duration,
    phaseErrorDeg,
  ]);

  const modStateLabel =
    mode !== 'conventional'
      ? mode.toUpperCase().replace('_', '-')
      : modulationIndex < 1
        ? `Under-modulated (μ = ${modulationIndex.toFixed(2)} < 1)`
        : Math.abs(modulationIndex - 1) < 1e-3
          ? '100% Critical Modulation (μ = 1.00)'
          : `Overmodulated (μ = ${modulationIndex.toFixed(2)} > 1 — Envelope Distortion)`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg px-4 py-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Module 2: AM Modulation & Demodulation</h1>
          <p className="text-xs text-slate-500">
            Conventional AM · DSB-SC · Single-Sideband (SSB) · Envelope & Coherent Detection · Power
            & Efficiency
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
        </div>
      </div>

      <ValidationBanner messages={validationIssues} />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-4 space-y-4 bg-white border border-slate-200 rounded-lg p-4">
          <SelectControl
            label="AM Modulation Mode"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'conventional', label: 'Conventional AM (Envelope Detectable)' },
              { value: 'dsb_sc', label: 'DSB-SC (Suppressed Carrier)' },
              { value: 'ssb_usb', label: 'SSB — Upper Sideband (USB)' },
              { value: 'ssb_lsb', label: 'SSB — Lower Sideband (LSB)' },
            ]}
          />

          {mode === 'conventional' && (
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-slate-700">
                Quick Modulation Index Presets
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { label: 'μ = 0.5', val: 0.5 },
                  { label: 'μ = 1.0 (100%)', val: 1.0 },
                  { label: 'μ = 1.5 (Over)', val: 1.5 },
                ].map((p) => (
                  <button
                    key={p.val}
                    type="button"
                    onClick={() => setModulationIndex(p.val)}
                    className={`py-1.5 px-2 text-xs font-medium rounded border transition-colors ${
                      Math.abs(modulationIndex - p.val) < 0.01
                        ? 'bg-sky-600 border-sky-600 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <SliderControl
            label="Modulation Index (μ)"
            value={modulationIndex}
            min={0.1}
            max={2.0}
            step={0.05}
            unit=""
            onChange={setModulationIndex}
            hint={`Message amplitude A_m = μ · A_c = ${(modulationIndex * carrierAmplitude).toFixed(2)} V`}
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
          <SliderControl
            label="Carrier Frequency (f_c)"
            value={carrierFrequency}
            min={300}
            max={5000}
            step={50}
            unit="Hz"
            onChange={setCarrierFrequency}
          />
          <SliderControl
            label="Message Frequency (f_m)"
            value={messageFrequency}
            min={20}
            max={800}
            step={10}
            unit="Hz"
            onChange={setMessageFrequency}
          />

          {mode !== 'conventional' && (
            <SliderControl
              label="Coherent LO Phase Error"
              value={phaseErrorDeg}
              min={-90}
              max={90}
              step={5}
              unit="deg"
              onChange={setPhaseErrorDeg}
              hint="Coherent output scales by cos(Δθ); 90° causes quadrature null."
            />
          )}

          <div className="pt-3 border-t border-slate-200 space-y-3">
            <SliderControl
              label="Sampling Frequency (f_s)"
              value={samplingRate}
              min={4000}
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

          <div
            className={`p-3 rounded-md border text-xs leading-relaxed ${
              mode === 'conventional' && modulationIndex > 1
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}
          >
            <div className="font-semibold mb-1">{modStateLabel}</div>
            {mode === 'conventional' && modulationIndex > 1 ? (
              <p>
                Because μ &gt; 1, the factor 1 + μ cos(2πf_mt) becomes negative during troughs,
                causing a 180° carrier phase reversal. A simple envelope detector tracks |1 + μ
                cos(2πf_mt)| and produces rectified distortion instead of the true sinusoid.
              </p>
            ) : mode === 'conventional' ? (
              <p>
                Envelope remains strictly non-negative (A_min ={' '}
                {(carrierAmplitude * (1 - modulationIndex)).toFixed(2)} V). Envelope detection
                recovers the baseband message cleanly.
              </p>
            ) : (
              <p>
                Carrier component is suppressed. Synchronous multiplication by 2 cos(2πf_ct + Δθ)
                followed by low-pass filtering recovers the baseband message.
              </p>
            )}
          </div>

          {result && (
            <div className="pt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  exportSignalsToCsv('am_waveforms.csv', [
                    result.message,
                    result.modulated,
                    result.envelope,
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
                onClick={() => exportSpectrumToCsv('am_spectrum.csv', result.modulatedSpectrum)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded"
              >
                <Download className="w-3.5 h-3.5" />
                Spectrum CSV
              </button>
              <button
                type="button"
                onClick={() =>
                  exportExperimentJson('am_results.json', {
                    mode,
                    theoretical: result.theoretical,
                    measured: result.measured,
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
                  { id: 'mod', label: 'Modulated s(t)', signal: result.modulated },
                  { id: 'dem', label: 'Demodulated m̂(t)', signal: result.demodulated },
                ]}
              />

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <SignalPlot
                  title="Baseband Message & High-Frequency Carrier"
                  subtitle={`fm = ${messageFrequency} Hz · fc = ${carrierFrequency} Hz · Ac = ${carrierAmplitude.toFixed(2)} V`}
                  description="Compares the low-frequency modulating message m(t) against the unmodulated high-frequency cosine carrier c(t). Notice fc ≫ fm so multiple carrier cycles fit inside each message period."
                  xLabel="Time (s)"
                  yLabel="Amplitude (V)"
                  defaultXRange={[0, Math.min(duration, 2 / messageFrequency)]}
                  traces={[
                    {
                      id: 'car',
                      label: `Carrier (${carrierFrequency} Hz)`,
                      x: result.carrier.time,
                      y: result.carrier.samples,
                      color: '#94A3B8',
                      lineWidth: 1,
                    },
                    {
                      id: 'msg',
                      label: `Message (${messageFrequency} Hz)`,
                      x: result.message.time,
                      y: result.message.samples,
                      color: '#0284C7',
                      lineWidth: 2.2,
                    },
                  ]}
                  height={230}
                />

                <SignalPlot
                  title="Modulated AM Waveform & Analytic Envelope"
                  subtitle={`Mode: ${mode.toUpperCase().replace('_', '-')} · μ = ${modulationIndex.toFixed(2)}`}
                  description={
                    mode === 'conventional'
                      ? modulationIndex > 1
                        ? 'Overmodulation (μ > 1) forces 1 + μ·m_norm(t) negative, pinching the envelope at 0 V and flipping carrier phase by 180°.'
                        : 'The red analytic envelope |z(t)| traces the upper boundary Ac[1 + μ·m_norm(t)] smoothly between A_min and A_max without phase reversals.'
                      : 'In suppressed-carrier modes (DSB-SC / SSB), the envelope reflects |m(t)| (or its analytic magnitude) and carrier phase inverts at message zero crossings.'
                  }
                  xLabel="Time (s)"
                  yLabel="Amplitude (V)"
                  defaultXRange={[0, Math.min(duration, 2.5 / messageFrequency)]}
                  traces={[
                    {
                      id: 'mod',
                      label: result.modulated.label,
                      x: result.modulated.time,
                      y: result.modulated.samples,
                      color: '#0284C7',
                      lineWidth: 1.3,
                    },
                    {
                      id: 'env',
                      label: 'Envelope |z(t)|',
                      x: result.envelope.time,
                      y: result.envelope.samples,
                      color: '#DC2626',
                      lineWidth: 2,
                    },
                  ]}
                  height={230}
                />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <SignalPlot
                  title="AM Passband Spectrum (Carrier & Sidebands)"
                  subtitle={`LSB = ${result.theoretical.lsbFreqHz} Hz · fc = ${carrierFrequency} Hz · USB = ${result.theoretical.usbFreqHz} Hz`}
                  description={
                    mode === 'conventional'
                      ? 'Shows the strong carrier spike at fc flanked by symmetric Lower (fc - fm) and Upper (fc + fm) sidebands each of height μ·Ac / 2.'
                      : mode === 'dsb_sc'
                        ? 'Carrier at fc is suppressed (0 V), leaving all transmitted power inside the symmetric LSB and USB sidebands.'
                        : 'Single-Sideband filtering eliminates both the carrier and one redundant sideband, halving occupied RF bandwidth to fm.'
                  }
                  xLabel="Frequency (Hz)"
                  yLabel="Magnitude (V)"
                  defaultXRange={[
                    Math.max(0, carrierFrequency - 3.5 * messageFrequency),
                    Math.min(samplingRate / 2, carrierFrequency + 3.5 * messageFrequency),
                  ]}
                  traces={[
                    {
                      id: 'spec',
                      label: 'Single-Sided Magnitude (V)',
                      x: result.modulatedSpectrum.frequencies,
                      y: result.modulatedSpectrum.magnitudes,
                      color: '#0F172A',
                      stem: true,
                      lineWidth: 1.8,
                    },
                  ]}
                  height={240}
                />

                <SignalPlot
                  title="Original vs Demodulated Message"
                  subtitle={`Correlation r = ${result.measured.reconstructionCorrelation.toFixed(4)} · RMSE = ${result.measured.reconstructionRmse.toFixed(4)} V`}
                  description={
                    mode === 'conventional'
                      ? 'Compares the transmitted message m(t) against the envelope-detected output. Any divergence at μ > 1 highlights nonlinear envelope rectification distortion.'
                      : 'Compares m(t) with the synchronous coherent detector output. Phase error Δθ on the local oscillator attenuates the recovered signal by cos(Δθ).'
                  }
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
                      label: result.demodulated.label,
                      x: result.demodulated.time,
                      y: result.demodulated.samples,
                      color: '#059669',
                      dashed: true,
                      lineWidth: 2,
                    },
                  ]}
                  height={240}
                />
              </div>

              <MeasurementsPanel
                title="AM Theoretical vs Measured Metrics (1 Ω Reference)"
                showTheoreticalColumn
                rows={[
                  {
                    label: 'Modulation Index (μ)',
                    theoretical: `${result.theoretical.modulationIndex.toFixed(3)}`,
                    measured:
                      result.measured.estimatedModIndex !== null
                        ? `${result.measured.estimatedModIndex.toFixed(3)} (from Amax=${result.measured.envelopeMax.toFixed(2)}, Amin=${result.measured.envelopeMin.toFixed(2)})`
                        : 'N/A (Suppressed Carrier)',
                  },
                  {
                    label: 'Carrier / Sideband Frequencies',
                    theoretical: `fc=${carrierFrequency} Hz · LSB=${result.theoretical.lsbFreqHz} Hz · USB=${result.theoretical.usbFreqHz} Hz`,
                    measured: `|C|=${result.measured.carrierBinMagnitude.toFixed(3)} V · |LSB|=${result.measured.lsbBinMagnitude.toFixed(3)} V · |USB|=${result.measured.usbBinMagnitude.toFixed(3)} V`,
                  },
                  {
                    label: 'Transmission Bandwidth',
                    theoretical: `${result.theoretical.bandwidthHz.toFixed(1)} Hz`,
                    measured: `${result.theoretical.bandwidthHz.toFixed(1)} Hz`,
                  },
                  {
                    label: 'Carrier Power (P_c) & Sideband Power (P_SB)',
                    theoretical: `Pc=${result.theoretical.carrierPower.toFixed(4)} W · Psb=${result.theoretical.sidebandPower.toFixed(4)} W`,
                    measured: `Pt=${result.theoretical.totalPower.toFixed(4)} W`,
                  },
                  {
                    label: 'Power Efficiency (η = P_SB / P_t)',
                    theoretical: `${result.theoretical.efficiencyPercent.toFixed(2)} %`,
                    measured: `${result.theoretical.efficiencyPercent.toFixed(2)} %`,
                  },
                  {
                    label: 'Demodulation Fidelity',
                    theoretical: 'r = 1.0000 (ideal)',
                    measured: `r = ${result.measured.reconstructionCorrelation.toFixed(4)} · RMSE = ${result.measured.reconstructionRmse.toFixed(4)} V`,
                  },
                ]}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
};
