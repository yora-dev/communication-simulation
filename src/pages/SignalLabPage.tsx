import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Download, Plus, RotateCcw, SlidersHorizontal, Trash2 } from 'lucide-react';
import { AudioPlayerBar } from '../components/AudioPlayerBar';
import { SelectControl, SliderControl, ValidationBanner } from '../components/ControlDeck';
import { MeasurementsPanel } from '../components/MeasurementsPanel';
import { PhasorDiagram } from '../components/PhasorDiagram';
import { SignalPlot } from '../components/SignalPlot';
import { SpectrogramPlot } from '../components/SpectrogramPlot';
import { computeSingleSidedSpectrum } from '../dsp/fft';
import { generateMultiTone, generateWaveformByKind } from '../dsp/generators';
import { computeAnalyticSignal } from '../dsp/hilbert';
import { measureSignal } from '../dsp/measurements';
import {
  applySignalTransformations,
  DEFAULT_SIGNAL_TRANSFORM,
  isIdentityTransform,
} from '../dsp/operations';
import type {
  CalculusOpMode,
  RectificationMode,
  SignalCombineOp,
  SignalTransformOptions,
  ToneComponent,
  WaveformKind,
  WindowType,
} from '../types/signal';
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
  combineOp?: SignalCombineOp;
  transformOpts?: Partial<SignalTransformOptions>;
}

interface SignalLabPageProps {
  preset?: SignalLabPreset | null;
}

const DEFAULT_TONES: ToneComponent[] = [
  { id: 't1', waveform: 'sinusoid', amplitude: 1.0, frequency: 100, phaseDeg: 0, enabled: true },
  { id: 't2', waveform: 'cosine', amplitude: 0.6, frequency: 250, phaseDeg: 45, enabled: true },
  { id: 't3', waveform: 'square', amplitude: 0.4, frequency: 450, phaseDeg: 0, polarity: 'bipolar', enabled: true },
];

const WAVEFORM_OPTIONS: { value: WaveformKind; label: string }[] = [
  { value: 'sinusoid', label: 'Sine: A sin(2πft + φ) + C' },
  { value: 'cosine', label: 'Cosine: A cos(2πft + φ) + C' },
  { value: 'square', label: 'Square Wave (50% Duty)' },
  { value: 'sawtooth', label: 'Sawtooth Wave (Ramp)' },
  { value: 'triangular', label: 'Triangular Wave' },
  { value: 'rectangular_pulse', label: 'Rectangular Pulse Train' },
];

const COMPACT_WAVEFORM_OPTIONS: { value: WaveformKind; label: string }[] = [
  { value: 'sinusoid', label: 'Sine (sin)' },
  { value: 'cosine', label: 'Cosine (cos)' },
  { value: 'square', label: 'Square' },
  { value: 'sawtooth', label: 'Sawtooth' },
  { value: 'triangular', label: 'Triangular' },
  { value: 'rectangular_pulse', label: 'Rect Pulse' },
];

export const SignalLabPage: React.FC<SignalLabPageProps> = ({ preset }) => {
  const [mode, setMode] = useState<'single' | 'multitone'>('single');
  const [waveform, setWaveform] = useState<WaveformKind>('sinusoid');
  const [amplitude, setAmplitude] = useState(1.0);
  const [frequency, setFrequency] = useState(100);
  const [phaseDeg, setPhaseDeg] = useState(0);
  const [dcOffset, setDcOffset] = useState(0);
  const [dutyCycle, setDutyCycle] = useState(0.25);
  const [pulsePolarity, setPulsePolarity] = useState<'unipolar' | 'bipolar'>('unipolar');
  const [squarePolarity, setSquarePolarity] = useState<'unipolar' | 'bipolar'>('bipolar');
  const [sawtoothSlope, setSawtoothSlope] = useState<'rising' | 'falling'>('rising');

  const [tones, setTones] = useState<ToneComponent[]>(DEFAULT_TONES);
  const [combineOp, setCombineOp] = useState<SignalCombineOp>('add');
  const [transformOpts, setTransformOpts] = useState<SignalTransformOptions>(DEFAULT_SIGNAL_TRANSFORM);
  const [opsExpanded, setOpsExpanded] = useState(true);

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

  const [activeSubTab, setActiveSubTab] = useState<'time_freq' | 'spectrogram' | 'phasor' | 'hilbert'>('time_freq');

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
    setCombineOp(preset.combineOp ?? 'add');
    setTransformOpts({ ...DEFAULT_SIGNAL_TRANSFORM, ...(preset.transformOpts ?? {}) });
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
    setPulsePolarity('unipolar');
    setSquarePolarity('bipolar');
    setSawtoothSlope('rising');
    setTones(DEFAULT_TONES);
    setCombineOp('add');
    setTransformOpts(DEFAULT_SIGNAL_TRANSFORM);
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

  const updateTransform = (patch: Partial<SignalTransformOptions>) => {
    setTransformOpts((prev) => ({ ...prev, ...patch }));
  };

  const hasTransform = useMemo(() => !isIdentityTransform(transformOpts), [transformOpts]);

  const maxActiveFreq = useMemo(() => {
    const baseMax =
      mode === 'single'
        ? frequency
        : (() => {
            const active = tones.filter((t) => t.enabled);
            return active.length > 0 ? Math.max(...active.map((t) => t.frequency)) : 0;
          })();
    return baseMax * Math.max(1, transformOpts.timeScaleFactor);
  }, [mode, frequency, tones, transformOpts.timeScaleFactor]);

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
      let rawSignal;
      let components: ReturnType<typeof generateMultiTone>['individual'] = [];

      if (mode === 'single') {
        rawSignal = generateWaveformByKind({
          waveform,
          amplitude,
          frequency,
          phaseDeg,
          dcOffset,
          dutyCycle,
          polarity: waveform === 'square' ? squarePolarity : pulsePolarity,
          sawtoothSlope,
          samplingRate,
          duration,
        });
      } else {
        const multi = generateMultiTone(tones, dcOffset, samplingRate, duration, combineOp);
        rawSignal = multi.combined;
        components = multi.individual;
      }

      const signal = hasTransform ? applySignalTransformations(rawSignal, transformOpts) : rawSignal;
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
      return { rawSignal, signal, components, spectrum, measurements, hilbert };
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
    pulsePolarity,
    squarePolarity,
    sawtoothSlope,
    tones,
    combineOp,
    hasTransform,
    transformOpts,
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

    const sameUnitAsInput = computed.signal.unit === computed.rawSignal.unit;
    if (hasTransform && sameUnitAsInput) {
      return [
        mainTrace,
        {
          id: 'raw_before_op',
          label: `Original: ${computed.rawSignal.label}`,
          x: computed.rawSignal.time,
          y: computed.rawSignal.samples,
          color: '#64748B',
          lineWidth: 1.4,
          dashed: true,
        },
      ];
    }

    if (mode === 'multitone' && !hasTransform && computed.components.length > 0) {
      const palette = ['#64748B', '#059669', '#D97706', '#7C3AED', '#DB2777', '#0D9488'];
      const compTraces = computed.components.map((comp, idx) => ({
        id: `comp_${idx}`,
        label: comp.label,
        x: comp.time,
        y: comp.samples,
        color: palette[idx % palette.length],
        lineWidth: 1.15,
        dashed: true,
      }));
      return [mainTrace, ...compTraces];
    }

    return [mainTrace];
  }, [computed, mode, hasTransform, showSampleDots]);

  const updateTone = (id: string, patch: Partial<ToneComponent>) => {
    setTones((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  };

  const addTone = () => {
    if (tones.length >= 6) return;
    setTones((prev) => [
      ...prev,
      {
        id: `t_${Date.now()}`,
        waveform: 'sinusoid',
        amplitude: 0.5,
        frequency: 150 + prev.length * 100,
        phaseDeg: 0,
        dutyCycle: 0.25,
        polarity: 'bipolar',
        sawtoothSlope: 'rising',
        enabled: true,
      },
    ]);
  };

  const removeTone = (id: string) => {
    if (tones.length <= 1) return;
    setTones((prev) => prev.filter((t) => t.id !== id));
  };

  const theoreticalStats = useMemo(() => {
    if (mode !== 'single' || hasTransform) return null;
    if (waveform === 'sinusoid' || waveform === 'cosine') {
      return {
        peak: amplitude + Math.abs(dcOffset),
        vpp: 2 * amplitude,
        mean: dcOffset,
        rms: Math.sqrt((amplitude * amplitude) / 2 + dcOffset * dcOffset),
      };
    }
    if (waveform === 'sawtooth' || waveform === 'triangular') {
      return {
        peak: amplitude + Math.abs(dcOffset),
        vpp: 2 * amplitude,
        mean: dcOffset,
        rms: Math.sqrt((amplitude * amplitude) / 3 + dcOffset * dcOffset),
      };
    }
    if (waveform === 'square') {
      if (squarePolarity === 'bipolar') {
        return {
          peak: amplitude + Math.abs(dcOffset),
          vpp: 2 * amplitude,
          mean: dcOffset,
          rms: Math.sqrt(amplitude * amplitude + dcOffset * dcOffset),
        };
      }
      return {
        peak: Math.max(Math.abs(dcOffset), Math.abs(amplitude + dcOffset)),
        vpp: amplitude,
        mean: 0.5 * amplitude + dcOffset,
        rms: Math.sqrt(0.5 * amplitude * amplitude + amplitude * dcOffset + dcOffset * dcOffset),
      };
    }
    return null;
  }, [mode, hasTransform, waveform, amplitude, dcOffset, squarePolarity]);

  const timePlotDescription = useMemo(() => {
    if (hasTransform) {
      if (transformOpts.calculusOp === 'derivative' || transformOpts.calculusOp === 'integral') {
        return `Displays the transformed output ${computed?.signal.label ?? ''} in ${computed?.signal.unit ?? 'V'} computed numerically over the discrete sample grid.`;
      }
      return 'Compares the transformed output (solid blue) directly against the pre-operation signal (dashed gray) across the observation window.';
    }
    if (mode === 'single') {
      return `Plots instantaneous voltage x(t) over time at sampling rate fs = ${samplingRate} Hz (Ts = ${(1000 / samplingRate).toFixed(3)} ms). Enable discrete sample dots to inspect discrete sampling points.`;
    }
    const opText: Record<SignalCombineOp, string> = {
      add: 'linear superposition Σ xₖ(t) + C',
      subtract: 'difference x₁(t) − x₂(t) − … + C',
      multiply: 'product modulation Π xₖ(t) + C',
      average: 'mean average (1/M) Σ xₖ(t) + C',
    };
    return `Shows the combined multi-signal result via ${opText[combineOp]} (solid blue) alongside each active component waveform (dashed lines).`;
  }, [hasTransform, transformOpts.calculusOp, computed?.signal.label, computed?.signal.unit, mode, samplingRate, combineOp]);

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg px-3 sm:px-4 py-3">
        <div className="min-w-0">
          <h1 className="text-base sm:text-lg font-bold text-slate-900">Module 1: Signal Processing Lab</h1>
          <p className="text-xs text-slate-500">
            Sin, cos, square, sawtooth & triangular synthesis · Multi-signal mixing · Signal
            operations & transforms · FFT, spectrogram, phasor & Hilbert analysis
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
            {(
              [
                { id: 'time_freq', label: 'Time & Spectrum' },
                { id: 'spectrogram', label: 'Spectrogram' },
                { id: 'phasor', label: 'Phasor Explorer' },
                { id: 'hilbert', label: 'Hilbert Analytic' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSubTab(tab.id)}
                className={`px-2.5 sm:px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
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
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
        </div>
      </div>

      <ValidationBanner messages={validationIssues} />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left Control Panel */}
        <div className="xl:col-span-4 space-y-4 bg-white border border-slate-200 rounded-lg p-3 sm:p-4">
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
              Multi-Signal Lab
            </button>
          </div>

          {mode === 'single' ? (
            <div className="space-y-3">
              <SelectControl
                label="Waveform Type"
                value={waveform}
                onChange={setWaveform}
                options={WAVEFORM_OPTIONS}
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
              {waveform === 'square' && (
                <SelectControl
                  label="Square Polarity"
                  value={squarePolarity}
                  onChange={setSquarePolarity}
                  options={[
                    { value: 'bipolar', label: 'Bipolar (-A to +A)' },
                    { value: 'unipolar', label: 'Unipolar (0 V to +A)' },
                  ]}
                />
              )}
              {waveform === 'sawtooth' && (
                <SelectControl
                  label="Sawtooth Ramp"
                  value={sawtoothSlope}
                  onChange={setSawtoothSlope}
                  options={[
                    { value: 'rising', label: 'Rising Ramp (-A → +A)' },
                    { value: 'falling', label: 'Falling Ramp (+A → -A)' },
                  ]}
                />
              )}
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
                    value={pulsePolarity}
                    onChange={setPulsePolarity}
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
              <SelectControl
                label="Combination Operation"
                value={combineOp}
                onChange={setCombineOp}
                options={[
                  { value: 'add', label: 'Addition / Superposition (x₁ + x₂ + …)' },
                  { value: 'subtract', label: 'Subtraction (x₁ − x₂ − …)' },
                  { value: 'multiply', label: 'Multiplication / Product (x₁ · x₂ · …)' },
                  { value: 'average', label: 'Weighted Average (Mean)' },
                ]}
              />

              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">
                  Signal Components ({tones.filter((t) => t.enabled).length}/{tones.length} active)
                </span>
                {tones.length < 6 && (
                  <button
                    type="button"
                    onClick={addTone}
                    className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:text-sky-800"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Signal
                  </button>
                )}
              </div>

              <div className="space-y-2.5 max-h-[360px] overflow-y-auto pr-0.5">
                {tones.map((tone, idx) => {
                  const compWf = tone.waveform ?? 'sinusoid';
                  return (
                    <div
                      key={tone.id}
                      className="p-2.5 rounded border border-slate-200 bg-slate-50/70 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 shrink-0">
                          <input
                            type="checkbox"
                            checked={tone.enabled}
                            onChange={(e) => updateTone(tone.id, { enabled: e.target.checked })}
                            className="rounded border-slate-300 text-sky-600"
                          />
                          S{idx + 1}
                        </label>
                        <select
                          aria-label={`Signal ${idx + 1} waveform`}
                          value={compWf}
                          onChange={(e) =>
                            updateTone(tone.id, { waveform: e.target.value as WaveformKind })
                          }
                          className="flex-1 min-w-0 px-2 py-1 text-xs font-medium bg-white border border-slate-200 rounded text-slate-800"
                        >
                          {COMPACT_WAVEFORM_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                        {tones.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeTone(tone.id)}
                            title="Remove signal component"
                            className="text-slate-400 hover:text-rose-600 shrink-0"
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
                              updateTone(tone.id, { amplitude: Math.max(0, parseFloat(e.target.value) || 0) })
                            }
                            className="w-full px-1.5 py-1 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded"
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
                              updateTone(tone.id, { frequency: Math.max(1, parseFloat(e.target.value) || 1) })
                            }
                            className="w-full px-1.5 py-1 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded"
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
                            className="w-full px-1.5 py-1 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded"
                          />
                        </div>
                      </div>

                      {compWf === 'rectangular_pulse' && (
                        <div className="grid grid-cols-2 gap-2 pt-0.5">
                          <div>
                            <label className="block text-[10px] text-slate-500">Duty (%)</label>
                            <input
                              type="number"
                              step={5}
                              min={5}
                              max={95}
                              value={Math.round((tone.dutyCycle ?? 0.25) * 100)}
                              onChange={(e) => {
                                const pct = Math.min(95, Math.max(5, parseFloat(e.target.value) || 25));
                                updateTone(tone.id, { dutyCycle: pct / 100 });
                              }}
                              className="w-full px-1.5 py-1 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-500">Polarity</label>
                            <select
                              value={tone.polarity ?? 'unipolar'}
                              onChange={(e) =>
                                updateTone(tone.id, {
                                  polarity: e.target.value as 'unipolar' | 'bipolar',
                                })
                              }
                              className="w-full px-1.5 py-1 text-xs bg-white border border-slate-200 rounded"
                            >
                              <option value="unipolar">Unipolar</option>
                              <option value="bipolar">Bipolar</option>
                            </select>
                          </div>
                        </div>
                      )}

                      {compWf === 'square' && (
                        <div>
                          <label className="block text-[10px] text-slate-500">Polarity</label>
                          <select
                            value={tone.polarity ?? 'bipolar'}
                            onChange={(e) =>
                              updateTone(tone.id, {
                                polarity: e.target.value as 'unipolar' | 'bipolar',
                              })
                            }
                            className="w-full px-1.5 py-1 text-xs bg-white border border-slate-200 rounded"
                          >
                            <option value="bipolar">Bipolar (-A to +A)</option>
                            <option value="unipolar">Unipolar (0 to +A)</option>
                          </select>
                        </div>
                      )}

                      {compWf === 'sawtooth' && (
                        <div>
                          <label className="block text-[10px] text-slate-500">Ramp Slope</label>
                          <select
                            value={tone.sawtoothSlope ?? 'rising'}
                            onChange={(e) =>
                              updateTone(tone.id, {
                                sawtoothSlope: e.target.value as 'rising' | 'falling',
                              })
                            }
                            className="w-full px-1.5 py-1 text-xs bg-white border border-slate-200 rounded"
                          >
                            <option value="rising">Rising (-A → +A)</option>
                            <option value="falling">Falling (+A → -A)</option>
                          </select>
                        </div>
                      )}
                    </div>
                  );
                })}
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

          {/* Signal Operations & Transformations */}
          <div className="pt-3 border-t border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setOpsExpanded((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 hover:text-sky-700"
              >
                {opsExpanded ? (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                )}
                <SlidersHorizontal className="w-3.5 h-3.5 text-sky-600" />
                <span>Signal Operations & Transforms</span>
              </button>
              {hasTransform && (
                <button
                  type="button"
                  onClick={() => setTransformOpts(DEFAULT_SIGNAL_TRANSFORM)}
                  className="text-[11px] font-semibold text-sky-700 hover:text-sky-800"
                >
                  Reset Ops
                </button>
              )}
            </div>

            {opsExpanded && (
              <div className="space-y-3 pt-1">
                <SliderControl
                  label="Amplitude Scale (k·x)"
                  value={transformOpts.amplitudeScale}
                  min={0.1}
                  max={5.0}
                  step={0.1}
                  unit="×"
                  onChange={(v) => updateTransform({ amplitudeScale: v })}
                />
                <SliderControl
                  label="Time Shift x(t − Δt)"
                  value={transformOpts.timeShiftMs}
                  min={-50}
                  max={50}
                  step={0.5}
                  unit="ms"
                  onChange={(v) => updateTransform({ timeShiftMs: v })}
                />
                <SliderControl
                  label="Time Scale x(α·t)"
                  value={transformOpts.timeScaleFactor}
                  min={0.25}
                  max={4.0}
                  step={0.05}
                  unit="×"
                  onChange={(v) => updateTransform({ timeScaleFactor: v })}
                  hint="α > 1 compresses in time (higher freq); α < 1 expands."
                />
                <SliderControl
                  label="Post-Op DC Shift"
                  value={transformOpts.dcShift}
                  min={-5}
                  max={5}
                  step={0.1}
                  unit="V"
                  onChange={(v) => updateTransform({ dcShift: v })}
                />

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <label className="inline-flex items-center gap-1.5 text-slate-700">
                    <input
                      type="checkbox"
                      checked={transformOpts.invert}
                      onChange={(e) => updateTransform({ invert: e.target.checked })}
                    />
                    Invert −x(t)
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-slate-700">
                    <input
                      type="checkbox"
                      checked={transformOpts.reverseTime}
                      onChange={(e) => updateTransform({ reverseTime: e.target.checked })}
                    />
                    Reverse x(−t)
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-slate-700 col-span-2">
                    <input
                      type="checkbox"
                      checked={transformOpts.periodicWrap}
                      onChange={(e) => updateTransform({ periodicWrap: e.target.checked })}
                    />
                    Periodic wrap on time shift / time scaling
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <SelectControl<RectificationMode>
                    label="Rectification"
                    value={transformOpts.rectification}
                    onChange={(v) => updateTransform({ rectification: v })}
                    options={[
                      { value: 'none', label: 'None' },
                      { value: 'full_wave', label: 'Full-Wave |x|' },
                      { value: 'half_wave', label: 'Half-Wave max(0,x)' },
                    ]}
                  />
                  <SelectControl<CalculusOpMode>
                    label="Calculus / Symmetry"
                    value={transformOpts.calculusOp}
                    onChange={(v) => updateTransform({ calculusOp: v })}
                    options={[
                      { value: 'none', label: 'None (Identity)' },
                      { value: 'derivative', label: 'Derivative dx/dt' },
                      { value: 'integral', label: 'Integral ∫x(t)dt' },
                      { value: 'even_part', label: 'Even Part xₑ(t)' },
                      { value: 'odd_part', label: 'Odd Part xₒ(t)' },
                    ]}
                  />
                </div>
              </div>
            )}
          </div>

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

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1">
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
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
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
                  exportSignalsToCsv(
                    'signal_lab_waveform.csv',
                    hasTransform
                      ? [computed.rawSignal, computed.signal, ...computed.components]
                      : [computed.signal, ...computed.components]
                  )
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
                    combineOp,
                    transformOpts,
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
                signals={
                  hasTransform
                    ? [
                        { id: 'raw', label: `Play Input: ${computed.rawSignal.label}`, signal: computed.rawSignal },
                        { id: 'main', label: `Play Output: ${computed.signal.label}`, signal: computed.signal },
                      ]
                    : [{ id: 'main', label: `Play ${computed.signal.label}`, signal: computed.signal }]
                }
              />

              {activeSubTab === 'time_freq' && (
                <>
                  <SignalPlot
                    title="Time-Domain Waveform"
                    subtitle={`N = ${computed.measurements.numSamples} samples · fs = ${samplingRate} Hz · T_obs = ${duration} s${hasTransform ? ` · Output unit: ${computed.signal.unit}` : ''}`}
                    description={timePlotDescription}
                    xLabel="Time (s)"
                    yLabel={`Amplitude (${computed.signal.unit})`}
                    defaultXRange={showAllTime ? null : [0, Math.min(duration, displayCyclesMax)]}
                    traces={timeTraces}
                    height={270}
                  />

                  <SignalPlot
                    title="Single-Sided Magnitude Spectrum"
                    subtitle={`Window: ${windowType} (CG = ${computed.spectrum.coherentGain.toFixed(3)}) · Fundamental Res 1/T_obs = ${computed.spectrum.fundamentalResolutionHz.toFixed(2)} Hz · Display Bin Δf = ${computed.spectrum.binSpacingHz.toFixed(2)} Hz`}
                    description={`Displays positive-frequency spectral amplitudes from DC (0 Hz) up to the Nyquist limit (${computed.spectrum.nyquistFrequency} Hz). Harmonic waveforms (square, sawtooth, triangle, pulse) and nonlinear operations (rectification, product mixing) produce distinct spectral harmonics.`}
                    xLabel="Frequency (Hz)"
                    yLabel={
                      spectrumScale === 'linear'
                        ? `Magnitude (${computed.signal.unit})`
                        : `Magnitude (dB rel. 1 ${computed.signal.unit})`
                    }
                    yZeroLine={spectrumScale === 'linear'}
                    traces={[
                      {
                        id: 'spec',
                        label:
                          spectrumScale === 'linear'
                            ? `Amplitude |X(f)| (${computed.signal.unit})`
                            : 'Magnitude (dB)',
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

              {activeSubTab === 'spectrogram' && (
                <div className="space-y-4">
                  <SpectrogramPlot
                    title="Short-Time Fourier Transform (STFT) Spectrum Waterfall"
                    subtitle={`Window: ${windowType} · fs = ${samplingRate} Hz · Nyquist = ${samplingRate / 2} Hz`}
                    description="Displays how spectral energy evolves across time (horizontal axis) and frequency (vertical axis), computed via overlapping windowed FFT frames."
                    signal={computed.signal}
                    fftSize={Math.min(256, Math.max(64, 1 << Math.floor(Math.log2(Math.max(64, computed.signal.samples.length / 2)))))}
                    windowType={windowType}
                    height={310}
                  />
                </div>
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
                    phaseDeg={
                      mode === 'single'
                        ? waveform === 'cosine'
                          ? phaseDeg + 90
                          : phaseDeg
                        : (tones[0]?.waveform === 'cosine'
                            ? (tones[0]?.phaseDeg ?? 0) + 90
                            : tones[0]?.phaseDeg ?? 0)
                    }
                    timeOffsetSec={phasorTimeMs / 1000}
                  />
                  <SignalPlot
                    title="Corresponding Time-Domain Waveform"
                    description="Shows the real-valued time waveform alongside the rotating phasor projection at time t."
                    xLabel="Time (s)"
                    yLabel={`Amplitude (${computed.signal.unit})`}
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
                    yLabel={`Amplitude (${computed.signal.unit})`}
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
                showTheoreticalColumn={theoreticalStats !== null}
                rows={[
                  {
                    label: 'Peak Amplitude (|x|_max)',
                    theoretical: theoreticalStats ? `${theoreticalStats.peak.toFixed(4)} V` : undefined,
                    measured: `${computed.measurements.peakAmplitude.toFixed(4)} ${computed.signal.unit}`,
                  },
                  {
                    label: 'Peak-to-Peak Amplitude (Vpp)',
                    theoretical: theoreticalStats ? `${theoreticalStats.vpp.toFixed(4)} V` : undefined,
                    measured: `${computed.measurements.peakToPeak.toFixed(4)} ${computed.signal.unit}`,
                  },
                  {
                    label: 'Mean / DC Value',
                    theoretical: theoreticalStats ? `${theoreticalStats.mean.toFixed(4)} V` : undefined,
                    measured: `${computed.measurements.mean.toFixed(4)} ${computed.signal.unit}`,
                  },
                  {
                    label: 'RMS Value',
                    theoretical: theoreticalStats ? `${theoreticalStats.rms.toFixed(4)} V` : undefined,
                    measured: `${computed.measurements.rms.toFixed(4)} ${computed.signal.unit}`,
                  },
                  {
                    label: `Average Load Power (R_L = ${loadResistance} Ω)`,
                    theoretical: theoreticalStats
                      ? `${((theoreticalStats.rms * theoreticalStats.rms) / loadResistance).toFixed(5)} W`
                      : undefined,
                    measured:
                      computed.measurements.loadPowerWatts !== null && computed.signal.unit === 'V'
                        ? `${formatEngineering(computed.measurements.loadPowerWatts, 'W', 4)}`
                        : '—',
                  },
                  {
                    label: 'Dominant Frequency',
                    theoretical: theoreticalStats ? `${frequency.toFixed(2)} Hz` : undefined,
                    measured: `${computed.measurements.dominantFrequencyHz.toFixed(2)} Hz (${computed.measurements.dominantMagnitude.toFixed(3)} ${computed.signal.unit})`,
                  },
                  {
                    label: 'Estimated Period',
                    theoretical:
                      theoreticalStats && frequency > 0
                        ? formatEngineering(1 / frequency, 's', 3)
                        : undefined,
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
                    theoretical: theoreticalStats
                      ? `${(samplingRate / (computed.measurements.numSamples * zeroPadFactor)).toFixed(3)} Hz`
                      : undefined,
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
