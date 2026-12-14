import {
  bandPassFilterZeroPhase,
  computeComplexFft,
  computeSingleSidedSpectrum,
  lowPassFilterZeroPhase,
} from '../dsp/fft';
import { createTimeAxis, validateSamplingAndDuration } from '../dsp/generators';
import { applyChannelEffects, computeMeanSquarePower } from '../channel/channel';
import { runEndToEndSimulation } from '../channel/endToEnd';
import { demodulateFmSignal, modulateFmSignal } from '../modulation/fm';
import type {
  EndToEndResult,
  SignalData,
  SpectrumData,
  SystemModulationType,
  ValidationMessage,
  WaveformKind,
} from '../types/signal';

export const BOLTZMANN_J_PER_K = 1.380649e-23;
export const SPEED_OF_LIGHT_M_PER_S = 299_792_458;

export interface ReceiverNoiseSimParams {
  modulationType: SystemModulationType;
  waveform?: WaveformKind;
  dutyCycle?: number;
  messageAmplitude: number;
  messageFrequency: number;
  carrierAmplitude: number;
  carrierFrequency: number;
  amModulationIndex: number;
  fmFrequencyDeviationHz: number;
  pmPhaseDeviationRad: number;
  channelSnrDb: number;
  attenuationDb: number;
  seed: number;
  samplingRate: number;
  duration: number;
}

export interface ReceiverNoiseAnalysisResult {
  cleanRun: EndToEndResult;
  noisyRun: EndToEndResult;
  cleanSpectrum: SpectrumData;
  noisySpectrum: SpectrumData;
  cleanRecoveredSpectrum: SpectrumData;
  noisyRecoveredSpectrum: SpectrumData;
  recoveredCleanBandlimited: SignalData;
  recoveredNoisyBandlimited: SignalData;
  ifBandwidthHz: number;
  basebandBandwidthHz: number;
  channelInputPowerW: number;
  channelNoisePowerW: number;
  channelSnrLinear: number;
  channelSnrDb: number;
  preDetectionMeasuredSignalPowerW: number;
  preDetectionMeasuredNoisePowerW: number;
  preDetectionMeasuredSnrLinear: number;
  preDetectionMeasuredSnrDb: number;
  preDetectionTheoreticalSnrLinear: number;
  preDetectionTheoreticalSnrDb: number;
  gammaBasebandTheoreticalLinear: number;
  gammaBasebandTheoreticalDb: number;
  postDetectionTheoreticalSnrLinear: number;
  postDetectionTheoreticalSnrDb: number;
  postDetectionMeasuredSignalPowerW: number;
  postDetectionMeasuredNoisePowerW: number;
  postDetectionMeasuredSnrLinear: number;
  postDetectionMeasuredSnrDb: number;
  processingGainMeasuredDb: number;
  processingGainTheoreticalDb: number;
  theoreticalEquationNote: string;
  thresholdWarning: string | null;
}

export interface SnrSweepPoint {
  channelSnrDb: number;
  preDetectionSnrDb: number;
  theoreticalOutputSnrDb: number;
  measuredOutputSnrDb: number;
  basebandReferenceDb: number;
}

/**
 * Computes theoretical pre-detection IF SNR, baseband gamma = Si/(N0*W),
 * and post-detection output SNR for analog modulation schemes.
 */
export function computeTheoreticalAnalogSnr(params: {
  modulationType: SystemModulationType;
  channelSnrLinear: number;
  samplingRate: number;
  messageFrequency: number;
  amModulationIndex: number;
  fmFrequencyDeviationHz: number;
  pmPhaseDeviationRad: number;
}): {
  ifBandwidthHz: number;
  basebandBandwidthHz: number;
  preDetectionSnrLinear: number;
  gammaLinear: number;
  postDetectionSnrLinear: number;
  equationNote: string;
} {
  const {
    modulationType,
    channelSnrLinear,
    samplingRate,
    messageFrequency,
    amModulationIndex,
    fmFrequencyDeviationHz,
    pmPhaseDeviationRad,
  } = params;

  const nyquistBw = samplingRate / 2;
  const w = Math.max(1, messageFrequency);

  let ifBandwidthHz = 2 * w;
  if (modulationType === 'am_ssb_usb' || modulationType === 'am_ssb_lsb') {
    ifBandwidthHz = w;
  } else if (modulationType === 'am_vsb') {
    ifBandwidthHz = 1.25 * w;
  } else if (modulationType === 'fm') {
    ifBandwidthHz = 2 * (fmFrequencyDeviationHz + w);
  } else if (modulationType === 'pm') {
    ifBandwidthHz = 2 * (pmPhaseDeviationRad * w + w);
  }

  // Clamp IF bandwidth cleanly below Nyquist so discrete ratios stay physical
  const effectiveIfBw = Math.min(nyquistBw, Math.max(w, ifBandwidthHz));
  const gammaLinear = channelSnrLinear * (nyquistBw / w);
  const preDetectionSnrLinear = channelSnrLinear * (nyquistBw / effectiveIfBw);

  let postDetectionSnrLinear = gammaLinear;
  let equationNote = 'SNR_o = γ = S_i / (N_0·W)';

  if (modulationType === 'am_conventional') {
    const muEff = Math.min(amModulationIndex, 1.0);
    const factor = (muEff * muEff) / (2 + muEff * muEff);
    postDetectionSnrLinear = factor * gammaLinear;
    equationNote = `SNR_o = [μ² / (2 + μ²)] · γ  (μ = ${amModulationIndex.toFixed(2)}, envelope detection above threshold)`;
  } else if (modulationType === 'am_dsb_sc') {
    postDetectionSnrLinear = gammaLinear;
    equationNote = 'SNR_o = γ = 2 · SNR_IF  (coherent DSB-SC detection)';
  } else if (modulationType === 'am_ssb_usb' || modulationType === 'am_ssb_lsb') {
    postDetectionSnrLinear = gammaLinear;
    equationNote = 'SNR_o = γ = SNR_IF  (coherent SSB detection, B_IF = W)';
  } else if (modulationType === 'am_vsb') {
    postDetectionSnrLinear = gammaLinear;
    equationNote = 'SNR_o ≈ γ = (1 + α_v)·SNR_IF  (coherent VSB detection, B_IF ≈ 1.25·W)';
  } else if (modulationType === 'fm') {
    const beta = fmFrequencyDeviationHz / w;
    postDetectionSnrLinear = 1.5 * beta * beta * gammaLinear;
    equationNote = `SNR_o = (3/2)·β²·γ = 3·β²·(β + 1)·SNR_IF  (β = ${beta.toFixed(2)}, above ~10 dB FM threshold)`;
  } else if (modulationType === 'pm') {
    postDetectionSnrLinear = 0.5 * pmPhaseDeviationRad * pmPhaseDeviationRad * gammaLinear;
    equationNote = `SNR_o = (1/2)·Δθ²·γ  (Δθ = ${pmPhaseDeviationRad.toFixed(2)} rad, coherent phase demodulation above threshold)`;
  }

  return {
    ifBandwidthHz: effectiveIfBw,
    basebandBandwidthHz: w,
    preDetectionSnrLinear,
    gammaLinear,
    postDetectionSnrLinear,
    equationNote,
  };
}

/**
 * Runs paired clean vs noisy end-to-end simulations and measures both pre-detection
 * RF/IF bandpass SNR and post-detection baseband SNR within message bandwidth W.
 */
export function analyzeReceiverNoisePerformance(
  params: ReceiverNoiseSimParams
): ReceiverNoiseAnalysisResult {
  const waveform = params.waveform ?? 'sinusoid';
  const dutyCycle = params.dutyCycle ?? 0.3;
  const isSingleTone = waveform === 'sinusoid' || waveform === 'cosine';

  const baseConfig = {
    waveform,
    dutyCycle,
    messageAmplitude: params.messageAmplitude,
    messageFrequency: params.messageFrequency,
    modulationType: params.modulationType,
    carrierAmplitude: params.carrierAmplitude,
    carrierFrequency: params.carrierFrequency,
    amModulationIndex: params.amModulationIndex,
    fmFrequencyDeviationHz: params.fmFrequencyDeviationHz,
    pmPhaseDeviationRad: params.pmPhaseDeviationRad,
    attenuationDb: params.attenuationDb,
    snrDb: params.channelSnrDb,
    seed: params.seed,
    samplingRate: params.samplingRate,
    duration: params.duration,
  };

  const cleanRun = runEndToEndSimulation({ ...baseConfig, noiseEnabled: false });
  const noisyRun = runEndToEndSimulation({ ...baseConfig, noiseEnabled: true });

  const theo = computeTheoreticalAnalogSnr({
    modulationType: params.modulationType,
    channelSnrLinear: Math.pow(10, params.channelSnrDb / 10),
    samplingRate: params.samplingRate,
    messageFrequency: params.messageFrequency,
    amModulationIndex: params.amModulationIndex,
    fmFrequencyDeviationHz: params.fmFrequencyDeviationHz,
    pmPhaseDeviationRad: params.pmPhaseDeviationRad,
  });

  // Pre-detection IF measurement: bandpass channel attenuated signal & noise inside B_IF
  const n = noisyRun.received.samples.length;
  const margin = Math.max(4, Math.floor(n * 0.08));
  const halfIf = theo.ifBandwidthHz * 0.5;
  const bpLow = Math.max(5, params.carrierFrequency - halfIf);
  const bpHigh = Math.min(params.samplingRate * 0.48, params.carrierFrequency + halfIf);

  const ifCleanSignal = bandPassFilterZeroPhase(
    noisyRun.channel.attenuated.samples,
    params.samplingRate,
    bpLow,
    bpHigh
  );
  const ifNoise = bandPassFilterZeroPhase(
    noisyRun.channel.noise.samples,
    params.samplingRate,
    bpLow,
    bpHigh
  );

  const preDetectionMeasuredSignalPowerW = computeMeanSquarePower(
    ifCleanSignal.slice(margin, n - margin)
  );
  const preDetectionMeasuredNoisePowerW = Math.max(
    1e-18,
    computeMeanSquarePower(ifNoise.slice(margin, n - margin))
  );
  const preDetectionMeasuredSnrLinear =
    preDetectionMeasuredSignalPowerW / preDetectionMeasuredNoisePowerW;
  const preDetectionMeasuredSnrDb = 10 * Math.log10(Math.max(preDetectionMeasuredSnrLinear, 1e-12));

  // Post-detection baseband measurement: preserve harmonics when modulating non-sinusoids
  const lpfCutoff = isSingleTone
    ? Math.min(params.carrierFrequency * 0.35, Math.max(params.messageFrequency * 1.15, 25))
    : Math.min(params.carrierFrequency * 0.42, Math.max(params.messageFrequency * 3.2, 25));
  const lpfTransition = Math.max(8, params.messageFrequency * 0.25);

  const cleanRecFiltered = lowPassFilterZeroPhase(
    cleanRun.recovered.samples,
    params.samplingRate,
    lpfCutoff,
    lpfTransition
  );
  const noisyRecFiltered = lowPassFilterZeroPhase(
    noisyRun.recovered.samples,
    params.samplingRate,
    lpfCutoff,
    lpfTransition
  );

  // Remove residual DC offset before measuring AC baseband SNR
  const cleanSlice = cleanRecFiltered.slice(margin, n - margin);
  const noisySlice = noisyRecFiltered.slice(margin, n - margin);
  const meanClean = cleanSlice.reduce((a, b) => a + b, 0) / cleanSlice.length;
  const meanNoisy = noisySlice.reduce((a, b) => a + b, 0) / noisySlice.length;

  const errorSlice = new Array<number>(cleanSlice.length);
  const cleanZeroMean = new Array<number>(cleanSlice.length);
  for (let i = 0; i < cleanSlice.length; i++) {
    cleanZeroMean[i] = cleanSlice[i] - meanClean;
    errorSlice[i] = noisySlice[i] - meanNoisy - cleanZeroMean[i];
  }

  const postDetectionMeasuredSignalPowerW = computeMeanSquarePower(cleanZeroMean);
  const postDetectionMeasuredNoisePowerW = Math.max(1e-18, computeMeanSquarePower(errorSlice));
  const postDetectionMeasuredSnrLinear =
    postDetectionMeasuredSignalPowerW / postDetectionMeasuredNoisePowerW;
  const postDetectionMeasuredSnrDb =
    10 * Math.log10(Math.max(postDetectionMeasuredSnrLinear, 1e-12));

  const channelInputPowerW = noisyRun.channel.signalPowerAfterAtten;
  const channelNoisePowerW = Math.max(1e-18, noisyRun.channel.noisePowerMeasured);
  const channelSnrLinear = channelInputPowerW / channelNoisePowerW;
  const channelSnrDb = 10 * Math.log10(Math.max(channelSnrLinear, 1e-12));

  const preDetectionTheoreticalSnrDb = 10 * Math.log10(Math.max(theo.preDetectionSnrLinear, 1e-12));
  const postDetectionTheoreticalSnrDb =
    10 * Math.log10(Math.max(theo.postDetectionSnrLinear, 1e-12));

  let thresholdWarning: string | null = null;
  if (
    (params.modulationType === 'fm' || params.modulationType === 'pm') &&
    preDetectionTheoreticalSnrDb < 10
  ) {
    thresholdWarning = `Pre-detection IF SNR (${preDetectionTheoreticalSnrDb.toFixed(1)} dB) is below the ~10 dB angle-modulation threshold. Phase-unwrapping noise clicks degrade measured output SNR below the high-SNR linear prediction.`;
  } else if (
    params.modulationType === 'am_conventional' &&
    params.amModulationIndex > 1
  ) {
    thresholdWarning =
      'Conventional AM is overmodulated (μ > 1), introducing envelope distortion even before noise is added.';
  } else if (
    params.modulationType === 'am_conventional' &&
    preDetectionTheoreticalSnrDb < 10
  ) {
    thresholdWarning = `Pre-detection IF SNR (${preDetectionTheoreticalSnrDb.toFixed(1)} dB) is near or below the envelope-detector threshold (~10 dB).`;
  }

  const recoveredCleanBandlimited: SignalData = {
    ...cleanRun.recovered,
    samples: cleanRecFiltered,
    label: 'Noise-Free Recovered (W-filtered)',
  };
  const recoveredNoisyBandlimited: SignalData = {
    ...noisyRun.recovered,
    samples: noisyRecFiltered,
    label: 'Noisy Recovered (W-filtered)',
  };

  return {
    cleanRun,
    noisyRun,
    cleanSpectrum: computeSingleSidedSpectrum(cleanRun.channel.attenuated),
    noisySpectrum: computeSingleSidedSpectrum(noisyRun.received),
    cleanRecoveredSpectrum: computeSingleSidedSpectrum(recoveredCleanBandlimited),
    noisyRecoveredSpectrum: computeSingleSidedSpectrum(recoveredNoisyBandlimited),
    recoveredCleanBandlimited,
    recoveredNoisyBandlimited,
    ifBandwidthHz: theo.ifBandwidthHz,
    basebandBandwidthHz: theo.basebandBandwidthHz,
    channelInputPowerW,
    channelNoisePowerW,
    channelSnrLinear,
    channelSnrDb,
    preDetectionMeasuredSignalPowerW,
    preDetectionMeasuredNoisePowerW,
    preDetectionMeasuredSnrLinear,
    preDetectionMeasuredSnrDb,
    preDetectionTheoreticalSnrLinear: theo.preDetectionSnrLinear,
    preDetectionTheoreticalSnrDb,
    gammaBasebandTheoreticalLinear: theo.gammaLinear,
    gammaBasebandTheoreticalDb: 10 * Math.log10(Math.max(theo.gammaLinear, 1e-12)),
    postDetectionTheoreticalSnrLinear: theo.postDetectionSnrLinear,
    postDetectionTheoreticalSnrDb,
    postDetectionMeasuredSignalPowerW,
    postDetectionMeasuredNoisePowerW,
    postDetectionMeasuredSnrLinear,
    postDetectionMeasuredSnrDb,
    processingGainMeasuredDb: postDetectionMeasuredSnrDb - preDetectionMeasuredSnrDb,
    processingGainTheoreticalDb: postDetectionTheoreticalSnrDb - preDetectionTheoreticalSnrDb,
    theoreticalEquationNote: isSingleTone
      ? theo.equationNote
      : `${theo.equationNote} [single-tone theory reference; measured uses ${waveform.replace('_', ' ')}]`,
    thresholdWarning,
  };
}

/**
 * Sweeps channel SNR across [minSnrDb, maxSnrDb] to visualize pre-detection vs
 * post-detection SNR (measured vs theoretical) and threshold behavior.
 */
export function sweepReceiverSnrCurve(
  params: Omit<ReceiverNoiseSimParams, 'channelSnrDb'>,
  snrValuesDb: number[] = [-8, -4, 0, 4, 8, 12, 16, 20, 24, 28]
): SnrSweepPoint[] {
  return snrValuesDb.map((snr) => {
    const res = analyzeReceiverNoisePerformance({ ...params, channelSnrDb: snr });
    return {
      channelSnrDb: snr,
      preDetectionSnrDb: res.preDetectionTheoreticalSnrDb,
      theoreticalOutputSnrDb: res.postDetectionTheoreticalSnrDb,
      measuredOutputSnrDb: res.postDetectionMeasuredSnrDb,
      basebandReferenceDb: res.gammaBasebandTheoreticalDb,
    };
  });
}

// ============================================================================
// 3. RECEIVER NOISE FIGURE
// ============================================================================

export type NoiseFigureInputMode = 'direct_powers' | 'gain_and_added_noise';

export interface NoiseFigureParams {
  mode: NoiseFigureInputMode;
  signalInW: number;
  noiseInW: number;
  signalOutW: number;
  noiseOutW: number;
  gainDb: number;
  addedOutputNoiseW: number;
}

export interface NoiseFigureResult {
  valid: boolean;
  messages: ValidationMessage[];
  snrInLinear: number;
  snrInDb: number;
  snrOutLinear: number;
  snrOutDb: number;
  gainLinear: number;
  gainDb: number;
  noiseFactorF: number;
  noiseFigureDb: number;
  equivalentNoiseTempK: number;
  signalOutComputedW: number;
  noiseOutComputedW: number;
}

export function computeReceiverNoiseFigure(params: NoiseFigureParams): NoiseFigureResult {
  const messages: ValidationMessage[] = [];
  const { mode, signalInW, noiseInW, signalOutW, noiseOutW, gainDb, addedOutputNoiseW } = params;

  if (!Number.isFinite(signalInW) || signalInW <= 0) {
    messages.push({
      severity: 'error',
      code: 'INVALID_SIN',
      message: 'Input signal power S_in must be strictly greater than 0.',
    });
  }
  if (!Number.isFinite(noiseInW) || noiseInW <= 0) {
    messages.push({
      severity: 'error',
      code: 'INVALID_NIN',
      message: 'Input noise power N_in must be strictly greater than 0.',
    });
  }

  let sOut = signalOutW;
  let nOut = noiseOutW;
  let gainLinear = 1;
  let effGainDb = gainDb;

  if (mode === 'gain_and_added_noise') {
    if (!Number.isFinite(gainDb)) {
      messages.push({ severity: 'error', code: 'INVALID_GAIN', message: 'Gain (dB) must be finite.' });
    }
    if (!Number.isFinite(addedOutputNoiseW) || addedOutputNoiseW < 0) {
      messages.push({
        severity: 'error',
        code: 'INVALID_NADD',
        message: 'Added internal noise N_added must be ≥ 0.',
      });
    }
    gainLinear = Math.pow(10, gainDb / 10);
    sOut = gainLinear * Math.max(signalInW, 1e-30);
    nOut = gainLinear * Math.max(noiseInW, 1e-30) + Math.max(addedOutputNoiseW, 0);
  } else {
    if (!Number.isFinite(signalOutW) || signalOutW <= 0) {
      messages.push({
        severity: 'error',
        code: 'INVALID_SOUT',
        message: 'Output signal power S_out must be strictly greater than 0.',
      });
    }
    if (!Number.isFinite(noiseOutW) || noiseOutW <= 0) {
      messages.push({
        severity: 'error',
        code: 'INVALID_NOUT',
        message: 'Output noise power N_out must be strictly greater than 0.',
      });
    }
    gainLinear = signalInW > 0 && signalOutW > 0 ? signalOutW / signalInW : 1;
    effGainDb = 10 * Math.log10(Math.max(gainLinear, 1e-30));
  }

  const hasError = messages.some((m) => m.severity === 'error');
  if (hasError) {
    return {
      valid: false,
      messages,
      snrInLinear: 0,
      snrInDb: 0,
      snrOutLinear: 0,
      snrOutDb: 0,
      gainLinear: 0,
      gainDb: 0,
      noiseFactorF: 1,
      noiseFigureDb: 0,
      equivalentNoiseTempK: 0,
      signalOutComputedW: 0,
      noiseOutComputedW: 0,
    };
  }

  const snrInLinear = signalInW / noiseInW;
  const snrOutLinear = sOut / nOut;
  const snrInDb = 10 * Math.log10(snrInLinear);
  const snrOutDb = 10 * Math.log10(snrOutLinear);
  const noiseFactorF = snrInLinear / snrOutLinear;
  const noiseFigureDb = 10 * Math.log10(noiseFactorF);
  const equivalentNoiseTempK = 290 * (noiseFactorF - 1);

  if (noiseFactorF < 1 - 1e-9) {
    messages.push({
      severity: 'error',
      code: 'NONPHYSICAL_NF',
      message: `Computed Noise Factor F = ${noiseFactorF.toFixed(4)} < 1 (NF = ${noiseFigureDb.toFixed(2)} dB). A physical linear receiver cannot improve SNR (N_out must be ≥ G·N_in unless bandwidth narrowing occurs).`,
    });
  } else if (Math.abs(noiseFactorF - 1) < 1e-6) {
    messages.push({
      severity: 'info',
      code: 'IDEAL_NOISELESS_RX',
      message: 'F = 1.000 (NF = 0.00 dB) represents an ideal noiseless receiver adding zero internal noise.',
    });
  }

  return {
    valid: !messages.some((m) => m.severity === 'error'),
    messages,
    snrInLinear,
    snrInDb,
    snrOutLinear,
    snrOutDb,
    gainLinear,
    gainDb: effGainDb,
    noiseFactorF,
    noiseFigureDb,
    equivalentNoiseTempK,
    signalOutComputedW: sOut,
    noiseOutComputedW: nOut,
  };
}

// ============================================================================
// 4. RECEIVER SENSITIVITY
// ============================================================================

export interface ReceiverSensitivityParams {
  requiredSnrMinDb: number;
  bandwidthHz: number;
  noiseFigureDb: number;
  temperatureK: number;
}

export interface ReceiverSensitivityResult {
  valid: boolean;
  messages: ValidationMessage[];
  thermalNoiseDensityDbmPerHz: number;
  thermalNoisePowerW: number;
  thermalNoisePowerDbm: number;
  noiseFactorF: number;
  requiredSnrMinLinear: number;
  effectiveNoiseFloorDbm: number;
  sensitivityW: number;
  sensitivityDbm: number;
}

export function computeReceiverSensitivity(
  params: ReceiverSensitivityParams
): ReceiverSensitivityResult {
  const { requiredSnrMinDb, bandwidthHz, noiseFigureDb, temperatureK } = params;
  const messages: ValidationMessage[] = [];

  if (!Number.isFinite(bandwidthHz) || bandwidthHz <= 0) {
    messages.push({
      severity: 'error',
      code: 'INVALID_BW',
      message: 'Receiver bandwidth B must be strictly greater than 0 Hz.',
    });
  }
  if (!Number.isFinite(temperatureK) || temperatureK <= 0) {
    messages.push({
      severity: 'error',
      code: 'INVALID_TEMP',
      message: 'Reference temperature T must be strictly greater than 0 Kelvin.',
    });
  }
  if (!Number.isFinite(noiseFigureDb) || noiseFigureDb < 0) {
    messages.push({
      severity: 'error',
      code: 'INVALID_NF',
      message: 'Receiver Noise Figure (dB) must be ≥ 0 dB (F ≥ 1).',
    });
  }
  if (!Number.isFinite(requiredSnrMinDb)) {
    messages.push({
      severity: 'error',
      code: 'INVALID_SNRMIN',
      message: 'Required minimum SNR must be finite.',
    });
  }

  if (messages.some((m) => m.severity === 'error')) {
    return {
      valid: false,
      messages,
      thermalNoiseDensityDbmPerHz: -174,
      thermalNoisePowerW: 0,
      thermalNoisePowerDbm: -Infinity,
      noiseFactorF: 1,
      requiredSnrMinLinear: 1,
      effectiveNoiseFloorDbm: -Infinity,
      sensitivityW: 0,
      sensitivityDbm: -Infinity,
    };
  }

  const thermalDensityWPerHz = BOLTZMANN_J_PER_K * temperatureK;
  const thermalNoiseDensityDbmPerHz = 10 * Math.log10(thermalDensityWPerHz * 1000);
  const thermalNoisePowerW = thermalDensityWPerHz * bandwidthHz;
  const thermalNoisePowerDbm = 10 * Math.log10(thermalNoisePowerW * 1000);

  const noiseFactorF = Math.pow(10, noiseFigureDb / 10);
  const requiredSnrMinLinear = Math.pow(10, requiredSnrMinDb / 10);

  const effectiveNoiseFloorDbm = thermalNoisePowerDbm + noiseFigureDb;
  const sensitivityW = thermalNoisePowerW * noiseFactorF * requiredSnrMinLinear;
  const sensitivityDbm = 10 * Math.log10(sensitivityW * 1000);

  return {
    valid: true,
    messages,
    thermalNoiseDensityDbmPerHz,
    thermalNoisePowerW,
    thermalNoisePowerDbm,
    noiseFactorF,
    requiredSnrMinLinear,
    effectiveNoiseFloorDbm,
    sensitivityW,
    sensitivityDbm,
  };
}

// ============================================================================
// 5. LINK BUDGET
// ============================================================================

export interface LinkBudgetParams {
  txPowerDbm: number;
  txAntennaGainDbi: number;
  rxAntennaGainDbi: number;
  systemLossesDb: number;
  distanceMeters: number;
  carrierFreqHz: number;
  receiverSensitivityDbm: number;
  fadeMarginDb?: number;
}

export interface LinkBudgetResult {
  valid: boolean;
  messages: ValidationMessage[];
  wavelengthMeters: number;
  eirpDbm: number;
  fsplDb: number;
  receivedPowerDbm: number;
  receivedPowerW: number;
  linkMarginDb: number;
  grossMarginDb: number;
  status: 'PASS' | 'MARGINAL' | 'FAIL';
}

export function computeLinkBudget(params: LinkBudgetParams): LinkBudgetResult {
  const {
    txPowerDbm,
    txAntennaGainDbi,
    rxAntennaGainDbi,
    systemLossesDb,
    distanceMeters,
    carrierFreqHz,
    receiverSensitivityDbm,
    fadeMarginDb = 0,
  } = params;

  const messages: ValidationMessage[] = [];
  if (!Number.isFinite(distanceMeters) || distanceMeters <= 0) {
    messages.push({
      severity: 'error',
      code: 'INVALID_DIST',
      message: 'Link distance d must be strictly greater than 0 meters.',
    });
  }
  if (!Number.isFinite(carrierFreqHz) || carrierFreqHz <= 0) {
    messages.push({
      severity: 'error',
      code: 'INVALID_FREQ',
      message: 'Carrier frequency f must be strictly greater than 0 Hz.',
    });
  }
  if (!Number.isFinite(systemLossesDb) || systemLossesDb < 0) {
    messages.push({
      severity: 'error',
      code: 'INVALID_LOSS',
      message: 'System/cable losses must be ≥ 0 dB.',
    });
  }
  if (!Number.isFinite(txPowerDbm) || !Number.isFinite(receiverSensitivityDbm)) {
    messages.push({
      severity: 'error',
      code: 'INVALID_POWER',
      message: 'Transmit power and receiver sensitivity must be finite.',
    });
  }

  if (messages.some((m) => m.severity === 'error')) {
    return {
      valid: false,
      messages,
      wavelengthMeters: 0,
      eirpDbm: 0,
      fsplDb: 0,
      receivedPowerDbm: 0,
      receivedPowerW: 0,
      linkMarginDb: 0,
      grossMarginDb: 0,
      status: 'FAIL',
    };
  }

  const wavelengthMeters = SPEED_OF_LIGHT_M_PER_S / carrierFreqHz;
  if (distanceMeters < 10 * wavelengthMeters) {
    messages.push({
      severity: 'warning',
      code: 'NEAR_FIELD_WARNING',
      message: `Distance (${distanceMeters.toFixed(2)} m) is under 10 wavelengths (10λ = ${(10 * wavelengthMeters).toFixed(2)} m). The Friis Free-Space Path Loss formula is only valid in the far-field line-of-sight region (d ≫ λ).`,
    });
  }

  const eirpDbm = txPowerDbm + txAntennaGainDbi;
  const fsplDb = 20 * Math.log10((4 * Math.PI * distanceMeters * carrierFreqHz) / SPEED_OF_LIGHT_M_PER_S);
  const receivedPowerDbm =
    txPowerDbm + txAntennaGainDbi + rxAntennaGainDbi - systemLossesDb - fsplDb;
  const receivedPowerW = Math.pow(10, (receivedPowerDbm - 30) / 10);
  const grossMarginDb = receivedPowerDbm - receiverSensitivityDbm;
  const linkMarginDb = grossMarginDb - fadeMarginDb;

  const status: 'PASS' | 'MARGINAL' | 'FAIL' =
    linkMarginDb >= 10 ? 'PASS' : linkMarginDb >= 0 ? 'MARGINAL' : 'FAIL';

  return {
    valid: true,
    messages,
    wavelengthMeters,
    eirpDbm,
    fsplDb,
    receivedPowerDbm,
    receivedPowerW,
    linkMarginDb,
    grossMarginDb,
    status,
  };
}

// ============================================================================
// 6. CASCADED FRIIS NOISE FIGURE
// ============================================================================

export interface CascadeStageInput {
  name: string;
  gainDb: number;
  noiseFigureDb: number;
}

export interface CascadedNoiseFigureResult {
  totalNoiseFactorF: number;
  totalNoiseFigureDb: number;
  totalGainDb: number;
  stageContributions: { name: string; contributionF: number; percentShare: number }[];
}

/**
 * Computes overall Noise Factor using the Friis cascaded formula:
 *   F_total = F1 + (F2 - 1)/G1 + (F3 - 1)/(G1*G2) + ...
 */
export function computeCascadedNoiseFigure(
  stages: CascadeStageInput[]
): CascadedNoiseFigureResult {
  if (stages.length === 0) {
    return { totalNoiseFactorF: 1, totalNoiseFigureDb: 0, totalGainDb: 0, stageContributions: [] };
  }
  let fTotal = 0;
  let cumGainLinear = 1;
  let totalGainDb = 0;
  const contribs: { name: string; contributionF: number }[] = [];

  for (let i = 0; i < stages.length; i++) {
    const fStage = Math.pow(10, Math.max(0, stages[i].noiseFigureDb) / 10);
    const gStage = Math.pow(10, stages[i].gainDb / 10);
    const term = i === 0 ? fStage : (fStage - 1) / Math.max(1e-12, cumGainLinear);
    fTotal += term;
    contribs.push({ name: stages[i].name, contributionF: term });
    cumGainLinear *= gStage;
    totalGainDb += stages[i].gainDb;
  }

  return {
    totalNoiseFactorF: fTotal,
    totalNoiseFigureDb: 10 * Math.log10(Math.max(1, fTotal)),
    totalGainDb,
    stageContributions: contribs.map((c) => ({
      ...c,
      percentShare: fTotal > 0 ? (c.contributionF / fTotal) * 100 : 0,
    })),
  };
}

// ============================================================================
// 7. FM PRE-EMPHASIS & DE-EMPHASIS NOISE ANALYSIS
// ============================================================================

export interface FmPreDeEmphasisParams {
  messageFrequencyHz: number; // e.g. 600 Hz
  cornerFrequencyHz: number; // f1 = 1/(2*pi*tau), e.g. 250 Hz (demo)
  messageBandwidthHz: number; // W, e.g. 1200 Hz
  carrierFrequencyHz: number; // e.g. 6000 Hz
  frequencyDeviationHz: number; // e.g. 1200 Hz
  channelSnrDb: number;
  seed: number;
  samplingRate?: number;
  duration?: number;
}

export interface FmPreDeEmphasisResult {
  message: SignalData;
  recoveredWithoutDeemphasis: SignalData;
  recoveredWithDeemphasis: SignalData;
  noiseSpectrumWithout: SpectrumData;
  noiseSpectrumWith: SpectrumData;
  outputSnrWithoutDb: number;
  outputSnrWithDb: number;
  measuredImprovementDb: number;
  theoreticalImprovementDb: number;
  effectiveCarrierHz: number;
  effectiveSamplingRateHz: number;
  preEmphasisPeakGain: number;
  ifSnrPreDb: number;
  thresholdWarning: string | null;
}

/**
 * Applies complex first-order emphasis filter in frequency domain via FFT:
 * - 'pre': H_pre(f) = 1 + j*(f / f1)  (boosts high frequencies above f1)
 * - 'de':  H_de(f)  = 1 / (1 + j*(f / f1)) (attenuates high-frequency FM f^2 noise)
 */
function applyFirstOrderEmphasisFilter(
  samples: number[],
  fs: number,
  f1: number,
  mode: 'pre' | 'de'
): number[] {
  const n = samples.length;
  if (n === 0) return [];
  const { re, im } = computeComplexFft(samples);
  const safeF1 = Math.max(1, f1);

  for (let k = 0; k < n; k++) {
    // Signed normalized frequency bin (Hz)
    const signedF = k <= n / 2 ? (k * fs) / n : -((n - k) * fs) / n;
    const ratio = signedF / safeF1;
    let hRe: number;
    let hIm: number;
    if (mode === 'pre') {
      hRe = 1;
      hIm = ratio;
    } else {
      const denom = 1 + ratio * ratio;
      hRe = 1 / denom;
      hIm = -ratio / denom;
    }
    const xr = re[k];
    const xi = im[k];
    re[k] = xr * hRe - xi * hIm;
    im[k] = xr * hIm + xi * hRe;
  }

  const out = computeComplexFft(re, im, true);
  return Array.from(out.re);
}

/**
 * Compares FM output SNR and noise spectral density WITH vs WITHOUT Pre-Emphasis & De-Emphasis.
 */
export function analyzeFmPreDeEmphasis(
  params: FmPreDeEmphasisParams
): FmPreDeEmphasisResult {
  const duration = params.duration ?? 0.08;
  const f1 = Math.max(20, params.cornerFrequencyHz);
  const w = Math.max(params.messageFrequencyHz * 1.2, params.messageBandwidthHz);

  // Pre-emphasis boosts a tone at fm by sqrt(1 + (fm / f1)^2).
  // Size RF carrier and sampling rate dynamically so Branch B's expanded Carson bandwidth
  // never wraps past DC (0 Hz) or Nyquist (fs / 2).
  const preGainEst = Math.sqrt(1 + (params.messageFrequencyHz / f1) ** 2);
  const dfPreEst = params.frequencyDeviationHz * Math.max(1, preGainEst);
  const carsonPreEst = 2 * (dfPreEst + w);
  const halfBpfPreEst = Math.max(carsonPreEst * 0.65, dfPreEst + 2 * w);
  const minMarginHz = 2000;

  const fc = Math.max(
    params.carrierFrequencyHz,
    Math.ceil((halfBpfPreEst + minMarginHz) / 1000) * 1000
  );
  const requiredFs = Math.ceil(((fc + halfBpfPreEst + minMarginHz) * 2) / 4000) * 4000;
  const maxSafeFs = Math.max(4000, Math.floor(65536 / duration / 4000) * 4000);
  const fs = Math.min(maxSafeFs, Math.max(params.samplingRate ?? 48000, requiredFs));

  const n = validateSamplingAndDuration(fs, duration);
  const time = createTimeAxis(n, fs);

  const message: SignalData = {
    samples: time.map((t) => Math.cos(2 * Math.PI * params.messageFrequencyHz * t)),
    samplingRate: fs,
    time,
    signalType: 'message',
    label: `Message (${params.messageFrequencyHz} Hz)`,
    unit: 'V',
    parameters: {},
  };

  // Pre-emphasized baseband signal with fixed FM sensitivity kf across both branches
  const preEmphSamples = applyFirstOrderEmphasisFilter(message.samples, fs, f1, 'pre');
  let prePeak = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(preEmphSamples[i]);
    if (a > prePeak) prePeak = a;
  }
  const preMsg: SignalData = {
    ...message,
    samples: preEmphSamples,
    label: 'Pre-emphasized Message',
  };

  const dfPre = params.frequencyDeviationHz * Math.max(1, prePeak);
  const carsonNo = 2 * (params.frequencyDeviationHz + w);
  const carsonPre = 2 * (dfPre + w);

  // Branch A: Standard FM without pre-emphasis / de-emphasis
  const txNo = modulateFmSignal({
    carrierAmplitude: 1.0,
    carrierFrequency: fc,
    frequencyDeviationHz: params.frequencyDeviationHz,
    message,
  }).modulated;

  const chNoClean = applyChannelEffects(txNo, {
    attenuationDb: 0,
    snrDb: params.channelSnrDb,
    seed: params.seed,
    noiseEnabled: false,
  }).output;
  const chNoNoisy = applyChannelEffects(txNo, {
    attenuationDb: 0,
    snrDb: params.channelSnrDb,
    seed: params.seed,
    noiseEnabled: true,
  }).output;

  const demodNoClean = demodulateFmSignal({
    received: chNoClean,
    carrierFrequency: fc,
    frequencyDeviationHz: params.frequencyDeviationHz,
    messageBandwidthHz: w,
    targetMessagePeak: 1.0,
    carsonBandwidthHz: carsonNo,
  }).demodulated.samples;

  const demodNoNoisy = demodulateFmSignal({
    received: chNoNoisy,
    carrierFrequency: fc,
    frequencyDeviationHz: params.frequencyDeviationHz,
    messageBandwidthHz: w,
    targetMessagePeak: 1.0,
    carsonBandwidthHz: carsonNo,
  }).demodulated.samples;

  const recNoClean = lowPassFilterZeroPhase(demodNoClean, fs, w, Math.max(20, w * 0.15));
  const recNoNoisy = lowPassFilterZeroPhase(demodNoNoisy, fs, w, Math.max(20, w * 0.15));

  // Branch B: Pre-emphasized FM + De-emphasis filter at receiver
  // Use matching peak deviation on pre-emphasized waveform so modulator sensitivity kf is identical
  const txPre = modulateFmSignal({
    carrierAmplitude: 1.0,
    carrierFrequency: fc,
    frequencyDeviationHz: dfPre,
    message: preMsg,
  }).modulated;

  const chPreClean = applyChannelEffects(txPre, {
    attenuationDb: 0,
    snrDb: params.channelSnrDb,
    seed: params.seed,
    noiseEnabled: false,
  }).output;
  const chPreNoisy = applyChannelEffects(txPre, {
    attenuationDb: 0,
    snrDb: params.channelSnrDb,
    seed: params.seed,
    noiseEnabled: true,
  }).output;

  const demodPreClean = demodulateFmSignal({
    received: chPreClean,
    carrierFrequency: fc,
    frequencyDeviationHz: dfPre,
    messageBandwidthHz: w,
    targetMessagePeak: prePeak,
    carsonBandwidthHz: carsonPre,
  }).demodulated.samples;

  const demodPreNoisy = demodulateFmSignal({
    received: chPreNoisy,
    carrierFrequency: fc,
    frequencyDeviationHz: dfPre,
    messageBandwidthHz: w,
    targetMessagePeak: prePeak,
    carsonBandwidthHz: carsonPre,
  }).demodulated.samples;

  const deClean = applyFirstOrderEmphasisFilter(
    lowPassFilterZeroPhase(demodPreClean, fs, w, Math.max(20, w * 0.15)),
    fs,
    f1,
    'de'
  );
  const deNoisy = applyFirstOrderEmphasisFilter(
    lowPassFilterZeroPhase(demodPreNoisy, fs, w, Math.max(20, w * 0.15)),
    fs,
    f1,
    'de'
  );

  // Measure interior AC Signal & Noise power on both branches
  const margin = Math.max(8, Math.floor(n * 0.1));
  const sliceMeasure = (cleanArr: number[], noisyArr: number[]) => {
    const c = cleanArr.slice(margin, n - margin);
    const y = noisyArr.slice(margin, n - margin);
    const mC = c.reduce((a, b) => a + b, 0) / c.length;
    const mY = y.reduce((a, b) => a + b, 0) / y.length;
    const sigArr = c.map((v) => v - mC);
    const errArr = y.map((v, i) => v - mY - sigArr[i]);
    const pS = computeMeanSquarePower(sigArr);
    const pN = Math.max(1e-18, computeMeanSquarePower(errArr));
    return { snrDb: 10 * Math.log10(pS / pN), errFull: noisyArr.map((v, i) => v - cleanArr[i]) };
  };

  const measNo = sliceMeasure(recNoClean, recNoNoisy);
  const measWith = sliceMeasure(deClean, deNoisy);

  // Theoretical FM de-emphasis improvement factor (integrating f^2 vs f^2 / (1 + (f/f1)^2) over [0, W]):
  // I_de = (W/f1)^3 / [3 * (W/f1 - atan(W/f1))]
  const xRatio = w / f1;
  const denomTerm = 3 * Math.max(1e-6, xRatio - Math.atan(xRatio));
  const theoryLinearGain = Math.pow(xRatio, 3) / denomTerm;
  const theoreticalImprovementDb = 10 * Math.log10(Math.max(1, theoryLinearGain));
  const measuredImprovementDb = measWith.snrDb - measNo.snrDb;

  // Estimate Branch B pre-detection IF SNR inside receiver bandpass filter
  const halfBpfPre = Math.max(carsonPre * 0.65, dfPre + 2 * w);
  const bpfWidthPre = Math.max(
    1,
    Math.min(fs * 0.48, fc + halfBpfPre) - Math.max(10, fc - halfBpfPre)
  );
  const ifSnrPreDb = params.channelSnrDb + 10 * Math.log10((fs / 2) / bpfWidthPre);

  let thresholdWarning: string | null = null;
  if (ifSnrPreDb < 11) {
    thresholdWarning = `Pre-emphasized IF SNR (${ifSnrPreDb.toFixed(1)} dB inside B_IF = ${(bpfWidthPre / 1000).toFixed(1)} kHz) is near or below the ~10–11 dB FM threshold. Phase-unwrapping clicks degrade de-emphasized output SNR below the high-SNR theoretical gain.`;
  } else if (measuredImprovementDb < 0 && theoreticalImprovementDb > 0.5) {
    thresholdWarning = `FM threshold clicks occurred in the pre-emphasized branch (Δf_eff = ${(dfPre / 1000).toFixed(1)} kHz, B_IF = ${(bpfWidthPre / 1000).toFixed(1)} kHz, SNR_IF = ${ifSnrPreDb.toFixed(1)} dB). Very large high-frequency boost widens Carson bandwidth and can trigger click noise unless Channel Input SNR is raised.`;
  }

  const recoveredWithoutDeemphasis: SignalData = {
    samples: recNoNoisy,
    samplingRate: fs,
    time,
    signalType: 'demodulated',
    label: 'Recovered Without De-Emphasis',
    unit: 'V',
    parameters: {},
  };
  const recoveredWithDeemphasis: SignalData = {
    samples: deNoisy,
    samplingRate: fs,
    time,
    signalType: 'demodulated',
    label: 'Recovered With Pre/De-Emphasis',
    unit: 'V',
    parameters: {},
  };

  const noiseSigWithout: SignalData = {
    samples: measNo.errFull,
    samplingRate: fs,
    time,
    signalType: 'channel_noise',
    label: 'Output Noise (No De-Emphasis)',
    unit: 'V',
    parameters: {},
  };
  const noiseSigWith: SignalData = {
    samples: measWith.errFull,
    samplingRate: fs,
    time,
    signalType: 'channel_noise',
    label: 'Output Noise (With De-Emphasis)',
    unit: 'V',
    parameters: {},
  };

  return {
    message,
    recoveredWithoutDeemphasis,
    recoveredWithDeemphasis,
    noiseSpectrumWithout: computeSingleSidedSpectrum(noiseSigWithout, { windowType: 'hann' }),
    noiseSpectrumWith: computeSingleSidedSpectrum(noiseSigWith, { windowType: 'hann' }),
    outputSnrWithoutDb: measNo.snrDb,
    outputSnrWithDb: measWith.snrDb,
    measuredImprovementDb,
    theoreticalImprovementDb,
    effectiveCarrierHz: fc,
    effectiveSamplingRateHz: fs,
    preEmphasisPeakGain: prePeak,
    ifSnrPreDb,
    thresholdWarning,
  };
}

