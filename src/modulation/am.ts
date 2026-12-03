import { generateCosine, createTimeAxis, validateSamplingAndDuration } from '../dsp/generators';
import { computeSingleSidedSpectrum, lowPassFilterZeroPhase } from '../dsp/fft';
import { computeAnalyticSignal } from '../dsp/hilbert';
import { compareSignals, getSpectrumMagnitudeNear } from '../dsp/measurements';
import type { AmMode, AmSimulationResult, SignalData, SignalStageType } from '../types/signal';

export interface AmModulateOptions {
  mode: AmMode;
  carrierAmplitude: number; // Ac (V)
  carrierFrequency: number; // fc (Hz)
  modulationIndex: number; // mu (for conventional AM, also acts as amplitude scaling)
  message: SignalData;
}

export interface AmSingleToneParams {
  mode: AmMode;
  carrierAmplitude: number; // Ac (V)
  carrierFrequency: number; // fc (Hz)
  messageFrequency: number; // fm (Hz)
  modulationIndex: number; // mu
  samplingRate: number; // fs (Hz)
  duration: number; // seconds
  phaseErrorDeg?: number; // receiver LO phase offset for coherent demodulation
}

/**
 * Modulates a SignalData message using Conventional AM, DSB-SC, SSB-USB, or SSB-LSB.
 * For Conventional AM with normalized message m_norm(t) in [-1, 1]:
 *   s(t) = Ac * [1 + mu * m_norm(t)] * cos(2*pi*fc*t)
 */
export function modulateAmSignal(options: AmModulateOptions): {
  carrier: SignalData;
  modulated: SignalData;
  normalizedMessage: SignalData;
} {
  const { mode, carrierAmplitude, carrierFrequency, modulationIndex, message } = options;
  const n = message.samples.length;
  const fs = message.samplingRate;
  const duration = n / fs;

  if (carrierAmplitude <= 0) {
    throw new Error(`Carrier amplitude must be > 0. Received: ${carrierAmplitude}`);
  }
  if (carrierFrequency <= 0) {
    throw new Error(`Carrier frequency must be > 0. Received: ${carrierFrequency}`);
  }
  if (modulationIndex < 0) {
    throw new Error(`Modulation index must be >= 0. Received: ${modulationIndex}`);
  }

  const carrier = generateCosine({
    amplitude: carrierAmplitude,
    frequency: carrierFrequency,
    samplingRate: fs,
    duration,
    signalType: 'carrier',
    label: `Carrier (${carrierFrequency} Hz)`,
  });

  // Find peak absolute value of message to normalize into [-1, 1]
  let peakMsg = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(message.samples[i]);
    if (a > peakMsg) peakMsg = a;
  }
  const msgScale = peakMsg > 1e-12 ? 1 / peakMsg : 0;
  const normSamples = message.samples.map((v) => v * msgScale);

  const normalizedMessage: SignalData = {
    ...message,
    samples: normSamples,
    label: 'Normalized Message',
  };

  let hilbertQuad: number[] | null = null;
  if (mode === 'ssb_usb' || mode === 'ssb_lsb') {
    hilbertQuad = computeAnalyticSignal(normalizedMessage).quadrature.samples;
  }

  const modSamples = new Array<number>(n);
  const twoPiFc = 2 * Math.PI * carrierFrequency;

  for (let i = 0; i < n; i++) {
    const t = message.time[i];
    const cosC = Math.cos(twoPiFc * t);
    const mNorm = normSamples[i];

    switch (mode) {
      case 'conventional':
        modSamples[i] = carrierAmplitude * (1 + modulationIndex * mNorm) * cosC;
        break;
      case 'dsb_sc':
        modSamples[i] = carrierAmplitude * (modulationIndex > 0 ? modulationIndex : 1) * mNorm * cosC;
        break;
      case 'ssb_usb': {
        const mHat = hilbertQuad ? hilbertQuad[i] : 0;
        const scale = modulationIndex > 0 ? modulationIndex : 1;
        modSamples[i] =
          carrierAmplitude * scale * (mNorm * cosC - mHat * Math.sin(twoPiFc * t));
        break;
      }
      case 'ssb_lsb': {
        const mHat = hilbertQuad ? hilbertQuad[i] : 0;
        const scale = modulationIndex > 0 ? modulationIndex : 1;
        modSamples[i] =
          carrierAmplitude * scale * (mNorm * cosC + mHat * Math.sin(twoPiFc * t));
        break;
      }
    }
  }

  const stageTypeMap: Record<AmMode, SignalStageType> = {
    conventional: 'am_conventional',
    dsb_sc: 'am_dsb_sc',
    ssb_usb: 'am_ssb_usb',
    ssb_lsb: 'am_ssb_lsb',
  };

  const labelMap: Record<AmMode, string> = {
    conventional: 'Conventional AM Signal',
    dsb_sc: 'DSB-SC Signal',
    ssb_usb: 'SSB-USB Signal',
    ssb_lsb: 'SSB-LSB Signal',
  };

  const modulated: SignalData = {
    samples: modSamples,
    samplingRate: fs,
    time: [...message.time],
    signalType: stageTypeMap[mode],
    label: labelMap[mode],
    unit: 'V',
    parameters: {
      mode,
      carrierAmplitude,
      carrierFrequency,
      modulationIndex,
      peakMessageOriginal: peakMsg,
    },
  };

  return { carrier, modulated, normalizedMessage };
}

/**
 * Demodulates an AM/DSB-SC/SSB signal back to baseband message scale.
 */
export function demodulateAmSignal(options: {
  received: SignalData;
  mode: AmMode;
  carrierFrequency: number;
  carrierAmplitude: number;
  modulationIndex: number;
  messageBandwidthHz: number;
  targetMessagePeak: number;
  phaseErrorDeg?: number;
}): { demodulated: SignalData; envelope: SignalData } {
  const {
    received,
    mode,
    carrierFrequency,
    carrierAmplitude,
    modulationIndex,
    messageBandwidthHz,
    targetMessagePeak,
    phaseErrorDeg = 0,
  } = options;

  const n = received.samples.length;
  const fs = received.samplingRate;
  const analytic = computeAnalyticSignal(received);
  const envelope = analytic.envelope;
  const lpfCutoff = Math.min(carrierFrequency * 0.45, Math.max(messageBandwidthHz * 2.2, 40));

  let recoveredRaw: number[];

  if (mode === 'conventional') {
    // Envelope detection: smooth analytic envelope with LPF, remove DC, scale to original peak
    const smoothedEnv = lowPassFilterZeroPhase(envelope.samples, fs, lpfCutoff);
    let meanEnv = 0;
    for (let i = 0; i < n; i++) {
      meanEnv += smoothedEnv[i];
    }
    meanEnv /= n;

    const denom = carrierAmplitude * Math.max(modulationIndex, 1e-6);
    recoveredRaw = smoothedEnv.map((v) => ((v - meanEnv) / denom) * targetMessagePeak);
  } else {
    // Coherent / synchronous detection for DSB-SC and SSB
    const phaseErrRad = (phaseErrorDeg * Math.PI) / 180;
    const twoPiFc = 2 * Math.PI * carrierFrequency;
    const mixed = new Array<number>(n);

    for (let i = 0; i < n; i++) {
      mixed[i] = received.samples[i] * 2 * Math.cos(twoPiFc * received.time[i] + phaseErrRad);
    }

    const filtered = lowPassFilterZeroPhase(mixed, fs, lpfCutoff);
    const scale = carrierAmplitude * (modulationIndex > 0 ? modulationIndex : 1);
    recoveredRaw = filtered.map((v) => (v / Math.max(scale, 1e-6)) * targetMessagePeak);
  }

  const demodulated: SignalData = {
    samples: recoveredRaw,
    samplingRate: fs,
    time: [...received.time],
    signalType: 'demodulated',
    label: mode === 'conventional' ? 'Envelope Demodulated Message' : 'Coherent Demodulated Message',
    unit: 'V',
    parameters: {
      mode,
      carrierFrequency,
      lpfCutoff,
      phaseErrorDeg,
    },
  };

  return { demodulated, envelope };
}

/**
 * Runs a complete single-tone AM experiment with theoretical and measured metrics.
 */
export function runSingleToneAmSimulation(params: AmSingleToneParams): AmSimulationResult {
  const {
    mode,
    carrierAmplitude,
    carrierFrequency,
    messageFrequency,
    modulationIndex,
    samplingRate,
    duration,
    phaseErrorDeg = 0,
  } = params;

  const numSamples = validateSamplingAndDuration(samplingRate, duration);
  const time = createTimeAxis(numSamples, samplingRate);
  // Single-tone cosine message: m(t) = Am * cos(2*pi*fm*t), where Am = mu * Ac
  const messageAmplitude = modulationIndex * carrierAmplitude;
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

  const { carrier, modulated } = modulateAmSignal({
    mode,
    carrierAmplitude,
    carrierFrequency,
    modulationIndex,
    message,
  });

  const { demodulated, envelope } = demodulateAmSignal({
    received: modulated,
    mode,
    carrierFrequency,
    carrierAmplitude,
    modulationIndex,
    messageBandwidthHz: messageFrequency,
    targetMessagePeak: messageAmplitude,
    phaseErrorDeg,
  });

  const messageSpectrum = computeSingleSidedSpectrum(message);
  const modulatedSpectrum = computeSingleSidedSpectrum(modulated);
  const demodulatedSpectrum = computeSingleSidedSpectrum(demodulated);

  // Measure envelope Amax and Amin inside interior samples to avoid minor edge Gibb's effects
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

  // Theoretical power & efficiency (normalized 1 Ohm load)
  const carrierPower = mode === 'conventional' ? (carrierAmplitude * carrierAmplitude) / 2 : 0;
  let sidebandPower = 0;
  if (mode === 'conventional') {
    sidebandPower = carrierPower * ((modulationIndex * modulationIndex) / 2);
  } else if (mode === 'dsb_sc') {
    const sc = modulationIndex > 0 ? modulationIndex : 1;
    sidebandPower = (carrierAmplitude * sc) ** 2 / 4;
  } else {
    // SSB: single sideband carries full envelope power of analytic pair
    const sc = modulationIndex > 0 ? modulationIndex : 1;
    sidebandPower = (carrierAmplitude * sc) ** 2 / 2;
  }
  const totalPower = carrierPower + sidebandPower;
  const efficiencyPercent = totalPower > 0 ? (sidebandPower / totalPower) * 100 : 0;

  const usbFreqHz = carrierFrequency + messageFrequency;
  const lsbFreqHz = Math.max(0, carrierFrequency - messageFrequency);
  const bandwidthHz =
    mode === 'ssb_usb' || mode === 'ssb_lsb' ? messageFrequency : 2 * messageFrequency;

  const cmp = compareSignals(message, demodulated);

  return {
    mode,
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
}
