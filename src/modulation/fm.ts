import { createTimeAxis, generateCosine, validateSamplingAndDuration } from '../dsp/generators';
import {
  bandPassFilterZeroPhase,
  computeSingleSidedSpectrum,
  lowPassFilterZeroPhase,
} from '../dsp/fft';
import { computeAnalyticSignal } from '../dsp/hilbert';
import { compareSignals } from '../dsp/measurements';
import type {
  BesselTerm,
  FmSimulationResult,
  ModulationGenerationMethod,
  SignalData,
} from '../types/signal';

export interface FmSingleToneParams {
  carrierAmplitude: number; // Ac (V)
  carrierFrequency: number; // fc (Hz)
  messageFrequency: number; // fm (Hz)
  frequencyDeviationHz: number; // delta_f (Hz)
  samplingRate: number; // fs (Hz)
  duration: number; // seconds
  generationMethod?: ModulationGenerationMethod;
  armstrongMultiplierN?: number;
}

/**
 * Computes Bessel function of the first kind J_n(x) for integer order n >= 0 and x >= 0
 * using Miller's downward recurrence for high numerical accuracy across all orders.
 */
export function besselJ(n: number, x: number): number {
  if (n < 0) {
    const sign = Math.abs(n) % 2 === 1 ? -1 : 1;
    return sign * besselJ(-n, x);
  }
  if (x === 0) {
    return n === 0 ? 1 : 0;
  }

  const absX = Math.abs(x);
  // Start downward recurrence sufficiently above max(n, absX)
  const m = Math.max(n + 35, Math.ceil(absX) + 40);
  const evenM = m % 2 === 0 ? m : m + 1;

  let jNext = 0;
  let jCurr = 1e-30;
  let targetVal = 0;
  let normSum = 0;

  for (let k = evenM; k >= 1; k--) {
    const jPrev = ((2 * k) / absX) * jCurr - jNext;
    if (k === n) targetVal = jCurr;
    if (k - 1 === n) targetVal = jPrev;
    if ((k - 1) > 0 && (k - 1) % 2 === 0) {
      normSum += 2 * jPrev;
    }
    if (k - 1 === 0) {
      normSum += jPrev; // J_0 term
    }
    jNext = jCurr;
    jCurr = jPrev;

    // Rescale to prevent overflow for large beta
    if (Math.abs(jCurr) > 1e100) {
      jCurr *= 1e-100;
      jNext *= 1e-100;
      targetVal *= 1e-100;
      normSum *= 1e-100;
    }
  }

  let result = targetVal / normSum;
  if (x < 0 && n % 2 === 1) {
    result = -result;
  }
  return result;
}

/**
 * Generates Bessel sideband table for orders n = 0..maxOrder.
 */
export function computeBesselSpectrumTable(
  beta: number,
  carrierAmplitude: number,
  carrierFrequency: number,
  messageFrequency: number,
  maxOrder?: number
): BesselTerm[] {
  const limit = maxOrder ?? Math.min(15, Math.max(6, Math.ceil(beta + 4)));
  const table: BesselTerm[] = [];

  for (let n = 0; n <= limit; n++) {
    const jn = besselJ(n, beta);
    table.push({
      order: n,
      jn,
      absJn: Math.abs(jn),
      amplitudeVolts: carrierAmplitude * Math.abs(jn),
      upperFreqHz: carrierFrequency + n * messageFrequency,
      lowerFreqHz: Math.max(0, carrierFrequency - n * messageFrequency),
    });
  }
  return table;
}

/**
 * Modulates an arbitrary SignalData message using Frequency Modulation:
 * s(t) = Ac * cos(2*pi*fc*t + 2*pi*kf * integral_0^t m(tau) dtau)
 * where kf = frequencyDeviationHz / max(|m(t)|).
 */
export function modulateFmSignal(options: {
  carrierAmplitude: number;
  carrierFrequency: number;
  frequencyDeviationHz: number;
  message: SignalData;
  generationMethod?: ModulationGenerationMethod;
  armstrongMultiplierN?: number;
}): { carrier: SignalData; modulated: SignalData; instantaneousFrequency: SignalData; kf: number } {
  const {
    carrierAmplitude,
    carrierFrequency,
    frequencyDeviationHz,
    message,
    generationMethod = 'direct_vco',
    armstrongMultiplierN = 8,
  } = options;
  const n = message.samples.length;
  const fs = message.samplingRate;
  const dt = 1 / fs;
  const duration = n / fs;

  if (carrierAmplitude <= 0) {
    throw new Error(`Carrier amplitude must be > 0. Received: ${carrierAmplitude}`);
  }
  if (carrierFrequency <= 0) {
    throw new Error(`Carrier frequency must be > 0. Received: ${carrierFrequency}`);
  }
  if (frequencyDeviationHz < 0) {
    throw new Error(`Frequency deviation must be >= 0. Received: ${frequencyDeviationHz}`);
  }

  const carrier = generateCosine({
    amplitude: carrierAmplitude,
    frequency: carrierFrequency,
    samplingRate: fs,
    duration,
    signalType: 'carrier',
    label: `Carrier (${carrierFrequency} Hz)`,
  });

  let peakMsg = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(message.samples[i]);
    if (a > peakMsg) peakMsg = a;
  }
  const kf = peakMsg > 1e-12 ? frequencyDeviationHz / peakMsg : 0;

  // Cumulative trapezoidal integration of m(t)
  const integral = new Array<number>(n);
  integral[0] = 0;
  for (let i = 1; i < n; i++) {
    integral[i] = integral[i - 1] + 0.5 * (message.samples[i - 1] + message.samples[i]) * dt;
  }

  const modSamples = new Array<number>(n);
  const instFreqSamples = new Array<number>(n);
  const twoPi = 2 * Math.PI;
  const multN = Math.max(1, Math.round(armstrongMultiplierN));
  const useArmstrong = generationMethod === 'indirect_armstrong';

  for (let i = 0; i < n; i++) {
    const phiTotal = twoPi * kf * integral[i];
    if (useArmstrong) {
      // Armstrong NBFM quadrature phasor (1 + j*phi_nb) raised to N and hard-limited
      const phiNb = phiTotal / multN;
      const phiArm = multN * Math.atan2(phiNb, 1);
      modSamples[i] = carrierAmplitude * Math.cos(twoPi * carrierFrequency * message.time[i] + phiArm);
      // Actual instantaneous frequency reflects arctan compression 1/(1 + phiNb^2)
      instFreqSamples[i] = carrierFrequency + (kf * message.samples[i]) / (1 + phiNb * phiNb);
    } else {
      const phase = twoPi * carrierFrequency * message.time[i] + phiTotal;
      modSamples[i] = carrierAmplitude * Math.cos(phase);
      instFreqSamples[i] = carrierFrequency + kf * message.samples[i];
    }
  }

  const modulated: SignalData = {
    samples: modSamples,
    samplingRate: fs,
    time: [...message.time],
    signalType: 'fm_modulated',
    label: useArmstrong ? `FM Armstrong (×${multN}) Signal` : 'FM Modulated Signal',
    unit: 'V',
    parameters: {
      generationMethod: useArmstrong ? 'indirect_armstrong' : 'direct_vco',
      armstrongMultiplierN: multN,
      carrierAmplitude,
      carrierFrequency,
      frequencyDeviationHz,
      kf,
      peakMessageOriginal: peakMsg,
    },
  };

  const instantaneousFrequency: SignalData = {
    samples: instFreqSamples,
    samplingRate: fs,
    time: [...message.time],
    signalType: 'instantaneous_frequency',
    label: 'Instantaneous Frequency f_i(t)',
    unit: 'Hz',
    parameters: {
      carrierFrequency,
      frequencyDeviationHz,
    },
  };

  return { carrier, modulated, instantaneousFrequency, kf };
}

/**
 * Demodulates an FM signal via bandpass pre-filtering, Hilbert analytic signal,
 * unwrapped phase differentiation, carrier frequency subtraction, and baseband LPF.
 */
export function demodulateFmSignal(options: {
  received: SignalData;
  carrierFrequency: number;
  frequencyDeviationHz: number;
  messageBandwidthHz: number;
  targetMessagePeak: number;
  carsonBandwidthHz: number;
}): { demodulated: SignalData; estimatedInstFreq: SignalData } {
  const {
    received,
    carrierFrequency,
    frequencyDeviationHz,
    messageBandwidthHz,
    targetMessagePeak,
    carsonBandwidthHz,
  } = options;

  const n = received.samples.length;
  const fs = received.samplingRate;

  // Bandpass filter around carrier with Carson bandwidth margin to reject out-of-band AWGN
  const halfBpf = Math.max(carsonBandwidthHz * 0.65, frequencyDeviationHz + 2 * messageBandwidthHz);
  const bpLow = Math.max(10, carrierFrequency - halfBpf);
  const bpHigh = Math.min(fs * 0.48, carrierFrequency + halfBpf);
  const filteredRf = bandPassFilterZeroPhase(received.samples, fs, bpLow, bpHigh);

  const bpSignal: SignalData = {
    ...received,
    samples: filteredRf,
  };

  const analytic = computeAnalyticSignal(bpSignal);
  const instFreqRaw = analytic.instantaneousFrequency.samples;

  // Subtract carrier and convert frequency deviation back to message Volts
  const scale = frequencyDeviationHz > 1e-9 ? targetMessagePeak / frequencyDeviationHz : 0;
  const rawBaseband = new Array<number>(n);

  for (let i = 0; i < n; i++) {
    rawBaseband[i] = (instFreqRaw[i] - carrierFrequency) * scale;
  }

  // Smooth tiny endpoint derivative artifacts by clamping boundary 2 samples to nearest interior
  if (n > 6) {
    rawBaseband[0] = rawBaseband[2];
    rawBaseband[1] = rawBaseband[2];
    rawBaseband[n - 1] = rawBaseband[n - 3];
    rawBaseband[n - 2] = rawBaseband[n - 3];
  }

  const lpfCutoff = Math.min(carrierFrequency * 0.4, Math.max(messageBandwidthHz * 2.2, 40));
  const cleaned = lowPassFilterZeroPhase(rawBaseband, fs, lpfCutoff);

  const demodulated: SignalData = {
    samples: cleaned,
    samplingRate: fs,
    time: [...received.time],
    signalType: 'demodulated',
    label: 'FM Demodulated Message',
    unit: 'V',
    parameters: {
      carrierFrequency,
      frequencyDeviationHz,
      lpfCutoff,
    },
  };

  return {
    demodulated,
    estimatedInstFreq: analytic.instantaneousFrequency,
  };
}

/**
 * Runs exact single-tone FM simulation:
 * s(t) = Ac * cos(2*pi*fc*t + beta * sin(2*pi*fm*t)), beta = delta_f / fm.
 */
export function runSingleToneFmSimulation(params: FmSingleToneParams): FmSimulationResult {
  const {
    carrierAmplitude,
    carrierFrequency,
    messageFrequency,
    frequencyDeviationHz,
    samplingRate,
    duration,
    generationMethod = 'direct_vco',
    armstrongMultiplierN = 8,
  } = params;

  const numSamples = validateSamplingAndDuration(samplingRate, duration);
  const time = createTimeAxis(numSamples, samplingRate);
  const beta = messageFrequency > 0 ? frequencyDeviationHz / messageFrequency : 0;
  const carsonBandwidthHz = 2 * (frequencyDeviationHz + messageFrequency);
  const multN = Math.max(1, Math.round(armstrongMultiplierN));
  const useArmstrong = generationMethod === 'indirect_armstrong';

  // Message: m(t) = Am * cos(2*pi*fm*t), unit peak 1 V for clean reference
  const messageAmplitude = 1;
  const message: SignalData = {
    samples: time.map((t) => messageAmplitude * Math.cos(2 * Math.PI * messageFrequency * t)),
    samplingRate,
    time,
    signalType: 'message',
    label: `Message (${messageFrequency} Hz)`,
    unit: 'V',
    parameters: {
      amplitude: messageAmplitude,
      frequency: messageFrequency,
      samplingRate,
      duration,
    },
  };

  const carrier = generateCosine({
    amplitude: carrierAmplitude,
    frequency: carrierFrequency,
    samplingRate,
    duration,
    signalType: 'carrier',
    label: `Carrier (${carrierFrequency} Hz)`,
  });

  // Closed-form single-tone FM (or Armstrong NBFM + xN):
  const modSamples = new Array<number>(numSamples);
  const instFreqSamples = new Array<number>(numSamples);
  const twoPiFc = 2 * Math.PI * carrierFrequency;
  const twoPiFm = 2 * Math.PI * messageFrequency;

  for (let i = 0; i < numSamples; i++) {
    const t = time[i];
    if (useArmstrong) {
      const phiNb = (beta / multN) * Math.sin(twoPiFm * t);
      const phiArm = multN * Math.atan2(phiNb, 1);
      modSamples[i] = carrierAmplitude * Math.cos(twoPiFc * t + phiArm);
      instFreqSamples[i] = carrierFrequency + (frequencyDeviationHz * Math.cos(twoPiFm * t)) / (1 + phiNb * phiNb);
    } else {
      modSamples[i] = carrierAmplitude * Math.cos(twoPiFc * t + beta * Math.sin(twoPiFm * t));
      instFreqSamples[i] = carrierFrequency + frequencyDeviationHz * Math.cos(twoPiFm * t);
    }
  }

  const modulated: SignalData = {
    samples: modSamples,
    samplingRate,
    time,
    signalType: 'fm_modulated',
    label: useArmstrong ? `FM Armstrong (×${multN}) Signal` : 'FM Modulated Signal',
    unit: 'V',
    parameters: {
      generationMethod: useArmstrong ? 'indirect_armstrong' : 'direct_vco',
      armstrongMultiplierN: multN,
      carrierAmplitude,
      carrierFrequency,
      messageFrequency,
      frequencyDeviationHz,
      beta,
    },
  };

  const instantaneousFrequency: SignalData = {
    samples: instFreqSamples,
    samplingRate,
    time,
    signalType: 'instantaneous_frequency',
    label: 'Instantaneous Frequency f_i(t)',
    unit: 'Hz',
    parameters: {
      carrierFrequency,
      frequencyDeviationHz,
    },
  };

  const { demodulated } = demodulateFmSignal({
    received: modulated,
    carrierFrequency,
    frequencyDeviationHz,
    messageBandwidthHz: messageFrequency,
    targetMessagePeak: messageAmplitude,
    carsonBandwidthHz,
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
    const dev = Math.abs(instFreqSamples[i] - carrierFrequency);
    if (dev > maxFreqDevMeasured) maxFreqDevMeasured = dev;
  }

  const messageSpectrum = computeSingleSidedSpectrum(message);
  const modulatedSpectrum = computeSingleSidedSpectrum(modulated);
  const demodulatedSpectrum = computeSingleSidedSpectrum(demodulated);
  const besselTable = computeBesselSpectrumTable(
    beta,
    carrierAmplitude,
    carrierFrequency,
    messageFrequency
  );

  // Compare on interior 90% to avoid Hilbert endpoint boundary transients
  const cmp = compareSignals(
    { ...message, samples: message.samples.slice(margin, numSamples - margin) },
    { ...demodulated, samples: demodulated.samples.slice(margin, numSamples - margin) }
  );

  return {
    generationMethod: useArmstrong ? 'indirect_armstrong' : 'direct_vco',
    message,
    carrier,
    modulated,
    instantaneousFrequency,
    demodulated,
    messageSpectrum,
    modulatedSpectrum,
    demodulatedSpectrum,
    besselTable,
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
}
