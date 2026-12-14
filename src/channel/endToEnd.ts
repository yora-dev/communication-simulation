import { generateWaveformByKind } from '../dsp/generators';
import { computeSingleSidedSpectrum } from '../dsp/fft';
import { compareSignals } from '../dsp/measurements';
import { modulateAmSignal } from '../modulation/am';
import { demodulateByMethod } from '../modulation/demodulators';
import { modulateFmSignal } from '../modulation/fm';
import { modulatePmSignal } from '../modulation/pm';
import {
  getDefaultDemodulator,
  getDefaultGenerationMethod,
  validateModDemodCompatibility,
  type CompatibilityCheckResult,
} from '../modulation/registry';
import type {
  AmMode,
  ChannelResult,
  DemodulatorKind,
  EndToEndResult,
  ModulationGenerationMethod,
  SignalData,
  SpectrumData,
  SystemModulationType,
  WaveformKind,
} from '../types/signal';
import { applyChannelEffects, computeMeanSquarePower } from './channel';

export interface EndToEndParams {
  waveform: WaveformKind;
  messageAmplitude: number;
  messageFrequency: number;
  dutyCycle?: number;
  modulationType: SystemModulationType;
  generationMethod?: ModulationGenerationMethod;
  armstrongMultiplierN?: number;
  demodulatorType?: DemodulatorKind;
  carrierAmplitude: number;
  carrierFrequency: number;
  amModulationIndex: number; // mu
  vsbVestigeRatio?: number; // alpha_v in [0.05, 0.9]
  fmFrequencyDeviationHz: number; // delta_f
  pmPhaseDeviationRad?: number; // delta_theta (rad)
  attenuationDb: number;
  snrDb: number;
  noiseEnabled: boolean;
  seed: number;
  samplingRate: number;
  duration: number;
  // Optional custom message signal (e.g. uploaded audio clip window)
  customMessage?: SignalData;
  customMessageBandwidthHz?: number;
  // Receiver / detector tuning controls
  rcTimeConstantMs?: number;
  phaseErrorDeg?: number;
  freqOffsetHz?: number;
  pllLoopBwHz?: number;
  lpfCutoffFactor?: number;
  agcEnabled?: boolean;
}

export interface ExtendedEndToEndResult extends EndToEndResult {
  generationMethod: ModulationGenerationMethod;
  demodulatorType: DemodulatorKind;
  compatibility: CompatibilityCheckResult;
  mse: number;
  transmittedPowerW: number;
  carrierPowerW: number;
  powerEfficiencyPercent: number;
}

export interface ModulationComparisonEntry {
  modulationType: SystemModulationType;
  generationMethod: ModulationGenerationMethod;
  demodulatorType: DemodulatorKind;
  result: ExtendedEndToEndResult;
}

export interface GenerationComparisonEntry {
  generationMethod: ModulationGenerationMethod;
  result: ExtendedEndToEndResult;
}

export interface GenerationComparisonReport {
  modulationType: SystemModulationType;
  demodulatorType: DemodulatorKind;
  message: SignalData;
  messageSpectrum: SpectrumData;
  entries: GenerationComparisonEntry[];
}

export interface ModulationComparisonReport {
  message: SignalData;
  messageSpectrum: SpectrumData;
  entries: ModulationComparisonEntry[];
}

export interface DemodulationComparisonEntry {
  demodulatorType: DemodulatorKind;
  compatibility: CompatibilityCheckResult;
  recovered: SignalData | null;
  recoveredSpectrum: SpectrumData | null;
  correlation: number | null;
  rmse: number | null;
  mse: number | null;
  outputSnrDb: number | null;
}

export interface DemodulationComparisonReport {
  modulationType: SystemModulationType;
  message: SignalData;
  carrier: SignalData;
  transmitted: SignalData;
  channel: ChannelResult;
  received: SignalData;
  messageSpectrum: SpectrumData;
  transmittedSpectrum: SpectrumData;
  receivedSpectrum: SpectrumData;
  bandwidthEstimateHz: number;
  entries: DemodulationComparisonEntry[];
}

const AM_MODE_MAP: Record<Exclude<SystemModulationType, 'fm' | 'pm'>, AmMode> = {
  am_conventional: 'conventional',
  am_dsb_sc: 'dsb_sc',
  am_ssb_usb: 'ssb_usb',
  am_ssb_lsb: 'ssb_lsb',
  am_vsb: 'vsb',
};

export function generateMessageByKind(params: {
  waveform: WaveformKind;
  amplitude: number;
  frequency: number;
  dutyCycle?: number;
  samplingRate: number;
  duration: number;
}): SignalData {
  const { waveform, amplitude, frequency, dutyCycle = 0.25, samplingRate, duration } = params;
  const labelMap: Record<WaveformKind, string> = {
    sinusoid: 'Message Sinusoid',
    cosine: 'Message Cosine',
    square: 'Message Square',
    sawtooth: 'Message Sawtooth',
    triangular: 'Message Triangular',
    rectangular_pulse: 'Message Pulse',
  };

  return generateWaveformByKind({
    waveform,
    amplitude,
    frequency,
    phaseDeg: 0,
    dcOffset: 0,
    dutyCycle,
    polarity: 'bipolar',
    samplingRate,
    duration,
    signalType: 'message',
    label: `${labelMap[waveform]} (${frequency} Hz)`,
  });
}

function buildMessageAndBandwidth(params: {
  waveform: WaveformKind;
  messageAmplitude: number;
  messageFrequency: number;
  dutyCycle?: number;
  samplingRate: number;
  duration: number;
  customMessage?: SignalData;
  customMessageBandwidthHz?: number;
}): { message: SignalData; msgBandwidthHz: number; targetPeak: number } {
  if (params.customMessage) {
    let peak = 0;
    for (let i = 0; i < params.customMessage.samples.length; i++) {
      const a = Math.abs(params.customMessage.samples[i]);
      if (a > peak) peak = a;
    }
    return {
      message: params.customMessage,
      msgBandwidthHz: params.customMessageBandwidthHz ?? Math.min(3400, params.customMessage.samplingRate * 0.2),
      targetPeak: peak > 1e-9 ? peak : 1,
    };
  }

  const message = generateMessageByKind({
    waveform: params.waveform,
    amplitude: params.messageAmplitude,
    frequency: params.messageFrequency,
    dutyCycle: params.dutyCycle,
    samplingRate: params.samplingRate,
    duration: params.duration,
  });

  const isSingleTone = params.waveform === 'sinusoid' || params.waveform === 'cosine';
  const msgBandwidthHz = isSingleTone ? params.messageFrequency : params.messageFrequency * 3;
  return {
    message,
    msgBandwidthHz,
    targetPeak: params.messageAmplitude,
  };
}

function modulateByScheme(options: {
  modulationType: SystemModulationType;
  generationMethod?: ModulationGenerationMethod;
  armstrongMultiplierN?: number;
  message: SignalData;
  msgBandwidthHz: number;
  carrierAmplitude: number;
  carrierFrequency: number;
  amModulationIndex: number;
  vsbVestigeRatio: number;
  fmFrequencyDeviationHz: number;
  pmPhaseDeviationRad: number;
}): {
  carrier: SignalData;
  transmitted: SignalData;
  bandwidthEstimateHz: number;
  carrierPowerW: number;
  transmittedPowerW: number;
  powerEfficiencyPercent: number;
} {
  const {
    modulationType,
    generationMethod,
    armstrongMultiplierN,
    message,
    msgBandwidthHz,
    carrierAmplitude,
    carrierFrequency,
    amModulationIndex,
    vsbVestigeRatio,
    fmFrequencyDeviationHz,
    pmPhaseDeviationRad,
  } = options;

  let carrier: SignalData;
  let transmitted: SignalData;
  let bandwidthEstimateHz: number;

  if (modulationType === 'fm') {
    const fmOut = modulateFmSignal({
      carrierAmplitude,
      carrierFrequency,
      frequencyDeviationHz: fmFrequencyDeviationHz,
      message,
      generationMethod,
      armstrongMultiplierN,
    });
    carrier = fmOut.carrier;
    transmitted = fmOut.modulated;
    bandwidthEstimateHz = 2 * (fmFrequencyDeviationHz + msgBandwidthHz);
  } else if (modulationType === 'pm') {
    const pmOut = modulatePmSignal({
      carrierAmplitude,
      carrierFrequency,
      phaseDeviationRad: pmPhaseDeviationRad,
      message,
      generationMethod,
      armstrongMultiplierN,
    });
    carrier = pmOut.carrier;
    transmitted = pmOut.modulated;
    bandwidthEstimateHz = 2 * (pmPhaseDeviationRad + 1) * msgBandwidthHz;
  } else {
    const mode = AM_MODE_MAP[modulationType];
    const amOut = modulateAmSignal({
      mode,
      carrierAmplitude,
      carrierFrequency,
      modulationIndex: amModulationIndex,
      message,
      vsbVestigeRatio,
      messageBandwidthHz: msgBandwidthHz,
      generationMethod,
    });
    carrier = amOut.carrier;
    transmitted = amOut.modulated;
    bandwidthEstimateHz =
      mode === 'ssb_usb' || mode === 'ssb_lsb'
        ? msgBandwidthHz
        : mode === 'vsb'
          ? (1 + vsbVestigeRatio) * msgBandwidthHz
          : 2 * msgBandwidthHz;
  }

  const transmittedPowerW = computeMeanSquarePower(transmitted.samples);
  let carrierPowerW = 0;
  let powerEfficiencyPercent = 100;

  if (modulationType === 'am_conventional') {
    carrierPowerW = (carrierAmplitude * carrierAmplitude) / 2;
    const sbPower = Math.max(0, transmittedPowerW - carrierPowerW);
    powerEfficiencyPercent = transmittedPowerW > 0 ? (sbPower / transmittedPowerW) * 100 : 0;
  } else if (modulationType === 'fm' || modulationType === 'pm') {
    carrierPowerW = (carrierAmplitude * carrierAmplitude) / 2;
    powerEfficiencyPercent = 100; // Constant envelope 100% transmitter amplifier utilization
  } else {
    // DSB-SC, SSB-USB, SSB-LSB, VSB all suppress the carrier
    carrierPowerW = 0;
    powerEfficiencyPercent = 100;
  }

  return {
    carrier,
    transmitted,
    bandwidthEstimateHz,
    carrierPowerW,
    transmittedPowerW,
    powerEfficiencyPercent,
  };
}

/**
 * Runs the unified end-to-end communication system simulation:
 * Message Source -> Modulator -> Channel (Attenuation + AWGN) -> Selected Demodulator -> Recovered Message
 */
export function runEndToEndSimulation(params: EndToEndParams): ExtendedEndToEndResult {
  const { message, msgBandwidthHz, targetPeak } = buildMessageAndBandwidth({
    waveform: params.waveform,
    messageAmplitude: params.messageAmplitude,
    messageFrequency: params.messageFrequency,
    dutyCycle: params.dutyCycle,
    samplingRate: params.samplingRate,
    duration: params.duration,
    customMessage: params.customMessage,
    customMessageBandwidthHz: params.customMessageBandwidthHz,
  });

  const demodulatorType = params.demodulatorType ?? getDefaultDemodulator(params.modulationType);
  const generationMethod = params.generationMethod ?? getDefaultGenerationMethod(params.modulationType);
  const pmDeltaTheta = params.pmPhaseDeviationRad ?? 2.0;
  const vsbVestigeRatio = params.vsbVestigeRatio ?? 0.25;

  const compatibility = validateModDemodCompatibility(params.modulationType, demodulatorType, {
    amModulationIndex: params.amModulationIndex,
    vsbVestigeRatio,
    fmFrequencyDeviationHz: params.fmFrequencyDeviationHz,
    pmPhaseDeviationRad: pmDeltaTheta,
    phaseErrorDeg: params.phaseErrorDeg,
    freqOffsetHz: params.freqOffsetHz,
    rcTimeConstantMs: params.rcTimeConstantMs,
    carrierFrequencyHz: params.carrierFrequency,
    messageFrequencyHz: msgBandwidthHz,
  });

  if (!compatibility.compatible) {
    throw new Error(`${compatibility.summary}: ${compatibility.reason}`);
  }

  const {
    carrier,
    transmitted,
    bandwidthEstimateHz,
    carrierPowerW,
    transmittedPowerW,
    powerEfficiencyPercent,
  } = modulateByScheme({
    modulationType: params.modulationType,
    generationMethod,
    armstrongMultiplierN: params.armstrongMultiplierN,
    message,
    msgBandwidthHz,
    carrierAmplitude: params.carrierAmplitude,
    carrierFrequency: params.carrierFrequency,
    amModulationIndex: params.amModulationIndex,
    vsbVestigeRatio,
    fmFrequencyDeviationHz: params.fmFrequencyDeviationHz,
    pmPhaseDeviationRad: pmDeltaTheta,
  });

  const channel = applyChannelEffects(transmitted, {
    attenuationDb: params.attenuationDb,
    snrDb: params.snrDb,
    seed: params.seed,
    noiseEnabled: params.noiseEnabled,
  });

  const received = channel.output;
  const agcEnabled = params.agcEnabled ?? true;
  const agcGain = agcEnabled && channel.linearGain > 1e-9 ? 1 / channel.linearGain : 1;
  const rxInput: SignalData = {
    ...received,
    samples: received.samples.map((v) => v * agcGain),
  };

  const { demodulated: recovered } = demodulateByMethod({
    received: rxInput,
    modulationType: params.modulationType,
    demodulatorType,
    carrierFrequency: params.carrierFrequency,
    carrierAmplitude: params.carrierAmplitude,
    amModulationIndex: params.amModulationIndex,
    fmFrequencyDeviationHz: params.fmFrequencyDeviationHz,
    pmPhaseDeviationRad: pmDeltaTheta,
    messageBandwidthHz: msgBandwidthHz,
    targetMessagePeak: targetPeak,
    carsonBandwidthHz: bandwidthEstimateHz,
    rcTimeConstantMs: params.rcTimeConstantMs,
    phaseErrorDeg: params.phaseErrorDeg,
    freqOffsetHz: params.freqOffsetHz,
    pllLoopBwHz: params.pllLoopBwHz,
    lpfCutoffFactor: params.lpfCutoffFactor,
    enforceCompatibility: true,
  });

  // Evaluate on interior 90% to avoid Hilbert / filter edge artifacts
  const n = message.samples.length;
  const margin = Math.max(2, Math.floor(n * 0.05));
  const cmp = compareSignals(
    { ...message, samples: message.samples.slice(margin, n - margin) },
    { ...recovered, samples: recovered.samples.slice(margin, n - margin) }
  );

  return {
    modulationType: params.modulationType,
    generationMethod,
    demodulatorType,
    compatibility,
    message,
    carrier,
    transmitted,
    channel,
    received,
    recovered,
    messageSpectrum: computeSingleSidedSpectrum(message),
    transmittedSpectrum: computeSingleSidedSpectrum(transmitted),
    receivedSpectrum: computeSingleSidedSpectrum(received),
    recoveredSpectrum: computeSingleSidedSpectrum(recovered),
    bandwidthEstimateHz,
    reconstructionCorrelation: cmp.correlation,
    reconstructionRmse: cmp.rmse,
    mse: cmp.rmse * cmp.rmse,
    recoveredSnrEstimateDb: cmp.snrEstimateDb,
    transmittedPowerW,
    carrierPowerW,
    powerEfficiencyPercent,
  };
}

/**
 * Compares 2+ modulation methods under the EXACT same input message, carrier settings,
 * channel attenuation, and AWGN noise seed.
 */
export function runModulationComparison(params: {
  schemes: SystemModulationType[];
  generationMethodOverrides?: Partial<Record<SystemModulationType, ModulationGenerationMethod>>;
  demodulatorOverrides?: Partial<Record<SystemModulationType, DemodulatorKind>>;
  armstrongMultiplierN?: number;
  waveform: WaveformKind;
  messageAmplitude: number;
  messageFrequency: number;
  dutyCycle?: number;
  customMessage?: SignalData;
  customMessageBandwidthHz?: number;
  carrierAmplitude: number;
  carrierFrequency: number;
  amModulationIndex: number;
  vsbVestigeRatio?: number;
  fmFrequencyDeviationHz: number;
  pmPhaseDeviationRad?: number;
  attenuationDb: number;
  snrDb: number;
  noiseEnabled: boolean;
  seed: number;
  samplingRate: number;
  duration: number;
}): ModulationComparisonReport {
  const { message, msgBandwidthHz } = buildMessageAndBandwidth({
    waveform: params.waveform,
    messageAmplitude: params.messageAmplitude,
    messageFrequency: params.messageFrequency,
    dutyCycle: params.dutyCycle,
    samplingRate: params.samplingRate,
    duration: params.duration,
    customMessage: params.customMessage,
    customMessageBandwidthHz: params.customMessageBandwidthHz,
  });

  const entries: ModulationComparisonEntry[] = params.schemes.map((scheme) => {
    const generationMethod =
      params.generationMethodOverrides?.[scheme] ?? getDefaultGenerationMethod(scheme);
    const demodulatorType = params.demodulatorOverrides?.[scheme] ?? getDefaultDemodulator(scheme);
    const result = runEndToEndSimulation({
      waveform: params.waveform,
      messageAmplitude: params.messageAmplitude,
      messageFrequency: params.messageFrequency,
      dutyCycle: params.dutyCycle,
      customMessage: message,
      customMessageBandwidthHz: msgBandwidthHz,
      modulationType: scheme,
      generationMethod,
      armstrongMultiplierN: params.armstrongMultiplierN,
      demodulatorType,
      carrierAmplitude: params.carrierAmplitude,
      carrierFrequency: params.carrierFrequency,
      amModulationIndex: params.amModulationIndex,
      vsbVestigeRatio: params.vsbVestigeRatio,
      fmFrequencyDeviationHz: params.fmFrequencyDeviationHz,
      pmPhaseDeviationRad: params.pmPhaseDeviationRad,
      attenuationDb: params.attenuationDb,
      snrDb: params.snrDb,
      noiseEnabled: params.noiseEnabled,
      seed: params.seed,
      samplingRate: params.samplingRate,
      duration: params.duration,
    });
    return {
      modulationType: scheme,
      generationMethod,
      demodulatorType,
      result,
    };
  });

  return {
    message,
    messageSpectrum: computeSingleSidedSpectrum(message),
    entries,
  };
}

/**
 * Compares multiple modulator generation circuit methods for the SAME modulation scheme
 * on identical input signal, channel settings, and demodulator.
 */
export function runGenerationComparison(params: {
  modulationType: SystemModulationType;
  generationMethods: ModulationGenerationMethod[];
  demodulatorType?: DemodulatorKind;
  armstrongMultiplierN?: number;
  waveform: WaveformKind;
  messageAmplitude: number;
  messageFrequency: number;
  dutyCycle?: number;
  customMessage?: SignalData;
  customMessageBandwidthHz?: number;
  carrierAmplitude: number;
  carrierFrequency: number;
  amModulationIndex: number;
  vsbVestigeRatio?: number;
  fmFrequencyDeviationHz: number;
  pmPhaseDeviationRad?: number;
  attenuationDb: number;
  snrDb: number;
  noiseEnabled: boolean;
  seed: number;
  samplingRate: number;
  duration: number;
}): GenerationComparisonReport {
  const demodulatorType = params.demodulatorType ?? getDefaultDemodulator(params.modulationType);
  const { message, msgBandwidthHz } = buildMessageAndBandwidth({
    waveform: params.waveform,
    messageAmplitude: params.messageAmplitude,
    messageFrequency: params.messageFrequency,
    dutyCycle: params.dutyCycle,
    samplingRate: params.samplingRate,
    duration: params.duration,
    customMessage: params.customMessage,
    customMessageBandwidthHz: params.customMessageBandwidthHz,
  });

  const entries: GenerationComparisonEntry[] = params.generationMethods.map((generationMethod) => ({
    generationMethod,
    result: runEndToEndSimulation({
      waveform: params.waveform,
      messageAmplitude: params.messageAmplitude,
      messageFrequency: params.messageFrequency,
      dutyCycle: params.dutyCycle,
      customMessage: message,
      customMessageBandwidthHz: msgBandwidthHz,
      modulationType: params.modulationType,
      generationMethod,
      armstrongMultiplierN: params.armstrongMultiplierN,
      demodulatorType,
      carrierAmplitude: params.carrierAmplitude,
      carrierFrequency: params.carrierFrequency,
      amModulationIndex: params.amModulationIndex,
      vsbVestigeRatio: params.vsbVestigeRatio,
      fmFrequencyDeviationHz: params.fmFrequencyDeviationHz,
      pmPhaseDeviationRad: params.pmPhaseDeviationRad,
      attenuationDb: params.attenuationDb,
      snrDb: params.snrDb,
      noiseEnabled: params.noiseEnabled,
      seed: params.seed,
      samplingRate: params.samplingRate,
      duration: params.duration,
    }),
  }));

  return {
    modulationType: params.modulationType,
    demodulatorType,
    message,
    messageSpectrum: computeSingleSidedSpectrum(message),
    entries,
  };
}

/**
 * Compares multiple demodulation methods against the IDENTICAL transmitted and
 * noisy received channel buffer r(t) (same noise realization, same channel conditions).
 */
export function runDemodulationComparison(params: {
  modulationType: SystemModulationType;
  generationMethod?: ModulationGenerationMethod;
  armstrongMultiplierN?: number;
  demodulators: DemodulatorKind[];
  waveform: WaveformKind;
  messageAmplitude: number;
  messageFrequency: number;
  dutyCycle?: number;
  customMessage?: SignalData;
  customMessageBandwidthHz?: number;
  carrierAmplitude: number;
  carrierFrequency: number;
  amModulationIndex: number;
  vsbVestigeRatio?: number;
  fmFrequencyDeviationHz: number;
  pmPhaseDeviationRad?: number;
  attenuationDb: number;
  snrDb: number;
  noiseEnabled: boolean;
  seed: number;
  samplingRate: number;
  duration: number;
  rcTimeConstantMs?: number;
  phaseErrorDeg?: number;
  freqOffsetHz?: number;
  pllLoopBwHz?: number;
  lpfCutoffFactor?: number;
  agcEnabled?: boolean;
}): DemodulationComparisonReport {
  const { message, msgBandwidthHz, targetPeak } = buildMessageAndBandwidth({
    waveform: params.waveform,
    messageAmplitude: params.messageAmplitude,
    messageFrequency: params.messageFrequency,
    dutyCycle: params.dutyCycle,
    samplingRate: params.samplingRate,
    duration: params.duration,
    customMessage: params.customMessage,
    customMessageBandwidthHz: params.customMessageBandwidthHz,
  });

  const pmDeltaTheta = params.pmPhaseDeviationRad ?? 2.0;
  const vsbVestigeRatio = params.vsbVestigeRatio ?? 0.25;

  const { carrier, transmitted, bandwidthEstimateHz } = modulateByScheme({
    modulationType: params.modulationType,
    generationMethod: params.generationMethod,
    armstrongMultiplierN: params.armstrongMultiplierN,
    message,
    msgBandwidthHz,
    carrierAmplitude: params.carrierAmplitude,
    carrierFrequency: params.carrierFrequency,
    amModulationIndex: params.amModulationIndex,
    vsbVestigeRatio,
    fmFrequencyDeviationHz: params.fmFrequencyDeviationHz,
    pmPhaseDeviationRad: pmDeltaTheta,
  });

  // Apply channel ONCE so EVERY demodulator receives the exact same r(t) waveform
  const channel = applyChannelEffects(transmitted, {
    attenuationDb: params.attenuationDb,
    snrDb: params.snrDb,
    seed: params.seed,
    noiseEnabled: params.noiseEnabled,
  });

  const received = channel.output;
  const agcEnabled = params.agcEnabled ?? true;
  const agcGain = agcEnabled && channel.linearGain > 1e-9 ? 1 / channel.linearGain : 1;
  const sharedRxForDemod: SignalData = {
    ...received,
    samples: received.samples.map((v) => v * agcGain),
  };

  const n = message.samples.length;
  const margin = Math.max(2, Math.floor(n * 0.05));
  const refSlice = { ...message, samples: message.samples.slice(margin, n - margin) };

  const entries: DemodulationComparisonEntry[] = params.demodulators.map((demodulatorType) => {
    const compatibility = validateModDemodCompatibility(params.modulationType, demodulatorType, {
      amModulationIndex: params.amModulationIndex,
      vsbVestigeRatio,
      fmFrequencyDeviationHz: params.fmFrequencyDeviationHz,
      pmPhaseDeviationRad: pmDeltaTheta,
      phaseErrorDeg: params.phaseErrorDeg,
      freqOffsetHz: params.freqOffsetHz,
      rcTimeConstantMs: params.rcTimeConstantMs,
      carrierFrequencyHz: params.carrierFrequency,
      messageFrequencyHz: msgBandwidthHz,
    });

    if (!compatibility.compatible) {
      return {
        demodulatorType,
        compatibility,
        recovered: null,
        recoveredSpectrum: null,
        correlation: null,
        rmse: null,
        mse: null,
        outputSnrDb: null,
      };
    }

    const { demodulated } = demodulateByMethod({
      received: sharedRxForDemod,
      modulationType: params.modulationType,
      demodulatorType,
      carrierFrequency: params.carrierFrequency,
      carrierAmplitude: params.carrierAmplitude,
      amModulationIndex: params.amModulationIndex,
      fmFrequencyDeviationHz: params.fmFrequencyDeviationHz,
      pmPhaseDeviationRad: pmDeltaTheta,
      messageBandwidthHz: msgBandwidthHz,
      targetMessagePeak: targetPeak,
      carsonBandwidthHz: bandwidthEstimateHz,
      rcTimeConstantMs: params.rcTimeConstantMs,
      phaseErrorDeg: params.phaseErrorDeg,
      freqOffsetHz: params.freqOffsetHz,
      pllLoopBwHz: params.pllLoopBwHz,
      lpfCutoffFactor: params.lpfCutoffFactor,
      enforceCompatibility: true,
    });

    const cmp = compareSignals(refSlice, {
      ...demodulated,
      samples: demodulated.samples.slice(margin, n - margin),
    });

    return {
      demodulatorType,
      compatibility,
      recovered: demodulated,
      recoveredSpectrum: computeSingleSidedSpectrum(demodulated),
      correlation: cmp.correlation,
      rmse: cmp.rmse,
      mse: cmp.rmse * cmp.rmse,
      outputSnrDb: cmp.snrEstimateDb,
    };
  });

  return {
    modulationType: params.modulationType,
    message,
    carrier,
    transmitted,
    channel,
    received,
    messageSpectrum: computeSingleSidedSpectrum(message),
    transmittedSpectrum: computeSingleSidedSpectrum(transmitted),
    receivedSpectrum: computeSingleSidedSpectrum(received),
    bandwidthEstimateHz,
    entries,
  };
}
