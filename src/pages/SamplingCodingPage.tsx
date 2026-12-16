import React, { useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { BlockDiagramCard } from '../components/BlockDiagramCard';
import { SelectControl, SliderControl, ValidationBanner } from '../components/ControlDeck';
import { MeasurementsPanel } from '../components/MeasurementsPanel';
import { WAVEFORM_OPTIONS } from '../components/ModulatingSourceDeck';
import { SignalPlot } from '../components/SignalPlot';
import {
  runDeltaModulation,
  runDpcmAdpcmComparison,
  runPcmSimulation,
  runSamplingSimulation,
  type QuantizerType,
  type SamplingWaveform,
} from '../digital/samplingCoding';
import type { ValidationMessage, WaveformKind } from '../types/signal';

type TabId = 'sampling' | 'pcm' | 'dpcm' | 'delta_mod';

export const SamplingCodingPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabId>('sampling');

  // Shared / Sampling state
  const [waveform, setWaveform] = useState<SamplingWaveform>('sinusoid');
  const [dutyCycle, setDutyCycle] = useState(0.3);
  const [amplitude, setAmplitude] = useState(1.0);
  const [freqHz, setFreqHz] = useState(100);
  const [secondToneHz, setSecondToneHz] = useState(220);
  const [samplingRateHz, setSamplingRateHz] = useState(600);
  const [durationSec, setDurationSec] = useState(0.04);
  const [showZoh, setShowZoh] = useState(true);
  const [showLinear, setShowLinear] = useState(false);

  // PCM state
  const [bitDepth, setBitDepth] = useState(3);
  const [vRef, setVRef] = useState(1.0);
  const [quantizerType, setQuantizerType] = useState<QuantizerType>('mid_rise');

  // DPCM/ADPCM state
  const [dpcmBits, setDpcmBits] = useState(3);
  const [predictorCoeff, setPredictorCoeff] = useState(0.92);
  const [dpcmRangeFactor, setDpcmRangeFactor] = useState(0.6);

  // Delta Mod state
  const [dmWaveform, setDmWaveform] = useState<WaveformKind>('sinusoid');
  const [dmDutyCycle, setDmDutyCycle] = useState(0.3);
  const [dmFs, setDmFs] = useState(2500);
  const [dmStep, setDmStep] = useState(0.3);
  const [dmFreq, setDmFreq] = useState(100);
  const [dmAmp, setDmAmp] = useState(1.0);

  const handleReset = () => {
    setWaveform('sinusoid');
    setDutyCycle(0.3);
    setAmplitude(1.0);
    setFreqHz(100);
    setSecondToneHz(220);
    setSamplingRateHz(600);
    setDurationSec(0.04);
    setShowZoh(true);
    setShowLinear(false);
    setBitDepth(3);
    setVRef(1.0);
    setQuantizerType('mid_rise');
    setDpcmBits(3);
    setPredictorCoeff(0.92);
    setDpcmRangeFactor(0.6);
    setDmWaveform('sinusoid');
    setDmDutyCycle(0.3);
    setDmFs(2500);
    setDmStep(0.3);
    setDmFreq(100);
    setDmAmp(1.0);
  };

  const samplingResult = useMemo(
    () =>
      runSamplingSimulation({
        waveform,
        amplitude,
        frequencyHz: freqHz,
        secondToneHz,
        dutyCycle,
        samplingRateHz,
        durationSec,
      }),
    [waveform, dutyCycle, amplitude, freqHz, secondToneHz, samplingRateHz, durationSec]
  );

  const pcmResult = useMemo(
    () =>
      runPcmSimulation({
        samples: samplingResult.sampledDiscrete.samples,
        time: samplingResult.sampledDiscrete.time,
        samplingRateHz,
        bitDepth,
        vRef,
        quantizerType,
      }),
    [samplingResult, samplingRateHz, bitDepth, vRef, quantizerType]
  );

  const dpcmResult = useMemo(() => {
    // Use oversampled discrete stream for meaningful sample-to-sample correlation
    const sim = runSamplingSimulation({
      waveform,
      amplitude,
      frequencyHz: freqHz,
      secondToneHz,
      dutyCycle,
      samplingRateHz: Math.max(samplingRateHz, freqHz * 16),
      durationSec,
    });
    return {
      source: sim.sampledDiscrete,
      comparison: runDpcmAdpcmComparison({
        samples: sim.sampledDiscrete.samples,
        time: sim.sampledDiscrete.time,
        samplingRateHz: sim.sampledDiscrete.samplingRate,
        bitDepth: dpcmBits,
        predictorCoeff,
        vRef: Math.max(vRef, amplitude),
        dpcmRangeFactor,
      }),
    };
  }, [waveform, dutyCycle, amplitude, freqHz, secondToneHz, samplingRateHz, durationSec, dpcmBits, predictorCoeff, vRef, dpcmRangeFactor]);

  const dmResult = useMemo(
    () =>
      runDeltaModulation({
        waveform: dmWaveform,
        dutyCycle: dmDutyCycle,
        amplitude: dmAmp,
        frequencyHz: dmFreq,
        samplingRateHz: dmFs,
        durationSec: 0.04,
        stepSizeDelta: dmStep,
      }),
    [dmWaveform, dmDutyCycle, dmAmp, dmFreq, dmFs, dmStep]
  );

  const samplingMessages: ValidationMessage[] = [];
  if (samplingResult.isAliased) {
    samplingMessages.push({
      severity: 'warning',
      code: 'ALIASING_ACTIVE',
      message: `Undersampling detected: f_s = ${samplingRateHz} Hz < Nyquist rate 2·f_max = ${samplingResult.nyquistRateHz} Hz. The ${samplingResult.fMaxHz} Hz component aliases to ${samplingResult.aliasedFrequencyHz?.toFixed(1)} Hz.`,
    });
  }

  const pcmMessages: ValidationMessage[] = [...samplingMessages];
  if (pcmResult.clippedCount > 0) {
    pcmMessages.push({
      severity: 'warning',
      code: 'QUANTIZER_CLIPPING',
      message: `${pcmResult.clippedCount} of ${pcmResult.codewords.length} samples exceed the quantizer range [-${vRef.toFixed(2)}, +${vRef.toFixed(2)}] V and are clipped to the boundary levels.`,
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg px-3 sm:px-4 py-3">
        <div className="min-w-0">
          <h1 className="text-base sm:text-lg font-bold text-slate-900">
            Chapter 5A: Sampling, Quantization, PCM, DPCM/ADPCM & Delta Modulation
          </h1>
          <p className="text-xs text-slate-500">
            Nyquist sampling & aliasing · Sinc vs ZOH reconstruction · Uniform PCM · Predictive DPCM
            & Jayant ADPCM · 1-bit Delta Modulation
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'sampling', label: 'Sampling & Reconstruction' },
                { id: 'pcm', label: 'Quantization & PCM' },
                { id: 'dpcm', label: 'DPCM & ADPCM' },
                { id: 'delta_mod', label: 'Delta Modulation' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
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

      {/* TAB 1: SAMPLING & RECONSTRUCTION */}
      {activeTab === 'sampling' && (
        <>
          <BlockDiagramCard
            title="Nyquist Sampling & Whittaker-Shannon Reconstruction Chain"
            subtitle="Uniform impulse sampling at f_s creates spectral copies spaced by f_s; ideal LPF recovers x(t) only if f_s > 2·f_max"
            rightBadge={`f_s = ${samplingRateHz} Hz vs 2·f_max = ${samplingResult.nyquistRateHz} Hz`}
            defaultSelectedId="smp_samp"
            nodes={[
              {
                id: 'smp_in',
                title: 'Analog x(t)',
                metric: `f_max = ${samplingResult.fMaxHz} Hz`,
                subtext: waveform.replace('_', ' '),
                formula: `Nyquist = ${samplingResult.nyquistRateHz} Hz`,
                glyph: 'wave',
                tone: 'slate',
                arrowLabel: 'x(t)',
                arrowSubLabel: `≤${samplingResult.fMaxHz}Hz`,
                detailTitle: '1. Continuous-Time Reference Signal',
                detailText: `Input waveform ${waveform.replace('_', ' ')} with highest modeled component f_max = ${samplingResult.fMaxHz} Hz.`,
              },
              {
                id: 'smp_samp',
                title: 'Uniform Sampler',
                kind: 'mixer',
                metric: `f_s = ${samplingRateHz} Hz`,
                formula: 'x_s(t) = x(t)·Σδ(t−nTs)',
                tone: samplingResult.isAliased ? 'amber' : 'sky',
                arrowLabel: 'x[n]',
                arrowSubLabel: samplingResult.isAliased ? 'ALIASED!' : 'Nyquist OK',
                detailTitle: '2. Periodic Sampler (T_s = 1/f_s)',
                detailText: samplingResult.isAliased
                  ? `Undersampled! f_s (${samplingRateHz} Hz) < Nyquist rate (${samplingResult.nyquistRateHz} Hz), causing spectral aliasing at ${samplingResult.aliasedFrequencyHz?.toFixed(1)} Hz.`
                  : `Samples x(t) every ${(1000 / samplingRateHz).toFixed(2)} ms cleanly above Nyquist rate (${samplingResult.nyquistRateHz} Hz).`,
              },
              {
                id: 'smp_rec',
                title: showZoh ? 'Sinc + ZOH DAC' : 'Sinc LPF (f_s/2)',
                metric: `RMSE ${samplingResult.sincRmse.toFixed(4)} V`,
                subtext: showLinear ? '+ Linear Interp' : 'Ideal LPF',
                formula: 'x̂(t)=Σ x[n]·sinc(fs·t−n)',
                glyph: 'lpf',
                tone: samplingResult.isAliased ? 'amber' : 'emerald',
                detailTitle: '3. Analog Reconstruction Filter',
                detailText: `Applies ideal sinc interpolation (cutoff f_s/2 = ${(samplingRateHz / 2).toFixed(0)} Hz)${showZoh ? ' alongside practical Zero-Order Hold staircase DAC' : ''}.`,
              },
            ]}
            sideBranches={[
              {
                id: 'smp_clk',
                targetNodeId: 'smp_samp',
                title: 'Sample Clock',
                metric: `T_s = ${(1000 / samplingRateHz).toFixed(2)} ms`,
                subtext: `f_Nyq = ${(samplingRateHz / 2).toFixed(0)} Hz`,
                glyph: 'sampler',
                tone: 'sky',
                detailTitle: 'Impulse Sampling Clock Train',
                detailText: `Triggers uniform sampling at ${samplingRateHz} samples/sec.`,
              },
            ]}
          />

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          <div className="xl:col-span-4 space-y-4 bg-white border border-slate-200 rounded-lg p-4">
            <SelectControl
              label="Analog Message Waveform"
              value={waveform}
              onChange={setWaveform}
              options={[
                ...WAVEFORM_OPTIONS,
                { value: 'multi_tone', label: 'Dual-Tone Composite Signal' },
              ]}
            />
            {waveform === 'rectangular_pulse' && (
              <SliderControl
                label="Message Pulse Duty Cycle"
                value={Math.round(dutyCycle * 100)}
                min={10}
                max={90}
                step={5}
                unit="%"
                onChange={(v) => setDutyCycle(v / 100)}
              />
            )}
            <SliderControl
              label="Signal Amplitude (A_m)"
              value={amplitude}
              min={0.2}
              max={5.0}
              step={0.1}
              unit="V"
              onChange={setAmplitude}
            />
            <SliderControl
              label="Primary Frequency (f_1)"
              value={freqHz}
              min={25}
              max={600}
              step={5}
              unit="Hz"
              onChange={setFreqHz}
            />
            {waveform === 'multi_tone' && (
              <SliderControl
                label="Second Tone Frequency (f_2)"
                value={secondToneHz}
                min={50}
                max={800}
                step={10}
                unit="Hz"
                onChange={setSecondToneHz}
              />
            )}

            <div className="pt-3 border-t border-slate-200 space-y-3">
              <h3 className="text-xs font-semibold text-slate-700">Sampling & Reconstruction</h3>
              <SliderControl
                label="Sampling Rate (f_s)"
                value={samplingRateHz}
                min={80}
                max={3000}
                step={20}
                unit="Hz"
                onChange={setSamplingRateHz}
                hint={`Nyquist minimum = ${samplingResult.nyquistRateHz} Hz (ratio f_s/f_max = ${(samplingRateHz / samplingResult.fMaxHz).toFixed(2)})`}
              />
              <SliderControl
                label="Observation Window"
                value={durationSec * 1000}
                min={20}
                max={80}
                step={5}
                unit="ms"
                onChange={(ms) => setDurationSec(ms / 1000)}
              />

              <div className="space-y-1.5 pt-1">
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={showZoh}
                    onChange={(e) => setShowZoh(e.target.checked)}
                  />
                  Show Zero-Order Hold (Staircase DAC)
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={showLinear}
                    onChange={(e) => setShowLinear(e.target.checked)}
                  />
                  Show Linear Interpolation
                </label>
              </div>
            </div>
          </div>

          <div className="xl:col-span-8 space-y-4">
            <ValidationBanner messages={samplingMessages} />

            <SignalPlot
              title="Continuous Reference vs Discrete Samples & Reconstruction"
              subtitle={`f_max = ${samplingResult.fMaxHz} Hz · f_s = ${samplingRateHz} Hz · Sinc RMSE = ${samplingResult.sincRmse.toFixed(4)} V`}
              description="Displays the underlying analog signal (black), discrete sample instants x[n] (dots), ideal Whittaker-Shannon sinc reconstruction (blue), and optional Zero-Order Hold staircase (amber). Lower f_s below 2·f_max to observe spectral folding (aliasing)."
              xLabel="Time (s)"
              yLabel="Amplitude (V)"
              height={290}
              traces={[
                {
                  id: 'cont',
                  label: 'Continuous Reference x(t)',
                  x: samplingResult.continuousRef.time,
                  y: samplingResult.continuousRef.samples,
                  color: '#0F172A',
                  lineWidth: 1.5,
                },
                {
                  id: 'sinc',
                  label: 'Sinc Reconstructed x̂(t)',
                  x: samplingResult.sincReconstructed.time,
                  y: samplingResult.sincReconstructed.samples,
                  color: '#0284C7',
                  lineWidth: 2,
                },
                ...(showZoh
                  ? [
                      {
                        id: 'zoh',
                        label: 'Zero-Order Hold',
                        x: samplingResult.zohReconstructed.time,
                        y: samplingResult.zohReconstructed.samples,
                        color: '#D97706',
                        dashed: true,
                        lineWidth: 1.4,
                      },
                    ]
                  : []),
                ...(showLinear
                  ? [
                      {
                        id: 'lin',
                        label: 'Linear Interpolation',
                        x: samplingResult.linearReconstructed.time,
                        y: samplingResult.linearReconstructed.samples,
                        color: '#059669',
                        lineWidth: 1.4,
                      },
                    ]
                  : []),
                {
                  id: 'samp',
                  label: 'Discrete Samples x[n]',
                  x: samplingResult.sampledDiscrete.time,
                  y: samplingResult.sampledDiscrete.samples,
                  color: '#DC2626',
                  stem: true,
                  lineWidth: 1.3,
                },
              ]}
            />

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <SignalPlot
                title="Continuous vs Sampled Baseband Spectrum"
                subtitle={`Discrete Nyquist Limit = ${(samplingRateHz / 2).toFixed(0)} Hz`}
                description="Compares the true frequency peak(s) of x(t) against the sampled spectrum computed from x[n] up to f_s/2. Under-sampling folds tones above f_s/2 back into the baseband."
                xLabel="Frequency (Hz)"
                yLabel="Magnitude (V)"
                defaultXRange={[0, Math.max(samplingResult.fMaxHz * 1.6, samplingRateHz / 2)]}
                height={220}
                traces={[
                  {
                    id: 'cont_spec',
                    label: 'Continuous Spectrum',
                    x: samplingResult.continuousSpectrum.frequencies,
                    y: samplingResult.continuousSpectrum.magnitudes,
                    color: '#0F172A',
                    lineWidth: 1.5,
                  },
                  {
                    id: 'samp_spec',
                    label: 'Sampled Discrete Spectrum',
                    x: samplingResult.sampledSpectrum.frequencies,
                    y: samplingResult.sampledSpectrum.magnitudes,
                    color: '#DC2626',
                    stem: true,
                    lineWidth: 1.5,
                  },
                ]}
              />

              <MeasurementsPanel
                title="Sampling & Reconstruction Metrics"
                rows={[
                  {
                    label: 'Maximum Message Frequency (f_max)',
                    measured: `${samplingResult.fMaxHz.toFixed(1)} Hz`,
                  },
                  {
                    label: 'Nyquist Sampling Rate (2·f_max)',
                    measured: `${samplingResult.nyquistRateHz.toFixed(1)} Hz`,
                  },
                  {
                    label: 'Sampling Condition',
                    measured: samplingResult.isAliased
                      ? `Aliased (f_alias = ${samplingResult.aliasedFrequencyHz?.toFixed(1)} Hz)`
                      : 'Nyquist Satisfied (No Aliasing)',
                  },
                  {
                    label: 'Sinc Reconstruction RMSE / Correlation',
                    measured: `${samplingResult.sincRmse.toFixed(4)} V / r = ${samplingResult.sincCorrelation.toFixed(4)}`,
                  },
                  {
                    label: 'Zero-Order Hold RMSE',
                    measured: `${samplingResult.zohRmse.toFixed(4)} V`,
                  },
                  {
                    label: 'Linear Interpolation RMSE',
                    measured: `${samplingResult.linearRmse.toFixed(4)} V`,
                  },
                ]}
              />
            </div>
          </div>
          </div>
        </>
      )}

      {/* TAB 2: QUANTIZATION & PCM */}
      {activeTab === 'pcm' && (
        <>
          <BlockDiagramCard
            title="Uniform Pulse Code Modulation (PCM) Encoder & Decoder Chain"
            subtitle="Quantizes sampled amplitudes into L = 2ⁿ uniform intervals of width Δ and encodes n-bit binary words"
            rightBadge={`${bitDepth}-bit (${pcmResult.levels} levels) · SQNR = ${pcmResult.measuredSqnrDb.toFixed(2)} dB`}
            defaultSelectedId="pcm_q"
            nodes={[
              {
                id: 'pcm_in',
                title: 'Sampled x[n]',
                metric: `f_s = ${samplingRateHz} Hz`,
                subtext: `Peak ${amplitude.toFixed(1)} V`,
                formula: `V_ref = ±${vRef.toFixed(2)} V`,
                glyph: 'sampler',
                tone: 'slate',
                arrowLabel: 'x[n]',
                arrowSubLabel: `${samplingRateHz} S/s`,
                detailTitle: '1. Discrete Sample Input',
                detailText: `Supplies ${pcmResult.codewords.length} uniform samples at ${samplingRateHz} Hz to the quantizer.`,
              },
              {
                id: 'pcm_q',
                title: quantizerType === 'mid_rise' ? 'Mid-Rise Quantizer' : 'Mid-Tread Quantizer',
                metric: `Δ = ${pcmResult.stepSizeDelta.toFixed(4)} V`,
                subtext: `L = ${pcmResult.levels} levels`,
                formula: 'Δ = 2·V_ref / 2ⁿ',
                glyph: 'quantizer',
                tone: pcmResult.clippedCount > 0 ? 'amber' : 'sky',
                arrowLabel: 'x_q[n]',
                arrowSubLabel: `${pcmResult.levels} lvls`,
                detailTitle: '2. Uniform Amplitude Quantizer',
                detailText: `Rounds each sample within [-${vRef.toFixed(2)}, +${vRef.toFixed(2)}] V to the nearest of ${pcmResult.levels} steps (Δ = ${pcmResult.stepSizeDelta.toFixed(4)} V).`,
              },
              {
                id: 'pcm_enc',
                title: 'n-Bit Encoder',
                metric: `R_b = ${pcmResult.bitRateBps} bps`,
                subtext: `${bitDepth} bits/sample`,
                formula: 'R_b = n · f_s',
                glyph: 'encoder',
                tone: 'violet',
                arrowLabel: 'bits',
                arrowSubLabel: `${pcmResult.bitRateBps} bps`,
                detailTitle: '3. Binary PCM Codeword Encoder',
                detailText: `Maps each quantized level index to a ${bitDepth}-bit binary codeword, producing serial bit rate R_b = ${bitDepth} × ${samplingRateHz} = ${pcmResult.bitRateBps} bps.`,
              },
              {
                id: 'pcm_dec',
                title: 'PCM DAC + Error',
                metric: `SQNR ${pcmResult.measuredSqnrDb.toFixed(2)} dB`,
                subtext: `Theory ${pcmResult.theoreticalLoadingAdjustedSqnrDb.toFixed(1)} dB`,
                formula: 'SQNR ≈ 6.02n + 1.76 dB',
                glyph: 'lpf',
                tone: 'emerald',
                detailTitle: '4. PCM Decoder & Quantization Error',
                detailText: `Reconstructs discrete quantized amplitude levels x_q[n] with quantization error e_q[n] = x_q[n] − x[n].`,
              },
            ]}
          />

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          <div className="xl:col-span-4 space-y-4 bg-white border border-slate-200 rounded-lg p-4">
            <SliderControl
              label="PCM Bit Depth (n bits/sample)"
              value={bitDepth}
              min={1}
              max={8}
              step={1}
              unit="bits"
              onChange={setBitDepth}
              hint={`Quantization levels L = 2^${bitDepth} = ${1 << bitDepth} levels`}
            />
            <SliderControl
              label="Quantizer Peak Range (±V_ref)"
              value={vRef}
              min={0.5}
              max={5.0}
              step={0.1}
              unit="V"
              onChange={setVRef}
              hint={`Step size Δ = 2·V_ref / L = ${pcmResult.stepSizeDelta.toFixed(4)} V`}
            />
            <SelectControl
              label="Quantizer Characteristic"
              value={quantizerType}
              onChange={setQuantizerType}
              options={[
                { value: 'mid_rise', label: 'Mid-Rise (Uniform bins, no zero level)' },
                { value: 'mid_tread', label: 'Mid-Tread (Zero-centered deadzone level)' },
              ]}
            />

            <div className="pt-3 border-t border-slate-200 space-y-3">
              <h3 className="text-xs font-semibold text-slate-700">Input Signal & Rate</h3>
              <SliderControl
                label="Message Amplitude (A_m)"
                value={amplitude}
                min={0.2}
                max={3.0}
                step={0.1}
                unit="V"
                onChange={setAmplitude}
              />
              <SliderControl
                label="Message Frequency (f_m)"
                value={freqHz}
                min={25}
                max={300}
                step={5}
                unit="Hz"
                onChange={setFreqHz}
              />
              <SliderControl
                label="Sampling Rate (f_s)"
                value={samplingRateHz}
                min={200}
                max={3000}
                step={50}
                unit="Hz"
                onChange={setSamplingRateHz}
              />
            </div>

            <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed">
              <strong>SQNR & Bit Rate:</strong> Each extra bit doubles L, halves Δ, and improves
              sinusoidal SQNR by 6.02 dB (<span className="font-mono">6.02n + 1.76 dB</span> at full
              scale), at the cost of increasing serial PCM bit rate{' '}
              <span className="font-mono">R_b = n·f_s</span>.
            </div>
          </div>

          <div className="xl:col-span-8 space-y-4">
            <ValidationBanner messages={pcmMessages} />

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <SignalPlot
                title="Sampled Input vs Uniform PCM Quantized Output"
                subtitle={`${bitDepth}-bit (${pcmResult.levels} levels) · Δ = ${pcmResult.stepSizeDelta.toFixed(4)} V · R_b = ${pcmResult.bitRateBps} bps`}
                description="Overlays the continuous reference signal and sampled points against the quantized discrete amplitude levels produced by the PCM encoder."
                xLabel="Time (s)"
                yLabel="Amplitude (V)"
                height={250}
                traces={[
                  {
                    id: 'ref',
                    label: 'Continuous Reference',
                    x: samplingResult.continuousRef.time,
                    y: samplingResult.continuousRef.samples,
                    color: '#94A3B8',
                    lineWidth: 1.2,
                  },
                  {
                    id: 'orig_s',
                    label: 'Sampled x[n]',
                    x: samplingResult.sampledDiscrete.time,
                    y: samplingResult.sampledDiscrete.samples,
                    color: '#0F172A',
                    showPoints: true,
                    lineWidth: 1.5,
                  },
                  {
                    id: 'pcm_q',
                    label: `PCM Quantized (${bitDepth}-bit)`,
                    x: pcmResult.quantizedSignal.time,
                    y: pcmResult.quantizedSignal.samples,
                    color: '#0284C7',
                    showPoints: true,
                    lineWidth: 1.8,
                  },
                ]}
              />

              <SignalPlot
                title="Quantization Error e_q[n] = x_q[n] - x[n]"
                subtitle={`Measured SQNR = ${pcmResult.measuredSqnrDb.toFixed(2)} dB · RMSE = ${pcmResult.rmse.toFixed(4)} V`}
                description="Plots the sample-by-sample rounding residual. Inside the non-clipping range [-V_ref, +V_ref], quantization error stays bounded within [-Δ/2, +Δ/2]."
                xLabel="Time (s)"
                yLabel="Error (V)"
                height={250}
                traces={[
                  {
                    id: 'qerr',
                    label: 'Quantization Error e_q[n]',
                    x: pcmResult.errorSignal.time,
                    y: pcmResult.errorSignal.samples,
                    color: '#DC2626',
                    stem: true,
                    lineWidth: 1.4,
                  },
                ]}
              />
            </div>

            <MeasurementsPanel
              title="PCM Quantizer Performance"
              showTheoreticalColumn
              rows={[
                {
                  label: 'Quantization Levels (L = 2^n)',
                  measured: `${pcmResult.levels} levels (${bitDepth} bits/sample)`,
                },
                {
                  label: 'Quantization Step Size (Δ)',
                  measured: `${pcmResult.stepSizeDelta.toFixed(5)} V (Range ±${vRef.toFixed(2)} V)`,
                },
                {
                  label: 'Serial PCM Bit Rate (R_b = n · f_s)',
                  measured: `${pcmResult.bitRateBps.toLocaleString()} bps (${(pcmResult.bitRateBps / 1000).toFixed(2)} kbps)`,
                },
                {
                  label: 'SQNR (Loading-Adjusted Sinusoid Theory vs Measured)',
                  theoretical: `${pcmResult.theoreticalLoadingAdjustedSqnrDb.toFixed(2)} dB (Full-scale: ${pcmResult.theoreticalFullScaleSinusoidSqnrDb.toFixed(2)} dB)`,
                  measured: `${pcmResult.measuredSqnrDb.toFixed(2)} dB`,
                },
                {
                  label: 'Quantization RMSE / Clipped Samples',
                  measured: `${pcmResult.rmse.toFixed(5)} V / ${pcmResult.clippedCount} clipped`,
                },
              ]}
            />

            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <h3 className="text-sm font-semibold text-slate-900 mb-2">
                PCM Encoder Codeword Table (First 12 Samples)
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 text-left">
                      <th className="py-1.5 pr-3 font-medium">n</th>
                      <th className="py-1.5 px-3 font-medium text-right">Time (ms)</th>
                      <th className="py-1.5 px-3 font-medium text-right">x[n] (V)</th>
                      <th className="py-1.5 px-3 font-medium text-right">x_q[n] (V)</th>
                      <th className="py-1.5 px-3 font-medium text-right">Error (V)</th>
                      <th className="py-1.5 px-3 font-medium text-right">Level</th>
                      <th className="py-1.5 pl-3 font-medium text-right">Binary PCM</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {pcmResult.codewords.slice(0, 12).map((row) => (
                      <tr key={row.sampleIndex} className={row.clipped ? 'bg-amber-50/70' : ''}>
                        <td className="py-1.5 pr-3 text-slate-600">{row.sampleIndex}</td>
                        <td className="py-1.5 px-3 text-right">{(row.timeSec * 1000).toFixed(2)}</td>
                        <td className="py-1.5 px-3 text-right">{row.inputVolts.toFixed(4)}</td>
                        <td className="py-1.5 px-3 text-right font-semibold text-sky-700">
                          {row.quantizedVolts.toFixed(4)}
                        </td>
                        <td className="py-1.5 px-3 text-right text-slate-600">
                          {row.errorVolts >= 0 ? '+' : ''}
                          {row.errorVolts.toFixed(4)}
                        </td>
                        <td className="py-1.5 px-3 text-right">{row.levelIndex}</td>
                        <td className="py-1.5 pl-3 text-right font-semibold text-slate-900">
                          {row.binaryCode}
                          {row.clipped ? ' (CLIP)' : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
          </div>
        </>
      )}

      {/* TAB 3: DPCM & ADPCM */}
      {activeTab === 'dpcm' && (
        <>
          <BlockDiagramCard
            title="Closed-Loop DPCM & Jayant Adaptive ADPCM Architecture"
            subtitle="Subtracts predicted value x̂[n] = α·x̃[n−1] before quantization so fewer bits encode smaller residuals d[n]"
            rightBadge={(() => {
              const pcm = dpcmResult.comparison.summaries.find((s) => s.scheme === 'PCM');
              const dpcm = dpcmResult.comparison.summaries.find((s) => s.scheme === 'DPCM');
              const adpcm = dpcmResult.comparison.summaries.find((s) => s.scheme === 'ADPCM');
              return `PCM ${(pcm?.snrDb ?? 0).toFixed(1)} dB vs DPCM ${(dpcm?.snrDb ?? 0).toFixed(1)} dB vs ADPCM ${(adpcm?.snrDb ?? 0).toFixed(1)} dB`;
            })()}
            defaultSelectedId="dp_pred"
            nodes={[
              {
                id: 'dp_in',
                title: 'Sampled x[n]',
                metric: `f_s = ${dpcmResult.source.samplingRate} Hz`,
                subtext: `${dpcmBits} bits/sample`,
                formula: `Correlated Input`,
                glyph: 'sampler',
                tone: 'slate',
                arrowLabel: 'x[n]',
                arrowSubLabel: `${dpcmBits} b/smp`,
                detailTitle: '1. Correlated Discrete Input x[n]',
                detailText: `Oversampled at ${dpcmResult.source.samplingRate} Hz so consecutive samples exhibit high correlation.`,
              },
              {
                id: 'dp_sum',
                title: 'Diff Summer',
                kind: 'comparator',
                metric: 'd[n] = x − x̂',
                formula: 'd[n] = x[n] − α·x̃[n−1]',
                tone: 'sky',
                arrowLabel: 'd[n]',
                arrowSubLabel: 'residual',
                detailTitle: '2. Prediction Residual Subtractor',
                detailText: `Computes prediction error d[n] = x[n] − x̂[n], reducing amplitude dynamic range compared to raw x[n].`,
              },
              {
                id: 'dp_q',
                title: 'Quantizer (Δ)',
                metric: `L = ${Math.pow(2, dpcmBits)} (${dpcmBits}-bit)`,
                subtext: 'DPCM / Jayant ADPCM',
                formula: 'Δ[n+1] = M(|c|)·Δ[n]',
                glyph: 'quantizer',
                tone: 'violet',
                arrowLabel: 'd_q[n]',
                arrowSubLabel: 'coded err',
                detailTitle: '3. Fixed (DPCM) or Adaptive (Jayant ADPCM) Quantizer',
                detailText: `DPCM uses fixed step Δ; Jayant ADPCM scales Δ[n] backward using multipliers (<1 on inner levels, >1 on outer levels) after every sample.`,
              },
              {
                id: 'dp_rec',
                title: 'Rx Decoder',
                metric: `ADPCM ${(dpcmResult.comparison.summaries.find((s) => s.scheme === 'ADPCM')?.snrDb ?? 0).toFixed(1)} dB`,
                subtext: `DPCM ${(dpcmResult.comparison.summaries.find((s) => s.scheme === 'DPCM')?.snrDb ?? 0).toFixed(1)} dB`,
                formula: 'x̃[n] = x̂[n] + d_q[n]',
                glyph: 'integ',
                tone: 'emerald',
                detailTitle: '4. Receiver Accumulator & Reconstruction',
                detailText: `Receiver runs identical predictor loop x̃[n] = x̂[n] + d_q[n] to reconstruct the waveform without drift.`,
              },
            ]}
            feedbackLoops={[
              {
                id: 'dp_pred',
                fromNodeId: 'dp_q',
                toNodeId: 'dp_sum',
                title: 'Local Decoder + Predictor',
                metric: `x̂[n] = ${predictorCoeff.toFixed(2)}·x̃[n−1]`,
                formula: 'x̃[n] = x̂[n] + d_q[n]',
                tone: 'violet',
                detailTitle: 'Closed-Loop Local Predictor Feedback',
                detailText: `Adds quantized residual d_q[n] back to x̂[n] and multiplies delayed x̃[n−1] by α = ${predictorCoeff.toFixed(2)} so encoder and decoder stay synchronized.`,
              },
            ]}
          />

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          <div className="xl:col-span-4 space-y-4 bg-white border border-slate-200 rounded-lg p-4">
            <SliderControl
              label="Differential Bit Depth (n)"
              value={dpcmBits}
              min={2}
              max={5}
              step={1}
              unit="bits"
              onChange={setDpcmBits}
              hint={`Equal bit-rate comparison across PCM, DPCM, and ADPCM (${dpcmBits * dpcmResult.source.samplingRate} bps)`}
            />
            <SliderControl
              label="Predictor Coefficient (α)"
              value={predictorCoeff}
              min={0}
              max={0.99}
              step={0.01}
              unit=""
              onChange={setPredictorCoeff}
              hint="First-order predictor x̂[n] = α · x̃[n-1]"
            />
            <SliderControl
              label="DPCM Residual Range Scale"
              value={dpcmRangeFactor}
              min={0.15}
              max={1.2}
              step={0.05}
              unit="×V_ref"
              onChange={setDpcmRangeFactor}
            />

            <div className="pt-3 border-t border-slate-200 space-y-3">
              <SliderControl
                label="Message Amplitude (A_m)"
                value={amplitude}
                min={0.3}
                max={3.0}
                step={0.1}
                unit="V"
                onChange={setAmplitude}
              />
              <SliderControl
                label="Message Frequency (f_m)"
                value={freqHz}
                min={25}
                max={300}
                step={5}
                unit="Hz"
                onChange={setFreqHz}
              />
            </div>

            <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed">
              <strong>Documented Adaptive Algorithm:</strong>{' '}
              {dpcmResult.comparison.algorithmNote}
            </div>
          </div>

          <div className="xl:col-span-8 space-y-4">
            <SignalPlot
              title="PCM vs DPCM vs ADPCM Waveform Reconstruction (Same Bit Rate)"
              subtitle={`${dpcmBits} bits/sample · f_s = ${dpcmResult.source.samplingRate} Hz · Predictor α = ${predictorCoeff.toFixed(2)}`}
              description="Compares uniform PCM against closed-loop DPCM and Jayant backward-adaptive ADPCM at the exact same bit rate. When consecutive samples are correlated, predicting x̂[n] reduces residual dynamic range and yields higher SNR."
              xLabel="Time (s)"
              yLabel="Amplitude (V)"
              height={260}
              traces={[
                {
                  id: 'src',
                  label: 'Original Sampled Signal',
                  x: dpcmResult.source.time,
                  y: dpcmResult.source.samples,
                  color: '#0F172A',
                  lineWidth: 2,
                },
                {
                  id: 'pcm',
                  label: `Uniform PCM (${dpcmBits}-bit)`,
                  x: dpcmResult.comparison.pcmSignal.time,
                  y: dpcmResult.comparison.pcmSignal.samples,
                  color: '#94A3B8',
                  dashed: true,
                  lineWidth: 1.5,
                },
                {
                  id: 'dpcm',
                  label: `DPCM (${dpcmBits}-bit)`,
                  x: dpcmResult.comparison.dpcmSignal.time,
                  y: dpcmResult.comparison.dpcmSignal.samples,
                  color: '#D97706',
                  lineWidth: 1.6,
                },
                {
                  id: 'adpcm',
                  label: `ADPCM (${dpcmBits}-bit)`,
                  x: dpcmResult.comparison.adpcmSignal.time,
                  y: dpcmResult.comparison.adpcmSignal.samples,
                  color: '#0284C7',
                  lineWidth: 1.8,
                },
              ]}
            />

            <SignalPlot
              title="ADPCM Adaptive Step Size Δ[n] & Prediction Errors"
              subtitle="Demonstrates real-time Jayant step expansion on fast slopes and contraction on flatter regions"
              description="Shows the backward-adapted quantizer step size Δ[n] alongside the reconstruction errors of DPCM and ADPCM."
              xLabel="Time (s)"
              yLabel="Amplitude / Step (V)"
              height={220}
              traces={[
                {
                  id: 'step',
                  label: 'ADPCM Step Size Δ[n]',
                  x: dpcmResult.comparison.adpcmStepSizeSignal.time,
                  y: dpcmResult.comparison.adpcmStepSizeSignal.samples,
                  color: '#059669',
                  lineWidth: 2,
                },
                {
                  id: 'dpcm_e',
                  label: 'DPCM Error',
                  x: dpcmResult.comparison.dpcmErrorSignal.time,
                  y: dpcmResult.comparison.dpcmErrorSignal.samples,
                  color: '#D97706',
                  lineWidth: 1.2,
                },
                {
                  id: 'adpcm_e',
                  label: 'ADPCM Error',
                  x: dpcmResult.comparison.adpcmErrorSignal.time,
                  y: dpcmResult.comparison.adpcmErrorSignal.samples,
                  color: '#0284C7',
                  lineWidth: 1.3,
                },
              ]}
            />

            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <h3 className="text-sm font-semibold text-slate-900 mb-3">
                PCM vs DPCM vs ADPCM Quantitative Comparison
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 text-left">
                      <th className="py-1.5 pr-3 font-medium">Coding Scheme</th>
                      <th className="py-1.5 px-3 font-medium text-right">Bits / Sample</th>
                      <th className="py-1.5 px-3 font-medium text-right">Bit Rate (bps)</th>
                      <th className="py-1.5 px-3 font-medium text-right">MSE (V²)</th>
                      <th className="py-1.5 px-3 font-medium text-right">RMSE (V)</th>
                      <th className="py-1.5 pl-3 font-medium text-right">Measured SNR (dB)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {dpcmResult.comparison.summaries.map((s) => (
                      <tr key={s.scheme}>
                        <td className="py-2 pr-3 font-sans font-semibold text-slate-900">
                          {s.scheme}
                        </td>
                        <td className="py-2 px-3 text-right">{s.bitDepth}</td>
                        <td className="py-2 px-3 text-right">{s.bitRateBps.toLocaleString()}</td>
                        <td className="py-2 px-3 text-right">{s.mse.toExponential(3)}</td>
                        <td className="py-2 px-3 text-right">{s.rmse.toFixed(4)}</td>
                        <td className="py-2 pl-3 text-right font-semibold text-sky-700">
                          {s.snrDb.toFixed(2)} dB
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
          </div>
        </>
      )}

      {/* TAB 4: DELTA MODULATION */}
      {activeTab === 'delta_mod' && (
        <>
          <BlockDiagramCard
            title="1-Bit Delta Modulation (DM) Closed-Loop Tracker"
            subtitle="Quantizes error sign ±1 bit at oversampled f_s; requires Δ·f_s ≥ 2π·f_m·A_m to avoid slope overload"
            rightBadge={`Regime: ${dmResult.regime.replace('_', ' ')} · Max Slope = ${dmResult.maxDmSlopeVPerS.toFixed(0)} vs ${dmResult.maxSignalSlopeVPerS.toFixed(0)} V/s`}
            defaultSelectedId="dm_acc"
            nodes={[
              {
                id: 'dm_in',
                title: 'Analog x(t)',
                metric: `${dmFreq} Hz (${dmAmp.toFixed(1)} V)`,
                subtext: dmWaveform.replace('_', ' '),
                formula: `|x'|_max = ${dmResult.maxSignalSlopeVPerS.toFixed(0)} V/s`,
                glyph: 'wave',
                tone: 'slate',
                arrowLabel: 'x[n]',
                arrowSubLabel: `${dmFs} Hz`,
                detailTitle: '1. Input Signal & Derivative Load',
                detailText: `Maximum signal slope is 2π·f_m·A_m = ${dmResult.maxSignalSlopeVPerS.toFixed(1)} V/s.`,
              },
              {
                id: 'dm_cmp',
                title: 'Error Comp.',
                kind: 'comparator',
                metric: 'x[n] − x̂[n]',
                formula: 'e[n] = x(nTs) − x̂[n−1]',
                tone: 'sky',
                arrowLabel: 'e[n]',
                arrowSubLabel: 'error',
                detailTitle: '2. Comparator Subtractor',
                detailText: `Compares current sample x[n] against previous staircase approximation x̂[n−1].`,
              },
              {
                id: 'dm_q',
                title: '1-Bit Quantizer',
                metric: `R_b = ${dmFs} bps`,
                subtext: 'sgn(e[n]) ∈ {−1,+1}',
                formula: 'Δ·f_s ≥ 2π·fm·Am',
                glyph: 'quantizer',
                tone: dmResult.regime === 'SLOPE_OVERLOAD' ? 'amber' : 'violet',
                arrowLabel: 'b[n]',
                arrowSubLabel: '1-bit',
                detailTitle: '3. 1-Bit Polarity Decision',
                detailText: `Outputs single bit +1 if x[n] ≥ x̂[n−1] else −1 at oversampling rate ${dmFs} Hz.`,
              },
              {
                id: 'dm_rx',
                title: 'Rx Integrator + LPF',
                metric: `SNR ${dmResult.filteredSqnrDb.toFixed(2)} dB`,
                subtext: `Δ_opt = ${dmResult.optimalStepSizeV.toFixed(3)} V`,
                formula: 'x̂[n] = x̂[n−1] + Δ·b[n]',
                glyph: 'integ',
                tone: 'emerald',
                detailTitle: '4. Receiver Staircase Integrator & LPF',
                detailText: `Accumulates ±Δ steps and smooths staircase edges with a lowpass filter to recover m̂(t).`,
              },
            ]}
            feedbackLoops={[
              {
                id: 'dm_acc',
                fromNodeId: 'dm_q',
                toNodeId: 'dm_cmp',
                title: 'Step Δ + Delay z⁻¹',
                metric: `Δ = ${dmStep.toFixed(2)} V (Δ·f_s = ${dmResult.maxDmSlopeVPerS.toFixed(0)} V/s)`,
                formula: 'x̂[n] = x̂[n−1] ± Δ',
                tone: dmResult.regime === 'SLOPE_OVERLOAD' ? 'amber' : 'sky',
                detailTitle: 'Feedback Step Gain & Accumulator',
                detailText: `Updates staircase prediction x̂[n] = x̂[n−1] ± ${dmStep.toFixed(2)} V. Optimal balanced step size is ~${dmResult.optimalStepSizeV.toFixed(3)} V.`,
              },
            ]}
          />

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          <div className="xl:col-span-4 space-y-4 bg-white border border-slate-200 rounded-lg p-4">
            <SelectControl
              label="Modulating Signal Type"
              value={dmWaveform}
              onChange={setDmWaveform}
              options={WAVEFORM_OPTIONS}
            />
            {dmWaveform === 'rectangular_pulse' && (
              <SliderControl
                label="Message Pulse Duty Cycle"
                value={Math.round(dmDutyCycle * 100)}
                min={10}
                max={90}
                step={5}
                unit="%"
                onChange={(v) => setDmDutyCycle(v / 100)}
              />
            )}
            <SliderControl
              label="DM Sampling Rate (f_s)"
              value={dmFs}
              min={500}
              max={8000}
              step={100}
              unit="Hz"
              onChange={setDmFs}
            />
            <SliderControl
              label="Step Size (Δ)"
              value={dmStep}
              min={0.02}
              max={1.0}
              step={0.02}
              unit="V"
              onChange={setDmStep}
              hint={`Optimal no-overload Δ ≈ 2π·f_m·A_m / f_s = ${dmResult.optimalStepSizeV.toFixed(3)} V`}
            />
            <SliderControl
              label="Message Frequency (f_m)"
              value={dmFreq}
              min={40}
              max={400}
              step={10}
              unit="Hz"
              onChange={setDmFreq}
            />
            <SliderControl
              label="Message Amplitude (A_m)"
              value={dmAmp}
              min={0.2}
              max={3.0}
              step={0.1}
              unit="V"
              onChange={setDmAmp}
            />

            <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed space-y-1.5">
              <div className="font-semibold text-slate-900">Slope Overload vs Granular Noise</div>
              <p>
                Delta modulation tracks at maximum slope{' '}
                <span className="font-mono">Δ·f_s = {dmResult.maxDmSlopeVPerS.toFixed(1)} V/s</span>
                . If this falls below peak signal slope{' '}
                <span className="font-mono">
                  2π·f_m·A_m = {dmResult.maxSignalSlopeVPerS.toFixed(1)} V/s
                </span>
                , <strong>slope overload</strong> occurs; if Δ is overly large,{' '}
                <strong>granular noise</strong> dominates.
              </p>
            </div>
          </div>

          <div className="xl:col-span-8 space-y-4">
            {dmResult.regime === 'SLOPE_OVERLOAD' && (
              <ValidationBanner
                messages={[
                  {
                    severity: 'warning',
                    code: 'DM_SLOPE_OVERLOAD',
                    message: `Slope Overload active: Δ·f_s (${dmResult.maxDmSlopeVPerS.toFixed(1)} V/s) < 2π·f_m·A_m (${dmResult.maxSignalSlopeVPerS.toFixed(1)} V/s). Increase Δ ≥ ${dmResult.optimalStepSizeV.toFixed(3)} V or raise f_s.`,
                  },
                ]}
              />
            )}
            {dmResult.regime === 'GRANULAR_DOMINANT' && (
              <ValidationBanner
                messages={[
                  {
                    severity: 'info',
                    code: 'DM_GRANULAR',
                    message: `Granular noise dominant: Δ is significantly above the slope-overload minimum (${dmResult.optimalStepSizeV.toFixed(3)} V), producing large staircase hunting oscillations.`,
                  },
                ]}
              />
            )}

            <SignalPlot
              title="Delta Modulation: Input vs 1-Bit Staircase & LPF Output"
              subtitle={`Δ = ${dmStep.toFixed(2)} V · f_s = ${dmFs} Hz · Filtered SQNR = ${dmResult.filteredSqnrDb.toFixed(2)} dB`}
              description="Overlays the continuous input sinusoid (black), 1-bit DM staircase approximation (amber), and low-pass filtered reconstruction (blue). Observe lag during slope overload or sawtooth hunting during granular noise."
              xLabel="Time (s)"
              yLabel="Amplitude (V)"
              height={260}
              traces={[
                {
                  id: 'dm_in',
                  label: 'Input Signal x(t)',
                  x: dmResult.inputSignal.time,
                  y: dmResult.inputSignal.samples,
                  color: '#0F172A',
                  lineWidth: 2,
                },
                {
                  id: 'dm_stair',
                  label: 'DM Staircase x̂[n]',
                  x: dmResult.staircaseSignal.time,
                  y: dmResult.staircaseSignal.samples,
                  color: '#D97706',
                  lineWidth: 1.5,
                },
                {
                  id: 'dm_filt',
                  label: 'LPF Recovered Output',
                  x: dmResult.filteredRecoveredSignal.time,
                  y: dmResult.filteredRecoveredSignal.samples,
                  color: '#0284C7',
                  dashed: true,
                  lineWidth: 1.8,
                },
              ]}
            />

            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
              <div className="text-xs font-semibold text-slate-900">
                1-Bit Delta Modulator Output Stream (First 64 Bits · {dmResult.bitRateBps} bps)
              </div>
              <div className="font-mono text-xs tracking-wider text-sky-800 bg-slate-50 border border-slate-200 rounded p-2.5 break-all">
                {dmResult.bitStream.slice(0, 64).join('')}
              </div>
            </div>

            <MeasurementsPanel
              title="Delta Modulation Operating Metrics"
              rows={[
                {
                  label: 'Peak Signal Slope (2π·f_m·A_m)',
                  measured: `${dmResult.maxSignalSlopeVPerS.toFixed(1)} V/s`,
                },
                {
                  label: 'DM Tracking Capacity (Δ · f_s)',
                  measured: `${dmResult.maxDmSlopeVPerS.toFixed(1)} V/s`,
                },
                {
                  label: 'Operating Regime',
                  measured:
                    dmResult.regime === 'SLOPE_OVERLOAD'
                      ? 'Slope Overload Distortion'
                      : dmResult.regime === 'GRANULAR_DOMINANT'
                        ? 'Granular Noise Dominant'
                        : 'Balanced Tracking',
                },
                {
                  label: 'Staircase RMSE / LPF-Filtered RMSE',
                  measured: `${dmResult.staircaseRmse.toFixed(4)} V / ${dmResult.filteredRmse.toFixed(4)} V`,
                },
                {
                  label: 'LPF Recovered SQNR (1-bit DM)',
                  measured: `${dmResult.filteredSqnrDb.toFixed(2)} dB`,
                },
              ]}
            />
          </div>
          </div>
        </>
      )}
    </div>
  );
};
