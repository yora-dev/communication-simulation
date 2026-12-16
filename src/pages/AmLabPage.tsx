import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Check, Download, GitCompare, RotateCcw } from 'lucide-react';
import { computeMeanSquarePower } from '../channel/channel';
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
import { compareSignals, getSpectrumMagnitudeNear } from '../dsp/measurements';
import {
  validateAndDecodeAudioFile,
  type DecodedAudioClip,
} from '../media/audioPipeline';
import { extractActiveAudioWindowForRf } from '../media/audioSnippet';
import { diodeRcEnvelopeDetect, modulateAmSignal } from '../modulation/am';
import { demodulateByMethod } from '../modulation/demodulators';
import {
  DEMODULATOR_CATALOG,
  GENERATION_METHOD_CATALOG,
  MODULATION_CATALOG,
  amModeToSystemMod,
  getCompatibleDemodulators,
  getDefaultDemodulator,
  getDefaultGenerationMethod,
  getGenerationMethodsForMod,
  validateModDemodCompatibility,
} from '../modulation/registry';
import type {
  AmMode,
  AmSimulationResult,
  DemodulatorKind,
  ModulationGenerationMethod,
  SignalData,
  WaveformKind,
} from '../types/signal';
import {
  exportExperimentJson,
  exportSignalsToCsv,
  exportSpectrumToCsv,
  validateSamplingParameters,
} from '../utils/validation';
import type { SystemSimPreset } from './SystemSimPage';

export interface AmLabPreset {
  mode?: AmMode;
  waveform?: WaveformKind;
  dutyCycle?: number;
  generationMethod?: ModulationGenerationMethod;
  demodulatorType?: DemodulatorKind;
  carrierAmplitude?: number;
  carrierFrequency?: number;
  messageFrequency?: number;
  modulationIndex?: number;
  samplingRate?: number;
  duration?: number;
}

const TRACE_COLORS = ['#0284C7', '#D97706', '#059669', '#7C3AED'];

export const AmLabPage: React.FC<{
  preset?: AmLabPreset | null;
  onUseInSystemSim?: (preset: SystemSimPreset) => void;
}> = ({ preset, onUseInSystemSim }) => {
  const [labView, setLabView] = useState<'single' | 'compare'>('single');
  const [compareFocus, setCompareFocus] = useState<'generation' | 'demodulation'>('generation');

  const [mode, setMode] = useState<AmMode>('conventional');
  const [generationMethod, setGenerationMethod] =
    useState<ModulationGenerationMethod>('direct_product');
  const [demodulatorType, setDemodulatorType] = useState<DemodulatorKind>('envelope_analytic');

  const [sourceKind, setSourceKind] = useState<MessageSourceKind>('waveform');
  const [waveform, setWaveform] = useState<WaveformKind>('cosine');
  const [dutyCycle, setDutyCycle] = useState(0.3);
  const [audioClip, setAudioClip] = useState<DecodedAudioClip | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);

  const [carrierAmplitude, setCarrierAmplitude] = useState(1.0);
  const [carrierFrequency, setCarrierFrequency] = useState(1000);
  const [messageFrequency, setMessageFrequency] = useState(100);
  const [modulationIndex, setModulationIndex] = useState(0.5);
  const [samplingRate, setSamplingRate] = useState(20000);
  const [duration, setDuration] = useState(0.05);
  const [phaseErrorDeg, setPhaseErrorDeg] = useState(0);
  const [freqOffsetHz, setFreqOffsetHz] = useState(0);
  const [rcTimeConstantMs, setRcTimeConstantMs] = useState(2.5);
  const [pllLoopBwHz, setPllLoopBwHz] = useState(240);
  const [vsbVestigeRatio, setVsbVestigeRatio] = useState(0.3);

  // Compare-mode channel conditions (toggleable noise so students can compare robustness)
  const [compareNoiseEnabled, setCompareNoiseEnabled] = useState(false);
  const [compareSnrDb, setCompareSnrDb] = useState(16);

  useEffect(() => {
    if (!preset) return;
    const nextMode = preset.mode ?? mode;
    if (preset.mode) {
      setMode(preset.mode);
      const sysMod = amModeToSystemMod(preset.mode);
      setGenerationMethod(preset.generationMethod ?? getDefaultGenerationMethod(sysMod));
      setDemodulatorType(preset.demodulatorType ?? getDefaultDemodulator(sysMod));
    } else {
      if (preset.generationMethod) setGenerationMethod(preset.generationMethod);
      if (preset.demodulatorType) setDemodulatorType(preset.demodulatorType);
    }
    if (preset.waveform) {
      setWaveform(preset.waveform);
      setSourceKind('waveform');
    }
    if (preset.dutyCycle !== undefined) setDutyCycle(preset.dutyCycle);
    if (preset.carrierAmplitude !== undefined) setCarrierAmplitude(preset.carrierAmplitude);
    if (preset.carrierFrequency !== undefined) setCarrierFrequency(preset.carrierFrequency);
    if (preset.messageFrequency !== undefined) setMessageFrequency(preset.messageFrequency);
    if (preset.modulationIndex !== undefined) setModulationIndex(preset.modulationIndex);
    if (preset.samplingRate !== undefined) setSamplingRate(preset.samplingRate);
    if (preset.duration !== undefined) setDuration(preset.duration);
    void nextMode;
  }, [preset]);

  const sysMod = amModeToSystemMod(mode);
  const availableGenMethods = useMemo(() => getGenerationMethodsForMod(sysMod), [sysMod]);
  const availableDemodulators = useMemo(() => getCompatibleDemodulators(sysMod), [sysMod]);

  const handleModeChange = (nextMode: AmMode) => {
    setMode(nextMode);
    const nextSys = amModeToSystemMod(nextMode);
    const allowedGens = getGenerationMethodsForMod(nextSys).map((g) => g.id);
    if (!allowedGens.includes(generationMethod)) {
      setGenerationMethod(getDefaultGenerationMethod(nextSys));
    }
    const allowedDemods = getCompatibleDemodulators(nextSys).map((d) => d.id);
    if (!allowedDemods.includes(demodulatorType)) {
      setDemodulatorType(getDefaultDemodulator(nextSys));
    }
  };

  const handleAudioFile = async (file: File | undefined) => {
    if (!file) return;
    setAudioError(null);
    try {
      const decoded = await validateAndDecodeAudioFile(file);
      setAudioClip(decoded);
      setSourceKind('audio');
      if (carrierFrequency < 2500) setCarrierFrequency(3200);
      if (samplingRate < 24000) setSamplingRate(24000);
    } catch (err) {
      setAudioError((err as Error).message || 'Could not decode audio file.');
    }
  };

  const handleReset = () => {
    setLabView('single');
    setCompareFocus('generation');
    setMode('conventional');
    setSourceKind('waveform');
    setWaveform('cosine');
    setDutyCycle(0.3);
    setAudioClip(null);
    setAudioError(null);
    setGenerationMethod('direct_product');
    setDemodulatorType('envelope_analytic');
    setCarrierAmplitude(1.0);
    setCarrierFrequency(1000);
    setMessageFrequency(100);
    setModulationIndex(0.5);
    setSamplingRate(20000);
    setDuration(0.05);
    setPhaseErrorDeg(0);
    setFreqOffsetHz(0);
    setRcTimeConstantMs(2.5);
    setPllLoopBwHz(240);
    setVsbVestigeRatio(0.3);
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
      modulationType: sysMod,
      generationMethod: overrideGen ?? generationMethod,
      demodulatorType: overrideDemod ?? demodulatorType,
      amModulationIndex: modulationIndex,
      vsbVestigeRatio,
      rcTimeConstantMs,
      phaseErrorDeg,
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
    const targetPeak = modulationIndex * carrierAmplitude;
    const gain = peak > 1e-9 ? targetPeak / peak : 1;
    return {
      signal: {
        ...raw,
        samples: bandlimited.map((v) => v * gain),
        label: `Audio (${audioClip.fileName})`,
      },
      bandwidthHz: safeBw,
    };
  }, [sourceKind, audioClip, samplingRate, duration, carrierFrequency, modulationIndex, carrierAmplitude]);

  const isSingleTone = sourceKind === 'waveform' && (waveform === 'sinusoid' || waveform === 'cosine');
  const effectiveMsgBw =
    sourceKind === 'audio' && audioMessageWindow
      ? audioMessageWindow.bandwidthHz
      : isSingleTone
        ? messageFrequency
        : Math.min(carrierFrequency * 0.42, messageFrequency * 3);

  const validationIssues = useMemo(
    () =>
      validateSamplingParameters({
        signalFreqHz:
          sourceKind === 'audio' && audioMessageWindow ? audioMessageWindow.bandwidthHz : messageFrequency,
        carrierFreqHz: carrierFrequency,
        samplingRateHz: samplingRate,
        durationSec: duration,
      }),
    [sourceKind, audioMessageWindow, messageFrequency, carrierFrequency, samplingRate, duration]
  );

  const hasFatal = validationIssues.some((v) => v.severity === 'error');

  const compatibility = useMemo(
    () =>
      validateModDemodCompatibility(sysMod, demodulatorType, {
        amModulationIndex: modulationIndex,
        vsbVestigeRatio,
        phaseErrorDeg,
        freqOffsetHz,
        rcTimeConstantMs,
        carrierFrequencyHz: carrierFrequency,
        messageFrequencyHz: effectiveMsgBw,
      }),
    [
      sysMod,
      demodulatorType,
      modulationIndex,
      vsbVestigeRatio,
      phaseErrorDeg,
      freqOffsetHz,
      rcTimeConstantMs,
      carrierFrequency,
      effectiveMsgBw,
    ]
  );

  // Single Method simulation using selected generationMethod AND selected demodulatorType
  const result = useMemo<AmSimulationResult | null>(() => {
    if (labView !== 'single' || hasFatal) return null;
    if (sourceKind === 'audio' && !audioMessageWindow) return null;
    try {
      const messageAmplitude = modulationIndex * carrierAmplitude;
      const message =
        sourceKind === 'audio' && audioMessageWindow
          ? audioMessageWindow.signal
          : generateMessageByKind({
              waveform,
              amplitude: messageAmplitude,
              frequency: messageFrequency,
              dutyCycle,
              samplingRate,
              duration,
            });
      const numSamples = message.samples.length;

      const { carrier, modulated } = modulateAmSignal({
        mode,
        carrierAmplitude,
        carrierFrequency,
        modulationIndex,
        message,
        vsbVestigeRatio,
        messageBandwidthHz: effectiveMsgBw,
        generationMethod,
      });

      const { demodulated } = demodulateByMethod({
        received: modulated,
        modulationType: sysMod,
        demodulatorType,
        carrierFrequency,
        carrierAmplitude,
        amModulationIndex: modulationIndex,
        fmFrequencyDeviationHz: 300,
        pmPhaseDeviationRad: 2.0,
        messageBandwidthHz: effectiveMsgBw,
        targetMessagePeak: messageAmplitude,
        rcTimeConstantMs,
        phaseErrorDeg,
        freqOffsetHz,
        pllLoopBwHz,
        enforceCompatibility: true,
      });

      const analyticMod = computeAnalyticSignal(modulated);
      const envelope: SignalData =
        demodulatorType === 'envelope_diode_rc'
          ? {
              ...analyticMod.envelope,
              samples: diodeRcEnvelopeDetect(modulated.samples, samplingRate, rcTimeConstantMs),
              label: `Diode+RC Envelope (τ=${rcTimeConstantMs.toFixed(1)} ms)`,
            }
          : analyticMod.envelope;

      const messageSpectrum = computeSingleSidedSpectrum(message);
      const modulatedSpectrum = computeSingleSidedSpectrum(modulated);
      const demodulatedSpectrum = computeSingleSidedSpectrum(demodulated);

      const margin = Math.max(1, Math.floor(numSamples * 0.05));
      let envMax = -Infinity;
      let envMin = Infinity;
      for (let i = margin; i < numSamples - margin; i++) {
        const val = envelope.samples[i];
        if (val > envMax) envMax = val;
        if (val < envMin) envMin = val;
      }

      const estimatedModIndex =
        mode === 'conventional' && envMax + envMin > 1e-9
          ? (envMax - envMin) / (envMax + envMin)
          : null;

      const carrierPower = mode === 'conventional' ? (carrierAmplitude * carrierAmplitude) / 2 : 0;
      const measuredTotalPower = computeMeanSquarePower(modulated.samples);
      let sidebandPower = 0;
      if (isSingleTone) {
        if (mode === 'conventional') {
          sidebandPower = carrierPower * ((modulationIndex * modulationIndex) / 2);
        } else if (mode === 'dsb_sc') {
          const sc = modulationIndex > 0 ? modulationIndex : 1;
          sidebandPower = (carrierAmplitude * sc) ** 2 / 4;
        } else if (mode === 'vsb') {
          sidebandPower = measuredTotalPower;
        } else {
          const sc = modulationIndex > 0 ? modulationIndex : 1;
          sidebandPower = (carrierAmplitude * sc) ** 2 / 2;
        }
      } else {
        sidebandPower = Math.max(0, measuredTotalPower - carrierPower);
      }
      const totalPower = carrierPower + sidebandPower;
      const efficiencyPercent = totalPower > 0 ? (sidebandPower / totalPower) * 100 : 0;

      const usbFreqHz = carrierFrequency + messageFrequency;
      const lsbFreqHz = Math.max(0, carrierFrequency - messageFrequency);
      const bandwidthHz =
        mode === 'ssb_usb' || mode === 'ssb_lsb'
          ? effectiveMsgBw
          : mode === 'vsb'
            ? (1 + vsbVestigeRatio) * effectiveMsgBw
            : 2 * effectiveMsgBw;

      const cmp = compareSignals(
        { ...message, samples: message.samples.slice(margin, numSamples - margin) },
        { ...demodulated, samples: demodulated.samples.slice(margin, numSamples - margin) }
      );

      return {
        mode,
        generationMethod,
        demodulatorType,
        message,
        carrier,
        modulated,
        demodulated,
        envelope,
        messageSpectrum,
        modulatedSpectrum,
        demodulatedSpectrum,
        theoretical: {
          modulationIndex,
          isOvermodulated: mode === 'conventional' && modulationIndex > 1,
          carrierPower,
          sidebandPower,
          totalPower,
          efficiencyPercent,
          bandwidthHz,
          carrierFreqHz: carrierFrequency,
          usbFreqHz,
          lsbFreqHz,
        },
        measured: {
          estimatedModIndex,
          envelopeMax: envMax,
          envelopeMin: envMin,
          reconstructionCorrelation: cmp.correlation,
          reconstructionRmse: cmp.rmse,
          carrierBinMagnitude: getSpectrumMagnitudeNear(modulatedSpectrum, carrierFrequency),
          usbBinMagnitude: getSpectrumMagnitudeNear(modulatedSpectrum, usbFreqHz),
          lsbBinMagnitude: getSpectrumMagnitudeNear(modulatedSpectrum, lsbFreqHz),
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
    isSingleTone,
    effectiveMsgBw,
    mode,
    sysMod,
    generationMethod,
    demodulatorType,
    carrierAmplitude,
    carrierFrequency,
    messageFrequency,
    modulationIndex,
    samplingRate,
    duration,
    phaseErrorDeg,
    freqOffsetHz,
    rcTimeConstantMs,
    pllLoopBwHz,
    vsbVestigeRatio,
  ]);

  // Compare Mode: Generation Comparison across all Tx circuit topologies for this AM mode
  const genComparison = useMemo(() => {
    if (labView !== 'compare' || compareFocus !== 'generation' || hasFatal) return null;
    if (sourceKind === 'audio' && !audioMessageWindow) return null;
    try {
      return runGenerationComparison({
        modulationType: sysMod,
        generationMethods: availableGenMethods.map((g) => g.id),
        demodulatorType,
        waveform,
        messageAmplitude: modulationIndex * carrierAmplitude,
        messageFrequency,
        dutyCycle,
        customMessage: audioMessageWindow?.signal,
        customMessageBandwidthHz: audioMessageWindow?.bandwidthHz,
        carrierAmplitude,
        carrierFrequency,
        amModulationIndex: modulationIndex,
        vsbVestigeRatio,
        fmFrequencyDeviationHz: 300,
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
    sysMod,
    availableGenMethods,
    demodulatorType,
    modulationIndex,
    carrierAmplitude,
    messageFrequency,
    carrierFrequency,
    vsbVestigeRatio,
    compareSnrDb,
    compareNoiseEnabled,
    samplingRate,
    duration,
  ]);

  // Compare Mode: Demodulation Comparison across all compatible detectors on identical Rx buffer
  const demodComparison = useMemo(() => {
    if (labView !== 'compare' || compareFocus !== 'demodulation' || hasFatal) return null;
    if (sourceKind === 'audio' && !audioMessageWindow) return null;
    try {
      return runDemodulationComparison({
        modulationType: sysMod,
        generationMethod,
        demodulators: availableDemodulators.map((d) => d.id),
        waveform,
        messageAmplitude: modulationIndex * carrierAmplitude,
        messageFrequency,
        dutyCycle,
        customMessage: audioMessageWindow?.signal,
        customMessageBandwidthHz: audioMessageWindow?.bandwidthHz,
        carrierAmplitude,
        carrierFrequency,
        amModulationIndex: modulationIndex,
        vsbVestigeRatio,
        fmFrequencyDeviationHz: 300,
        attenuationDb: 0,
        snrDb: compareSnrDb,
        noiseEnabled: compareNoiseEnabled,
        seed: 101,
        samplingRate,
        duration,
        rcTimeConstantMs,
        phaseErrorDeg,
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
    sysMod,
    generationMethod,
    availableDemodulators,
    modulationIndex,
    carrierAmplitude,
    messageFrequency,
    carrierFrequency,
    vsbVestigeRatio,
    compareSnrDb,
    compareNoiseEnabled,
    samplingRate,
    duration,
    rcTimeConstantMs,
    phaseErrorDeg,
    freqOffsetHz,
    pllLoopBwHz,
  ]);

  const activeGenMeta = GENERATION_METHOD_CATALOG[generationMethod];
  const activeDemodMeta = DEMODULATOR_CATALOG[demodulatorType];
  const activeControls = new Set(activeDemodMeta.controls);

  const showRcCtrl =
    (labView === 'single' && activeControls.has('rcTimeConstantMs')) ||
    (labView === 'compare' &&
      compareFocus === 'demodulation' &&
      availableDemodulators.some((d) => d.controls.includes('rcTimeConstantMs')));
  const showPhaseErrCtrl =
    (labView === 'single' && activeControls.has('phaseErrorDeg')) ||
    (labView === 'compare' &&
      compareFocus === 'demodulation' &&
      availableDemodulators.some((d) => d.controls.includes('phaseErrorDeg')));
  const showFreqOffsetCtrl =
    (labView === 'single' && activeControls.has('freqOffsetHz')) ||
    (labView === 'compare' &&
      compareFocus === 'demodulation' &&
      availableDemodulators.some((d) => d.controls.includes('freqOffsetHz')));
  const showLoopBwCtrl =
    (labView === 'single' && activeControls.has('pllLoopBwHz')) ||
    (labView === 'compare' &&
      compareFocus === 'demodulation' &&
      availableDemodulators.some((d) => d.controls.includes('pllLoopBwHz')));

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
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg px-3 sm:px-4 py-3">
        <div className="min-w-0">
          <h1 className="text-base sm:text-lg font-bold text-slate-900">Module 2: AM Modulation &amp; Demodulation</h1>
          <p className="text-xs text-slate-500">
            Select &amp; compare AM generation circuits (Square-Law, Switching, Ring, Hartley,
            Weaver) and compatible detectors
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
          title={`${MODULATION_CATALOG[sysMod].shortName} Transmitter & Receiver Block Diagram`}
          subtitle="Click any stage or use Prev/Next to inspect equations, carrier synthesis, and detector behavior"
          rightBadge={`fc = ${carrierFrequency} Hz · BW = ${result.theoretical.bandwidthHz.toFixed(0)} Hz`}
          defaultSelectedId="mod"
          nodes={[
            {
              id: 'src',
              title: 'Message m(t)',
              metric: sourceKind === 'audio' ? 'Audio Clip' : `${messageFrequency} Hz`,
              subtext: sourceKind === 'audio' ? 'Bandlimited' : waveform.replace('_', ' '),
              formula: `W ≈ ${effectiveMsgBw.toFixed(0)} Hz`,
              glyph: 'wave',
              tone: 'slate',
              arrowLabel: 'm(t)',
              arrowSubLabel: `≤ ${effectiveMsgBw.toFixed(0)} Hz`,
              detailTitle: '1. Baseband Message Source',
              detailText: `Generates modulating signal m(t) (${sourceKind === 'audio' ? 'decoded audio snippet' : `${waveform.replace('_', ' ')} at ${messageFrequency} Hz`}) before frequency translation.`,
            },
            {
              id: 'mod',
              title: activeGenMeta.shortName,
              metric: MODULATION_CATALOG[sysMod].shortName,
              subtext: mode === 'conventional' ? `μ = ${modulationIndex.toFixed(2)}` : mode === 'vsb' ? `vestige ${(vsbVestigeRatio * 100).toFixed(0)}%` : 'Suppressed Carrier',
              formula:
                mode === 'conventional'
                  ? 'Ac[1+μm_n(t)]cos(ωc t)'
                  : mode === 'dsb_sc'
                  ? 'm(t)·Ac·cos(ωc t)'
                  : mode === 'ssb_usb'
                  ? 'm·cos − m̂·sin (USB)'
                  : mode === 'ssb_lsb'
                  ? 'm·cos + m̂·sin (LSB)'
                  : 'H_VSB(f)·S_DSB(f)',
              glyph: generationMethod === 'frequency_filter' || generationMethod === 'vsb_complementary_filter' ? 'bpf' : 'oscillator',
              tone: mode === 'conventional' && modulationIndex > 1 ? 'amber' : 'sky',
              arrowLabel: 's(t)',
              arrowSubLabel: `fc=${carrierFrequency} Hz`,
              detailTitle: `2. ${activeGenMeta.name}`,
              detailText: activeGenMeta.theorySummary,
            },
            {
              id: 'demod',
              title: activeDemodMeta.shortName,
              metric:
                demodulatorType === 'envelope_diode_rc'
                  ? `RC = ${rcTimeConstantMs} ms`
                  : demodulatorType === 'costas_coherent'
                  ? `Costas Loop`
                  : phaseErrorDeg !== 0 || freqOffsetHz !== 0
                  ? `Δφ=${phaseErrorDeg}° Δf=${freqOffsetHz}Hz`
                  : 'Locked',
              subtext: compatibility.compatible ? 'Compatible' : 'Incompatible',
              formula:
                demodulatorType === 'envelope_diode_rc'
                  ? 'Diode + RC (τ=RC)'
                  : demodulatorType === 'envelope_analytic'
                  ? '|s(t)+jH{s}| − Ac'
                  : 's(t)·2cos(ωc t+Δφ)',
              glyph: demodulatorType.startsWith('envelope') ? 'diode' : demodulatorType === 'costas_coherent' ? 'pll' : 'oscillator',
              tone: compatibility.compatible ? 'violet' : 'rose',
              arrowLabel: 'raw',
              arrowSubLabel: '0 + 2·fc',
              detailTitle: `3. ${activeDemodMeta.name}`,
              detailText: activeDemodMeta.theorySummary,
            },
            {
              id: 'lpf',
              title: 'Baseband LPF',
              metric: `r = ${result.measured.reconstructionCorrelation.toFixed(3)}`,
              subtext: `RMSE ${result.measured.reconstructionRmse.toFixed(3)} V`,
              formula: `H_LPF: f ≤ ${(effectiveMsgBw * 1.5).toFixed(0)} Hz`,
              glyph: 'lpf',
              tone: 'emerald',
              detailTitle: '4. Zero-Phase Reconstruction LPF & Output m̂(t)',
              detailText: `Removes high-frequency 2·fc harmonics and carrier ripple to recover baseband m̂(t) with correlation ${result.measured.reconstructionCorrelation.toFixed(4)}.`,
            },
          ]}
          sideBranches={[
            {
              id: 'lo_car',
              targetNodeId: 'mod',
              title: 'RF Carrier Osc.',
              metric: `${carrierAmplitude.toFixed(1)}·cos(2π·${carrierFrequency}t)`,
              subtext: mode === 'conventional' ? '+ DC Carrier Ac' : 'Balanced Carrier',
              glyph: 'oscillator',
              tone: 'sky',
              detailTitle: 'RF Local Carrier Oscillator',
              detailText: `Supplies ${carrierFrequency} Hz reference carrier at amplitude ${carrierAmplitude.toFixed(2)} V for upconverting m(t) to passband.`,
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
            maxFreq={800}
            stepFreq={10}
            audioClip={audioClip}
            audioError={audioError}
            audioBandHz={audioMessageWindow?.bandwidthHz}
            onAudioFileSelected={handleAudioFile}
          />

          <SelectControl
            label="AM Modulation Mode"
            value={mode}
            onChange={handleModeChange}
            options={[
              { value: 'conventional', label: 'Conventional AM (DSB-LC)' },
              { value: 'dsb_sc', label: 'DSB-SC (Suppressed Carrier)' },
              { value: 'ssb_usb', label: 'SSB — Upper Sideband (USB)' },
              { value: 'ssb_lsb', label: 'SSB — Lower Sideband (LSB)' },
              { value: 'vsb', label: 'VSB — Vestigial Sideband' },
            ]}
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

          {mode === 'conventional' && (
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-slate-700">
                Quick Modulation Index Presets
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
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

          {mode === 'vsb' && (
            <SliderControl
              label="VSB Vestige Ratio (α_v)"
              value={vsbVestigeRatio}
              min={0.1}
              max={0.85}
              step={0.05}
              unit=""
              onChange={setVsbVestigeRatio}
              hint={`Complementary vestige transition width f_v = ${(vsbVestigeRatio * messageFrequency).toFixed(0)} Hz`}
            />
          )}

          {(showRcCtrl || showPhaseErrCtrl || showFreqOffsetCtrl || showLoopBwCtrl) && (
            <div className="pt-3 border-t border-slate-200 space-y-3">
              <div className="text-xs font-semibold text-slate-800">
                Receiver / Detector Tuning
              </div>
              {showRcCtrl && (
                <SliderControl
                  label="Diode RC Time Constant (τ = R·C)"
                  value={rcTimeConstantMs}
                  min={0.3}
                  max={18.0}
                  step={0.3}
                  unit="ms"
                  onChange={setRcTimeConstantMs}
                  hint={`Design rule 1/fc (${(1000 / carrierFrequency).toFixed(2)} ms) ≪ RC ≪ 1/fm (${(1000 / messageFrequency).toFixed(1)} ms).`}
                />
              )}
              {showPhaseErrCtrl && (
                <SliderControl
                  label="Coherent LO Phase Error (Δθ)"
                  value={phaseErrorDeg}
                  min={-90}
                  max={90}
                  step={5}
                  unit="deg"
                  onChange={setPhaseErrorDeg}
                  hint="Fixed LO scales by cos(Δθ); Costas Loop actively locks phase toward 0°."
                />
              )}
              {showFreqOffsetCtrl && (
                <SliderControl
                  label="Coherent LO Frequency Offset (Δf_LO)"
                  value={freqOffsetHz}
                  min={-50}
                  max={50}
                  step={2}
                  unit="Hz"
                  onChange={setFreqOffsetHz}
                />
              )}
              {showLoopBwCtrl && (
                <SliderControl
                  label="Costas Loop Bandwidth"
                  value={pllLoopBwHz}
                  min={60}
                  max={600}
                  step={20}
                  unit="Hz"
                  onChange={setPllLoopBwHz}
                />
              )}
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
            className={`p-3 rounded-md border text-xs leading-relaxed space-y-1.5 ${
              compatibility.severity === 'warning' || (mode === 'conventional' && modulationIndex > 1)
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}
          >
            <div className="font-semibold text-slate-900">{modStateLabel}</div>
            <p className="font-mono text-[11px] text-slate-700">{activeGenMeta.equation}</p>
            <p>{compatibility.warningNote ?? activeGenMeta.theorySummary}</p>
          </div>

          {labView === 'single' && result && (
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
                    generationMethod,
                    demodulatorType,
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

        {/* Right Workspace */}
        <div className="xl:col-span-8 space-y-4">
          {labView === 'single' && result && (
            <>
              <div className="bg-white border border-slate-200 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="text-slate-700">
                  <span className="font-semibold text-slate-900">Active Chain:</span>{' '}
                  {MODULATION_CATALOG[sysMod].shortName} →{' '}
                  <span className="font-medium text-sky-700">{activeGenMeta.name}</span> →{' '}
                  <span className="font-medium text-emerald-700">{activeDemodMeta.name}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setLabView('compare')}
                  className="text-xs font-medium text-sky-700 hover:text-sky-900 whitespace-nowrap"
                >
                  Compare alternative methods →
                </button>
              </div>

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
                  subtitle={`${result.message.label} · fc = ${carrierFrequency} Hz · Ac = ${carrierAmplitude.toFixed(2)} V`}
                  description="Compares the selected baseband modulating message m(t) against the unmodulated high-frequency cosine carrier c(t)."
                  xLabel="Time (s)"
                  yLabel="Amplitude (V)"
                  defaultXRange={
                    sourceKind === 'audio' ? [0, duration] : [0, Math.min(duration, 2 / messageFrequency)]
                  }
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
                      label: result.message.label,
                      x: result.message.time,
                      y: result.message.samples,
                      color: '#0284C7',
                      lineWidth: 2.2,
                    },
                  ]}
                  height={230}
                />

                <SignalPlot
                  title="Modulated AM Waveform & Envelope"
                  subtitle={`${activeGenMeta.shortName} · μ = ${modulationIndex.toFixed(2)}`}
                  description={
                    mode === 'conventional'
                      ? modulationIndex > 1
                        ? 'Overmodulation (μ > 1) pinches the envelope at 0 V and flips carrier phase by 180°.'
                        : demodulatorType === 'envelope_diode_rc'
                          ? 'Red trace shows the physical Diode + RC capacitor discharge envelope with τ_RC.'
                          : 'Red trace shows the ideal analytic envelope |z(t)| tracing Ac[1 + μ·m_n(t)].'
                      : 'In suppressed-carrier modes, the envelope tracks |m(t)| and phase flips by 180° at zero crossings.'
                  }
                  xLabel="Time (s)"
                  yLabel="Amplitude (V)"
                  defaultXRange={
                    sourceKind === 'audio'
                      ? [0, duration]
                      : [0, Math.min(duration, 2.5 / messageFrequency)]
                  }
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
                      label: result.envelope.label,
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
                  subtitle={`fc = ${carrierFrequency} Hz · Est. BW = ${result.theoretical.bandwidthHz.toFixed(0)} Hz`}
                  description={`RF spectrum generated by ${activeGenMeta.name}. Notice carrier suppression, sideband harmonics, or vestigial roll-off.`}
                  xLabel="Frequency (Hz)"
                  yLabel="Magnitude (V)"
                  defaultXRange={[
                    Math.max(0, carrierFrequency - 3.5 * effectiveMsgBw),
                    Math.min(samplingRate / 2, carrierFrequency + 3.5 * effectiveMsgBw),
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
                        ? `${result.measured.estimatedModIndex.toFixed(3)} (Amax=${result.measured.envelopeMax.toFixed(2)}, Amin=${result.measured.envelopeMin.toFixed(2)})`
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

          {labView === 'compare' && (
            <>
              <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-700">
                  <span className="font-semibold text-slate-900">
                    {MODULATION_CATALOG[sysMod].name}:
                  </span>{' '}
                  {compareFocus === 'generation'
                    ? `Comparing all ${availableGenMethods.length} modulation generation circuits using identical input m(t) and ${activeDemodMeta.shortName}.`
                    : `Comparing all ${availableDemodulators.length} compatible demodulators on the exact same received buffer from ${activeGenMeta.shortName}.`}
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
                      title="Tx Waveforms by Generation Circuit"
                      subtitle={`fc = ${carrierFrequency} Hz · μ = ${modulationIndex.toFixed(2)}`}
                      description="Overlays modulated passband waveforms produced by different Tx circuit topologies from the exact same message m(t)."
                      xLabel="Time (s)"
                      yLabel="Amplitude (V)"
                      defaultXRange={
                        sourceKind === 'audio' ? [0, duration] : [0, Math.min(duration, 2 / messageFrequency)]
                      }
                      height={230}
                      traces={genComparison.entries.map((entry, idx) => ({
                        id: `gen_w_${entry.generationMethod}`,
                        label: GENERATION_METHOD_CATALOG[entry.generationMethod].shortName,
                        x: entry.result.transmitted.time,
                        y: entry.result.transmitted.samples,
                        color: TRACE_COLORS[idx % TRACE_COLORS.length],
                        lineWidth: 1.4,
                      }))}
                    />

                    <SignalPlot
                      title="Tx Passband Spectra by Generation Method"
                      subtitle="Inspect carrier suppression, image sideband rejection, and skirt roll-off"
                      description="Compares passband spectral purity across Tx hardware methods — e.g., Ring vs Dual-AM carrier residual or Hartley vs Filter vs Weaver SSB suppression."
                      xLabel="Frequency (Hz)"
                      yLabel="Magnitude (V)"
                      defaultXRange={[
                        Math.max(0, carrierFrequency - 4 * effectiveMsgBw),
                        Math.min(samplingRate / 2, carrierFrequency + 4 * effectiveMsgBw),
                      ]}
                      height={230}
                      traces={genComparison.entries.map((entry, idx) => ({
                        id: `gen_sp_${entry.generationMethod}`,
                        label: GENERATION_METHOD_CATALOG[entry.generationMethod].shortName,
                        x: entry.result.transmittedSpectrum.frequencies,
                        y: entry.result.transmittedSpectrum.magnitudes,
                        color: TRACE_COLORS[idx % TRACE_COLORS.length],
                        lineWidth: 1.6,
                      }))}
                    />
                  </div>

                  <SignalPlot
                    title="Recovered Output by Generation Method vs Original m(t)"
                    subtitle={`Demodulated via ${activeDemodMeta.name}`}
                    description="Verifies how end-to-end message recovery behaves when each generation topology feeds the active receiver."
                    xLabel="Time (s)"
                    yLabel="Amplitude (V)"
                    height={230}
                    traces={[
                      {
                        id: 'orig_gen',
                        label: 'Original m(t)',
                        x: genComparison.message.time,
                        y: genComparison.message.samples,
                        color: '#0F172A',
                        lineWidth: 2,
                      },
                      ...genComparison.entries.map((entry, idx) => ({
                        id: `gen_rec_${entry.generationMethod}`,
                        label: `${GENERATION_METHOD_CATALOG[entry.generationMethod].shortName} (r=${entry.result.reconstructionCorrelation.toFixed(4)})`,
                        x: entry.result.recovered.time,
                        y: entry.result.recovered.samples,
                        color: TRACE_COLORS[idx % TRACE_COLORS.length],
                        dashed: idx % 2 === 1,
                        lineWidth: 1.6,
                      })),
                    ]}
                  />

                  <div className="bg-white border border-slate-200 rounded-lg p-4">
                    <h3 className="text-sm font-semibold text-slate-900 mb-3">
                      Select Your Preferred Modulation Generation Method
                    </h3>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500 text-left">
                            <th className="py-2 pr-3 font-medium">Generation Circuit Method</th>
                            <th className="py-2 px-2 font-medium text-right">Tx Power (W)</th>
                            <th className="py-2 px-2 font-medium text-right">Est. BW (Hz)</th>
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
                                  {entry.result.transmittedPowerW.toFixed(4)}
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
                      title="Recovered Waveforms by Demodulator vs m(t)"
                      subtitle="Every detector receives the exact same r(t) buffer"
                      description="Compare ideal analytic envelope, physical Diode+RC peak detector, coherent LO mixer, Costas carrier recovery, or Hartley I/Q phasing side by side."
                      xLabel="Time (s)"
                      yLabel="Amplitude (V)"
                      height={235}
                      traces={[
                        {
                          id: 'orig_dm',
                          label: 'Original m(t)',
                          x: demodComparison.message.time,
                          y: demodComparison.message.samples,
                          color: '#0F172A',
                          lineWidth: 2,
                        },
                        ...demodComparison.entries
                          .filter((e) => e.recovered !== null)
                          .map((entry, idx) => ({
                            id: `dm_rec_${entry.demodulatorType}`,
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
                      title="Instantaneous Reconstruction Error e(t) = m̂(t) − m(t)"
                      subtitle="Closer to 0 V = higher detector accuracy"
                      description="Reveals RC diagonal clipping, μ > 1 envelope distortion, LO phase attenuation, and Costas lock convergence."
                      xLabel="Time (s)"
                      yLabel="Error (V)"
                      height={235}
                      traces={demodComparison.entries
                        .filter((e) => e.recovered !== null)
                        .map((entry, idx) => ({
                          id: `dm_err_${entry.demodulatorType}`,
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
                      Select Your Preferred Demodulation Method
                    </h3>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500 text-left">
                            <th className="py-2 pr-3 font-medium">Demodulator Topology</th>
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
                                    {entry.compatibility.warningNote ?? meta.synchronizationNeeds}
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
