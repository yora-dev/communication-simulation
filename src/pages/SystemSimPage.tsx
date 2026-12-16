import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, BookOpen, Download, Play, RotateCcw, Upload } from 'lucide-react';
import { runEndToEndSimulation } from '../channel/endToEnd';
import { AudioPlayerBar } from '../components/AudioPlayerBar';
import { BlockDiagramCard } from '../components/BlockDiagramCard';
import { SelectControl, SliderControl, ValidationBanner } from '../components/ControlDeck';
import { MeasurementsPanel } from '../components/MeasurementsPanel';
import { SignalPlot } from '../components/SignalPlot';
import {
  AUDIO_BASEBAND_RATE_HZ,
  AUDIO_CARRIER_FREQ_HZ,
  AUDIO_MAX_DURATION_SEC,
  runAudioCommunicationPipeline,
  validateAndDecodeAudioFile,
  type AudioTransmissionResult,
  type DecodedAudioClip,
} from '../media/audioPipeline';
import { buildSampleVoiceBandWavFile } from '../media/audioSnippet';
import {
  DEMODULATOR_CATALOG,
  DEMODULATOR_ORDER,
  GENERATION_METHOD_CATALOG,
  MODULATION_CATALOG,
  MODULATION_ORDER,
  getCompatibleDemodulators,
  getDefaultDemodulator,
  getDefaultGenerationMethod,
  getGenerationMethodsForMod,
  validateModDemodCompatibility,
} from '../modulation/registry';
import type {
  DemodulatorKind,
  ModulationGenerationMethod,
  SelectionInteractionMode,
  SystemModulationType,
  WaveformKind,
} from '../types/signal';
import {
  exportExperimentJson,
  exportSignalsToCsv,
  exportSpectrumToCsv,
  validateSamplingParameters,
} from '../utils/validation';

export interface SystemSimPreset {
  waveform?: WaveformKind;
  dutyCycle?: number;
  messageFrequency?: number;
  modulationType?: SystemModulationType;
  generationMethod?: ModulationGenerationMethod;
  armstrongMultiplierN?: number;
  demodulatorType?: DemodulatorKind;
  carrierAmplitude?: number;
  carrierFrequency?: number;
  amModulationIndex?: number;
  vsbVestigeRatio?: number;
  fmFrequencyDeviationHz?: number;
  pmPhaseDeviationRad?: number;
  rcTimeConstantMs?: number;
  phaseErrorDeg?: number;
  freqOffsetHz?: number;
  pllLoopBwHz?: number;
  attenuationDb?: number;
  snrDb?: number;
  noiseEnabled?: boolean;
  seed?: number;
  samplingRate?: number;
  duration?: number;
}

type SourceMode = 'waveform' | 'audio';

export const SystemSimPage: React.FC<{ preset?: SystemSimPreset | null }> = ({ preset }) => {
  const [interactionMode, setInteractionMode] = useState<SelectionInteractionMode>('guided');
  const [sourceMode, setSourceMode] = useState<SourceMode>('waveform');

  // Synthetic message controls
  const [waveform, setWaveform] = useState<WaveformKind>('sinusoid');
  const [messageAmplitude, setMessageAmplitude] = useState(1.0);
  const [messageFrequency, setMessageFrequency] = useState(100);
  const [dutyCycle, setDutyCycle] = useState(0.3);

  // Uploaded audio controls
  const [audioClip, setAudioClip] = useState<DecodedAudioClip | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [audioLoading, setAudioLoading] = useState(false);
  const [audioRunning, setAudioRunning] = useState(false);
  const [audioProgress, setAudioProgress] = useState(0);
  const [audioResult, setAudioResult] = useState<AudioTransmissionResult | null>(null);
  const [origAudioUrl, setOrigAudioUrl] = useState<string | null>(null);
  const [recAudioUrl, setRecAudioUrl] = useState<string | null>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const audioAbortRef = useRef<AbortController | null>(null);
  const origAudioRef = useRef<HTMLAudioElement>(null);
  const recAudioRef = useRef<HTMLAudioElement>(null);

  // Modulation & Demodulation method selection
  const [modulationType, setModulationType] = useState<SystemModulationType>('am_conventional');
  const [generationMethod, setGenerationMethod] =
    useState<ModulationGenerationMethod>('direct_product');
  const [armstrongMultiplierN, setArmstrongMultiplierN] = useState(8);
  const [demodulatorType, setDemodulatorType] = useState<DemodulatorKind>('envelope_analytic');
  const [carrierAmplitude, setCarrierAmplitude] = useState(1.0);
  const [carrierFrequency, setCarrierFrequency] = useState(1500);
  const [amModulationIndex, setAmModulationIndex] = useState(0.8);
  const [vsbVestigeRatio, setVsbVestigeRatio] = useState(0.3);
  const [fmFrequencyDeviationHz, setFmFrequencyDeviationHz] = useState(320);
  const [pmPhaseDeviationRad, setPmPhaseDeviationRad] = useState(2.0);

  // Receiver tuning controls
  const [rcTimeConstantMs, setRcTimeConstantMs] = useState(2.5);
  const [phaseErrorDeg, setPhaseErrorDeg] = useState(0);
  const [freqOffsetHz, setFreqOffsetHz] = useState(0);
  const [pllLoopBwHz, setPllLoopBwHz] = useState(240);
  const [lpfCutoffFactor, setLpfCutoffFactor] = useState(1.0);
  const [agcEnabled, setAgcEnabled] = useState(true);

  // Channel controls
  const [attenuationDb, setAttenuationDb] = useState(6);
  const [snrDb, setSnrDb] = useState(18);
  const [noiseEnabled, setNoiseEnabled] = useState(true);
  const [seed, setSeed] = useState(101);

  const [samplingRate, setSamplingRate] = useState(20000);
  const [duration, setDuration] = useState(0.08);
  const [stageView, setStageView] = useState<'time' | 'spectrum'>('time');

  useEffect(() => {
    if (!preset) return;
    if (preset.waveform) setWaveform(preset.waveform);
    if (preset.dutyCycle !== undefined) setDutyCycle(preset.dutyCycle);
    if (preset.messageFrequency !== undefined) setMessageFrequency(preset.messageFrequency);
    if (preset.modulationType) {
      setModulationType(preset.modulationType);
      setGenerationMethod(
        preset.generationMethod ?? getDefaultGenerationMethod(preset.modulationType)
      );
      setDemodulatorType(preset.demodulatorType ?? getDefaultDemodulator(preset.modulationType));
    } else {
      if (preset.generationMethod) setGenerationMethod(preset.generationMethod);
      if (preset.demodulatorType) setDemodulatorType(preset.demodulatorType);
    }
    if (preset.armstrongMultiplierN !== undefined)
      setArmstrongMultiplierN(preset.armstrongMultiplierN);
    if (preset.carrierAmplitude !== undefined) setCarrierAmplitude(preset.carrierAmplitude);
    if (preset.carrierFrequency !== undefined) setCarrierFrequency(preset.carrierFrequency);
    if (preset.amModulationIndex !== undefined) setAmModulationIndex(preset.amModulationIndex);
    if (preset.vsbVestigeRatio !== undefined) setVsbVestigeRatio(preset.vsbVestigeRatio);
    if (preset.fmFrequencyDeviationHz !== undefined)
      setFmFrequencyDeviationHz(preset.fmFrequencyDeviationHz);
    if (preset.pmPhaseDeviationRad !== undefined)
      setPmPhaseDeviationRad(preset.pmPhaseDeviationRad);
    if (preset.rcTimeConstantMs !== undefined) setRcTimeConstantMs(preset.rcTimeConstantMs);
    if (preset.phaseErrorDeg !== undefined) setPhaseErrorDeg(preset.phaseErrorDeg);
    if (preset.freqOffsetHz !== undefined) setFreqOffsetHz(preset.freqOffsetHz);
    if (preset.pllLoopBwHz !== undefined) setPllLoopBwHz(preset.pllLoopBwHz);
    if (preset.attenuationDb !== undefined) setAttenuationDb(preset.attenuationDb);
    if (preset.snrDb !== undefined) setSnrDb(preset.snrDb);
    if (preset.noiseEnabled !== undefined) setNoiseEnabled(preset.noiseEnabled);
    if (preset.seed !== undefined) setSeed(preset.seed);
    if (preset.samplingRate !== undefined) setSamplingRate(preset.samplingRate);
    if (preset.duration !== undefined) setDuration(preset.duration);
  }, [preset]);

  useEffect(() => {
    return () => {
      if (origAudioUrl) URL.revokeObjectURL(origAudioUrl);
    };
  }, [origAudioUrl]);

  useEffect(() => {
    return () => {
      if (recAudioUrl) URL.revokeObjectURL(recAudioUrl);
    };
  }, [recAudioUrl]);

  useEffect(() => {
    return () => {
      audioAbortRef.current?.abort();
    };
  }, []);

  const handleModulationChange = (nextMod: SystemModulationType) => {
    setModulationType(nextMod);
    const allowedGens = getGenerationMethodsForMod(nextMod).map((g) => g.id);
    if (!allowedGens.includes(generationMethod)) {
      setGenerationMethod(getDefaultGenerationMethod(nextMod));
    }
    if (interactionMode === 'guided') {
      const compatibleList = MODULATION_CATALOG[nextMod].compatibleDemodulators;
      if (!compatibleList.includes(demodulatorType)) {
        setDemodulatorType(getDefaultDemodulator(nextMod));
      }
    }
  };

  const handleInteractionModeChange = (nextMode: SelectionInteractionMode) => {
    setInteractionMode(nextMode);
    if (nextMode === 'guided') {
      const compatibleList = MODULATION_CATALOG[modulationType].compatibleDemodulators;
      if (!compatibleList.includes(demodulatorType)) {
        setDemodulatorType(getDefaultDemodulator(modulationType));
      }
    }
  };

  const handleReset = () => {
    audioAbortRef.current?.abort();
    setInteractionMode('guided');
    setSourceMode('waveform');
    setWaveform('sinusoid');
    setMessageAmplitude(1.0);
    setMessageFrequency(100);
    setDutyCycle(0.3);
    setAudioClip(null);
    setAudioResult(null);
    setAudioError(null);
    if (audioInputRef.current) audioInputRef.current.value = '';
    setModulationType('am_conventional');
    setGenerationMethod('direct_product');
    setArmstrongMultiplierN(8);
    setDemodulatorType('envelope_analytic');
    setCarrierAmplitude(1.0);
    setCarrierFrequency(1500);
    setAmModulationIndex(0.8);
    setVsbVestigeRatio(0.3);
    setFmFrequencyDeviationHz(320);
    setPmPhaseDeviationRad(2.0);
    setRcTimeConstantMs(2.5);
    setPhaseErrorDeg(0);
    setFreqOffsetHz(0);
    setPllLoopBwHz(240);
    setLpfCutoffFactor(1.0);
    setAgcEnabled(true);
    setAttenuationDb(6);
    setSnrDb(18);
    setNoiseEnabled(true);
    setSeed(101);
    setSamplingRate(20000);
    setDuration(0.08);
  };

  const compatibility = useMemo(
    () =>
      validateModDemodCompatibility(modulationType, demodulatorType, {
        amModulationIndex,
        vsbVestigeRatio,
        fmFrequencyDeviationHz,
        pmPhaseDeviationRad,
        phaseErrorDeg,
        freqOffsetHz,
        rcTimeConstantMs,
        carrierFrequencyHz: sourceMode === 'audio' ? AUDIO_CARRIER_FREQ_HZ : carrierFrequency,
        messageFrequencyHz: sourceMode === 'audio' ? 3400 : messageFrequency,
      }),
    [
      modulationType,
      demodulatorType,
      amModulationIndex,
      vsbVestigeRatio,
      fmFrequencyDeviationHz,
      pmPhaseDeviationRad,
      phaseErrorDeg,
      freqOffsetHz,
      rcTimeConstantMs,
      sourceMode,
      carrierFrequency,
      messageFrequency,
    ]
  );

  const validationIssues = useMemo(() => {
    const base =
      sourceMode === 'waveform'
        ? validateSamplingParameters({
            signalFreqHz: messageFrequency,
            carrierFreqHz: carrierFrequency,
            samplingRateHz: samplingRate,
            durationSec: duration,
            dutyCycle: waveform === 'rectangular_pulse' ? dutyCycle : undefined,
          })
        : [];
    if (
      modulationType === 'fm' &&
      sourceMode === 'waveform' &&
      carrierFrequency + fmFrequencyDeviationHz + messageFrequency >= samplingRate / 2
    ) {
      base.push({
        severity: 'warning',
        code: 'CARSON_NYQUIST',
        message: `Carson FM upper sideband (${carrierFrequency + fmFrequencyDeviationHz + messageFrequency} Hz) approaches Nyquist (${samplingRate / 2} Hz).`,
      });
    }
    return base;
  }, [
    sourceMode,
    messageFrequency,
    carrierFrequency,
    samplingRate,
    duration,
    waveform,
    dutyCycle,
    modulationType,
    fmFrequencyDeviationHz,
  ]);

  const hasFatal = validationIssues.some((v) => v.severity === 'error');

  // Waveform End-to-End Run (blocked strictly if incompatible!)
  const sim = useMemo(() => {
    if (sourceMode !== 'waveform' || hasFatal || !compatibility.compatible) return null;
    try {
      return runEndToEndSimulation({
        waveform,
        messageAmplitude,
        messageFrequency,
        dutyCycle,
        modulationType,
        generationMethod,
        armstrongMultiplierN,
        demodulatorType,
        carrierAmplitude,
        carrierFrequency,
        amModulationIndex,
        vsbVestigeRatio,
        fmFrequencyDeviationHz,
        pmPhaseDeviationRad,
        attenuationDb,
        snrDb,
        noiseEnabled,
        seed,
        samplingRate,
        duration,
        rcTimeConstantMs,
        phaseErrorDeg,
        freqOffsetHz,
        pllLoopBwHz,
        lpfCutoffFactor,
        agcEnabled,
      });
    } catch {
      return null;
    }
  }, [
    sourceMode,
    hasFatal,
    compatibility.compatible,
    waveform,
    messageAmplitude,
    messageFrequency,
    dutyCycle,
    modulationType,
    generationMethod,
    armstrongMultiplierN,
    demodulatorType,
    carrierAmplitude,
    carrierFrequency,
    amModulationIndex,
    vsbVestigeRatio,
    fmFrequencyDeviationHz,
    pmPhaseDeviationRad,
    attenuationDb,
    snrDb,
    noiseEnabled,
    seed,
    samplingRate,
    duration,
    rcTimeConstantMs,
    phaseErrorDeg,
    freqOffsetHz,
    pllLoopBwHz,
    lpfCutoffFactor,
    agcEnabled,
  ]);

  // Audio End-to-End Run through exact user-selected Modulator + Demodulator
  const executeAudioLink = async (clipToRun: DecodedAudioClip) => {
    if (!compatibility.compatible) {
      setAudioResult(null);
      return;
    }
    audioAbortRef.current?.abort();
    const ctrl = new AbortController();
    audioAbortRef.current = ctrl;
    setAudioRunning(true);
    setAudioProgress(0);
    setAudioError(null);

    try {
      const res = await runAudioCommunicationPipeline(
        clipToRun,
        {
          modulationType,
          generationMethod,
          armstrongMultiplierN,
          demodulatorType,
          carrierAmplitude,
          amModulationIndex,
          vsbVestigeRatio,
          fmFrequencyDeviationHz: Math.max(400, fmFrequencyDeviationHz * 4),
          pmPhaseDeviationRad,
          attenuationDb,
          snrDb,
          noiseEnabled,
          agcEnabled,
          seed,
          rcTimeConstantMs,
          phaseErrorDeg,
          freqOffsetHz,
          pllLoopBwHz,
        },
        (pct) => setAudioProgress(pct),
        ctrl.signal
      );
      if (ctrl.signal.aborted) return;
      setOrigAudioUrl(URL.createObjectURL(res.originalWavBlob));
      setRecAudioUrl(URL.createObjectURL(res.recoveredWavBlob));
      setAudioResult(res);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setAudioError((err as Error).message || 'Audio link execution failed.');
      }
    } finally {
      if (audioAbortRef.current === ctrl) setAudioRunning(false);
    }
  };

  const handleAudioFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setAudioLoading(true);
    setAudioError(null);
    setAudioResult(null);
    try {
      const decoded = await validateAndDecodeAudioFile(file);
      setAudioClip(decoded);
      setAudioLoading(false);
      if (compatibility.compatible) {
        await executeAudioLink(decoded);
      }
    } catch (err) {
      setAudioLoading(false);
      setAudioError((err as Error).message || 'Could not decode audio file.');
    }
  };

  const modMeta = MODULATION_CATALOG[modulationType];
  const genMethods = getGenerationMethodsForMod(modulationType);
  const genMeta = GENERATION_METHOD_CATALOG[generationMethod] ?? genMethods[0];
  const demodMeta = DEMODULATOR_CATALOG[demodulatorType];
  const compatibleDemods = getCompatibleDemodulators(modulationType);

  const audioWaveOverlay = useMemo(() => {
    if (!audioResult) return null;
    const orig = audioResult.originalBaseband;
    const rec = audioResult.recoveredBaseband;
    const n = orig.samples.length;
    const stride = Math.max(1, Math.ceil(n / 3600));
    const t: number[] = [];
    const o: number[] = [];
    const r: number[] = [];
    for (let i = 0; i < n; i += stride) {
      t.push(orig.time[i]);
      o.push(orig.samples[i]);
      r.push(rec.samples[i]);
    }
    return { t, o, r };
  }, [audioResult]);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg px-4 py-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            Custom End-to-End Communication Chain
          </h1>
          <p className="text-xs text-slate-500">
            Choose modulation &amp; demodulation methods in Guided or Manual mode and simulate synthetic
            waveforms or uploaded audio end-to-end
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
            <button
              type="button"
              onClick={() => handleInteractionModeChange('guided')}
              className={`px-2.5 sm:px-3 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 ${
                interactionMode === 'guided' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Mode A: Guided
            </button>
            <button
              type="button"
              onClick={() => handleInteractionModeChange('manual')}
              className={`px-2.5 sm:px-3 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 ${
                interactionMode === 'manual' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Mode B: Manual
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
            <button
              type="button"
              onClick={() => setStageView('time')}
              className={`px-2.5 sm:px-3 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 ${
                stageView === 'time' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Time Waveforms
            </button>
            <button
              type="button"
              onClick={() => setStageView('spectrum')}
              className={`px-2.5 sm:px-3 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 ${
                stageView === 'spectrum' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Frequency Spectra
            </button>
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
      {audioError && (
        <ValidationBanner
          messages={[{ severity: 'error', code: 'SYS_AUDIO_ERR', message: audioError }]}
        />
      )}

      <BlockDiagramCard
        title="End-to-End Analog Communication System Block Diagram"
        subtitle="Complete Tx → Attenuating AWGN Channel → Rx pipeline reflecting your selected modulation and demodulation methods"
        rightBadge={
          compatibility.compatible
            ? sim
              ? `B_T = ${sim.bandwidthEstimateHz.toFixed(0)} Hz · r = ${sim.reconstructionCorrelation.toFixed(3)}`
              : 'Audio Pipeline Ready'
            : 'Incompatible Tx / Rx Pair'
        }
        defaultSelectedId="mod"
        nodes={[
          {
            id: 'src',
            title: sourceMode === 'audio' ? 'Audio Source' : 'Signal Source',
            metric: sourceMode === 'audio' ? (audioClip ? `${audioClip.durationSec.toFixed(1)} s Clip` : 'Upload WAV/MP3') : `${messageFrequency} Hz`,
            subtext: sourceMode === 'audio' ? 'Baseband' : waveform.replace('_', ' '),
            formula: sourceMode === 'audio' ? 'Baseband Audio' : `Am = ${messageAmplitude.toFixed(1)} V`,
            glyph: 'wave',
            tone: 'slate',
            arrowLabel: 'm(t)',
            arrowSubLabel: sourceMode === 'audio' ? 'audio' : `${messageFrequency}Hz`,
            detailTitle: '1. Information Source m(t)',
            detailText:
              sourceMode === 'audio'
                ? 'Uses real decoded audio samples from your uploaded clip.'
                : `Generates ${waveform.replace('_', ' ')} baseband message at ${messageFrequency} Hz (${messageAmplitude.toFixed(1)} V).`,
          },
          {
            id: 'mod',
            title: modMeta.shortName,
            metric: genMeta.shortName,
            subtext: `fc = ${carrierFrequency} Hz`,
            formula: sim ? `B_T ≈ ${sim.bandwidthEstimateHz.toFixed(0)} Hz` : 'RF Upconversion',
            glyph: modulationType === 'fm' || modulationType === 'pm' ? 'vco' : 'oscillator',
            tone: 'sky',
            arrowLabel: 's(t)',
            arrowSubLabel: `fc=${carrierFrequency}Hz`,
            detailTitle: `2. Transmitter: ${modMeta.name} (${genMeta.name})`,
            detailText: genMeta.theorySummary,
          },
          {
            id: 'atten',
            title: 'Channel Loss',
            metric: `-${attenuationDb} dB`,
            subtext: `G = ${Math.pow(10, -attenuationDb / 20).toFixed(3)}`,
            formula: 'G = 10^(-L_dB/20)',
            glyph: 'amp',
            tone: 'slate',
            arrowLabel: 'G·s(t)',
            arrowSubLabel: `-${attenuationDb} dB`,
            detailTitle: '3. Propagation Attenuation',
            detailText: `Attenuates transmitted waveform by ${attenuationDb} dB before noise injection.`,
          },
          {
            id: 'awgn',
            title: 'AWGN',
            kind: 'summer',
            metric: noiseEnabled ? `SNR ${snrDb} dB` : 'Noise OFF',
            formula: 'r(t) = G·s(t) + n(t)',
            tone: noiseEnabled ? 'amber' : 'slate',
            arrowLabel: 'r(t)',
            arrowSubLabel: noiseEnabled ? `${snrDb} dB` : 'clean',
            detailTitle: '4. Channel AWGN Addition',
            detailText: noiseEnabled
              ? `Adds deterministic seeded AWGN (seed #${seed}) calibrated to ${snrDb} dB channel SNR.`
              : 'AWGN disabled (noise-free propagation).',
          },
          {
            id: 'rx',
            title: demodMeta.shortName,
            metric: agcEnabled ? 'AGC + LPF' : 'Direct + LPF',
            subtext: compatibility.compatible ? (sim ? `RMSE ${sim.reconstructionRmse.toFixed(3)}` : 'Audio Rx') : 'Blocked',
            formula: `LPF ×${lpfCutoffFactor.toFixed(2)}`,
            glyph: demodulatorType.startsWith('envelope') ? 'diode' : demodulatorType === 'fm_pll' || demodulatorType === 'costas_coherent' ? 'pll' : 'lpf',
            tone: compatibility.compatible ? 'emerald' : 'rose',
            detailTitle: `5. Receiver: ${demodMeta.name}`,
            detailText: compatibility.compatible
              ? `${demodMeta.theorySummary} Followed by baseband LPF (cutoff ×${lpfCutoffFactor.toFixed(2)}).`
              : compatibility.reason,
          },
        ]}
        sideBranches={[
          {
            id: 'awgn_src',
            targetNodeId: 'awgn',
            title: 'AWGN Noise Gen',
            metric: noiseEnabled ? `Seed #${seed}` : 'Muted',
            subtext: noiseEnabled ? `Target ${snrDb} dB` : 'σ = 0',
            glyph: 'noise',
            tone: noiseEnabled ? 'amber' : 'slate',
            detailTitle: 'Seeded Gaussian Noise Source',
            detailText: `Injects white Gaussian noise across Nyquist bandwidth [0, fs/2] with seed ${seed}.`,
          },
        ]}
      />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left Control Deck */}
        <div className="xl:col-span-4 space-y-4 bg-white border border-slate-200 rounded-lg p-4">
          {/* 1. Source */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-800">1. Message Source</h3>
              <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded text-[11px]">
                <button
                  type="button"
                  onClick={() => setSourceMode('waveform')}
                  className={`px-2 py-0.5 rounded font-medium ${
                    sourceMode === 'waveform' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Waveform
                </button>
                <button
                  type="button"
                  onClick={() => setSourceMode('audio')}
                  className={`px-2 py-0.5 rounded font-medium ${
                    sourceMode === 'audio' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Uploaded Audio
                </button>
              </div>
            </div>

            {sourceMode === 'waveform' ? (
              <>
                <SelectControl
                  label="Baseband Waveform"
                  value={waveform}
                  onChange={setWaveform}
                  options={[
                    { value: 'sinusoid', label: 'Sine Wave' },
                    { value: 'cosine', label: 'Cosine Wave' },
                    { value: 'square', label: 'Square Wave (Bipolar)' },
                    { value: 'sawtooth', label: 'Sawtooth Wave' },
                    { value: 'triangular', label: 'Triangular Wave' },
                    { value: 'rectangular_pulse', label: 'Bipolar Rectangular Pulse' },
                  ]}
                />
                <SliderControl
                  label="Message Amplitude"
                  value={messageAmplitude}
                  min={0.2}
                  max={3.0}
                  step={0.1}
                  unit="V"
                  onChange={setMessageAmplitude}
                />
                <SliderControl
                  label="Message Frequency (f_m)"
                  value={messageFrequency}
                  min={20}
                  max={350}
                  step={10}
                  unit="Hz"
                  onChange={setMessageFrequency}
                />
                {waveform === 'rectangular_pulse' && (
                  <SliderControl
                    label="Pulse Duty Cycle"
                    value={Math.round(dutyCycle * 100)}
                    min={10}
                    max={90}
                    step={5}
                    unit="%"
                    onChange={(v) => setDutyCycle(v / 100)}
                  />
                )}
              </>
            ) : (
              <div className="space-y-2">
                <label className="flex flex-col items-center justify-center gap-1 border border-dashed border-slate-300 rounded-md p-3 bg-slate-50 hover:bg-slate-100/70 cursor-pointer text-center">
                  <Upload className="w-4 h-4 text-sky-600" />
                  <span className="text-xs font-medium text-slate-800">
                    Upload Audio (WAV, MP3, OGG, M4A)
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Max {AUDIO_MAX_DURATION_SEC} s · Passband carrier {(AUDIO_CARRIER_FREQ_HZ / 1000).toFixed(0)} kHz
                  </span>
                  <input
                    ref={audioInputRef}
                    type="file"
                    accept="audio/*"
                    className="hidden"
                    onChange={(e) => handleAudioFileSelected(e.target.files?.[0])}
                  />
                </label>

                <button
                  type="button"
                  disabled={audioLoading || audioRunning}
                  onClick={() => handleAudioFileSelected(buildSampleVoiceBandWavFile())}
                  className="w-full py-1.5 px-3 text-xs font-medium border border-slate-200 rounded text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Load Built-In 2.4 s Voice-Band Test WAV
                </button>

                {audioClip && (
                  <div className="p-2.5 rounded border border-slate-200 bg-slate-50 text-xs space-y-1">
                    <div className="font-semibold text-slate-900 truncate">{audioClip.fileName}</div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-600">
                      {audioClip.durationSec.toFixed(2)} s · {audioClip.originalSampleRate} Hz →{' '}
                      {AUDIO_BASEBAND_RATE_HZ} Hz
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 2. Modulation & Generation Method Selector */}
          <div className="pt-3 border-t border-slate-200 space-y-3">
            <h3 className="text-xs font-semibold text-slate-800">
              2. Modulation &amp; Generation Method
            </h3>
            <SelectControl
              label="Modulation Scheme"
              value={modulationType}
              onChange={handleModulationChange}
              options={MODULATION_ORDER.map((m) => ({
                value: m,
                label: MODULATION_CATALOG[m].name,
              }))}
            />
            <SelectControl
              label="Generation Method (Tx Circuit)"
              value={generationMethod}
              onChange={setGenerationMethod}
              options={genMethods.map((g) => ({
                value: g.id,
                label: g.name,
              }))}
            />
            {genMeta.usesMultiplierN && (
              <SliderControl
                label="Armstrong Frequency Multiplier (N)"
                value={armstrongMultiplierN}
                min={1}
                max={16}
                step={1}
                unit="×"
                onChange={setArmstrongMultiplierN}
                hint={
                  modulationType === 'fm'
                    ? `Narrowband β_NB = β/N = ${(fmFrequencyDeviationHz / (messageFrequency * armstrongMultiplierN)).toFixed(2)} rad (keep ≤ 0.30 rad for low distortion)`
                    : `Narrowband Δθ_NB = Δθ/N = ${(pmPhaseDeviationRad / armstrongMultiplierN).toFixed(2)} rad`
                }
              />
            )}

            {sourceMode === 'waveform' && (
              <SliderControl
                label="Carrier Frequency (f_c)"
                value={carrierFrequency}
                min={500}
                max={4000}
                step={50}
                unit="Hz"
                onChange={setCarrierFrequency}
              />
            )}
            <SliderControl
              label="Carrier Amplitude (A_c)"
              value={carrierAmplitude}
              min={0.5}
              max={3.0}
              step={0.1}
              unit="V"
              onChange={setCarrierAmplitude}
            />

            {modulationType === 'fm' ? (
              <SliderControl
                label="FM Frequency Deviation (Δf)"
                value={fmFrequencyDeviationHz}
                min={50}
                max={900}
                step={10}
                unit="Hz"
                onChange={setFmFrequencyDeviationHz}
                hint={
                  sourceMode === 'audio'
                    ? `Scaled to ${(Math.max(400, fmFrequencyDeviationHz * 4) / 1000).toFixed(1)} kHz for 3.4 kHz audio`
                    : `β = Δf / f_m = ${(fmFrequencyDeviationHz / messageFrequency).toFixed(2)}`
                }
              />
            ) : modulationType === 'pm' ? (
              <SliderControl
                label="PM Phase Deviation (Δθ)"
                value={pmPhaseDeviationRad}
                min={0.2}
                max={4.5}
                step={0.1}
                unit="rad"
                onChange={setPmPhaseDeviationRad}
              />
            ) : (
              <>
                <SliderControl
                  label={
                    modulationType === 'am_conventional'
                      ? 'AM Modulation Index (μ)'
                      : 'Sideband Amplitude Scale (μ)'
                  }
                  value={amModulationIndex}
                  min={0.2}
                  max={1.6}
                  step={0.05}
                  unit=""
                  onChange={setAmModulationIndex}
                />
                {modulationType === 'am_vsb' && (
                  <SliderControl
                    label="VSB Vestige Ratio (α_v)"
                    value={vsbVestigeRatio}
                    min={0.1}
                    max={0.85}
                    step={0.05}
                    unit=""
                    onChange={setVsbVestigeRatio}
                    hint="Complementary filter H(fc−δ)+H(fc+δ)=1 over ±α_v·W."
                  />
                )}
              </>
            )}
          </div>

          {/* 3. Demodulation Method Selector */}
          <div className="pt-3 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-800">3. Demodulation Selector</h3>
              <span className="text-[11px] font-mono text-slate-500">
                {interactionMode === 'guided' ? 'Compatible only' : 'All 10 methods'}
              </span>
            </div>

            <SelectControl
              label="Demodulator Topology"
              value={demodulatorType}
              onChange={setDemodulatorType}
              options={
                interactionMode === 'guided'
                  ? compatibleDemods.map((d) => ({
                      value: d.id,
                      label:
                        d.id === modMeta.defaultDemodulator
                          ? `${d.name} (Recommended)`
                          : d.name,
                    }))
                  : DEMODULATOR_ORDER.map((id) => {
                      const d = DEMODULATOR_CATALOG[id];
                      const ok = modMeta.compatibleDemodulators.includes(id);
                      return {
                        value: id,
                        label: ok ? `${d.name} [Compatible]` : `${d.name} [Incompatible]`,
                      };
                    })
              }
            />

            {/* Receiver Controls relevant to chosen demodulator */}
            {demodMeta.controls.includes('rcTimeConstantMs') && (
              <SliderControl
                label="Diode RC Time Constant (τ)"
                value={rcTimeConstantMs}
                min={0.3}
                max={16.0}
                step={0.2}
                unit="ms"
                onChange={setRcTimeConstantMs}
              />
            )}
            {demodMeta.controls.includes('phaseErrorDeg') && (
              <SliderControl
                label="LO Phase Error (Δθ_LO)"
                value={phaseErrorDeg}
                min={-90}
                max={90}
                step={5}
                unit="deg"
                onChange={setPhaseErrorDeg}
              />
            )}
            {demodMeta.controls.includes('freqOffsetHz') && (
              <SliderControl
                label="LO Frequency Drift (Δf_LO)"
                value={freqOffsetHz}
                min={-40}
                max={40}
                step={2}
                unit="Hz"
                onChange={setFreqOffsetHz}
              />
            )}
            {demodMeta.controls.includes('pllLoopBwHz') && (
              <SliderControl
                label="Loop Filter Bandwidth"
                value={pllLoopBwHz}
                min={60}
                max={600}
                step={20}
                unit="Hz"
                onChange={setPllLoopBwHz}
              />
            )}
            <SliderControl
              label="Baseband LPF Cutoff Scale"
              value={lpfCutoffFactor}
              min={0.6}
              max={1.8}
              step={0.1}
              unit="×"
              onChange={setLpfCutoffFactor}
            />
          </div>

          {/* 4. Channel Controls */}
          <div className="pt-3 border-t border-slate-200 space-y-3">
            <h3 className="text-xs font-semibold text-slate-800">4. Channel &amp; AGC</h3>
            <SliderControl
              label="Attenuation"
              value={attenuationDb}
              min={0}
              max={24}
              step={1}
              unit="dB"
              onChange={setAttenuationDb}
            />
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <label className="inline-flex items-center gap-2 text-slate-700">
                <input
                  type="checkbox"
                  checked={noiseEnabled}
                  onChange={(e) => setNoiseEnabled(e.target.checked)}
                />
                Enable AWGN Noise
              </label>
              <label className="inline-flex items-center gap-2 text-slate-700">
                <input
                  type="checkbox"
                  checked={agcEnabled}
                  onChange={(e) => setAgcEnabled(e.target.checked)}
                />
                Receiver AGC
              </label>
            </div>
            <SliderControl
              label="Channel SNR"
              value={snrDb}
              min={0}
              max={35}
              step={1}
              unit="dB"
              disabled={!noiseEnabled}
              onChange={setSnrDb}
            />
            <SliderControl
              label="Noise Seed"
              value={seed}
              min={1}
              max={999}
              step={1}
              unit=""
              onChange={setSeed}
            />

            {sourceMode === 'audio' && audioClip && (
              <button
                type="button"
                disabled={audioRunning || !compatibility.compatible}
                onClick={() => executeAudioLink(audioClip)}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 bg-sky-600 hover:bg-sky-700 disabled:opacity-45 text-white text-xs font-semibold rounded-md transition-colors"
              >
                <Play className="w-3.5 h-3.5" />
                {audioRunning ? `Running Audio Chain (${audioProgress}%)` : 'Run Audio Chain'}
              </button>
            )}
          </div>

          {sourceMode === 'waveform' && sim && (
            <div className="pt-3 border-t border-slate-200 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  exportSignalsToCsv('end_to_end_signals.csv', [
                    sim.message,
                    sim.transmitted,
                    sim.received,
                    sim.recovered,
                  ])
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded"
              >
                <Download className="w-3.5 h-3.5" />
                Signals CSV
              </button>
              <button
                type="button"
                onClick={() =>
                  exportSpectrumToCsv('end_to_end_rx_spectrum.csv', sim.receivedSpectrum)
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded"
              >
                <Download className="w-3.5 h-3.5" />
                RX Spectrum CSV
              </button>
              <button
                type="button"
                onClick={() =>
                  exportExperimentJson('end_to_end_report.json', {
                    modulationType,
                    demodulatorType,
                    bandwidthEstimateHz: sim.bandwidthEstimateHz,
                    requestedSnrDb: sim.channel.requestedSnrDb,
                    measuredSnrDb: sim.channel.measuredSnrDb,
                    reconstructionCorrelation: sim.reconstructionCorrelation,
                    reconstructionRmse: sim.reconstructionRmse,
                  })
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded"
              >
                <Download className="w-3.5 h-3.5" />
                Report JSON
              </button>
            </div>
          )}
        </div>

        {/* Right Workspace */}
        <div className="xl:col-span-8 space-y-4">
          {/* Active Chain Configuration Bar */}
          <div className="bg-white border border-slate-200 rounded-lg px-3 sm:px-4 py-3 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs">
            <div>
              <div className="text-[11px] text-slate-400 font-medium">1. Source</div>
              <div className="font-semibold text-slate-900 mt-0.5 truncate">
                {sourceMode === 'audio'
                  ? audioClip
                    ? audioClip.fileName
                    : 'No Audio Loaded'
                  : `${waveform.replace('_', ' ')} (${messageFrequency} Hz)`}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400 font-medium">2. Selected Modulator</div>
              <div className="font-semibold text-sky-700 mt-0.5 truncate">
                {modMeta.shortName} · {genMeta.shortName}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400 font-medium">3. Selected Demodulator</div>
              <div
                className={`font-semibold mt-0.5 truncate ${
                  compatibility.compatible ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {demodMeta.name}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400 font-medium">4. Link Validation</div>
              <div
                className={`font-semibold mt-0.5 ${
                  compatibility.severity === 'error'
                    ? 'text-rose-700'
                    : compatibility.severity === 'warning'
                      ? 'text-amber-700'
                      : 'text-emerald-700'
                }`}
              >
                {compatibility.compatible
                  ? compatibility.severity === 'warning'
                    ? 'Compatible (Warning Active)'
                    : 'Compatible & Locked'
                  : 'Blocked (Incompatible)'}
              </div>
            </div>
          </div>

          {/* Incompatible Pair Diagnostic Banner (blocks misleading plots without silent substitution) */}
          {!compatibility.compatible ? (
            <div className="bg-rose-50 border border-rose-200 rounded-lg p-5 space-y-3 text-xs text-rose-900">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                <div className="space-y-2">
                  <h2 className="text-sm font-bold text-rose-900">{compatibility.summary}</h2>
                  <p className="leading-relaxed">{compatibility.reason}</p>
                  <p className="text-rose-800">
                    <strong>Receiver Requirement:</strong> {compatibility.synchronizationNote}
                  </p>
                  <p className="text-rose-800">
                    <strong>Recommendation:</strong> {compatibility.recommendation}
                  </p>
                </div>
              </div>
              <div className="pt-1 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setDemodulatorType(getDefaultDemodulator(modulationType))}
                  className="px-3 py-1.5 bg-rose-700 hover:bg-rose-800 text-white font-medium rounded text-xs"
                >
                  Apply Compatible Demodulator ({DEMODULATOR_CATALOG[getDefaultDemodulator(modulationType)].shortName})
                </button>
              </div>
            </div>
          ) : (
            compatibility.warningNote && (
              <ValidationBanner
                messages={[
                  {
                    severity: 'warning',
                    code: 'MOD_DEMOD_WARN',
                    message: compatibility.warningNote,
                  },
                ]}
              />
            )
          )}

          {/* Waveform Mode Plots */}
          {compatibility.compatible && sourceMode === 'waveform' && sim && (
            <>
              <AudioPlayerBar
                signals={[
                  { id: 'msg', label: 'Original m(t)', signal: sim.message },
                  { id: 'tx', label: 'Transmitted s(t)', signal: sim.transmitted },
                  { id: 'rec', label: 'Recovered m̂(t)', signal: sim.recovered },
                ]}
              />

              {stageView === 'time' ? (
                <>
                  <SignalPlot
                    title={`Transmitted s(t) vs Received r(t) — ${modMeta.shortName}`}
                    subtitle={`Attenuation = -${attenuationDb} dB · Measured Channel SNR = ${Number.isFinite(sim.channel.measuredSnrDb) ? sim.channel.measuredSnrDb.toFixed(2) + ' dB' : '∞'}`}
                    description="Shows the modulated passband waveform leaving the transmitter (gray) versus the attenuated and AWGN-corrupted waveform arriving at the receiver input (blue)."
                    xLabel="Time (s)"
                    yLabel="Amplitude (V)"
                    defaultXRange={[0, Math.min(duration, 0.03)]}
                    traces={[
                      {
                        id: 'tx',
                        label: 'Transmitted s(t)',
                        x: sim.transmitted.time,
                        y: sim.transmitted.samples,
                        color: '#94A3B8',
                        lineWidth: 1.3,
                      },
                      {
                        id: 'rx',
                        label: 'Received r(t)',
                        x: sim.received.time,
                        y: sim.received.samples,
                        color: '#0284C7',
                        lineWidth: 1.5,
                      },
                    ]}
                    height={240}
                  />

                  <SignalPlot
                    title={`Original m(t) vs Recovered m̂(t) — ${demodMeta.shortName}`}
                    subtitle={`Correlation r = ${sim.reconstructionCorrelation.toFixed(4)} · RMSE = ${sim.reconstructionRmse.toFixed(4)} V · Output SNR = ${sim.recoveredSnrEstimateDb !== null ? sim.recoveredSnrEstimateDb.toFixed(2) + ' dB' : '> 40 dB'}`}
                    description="Direct end-to-end fidelity check comparing the source waveform m(t) against the output of your selected demodulator topology."
                    xLabel="Time (s)"
                    yLabel="Amplitude (V)"
                    traces={[
                      {
                        id: 'orig',
                        label: 'Original Message m(t)',
                        x: sim.message.time,
                        y: sim.message.samples,
                        color: '#0F172A',
                        lineWidth: 2,
                      },
                      {
                        id: 'rec',
                        label: `Recovered (${demodMeta.shortName})`,
                        x: sim.recovered.time,
                        y: sim.recovered.samples,
                        color: '#059669',
                        dashed: true,
                        lineWidth: 2,
                      },
                    ]}
                    height={250}
                  />
                </>
              ) : (
                <>
                  <SignalPlot
                    title="Transmitted vs Received Passband Spectrum"
                    subtitle={`Estimated RF Bandwidth = ${sim.bandwidthEstimateHz.toFixed(0)} Hz`}
                    description="Compares the clean modulated RF spectrum centered at fc against the received passband spectrum embedded in channel AWGN."
                    xLabel="Frequency (Hz)"
                    yLabel="Magnitude (V)"
                    defaultXRange={[0, Math.min(samplingRate / 2, carrierFrequency + 1800)]}
                    traces={[
                      {
                        id: 'tx_s',
                        label: 'Transmitted |S(f)|',
                        x: sim.transmittedSpectrum.frequencies,
                        y: sim.transmittedSpectrum.magnitudes,
                        color: '#0284C7',
                        lineWidth: 1.6,
                      },
                      {
                        id: 'rx_s',
                        label: 'Received |R(f)|',
                        x: sim.receivedSpectrum.frequencies,
                        y: sim.receivedSpectrum.magnitudes,
                        color: '#D97706',
                        lineWidth: 1.3,
                      },
                    ]}
                    height={240}
                  />

                  <SignalPlot
                    title="Baseband Input vs Recovered Output Spectrum"
                    subtitle={`Fundamental message frequency fm = ${messageFrequency} Hz`}
                    description="Compares the original baseband message spectrum against the demodulated baseband output spectrum."
                    xLabel="Frequency (Hz)"
                    yLabel="Magnitude (V)"
                    defaultXRange={[0, Math.max(800, messageFrequency * 6)]}
                    traces={[
                      {
                        id: 'm_s',
                        label: 'Original |M(f)|',
                        x: sim.messageSpectrum.frequencies,
                        y: sim.messageSpectrum.magnitudes,
                        color: '#0F172A',
                        lineWidth: 1.8,
                      },
                      {
                        id: 'rec_s',
                        label: 'Recovered |M̂(f)|',
                        x: sim.recoveredSpectrum.frequencies,
                        y: sim.recoveredSpectrum.magnitudes,
                        color: '#059669',
                        dashed: true,
                        lineWidth: 1.8,
                      },
                    ]}
                    height={240}
                  />
                </>
              )}

              <MeasurementsPanel
                title="End-to-End Link Performance Summary"
                showTheoreticalColumn
                rows={[
                  {
                    label: 'Modulator / Demodulator Pair',
                    theoretical: modMeta.shortName,
                    measured: demodMeta.shortName,
                  },
                  {
                    label: 'Estimated RF Bandwidth',
                    theoretical: modMeta.bandwidthFormula,
                    measured: `${sim.bandwidthEstimateHz.toFixed(1)} Hz`,
                  },
                  {
                    label: 'Transmitted & Carrier Power (1 Ω)',
                    theoretical: `Pc = ${sim.carrierPowerW.toFixed(4)} W`,
                    measured: `Pt = ${sim.transmittedPowerW.toFixed(4)} W · η = ${sim.powerEfficiencyPercent.toFixed(1)}%`,
                  },
                  {
                    label: 'Channel SNR (Requested vs Measured)',
                    theoretical: noiseEnabled ? `${snrDb.toFixed(2)} dB` : '∞ dB',
                    measured: Number.isFinite(sim.channel.measuredSnrDb)
                      ? `${sim.channel.measuredSnrDb.toFixed(2)} dB`
                      : '∞ dB',
                  },
                  {
                    label: 'Reconstruction Correlation (r) & MSE',
                    theoretical: 'r = 1.0000 · MSE = 0',
                    measured: `r = ${sim.reconstructionCorrelation.toFixed(4)} · MSE = ${sim.mse.toExponential(2)}`,
                  },
                  {
                    label: 'Post-Detection Output SNR & RMSE',
                    measured: `${
                      sim.recoveredSnrEstimateDb !== null
                        ? `${sim.recoveredSnrEstimateDb.toFixed(2)} dB`
                        : '> 40 dB'
                    } · RMSE = ${sim.reconstructionRmse.toFixed(4)} V`,
                  },
                ]}
              />
            </>
          )}

          {/* Uploaded Audio Mode Results */}
          {compatibility.compatible && sourceMode === 'audio' && (
            <>
              {!audioClip && (
                <div className="bg-white border border-slate-200 rounded-lg p-6 text-center text-xs text-slate-600">
                  Upload any audio file (up to 30 s) or click{' '}
                  <strong>Load Built-In 2.4 s Voice-Band Test WAV</strong> on the left to transmit
                  real audio through <strong>{modMeta.name}</strong> and{' '}
                  <strong>{demodMeta.name}</strong>.
                </div>
              )}

              {audioResult && origAudioUrl && recAudioUrl && (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-900">Original Audio Input m(t)</span>
                        <span className="font-mono text-slate-500">{audioClip?.originalSampleRate} Hz</span>
                      </div>
                      <audio ref={origAudioRef} controls src={origAudioUrl} className="w-full h-9" />
                    </div>
                    <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-900">
                          Recovered Audio Output m̂(t)
                        </span>
                        <span className="font-mono text-sky-700">
                          {modMeta.shortName} → {demodMeta.shortName}
                        </span>
                      </div>
                      <audio ref={recAudioRef} controls src={recAudioUrl} className="w-full h-9" />
                    </div>
                  </div>

                  {stageView === 'time' && audioWaveOverlay && (
                    <SignalPlot
                      title="Baseband Audio Waveform: Original vs Recovered"
                      subtitle={`Aligned Correlation r = ${audioResult.metrics.normalizedCorrelation.toFixed(4)} · Output SNR = ${
                        audioResult.metrics.alignedOutputSnrDb !== null
                          ? `${audioResult.metrics.alignedOutputSnrDb.toFixed(2)} dB`
                          : '—'
                      }`}
                      description="Compares the uploaded 8 kHz baseband audio waveform against the signal recovered by your selected modulator/demodulator pair."
                      xLabel="Time (s)"
                      yLabel="Amplitude (V)"
                      height={240}
                      traces={[
                        {
                          id: 'aud_o',
                          label: 'Original m(t)',
                          x: audioWaveOverlay.t,
                          y: audioWaveOverlay.o,
                          color: '#0F172A',
                          lineWidth: 1.5,
                        },
                        {
                          id: 'aud_r',
                          label: `Recovered (${demodMeta.shortName})`,
                          x: audioWaveOverlay.t,
                          y: audioWaveOverlay.r,
                          color: '#059669',
                          lineWidth: 1.3,
                        },
                      ]}
                    />
                  )}

                  {stageView === 'spectrum' && (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      <SignalPlot
                        title="Baseband Audio Spectrum (dBV)"
                        subtitle="0 – 4000 Hz"
                        description="Shows spectral fidelity between original and recovered speech/audio."
                        xLabel="Frequency (Hz)"
                        yLabel="Magnitude (dBV)"
                        yZeroLine={false}
                        height={225}
                        traces={[
                          {
                            id: 'ao_sp',
                            label: 'Original',
                            x: audioResult.originalSpectrum.frequencies,
                            y: audioResult.originalSpectrum.magnitudesDb,
                            color: '#0F172A',
                            lineWidth: 1.5,
                          },
                          {
                            id: 'ar_sp',
                            label: 'Recovered',
                            x: audioResult.recoveredSpectrum.frequencies,
                            y: audioResult.recoveredSpectrum.magnitudesDb,
                            color: '#0284C7',
                            lineWidth: 1.3,
                          },
                        ]}
                      />
                      <SignalPlot
                        title="Passband RF Spectrum (12 kHz Carrier)"
                        subtitle={`Est. RF BW = ${(audioResult.estimatedRfBandwidthHz / 1000).toFixed(2)} kHz`}
                        description="Displays transmitted and channel-corrupted RF spectra around 12 kHz."
                        xLabel="Frequency (Hz)"
                        yLabel="Magnitude (dBV)"
                        yZeroLine={false}
                        height={225}
                        traces={[
                          {
                            id: 'arf_tx',
                            label: 'Transmitted s(t)',
                            x: audioResult.transmittedSnippetSpectrum.frequencies,
                            y: audioResult.transmittedSnippetSpectrum.magnitudesDb,
                            color: '#0284C7',
                            lineWidth: 1.4,
                          },
                          {
                            id: 'arf_rx',
                            label: 'Received r(t)',
                            x: audioResult.receivedSnippetSpectrum.frequencies,
                            y: audioResult.receivedSnippetSpectrum.magnitudesDb,
                            color: '#D97706',
                            lineWidth: 1.2,
                          },
                        ]}
                      />
                    </div>
                  )}

                  <MeasurementsPanel
                    title="Uploaded Audio End-to-End Link Metrics"
                    rows={[
                      {
                        label: 'Active Chain',
                        measured: `${modMeta.name} → ${demodMeta.name}`,
                      },
                      {
                        label: 'Normalized Correlation (r)',
                        measured: audioResult.metrics.normalizedCorrelation.toFixed(4),
                      },
                      {
                        label: 'Aligned Output SNR / Aligned MSE',
                        measured: `${
                          audioResult.metrics.alignedOutputSnrDb !== null
                            ? `${audioResult.metrics.alignedOutputSnrDb.toFixed(2)} dB`
                            : '—'
                        } · MSE = ${audioResult.metrics.alignedMse.toExponential(3)}`,
                      },
                      {
                        label: 'Estimated RF Bandwidth',
                        measured: `${(audioResult.estimatedRfBandwidthHz / 1000).toFixed(2)} kHz`,
                      },
                    ]}
                  />
                </>
              )}
            </>
          )}

          {/* Educational Theory & Method Reference Card */}
          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3 text-xs text-slate-700">
            <div className="flex items-center gap-2 text-slate-900 font-semibold">
              <BookOpen className="w-4 h-4 text-sky-600 shrink-0" />
              <span>
                Method Reference: {modMeta.name} + {demodMeta.name}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <div className="font-semibold text-slate-900">
                  Modulator &amp; Generation Characteristics
                </div>
                <p>
                  <strong>Generation Method:</strong> {genMeta.name} ({genMeta.circuitTopology})
                </p>
                <p>
                  <strong>Varied Parameter:</strong> {modMeta.variedCarrierParameter}
                </p>
                <p>
                  <strong>Carrier Status:</strong> {modMeta.carrierStatus}
                </p>
                <p>
                  <strong>Bandwidth &amp; Power:</strong> {modMeta.bandwidthFormula}.{' '}
                  {modMeta.powerCharacteristics}
                </p>
                <div className="p-2 rounded bg-slate-50 border border-slate-200 font-mono text-[11px] text-slate-800 space-y-0.5">
                  <div>{genMeta.equation}</div>
                  {modMeta.equations.map((eq) => (
                    <div key={eq}>{eq}</div>
                  ))}
                </div>
                <p className="text-slate-600">
                  <strong>Trade-offs:</strong> {genMeta.tradeoffs} {modMeta.assumptionsAndLimitations}
                </p>
              </div>
              <div className="space-y-1.5">
                <div className="font-semibold text-slate-900">Demodulator Theory &amp; Prompts</div>
                <p>{demodMeta.theorySummary}</p>
                <p>
                  <strong>Synchronization:</strong> {demodMeta.synchronizationNeeds}
                </p>
                <div className="p-2 rounded bg-slate-50 border border-slate-200 font-mono text-[11px] text-slate-800">
                  {demodMeta.equation}
                </div>
                <div className="pt-1">
                  <div className="font-semibold text-slate-800 mb-1">Guided Exploration Prompts:</div>
                  <ul className="list-disc pl-4 space-y-0.5 text-slate-600">
                    {modMeta.studentPrompts.map((prompt) => (
                      <li key={prompt}>{prompt}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
