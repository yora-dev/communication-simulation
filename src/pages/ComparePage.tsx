import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Cpu, GitCompare, Layers, RotateCcw, Upload } from 'lucide-react';
import {
  runDemodulationComparison,
  runGenerationComparison,
  runModulationComparison,
} from '../channel/endToEnd';
import { AudioPlayerBar } from '../components/AudioPlayerBar';
import { SelectControl, SliderControl, ValidationBanner } from '../components/ControlDeck';
import { SignalPlot } from '../components/SignalPlot';
import { lowPassFilterZeroPhase } from '../dsp/fft';
import {
  validateAndDecodeAudioFile,
  type DecodedAudioClip,
} from '../media/audioPipeline';
import {
  buildSampleVoiceBandWavFile,
  extractActiveAudioWindowForRf,
} from '../media/audioSnippet';
import {
  DEMODULATOR_CATALOG,
  GENERATION_METHOD_CATALOG,
  MODULATION_CATALOG,
  MODULATION_ORDER,
  getCompatibleDemodulators,
  getDefaultDemodulator,
  getDefaultGenerationMethod,
  getGenerationMethodsForMod,
} from '../modulation/registry';
import type {
  DemodulatorKind,
  ModulationGenerationMethod,
  SystemModulationType,
  WaveformKind,
} from '../types/signal';
import { validateSamplingParameters } from '../utils/validation';
import type { SystemSimPreset } from './SystemSimPage';

export interface ComparePreset {
  carrierFrequency?: number;
  messageFrequency?: number;
  amModulationIndex?: number;
  fmFrequencyDeviationHz?: number;
  attenuationDb?: number;
  snrDb?: number;
  seed?: number;
}

type CompareLabMode = 'modulation' | 'generation' | 'demodulation';
type SourceKind = 'waveform' | 'audio';

const TRACE_COLORS = ['#0284C7', '#D97706', '#059669', '#7C3AED'];

export const ComparePage: React.FC<{
  preset?: ComparePreset | null;
  onUseInSystemSim?: (preset: SystemSimPreset) => void;
}> = ({ preset, onUseInSystemSim }) => {
  const [labMode, setLabMode] = useState<CompareLabMode>('modulation');
  const [sourceKind, setSourceKind] = useState<SourceKind>('waveform');

  // Shared message parameters
  const [waveform, setWaveform] = useState<WaveformKind>('sinusoid');
  const [messageAmplitude, setMessageAmplitude] = useState(1.0);
  const [messageFrequency, setMessageFrequency] = useState(100);
  const [dutyCycle, setDutyCycle] = useState(0.3);

  // Uploaded audio clip state
  const [audioClip, setAudioClip] = useState<DecodedAudioClip | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);

  // Shared RF / channel parameters
  const [carrierAmplitude, setCarrierAmplitude] = useState(1.0);
  const [carrierFrequency, setCarrierFrequency] = useState(1800);
  const [amModulationIndex, setAmModulationIndex] = useState(0.8);
  const [vsbVestigeRatio, setVsbVestigeRatio] = useState(0.3);
  const [fmFrequencyDeviationHz, setFmFrequencyDeviationHz] = useState(400);
  const [pmPhaseDeviationRad, setPmPhaseDeviationRad] = useState(2.0);
  const [armstrongMultiplierN, setArmstrongMultiplierN] = useState(8);
  const [attenuationDb, setAttenuationDb] = useState(6);
  const [snrDb, setSnrDb] = useState(14);
  const [noiseEnabled, setNoiseEnabled] = useState(true);
  const [seed, setSeed] = useState(42);
  const [samplingRate, setSamplingRate] = useState(24000);
  const duration = 0.08;

  // Mode 1: Modulation Comparison selections (2..4 schemes)
  const [selectedSchemes, setSelectedSchemes] = useState<SystemModulationType[]>([
    'am_conventional',
    'am_dsb_sc',
    'am_ssb_usb',
    'fm',
  ]);

  // Mode 2: Generation Circuit Comparison selections
  const [genCompareMod, setGenCompareMod] = useState<SystemModulationType>('am_ssb_usb');
  const [selectedGenMethods, setSelectedGenMethods] = useState<ModulationGenerationMethod[]>([
    'phasing_hartley',
    'frequency_filter',
    'weaver_third',
  ]);
  const [genCompareDemod, setGenCompareDemod] = useState<DemodulatorKind>('coherent_phasing');

  // Mode 3: Demodulation Comparison selections
  const [demodCompareMod, setDemodCompareMod] = useState<SystemModulationType>('am_conventional');
  const [demodGenMethod, setDemodGenMethod] =
    useState<ModulationGenerationMethod>('direct_product');
  const [selectedDemodulators, setSelectedDemodulators] = useState<DemodulatorKind[]>([
    'envelope_analytic',
    'envelope_diode_rc',
    'coherent_product',
    'costas_coherent',
  ]);
  const [rcTimeConstantMs, setRcTimeConstantMs] = useState(2.5);
  const [phaseErrorDeg, setPhaseErrorDeg] = useState(20);
  const [freqOffsetHz, setFreqOffsetHz] = useState(0);
  const [pllLoopBwHz, setPllLoopBwHz] = useState(240);
  const [lpfCutoffFactor, setLpfCutoffFactor] = useState(1.0);

  useEffect(() => {
    if (!preset) return;
    if (preset.carrierFrequency !== undefined) setCarrierFrequency(preset.carrierFrequency);
    if (preset.messageFrequency !== undefined) setMessageFrequency(preset.messageFrequency);
    if (preset.amModulationIndex !== undefined) setAmModulationIndex(preset.amModulationIndex);
    if (preset.fmFrequencyDeviationHz !== undefined)
      setFmFrequencyDeviationHz(preset.fmFrequencyDeviationHz);
    if (preset.attenuationDb !== undefined) setAttenuationDb(preset.attenuationDb);
    if (preset.snrDb !== undefined) setSnrDb(preset.snrDb);
    if (preset.seed !== undefined) setSeed(preset.seed);
  }, [preset]);

  const handleSelectGenMod = (mod: SystemModulationType) => {
    setGenCompareMod(mod);
    setSelectedGenMethods(getGenerationMethodsForMod(mod).map((g) => g.id));
    setGenCompareDemod(getDefaultDemodulator(mod));
  };

  const handleSelectDemodMod = (mod: SystemModulationType) => {
    setDemodCompareMod(mod);
    setDemodGenMethod(getDefaultGenerationMethod(mod));
    const compat = getCompatibleDemodulators(mod).map((d) => d.id);
    setSelectedDemodulators(compat);
  };

  const handleToggleScheme = (scheme: SystemModulationType) => {
    setSelectedSchemes((prev) => {
      if (prev.includes(scheme)) {
        if (prev.length <= 2) return prev;
        return prev.filter((s) => s !== scheme);
      }
      if (prev.length >= 4) {
        return [...prev.slice(1), scheme];
      }
      return [...prev, scheme];
    });
  };

  const handleToggleGenMethod = (method: ModulationGenerationMethod) => {
    setSelectedGenMethods((prev) => {
      if (prev.includes(method)) {
        if (prev.length <= 1) return prev;
        return prev.filter((m) => m !== method);
      }
      return [...prev, method];
    });
  };

  const handleToggleDemodulator = (demod: DemodulatorKind) => {
    setSelectedDemodulators((prev) => {
      if (prev.includes(demod)) {
        if (prev.length <= 1) return prev;
        return prev.filter((d) => d !== demod);
      }
      return [...prev, demod];
    });
  };

  const handleUseSelectedInLink = (opts: {
    modulationType: SystemModulationType;
    generationMethod?: ModulationGenerationMethod;
    demodulatorType?: DemodulatorKind;
  }) => {
    onUseInSystemSim?.({
      waveform: sourceKind === 'waveform' ? waveform : 'sinusoid',
      messageFrequency,
      modulationType: opts.modulationType,
      generationMethod: opts.generationMethod ?? getDefaultGenerationMethod(opts.modulationType),
      armstrongMultiplierN,
      demodulatorType: opts.demodulatorType ?? getDefaultDemodulator(opts.modulationType),
      carrierAmplitude,
      carrierFrequency,
      amModulationIndex,
      vsbVestigeRatio,
      fmFrequencyDeviationHz,
      pmPhaseDeviationRad,
      rcTimeConstantMs,
      phaseErrorDeg,
      freqOffsetHz,
      pllLoopBwHz,
      attenuationDb,
      snrDb,
      noiseEnabled,
      seed,
      samplingRate,
      duration,
    });
  };

  const handleAudioFile = async (file: File | undefined) => {
    if (!file) return;
    setAudioError(null);
    try {
      const decoded = await validateAndDecodeAudioFile(file);
      setAudioClip(decoded);
      setSourceKind('audio');
      if (carrierFrequency < 3200) setCarrierFrequency(3800);
      if (samplingRate < 24000) setSamplingRate(24000);
    } catch (err) {
      setAudioError((err as Error).message || 'Could not decode audio file.');
    }
  };

  const handleReset = () => {
    setSourceKind('waveform');
    setWaveform('sinusoid');
    setMessageAmplitude(1.0);
    setMessageFrequency(100);
    setDutyCycle(0.3);
    setAudioClip(null);
    setAudioError(null);
    if (audioInputRef.current) audioInputRef.current.value = '';
    setCarrierAmplitude(1.0);
    setCarrierFrequency(1800);
    setAmModulationIndex(0.8);
    setVsbVestigeRatio(0.3);
    setFmFrequencyDeviationHz(400);
    setPmPhaseDeviationRad(2.0);
    setArmstrongMultiplierN(8);
    setAttenuationDb(6);
    setSnrDb(14);
    setNoiseEnabled(true);
    setSeed(42);
    setSamplingRate(24000);
    setSelectedSchemes(['am_conventional', 'am_dsb_sc', 'am_ssb_usb', 'fm']);
    setGenCompareMod('am_ssb_usb');
    setSelectedGenMethods(['phasing_hartley', 'frequency_filter', 'weaver_third']);
    setGenCompareDemod('coherent_phasing');
    setDemodCompareMod('am_conventional');
    setDemodGenMethod('direct_product');
    setSelectedDemodulators([
      'envelope_analytic',
      'envelope_diode_rc',
      'coherent_product',
      'costas_coherent',
    ]);
    setRcTimeConstantMs(2.5);
    setPhaseErrorDeg(20);
    setFreqOffsetHz(0);
    setPllLoopBwHz(240);
    setLpfCutoffFactor(1.0);
  };

  // Optional custom audio message (bandlimited cleanly below carrier)
  const audioMessageWindow = useMemo(() => {
    if (sourceKind !== 'audio' || !audioClip) return null;
    const raw = extractActiveAudioWindowForRf(audioClip, samplingRate, duration);
    const safeBw = Math.min(1200, Math.max(300, carrierFrequency * 0.35));
    const bandlimited = lowPassFilterZeroPhase(raw.samples, samplingRate, safeBw, 150);
    return {
      signal: { ...raw, samples: bandlimited },
      bandwidthHz: safeBw,
    };
  }, [sourceKind, audioClip, samplingRate, duration, carrierFrequency]);

  const effectiveMessageFreq =
    sourceKind === 'audio' && audioMessageWindow ? audioMessageWindow.bandwidthHz : messageFrequency;

  const validationIssues = useMemo(
    () =>
      validateSamplingParameters({
        signalFreqHz: effectiveMessageFreq,
        carrierFreqHz: carrierFrequency,
        samplingRateHz: samplingRate,
        durationSec: duration,
      }),
    [effectiveMessageFreq, carrierFrequency, samplingRate, duration]
  );

  const hasFatal = validationIssues.some((v) => v.severity === 'error');

  // Mode 1: Modulation Comparison
  const modComparison = useMemo(() => {
    if (labMode !== 'modulation' || hasFatal) return null;
    if (sourceKind === 'audio' && !audioMessageWindow) return null;
    try {
      return runModulationComparison({
        schemes: selectedSchemes,
        armstrongMultiplierN,
        waveform,
        messageAmplitude,
        messageFrequency,
        dutyCycle,
        customMessage: audioMessageWindow?.signal,
        customMessageBandwidthHz: audioMessageWindow?.bandwidthHz,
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
      });
    } catch {
      return null;
    }
  }, [
    labMode,
    hasFatal,
    sourceKind,
    audioMessageWindow,
    selectedSchemes,
    armstrongMultiplierN,
    waveform,
    messageAmplitude,
    messageFrequency,
    dutyCycle,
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
  ]);

  // Mode 2: Generation Circuit Comparison
  const genComparison = useMemo(() => {
    if (labMode !== 'generation' || hasFatal) return null;
    if (sourceKind === 'audio' && !audioMessageWindow) return null;
    try {
      return runGenerationComparison({
        modulationType: genCompareMod,
        generationMethods: selectedGenMethods,
        demodulatorType: genCompareDemod,
        armstrongMultiplierN,
        waveform,
        messageAmplitude,
        messageFrequency,
        dutyCycle,
        customMessage: audioMessageWindow?.signal,
        customMessageBandwidthHz: audioMessageWindow?.bandwidthHz,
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
      });
    } catch {
      return null;
    }
  }, [
    labMode,
    hasFatal,
    sourceKind,
    audioMessageWindow,
    genCompareMod,
    selectedGenMethods,
    genCompareDemod,
    armstrongMultiplierN,
    waveform,
    messageAmplitude,
    messageFrequency,
    dutyCycle,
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
  ]);

  // Mode 3: Demodulation Comparison
  const demodComparison = useMemo(() => {
    if (labMode !== 'demodulation' || hasFatal) return null;
    if (sourceKind === 'audio' && !audioMessageWindow) return null;
    try {
      return runDemodulationComparison({
        modulationType: demodCompareMod,
        generationMethod: demodGenMethod,
        armstrongMultiplierN,
        demodulators: selectedDemodulators,
        waveform,
        messageAmplitude,
        messageFrequency,
        dutyCycle,
        customMessage: audioMessageWindow?.signal,
        customMessageBandwidthHz: audioMessageWindow?.bandwidthHz,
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
        agcEnabled: true,
      });
    } catch {
      return null;
    }
  }, [
    labMode,
    hasFatal,
    sourceKind,
    audioMessageWindow,
    demodCompareMod,
    demodGenMethod,
    armstrongMultiplierN,
    selectedDemodulators,
    waveform,
    messageAmplitude,
    messageFrequency,
    dutyCycle,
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
  ]);

  const genMethodsForMode2 = getGenerationMethodsForMod(genCompareMod);
  const compatDemodsForGenMode = getCompatibleDemodulators(genCompareMod);
  const genMethodsForDemodMode = getGenerationMethodsForMod(demodCompareMod);
  const compatDemodsForMode3 = getCompatibleDemodulators(demodCompareMod);

  const showAmCtrl =
    labMode === 'modulation'
      ? selectedSchemes.some((s) => s.startsWith('am_'))
      : labMode === 'generation'
        ? genCompareMod.startsWith('am_')
        : demodCompareMod.startsWith('am_');
  const showVsbCtrl =
    labMode === 'modulation'
      ? selectedSchemes.includes('am_vsb')
      : labMode === 'generation'
        ? genCompareMod === 'am_vsb'
        : demodCompareMod === 'am_vsb';
  const showFmCtrl =
    labMode === 'modulation'
      ? selectedSchemes.includes('fm')
      : labMode === 'generation'
        ? genCompareMod === 'fm'
        : demodCompareMod === 'fm';
  const showPmCtrl =
    labMode === 'modulation'
      ? selectedSchemes.includes('pm')
      : labMode === 'generation'
        ? genCompareMod === 'pm'
        : demodCompareMod === 'pm';
  const showArmstrongCtrl =
    (labMode === 'generation' && (genCompareMod === 'fm' || genCompareMod === 'pm')) ||
    (labMode === 'demodulation' &&
      (demodGenMethod === 'indirect_armstrong' || demodGenMethod === 'indirect_armstrong_pm'));

  // Error waveform traces for Demodulation Comparison
  const demodErrorTraces = useMemo(() => {
    if (!demodComparison) return [];
    const orig = demodComparison.message.samples;
    const t = demodComparison.message.time;
    return demodComparison.entries
      .filter((e) => e.recovered !== null)
      .map((entry, idx) => ({
        id: `err_${entry.demodulatorType}`,
        label: `${DEMODULATOR_CATALOG[entry.demodulatorType].shortName} Error`,
        x: t,
        y: entry.recovered!.samples.map((v, i) => v - orig[i]),
        color: TRACE_COLORS[idx % TRACE_COLORS.length],
        lineWidth: 1.5,
      }));
  }, [demodComparison]);

  return (
    <div className="space-y-4">
      {/* Top Header & Lab Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg px-3 sm:px-4 py-3">
        <div className="min-w-0">
          <h1 className="text-base sm:text-lg font-bold text-slate-900">
            Modulation, Generation &amp; Demodulation Comparison Laboratory
          </h1>
          <p className="text-xs text-slate-500">
            Compare modulation schemes, Tx generation circuits, or Rx demodulators side-by-side and
            launch your selected pair into the End-to-End Link
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
            <button
              type="button"
              onClick={() => setLabMode('modulation')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 ${
                labMode === 'modulation' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <GitCompare className="w-3.5 h-3.5" />
              Modulation Schemes
            </button>
            <button
              type="button"
              onClick={() => setLabMode('generation')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 ${
                labMode === 'generation' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <Cpu className="w-3.5 h-3.5" />
              Generation Circuits
            </button>
            <button
              type="button"
              onClick={() => setLabMode('demodulation')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 ${
                labMode === 'demodulation' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Demodulation Methods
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
          messages={[{ severity: 'error', code: 'CMP_AUDIO_ERR', message: audioError }]}
        />
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left Control Deck */}
        <div className="xl:col-span-4 space-y-4 bg-white border border-slate-200 rounded-lg p-3 sm:p-4">
          {/* 1. Shared Message Source */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-slate-800">1. Shared Input Signal m(t)</h2>
              <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded text-[11px]">
                <button
                  type="button"
                  onClick={() => setSourceKind('waveform')}
                  className={`px-2 py-0.5 rounded font-medium ${
                    sourceKind === 'waveform' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Waveform
                </button>
                <button
                  type="button"
                  onClick={() => setSourceKind('audio')}
                  className={`px-2 py-0.5 rounded font-medium ${
                    sourceKind === 'audio' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Audio Clip
                </button>
              </div>
            </div>

            {sourceKind === 'waveform' ? (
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
                  label="Message Frequency (f_m)"
                  value={messageFrequency}
                  min={30}
                  max={350}
                  step={10}
                  unit="Hz"
                  onChange={setMessageFrequency}
                />
                <SliderControl
                  label="Message Amplitude (A_m)"
                  value={messageAmplitude}
                  min={0.3}
                  max={2.5}
                  step={0.1}
                  unit="V"
                  onChange={setMessageAmplitude}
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
                  <input
                    ref={audioInputRef}
                    type="file"
                    accept="audio/*"
                    className="hidden"
                    onChange={(e) => handleAudioFile(e.target.files?.[0])}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => handleAudioFile(buildSampleVoiceBandWavFile())}
                  className="w-full py-1.5 px-2.5 text-xs font-medium border border-slate-200 rounded text-slate-700 hover:bg-slate-50"
                >
                  Load Built-In 2.4 s Voice-Band WAV
                </button>
                {audioClip ? (
                  <div className="p-2 rounded bg-slate-50 border border-slate-200 text-[11px] text-slate-700">
                    <div className="font-semibold truncate">{audioClip.fileName}</div>
                    <div className="font-mono text-slate-500">
                      80 ms active frame @ {samplingRate} Hz · BW ≤ {effectiveMessageFreq} Hz
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] text-amber-700">
                    Upload an audio file or load the sample voice WAV to compare methods on real speech.
                  </p>
                )}
              </div>
            )}
          </div>

          {/* 2. Mode-Specific Method Selector */}
          {labMode === 'modulation' && (
            <div className="pt-3 border-t border-slate-200 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-800">
                  2. Modulation Schemes (Select 2–4)
                </h2>
                <span className="text-[11px] font-mono text-slate-500">
                  {selectedSchemes.length}/4 active
                </span>
              </div>
              <div className="grid grid-cols-1 gap-1.5">
                {MODULATION_ORDER.map((scheme) => {
                  const active = selectedSchemes.includes(scheme);
                  const idx = selectedSchemes.indexOf(scheme);
                  const meta = MODULATION_CATALOG[scheme];
                  return (
                    <button
                      key={scheme}
                      type="button"
                      onClick={() => handleToggleScheme(scheme)}
                      className={`flex items-center justify-between px-2.5 py-1.5 rounded border text-left text-xs transition-colors ${
                        active
                          ? 'bg-sky-50 border-sky-300 text-slate-900 font-medium'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <span className="flex items-center gap-2 truncate">
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{
                            backgroundColor: active
                              ? TRACE_COLORS[idx % TRACE_COLORS.length]
                              : '#CBD5E1',
                          }}
                        />
                        <span className="truncate">{meta.name}</span>
                      </span>
                      <span className="text-[11px] font-mono text-slate-500 shrink-0 ml-2">
                        {DEMODULATOR_CATALOG[meta.defaultDemodulator].shortName}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {labMode === 'generation' && (
            <div className="pt-3 border-t border-slate-200 space-y-3">
              <h2 className="text-xs font-semibold text-slate-800">
                2. Modulation Scheme &amp; Tx Generation Circuits
              </h2>
              <SelectControl
                label="Modulation Scheme"
                value={genCompareMod}
                onChange={handleSelectGenMod}
                options={MODULATION_ORDER.map((m) => ({
                  value: m,
                  label: MODULATION_CATALOG[m].name,
                }))}
              />

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">Compare Tx Generation Methods</span>
                  <span className="text-[11px] font-mono text-slate-500">
                    {selectedGenMethods.length} active
                  </span>
                </div>
                {genMethodsForMode2.map((gen) => {
                  const active = selectedGenMethods.includes(gen.id);
                  const idx = selectedGenMethods.indexOf(gen.id);
                  return (
                    <button
                      key={gen.id}
                      type="button"
                      onClick={() => handleToggleGenMethod(gen.id)}
                      className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded border text-left text-xs transition-colors ${
                        active
                          ? 'bg-sky-50 border-sky-300 text-slate-900 font-medium'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <span className="flex items-center gap-2 truncate">
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{
                            backgroundColor: active
                              ? TRACE_COLORS[idx % TRACE_COLORS.length]
                              : '#CBD5E1',
                          }}
                        />
                        <span className="truncate">{gen.name}</span>
                      </span>
                      <span className="text-[11px] font-mono text-slate-500 shrink-0 ml-2">
                        {gen.complexity}
                      </span>
                    </button>
                  );
                })}
              </div>

              <SelectControl
                label="Shared Receiver Demodulator"
                value={genCompareDemod}
                onChange={setGenCompareDemod}
                options={compatDemodsForGenMode.map((d) => ({
                  value: d.id,
                  label: d.name,
                }))}
              />
            </div>
          )}

          {labMode === 'demodulation' && (
            <div className="pt-3 border-t border-slate-200 space-y-3">
              <h2 className="text-xs font-semibold text-slate-800">
                2. Transmitted Signal &amp; Compatible Demodulators
              </h2>
              <SelectControl
                label="Received Signal Modulation"
                value={demodCompareMod}
                onChange={handleSelectDemodMod}
                options={MODULATION_ORDER.map((m) => ({
                  value: m,
                  label: MODULATION_CATALOG[m].name,
                }))}
              />

              <SelectControl
                label="Tx Generation Method"
                value={demodGenMethod}
                onChange={setDemodGenMethod}
                options={genMethodsForDemodMode.map((g) => ({
                  value: g.id,
                  label: g.name,
                }))}
              />

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">Compare Compatible Demodulators</span>
                  <span className="text-[11px] font-mono text-slate-500">
                    {selectedDemodulators.length} active
                  </span>
                </div>
                {compatDemodsForMode3.map((demod) => {
                  const active = selectedDemodulators.includes(demod.id);
                  const idx = selectedDemodulators.indexOf(demod.id);
                  return (
                    <button
                      key={demod.id}
                      type="button"
                      onClick={() => handleToggleDemodulator(demod.id)}
                      className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded border text-left text-xs transition-colors ${
                        active
                          ? 'bg-sky-50 border-sky-300 text-slate-900 font-medium'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <span className="flex items-center gap-2 truncate">
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{
                            backgroundColor: active
                              ? TRACE_COLORS[idx % TRACE_COLORS.length]
                              : '#CBD5E1',
                          }}
                        />
                        <span className="truncate">{demod.name}</span>
                      </span>
                      <span className="text-[11px] font-mono text-slate-500 shrink-0 ml-2">
                        {demod.complexity}
                      </span>
                    </button>
                  );
                })}
                {compatDemodsForMode3.length === 1 && (
                  <p className="text-[11px] text-slate-500">
                    {MODULATION_CATALOG[demodCompareMod].shortName} has one compatible linear receiver
                    topology ({compatDemodsForMode3[0].shortName}). Vary LO phase/frequency offsets
                    below to inspect synchronization sensitivity.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* 3. Carrier & Modulation Controls */}
          <div className="pt-3 border-t border-slate-200 space-y-3">
            <h2 className="text-xs font-semibold text-slate-800">3. Carrier &amp; Modulator Settings</h2>
            <SliderControl
              label="Carrier Frequency (f_c)"
              value={carrierFrequency}
              min={800}
              max={6000}
              step={100}
              unit="Hz"
              onChange={setCarrierFrequency}
            />
            <SliderControl
              label="Carrier Amplitude (A_c)"
              value={carrierAmplitude}
              min={0.5}
              max={3.0}
              step={0.1}
              unit="V"
              onChange={setCarrierAmplitude}
            />
            {showAmCtrl && (
              <SliderControl
                label="AM / Suppressed Scale (μ)"
                value={amModulationIndex}
                min={0.2}
                max={1.5}
                step={0.05}
                unit=""
                onChange={setAmModulationIndex}
                hint={
                  amModulationIndex > 1
                    ? 'μ > 1 overmodulates Conventional AM envelope detectors (coherent still recovers!).'
                    : undefined
                }
              />
            )}
            {showVsbCtrl && (
              <SliderControl
                label="VSB Vestige Ratio (α_v)"
                value={vsbVestigeRatio}
                min={0.1}
                max={0.85}
                step={0.05}
                unit=""
                onChange={setVsbVestigeRatio}
                hint={`Vestige transition f_v = ${(vsbVestigeRatio * effectiveMessageFreq).toFixed(0)} Hz`}
              />
            )}
            {showFmCtrl && (
              <SliderControl
                label="FM Deviation (Δf)"
                value={fmFrequencyDeviationHz}
                min={100}
                max={1000}
                step={25}
                unit="Hz"
                onChange={setFmFrequencyDeviationHz}
                hint={`β ≈ ${(fmFrequencyDeviationHz / Math.max(1, effectiveMessageFreq)).toFixed(2)}`}
              />
            )}
            {showPmCtrl && (
              <SliderControl
                label="PM Phase Deviation (Δθ)"
                value={pmPhaseDeviationRad}
                min={0.3}
                max={4.5}
                step={0.1}
                unit="rad"
                onChange={setPmPhaseDeviationRad}
              />
            )}
            {showArmstrongCtrl && (
              <SliderControl
                label="Indirect Multiplier (N)"
                value={armstrongMultiplierN}
                min={1}
                max={16}
                step={1}
                unit="×"
                onChange={setArmstrongMultiplierN}
              />
            )}
          </div>

          {/* 4. Receiver Controls (in Demodulation Comparison Mode) */}
          {labMode === 'demodulation' && (
            <div className="pt-3 border-t border-slate-200 space-y-3">
              <h2 className="text-xs font-semibold text-slate-800">
                4. Receiver Synchronization &amp; Filtering
              </h2>
              {selectedDemodulators.includes('envelope_diode_rc') && (
                <SliderControl
                  label="Diode RC Time Constant (τ)"
                  value={rcTimeConstantMs}
                  min={0.4}
                  max={15.0}
                  step={0.2}
                  unit="ms"
                  onChange={setRcTimeConstantMs}
                />
              )}
              {(selectedDemodulators.includes('coherent_product') ||
                selectedDemodulators.includes('costas_coherent') ||
                selectedDemodulators.includes('coherent_phasing') ||
                selectedDemodulators.includes('pm_coherent_phase')) && (
                <SliderControl
                  label="LO Phase Offset (Δθ_LO)"
                  value={phaseErrorDeg}
                  min={-90}
                  max={90}
                  step={5}
                  unit="deg"
                  onChange={setPhaseErrorDeg}
                  hint="Fixed LO detectors scale by cos(Δθ_LO); Costas Loop actively pulls Δθ toward 0°."
                />
              )}
              {(selectedDemodulators.includes('coherent_product') ||
                selectedDemodulators.includes('costas_coherent') ||
                selectedDemodulators.includes('coherent_phasing') ||
                selectedDemodulators.includes('fm_pll') ||
                selectedDemodulators.includes('pm_coherent_phase')) && (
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
              {(selectedDemodulators.includes('costas_coherent') ||
                selectedDemodulators.includes('fm_pll')) && (
                <SliderControl
                  label="Loop Bandwidth (Costas / PLL)"
                  value={pllLoopBwHz}
                  min={60}
                  max={600}
                  step={20}
                  unit="Hz"
                  onChange={setPllLoopBwHz}
                />
              )}
              <SliderControl
                label="Baseband LPF Bandwidth Scale"
                value={lpfCutoffFactor}
                min={0.6}
                max={1.8}
                step={0.1}
                unit="×"
                onChange={setLpfCutoffFactor}
              />
            </div>
          )}

          {/* Shared Channel */}
          <div className="pt-3 border-t border-slate-200 space-y-3">
            <h2 className="text-xs font-semibold text-slate-800">
              {labMode === 'demodulation' ? '5.' : '4.'} Shared Channel Conditions
            </h2>
            <SliderControl
              label="Channel Attenuation"
              value={attenuationDb}
              min={0}
              max={24}
              step={1}
              unit="dB"
              onChange={setAttenuationDb}
            />
            <label className="inline-flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={noiseEnabled}
                onChange={(e) => setNoiseEnabled(e.target.checked)}
              />
              Enable AWGN Noise
            </label>
            <SliderControl
              label="Channel SNR"
              value={snrDb}
              min={-2}
              max={35}
              step={1}
              unit="dB"
              disabled={!noiseEnabled}
              onChange={setSnrDb}
            />
            <SliderControl
              label="Shared Noise Seed"
              value={seed}
              min={1}
              max={500}
              step={1}
              unit=""
              onChange={setSeed}
            />
          </div>
        </div>

        {/* Right Comparison Workspace */}
        <div className="xl:col-span-8 space-y-4">
          {sourceKind === 'audio' && !audioClip && (
            <div className="bg-white border border-slate-200 rounded-lg p-6 text-center text-xs text-slate-600">
              Upload an audio file or click <strong>Load Built-In 2.4 s Voice-Band WAV</strong> on
              the left to run real audio through the comparison laboratory.
            </div>
          )}

          {/* MODE 1: MODULATION COMPARISON LAB */}
          {labMode === 'modulation' && modComparison && (
            <>
              <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-slate-900">Controlled Comparison Basis:</span>{' '}
                  Identical input {sourceKind === 'audio' ? audioClip?.fileName : `${waveform} (${messageFrequency} Hz)`},
                  carrier f_c = {carrierFrequency} Hz (A_c = {carrierAmplitude.toFixed(1)} V), attenuation = -{attenuationDb} dB,{' '}
                  {noiseEnabled ? `AWGN SNR = ${snrDb} dB (seed ${seed})` : 'Noise Off'}.
                </div>
              </div>

              <AudioPlayerBar
                signals={[
                  { id: 'orig', label: 'Original m(t)', signal: modComparison.message },
                  ...modComparison.entries.map((entry) => ({
                    id: entry.modulationType,
                    label: `${MODULATION_CATALOG[entry.modulationType].shortName} Recovered`,
                    signal: entry.result.recovered,
                  })),
                ]}
              />

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <SignalPlot
                  title="Transmitted Modulated Waveforms s_i(t)"
                  subtitle={`${modComparison.entries.map((e) => MODULATION_CATALOG[e.modulationType].shortName).join(' · ')}`}
                  description="Overlays passband waveforms generated from the same message m(t), contrasting constant-envelope angle modulation against amplitude-varying schemes."
                  xLabel="Time (s)"
                  yLabel="Amplitude (V)"
                  defaultXRange={[0, 0.02]}
                  height={240}
                  traces={modComparison.entries.map((entry, idx) => ({
                    id: `tx_${entry.modulationType}`,
                    label: MODULATION_CATALOG[entry.modulationType].shortName,
                    x: entry.result.transmitted.time,
                    y: entry.result.transmitted.samples,
                    color: TRACE_COLORS[idx % TRACE_COLORS.length],
                    lineWidth: 1.4,
                  }))}
                />

                <SignalPlot
                  title="Transmitted Passband Spectra |S_i(f)|"
                  subtitle={`Carrier fc = ${carrierFrequency} Hz`}
                  description="Compares spectral occupancy across modulation schemes."
                  xLabel="Frequency (Hz)"
                  yLabel="Magnitude (V)"
                  defaultXRange={[
                    Math.max(0, carrierFrequency - Math.max(1500, fmFrequencyDeviationHz * 2.5)),
                    Math.min(
                      samplingRate / 2,
                      carrierFrequency + Math.max(1500, fmFrequencyDeviationHz * 2.5)
                    ),
                  ]}
                  height={240}
                  traces={modComparison.entries.map((entry, idx) => ({
                    id: `sp_${entry.modulationType}`,
                    label: `${MODULATION_CATALOG[entry.modulationType].shortName} (${entry.result.bandwidthEstimateHz.toFixed(0)} Hz)`,
                    x: entry.result.transmittedSpectrum.frequencies,
                    y: entry.result.transmittedSpectrum.magnitudes,
                    color: TRACE_COLORS[idx % TRACE_COLORS.length],
                    lineWidth: 1.6,
                  }))}
                />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <SignalPlot
                  title="Recovered Messages m̂_i(t) vs Original m(t)"
                  subtitle="Equal channel loss and noise seed across all schemes"
                  description="Overlays each scheme's demodulated output directly against m(t)."
                  xLabel="Time (s)"
                  yLabel="Amplitude (V)"
                  height={245}
                  traces={[
                    {
                      id: 'orig_msg',
                      label: 'Original m(t)',
                      x: modComparison.message.time,
                      y: modComparison.message.samples,
                      color: '#0F172A',
                      lineWidth: 2,
                    },
                    ...modComparison.entries.map((entry, idx) => ({
                      id: `rec_${entry.modulationType}`,
                      label: `${MODULATION_CATALOG[entry.modulationType].shortName} (r=${entry.result.reconstructionCorrelation.toFixed(3)})`,
                      x: entry.result.recovered.time,
                      y: entry.result.recovered.samples,
                      color: TRACE_COLORS[idx % TRACE_COLORS.length],
                      dashed: idx % 2 === 1,
                      lineWidth: 1.6,
                    })),
                  ]}
                />

                <SignalPlot
                  title="Recovered Baseband Spectra |M̂_i(f)|"
                  subtitle={`Message band ≤ ${effectiveMessageFreq} Hz`}
                  description="Shows baseband harmonic preservation and out-of-band noise floor."
                  xLabel="Frequency (Hz)"
                  yLabel="Magnitude (V)"
                  defaultXRange={[0, Math.max(800, effectiveMessageFreq * 4)]}
                  height={245}
                  traces={[
                    {
                      id: 'orig_sp',
                      label: 'Original |M(f)|',
                      x: modComparison.messageSpectrum.frequencies,
                      y: modComparison.messageSpectrum.magnitudes,
                      color: '#0F172A',
                      lineWidth: 2,
                    },
                    ...modComparison.entries.map((entry, idx) => ({
                      id: `rec_sp_${entry.modulationType}`,
                      label: MODULATION_CATALOG[entry.modulationType].shortName,
                      x: entry.result.recoveredSpectrum.frequencies,
                      y: entry.result.recoveredSpectrum.magnitudes,
                      color: TRACE_COLORS[idx % TRACE_COLORS.length],
                      lineWidth: 1.4,
                    })),
                  ]}
                />
              </div>

              <div className="bg-white border border-slate-200 rounded-lg p-4">
                <h3 className="text-sm font-semibold text-slate-900 mb-3">
                  Quantitative Modulation Comparison &amp; Selection
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 text-left">
                        <th className="py-2 pr-3 font-medium">Modulation</th>
                        <th className="py-2 px-2 font-medium">Tx / Rx Pair</th>
                        <th className="py-2 px-2 font-medium text-right">Est. BW (Hz)</th>
                        <th className="py-2 px-2 font-medium text-right">Tx Power (W)</th>
                        <th className="py-2 px-2 font-medium text-right">Eff. η (%)</th>
                        <th className="py-2 px-2 font-medium text-right">Out SNR (dB)</th>
                        <th className="py-2 px-2 font-medium text-right">Corr. r</th>
                        <th className="py-2 px-2 font-medium text-right">RMSE (V)</th>
                        {onUseInSystemSim && (
                          <th className="py-2 pl-2 font-medium text-right">Use Method</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {modComparison.entries.map((entry, idx) => {
                        const r = entry.result;
                        const meta = MODULATION_CATALOG[entry.modulationType];
                        return (
                          <tr key={entry.modulationType}>
                            <td className="py-2 pr-3 font-sans font-semibold text-slate-900 whitespace-nowrap">
                              <span className="inline-flex items-center gap-1.5">
                                <span
                                  className="w-2 h-2 rounded-xs inline-block"
                                  style={{ backgroundColor: TRACE_COLORS[idx % TRACE_COLORS.length] }}
                                />
                                {meta.shortName}
                              </span>
                            </td>
                            <td className="py-2 px-2 font-sans text-slate-600 whitespace-nowrap">
                              {GENERATION_METHOD_CATALOG[entry.generationMethod].shortName} →{' '}
                              {DEMODULATOR_CATALOG[entry.demodulatorType].shortName}
                            </td>
                            <td className="py-2 px-2 text-right">{r.bandwidthEstimateHz.toFixed(0)}</td>
                            <td className="py-2 px-2 text-right">{r.transmittedPowerW.toFixed(4)}</td>
                            <td className="py-2 px-2 text-right">{r.powerEfficiencyPercent.toFixed(1)}%</td>
                            <td className="py-2 px-2 text-right">
                              {r.recoveredSnrEstimateDb !== null
                                ? r.recoveredSnrEstimateDb.toFixed(2)
                                : '> 40'}
                            </td>
                            <td className="py-2 px-2 text-right font-semibold text-slate-900">
                              {r.reconstructionCorrelation.toFixed(4)}
                            </td>
                            <td className="py-2 px-2 text-right">{r.reconstructionRmse.toFixed(4)}</td>
                            {onUseInSystemSim && (
                              <td className="py-2 pl-2 text-right font-sans whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleUseSelectedInLink({
                                      modulationType: entry.modulationType,
                                      generationMethod: entry.generationMethod,
                                      demodulatorType: entry.demodulatorType,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium bg-sky-600 hover:bg-sky-700 text-white"
                                >
                                  Use Method
                                  <ArrowRight className="w-3 h-3" />
                                </button>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {/* MODE 2: GENERATION CIRCUIT COMPARISON LAB */}
          {labMode === 'generation' && genComparison && (
            <>
              <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 text-xs text-slate-700">
                <span className="font-semibold text-slate-900">
                  Tx Hardware Generation Comparison ({MODULATION_CATALOG[genCompareMod].name}):
                </span>{' '}
                Comparing {genComparison.entries.length} modulator topologies on identical input m(t)
                and shared demodulator{' '}
                <strong>{DEMODULATOR_CATALOG[genCompareDemod].name}</strong>.
              </div>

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
                  title="Transmitted Waveforms by Generation Method"
                  subtitle={`fc = ${carrierFrequency} Hz`}
                  description="Overlays modulated waveforms generated by each circuit topology."
                  xLabel="Time (s)"
                  yLabel="Amplitude (V)"
                  defaultXRange={[0, 0.02]}
                  height={235}
                  traces={genComparison.entries.map((entry, idx) => ({
                    id: `g_tx_${entry.generationMethod}`,
                    label: GENERATION_METHOD_CATALOG[entry.generationMethod].shortName,
                    x: entry.result.transmitted.time,
                    y: entry.result.transmitted.samples,
                    color: TRACE_COLORS[idx % TRACE_COLORS.length],
                    lineWidth: 1.4,
                  }))}
                />

                <SignalPlot
                  title="Transmitted Passband Spectra by Generation Method"
                  subtitle="Carrier residual, sideband suppression & harmonics"
                  description="Compare spectral cleanliness, sideband selectivity, and transition skirts across generation methods."
                  xLabel="Frequency (Hz)"
                  yLabel="Magnitude (V)"
                  defaultXRange={[
                    Math.max(0, carrierFrequency - Math.max(1500, fmFrequencyDeviationHz * 2.5)),
                    Math.min(
                      samplingRate / 2,
                      carrierFrequency + Math.max(1500, fmFrequencyDeviationHz * 2.5)
                    ),
                  ]}
                  height={235}
                  traces={genComparison.entries.map((entry, idx) => ({
                    id: `g_sp_${entry.generationMethod}`,
                    label: GENERATION_METHOD_CATALOG[entry.generationMethod].shortName,
                    x: entry.result.transmittedSpectrum.frequencies,
                    y: entry.result.transmittedSpectrum.magnitudes,
                    color: TRACE_COLORS[idx % TRACE_COLORS.length],
                    lineWidth: 1.6,
                  }))}
                />
              </div>

              <SignalPlot
                title="Recovered Message by Generation Topology vs Original m(t)"
                subtitle={`Demodulated via ${DEMODULATOR_CATALOG[genCompareDemod].name}`}
                description="Reveals how Tx circuit approximations (e.g. Ring chopper, Square-Law, Filter skirt, or Armstrong small-angle multiplier) impact end-to-end waveform accuracy."
                xLabel="Time (s)"
                yLabel="Amplitude (V)"
                height={235}
                traces={[
                  {
                    id: 'g_orig',
                    label: 'Original m(t)',
                    x: genComparison.message.time,
                    y: genComparison.message.samples,
                    color: '#0F172A',
                    lineWidth: 2,
                  },
                  ...genComparison.entries.map((entry, idx) => ({
                    id: `g_rec_${entry.generationMethod}`,
                    label: `${GENERATION_METHOD_CATALOG[entry.generationMethod].shortName} (r=${entry.result.reconstructionCorrelation.toFixed(4)})`,
                    x: entry.result.recovered.time,
                    y: entry.result.recovered.samples,
                    color: TRACE_COLORS[idx % TRACE_COLORS.length],
                    dashed: idx % 2 === 1,
                    lineWidth: 1.7,
                  })),
                ]}
              />

              <div className="bg-white border border-slate-200 rounded-lg p-4">
                <h3 className="text-sm font-semibold text-slate-900 mb-3">
                  Generation Circuit Comparison &amp; Selection
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 text-left">
                        <th className="py-2 pr-3 font-medium">Generation Topology</th>
                        <th className="py-2 px-2 font-medium text-right">Tx Power (W)</th>
                        <th className="py-2 px-2 font-medium text-right">Est. BW (Hz)</th>
                        <th className="py-2 px-2 font-medium text-right">Out SNR (dB)</th>
                        <th className="py-2 px-2 font-medium text-right">Corr. r</th>
                        <th className="py-2 px-2 font-medium text-right">RMSE (V)</th>
                        {onUseInSystemSim && (
                          <th className="py-2 pl-2 font-medium text-right">Use Method</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {genComparison.entries.map((entry, idx) => {
                        const meta = GENERATION_METHOD_CATALOG[entry.generationMethod];
                        const r = entry.result;
                        return (
                          <tr key={entry.generationMethod}>
                            <td className="py-2 pr-3">
                              <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                                <span
                                  className="w-2 h-2 rounded-xs inline-block shrink-0"
                                  style={{ backgroundColor: TRACE_COLORS[idx % TRACE_COLORS.length] }}
                                />
                                {meta.name}
                              </div>
                              <div className="text-[11px] text-slate-500">{meta.tradeoffs}</div>
                            </td>
                            <td className="py-2 px-2 text-right font-mono tabular-nums">
                              {r.transmittedPowerW.toFixed(4)}
                            </td>
                            <td className="py-2 px-2 text-right font-mono tabular-nums">
                              {r.bandwidthEstimateHz.toFixed(0)}
                            </td>
                            <td className="py-2 px-2 text-right font-mono tabular-nums">
                              {r.recoveredSnrEstimateDb !== null
                                ? r.recoveredSnrEstimateDb.toFixed(2)
                                : '> 40'}
                            </td>
                            <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold text-slate-900">
                              {r.reconstructionCorrelation.toFixed(4)}
                            </td>
                            <td className="py-2 px-2 text-right font-mono tabular-nums">
                              {r.reconstructionRmse.toFixed(4)}
                            </td>
                            {onUseInSystemSim && (
                              <td className="py-2 pl-2 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleUseSelectedInLink({
                                      modulationType: genCompareMod,
                                      generationMethod: entry.generationMethod,
                                      demodulatorType: genCompareDemod,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium bg-sky-600 hover:bg-sky-700 text-white"
                                >
                                  Use Method
                                  <ArrowRight className="w-3 h-3" />
                                </button>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {/* MODE 3: DEMODULATION COMPARISON LAB */}
          {labMode === 'demodulation' && demodComparison && (
            <>
              <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 text-xs text-slate-700 space-y-1">
                <div>
                  <span className="font-semibold text-slate-900">
                    Shared Received Buffer Guarantee:
                  </span>{' '}
                  All {demodComparison.entries.length} demodulators operate on the{' '}
                  <strong>exact same received signal buffer r(t)</strong> generated by{' '}
                  {MODULATION_CATALOG[demodCompareMod].name} (
                  {GENERATION_METHOD_CATALOG[demodGenMethod].shortName}, fc = {carrierFrequency} Hz,
                  measured channel SNR ={' '}
                  {Number.isFinite(demodComparison.channel.measuredSnrDb)
                    ? `${demodComparison.channel.measuredSnrDb.toFixed(2)} dB`
                    : '∞'}
                  ).
                </div>
              </div>

              <AudioPlayerBar
                signals={[
                  { id: 'orig', label: 'Original m(t)', signal: demodComparison.message },
                  ...demodComparison.entries
                    .filter((e) => e.recovered !== null)
                    .map((entry) => ({
                      id: entry.demodulatorType,
                      label: DEMODULATOR_CATALOG[entry.demodulatorType].shortName,
                      signal: entry.recovered!,
                    })),
                ]}
              />

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <SignalPlot
                  title="Shared Channel Input r(t) vs Modulated s(t)"
                  subtitle={`Measured Channel SNR = ${Number.isFinite(demodComparison.channel.measuredSnrDb) ? `${demodComparison.channel.measuredSnrDb.toFixed(2)} dB` : 'Noise Off'}`}
                  description="Identical transmitted and channel-corrupted waveform fed simultaneously into every selected demodulator."
                  xLabel="Time (s)"
                  yLabel="Amplitude (V)"
                  defaultXRange={[0, 0.02]}
                  height={230}
                  traces={[
                    {
                      id: 'shared_tx',
                      label: 'Transmitted s(t)',
                      x: demodComparison.transmitted.time,
                      y: demodComparison.transmitted.samples,
                      color: '#94A3B8',
                      lineWidth: 1.3,
                    },
                    {
                      id: 'shared_rx',
                      label: 'Shared Received r(t)',
                      x: demodComparison.received.time,
                      y: demodComparison.received.samples,
                      color: '#0284C7',
                      lineWidth: 1.4,
                    },
                  ]}
                />

                <SignalPlot
                  title="Recovered Waveforms by Demodulator vs Original m(t)"
                  subtitle={`${MODULATION_CATALOG[demodCompareMod].shortName} Receiver Output Comparison`}
                  description="Contrasts recovery quality across detectors — e.g. Costas synchronization vs fixed LO attenuation, Diode+RC diagonal clipping vs analytic envelope, or FM PLL vs quadrature."
                  xLabel="Time (s)"
                  yLabel="Amplitude (V)"
                  height={230}
                  traces={[
                    {
                      id: 'orig_m',
                      label: 'Original m(t)',
                      x: demodComparison.message.time,
                      y: demodComparison.message.samples,
                      color: '#0F172A',
                      lineWidth: 2,
                    },
                    ...demodComparison.entries
                      .filter((e) => e.recovered !== null)
                      .map((entry, idx) => ({
                        id: `drec_${entry.demodulatorType}`,
                        label: `${DEMODULATOR_CATALOG[entry.demodulatorType].shortName} (r=${entry.correlation?.toFixed(3)})`,
                        x: entry.recovered!.time,
                        y: entry.recovered!.samples,
                        color: TRACE_COLORS[idx % TRACE_COLORS.length],
                        dashed: idx % 2 === 1,
                        lineWidth: 1.7,
                      })),
                  ]}
                />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <SignalPlot
                  title="Recovered Baseband Spectra |M̂_k(f)|"
                  subtitle="In-band harmonic fidelity & residual noise floor"
                  description="Shows baseband harmonic preservation and residual noise suppression for each demodulator topology."
                  xLabel="Frequency (Hz)"
                  yLabel="Magnitude (V)"
                  defaultXRange={[0, Math.max(800, effectiveMessageFreq * 4)]}
                  height={230}
                  traces={[
                    {
                      id: 'd_orig_sp',
                      label: 'Original |M(f)|',
                      x: demodComparison.messageSpectrum.frequencies,
                      y: demodComparison.messageSpectrum.magnitudes,
                      color: '#0F172A',
                      lineWidth: 2,
                    },
                    ...demodComparison.entries
                      .filter((e) => e.recoveredSpectrum !== null)
                      .map((entry, idx) => ({
                        id: `dsp_${entry.demodulatorType}`,
                        label: DEMODULATOR_CATALOG[entry.demodulatorType].shortName,
                        x: entry.recoveredSpectrum!.frequencies,
                        y: entry.recoveredSpectrum!.magnitudes,
                        color: TRACE_COLORS[idx % TRACE_COLORS.length],
                        lineWidth: 1.5,
                      })),
                  ]}
                />

                <SignalPlot
                  title="Instantaneous Reconstruction Error e_k(t) = m̂_k(t) − m(t)"
                  subtitle="Smaller amplitude indicates lower distortion and better noise suppression"
                  description="Plots sample-by-sample demodulation error directly."
                  xLabel="Time (s)"
                  yLabel="Error (V)"
                  height={230}
                  traces={demodErrorTraces}
                />
              </div>

              <div className="bg-white border border-slate-200 rounded-lg p-4">
                <h3 className="text-sm font-semibold text-slate-900 mb-3">
                  Demodulator Performance Comparison &amp; Selection
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 text-left">
                        <th className="py-2 pr-3 font-medium">Demodulator Topology</th>
                        <th className="py-2 px-2 font-medium">Category</th>
                        <th className="py-2 px-2 font-medium text-right">MSE (V²)</th>
                        <th className="py-2 px-2 font-medium text-right">RMSE (V)</th>
                        <th className="py-2 px-2 font-medium text-right">Output SNR (dB)</th>
                        <th className="py-2 px-2 font-medium text-right">Correlation r</th>
                        {onUseInSystemSim && (
                          <th className="py-2 pl-2 font-medium text-right">Use Method</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {demodComparison.entries.map((entry, idx) => {
                        const meta = DEMODULATOR_CATALOG[entry.demodulatorType];
                        return (
                          <tr key={entry.demodulatorType}>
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
                            <td className="py-2 px-2 text-slate-600 whitespace-nowrap">
                              {meta.category}
                            </td>
                            <td className="py-2 px-2 text-right font-mono tabular-nums">
                              {entry.mse !== null ? entry.mse.toExponential(3) : '—'}
                            </td>
                            <td className="py-2 px-2 text-right font-mono tabular-nums">
                              {entry.rmse !== null ? entry.rmse.toFixed(4) : '—'}
                            </td>
                            <td className="py-2 px-2 text-right font-mono tabular-nums">
                              {entry.outputSnrDb !== null ? entry.outputSnrDb.toFixed(2) : '> 40'}
                            </td>
                            <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold text-slate-900">
                              {entry.correlation !== null ? entry.correlation.toFixed(4) : '—'}
                            </td>
                            {onUseInSystemSim && (
                              <td className="py-2 pl-2 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleUseSelectedInLink({
                                      modulationType: demodCompareMod,
                                      generationMethod: demodGenMethod,
                                      demodulatorType: entry.demodulatorType,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium bg-sky-600 hover:bg-sky-700 text-white"
                                >
                                  Use Method
                                  <ArrowRight className="w-3 h-3" />
                                </button>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
