import { createTimeAxis, generateCosine, validateSamplingAndDuration } from '../dsp/generators';
import {
  bandPassFilterZeroPhase,
  computeSingleSidedSpectrum,
  lowPassFilterZeroPhase,
} from '../dsp/fft';
import { computeAnalyticSignal } from '../dsp/hilbert';
import { compareSignals } from '../dsp/measurements';
import { computeBesselSpectrumTable } from './fm';
import type {
  ModulationGenerationMethod,
  PmSimulationResult,
  SignalData,
} from '../types/signal';

export interface PmSingleToneParams {
  carrierAmplitude: number; // Ac (V)
  carrierFrequency: number; // fc (Hz)
  messageFrequency: number; // fm (Hz)
  phaseDeviationRad: number; // delta_theta = kp * Am (rad)
  samplingRate: number; // fs (Hz)
  duration: number; // seconds
  generationMethod?: ModulationGenerationMethod;
  armstrongMultiplierN?: number;
}

/**
 * Modulates an arbitrary SignalData message using Phase Modulation:
 * s(t) = Ac * cos(2*pi*fc*t + kp * m(t))
 * where kp = phaseDeviationRad / max(|m(t)|).
 */
export function modulatePmSignal(options: {
  carrierAmplitude: number;
  carrierFrequency: number;
  phaseDeviationRad: number;
  message: SignalData;
  generationMethod?: ModulationGenerationMethod;
  armstrongMultiplierN?: number;
}): {
  carrier: SignalData;
  modulated: SignalData;
  phaseDeviation: SignalData;
  instantaneousFrequency: SignalData;
  kp: number;
} {
  const {
    carrierAmplitude,
    carrierFrequency,
    phaseDeviationRad,
    message,
    generationMethod = 'direct_phase',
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
  if (phaseDeviationRad < 0) {
    throw new Error(`Phase deviation must be >= 0 rad. Received: ${phaseDeviationRad}`);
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
  const kp = peakMsg > 1e-12 ? phaseDeviationRad / peakMsg : 0;

  const modSamples = new Array<number>(n);
  const phaseDevSamples = new Array<number>(n);
  const instFreqSamples = new Array<number>(n);
  const twoPi = 2 * Math.PI;
  const multN = Math.max(1, Math.round(armstrongMultiplierN));
  const useIndirect = generationMethod === 'indirect_armstrong_pm';

  for (let i = 0; i < n; i++) {
    const rawPhi = kp * message.samples[i];
    const phiDev = useIndirect ? multN * Math.atan2(rawPhi / multN, 1) : rawPhi;
    phaseDevSamples[i] = phiDev;
    modSamples[i] = carrierAmplitude * Math.cos(twoPi * carrierFrequency * message.time[i] + phiDev);
  }

  for (let i = 0; i < n; i++) {
    let dPhiDt = 0;
    if (n > 1) {
      if (i === 0) dPhiDt = (phaseDevSamples[1] - phaseDevSamples[0]) / dt;
      else if (i === n - 1) dPhiDt = (phaseDevSamples[n - 1] - phaseDevSamples[n - 2]) / dt;
      else dPhiDt = (phaseDevSamples[i + 1] - phaseDevSamples[i - 1]) / (2 * dt);
    }
    instFreqSamples[i] = carrierFrequency + dPhiDt / twoPi;
  }

  const modulated: SignalData = {
    samples: modSamples,
    samplingRate: fs,
    time: [...message.time],
    signalType: 'pm_modulated',
    label: useIndirect ? `PM Indirect (×${multN}) Signal` : 'PM Modulated Signal',
    unit: 'V',
    parameters: {
      generationMethod: useIndirect ? 'indirect_armstrong_pm' : 'direct_phase',
      armstrongMultiplierN: multN,
      carrierAmplitude,
      carrierFrequency,
      phaseDeviationRad,
      kp,
      peakMessageOriginal: peakMsg,
    },
  };

  const phaseDeviation: SignalData = {
    samples: phaseDevSamples,
    samplingRate: fs,
    time: [...message.time],
    signalType: 'phase_deviation',
    label: 'Phase Deviation Δφ(t)',
    unit: 'rad',
    parameters: { phaseDeviationRad, kp },
  };

  const instantaneousFrequency: SignalData = {
    samples: instFreqSamples,
    samplingRate: fs,
    time: [...message.time],
    signalType: 'instantaneous_frequency',
    label: 'Instantaneous Frequency f_i(t)',
    unit: 'Hz',
    parameters: { carrierFrequency },
  };

  return { carrier, modulated, phaseDeviation, instantaneousFrequency, kp };
}

/**
 * Demodulates a PM signal via bandpass pre-filtering, Hilbert analytic signal,
 * phase unwrapping, carrier phase subtraction (2*pi*fc*t), DC phase alignment,
 * scaling, and baseband low-pass filtering.
 */
export function demodulatePmSignal(options: {
  received: SignalData;
  carrierFrequency: number;
  phaseDeviationRad: number;
  messageBandwidthHz: number;
  targetMessagePeak: number;
  carsonBandwidthHz: number;
}): { demodulated: SignalData; estimatedPhaseDeviation: SignalData } {
  const {
    received,
    carrierFrequency,
    phaseDeviationRad,
    messageBandwidthHz,
    targetMessagePeak,
    carsonBandwidthHz,
  } = options;

  const n = received.samples.length;
  const fs = received.samplingRate;

  const halfBpf = Math.max(
    carsonBandwidthHz * 0.65,
    (phaseDeviationRad + 2) * messageBandwidthHz
  );
  const bpLow = Math.max(10, carrierFrequency - halfBpf);
  const bpHigh = Math.min(fs * 0.48, carrierFrequency + halfBpf);
  const filteredRf = bandPassFilterZeroPhase(received.samples, fs, bpLow, bpHigh);

  const bpSignal: SignalData = {
    ...received,
    samples: filteredRf,
  };

  const analytic = computeAnalyticSignal(bpSignal);
  const unwrapped = analytic.instantaneousPhase.samples;
  const twoPiFc = 2 * Math.PI * carrierFrequency;

  const rawPhaseDev = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    rawPhaseDev[i] = unwrapped[i] - twoPiFc * received.time[i];
  }

  // Remove any integer 2*pi / constant phase offset using interior mean
  const margin = Math.max(1, Math.floor(n * 0.05));
  let meanPhase = 0;
  let count = 0;
  for (let i = margin; i < n - margin; i++) {
    meanPhase += rawPhaseDev[i];
    count++;
  }
  meanPhase = count > 0 ? meanPhase / count : 0;

  const scale = phaseDeviationRad > 1e-9 ? targetMessagePeak / phaseDeviationRad : 0;
  const rawBaseband = new Array<number>(n);
  const centeredPhaseDev = new Array<number>(n);

  for (let i = 0; i < n; i++) {
    centeredPhaseDev[i] = rawPhaseDev[i] - meanPhase;
    rawBaseband[i] = centeredPhaseDev[i] * scale;
  }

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
    label: 'PM Demodulated Message',
    unit: 'V',
    parameters: {
      carrierFrequency,
      phaseDeviationRad,
      lpfCutoff,
    },
  };

  const estimatedPhaseDeviation: SignalData = {
    samples: centeredPhaseDev,
    samplingRate: fs,
    time: [...received.time],
    signalType: 'phase_deviation',
    label: 'Recovered Phase Deviation Δφ(t)',
    unit: 'rad',
    parameters: { carrierFrequency },
  };

  return { demodulated, estimatedPhaseDeviation };
}

/**
 * Runs exact single-tone PM simulation:
 * s(t) = Ac * cos(2*pi*fc*t + delta_theta * cos(2*pi*fm*t)).
 */
export function runSingleTonePmSimulation(params: PmSingleToneParams): PmSimulationResult {
  const {
    carrierAmplitude,
    carrierFrequency,
    messageFrequency,
    phaseDeviationRad,
    samplingRate,
    duration,
    generationMethod = 'direct_phase',
    armstrongMultiplierN = 8,
  } = params;

  const numSamples = validateSamplingAndDuration(samplingRate, duration);
  const time = createTimeAxis(numSamples, samplingRate);
  const equivalentFreqDeviationHz = phaseDeviationRad * messageFrequency;
  const carsonBandwidthHz = 2 * (equivalentFreqDeviationHz + messageFrequency);
  const multN = Math.max(1, Math.round(armstrongMultiplierN));
  const useIndirect = generationMethod === 'indirect_armstrong_pm';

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

  const modSamples = new Array<number>(numSamples);
  const phaseDevSamples = new Array<number>(numSamples);
  const instFreqSamples = new Array<number>(numSamples);
  const twoPiFc = 2 * Math.PI * carrierFrequency;
  const twoPiFm = 2 * Math.PI * messageFrequency;

  for (let i = 0; i < numSamples; i++) {
    const t = time[i];
    const rawPhi = phaseDeviationRad * Math.cos(twoPiFm * t);
    const phiNb = rawPhi / multN;
    const phiDev = useIndirect ? multN * Math.atan2(phiNb, 1) : rawPhi;
    phaseDevSamples[i] = phiDev;
    modSamples[i] = carrierAmplitude * Math.cos(twoPiFc * t + phiDev);
    instFreqSamples[i] =
      carrierFrequency -
      (equivalentFreqDeviationHz * Math.sin(twoPiFm * t)) / (useIndirect ? 1 + phiNb * phiNb : 1);
  }

  const modulated: SignalData = {
    samples: modSamples,
    samplingRate,
    time,
    signalType: 'pm_modulated',
    label: useIndirect ? `PM Indirect (×${multN}) Signal` : 'PM Modulated Signal',
    unit: 'V',
    parameters: {
      generationMethod: useIndirect ? 'indirect_armstrong_pm' : 'direct_phase',
      armstrongMultiplierN: multN,
      carrierAmplitude,
      carrierFrequency,
      messageFrequency,
      phaseDeviationRad,
      equivalentFreqDeviationHz,
    },
  };

  const phaseDeviation: SignalData = {
    samples: phaseDevSamples,
    samplingRate,
    time,
    signalType: 'phase_deviation',
    label: 'Phase Deviation Δφ(t)',
    unit: 'rad',
    parameters: { phaseDeviationRad },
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
      equivalentFreqDeviationHz,
    },
  };

  const { demodulated, estimatedPhaseDeviation } = demodulatePmSignal({
    received: modulated,
    carrierFrequency,
    phaseDeviationRad,
    messageBandwidthHz: messageFrequency,
    targetMessagePeak: messageAmplitude,
    carsonBandwidthHz,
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
    const pDev = Math.abs(estimatedPhaseDeviation.samples[i]);
    if (pDev > maxPhaseMeasured) maxPhaseMeasured = pDev;
    const fDev = Math.abs(instFreqSamples[i] - carrierFrequency);
    if (fDev > maxFreqDevMeasured) maxFreqDevMeasured = fDev;
  }

  const messageSpectrum = computeSingleSidedSpectrum(message);
  const modulatedSpectrum = computeSingleSidedSpectrum(modulated);
  const demodulatedSpectrum = computeSingleSidedSpectrum(demodulated);
  const besselTable = computeBesselSpectrumTable(
    phaseDeviationRad,
    carrierAmplitude,
    carrierFrequency,
    messageFrequency
  );

  const cmp = compareSignals(
    { ...message, samples: message.samples.slice(margin, numSamples - margin) },
    { ...demodulated, samples: demodulated.samples.slice(margin, numSamples - margin) }
  );

  return {
    generationMethod: useIndirect ? 'indirect_armstrong_pm' : 'direct_phase',
    message,
    carrier,
    modulated,
    phaseDeviation,
    instantaneousFrequency,
    demodulated,
    messageSpectrum,
    modulatedSpectrum,
    demodulatedSpectrum,
    besselTable,
    theoretical: {
      phaseDeviationRad,
      phaseDeviationDeg: (phaseDeviationRad * 180) / Math.PI,
      phaseSensitivityRadPerV: phaseDeviationRad / messageAmplitude,
      equivalentFreqDeviationHz,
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
}
