import { bandPassFilterZeroPhase, computeSingleSidedSpectrum, lowPassFilterZeroPhase } from '../dsp/fft';
import { computeMeanSquarePower } from '../channel/channel';
import { runEndToEndSimulation } from '../channel/endToEnd';
import type {
  EndToEndResult,
  SignalData,
  SpectrumData,
  SystemModulationType,
  ValidationMessage,
} from '../types/signal';

export const BOLTZMANN_J_PER_K = 1.380649e-23;
export const SPEED_OF_LIGHT_M_PER_S = 299_792_458;

export interface ReceiverNoiseSimParams {
  modulationType: SystemModulationType;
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
  if (modulationType === 'am_ssb_usb') {
    ifBandwidthHz = w;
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
  } else if (modulationType === 'am_ssb_usb') {
    postDetectionSnrLinear = gammaLinear;
    equationNote = 'SNR_o = γ = SNR_IF  (coherent SSB detection, B_IF = W)';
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
  const baseConfig = {
    waveform: 'sinusoid' as const,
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

  // Post-detection baseband measurement: filter recovered signal to message bandwidth W
  const lpfCutoff = Math.min(
    params.carrierFrequency * 0.35,
    Math.max(params.messageFrequency * 1.15, 25)
  );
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
    theoreticalEquationNote: theo.equationNote,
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
