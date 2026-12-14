import { computeSingleSidedSpectrum, lowPassFilterZeroPhase } from '../dsp/fft';
import { compareSignals, measureSignal } from '../dsp/measurements';
import type { SignalData, SpectrumData, WaveformKind } from '../types/signal';
import { evaluateNormalizedWaveform } from './pulseModulation';

export type SamplingWaveform = WaveformKind | 'multi_tone';

export interface SamplingSimParams {
  waveform: SamplingWaveform;
  amplitude: number;
  frequencyHz: number;
  secondToneHz: number;
  dutyCycle?: number;
  samplingRateHz: number;
  durationSec: number;
}

export interface SamplingSimResult {
  continuousRef: SignalData;
  sampledDiscrete: SignalData;
  sincReconstructed: SignalData;
  zohReconstructed: SignalData;
  linearReconstructed: SignalData;
  continuousSpectrum: SpectrumData;
  sampledSpectrum: SpectrumData;
  fMaxHz: number;
  nyquistRateHz: number;
  isAliased: boolean;
  aliasedFrequencyHz: number | null;
  sincRmse: number;
  sincCorrelation: number;
  zohRmse: number;
  linearRmse: number;
}

function evalAnalogWaveform(
  t: number,
  waveform: SamplingWaveform,
  amplitude: number,
  frequencyHz: number,
  secondToneHz: number,
  dutyCycle = 0.3
): number {
  if (waveform === 'multi_tone') {
    return (
      0.65 * amplitude * Math.sin(2 * Math.PI * frequencyHz * t) +
      0.35 * amplitude * Math.sin(2 * Math.PI * secondToneHz * t)
    );
  }
  return amplitude * evaluateNormalizedWaveform(waveform, frequencyHz, t, dutyCycle);
}

export function runSamplingSimulation(params: SamplingSimParams): SamplingSimResult {
  const {
    waveform,
    amplitude,
    frequencyHz,
    secondToneHz,
    dutyCycle = 0.3,
    samplingRateHz,
    durationSec,
  } = params;
  if (samplingRateHz <= 0 || durationSec <= 0) {
    throw new Error('Sampling rate and duration must be strictly positive.');
  }

  const fMaxHz =
    waveform === 'multi_tone' ? Math.max(frequencyHz, secondToneHz) : frequencyHz;
  const nyquistRateHz = 2 * fMaxHz;
  const isAliased = samplingRateHz < nyquistRateHz;

  let aliasedFrequencyHz: number | null = null;
  if (isAliased) {
    const k = Math.round(fMaxHz / samplingRateHz);
    aliasedFrequencyHz = Math.abs(fMaxHz - k * samplingRateHz);
  }

  // Dense continuous-time reference grid
  const refFs = Math.min(40000, Math.max(4000, samplingRateHz * 8, fMaxHz * 24));
  const refCount = Math.max(64, Math.min(4000, Math.round(refFs * durationSec)));
  const refTime = new Array<number>(refCount);
  const refSamples = new Array<number>(refCount);
  for (let i = 0; i < refCount; i++) {
    const t = i / refFs;
    refTime[i] = t;
    refSamples[i] = evalAnalogWaveform(t, waveform, amplitude, frequencyHz, secondToneHz, dutyCycle);
  }

  // Discrete sampled points at fs
  const sampleCount = Math.max(4, Math.round(samplingRateHz * durationSec));
  const Ts = 1 / samplingRateHz;
  const sTime = new Array<number>(sampleCount);
  const sSamples = new Array<number>(sampleCount);
  for (let n = 0; n < sampleCount; n++) {
    const t = n * Ts;
    sTime[n] = t;
    sSamples[n] = evalAnalogWaveform(t, waveform, amplitude, frequencyHz, secondToneHz, dutyCycle);
  }

  // Reconstruct onto the continuous reference grid
  const sincSamples = new Array<number>(refCount);
  const zohSamples = new Array<number>(refCount);
  const linSamples = new Array<number>(refCount);

  for (let i = 0; i < refCount; i++) {
    const t = refTime[i];
    const u = t / Ts;
    const idx = Math.floor(u);

    // Zero-Order Hold
    zohSamples[i] = sSamples[Math.min(sampleCount - 1, Math.max(0, idx))];

    // Linear interpolation
    const i0 = Math.min(sampleCount - 1, Math.max(0, idx));
    const i1 = Math.min(sampleCount - 1, i0 + 1);
    const frac = Math.min(1, Math.max(0, u - i0));
    linSamples[i] = sSamples[i0] * (1 - frac) + sSamples[i1] * frac;

    // Whittaker-Shannon Sinc interpolation
    let sum = 0;
    for (let n = 0; n < sampleCount; n++) {
      const diff = u - n;
      if (Math.abs(diff) < 1e-9) {
        sum += sSamples[n];
      } else {
        const arg = Math.PI * diff;
        sum += sSamples[n] * (Math.sin(arg) / arg);
      }
    }
    sincSamples[i] = sum;
  }

  const continuousRef: SignalData = {
    samples: refSamples,
    samplingRate: refFs,
    time: refTime,
    signalType: 'message',
    label: 'Continuous Reference x(t)',
    unit: 'V',
    parameters: { frequencyHz, fMaxHz },
  };
  const sampledDiscrete: SignalData = {
    samples: sSamples,
    samplingRate: samplingRateHz,
    time: sTime,
    signalType: 'message',
    label: `Sampled x[n] (f_s = ${samplingRateHz} Hz)`,
    unit: 'V',
    parameters: { samplingRateHz },
  };
  const sincReconstructed: SignalData = {
    samples: sincSamples,
    samplingRate: refFs,
    time: refTime,
    signalType: 'demodulated',
    label: 'Sinc Reconstructed x̂(t)',
    unit: 'V',
    parameters: { method: 'sinc' },
  };
  const zohReconstructed: SignalData = {
    samples: zohSamples,
    samplingRate: refFs,
    time: refTime,
    signalType: 'demodulated',
    label: 'Zero-Order Hold x_ZOH(t)',
    unit: 'V',
    parameters: { method: 'zoh' },
  };
  const linearReconstructed: SignalData = {
    samples: linSamples,
    samplingRate: refFs,
    time: refTime,
    signalType: 'demodulated',
    label: 'Linear Interpolated x_lin(t)',
    unit: 'V',
    parameters: { method: 'linear' },
  };

  // Compare on interior 80% to reduce finite-window sinc boundary truncation ringing
  const m = Math.max(2, Math.floor(refCount * 0.1));
  const refInterior = { ...continuousRef, samples: refSamples.slice(m, refCount - m) };
  const sincCmp = compareSignals(refInterior, {
    ...sincReconstructed,
    samples: sincSamples.slice(m, refCount - m),
  });
  const zohCmp = compareSignals(refInterior, {
    ...zohReconstructed,
    samples: zohSamples.slice(m, refCount - m),
  });
  const linCmp = compareSignals(refInterior, {
    ...linearReconstructed,
    samples: linSamples.slice(m, refCount - m),
  });

  return {
    continuousRef,
    sampledDiscrete,
    sincReconstructed,
    zohReconstructed,
    linearReconstructed,
    continuousSpectrum: computeSingleSidedSpectrum(continuousRef),
    sampledSpectrum: computeSingleSidedSpectrum(sampledDiscrete),
    fMaxHz,
    nyquistRateHz,
    isAliased,
    aliasedFrequencyHz,
    sincRmse: sincCmp.rmse,
    sincCorrelation: sincCmp.correlation,
    zohRmse: zohCmp.rmse,
    linearRmse: linCmp.rmse,
  };
}

// ============================================================================
// 2. QUANTIZATION & PCM
// ============================================================================

export type QuantizerType = 'mid_rise' | 'mid_tread';

export interface PcmParams {
  samples: number[];
  time: number[];
  samplingRateHz: number;
  bitDepth: number; // 1..8
  vRef: number; // symmetric range [-vRef, +vRef]
  quantizerType: QuantizerType;
}

export interface PcmCodewordRow {
  sampleIndex: number;
  timeSec: number;
  inputVolts: number;
  quantizedVolts: number;
  errorVolts: number;
  levelIndex: number;
  binaryCode: string;
  clipped: boolean;
}

export interface PcmResult {
  bitDepth: number;
  levels: number;
  vRef: number;
  stepSizeDelta: number;
  bitRateBps: number;
  clippedCount: number;
  quantizedSignal: SignalData;
  errorSignal: SignalData;
  measuredSqnrDb: number;
  theoreticalFullScaleSinusoidSqnrDb: number;
  theoreticalLoadingAdjustedSqnrDb: number;
  rmse: number;
  mse: number;
  codewords: PcmCodewordRow[];
}

export function quantizeValue(
  x: number,
  bitDepth: number,
  vRef: number,
  quantizerType: QuantizerType
): { quantized: number; index: number; clipped: boolean; delta: number } {
  const levels = 1 << bitDepth;
  const clipped = x > vRef || x < -vRef;
  const clamped = Math.min(vRef, Math.max(-vRef, x));

  if (quantizerType === 'mid_rise') {
    const delta = (2 * vRef) / levels;
    const rawIdx = Math.floor((clamped + vRef) / delta);
    const index = Math.min(levels - 1, Math.max(0, rawIdx));
    const quantized = -vRef + (index + 0.5) * delta;
    return { quantized, index, clipped, delta };
  }

  // Mid-tread: level index levels/2 maps strictly to 0 V
  const delta = (2 * vRef) / levels;
  const half = levels / 2;
  const signedIdx = Math.min(half - 1, Math.max(-half, Math.round(clamped / delta)));
  const index = signedIdx + half;
  const quantized = signedIdx * delta;
  return { quantized, index, clipped, delta };
}

export function runPcmSimulation(params: PcmParams): PcmResult {
  const { samples, time, samplingRateHz, bitDepth, vRef, quantizerType } = params;
  if (bitDepth < 1 || bitDepth > 8 || !Number.isInteger(bitDepth)) {
    throw new Error(`PCM bit depth must be an integer between 1 and 8. Received: ${bitDepth}`);
  }
  if (vRef <= 0) {
    throw new Error(`Quantizer reference range V_ref must be > 0. Received: ${vRef}`);
  }

  const n = samples.length;
  const levels = 1 << bitDepth;
  const stepSizeDelta = (2 * vRef) / levels;
  const bitRateBps = bitDepth * samplingRateHz;

  const qSamples = new Array<number>(n);
  const errSamples = new Array<number>(n);
  const codewords: PcmCodewordRow[] = [];
  let clippedCount = 0;
  let sigPowerSum = 0;
  let errPowerSum = 0;
  let peakInput = 0;

  for (let i = 0; i < n; i++) {
    const x = samples[i];
    const q = quantizeValue(x, bitDepth, vRef, quantizerType);
    qSamples[i] = q.quantized;
    errSamples[i] = q.quantized - x;
    if (q.clipped) clippedCount++;
    sigPowerSum += x * x;
    errPowerSum += errSamples[i] * errSamples[i];
    if (Math.abs(x) > peakInput) peakInput = Math.abs(x);

    codewords.push({
      sampleIndex: i,
      timeSec: time[i] ?? i / samplingRateHz,
      inputVolts: x,
      quantizedVolts: q.quantized,
      errorVolts: errSamples[i],
      levelIndex: q.index,
      binaryCode: q.index.toString(2).padStart(bitDepth, '0'),
      clipped: q.clipped,
    });
  }

  const mse = n > 0 ? errPowerSum / n : 0;
  const rmse = Math.sqrt(mse);
  const sigPower = n > 0 ? sigPowerSum / n : 0;
  const measuredSqnrDb =
    mse > 1e-18 && sigPower > 0 ? 10 * Math.log10(sigPower / mse) : 99;

  const theoreticalFullScaleSinusoidSqnrDb = 6.0206 * bitDepth + 1.7609;
  const loadingRatio = Math.min(1, Math.max(1e-6, peakInput / vRef));
  const theoreticalLoadingAdjustedSqnrDb =
    theoreticalFullScaleSinusoidSqnrDb + 20 * Math.log10(loadingRatio);

  return {
    bitDepth,
    levels,
    vRef,
    stepSizeDelta,
    bitRateBps,
    clippedCount,
    quantizedSignal: {
      samples: qSamples,
      samplingRate: samplingRateHz,
      time: [...time],
      signalType: 'demodulated',
      label: `PCM Quantized (${bitDepth}-bit, ${levels} levels)`,
      unit: 'V',
      parameters: { bitDepth, levels, vRef, quantizerType },
    },
    errorSignal: {
      samples: errSamples,
      samplingRate: samplingRateHz,
      time: [...time],
      signalType: 'channel_noise',
      label: 'Quantization Error e_q[n]',
      unit: 'V',
      parameters: { stepSizeDelta },
    },
    measuredSqnrDb,
    theoreticalFullScaleSinusoidSqnrDb,
    theoreticalLoadingAdjustedSqnrDb,
    rmse,
    mse,
    codewords,
  };
}

// ============================================================================
// 3. DPCM & ADPCM (DOCUMENTED JAYANT BACKWARD-ADAPTIVE ALGORITHM)
// ============================================================================

export interface DpcmAdpcmParams {
  samples: number[];
  time: number[];
  samplingRateHz: number;
  bitDepth: number; // 2..5 bits per sample
  predictorCoeff: number; // alpha in [0, 0.99]
  vRef: number; // full-scale amplitude reference for baseline PCM
  dpcmRangeFactor: number; // fraction of vRef used as fixed DPCM differential range
}

export interface SchemePerformanceSummary {
  scheme: 'PCM' | 'DPCM' | 'ADPCM';
  bitDepth: number;
  bitRateBps: number;
  mse: number;
  rmse: number;
  snrDb: number;
}

export interface DpcmAdpcmResult {
  pcmSignal: SignalData;
  dpcmSignal: SignalData;
  adpcmSignal: SignalData;
  dpcmErrorSignal: SignalData;
  adpcmErrorSignal: SignalData;
  adpcmStepSizeSignal: SignalData;
  summaries: SchemePerformanceSummary[];
  algorithmNote: string;
}

/**
 * Documented Jayant (1973) adaptive step-size multipliers by normalized bin magnitude.
 * Inner magnitude bins shrink Delta (factor < 1); outer magnitude bins expand Delta (factor > 1).
 */
function jayantMultiplier(magnitudeLevel: number, halfLevels: number): number {
  if (halfLevels <= 2) {
    // 2-bit (4-level): inner=0, outer=1
    return magnitudeLevel === 0 ? 0.85 : 1.6;
  }
  const norm = magnitudeLevel / Math.max(1, halfLevels - 1);
  if (norm < 0.25) return 0.85;
  if (norm < 0.5) return 0.95;
  if (norm < 0.75) return 1.25;
  return 1.75;
}

export function runDpcmAdpcmComparison(params: DpcmAdpcmParams): DpcmAdpcmResult {
  const { samples, time, samplingRateHz, bitDepth, predictorCoeff, vRef, dpcmRangeFactor } = params;
  const n = samples.length;
  const levels = 1 << bitDepth;
  const halfLevels = levels / 2;
  const bitRateBps = bitDepth * samplingRateHz;

  const pcmRes = runPcmSimulation({
    samples,
    time,
    samplingRateHz,
    bitDepth,
    vRef,
    quantizerType: 'mid_rise',
  });

  // Closed-loop fixed DPCM
  const dpcmRange = Math.max(0.05, vRef * dpcmRangeFactor);
  const dpcmDelta = (2 * dpcmRange) / levels;
  const dpcmRecon = new Array<number>(n);
  const dpcmErr = new Array<number>(n);
  let xPrevDpcm = 0;

  for (let i = 0; i < n; i++) {
    const xPred = predictorCoeff * xPrevDpcm;
    const diff = samples[i] - xPred;
    const q = quantizeValue(diff, bitDepth, dpcmRange, 'mid_rise');
    const xHat = xPred + q.quantized;
    dpcmRecon[i] = xHat;
    dpcmErr[i] = xHat - samples[i];
    xPrevDpcm = xHat;
  }

  // Closed-loop ADPCM with Jayant backward step-size adaptation
  const minDelta = Math.max(1e-4, dpcmDelta * 0.1);
  const maxDelta = Math.max(dpcmDelta * 4, (2 * vRef) / levels);
  let currentDelta = dpcmDelta;

  const adpcmRecon = new Array<number>(n);
  const adpcmErr = new Array<number>(n);
  const adpcmSteps = new Array<number>(n);
  let xPrevAdpcm = 0;

  for (let i = 0; i < n; i++) {
    adpcmSteps[i] = currentDelta;
    const xPred = predictorCoeff * xPrevAdpcm;
    const diff = samples[i] - xPred;

    // Symmetric mid-rise adaptive quantizer with step currentDelta
    const halfSpan = halfLevels * currentDelta;
    const clampedDiff = Math.min(halfSpan - 0.5 * currentDelta, Math.max(-halfSpan, diff));
    const binIdx = Math.min(
      levels - 1,
      Math.max(0, Math.floor((clampedDiff + halfSpan) / currentDelta))
    );
    const qDiff = -halfSpan + (binIdx + 0.5) * currentDelta;

    const xHat = xPred + qDiff;
    adpcmRecon[i] = xHat;
    adpcmErr[i] = xHat - samples[i];
    xPrevAdpcm = xHat;

    // Distance from center (0 -> inner bin, halfLevels - 1 -> outermost bin)
    const distFromCenter =
      binIdx >= halfLevels ? binIdx - halfLevels : halfLevels - 1 - binIdx;
    const mult = jayantMultiplier(distFromCenter, halfLevels);
    currentDelta = Math.min(maxDelta, Math.max(minDelta, currentDelta * mult));
  }

  const sigPower = samples.reduce((acc, v) => acc + v * v, 0) / Math.max(1, n);
  const calcStats = (errArr: number[]) => {
    const mse = errArr.reduce((acc, e) => acc + e * e, 0) / Math.max(1, n);
    const rmse = Math.sqrt(mse);
    const snrDb = mse > 1e-18 && sigPower > 0 ? 10 * Math.log10(sigPower / mse) : 99;
    return { mse, rmse, snrDb };
  };

  const dpcmStats = calcStats(dpcmErr);
  const adpcmStats = calcStats(adpcmErr);

  const summaries: SchemePerformanceSummary[] = [
    {
      scheme: 'PCM',
      bitDepth,
      bitRateBps,
      mse: pcmRes.mse,
      rmse: pcmRes.rmse,
      snrDb: pcmRes.measuredSqnrDb,
    },
    {
      scheme: 'DPCM',
      bitDepth,
      bitRateBps,
      mse: dpcmStats.mse,
      rmse: dpcmStats.rmse,
      snrDb: dpcmStats.snrDb,
    },
    {
      scheme: 'ADPCM',
      bitDepth,
      bitRateBps,
      mse: adpcmStats.mse,
      rmse: adpcmStats.rmse,
      snrDb: adpcmStats.snrDb,
    },
  ];

  return {
    pcmSignal: pcmRes.quantizedSignal,
    dpcmSignal: {
      samples: dpcmRecon,
      samplingRate: samplingRateHz,
      time: [...time],
      signalType: 'demodulated',
      label: `DPCM Reconstructed (α = ${predictorCoeff.toFixed(2)})`,
      unit: 'V',
      parameters: { bitDepth, predictorCoeff },
    },
    adpcmSignal: {
      samples: adpcmRecon,
      samplingRate: samplingRateHz,
      time: [...time],
      signalType: 'demodulated',
      label: 'ADPCM Reconstructed (Jayant Adaptive)',
      unit: 'V',
      parameters: { bitDepth, predictorCoeff },
    },
    dpcmErrorSignal: {
      samples: dpcmErr,
      samplingRate: samplingRateHz,
      time: [...time],
      signalType: 'channel_noise',
      label: 'DPCM Error',
      unit: 'V',
      parameters: {},
    },
    adpcmErrorSignal: {
      samples: adpcmErr,
      samplingRate: samplingRateHz,
      time: [...time],
      signalType: 'channel_noise',
      label: 'ADPCM Error',
      unit: 'V',
      parameters: {},
    },
    adpcmStepSizeSignal: {
      samples: adpcmSteps,
      samplingRate: samplingRateHz,
      time: [...time],
      signalType: 'envelope',
      label: 'ADPCM Adaptive Step Size Δ[n]',
      unit: 'V',
      parameters: {},
    },
    summaries,
    algorithmNote:
      'DPCM uses a first-order closed-loop predictor x̂[n] = α·x̃[n-1] with fixed uniform differential quantizer. ADPCM adapts step size Δ[n+1] = clamp(Δ[n]·M(bin)) using Jayant backward adaptation (M < 1 for inner bins, M > 1 for outer bins).',
  };
}

// ============================================================================
// 4. DELTA MODULATION
// ============================================================================

export interface DeltaModParams {
  waveform?: WaveformKind;
  dutyCycle?: number;
  amplitude: number;
  frequencyHz: number;
  samplingRateHz: number;
  durationSec: number;
  stepSizeDelta: number;
}

export interface DeltaModResult {
  inputSignal: SignalData;
  staircaseSignal: SignalData;
  filteredRecoveredSignal: SignalData;
  errorSignal: SignalData;
  bitStream: number[];
  bitRateBps: number;
  maxSignalSlopeVPerS: number;
  maxDmSlopeVPerS: number;
  optimalStepSizeV: number;
  regime: 'SLOPE_OVERLOAD' | 'BALANCED' | 'GRANULAR_DOMINANT';
  staircaseRmse: number;
  filteredRmse: number;
  filteredSqnrDb: number;
}

export function runDeltaModulation(params: DeltaModParams): DeltaModResult {
  const {
    waveform = 'sinusoid',
    dutyCycle = 0.3,
    amplitude,
    frequencyHz,
    samplingRateHz,
    durationSec,
    stepSizeDelta,
  } = params;
  const n = Math.max(8, Math.round(samplingRateHz * durationSec));
  const dt = 1 / samplingRateHz;
  const time = new Array<number>(n);
  const input = new Array<number>(n);
  const staircase = new Array<number>(n);
  const error = new Array<number>(n);
  const bitStream = new Array<number>(n);

  let xHatPrev = 0;
  for (let i = 0; i < n; i++) {
    const t = i * dt;
    time[i] = t;
    const x = amplitude * evaluateNormalizedWaveform(waveform, frequencyHz, t, dutyCycle);
    input[i] = x;

    const diff = x - xHatPrev;
    const bit = diff >= 0 ? 1 : 0;
    bitStream[i] = bit;
    const step = bit === 1 ? stepSizeDelta : -stepSizeDelta;
    const xHat = xHatPrev + step;
    staircase[i] = xHat;
    error[i] = xHat - x;
    xHatPrev = xHat;
  }

  const isSingleTone = waveform === 'sinusoid' || waveform === 'cosine';
  const lpfCutoff = Math.min(
    samplingRateHz * 0.42,
    Math.max(frequencyHz * (isSingleTone ? 1.4 : 3.2), 20)
  );
  const filtered = lowPassFilterZeroPhase(staircase, samplingRateHz, lpfCutoff);

  const inputSignal: SignalData = {
    samples: input,
    samplingRate: samplingRateHz,
    time,
    signalType: 'message',
    label: `Input Signal (${frequencyHz} Hz)`,
    unit: 'V',
    parameters: { amplitude, frequencyHz },
  };
  const staircaseSignal: SignalData = {
    samples: staircase,
    samplingRate: samplingRateHz,
    time,
    signalType: 'demodulated',
    label: `DM Staircase (Δ = ${stepSizeDelta.toFixed(3)} V)`,
    unit: 'V',
    parameters: { stepSizeDelta },
  };
  const filteredRecoveredSignal: SignalData = {
    samples: filtered,
    samplingRate: samplingRateHz,
    time,
    signalType: 'demodulated',
    label: 'LPF Smoothed DM Output',
    unit: 'V',
    parameters: { lpfCutoff },
  };
  const errorSignal: SignalData = {
    samples: error,
    samplingRate: samplingRateHz,
    time,
    signalType: 'channel_noise',
    label: 'DM Error (Staircase - Input)',
    unit: 'V',
    parameters: {},
  };

  const margin = Math.max(2, Math.floor(n * 0.08));
  const stairCmp = compareSignals(
    { ...inputSignal, samples: input.slice(margin, n - margin) },
    { ...staircaseSignal, samples: staircase.slice(margin, n - margin) }
  );
  const filtCmp = compareSignals(
    { ...inputSignal, samples: input.slice(margin, n - margin) },
    { ...filteredRecoveredSignal, samples: filtered.slice(margin, n - margin) }
  );

  const maxSignalSlopeVPerS = 2 * Math.PI * frequencyHz * amplitude;
  const maxDmSlopeVPerS = stepSizeDelta * samplingRateHz;
  const optimalStepSizeV = maxSignalSlopeVPerS / samplingRateHz;

  const regime: 'SLOPE_OVERLOAD' | 'BALANCED' | 'GRANULAR_DOMINANT' =
    maxDmSlopeVPerS < maxSignalSlopeVPerS * 0.98
      ? 'SLOPE_OVERLOAD'
      : maxDmSlopeVPerS > maxSignalSlopeVPerS * 3.0 || stepSizeDelta > amplitude * 0.45
        ? 'GRANULAR_DOMINANT'
        : 'BALANCED';

  // Ensure measureSignal works cleanly if needed
  measureSignal(inputSignal);

  return {
    inputSignal,
    staircaseSignal,
    filteredRecoveredSignal,
    errorSignal,
    bitStream,
    bitRateBps: samplingRateHz,
    maxSignalSlopeVPerS,
    maxDmSlopeVPerS,
    optimalStepSizeV,
    regime,
    staircaseRmse: stairCmp.rmse,
    filteredRmse: filtCmp.rmse,
    filteredSqnrDb: filtCmp.snrEstimateDb ?? 0,
  };
}
