import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Check, Download, GitCompare, RotateCcw } from 'lucide-react';
import {
  generateMessageByKind,
  runDemodulationComparison,
  runGenerationComparison,
} from '../channel/endToEnd';
import { AudioPlayerBar } from '../components/AudioPlayerBar';
import { BlockDiagramCard } from '../components/BlockDiagramCard';
import { SelectControl, SliderControl, ValidationBanner } from '../components/ControlDeck';
import { MeasurementsPanel } from '../components/MeasurementsPanel';
import {
  ModulatingSourceDeck,
  type MessageSourceKind,
} from '../components/ModulatingSourceDeck';
import { SignalPlot } from '../components/SignalPlot';
import { computeSingleSidedSpectrum, lowPassFilterZeroPhase } from '../dsp/fft';
import { computeAnalyticSignal } from '../dsp/hilbert';
import { compareSignals } from '../dsp/measurements';
import {
  validateAndDecodeAudioFile,
  type DecodedAudioClip,
} from '../media/audioPipeline';
import { extractActiveAudioWindowForRf } from '../media/audioSnippet';
import { demodulateByMethod } from '../modulation/demodulators';
import { computeBesselSpectrumTable, modulateFmSignal } from '../modulation/fm';
import {
  DEMODULATOR_CATALOG,
  GENERATION_METHOD_CATALOG,
  getCompatibleDemodulators,
  getGenerationMethodsForMod,
} from '../modulation/registry';
import type {
  DemodulatorKind,
  ModulationGenerationMethod,
  WaveformKind,
} from '../types/signal';
import {
  exportExperimentJson,
  exportSignalsToCsv,
  exportSpectrumToCsv,
  validateSamplingParameters,
} from '../utils/validation';
import type { SystemSimPreset } from './SystemSimPage';

export interface FmLabPreset {
  waveform?: WaveformKind;
  dutyCycle?: number;
  generationMethod?: ModulationGenerationMethod;
  armstrongMultiplierN?: number;
  demodulatorType?: DemodulatorKind;
  carrierAmplitude?: number;
  carrierFrequency?: number;
  messageFrequency?: number;
  frequencyDeviationHz?: number;
  samplingRate?: number;
  duration?: number;
}

const TRACE_COLORS = ['#0284C7', '#D97706', '#059669', '#7C3AED'];

export const FmLabPage: React.FC<{
  preset?: FmLabPreset | null;
  onUseInSystemSim?: (preset: SystemSimPreset) => void;
}> = ({ preset, onUseInSystemSim }) => {
  const [labView, setLabView] = useState<'single' | 'compare'>('single');
  const [compareFocus, setCompareFocus] = useState<'generation' | 'demodulation'>('generation');

  const [generationMethod, setGenerationMethod] =
    useState<ModulationGenerationMethod>('direct_vco');
  const [armstrongMultiplierN, setArmstrongMultiplierN] = useState(8);
  const [demodulatorType, setDemodulatorType] = useState<DemodulatorKind>('fm_analytic_diff');
  const [freqOffsetHz, setFreqOffsetHz] = useState(0);
  const [pllLoopBwHz, setPllLoopBwHz] = useState(260);

  const [sourceKind, setSourceKind] = useState<MessageSourceKind>('waveform');
  const [waveform, setWaveform] = useState<WaveformKind>('cosine');
  const [dutyCycle, setDutyCycle] = useState(0.3);
  const [audioClip, setAudioClip] = useState<DecodedAudioClip | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);

  const [carrierAmplitude, setCarrierAmplitude] = useState(1.0);
  const [carrierFrequency, setCarrierFrequency] = useState(1500);
  const [messageFrequency, setMessageFrequency] = useState(100);
  const [frequencyDeviationHz, setFrequencyDeviationHz] = useState(300);
  const [samplingRate, setSamplingRate] = useState(20000);
  const [duration, setDuration] = useState(0.1);

  const [compareNoiseEnabled, setCompareNoiseEnabled] = useState(false);
  const [compareSnrDb, setCompareSnrDb] = useState(16);

  useEffect(() => {
    if (!preset) return;
    if (preset.waveform) {
      setWaveform(preset.waveform);
      setSourceKind('waveform');
    }
    if (preset.dutyCycle !== undefined) setDutyCycle(preset.dutyCycle);
    if (preset.generationMethod) setGenerationMethod(preset.generationMethod);
    if (preset.armstrongMultiplierN !== undefined)
      setArmstrongMultiplierN(preset.armstrongMultiplierN);
    if (preset.demodulatorType) setDemodulatorType(preset.demodulatorType);
    if (preset.carrierAmplitude !== undefined) setCarrierAmplitude(preset.carrierAmplitude);
    if (preset.carrierFrequency !== undefined) setCarrierFrequency(preset.carrierFrequency);
    if (preset.messageFrequency !== undefined) setMessageFrequency(preset.messageFrequency);
    if (preset.frequencyDeviationHz !== undefined)
      setFrequencyDeviationHz(preset.frequencyDeviationHz);
    if (preset.samplingRate !== undefined) setSamplingRate(preset.samplingRate);
    if (preset.duration !== undefined) setDuration(preset.duration);
  }, [preset]);

  const availableGenMethods = useMemo(() => getGenerationMethodsForMod('fm'), []);
  const availableDemodulators = useMemo(() => getCompatibleDemodulators('fm'), []);

  const handleAudioFile = async (file: File | undefined) => {
    if (!file) return;
    setAudioError(null);
    try {
      const decoded = await validateAndDecodeAudioFile(file);
      setAudioClip(decoded);
      setSourceKind('audio');
      if (carrierFrequency < 2500) setCarrierFrequency(3400);
      if (samplingRate < 24000) setSamplingRate(24000);
    } catch (err) {
      setAudioError((err as Error).message || 'Could not decode audio file.');
    }
  };

  const handleReset = () => {
    setLabView('single');
    setCompareFocus('generation');
    setSourceKind('waveform');
    setWaveform('cosine');
    setDutyCycle(0.3);
    setAudioClip(null);
    setAudioError(null);
    setGenerationMethod('direct_vco');
    setArmstrongMultiplierN(8);
    setDemodulatorType('fm_analytic_diff');
    setFreqOffsetHz(0);
    setPllLoopBwHz(260);
    setCarrierAmplitude(1.0);
    setCarrierFrequency(1500);
    setMessageFrequency(100);
    setFrequencyDeviationHz(300);
    setSamplingRate(20000);
    setDuration(0.1);
    setCompareNoiseEnabled(false);
    setCompareSnrDb(16);
  };

  const handleSendToEndToEnd = (
    overrideGen?: ModulationGenerationMethod,
    overrideDemod?: DemodulatorKind
  ) => {
    onUseInSystemSim?.({
      waveform: sourceKind === 'waveform' ? waveform : 'sinusoid',
      dutyCycle,
      carrierAmplitude,
      carrierFrequency,
      messageFrequency,
      modulationType: 'fm',
      generationMethod: overrideGen ?? generationMethod,
      armstrongMultiplierN,
      demodulatorType: overrideDemod ?? demodulatorType,
      fmFrequencyDeviationHz: frequencyDeviationHz,
      freqOffsetHz,
      pllLoopBwHz,
      samplingRate,
      duration,
    });
  };

  const audioMessageWindow = useMemo(() => {
    if (sourceKind !== 'audio' || !audioClip) return null;
    const raw = extractActiveAudioWindowForRf(audioClip, samplingRate, duration);
    const safeBw = Math.min(1200, Math.max(250, carrierFrequency * 0.35));
    const bandlimited = lowPassFilterZeroPhase(raw.samples, samplingRate, safeBw, 150);
    let peak = 0;
    for (let i = 0; i < bandlimited.length; i++) {
      const a = Math.abs(bandlimited[i]);
      if (a > peak) peak = a;
    }
    const gain = peak > 1e-9 ? 1 / peak : 1;
    return {
      signal: {
        ...raw,
        samples: bandlimited.map((v) => v * gain),
        label: `Audio (${audioClip.fileName})`,
      },
      bandwidthHz: safeBw,
    };
  }, [sourceKind, audioClip, samplingRate, duration, carrierFrequency]);

  const isSingleTone = sourceKind === 'waveform' && (waveform === 'sinusoid' || waveform === 'cosine');
  const effectiveMsgBw =
    sourceKind === 'audio' && audioMessageWindow
      ? audioMessageWindow.bandwidthHz
      : isSingleTone
        ? messageFrequency
        : Math.min(carrierFrequency * 0.42, messageFrequency * 3);

  const beta = effectiveMsgBw > 0 ? frequencyDeviationHz / effectiveMsgBw : 0;

  const validationIssues = useMemo(() => {
    const issues = validateSamplingParameters({
      signalFreqHz:
        sourceKind === 'audio' && audioMessageWindow ? audioMessageWindow.bandwidthHz : messageFrequency,
      carrierFreqHz: carrierFrequency,
      samplingRateHz: samplingRate,
      durationSec: duration,
    });
    const carson = 2 * (frequencyDeviationHz + effectiveMsgBw);
    if (carrierFrequency + carson / 2 >= samplingRate / 2) {
      issues.push({
        severity: 'warning',
        code: 'FM_SIDEBAND_ALIASING',
        message: `Upper Carson sidebands (${(carrierFrequency + carson / 2).toFixed(0)} Hz) approach or exceed Nyquist (${samplingRate / 2} Hz). Increase fs or lower Δf.`,
      });
    }
    return issues;
  }, [sourceKind, audioMessageWindow, messageFrequency, effectiveMsgBw, carrierFrequency, frequencyDeviationHz, samplingRate, duration]);

  const hasFatal = validationIssues.some((v) => v.severity === 'error');

  const result = useMemo(() => {
    if (labView !== 'single' || hasFatal) return null;
    if (sourceKind === 'audio' && !audioMessageWindow) return null;
    try {
      const message =
        sourceKind === 'audio' && audioMessageWindow
          ? audioMessageWindow.signal
          : generateMessageByKind({
              waveform,
              amplitude: 1.0,
              frequency: messageFrequency,
              dutyCycle,
              samplingRate,
              duration,
            });
      const numSamples = message.samples.length;
      const carsonBandwidthHz = 2 * (frequencyDeviationHz + effectiveMsgBw);

      const { carrier, modulated, instantaneousFrequency } = modulateFmSignal({
        carrierAmplitude,
        carrierFrequency,
        frequencyDeviationHz,
        message,
        generationMethod,
        armstrongMultiplierN,
      });

      const { demodulated } = demodulateByMethod({
        received: modulated,
        modulationType: 'fm',
        demodulatorType,
        carrierFrequency,
        carrierAmplitude,
        amModulationIndex: 0.8,
        fmFrequencyDeviationHz: frequencyDeviationHz,
        pmPhaseDeviationRad: 2.0,
        messageBandwidthHz: effectiveMsgBw,
        targetMessagePeak: 1.0,
        carsonBandwidthHz,
        freqOffsetHz,
        pllLoopBwHz,
        enforceCompatibility: true,
      });

      const analyticMod = computeAnalyticSignal(modulated);
      const margin = Math.max(2, Math.floor(numSamples * 0.05));
      let envMax = -Infinity;
      let envMin = Infinity;
      let maxFreqDevMeasured = 0;

      for (let i = margin; i < numSamples - margin; i++) {
        const envVal = analyticMod.envelope.samples[i];
        if (envVal > envMax) envMax = envVal;
        if (envVal < envMin) envMin = envVal;
        const dev = Math.abs(instantaneousFrequency.samples[i] - carrierFrequency);
        if (dev > maxFreqDevMeasured) maxFreqDevMeasured = dev;
      }

      const cmp = compareSignals(
        { ...message, samples: message.samples.slice(margin, numSamples - margin) },
        { ...demodulated, samples: demodulated.samples.slice(margin, numSamples - margin) }
      );

      const toneBeta = messageFrequency > 0 ? frequencyDeviationHz / messageFrequency : 0;

      return {
        generationMethod,
        demodulatorType,
        message,
        carrier,
        modulated,
        instantaneousFrequency,
        demodulated,
        messageSpectrum: computeSingleSidedSpectrum(message),
        modulatedSpectrum: computeSingleSidedSpectrum(modulated),
        demodulatedSpectrum: computeSingleSidedSpectrum(demodulated),
        besselTable: computeBesselSpectrumTable(
          toneBeta,
          carrierAmplitude,
          carrierFrequency,
          messageFrequency
        ),
        theoretical: {
          modulationIndexBeta: beta,
          frequencyDeviationHz,
          carsonBandwidthHz,
          carrierPower: (carrierAmplitude * carrierAmplitude) / 2,
          classification: beta < 0.5 ? 'Narrowband FM (β < 0.5)' : 'Wideband FM (β ≥ 0.5)',
        },
        measured: {
          peakFreqDeviationHz: maxFreqDevMeasured,
          envelopeRippleVpp: Math.max(0, envMax - envMin),
          reconstructionCorrelation: cmp.correlation,
          reconstructionRmse: cmp.rmse,
        },
      };
    } catch {
      return null;
    }
  }, [
    labView,
    hasFatal,
    sourceKind,
    waveform,
    dutyCycle,
    audioMessageWindow,
    effectiveMsgBw,
    beta,
    carrierAmplitude,
    carrierFrequency,
    messageFrequency,
    frequencyDeviationHz,
    samplingRate,
    duration,
    generationMethod,
    armstrongMultiplierN,
    demodulatorType,
    freqOffsetHz,
    pllLoopBwHz,
  ]);

  const genComparison = useMemo(() => {
    if (labView !== 'compare' || compareFocus !== 'generation' || hasFatal) return null;
    if (sourceKind === 'audio' && !audioMessageWindow) return null;
    try {
      return runGenerationComparison({
        modulationType: 'fm',
        generationMethods: availableGenMethods.map((g) => g.id),
        demodulatorType,
        armstrongMultiplierN,
        waveform,
        messageAmplitude: 1.0,
        messageFrequency,
        dutyCycle,
        customMessage: audioMessageWindow?.signal,
        customMessageBandwidthHz: audioMessageWindow?.bandwidthHz,
        carrierAmplitude,
        carrierFrequency,
        amModulationIndex: 0.8,
        fmFrequencyDeviationHz: frequencyDeviationHz,
        attenuationDb: 0,
        snrDb: compareSnrDb,
        noiseEnabled: compareNoiseEnabled,
        seed: 101,
        samplingRate,
        duration,
      });
    } catch {
      return null;
    }
  }, [
    labView,
    compareFocus,
    hasFatal,
    sourceKind,
    waveform,
    dutyCycle,
    audioMessageWindow,
    availableGenMethods,
    demodulatorType,
    armstrongMultiplierN,
    messageFrequency,
    carrierAmplitude,
    carrierFrequency,
    frequencyDeviationHz,
    compareSnrDb,
    compareNoiseEnabled,
    samplingRate,
    duration,
  ]);

  const demodComparison = useMemo(() => {
    if (labView !== 'compare' || compareFocus !== 'demodulation' || hasFatal) return null;
    if (sourceKind === 'audio' && !audioMessageWindow) return null;
    try {
      return runDemodulationComparison({
        modulationType: 'fm',
        generationMethod,
        armstrongMultiplierN,
        demodulators: availableDemodulators.map((d) => d.id),
        waveform,
        messageAmplitude: 1.0,
        messageFrequency,
        dutyCycle,
        customMessage: audioMessageWindow?.signal,
        customMessageBandwidthHz: audioMessageWindow?.bandwidthHz,
        carrierAmplitude,
        carrierFrequency,
        amModulationIndex: 0.8,
        fmFrequencyDeviationHz: frequencyDeviationHz,
        attenuationDb: 0,
        snrDb: compareSnrDb,
        noiseEnabled: compareNoiseEnabled,
        seed: 101,
        samplingRate,
        duration,
        freqOffsetHz,
        pllLoopBwHz,
        lpfCutoffFactor: 1.0,
        agcEnabled: true,
      });
    } catch {
      return null;
    }
  }, [
    labView,
    compareFocus,
    hasFatal,
    sourceKind,
    waveform,
    dutyCycle,
    audioMessageWindow,
    generationMethod,
    armstrongMultiplierN,
    availableDemodulators,
    messageFrequency,
    carrierAmplitude,
    carrierFrequency,
    frequencyDeviationHz,
    compareSnrDb,
    compareNoiseEnabled,
    samplingRate,
    duration,
    freqOffsetHz,
    pllLoopBwHz,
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

  const activeGenMeta = GENERATION_METHOD_CATALOG[generationMethod];
  const activeDemodMeta = DEMODULATOR_CATALOG[demodulatorType];
  const showArmstrongCtrl =
    generationMethod === 'indirect_armstrong' ||
    (labView === 'compare' && compareFocus === 'generation');
  const showPllCtrl =
    demodulatorType === 'fm_pll' ||
    (labView === 'compare' && compareFocus === 'demodulation');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg px-3 sm:px-4 py-3">
        <div className="min-w-0">
          <h1 className="text-base sm:text-lg font-bold text-slate-900">Module 3: FM Modulation &amp; Demodulation</h1>
          <p className="text-xs text-slate-500">
            Select &amp; compare Direct VCO vs Armstrong ×N FM generation and Discriminator,
            Quadrature &amp; PLL detectors
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
            <button
              type="button"
              onClick={() => setLabView('single')}
              className={`px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 ${
                labView === 'single' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Single Method
            </button>
            <button
              type="button"
              onClick={() => setLabView('compare')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 ${
                labView === 'compare' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <GitCompare className="w-3.5 h-3.5" />
              Compare Methods
            </button>
          </div>

          {onUseInSystemSim && (
            <button
              type="button"
              onClick={() => handleSendToEndToEnd()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white rounded-md whitespace-nowrap shrink-0"
            >
              Use in End-to-End Link
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}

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

      {labView === 'single' && result && (
        <BlockDiagramCard
          title="FM Modulation & Demodulation Block Diagram"
          subtitle="Constant-envelope angle modulation: Direct VCO or Indirect Armstrong ×N synthesis → Discriminator / Quadrature / PLL recovery"
          rightBadge={`β = ${result.theoretical.modulationIndexBeta.toFixed(2)} · Carson BW = ${result.theoretical.carsonBandwidthHz.toFixed(0)} Hz`}
          defaultSelectedId="fm_mod"
          nodes={[
            {
              id: 'src',
              title: 'Message m(t)',
              metric: sourceKind === 'audio' ? 'Audio Clip' : `${messageFrequency} Hz`,
              subtext: sourceKind === 'audio' ? 'Baseband' : waveform.replace('_', ' '),
              formula: '∫m(τ)dτ → θ(t)',
              glyph: 'wave',
              tone: 'slate',
              arrowLabel: 'm(t)',
              arrowSubLabel: `fm=${messageFrequency}Hz`,
              detailTitle: '1. Baseband Message Source',
              detailText: `Feeds instantaneous frequency or phase integration stage at ${sourceKind === 'audio' ? 'audio baseband' : `${messageFrequency} Hz`}.`,
            },
            {
              id: 'fm_mod',
              title: generationMethod === 'indirect_armstrong' ? `NBFM + ×${armstrongMultiplierN}` : 'Direct VCO FM',
              metric: `Δf = ${frequencyDeviationHz} Hz`,
              subtext: `fc = ${carrierFrequency} Hz`,
              formula: 'Ac·cos(ωc t + 2πkf∫m)',
              glyph: 'vco',
              tone: 'sky',
              arrowLabel: 's_FM(t)',
              arrowSubLabel: `β = ${result.theoretical.modulationIndexBeta.toFixed(2)}`,
              detailTitle: `2. ${activeGenMeta.name}`,
              detailText: activeGenMeta.theorySummary,
            },
            {
              id: 'bpf',
              title: 'RF BPF + Limiter',
              metric: `B_T ≈ ${result.theoretical.carsonBandwidthHz.toFixed(0)} Hz`,
              subtext: 'Constant Env Ac',
              formula: 'B_T = 2(Δf + fm)',
              glyph: 'bpf',
              tone: 'violet',
              arrowLabel: 'IF',
              arrowSubLabel: 'Bessel Jn(β)',
              detailTitle: '3. Carson Bandpass Filter & Amplitude Limiter',
              detailText: `Passes 98%+ of Bessel sidebands within Carson’s bandwidth 2(Δf + W) = ${result.theoretical.carsonBandwidthHz.toFixed(0)} Hz while holding amplitude constant.`,
            },
            {
              id: 'fm_demod',
              title: activeDemodMeta.shortName,
              metric:
                demodulatorType === 'fm_pll'
                  ? `PLL BW ${pllLoopBwHz} Hz`
                  : freqOffsetHz !== 0
                  ? `Δf_off = ${freqOffsetHz} Hz`
                  : 'Phase Diff',
              subtext: `r = ${result.measured.reconstructionCorrelation.toFixed(3)}`,
              formula: demodulatorType === 'fm_pll' ? 'PLL VCO Track' : '(1/2πkf)·dθ/dt',
              glyph: demodulatorType === 'fm_pll' ? 'pll' : 'diff',
              tone: 'emerald',
              detailTitle: `4. ${activeDemodMeta.name}`,
              detailText: activeDemodMeta.theorySummary,
            },
          ]}
        />
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-4 space-y-4 bg-white border border-slate-200 rounded-lg p-4">
          <ModulatingSourceDeck
            sourceKind={sourceKind}
            onSourceKindChange={setSourceKind}
            waveform={waveform}
            onWaveformChange={setWaveform}
            dutyCycle={dutyCycle}
            onDutyCycleChange={setDutyCycle}
            messageFrequency={messageFrequency}
            onMessageFrequencyChange={setMessageFrequency}
            minFreq={20}
            maxFreq={400}
            stepFreq={10}
            audioClip={audioClip}
            audioError={audioError}
            audioBandHz={audioMessageWindow?.bandwidthHz}
            onAudioFileSelected={handleAudioFile}
          />

          <SelectControl
            label="Generation Method (Tx Circuit)"
            value={generationMethod}
            onChange={setGenerationMethod}
            options={availableGenMethods.map((g) => ({
              value: g.id,
              label: g.name,
            }))}
            hint={activeGenMeta.circuitTopology}
          />

          {showArmstrongCtrl && (
            <SliderControl
              label="Armstrong Frequency Multiplier (N)"
              value={armstrongMultiplierN}
              min={1}
              max={16}
              step={1}
              unit="×"
              onChange={setArmstrongMultiplierN}
              hint={`NBFM β_NB = β/N = ${(beta / armstrongMultiplierN).toFixed(3)} rad (${beta / armstrongMultiplierN <= 0.35 ? 'linear small-angle' : 'shows arctan compression'})`}
            />
          )}

          <SelectControl
            label="Demodulation Method (Rx Detector)"
            value={demodulatorType}
            onChange={setDemodulatorType}
            options={availableDemodulators.map((d) => ({
              value: d.id,
              label: d.name,
            }))}
            hint={activeDemodMeta.synchronizationNeeds}
          />

          <div className="p-2.5 rounded-md bg-slate-50 border border-slate-200 text-xs">
            <div className="font-mono text-slate-800 font-medium">
              {isSingleTone
                ? 's(t) = A_c cos[2πf_c t + β sin(2πf_m t)]'
                : 's(t) = A_c cos[2πf_c t + 2πk_f ∫ m(τ)dτ]'}
            </div>
            <div className="text-slate-500 mt-1">
              {beta < 0.5 ? 'Narrowband FM (β < 0.5)' : 'Wideband FM (β ≥ 0.5)'} · β = Δf / W ={' '}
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
            label="Modulation Index (β = Δf / W)"
            value={Number(beta.toFixed(2))}
            min={0.1}
            max={10}
            step={0.1}
            unit="rad"
            onChange={(newBeta) => setFrequencyDeviationHz(Math.round(newBeta * effectiveMsgBw))}
            hint="Adjusting β updates Δf = β · W automatically."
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

          {showPllCtrl && (
            <div className="pt-3 border-t border-slate-200 space-y-3">
              <div className="text-xs font-semibold text-slate-800">PLL Receiver Tuning</div>
              <SliderControl
                label="VCO Initial Offset (Δf_LO)"
                value={freqOffsetHz}
                min={-40}
                max={40}
                step={2}
                unit="Hz"
                onChange={setFreqOffsetHz}
              />
              <SliderControl
                label="PLL Loop Bandwidth"
                value={pllLoopBwHz}
                min={60}
                max={600}
                step={20}
                unit="Hz"
                onChange={setPllLoopBwHz}
              />
            </div>
          )}

          {labView === 'compare' && (
            <div className="pt-3 border-t border-slate-200 space-y-2.5">
              <div className="text-xs font-semibold text-slate-800">Comparison Channel</div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={compareNoiseEnabled}
                  onChange={(e) => setCompareNoiseEnabled(e.target.checked)}
                />
                Add AWGN Channel Noise for Robustness Test
              </label>
              {compareNoiseEnabled && (
                <SliderControl
                  label="Test Channel SNR"
                  value={compareSnrDb}
                  min={2}
                  max={30}
                  step={1}
                  unit="dB"
                  onChange={setCompareSnrDb}
                />
              )}
            </div>
          )}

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
            <div className="font-semibold text-slate-900">{activeGenMeta.name}</div>
            <p className="font-mono text-[11px]">{activeGenMeta.equation}</p>
            <p>{activeGenMeta.theorySummary}</p>
          </div>

          {labView === 'single' && result && (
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
                    generationMethod,
                    demodulatorType,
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
          {labView === 'single' && result && (
            <>
              <div className="bg-white border border-slate-200 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="text-slate-700">
                  <span className="font-semibold text-slate-900">Active FM Chain:</span>{' '}
                  <span className="font-medium text-sky-700">
                    {activeGenMeta.name}
                    {generationMethod === 'indirect_armstrong' ? ` (×${armstrongMultiplierN})` : ''}
                  </span>{' '}
                  → <span className="font-medium text-emerald-700">{activeDemodMeta.name}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setLabView('compare')}
                  className="text-xs font-medium text-sky-700 hover:text-sky-900 whitespace-nowrap"
                >
                  Compare FM Tx / Rx methods →
                </button>
              </div>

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
                  subtitle={`${activeGenMeta.shortName} · ${result.message.label} · Constant ${carrierAmplitude.toFixed(2)} V`}
                  description="Shows FM passband s(t) with constant peak amplitude. Information is carried solely in zero-crossing spacing."
                  xLabel="Time (s)"
                  yLabel="Amplitude (V)"
                  defaultXRange={
                    sourceKind === 'audio' ? [0, duration] : [0, Math.min(duration, 2 / messageFrequency)]
                  }
                  traces={[
                    {
                      id: 'fm',
                      label: result.modulated.label,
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
                  description={
                    generationMethod === 'indirect_armstrong'
                      ? `Shows Armstrong instantaneous frequency around fc = ${carrierFrequency} Hz including 1/(1 + φ_NB²) compression if β/N is large.`
                      : `Tracks carrier frequency swinging proportionally to m(t) within [${carrierFrequency - frequencyDeviationHz}, ${carrierFrequency + frequencyDeviationHz}] Hz.`
                  }
                  xLabel="Time (s)"
                  yLabel="Frequency (Hz)"
                  yZeroLine={false}
                  defaultXRange={
                    sourceKind === 'audio'
                      ? [0, duration]
                      : [0, Math.min(duration, 2.5 / messageFrequency)]
                  }
                  traces={[
                    {
                      id: 'fi',
                      label: 'f_i(t)',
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
                  description="Overlays the numerical FFT (black) with theoretical Bessel sideband stems Ac|Jn(β)| (red) at fc ± n·fm."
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
                  subtitle={`${activeDemodMeta.shortName} · r = ${result.measured.reconstructionCorrelation.toFixed(4)} · RMSE = ${result.measured.reconstructionRmse.toFixed(4)} V`}
                  description={activeDemodMeta.theorySummary}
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
                      label: `${activeDemodMeta.shortName} m̂(t)`,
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
                      measured: `2(${frequencyDeviationHz} + ${effectiveMsgBw.toFixed(0)}) = ${result.theoretical.carsonBandwidthHz.toFixed(0)} Hz`,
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

                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <h3 className="text-sm font-semibold text-slate-900 mb-1">
                    Bessel-Spectrum Explorer{!isSingleTone ? ' (Single-Tone Reference)' : ''}: J_n(β ={' '}
                    {(messageFrequency > 0 ? frequencyDeviationHz / messageFrequency : 0).toFixed(2)})
                  </h3>
                  <p className="text-[11px] text-slate-500 mb-2.5">
                    {isSingleTone
                      ? `Analytical infinite-signal line amplitudes A_c|J_n(β)| vs finite-observation FFT bins (Δf = 1/T_obs = ${(1 / duration).toFixed(1)} Hz).`
                      : `Reference Bessel lines shown for a pure tone at f_m = ${messageFrequency} Hz; complex/harmonic waveforms spread energy across sums and differences of harmonics.`}
                  </p>
                  <div className="max-h-[260px] overflow-auto">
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

          {labView === 'compare' && (
            <>
              <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-700">
                  <span className="font-semibold text-slate-900">FM Method Comparison:</span>{' '}
                  {compareFocus === 'generation'
                    ? `Comparing Direct VCO vs Indirect Armstrong (×${armstrongMultiplierN}) on identical Δf = ${frequencyDeviationHz} Hz.`
                    : `Comparing all ${availableDemodulators.length} FM detectors on the identical received signal from ${activeGenMeta.shortName}.`}
                </div>
                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
                  <button
                    type="button"
                    onClick={() => setCompareFocus('generation')}
                    className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap ${
                      compareFocus === 'generation'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    Compare Generation ({availableGenMethods.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setCompareFocus('demodulation')}
                    className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap ${
                      compareFocus === 'demodulation'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    Compare Demodulation ({availableDemodulators.length})
                  </button>
                </div>
              </div>

              {compareFocus === 'generation' && genComparison && (
                <>
                  <AudioPlayerBar
                    signals={[
                      { id: 'orig', label: 'Original m(t)', signal: genComparison.message },
                      ...genComparison.entries.map((e) => ({
                        id: e.generationMethod,
                        label: `${GENERATION_METHOD_CATALOG[e.generationMethod].shortName} Recovered`,
                        signal: e.result.recovered,
                      })),
                    ]}
                  />

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <SignalPlot
                      title="Tx Spectra: Direct VCO vs Armstrong ×N"
                      subtitle={`β = ${beta.toFixed(2)} · β_NB = ${(beta / armstrongMultiplierN).toFixed(3)} rad`}
                      description="Compares sideband distribution between direct frequency modulation and Armstrong indirect synthesis. Lower N raises β/N and introduces odd-harmonic arctan distortion."
                      xLabel="Frequency (Hz)"
                      yLabel="Magnitude (V)"
                      defaultXRange={[
                        Math.max(0, carrierFrequency - 2 * (frequencyDeviationHz + messageFrequency)),
                        Math.min(
                          samplingRate / 2,
                          carrierFrequency + 2 * (frequencyDeviationHz + messageFrequency)
                        ),
                      ]}
                      height={235}
                      traces={genComparison.entries.map((entry, idx) => ({
                        id: `fm_gen_sp_${entry.generationMethod}`,
                        label: GENERATION_METHOD_CATALOG[entry.generationMethod].shortName,
                        x: entry.result.transmittedSpectrum.frequencies,
                        y: entry.result.transmittedSpectrum.magnitudes,
                        color: TRACE_COLORS[idx % TRACE_COLORS.length],
                        lineWidth: 1.6,
                      }))}
                    />

                    <SignalPlot
                      title="Recovered Message: Direct VCO vs Armstrong"
                      subtitle={`Demodulated via ${activeDemodMeta.shortName}`}
                      description="Try setting Multiplier N = 2 vs N = 12 with high Δf to see how small-angle approximation nonlinearity affects the recovered waveform."
                      xLabel="Time (s)"
                      yLabel="Amplitude (V)"
                      height={235}
                      traces={[
                        {
                          id: 'orig_fm_g',
                          label: 'Original m(t)',
                          x: genComparison.message.time,
                          y: genComparison.message.samples,
                          color: '#0F172A',
                          lineWidth: 2,
                        },
                        ...genComparison.entries.map((entry, idx) => ({
                          id: `fm_gen_rec_${entry.generationMethod}`,
                          label: `${GENERATION_METHOD_CATALOG[entry.generationMethod].shortName} (r=${entry.result.reconstructionCorrelation.toFixed(4)})`,
                          x: entry.result.recovered.time,
                          y: entry.result.recovered.samples,
                          color: TRACE_COLORS[idx % TRACE_COLORS.length],
                          dashed: idx % 2 === 1,
                          lineWidth: 1.7,
                        })),
                      ]}
                    />
                  </div>

                  <div className="bg-white border border-slate-200 rounded-lg p-4">
                    <h3 className="text-sm font-semibold text-slate-900 mb-3">
                      Select Your Preferred FM Generation Method
                    </h3>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500 text-left">
                            <th className="py-2 pr-3 font-medium">FM Generation Method</th>
                            <th className="py-2 px-2 font-medium text-right">Carson BW (Hz)</th>
                            <th className="py-2 px-2 font-medium text-right">Corr. r</th>
                            <th className="py-2 px-2 font-medium text-right">RMSE (V)</th>
                            <th className="py-2 pl-3 font-medium text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {genComparison.entries.map((entry, idx) => {
                            const meta = GENERATION_METHOD_CATALOG[entry.generationMethod];
                            const isSelected = generationMethod === entry.generationMethod;
                            return (
                              <tr
                                key={entry.generationMethod}
                                className={isSelected ? 'bg-sky-50/70' : ''}
                              >
                                <td className="py-2 pr-3">
                                  <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                                    <span
                                      className="w-2 h-2 rounded-xs inline-block shrink-0"
                                      style={{
                                        backgroundColor: TRACE_COLORS[idx % TRACE_COLORS.length],
                                      }}
                                    />
                                    {meta.name}
                                  </div>
                                  <div className="text-[11px] text-slate-500">{meta.tradeoffs}</div>
                                </td>
                                <td className="py-2 px-2 text-right font-mono tabular-nums">
                                  {entry.result.bandwidthEstimateHz.toFixed(0)}
                                </td>
                                <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold text-slate-900">
                                  {entry.result.reconstructionCorrelation.toFixed(4)}
                                </td>
                                <td className="py-2 px-2 text-right font-mono tabular-nums">
                                  {entry.result.reconstructionRmse.toFixed(4)}
                                </td>
                                <td className="py-2 pl-3 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setGenerationMethod(entry.generationMethod);
                                        setLabView('single');
                                      }}
                                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium border ${
                                        isSelected
                                          ? 'bg-sky-600 border-sky-600 text-white'
                                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                      }`}
                                    >
                                      {isSelected && <Check className="w-3 h-3" />}
                                      {isSelected ? 'Selected' : 'Select Method'}
                                    </button>
                                    {onUseInSystemSim && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setGenerationMethod(entry.generationMethod);
                                          handleSendToEndToEnd(entry.generationMethod, demodulatorType);
                                        }}
                                        className="px-2 py-1 rounded text-[11px] font-medium bg-slate-100 hover:bg-slate-200 text-slate-800"
                                      >
                                        End-to-End →
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}

              {compareFocus === 'demodulation' && demodComparison && (
                <>
                  <AudioPlayerBar
                    signals={[
                      { id: 'orig', label: 'Original m(t)', signal: demodComparison.message },
                      ...demodComparison.entries
                        .filter((e) => e.recovered !== null)
                        .map((e) => ({
                          id: e.demodulatorType,
                          label: DEMODULATOR_CATALOG[e.demodulatorType].shortName,
                          signal: e.recovered!,
                        })),
                    ]}
                  />

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <SignalPlot
                      title="Recovered Waveforms: Discriminator vs Quadrature vs PLL"
                      subtitle="All 3 detectors share the identical received r(t) buffer"
                      description="Compare FM Phase-Derivative Discriminator, Limiter + Quadrature Coincidence, and 2nd-Order PLL side by side."
                      xLabel="Time (s)"
                      yLabel="Amplitude (V)"
                      height={235}
                      traces={[
                        {
                          id: 'orig_fm_d',
                          label: 'Original m(t)',
                          x: demodComparison.message.time,
                          y: demodComparison.message.samples,
                          color: '#0F172A',
                          lineWidth: 2,
                        },
                        ...demodComparison.entries
                          .filter((e) => e.recovered !== null)
                          .map((entry, idx) => ({
                            id: `fm_dm_rec_${entry.demodulatorType}`,
                            label: `${DEMODULATOR_CATALOG[entry.demodulatorType].shortName} (r=${entry.correlation?.toFixed(3)})`,
                            x: entry.recovered!.time,
                            y: entry.recovered!.samples,
                            color: TRACE_COLORS[idx % TRACE_COLORS.length],
                            dashed: idx % 2 === 1,
                            lineWidth: 1.7,
                          })),
                      ]}
                    />

                    <SignalPlot
                      title="Instantaneous Reconstruction Error e(t)"
                      subtitle="Highlights PLL lock-in transient and noise floor differences"
                      description="Displays m̂(t) − m(t) for each FM detector so loop transients and harmonic residuals are clearly visible."
                      xLabel="Time (s)"
                      yLabel="Error (V)"
                      height={235}
                      traces={demodComparison.entries
                        .filter((e) => e.recovered !== null)
                        .map((entry, idx) => ({
                          id: `fm_dm_err_${entry.demodulatorType}`,
                          label: `${DEMODULATOR_CATALOG[entry.demodulatorType].shortName} Error`,
                          x: demodComparison.message.time,
                          y: entry.recovered!.samples.map(
                            (v, i) => v - demodComparison.message.samples[i]
                          ),
                          color: TRACE_COLORS[idx % TRACE_COLORS.length],
                          lineWidth: 1.5,
                        }))}
                    />
                  </div>

                  <div className="bg-white border border-slate-200 rounded-lg p-4">
                    <h3 className="text-sm font-semibold text-slate-900 mb-3">
                      Select Your Preferred FM Demodulation Method
                    </h3>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500 text-left">
                            <th className="py-2 pr-3 font-medium">FM Demodulator Topology</th>
                            <th className="py-2 px-2 font-medium text-right">Out SNR (dB)</th>
                            <th className="py-2 px-2 font-medium text-right">Corr. r</th>
                            <th className="py-2 px-2 font-medium text-right">RMSE (V)</th>
                            <th className="py-2 pl-3 font-medium text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {demodComparison.entries.map((entry, idx) => {
                            const meta = DEMODULATOR_CATALOG[entry.demodulatorType];
                            const isSelected = demodulatorType === entry.demodulatorType;
                            return (
                              <tr
                                key={entry.demodulatorType}
                                className={isSelected ? 'bg-sky-50/70' : ''}
                              >
                                <td className="py-2 pr-3">
                                  <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                                    <span
                                      className="w-2 h-2 rounded-xs inline-block shrink-0"
                                      style={{
                                        backgroundColor: TRACE_COLORS[idx % TRACE_COLORS.length],
                                      }}
                                    />
                                    {meta.name}
                                  </div>
                                  <div className="text-[11px] text-slate-500">
                                    {meta.synchronizationNeeds}
                                  </div>
                                </td>
                                <td className="py-2 px-2 text-right font-mono tabular-nums">
                                  {entry.outputSnrDb !== null ? entry.outputSnrDb.toFixed(2) : '> 40'}
                                </td>
                                <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold text-slate-900">
                                  {entry.correlation !== null ? entry.correlation.toFixed(4) : '—'}
                                </td>
                                <td className="py-2 px-2 text-right font-mono tabular-nums">
                                  {entry.rmse !== null ? entry.rmse.toFixed(4) : '—'}
                                </td>
                                <td className="py-2 pl-3 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setDemodulatorType(entry.demodulatorType);
                                        setLabView('single');
                                      }}
                                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium border ${
                                        isSelected
                                          ? 'bg-sky-600 border-sky-600 text-white'
                                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                      }`}
                                    >
                                      {isSelected && <Check className="w-3 h-3" />}
                                      {isSelected ? 'Selected' : 'Select Method'}
                                    </button>
                                    {onUseInSystemSim && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setDemodulatorType(entry.demodulatorType);
                                          handleSendToEndToEnd(generationMethod, entry.demodulatorType);
                                        }}
                                        className="px-2 py-1 rounded text-[11px] font-medium bg-slate-100 hover:bg-slate-200 text-slate-800"
                                      >
                                        End-to-End →
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
