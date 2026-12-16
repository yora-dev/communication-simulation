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
import { computeBesselSpectrumTable } from '../modulation/fm';
import { modulatePmSignal } from '../modulation/pm';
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

export interface PmLabPreset {
  waveform?: WaveformKind;
  dutyCycle?: number;
  generationMethod?: ModulationGenerationMethod;
  armstrongMultiplierN?: number;
  demodulatorType?: DemodulatorKind;
  carrierAmplitude?: number;
  carrierFrequency?: number;
  messageFrequency?: number;
  phaseDeviationRad?: number;
  samplingRate?: number;
  duration?: number;
}

const TRACE_COLORS = ['#0284C7', '#D97706', '#059669', '#7C3AED'];

export const PmLabPage: React.FC<{
  preset?: PmLabPreset | null;
  onUseInSystemSim?: (preset: SystemSimPreset) => void;
}> = ({ preset, onUseInSystemSim }) => {
  const [labView, setLabView] = useState<'single' | 'compare'>('single');
  const [compareFocus, setCompareFocus] = useState<'generation' | 'demodulation'>('generation');

  const [generationMethod, setGenerationMethod] =
    useState<ModulationGenerationMethod>('direct_phase');
  const [armstrongMultiplierN, setArmstrongMultiplierN] = useState(8);
  const [demodulatorType, setDemodulatorType] = useState<DemodulatorKind>('pm_coherent_phase');
  const [phaseErrorDeg, setPhaseErrorDeg] = useState(0);
  const [freqOffsetHz, setFreqOffsetHz] = useState(0);

  const [sourceKind, setSourceKind] = useState<MessageSourceKind>('waveform');
  const [waveform, setWaveform] = useState<WaveformKind>('cosine');
  const [dutyCycle, setDutyCycle] = useState(0.3);
  const [audioClip, setAudioClip] = useState<DecodedAudioClip | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);

  const [carrierAmplitude, setCarrierAmplitude] = useState(1.0);
  const [carrierFrequency, setCarrierFrequency] = useState(1500);
  const [messageFrequency, setMessageFrequency] = useState(100);
  const [phaseDeviationRad, setPhaseDeviationRad] = useState(2.0);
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
    if (preset.phaseDeviationRad !== undefined) setPhaseDeviationRad(preset.phaseDeviationRad);
    if (preset.samplingRate !== undefined) setSamplingRate(preset.samplingRate);
    if (preset.duration !== undefined) setDuration(preset.duration);
  }, [preset]);

  const availableGenMethods = useMemo(() => getGenerationMethodsForMod('pm'), []);
  const availableDemodulators = useMemo(() => getCompatibleDemodulators('pm'), []);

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
    setGenerationMethod('direct_phase');
    setArmstrongMultiplierN(8);
    setDemodulatorType('pm_coherent_phase');
    setPhaseErrorDeg(0);
    setFreqOffsetHz(0);
    setCarrierAmplitude(1.0);
    setCarrierFrequency(1500);
    setMessageFrequency(100);
    setPhaseDeviationRad(2.0);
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
      modulationType: 'pm',
      generationMethod: overrideGen ?? generationMethod,
      armstrongMultiplierN,
      demodulatorType: overrideDemod ?? demodulatorType,
      pmPhaseDeviationRad: phaseDeviationRad,
      phaseErrorDeg,
      freqOffsetHz,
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

  const equivFreqDevHz = phaseDeviationRad * effectiveMsgBw;
  const phaseDeviationDeg = (phaseDeviationRad * 180) / Math.PI;

  const validationIssues = useMemo(() => {
    const issues = validateSamplingParameters({
      signalFreqHz:
        sourceKind === 'audio' && audioMessageWindow ? audioMessageWindow.bandwidthHz : messageFrequency,
      carrierFreqHz: carrierFrequency,
      samplingRateHz: samplingRate,
      durationSec: duration,
    });
    const carson = 2 * (equivFreqDevHz + effectiveMsgBw);
    if (carrierFrequency + carson / 2 >= samplingRate / 2) {
      issues.push({
        severity: 'warning',
        code: 'PM_SIDEBAND_ALIASING',
        message: `Upper Carson sidebands (${(carrierFrequency + carson / 2).toFixed(0)} Hz) approach or exceed Nyquist (${samplingRate / 2} Hz). Increase fs or lower Δθ / fm.`,
      });
    }
    if (
      sourceKind === 'waveform' &&
      (waveform === 'square' || waveform === 'rectangular_pulse' || waveform === 'sawtooth') &&
      phaseDeviationRad > 1.5
    ) {
      issues.push({
        severity: 'warning',
        code: 'PM_STEP_UNWRAP_LIMIT',
        message: `Discontinuous steps with 2·Δθ > π rad (${(2 * phaseDeviationRad).toFixed(2)} rad) can cause phase-unwrapping slips in analog PM detectors. Keep Δθ ≤ 1.5 rad for step/sawtooth signals or use a continuous waveform.`,
      });
    }
    return issues;
  }, [
    sourceKind,
    audioMessageWindow,
    waveform,
    messageFrequency,
    effectiveMsgBw,
    carrierFrequency,
    equivFreqDevHz,
    phaseDeviationRad,
    samplingRate,
    duration,
  ]);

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
      const carsonBandwidthHz = 2 * (equivFreqDevHz + effectiveMsgBw);

      const { carrier, modulated, phaseDeviation, instantaneousFrequency } = modulatePmSignal({
        carrierAmplitude,
        carrierFrequency,
        phaseDeviationRad,
        message,
        generationMethod,
        armstrongMultiplierN,
      });

      const { demodulated } = demodulateByMethod({
        received: modulated,
        modulationType: 'pm',
        demodulatorType,
        carrierFrequency,
        carrierAmplitude,
        amModulationIndex: 0.8,
        fmFrequencyDeviationHz: equivFreqDevHz,
        pmPhaseDeviationRad: phaseDeviationRad,
        messageBandwidthHz: effectiveMsgBw,
        targetMessagePeak: 1.0,
        carsonBandwidthHz,
        phaseErrorDeg,
        freqOffsetHz,
        enforceCompatibility: true,
      });

      const analyticMod = computeAnalyticSignal(modulated);
      const margin = Math.max(2, Math.floor(numSamples * 0.05));
      let envMax = -Infinity;
      let envMin = Infinity;
      let maxPhaseMeasured = 0;
      let maxFreqDevMeasured = 0;

      for (let i = margin; i < numSamples - margin; i++) {
        const envVal = analyticMod.envelope.samples[i];
        if (envVal > envMax) envMax = envVal;
        if (envVal < envMin) envMin = envVal;
        const pDev = Math.abs(phaseDeviation.samples[i]);
        if (pDev > maxPhaseMeasured) maxPhaseMeasured = pDev;
        const fDev = Math.abs(instantaneousFrequency.samples[i] - carrierFrequency);
        if (fDev > maxFreqDevMeasured) maxFreqDevMeasured = fDev;
      }

      const cmp = compareSignals(
        { ...message, samples: message.samples.slice(margin, numSamples - margin) },
        { ...demodulated, samples: demodulated.samples.slice(margin, numSamples - margin) }
      );

      return {
        generationMethod,
        demodulatorType,
        message,
        carrier,
        modulated,
        phaseDeviation,
        instantaneousFrequency,
        demodulated,
        messageSpectrum: computeSingleSidedSpectrum(message),
        modulatedSpectrum: computeSingleSidedSpectrum(modulated),
        demodulatedSpectrum: computeSingleSidedSpectrum(demodulated),
        besselTable: computeBesselSpectrumTable(
          phaseDeviationRad,
          carrierAmplitude,
          carrierFrequency,
          messageFrequency
        ),
        theoretical: {
          phaseDeviationRad,
          phaseDeviationDeg,
          phaseSensitivityRadPerV: phaseDeviationRad,
          equivalentFreqDeviationHz: equivFreqDevHz,
          carsonBandwidthHz,
          carrierPower: (carrierAmplitude * carrierAmplitude) / 2,
          classification:
            phaseDeviationRad < 0.5
              ? 'Narrowband PM (Δθ < 0.5 rad)'
              : 'Wideband PM (Δθ ≥ 0.5 rad)',
        },
        measured: {
          peakPhaseDeviationRad: maxPhaseMeasured,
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
    phaseDeviationDeg,
    carrierAmplitude,
    carrierFrequency,
    messageFrequency,
    phaseDeviationRad,
    equivFreqDevHz,
    samplingRate,
    duration,
    generationMethod,
    armstrongMultiplierN,
    demodulatorType,
    phaseErrorDeg,
    freqOffsetHz,
  ]);

  const genComparison = useMemo(() => {
    if (labView !== 'compare' || compareFocus !== 'generation' || hasFatal) return null;
    if (sourceKind === 'audio' && !audioMessageWindow) return null;
    try {
      return runGenerationComparison({
        modulationType: 'pm',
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
        fmFrequencyDeviationHz: equivFreqDevHz,
        pmPhaseDeviationRad: phaseDeviationRad,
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
    equivFreqDevHz,
    phaseDeviationRad,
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
        modulationType: 'pm',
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
        fmFrequencyDeviationHz: equivFreqDevHz,
        pmPhaseDeviationRad: phaseDeviationRad,
        attenuationDb: 0,
        snrDb: compareSnrDb,
        noiseEnabled: compareNoiseEnabled,
        seed: 101,
        samplingRate,
        duration,
        phaseErrorDeg,
        freqOffsetHz,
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
    equivFreqDevHz,
    phaseDeviationRad,
    compareSnrDb,
    compareNoiseEnabled,
    samplingRate,
    duration,
    phaseErrorDeg,
    freqOffsetHz,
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

  const activeGenMeta = GENERATION_METHOD_CATALOG[generationMethod];
  const activeDemodMeta = DEMODULATOR_CATALOG[demodulatorType];
  const showArmstrongCtrl =
    generationMethod === 'indirect_armstrong_pm' ||
    (labView === 'compare' && compareFocus === 'generation');
  const showCoherentPhaseCtrl =
    demodulatorType === 'pm_coherent_phase' ||
    (labView === 'compare' && compareFocus === 'demodulation');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg px-3 sm:px-4 py-3">
        <div className="min-w-0">
          <h1 className="text-base sm:text-lg font-bold text-slate-900">Module 4: Phase Modulation (PM) Lab</h1>
          <p className="text-xs text-slate-500">
            Select &amp; compare Direct PM vs Indirect NBPM ×N generation and Unwrapped Phase vs
            Discriminator+Integrator detectors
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
          title="Phase Modulation (PM) & Angle-Duality Block Diagram"
          subtitle="Direct carrier phase modulation vs. differentiator + FM VCO synthesis and phase/integrator recovery"
          rightBadge={`Δθ = ${phaseDeviationRad.toFixed(2)} rad · Δf_eq = ${result.theoretical.equivalentFreqDeviationHz.toFixed(0)} Hz`}
          defaultSelectedId="pm_mod"
          nodes={[
            {
              id: 'src',
              title: 'Message m(t)',
              metric: sourceKind === 'audio' ? 'Audio Clip' : `${messageFrequency} Hz`,
              subtext: sourceKind === 'audio' ? 'Baseband' : waveform.replace('_', ' '),
              formula: 'Δφ(t) = kp·m(t)',
              glyph: 'wave',
              tone: 'slate',
              arrowLabel: 'm(t)',
              arrowSubLabel: `fm=${messageFrequency}Hz`,
              detailTitle: '1. Baseband Message Source',
              detailText: `Drives phase deviation Δφ(t) = kp·m(t) directly without integration.`,
            },
            {
              id: 'pm_mod',
              title: activeGenMeta.shortName,
              metric: `Δθ = ${phaseDeviationRad.toFixed(2)} rad`,
              subtext: generationMethod === 'indirect_armstrong_pm' ? `×${armstrongMultiplierN} Mult` : `fc = ${carrierFrequency} Hz`,
              formula: generationMethod === 'indirect_armstrong_pm' ? 'd/dt → NBFM ×N' : 'Ac·cos(ωc t + kp·m)',
              glyph: generationMethod === 'indirect_armstrong_pm' ? 'diff' : 'vco',
              tone: 'sky',
              arrowLabel: 's_PM(t)',
              arrowSubLabel: `Δθ=${phaseDeviationRad.toFixed(1)} rad`,
              detailTitle: `2. ${activeGenMeta.name}`,
              detailText: activeGenMeta.theorySummary,
            },
            {
              id: 'bpf',
              title: 'RF BPF + Limiter',
              metric: `B_T ≈ ${result.theoretical.carsonBandwidthHz.toFixed(0)} Hz`,
              subtext: `Δf_eq = ${result.theoretical.equivalentFreqDeviationHz.toFixed(0)} Hz`,
              formula: 'B_T = 2(Δθ+1)·fm',
              glyph: 'bpf',
              tone: 'violet',
              arrowLabel: 'RF',
              arrowSubLabel: 'Const. Env.',
              detailTitle: '3. Angle-Modulated Passband Channel',
              detailText: `Constant-envelope PM spectrum spans Carson bandwidth 2(Δθ + 1)·fm = ${result.theoretical.carsonBandwidthHz.toFixed(0)} Hz.`,
            },
            {
              id: 'pm_demod',
              title: activeDemodMeta.shortName,
              metric: phaseErrorDeg !== 0 || freqOffsetHz !== 0 ? `Δφ=${phaseErrorDeg}° Δf=${freqOffsetHz}Hz` : 'Phase Sync',
              subtext: `r = ${result.measured.reconstructionCorrelation.toFixed(3)}`,
              formula: demodulatorType === 'pm_limiter_integrator' ? 'FM Discrim + ∫dt' : '(1/kp)·unwrap ∠z',
              glyph: demodulatorType === 'pm_limiter_integrator' ? 'integ' : 'lpf',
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
            freqHint="Increasing f_m increases Δf_eq and Carson bandwidth linearly in PM."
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
              label="Phase Multiplier Factor (N)"
              value={armstrongMultiplierN}
              min={1}
              max={16}
              step={1}
              unit="×"
              onChange={setArmstrongMultiplierN}
              hint={`NBPM Δθ_NB = Δθ/N = ${(phaseDeviationRad / armstrongMultiplierN).toFixed(3)} rad`}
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
                ? 's(t) = A_c cos[2πf_c t + Δθ cos(2πf_m t)]'
                : 's(t) = A_c cos[2πf_c t + k_p·m(t)]'}
            </div>
            <div className="text-slate-500 mt-1">
              {phaseDeviationRad < 0.5 ? 'Narrowband PM (Δθ < 0.5 rad)' : 'Wideband PM (Δθ ≥ 0.5 rad)'} · Δθ ={' '}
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
            hint={`Equivalent peak freq deviation Δf_eq = Δθ · W = ${equivFreqDevHz.toFixed(1)} Hz`}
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

          {showCoherentPhaseCtrl && (
            <div className="pt-3 border-t border-slate-200 space-y-3">
              <div className="text-xs font-semibold text-slate-800">
                Receiver Phase Reference (Unwrapped φ)
              </div>
              <SliderControl
                label="LO Frequency Drift (Δf_LO)"
                value={freqOffsetHz}
                min={-30}
                max={30}
                step={2}
                unit="Hz"
                onChange={setFreqOffsetHz}
                hint="Notice Discriminator+Integrator tolerates small frequency drift while direct φ(t) tilts."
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
                  <span className="font-semibold text-slate-900">Active PM Chain:</span>{' '}
                  <span className="font-medium text-sky-700">
                    {activeGenMeta.name}
                    {generationMethod === 'indirect_armstrong_pm' ? ` (×${armstrongMultiplierN})` : ''}
                  </span>{' '}
                  → <span className="font-medium text-emerald-700">{activeDemodMeta.name}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setLabView('compare')}
                  className="text-xs font-medium text-sky-700 hover:text-sky-900 whitespace-nowrap"
                >
                  Compare PM Tx / Rx methods →
                </button>
              </div>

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
                  subtitle={`${activeGenMeta.shortName} · ${result.message.label}`}
                  description="Shows s(t) = Ac cos[2πfct + kp·m(t)] with constant peak amplitude. Carrier phase directly mirrors m(t)."
                  xLabel="Time (s)"
                  yLabel="Amplitude (V)"
                  defaultXRange={
                    sourceKind === 'audio' ? [0, duration] : [0, Math.min(duration, 2 / messageFrequency)]
                  }
                  traces={[
                    {
                      id: 'pm',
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
                  title="Phase Deviation Δφ(t) & Original Message m(t)"
                  subtitle={`Δθ = ±${phaseDeviationRad.toFixed(2)} rad · Δf_eq = ±${equivFreqDevHz.toFixed(1)} Hz`}
                  description="Overlays carrier phase deviation Δφ(t) (purple) against modulating message m(t) (dashed black)."
                  xLabel="Time (s)"
                  yLabel="Amplitude / Phase (V, rad)"
                  defaultXRange={
                    sourceKind === 'audio'
                      ? [0, duration]
                      : [0, Math.min(duration, 2.5 / messageFrequency)]
                  }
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
                  description="Compares numerical FFT magnitude spectrum (black) with theoretical Bessel sidebands Ac|Jn(Δθ)| (red) at fc ± n·fm."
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
                      measured: `2(${equivFreqDevHz.toFixed(0)} + ${effectiveMsgBw.toFixed(0)}) = ${result.theoretical.carsonBandwidthHz.toFixed(0)} Hz`,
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
                    Bessel-Spectrum Explorer{!isSingleTone ? ' (Single-Tone Reference)' : ''}: J_n(Δθ = {phaseDeviationRad.toFixed(2)})
                  </h3>
                  <p className="text-[11px] text-slate-500 mb-2.5">
                    {isSingleTone
                      ? 'Like FM, single-tone PM sidebands follow A_c|J_n(Δθ)| at f_c ± n·f_m.'
                      : `Reference Bessel lines for a pure tone at f_m = ${messageFrequency} Hz; multi-harmonic waveforms generate intermodulation sidebands.`}
                  </p>
                  <div className="max-h-[260px] overflow-auto">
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

          {labView === 'compare' && (
            <>
              <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-700">
                  <span className="font-semibold text-slate-900">PM Method Comparison:</span>{' '}
                  {compareFocus === 'generation'
                    ? `Comparing Direct Phase vs Indirect NBPM (×${armstrongMultiplierN}) on identical Δθ = ${phaseDeviationRad.toFixed(2)} rad.`
                    : `Comparing Unwrapped Analytic Phase vs Limiter-Discriminator + Integrator on the exact same PM buffer.`}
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
                      title="Tx Spectra: Direct PM vs Indirect ×N"
                      subtitle={`Δθ = ${phaseDeviationRad.toFixed(2)} rad · Δθ_NB = ${(phaseDeviationRad / armstrongMultiplierN).toFixed(3)} rad`}
                      description="Compares spectral sidebands between Direct PM and Indirect NBPM + ×N frequency multiplier."
                      xLabel="Frequency (Hz)"
                      yLabel="Magnitude (V)"
                      defaultXRange={[
                        Math.max(0, carrierFrequency - 2 * (equivFreqDevHz + messageFrequency)),
                        Math.min(
                          samplingRate / 2,
                          carrierFrequency + 2 * (equivFreqDevHz + messageFrequency)
                        ),
                      ]}
                      height={235}
                      traces={genComparison.entries.map((entry, idx) => ({
                        id: `pm_gen_sp_${entry.generationMethod}`,
                        label: GENERATION_METHOD_CATALOG[entry.generationMethod].shortName,
                        x: entry.result.transmittedSpectrum.frequencies,
                        y: entry.result.transmittedSpectrum.magnitudes,
                        color: TRACE_COLORS[idx % TRACE_COLORS.length],
                        lineWidth: 1.6,
                      }))}
                    />

                    <SignalPlot
                      title="Recovered Message: Direct vs Indirect PM"
                      subtitle={`Demodulated via ${activeDemodMeta.shortName}`}
                      description="Decrease Multiplier N with large Δθ to observe phase-compression distortion in indirect quadrature synthesis."
                      xLabel="Time (s)"
                      yLabel="Amplitude (V)"
                      height={235}
                      traces={[
                        {
                          id: 'orig_pm_g',
                          label: 'Original m(t)',
                          x: genComparison.message.time,
                          y: genComparison.message.samples,
                          color: '#0F172A',
                          lineWidth: 2,
                        },
                        ...genComparison.entries.map((entry, idx) => ({
                          id: `pm_gen_rec_${entry.generationMethod}`,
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
                      Select Your Preferred PM Generation Method
                    </h3>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500 text-left">
                            <th className="py-2 pr-3 font-medium">PM Generation Method</th>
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
                      title="Recovered Waveforms: Analytic Phase vs Discriminator+Integrator"
                      subtitle="Both detectors process the exact same received r(t) buffer"
                      description="Compare direct unwrapped phase recovery against FM discriminator + integration (which avoids static phase ramps when LO drifts slightly)."
                      xLabel="Time (s)"
                      yLabel="Amplitude (V)"
                      height={235}
                      traces={[
                        {
                          id: 'orig_pm_d',
                          label: 'Original m(t)',
                          x: demodComparison.message.time,
                          y: demodComparison.message.samples,
                          color: '#0F172A',
                          lineWidth: 2,
                        },
                        ...demodComparison.entries
                          .filter((e) => e.recovered !== null)
                          .map((entry, idx) => ({
                            id: `pm_dm_rec_${entry.demodulatorType}`,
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
                      subtitle="Smaller magnitude indicates higher phase tracking accuracy"
                      description="Displays m̂(t) − m(t) across both PM demodulators."
                      xLabel="Time (s)"
                      yLabel="Error (V)"
                      height={235}
                      traces={demodComparison.entries
                        .filter((e) => e.recovered !== null)
                        .map((entry, idx) => ({
                          id: `pm_dm_err_${entry.demodulatorType}`,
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
                      Select Your Preferred PM Demodulation Method
                    </h3>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500 text-left">
                            <th className="py-2 pr-3 font-medium">PM Demodulator Topology</th>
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
