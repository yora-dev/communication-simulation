import React, { useEffect, useMemo, useState } from 'react';
import { Download, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { AudioPlayerBar } from '../components/AudioPlayerBar';
import { SelectControl, SliderControl, ValidationBanner } from '../components/ControlDeck';
import { MeasurementsPanel } from '../components/MeasurementsPanel';
import { PhasorDiagram } from '../components/PhasorDiagram';
import { SignalPlot } from '../components/SignalPlot';
import { computeSingleSidedSpectrum } from '../dsp/fft';
import {
  generateMultiTone,
  generateRectangularPulse,
  generateSinusoid,
  generateTriangular,
} from '../dsp/generators';
import { computeAnalyticSignal } from '../dsp/hilbert';
import { measureSignal } from '../dsp/measurements';
import type { ToneComponent, WaveformKind, WindowType } from '../types/signal';
import {
  exportExperimentJson,
  exportSignalsToCsv,
  exportSpectrumToCsv,
  formatEngineering,
  validateSamplingParameters,
} from '../utils/validation';

export interface SignalLabPreset {
  mode?: 'single' | 'multitone';
  waveform?: WaveformKind;
  amplitude?: number;
  frequency?: number;
  phaseDeg?: number;
  dcOffset?: number;
  dutyCycle?: number;
  samplingRate?: number;
  duration?: number;
  windowType?: WindowType;
  zeroPadFactor?: number;
  tones?: ToneComponent[];
}

interface SignalLabPageProps {
  preset?: SignalLabPreset | null;
}

const DEFAULT_TONES: ToneComponent[] = [
  { id: 't1', amplitude: 1.0, frequency: 100, phaseDeg: 0, enabled: true },
  { id: 't2', amplitude: 0.6, frequency: 250, phaseDeg: 45, enabled: true },
  { id: 't3', amplitude: 0.4, frequency: 450, phaseDeg: -90, enabled: true },
];

export const SignalLabPage: React.FC<SignalLabPageProps> = ({ preset }) => {
  const [mode, setMode] = useState<'single' | 'multitone'>('single');
  const [waveform, setWaveform] = useState<WaveformKind>('sinusoid');
  const [amplitude, setAmplitude] = useState(1.0);
  const [frequency, setFrequency] = useState(100);
  const [phaseDeg, setPhaseDeg] = useState(0);
  const [dcOffset, setDcOffset] = useState(0);
  const [dutyCycle, setDutyCycle] = useState(0.25);
  const [polarity, setPolarity] = useState<'unipolar' | 'bipolar'>('unipolar');

  const [tones, setTones] = useState<ToneComponent[]>(DEFAULT_TONES);

  const [samplingRate, setSamplingRate] = useState(2000);
  const [duration, setDuration] = useState(0.1);
  const [displayCyclesMax, setDisplayCyclesMax] = useState(0.05);
  const [showAllTime, setShowAllTime] = useState(true);
  const [showSampleDots, setShowSampleDots] = useState(true);

  const [windowType, setWindowType] = useState<WindowType>('rectangular');
  const [zeroPadFactor, setZeroPadFactor] = useState(1);
  const [spectrumScale, setSpectrumScale] = useState<'linear' | 'db'>('linear');
  const [loadResistance, setLoadResistance] = useState<number>(50);
  const [phasorTimeMs, setPhasorTimeMs] = useState<number>(0);

  const [activeSubTab, setActiveSubTab] = useState<'time_freq' | 'phasor' | 'hilbert'>('time_freq');

  useEffect(() => {
    if (!preset) return;
    if (preset.mode) setMode(preset.mode);
    if (preset.waveform) setWaveform(preset.waveform);
    if (preset.amplitude !== undefined) setAmplitude(preset.amplitude);
    if (preset.frequency !== undefined) setFrequency(preset.frequency);
    if (preset.phaseDeg !== undefined) setPhaseDeg(preset.phaseDeg);
    if (preset.dcOffset !== undefined) setDcOffset(preset.dcOffset);
    if (preset.dutyCycle !== undefined) setDutyCycle(preset.dutyCycle);
    if (preset.samplingRate !== undefined) setSamplingRate(preset.samplingRate);
    if (preset.duration !== undefined) setDuration(preset.duration);
    if (preset.windowType) setWindowType(preset.windowType);
    if (preset.zeroPadFactor !== undefined) setZeroPadFactor(preset.zeroPadFactor);
    if (preset.tones) setTones(preset.tones);
    setShowAllTime(true);
  }, [preset]);

  const handleReset = () => {
    setMode('single');
    setWaveform('sinusoid');
    setAmplitude(1.0);
    setFrequency(100);
    setPhaseDeg(0);
    setDcOffset(0);
    setDutyCycle(0.25);
    setPolarity('unipolar');
    setTones(DEFAULT_TONES);
    setSamplingRate(2000);
    setDuration(0.1);
    setDisplayCyclesMax(0.05);
    setShowAllTime(true);
    setShowSampleDots(true);
    setWindowType('rectangular');
    setZeroPadFactor(1);
    setSpectrumScale('linear');
    setLoadResistance(50);
    setPhasorTimeMs(0);
  };

  const maxActiveFreq = useMemo(() => {
    if (mode === 'single') return frequency;
    const active = tones.filter((t) => t.enabled);
    return active.length > 0 ? Math.max(...active.map((t) => t.frequency)) : 0;
  }, [mode, frequency, tones]);

  const validationIssues = useMemo(
    () =>
      validateSamplingParameters({
        signalFreqHz: maxActiveFreq,
        samplingRateHz: samplingRate,
        durationSec: duration,
        dutyCycle: mode === 'single' && waveform === 'rectangular_pulse' ? dutyCycle : undefined,
      }),
    [maxActiveFreq, samplingRate, duration, mode, waveform, dutyCycle]
  );

  const hasFatalError = validationIssues.some((v) => v.severity === 'error');

  const computed = useMemo(() => {
    if (hasFatalError) return null;
    try {
      if (mode === 'single') {
        const signal =
          waveform === 'sinusoid'
            ? generateSinusoid({
                amplitude,
                frequency,
                phaseDeg,
                dcOffset,
                samplingRate,
                duration,
              })
            : waveform === 'triangular'
              ? generateTriangular({
                  amplitude,
                  frequency,
                  phaseDeg,
                  dcOffset,
                  samplingRate,
                  duration,
                })
              : generateRectangularPulse({
                  amplitude,
                  frequency,
                  phaseDeg,
                  dcOffset,
                  dutyCycle,
                  polarity,
                  samplingRate,
                  duration,
                });

        const spectrum = computeSingleSidedSpectrum(signal, {
          windowType,
          zeroPadFactor,
        });
        const measurements = measureSignal(
          signal,
          spectrum,
          loadResistance > 0 ? loadResistance : null
        );
        const hilbert = computeAnalyticSignal(signal);
        return { signal, components: [], spectrum, measurements, hilbert };
      } else {
        const { combined, individual } = generateMultiTone(tones, dcOffset, samplingRate, duration);
        const spectrum = computeSingleSidedSpectrum(combined, {
          windowType,
          zeroPadFactor,
        });
        const measurements = measureSignal(
          combined,
          spectrum,
          loadResistance > 0 ? loadResistance : null
        );
        const hilbert = computeAnalyticSignal(combined);
        return { signal: combined, components: individual, spectrum, measurements, hilbert };
      }
    } catch {
      return null;
    }
  }, [
    hasFatalError,
    mode,
    waveform,
    amplitude,
    frequency,
    phaseDeg,
    dcOffset,
    dutyCycle,
    polarity,
    tones,
    samplingRate,
    duration,
    windowType,
    zeroPadFactor,
    loadResistance,
  ]);

  const timeTraces = useMemo(() => {
    if (!computed) return [];
    const mainTrace = {
      id: 'main',
      label: computed.signal.label,
      x: computed.signal.time,
      y: computed.signal.samples,
      color: '#0284C7',
      lineWidth: 2,
      showPoints: showSampleDots,
    };

    if (mode === 'multitone' && computed.components.length > 0) {
      const palette = ['#64748B', '#059669', '#D97706', '#7C3AED'];
      const compTraces = computed.components.map((comp, idx) => ({
        id: `comp_${idx}`,
        label: comp.label,
        x: comp.time,
        y: comp.samples,
        color: palette[idx % palette.length],
        lineWidth: 1.1,
        dashed: true,
      }));
      return [mainTrace, ...compTraces];
    }

    return [mainTrace];
  }, [computed, mode, showSampleDots]);

  const updateTone = (id: string, patch: Partial<ToneComponent>) => {
    setTones((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  };

  const addTone = () => {
    if (tones.length >= 4) return;
    setTones((prev) => [
      ...prev,
      {
        id: `t_${Date.now()}`,
        amplitude: 0.5,
        frequency: 150 + prev.length * 100,
        phaseDeg: 0,
        enabled: true,
      },
    ]);
  };

  const removeTone = (id: string) => {
    if (tones.length <= 1) return;
    setTones((prev) => prev.filter((t) => t.id !== id));
  };

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg px-4 py-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Module 1: Signal Processing Lab</h1>
          <p className="text-xs text-slate-500">
            Waveform synthesis · Multi-tone superposition · FFT spectrum, windowing & zero padding ·
            Phasor & Hilbert analysis
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
            {(
              [
                { id: 'time_freq', label: 'Time & Spectrum' },
                { id: 'phasor', label: 'Phasor Explorer' },
                { id: 'hilbert', label: 'Hilbert Analytic' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSubTab(tab.id)}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  activeSubTab === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
        </div>
      </div>

      <ValidationBanner messages={validationIssues} />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left Control Panel */}
        <div className="xl:col-span-4 space-y-4 bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
            <button
              type="button"
              onClick={() => setMode('single')}
              className={`flex-1 py-1.5 text-xs font-medium rounded transition-colors ${
                mode === 'single' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Single Waveform
            </button>
            <button
              type="button"
              onClick={() => setMode('multitone')}
              className={`flex-1 py-1.5 text-xs font-medium rounded transition-colors ${
                mode === 'multitone' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Multi-Tone Lab
            </button>
          </div>

          {mode === 'single' ? (
            <div className="space-y-3">
              <SelectControl
                label="Waveform Type"
                value={waveform}
                onChange={setWaveform}
                options={[
                  { value: 'sinusoid', label: 'Sinusoid: A sin(2πft + φ) + C' },
                  { value: 'triangular', label: 'Triangular Wave' },
                  { value: 'rectangular_pulse', label: 'Rectangular Pulse Train' },
                ]}
              />
              <SliderControl
                label="Amplitude (A)"
                value={amplitude}
                min={0.1}
                max={10}
                step={0.1}
                unit="V"
                onChange={setAmplitude}
              />
              <SliderControl
                label="Frequency (f)"
                value={frequency}
                min={5}
                max={2500}
                step={5}
                unit="Hz"
                onChange={setFrequency}
              />
              <SliderControl
                label="Phase (φ)"
                value={phaseDeg}
                min={-180}
                max={180}
                step={5}
                unit="deg"
                onChange={setPhaseDeg}
              />
              <SliderControl
                label="DC Offset (C)"
                value={dcOffset}
                min={-5}
                max={5}
                step={0.1}
                unit="V"
                onChange={setDcOffset}
              />
              {waveform === 'rectangular_pulse' && (
                <>
                  <SliderControl
                    label="Pulse Duty Cycle (D)"
                    value={Math.round(dutyCycle * 100)}
                    min={5}
                    max={95}
                    step={1}
                    unit="%"
                    onChange={(v) => setDutyCycle(v / 100)}
                  />
                  <SelectControl
                    label="Pulse Polarity"
                    value={polarity}
                    onChange={setPolarity}
                    options={[
                      { value: 'unipolar', label: 'Unipolar (0 V to +A)' },
                      { value: 'bipolar', label: 'Bipolar (-A to +A)' },
                    ]}
                  />
                </>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">
                  Sinusoid Components (Σ Aₖ sin(2πfₖt + φₖ))
                </span>
                {tones.length < 4 && (
                  <button
                    type="button"
                    onClick={addTone}
                    className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:text-sky-800"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Tone
                  </button>
                )}
              </div>

              <div className="space-y-2.5">
                {tones.map((tone, idx) => (
                  <div
                    key={tone.id}
                    className="p-2.5 rounded border border-slate-200 bg-slate-50/70 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                        <input
                          type="checkbox"
                          checked={tone.enabled}
                          onChange={(e) => updateTone(tone.id, { enabled: e.target.checked })}
                          className="rounded border-slate-300 text-sky-600"
                        />
                        Tone {idx + 1}
                      </label>
                      {tones.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeTone(tone.id)}
                          title="Remove tone"
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[10px] text-slate-500">Amp (V)</label>
                        <input
                          type="number"
                          step={0.1}
                          min={0}
                          max={10}
                          value={tone.amplitude}
                          onChange={(e) =>
                            updateTone(tone.id, { amplitude: parseFloat(e.target.value) || 0 })
                          }
                          className="w-full px-1.5 py-1 text-xs font-mono bg-white border border-slate-200 rounded"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500">Freq (Hz)</label>
                        <input
                          type="number"
                          step={5}
                          min={1}
                          max={5000}
                          value={tone.frequency}
                          onChange={(e) =>
                            updateTone(tone.id, { frequency: parseFloat(e.target.value) || 1 })
                          }
                          className="w-full px-1.5 py-1 text-xs font-mono bg-white border border-slate-200 rounded"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500">Phase (°)</label>
                        <input
                          type="number"
                          step={15}
                          min={-180}
                          max={180}
                          value={tone.phaseDeg}
                          onChange={(e) =>
                            updateTone(tone.id, { phaseDeg: parseFloat(e.target.value) || 0 })
                          }
                          className="w-full px-1.5 py-1 text-xs font-mono bg-white border border-slate-200 rounded"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <SliderControl
                label="Shared DC Offset (C)"
                value={dcOffset}
                min={-5}
                max={5}
                step={0.1}
                unit="V"
                onChange={setDcOffset}
              />
            </div>
          )}

          <div className="pt-3 border-t border-slate-200 space-y-3">
            <h3 className="text-xs font-semibold text-slate-700">Sampling & Observation</h3>
            <SliderControl
              label="Sampling Frequency (fs)"
              value={samplingRate}
              min={200}
              max={20000}
              step={100}
              unit="Hz"
              onChange={setSamplingRate}
            />
            <SliderControl
              label="Observation Duration (T_obs)"
              value={duration}
              min={0.01}
              max={0.5}
              step={0.01}
              unit="s"
              onChange={setDuration}
            />

            <div className="flex items-center justify-between text-xs pt-1">
              <label className="inline-flex items-center gap-1.5 text-slate-700">
                <input
                  type="checkbox"
                  checked={showSampleDots}
                  onChange={(e) => setShowSampleDots(e.target.checked)}
                />
                Show discrete sample dots
              </label>
              <label className="inline-flex items-center gap-1.5 text-slate-700">
                <input
                  type="checkbox"
                  checked={showAllTime}
                  onChange={(e) => setShowAllTime(e.target.checked)}
                />
                Full T_obs range
              </label>
            </div>

            {!showAllTime && (
              <SliderControl
                label="Display Window End"
                value={Math.min(duration, displayCyclesMax)}
                min={0.005}
                max={duration}
                step={0.005}
                unit="s"
                onChange={setDisplayCyclesMax}
              />
            )}
          </div>

          <div className="pt-3 border-t border-slate-200 space-y-3">
            <h3 className="text-xs font-semibold text-slate-700">FFT & Spectral Settings</h3>
            <SelectControl
              label="Window Function"
              value={windowType}
              onChange={setWindowType}
              options={[
                { value: 'rectangular', label: 'Rectangular (No tapering)' },
                { value: 'hann', label: 'Hann (Low sidelobes)' },
                { value: 'hamming', label: 'Hamming' },
                { value: 'blackman', label: 'Blackman (Ultra-low sidelobes)' },
              ]}
            />
            <div className="grid grid-cols-2 gap-2">
              <SelectControl
                label="Zero Padding"
                value={String(zeroPadFactor)}
                onChange={(v) => setZeroPadFactor(Number(v))}
                options={[
                  { value: '1', label: '1× (Exact N)' },
                  { value: '2', label: '2× N' },
                  { value: '4', label: '4× N' },
                  { value: '8', label: '8× N' },
                ]}
              />
              <SelectControl
                label="Magnitude Scale"
                value={spectrumScale}
                onChange={setSpectrumScale}
                options={[
                  { value: 'linear', label: 'Linear (V)' },
                  { value: 'db', label: 'Logarithmic (dBV)' },
                ]}
              />
            </div>

            <SliderControl
              label="Reference Load Resistance (R_L)"
              value={loadResistance}
              min={1}
              max={600}
              step={1}
              unit="Ω"
              onChange={setLoadResistance}
              hint="Used to calculate average load power P = V_rms² / R_L in Watts."
            />
          </div>

          {computed && (
            <div className="pt-3 border-t border-slate-200 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  exportSignalsToCsv('signal_lab_waveform.csv', [
                    computed.signal,
                    ...computed.components,
                  ])
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded"
              >
                <Download className="w-3.5 h-3.5" />
                Signal CSV
              </button>
              <button
                type="button"
                onClick={() => exportSpectrumToCsv('signal_lab_spectrum.csv', computed.spectrum)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded"
              >
                <Download className="w-3.5 h-3.5" />
                Spectrum CSV
              </button>
              <button
                type="button"
                onClick={() =>
                  exportExperimentJson('signal_lab_session.json', {
                    mode,
                    samplingRate,
                    duration,
                    windowType,
                    zeroPadFactor,
                    measurements: computed.measurements,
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

        {/* Right Visualizations & Measurements */}
        <div className="xl:col-span-8 space-y-4">
          {computed && (
            <>
              <AudioPlayerBar
                signals={[{ id: 'main', label: `Play ${computed.signal.label}`, signal: computed.signal }]}
              />

              {activeSubTab === 'time_freq' && (
                <>
                  <SignalPlot
                    title="Time-Domain Waveform"
                    subtitle={`N = ${computed.measurements.numSamples} samples · fs = ${samplingRate} Hz · T_obs = ${duration} s`}
                    description={
                      mode === 'single'
                        ? `Plots instantaneous voltage x(t) over time at sampling rate fs = ${samplingRate} Hz (Ts = ${(1000 / samplingRate).toFixed(3)} ms). Enable discrete sample dots to inspect how closely the sampled points capture the continuous waveform.`
                        : 'Shows the linear superposition x(t) = Σ Aₖ sin(2πfₖt + φₖ) + C (solid blue) alongside each individual sinusoidal tone component (dashed lines).'
                    }
                    xLabel="Time (s)"
                    yLabel="Amplitude (V)"
                    defaultXRange={showAllTime ? null : [0, Math.min(duration, displayCyclesMax)]}
                    traces={timeTraces}
                    height={270}
                  />

                  <SignalPlot
                    title="Single-Sided Magnitude Spectrum"
                    subtitle={`Window: ${windowType} (CG = ${computed.spectrum.coherentGain.toFixed(3)}) · Fundamental Res 1/T_obs = ${computed.spectrum.fundamentalResolutionHz.toFixed(2)} Hz · Display Bin Δf = ${computed.spectrum.binSpacingHz.toFixed(2)} Hz`}
                    description={`Displays positive-frequency spectral amplitudes from DC (0 Hz) up to the Nyquist limit (${computed.spectrum.nyquistFrequency} Hz). Coherent-gain normalization preserves true peak sinusoid amplitude in Volts; non-integer cycle counts within T_obs cause spectral leakage into neighboring bins.`}
                    xLabel="Frequency (Hz)"
                    yLabel={spectrumScale === 'linear' ? 'Magnitude (V)' : 'Magnitude (dBV)'}
                    yZeroLine={spectrumScale === 'linear'}
                    traces={[
                      {
                        id: 'spec',
                        label:
                          spectrumScale === 'linear' ? 'Amplitude |X(f)| (V)' : 'Magnitude (dBV)',
                        x: computed.spectrum.frequencies,
                        y:
                          spectrumScale === 'linear'
                            ? computed.spectrum.magnitudes
                            : computed.spectrum.magnitudesDb,
                        color: '#0F172A',
                        stem: zeroPadFactor === 1 && spectrumScale === 'linear',
                        lineWidth: 1.75,
                      },
                    ]}
                    height={270}
                  />

                  {zeroPadFactor > 1 && (
                    <div className="bg-sky-50 border border-sky-200 rounded-md px-3.5 py-2.5 text-xs text-sky-900">
                      <strong>Zero-Padding Note:</strong> Appending {(zeroPadFactor - 1) * computed.measurements.numSamples} zeros
                      reduces displayed bin spacing to{' '}
                      <span className="font-mono">{computed.spectrum.binSpacingHz.toFixed(2)} Hz</span>, interpolating
                      the DTFT curve smoothly. However, it does not add new signal information or improve the true frequency
                      resolution of{' '}
                      <span className="font-mono">1 / T_obs = {computed.spectrum.fundamentalResolutionHz.toFixed(2)} Hz</span>.
                    </div>
                  )}
                </>
              )}

              {activeSubTab === 'phasor' && (
                <div className="space-y-4">
                  <div className="bg-white border border-slate-200 rounded-lg p-4">
                    <SliderControl
                      label="Inspect Phasor Rotation at Time t"
                      value={phasorTimeMs}
                      min={0}
                      max={Math.min(50, duration * 1000)}
                      step={0.1}
                      unit="ms"
                      onChange={setPhasorTimeMs}
                    />
                  </div>
                  <PhasorDiagram
                    amplitude={mode === 'single' ? amplitude : tones[0]?.amplitude ?? 1}
                    frequencyHz={mode === 'single' ? frequency : tones[0]?.frequency ?? 100}
                    phaseDeg={mode === 'single' ? phaseDeg : tones[0]?.phaseDeg ?? 0}
                    timeOffsetSec={phasorTimeMs / 1000}
                  />
                  <SignalPlot
                    title="Corresponding Time-Domain Sinusoid"
                    description="Shows the real-valued time waveform generated by taking the vertical (imaginary) projection Im{A·e^(j(2πft+φ))} of the rotating phasor above as time t advances."
                    xLabel="Time (s)"
                    yLabel="Amplitude (V)"
                    traces={timeTraces}
                    height={240}
                  />
                </div>
              )}

              {activeSubTab === 'hilbert' && (
                <div className="space-y-4">
                  <SignalPlot
                    title="Analytic Signal: In-Phase x(t), Quadrature H{x(t)}, and Envelope |z(t)|"
                    subtitle="Computed via frequency-domain Hilbert multiplier z[n] = x[n] + j H{x[n]}"
                    description="The Hilbert transform H{x(t)} shifts every frequency component by -90° to form the quadrature partner. Together, √(x(t)² + H{x(t)}²) traces the instantaneous amplitude envelope |z(t)|."
                    xLabel="Time (s)"
                    yLabel="Amplitude (V)"
                    traces={[
                      {
                        id: 're',
                        label: 'Real x(t)',
                        x: computed.hilbert.real.time,
                        y: computed.hilbert.real.samples,
                        color: '#0284C7',
                        lineWidth: 1.7,
                      },
                      {
                        id: 'im',
                        label: 'Quadrature H{x(t)}',
                        x: computed.hilbert.quadrature.time,
                        y: computed.hilbert.quadrature.samples,
                        color: '#059669',
                        lineWidth: 1.5,
                        dashed: true,
                      },
                      {
                        id: 'env',
                        label: 'Analytic Envelope |z(t)|',
                        x: computed.hilbert.envelope.time,
                        y: computed.hilbert.envelope.samples,
                        color: '#DC2626',
                        lineWidth: 2,
                      },
                    ]}
                    height={260}
                  />
                  <SignalPlot
                    title="Unwrapped Instantaneous Phase φ(t)"
                    description="Displays continuous phase angle φ(t) = unwrap(atan2(H{x(t)}, x(t))) without ±π wrap jumps. For a pure sinusoid of frequency f, the slope dφ/dt equals 2πf rad/s."
                    xLabel="Time (s)"
                    yLabel="Phase (rad)"
                    traces={[
                      {
                        id: 'phase',
                        label: 'φ(t) (rad)',
                        x: computed.hilbert.instantaneousPhase.time,
                        y: computed.hilbert.instantaneousPhase.samples,
                        color: '#7C3AED',
                        lineWidth: 1.8,
                      },
                    ]}
                    height={220}
                  />
                </div>
              )}

              <MeasurementsPanel
                title="Signal & Spectral Measurements"
                showTheoreticalColumn={mode === 'single' && waveform === 'sinusoid'}
                rows={[
                  {
                    label: 'Peak Amplitude (|x|_max)',
                    theoretical: `${(amplitude + Math.abs(dcOffset)).toFixed(4)} V`,
                    measured: `${computed.measurements.peakAmplitude.toFixed(4)} V`,
                  },
                  {
                    label: 'Peak-to-Peak Amplitude (Vpp)',
                    theoretical: `${(2 * amplitude).toFixed(4)} V`,
                    measured: `${computed.measurements.peakToPeak.toFixed(4)} V`,
                  },
                  {
                    label: 'Mean / DC Value',
                    theoretical: `${dcOffset.toFixed(4)} V`,
                    measured: `${computed.measurements.mean.toFixed(4)} V`,
                  },
                  {
                    label: 'RMS Value',
                    theoretical: `${Math.sqrt((amplitude * amplitude) / 2 + dcOffset * dcOffset).toFixed(4)} V`,
                    measured: `${computed.measurements.rms.toFixed(4)} V`,
                  },
                  {
                    label: `Average Load Power (R_L = ${loadResistance} Ω)`,
                    theoretical: `${((amplitude * amplitude / 2 + dcOffset * dcOffset) / loadResistance).toFixed(5)} W`,
                    measured:
                      computed.measurements.loadPowerWatts !== null
                        ? `${formatEngineering(computed.measurements.loadPowerWatts, 'W', 4)}`
                        : '—',
                  },
                  {
                    label: 'Dominant Frequency',
                    theoretical: `${frequency.toFixed(2)} Hz`,
                    measured: `${computed.measurements.dominantFrequencyHz.toFixed(2)} Hz (${computed.measurements.dominantMagnitude.toFixed(3)} V)`,
                  },
                  {
                    label: 'Estimated Period',
                    theoretical: frequency > 0 ? formatEngineering(1 / frequency, 's', 3) : '—',
                    measured:
                      computed.measurements.periodSeconds !== null
                        ? formatEngineering(computed.measurements.periodSeconds, 's', 3)
                        : '—',
                  },
                  {
                    label: 'Sampling / Samples / Duration',
                    measured: `${samplingRate} Hz · ${computed.measurements.numSamples} pts · ${duration} s`,
                  },
                  {
                    label: 'Frequency-Bin Spacing (Δf)',
                    theoretical: `${(samplingRate / (computed.measurements.numSamples * zeroPadFactor)).toFixed(3)} Hz`,
                    measured: `${computed.measurements.frequencyBinSpacingHz.toFixed(3)} Hz (1/T_obs = ${computed.spectrum.fundamentalResolutionHz.toFixed(3)} Hz)`,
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
