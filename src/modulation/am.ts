import { generateCosine, createTimeAxis, validateSamplingAndDuration } from '../dsp/generators';
import {
  bandPassFilterZeroPhase,
  computeComplexFft,
  computeSingleSidedSpectrum,
  lowPassFilterZeroPhase,
} from '../dsp/fft';
import { computeAnalyticSignal } from '../dsp/hilbert';
import { compareSignals, getSpectrumMagnitudeNear } from '../dsp/measurements';
import type {
  AmMode,
  AmSimulationResult,
  ModulationGenerationMethod,
  SignalData,
  SignalStageType,
} from '../types/signal';

export interface AmModulateOptions {
  mode: AmMode;
  carrierAmplitude: number; // Ac (V)
  carrierFrequency: number; // fc (Hz)
  modulationIndex: number; // mu (for conventional AM, also acts as amplitude scaling)
  message: SignalData;
  vsbVestigeRatio?: number; // fraction of messageBandwidthHz kept on vestigial sideband (0.05..0.9)
  messageBandwidthHz?: number; // baseband W for VSB vestige cutoff fv = vsbVestigeRatio * W
  generationMethod?: ModulationGenerationMethod;
}

export type AmDetectorMode = 'analytic' | 'diode_rc' | 'coherent';

export interface AmSingleToneParams {
  mode: AmMode;
  carrierAmplitude: number; // Ac (V)
  carrierFrequency: number; // fc (Hz)
  messageFrequency: number; // fm (Hz)
  modulationIndex: number; // mu
  samplingRate: number; // fs (Hz)
  duration: number; // seconds
  phaseErrorDeg?: number; // receiver LO phase offset for coherent demodulation
  freqOffsetHz?: number; // receiver LO frequency drift/offset for coherent demodulation
  detectorMode?: AmDetectorMode; // envelope or coherent detector choice
  rcTimeConstantMs?: number; // RC time constant in ms for Diode+RC detector
  vsbVestigeRatio?: number; // VSB vestige ratio alpha_v
  generationMethod?: ModulationGenerationMethod;
}

/**
 * Simulates a physical half-wave Diode + RC Envelope Detector:
 *   v_rect[n] = max(0, r[n])
 *   v_env[n] = max(v_rect[n], v_env[n-1] * exp(-Ts / tau_RC))
 * Shows carrier ripple if RC << 1/fc, and diagonal clipping if RC > sqrt(1-mu^2)/(omega_m*mu).
 */
export function diodeRcEnvelopeDetect(
  samples: number[],
  samplingRateHz: number,
  rcTimeConstantMs: number
): number[] {
  const n = samples.length;
  const out = new Array<number>(n);
  if (n === 0) return out;
  const ts = 1 / samplingRateHz;
  const tau = Math.max(1e-6, rcTimeConstantMs / 1000);
  const decay = Math.exp(-ts / tau);

  let vCap = Math.max(0, samples[0]);
  out[0] = vCap;
  for (let i = 1; i < n; i++) {
    const vIn = samples[i];
    const discharged = vCap * decay;
    vCap = vIn > discharged ? vIn : discharged;
    out[i] = vCap;
  }
  return out;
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
  const {
    mode,
    carrierAmplitude,
    carrierFrequency,
    modulationIndex,
    message,
    vsbVestigeRatio = 0.25,
    messageBandwidthHz,
    generationMethod,
  } = options;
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

  const estMsgBw = Math.max(
    10,
    messageBandwidthHz ?? (Number(message.parameters?.frequency) || carrierFrequency * 0.25)
  );
  const scale = modulationIndex > 0 ? modulationIndex : 1;
  const twoPiFc = 2 * Math.PI * carrierFrequency;

  const defaultGenMap: Record<AmMode, ModulationGenerationMethod> = {
    conventional: 'direct_product',
    dsb_sc: 'balanced_multiplier',
    ssb_usb: 'phasing_hartley',
    ssb_lsb: 'phasing_hartley',
    vsb: 'vsb_complementary_filter',
  };
  const resolvedGen = generationMethod ?? defaultGenMap[mode];

  let modSamples = new Array<number>(n);

  if (mode === 'conventional') {
    if (resolvedGen === 'square_law') {
      // Nonlinear square-law diode/FET: v_i = Ac cos(wc t) + 0.5*mu*Ac*m(t), v_o = v_i + v_i^2 / Ac -> BPF(fc)
      const rawOut = new Array<number>(n);
      for (let i = 0; i < n; i++) {
        const cosC = Math.cos(twoPiFc * message.time[i]);
        const vIn = carrierAmplitude * cosC + 0.5 * modulationIndex * carrierAmplitude * normSamples[i];
        rawOut[i] = vIn + (vIn * vIn) / carrierAmplitude;
      }
      const halfBpf = Math.min(carrierFrequency * 0.65, Math.max(estMsgBw * 2.2, 60));
      modSamples = bandPassFilterZeroPhase(
        rawOut,
        fs,
        Math.max(10, carrierFrequency - halfBpf),
        Math.min(fs * 0.48, carrierFrequency + halfBpf)
      );
    } else if (resolvedGen === 'switching') {
      // Half-wave carrier-gated chopper: v_o = 2 * [Ac cos(wc t) + (pi/4)*mu*Ac*m(t)] * u(cos wc t) -> BPF(fc)
      const rawOut = new Array<number>(n);
      for (let i = 0; i < n; i++) {
        const cosC = Math.cos(twoPiFc * message.time[i]);
        const gate = cosC >= 0 ? 1 : 0;
        const vIn =
          carrierAmplitude * cosC + (Math.PI / 4) * modulationIndex * carrierAmplitude * normSamples[i];
        rawOut[i] = 2 * vIn * gate;
      }
      const halfBpf = Math.min(carrierFrequency * 0.65, Math.max(estMsgBw * 2.2, 60));
      modSamples = bandPassFilterZeroPhase(
        rawOut,
        fs,
        Math.max(10, carrierFrequency - halfBpf),
        Math.min(fs * 0.48, carrierFrequency + halfBpf)
      );
    } else {
      for (let i = 0; i < n; i++) {
        const cosC = Math.cos(twoPiFc * message.time[i]);
        modSamples[i] = carrierAmplitude * (1 + modulationIndex * normSamples[i]) * cosC;
      }
    }
  } else if (mode === 'dsb_sc') {
    if (resolvedGen === 'dual_am_balanced') {
      // Two matched AM paths driven with +m and -m (with 0.4% realistic branch tolerance ~ -48 dB carrier leakage)
      for (let i = 0; i < n; i++) {
        const cosC = Math.cos(twoPiFc * message.time[i]);
        const sPlus = carrierAmplitude * (1 + scale * normSamples[i]) * cosC;
        const sMinus = 0.996 * carrierAmplitude * (1 - scale * normSamples[i]) * cosC;
        modSamples[i] = 0.5 * (sPlus - sMinus);
      }
    } else if (resolvedGen === 'ring_modulator') {
      // Diode ring polarity chopper: (pi/4) * Ac * scale * m(t) * sgn(cos(wc t)) -> BPF(fc)
      const rawRing = new Array<number>(n);
      for (let i = 0; i < n; i++) {
        const cosC = Math.cos(twoPiFc * message.time[i]);
        const sgn = cosC >= 0 ? 1 : -1;
        rawRing[i] = (Math.PI / 4) * carrierAmplitude * scale * normSamples[i] * sgn;
      }
      const halfBpf = Math.min(carrierFrequency * 0.65, Math.max(estMsgBw * 2.2, 60));
      modSamples = bandPassFilterZeroPhase(
        rawRing,
        fs,
        Math.max(10, carrierFrequency - halfBpf),
        Math.min(fs * 0.48, carrierFrequency + halfBpf)
      );
    } else {
      for (let i = 0; i < n; i++) {
        const cosC = Math.cos(twoPiFc * message.time[i]);
        modSamples[i] = carrierAmplitude * scale * normSamples[i] * cosC;
      }
    }
  } else if (mode === 'vsb') {
    for (let i = 0; i < n; i++) {
      const cosC = Math.cos(twoPiFc * message.time[i]);
      modSamples[i] = carrierAmplitude * scale * normSamples[i] * cosC;
    }
    if (n > 0) {
      const clampedAlpha = Math.min(0.9, Math.max(0.05, vsbVestigeRatio));
      const fv = Math.max(2, Math.min(carrierFrequency * 0.85, clampedAlpha * estMsgBw));
      const { re, im } = computeComplexFft(modSamples);
      for (let k = 0; k < n; k++) {
        const freq = k <= n / 2 ? (k * fs) / n : ((n - k) * fs) / n;
        const delta = freq - carrierFrequency;
        let h = 1;
        if (delta <= -fv) {
          h = 0;
        } else if (delta < fv) {
          h = 0.5 * (1 + Math.sin((Math.PI * delta) / (2 * fv)));
        }
        re[k] *= h;
        im[k] *= h;
      }
      const filtered = computeComplexFft(re, im, true);
      modSamples = Array.from(filtered.re);
    }
  } else {
    // SSB-USB or SSB-LSB
    const isLsb = mode === 'ssb_lsb';
    if (resolvedGen === 'frequency_filter' && n > 0) {
      // Frequency Discrimination Method: DSB-SC -> realizable steep raised-cosine sideband BPF
      const dsb = new Array<number>(n);
      for (let i = 0; i < n; i++) {
        dsb[i] = carrierAmplitude * scale * normSamples[i] * Math.cos(twoPiFc * message.time[i]);
      }
      const { re, im } = computeComplexFft(dsb);
      const transHalf = Math.max(12, Math.min(carrierFrequency * 0.15, estMsgBw * 0.25));
      for (let k = 0; k < n; k++) {
        const freq = k <= n / 2 ? (k * fs) / n : ((n - k) * fs) / n;
        const delta = isLsb ? carrierFrequency - freq : freq - carrierFrequency;
        let h = 0;
        if (delta >= transHalf) {
          h = 1;
        } else if (delta > -transHalf) {
          h = 0.5 * (1 + Math.sin((Math.PI * delta) / (2 * transHalf)));
        }
        re[k] *= 2 * h;
        im[k] *= 2 * h;
      }
      const filtered = computeComplexFft(re, im, true);
      modSamples = Array.from(filtered.re);
    } else if (resolvedGen === 'weaver_third' && n > 0) {
      // Weaver's Third Method: sub-carrier f0 = W/2 -> baseband LPF(f0) -> quadrature upconvert to fc +/- f0
      const wEst = Math.max(20, Math.min(carrierFrequency * 0.45, estMsgBw * 1.4));
      const f0 = wEst * 0.5;
      const twoPiF0 = 2 * Math.PI * f0;
      const iSub = new Array<number>(n);
      const qSub = new Array<number>(n);
      for (let i = 0; i < n; i++) {
        const t = message.time[i];
        iSub[i] = normSamples[i] * Math.cos(twoPiF0 * t);
        qSub[i] = -normSamples[i] * Math.sin(twoPiF0 * t);
      }
      const iFilt = lowPassFilterZeroPhase(iSub, fs, f0, Math.max(8, f0 * 0.18));
      const qFilt = lowPassFilterZeroPhase(qSub, fs, f0, Math.max(8, f0 * 0.18));
      const fUp = isLsb ? Math.max(20, carrierFrequency - f0) : carrierFrequency + f0;
      const twoPiFup = 2 * Math.PI * fUp;
      for (let i = 0; i < n; i++) {
        const t = message.time[i];
        const cosU = Math.cos(twoPiFup * t);
        const sinU = Math.sin(twoPiFup * t);
        modSamples[i] =
          2 * carrierAmplitude * scale * (isLsb ? iFilt[i] * cosU + qFilt[i] * sinU : iFilt[i] * cosU - qFilt[i] * sinU);
      }
    } else {
      // Hartley Phase-Shift (Hilbert I/Q) Method
      const hilbertQuad = computeAnalyticSignal(normalizedMessage).quadrature.samples;
      for (let i = 0; i < n; i++) {
        const t = message.time[i];
        const cosC = Math.cos(twoPiFc * t);
        const sinC = Math.sin(twoPiFc * t);
        const mHat = hilbertQuad[i];
        modSamples[i] =
          carrierAmplitude * scale * (isLsb ? normSamples[i] * cosC + mHat * sinC : normSamples[i] * cosC - mHat * sinC);
      }
    }
  }

  const stageTypeMap: Record<AmMode, SignalStageType> = {
    conventional: 'am_conventional',
    dsb_sc: 'am_dsb_sc',
    ssb_usb: 'am_ssb_usb',
    ssb_lsb: 'am_ssb_lsb',
    vsb: 'am_vsb',
  };

  const labelMap: Record<AmMode, string> = {
    conventional: 'Conventional AM Signal',
    dsb_sc: 'DSB-SC Signal',
    ssb_usb: 'SSB-USB Signal',
    ssb_lsb: 'SSB-LSB Signal',
    vsb: 'VSB Signal',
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
      generationMethod: resolvedGen,
      carrierAmplitude,
      carrierFrequency,
      modulationIndex,
      vsbVestigeRatio: mode === 'vsb' ? vsbVestigeRatio : 0,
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
  freqOffsetHz?: number;
  detectorMode?: AmDetectorMode;
  rcTimeConstantMs?: number;
  lpfCutoffFactor?: number;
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
    freqOffsetHz = 0,
    detectorMode = 'analytic',
    rcTimeConstantMs = 2.5,
    lpfCutoffFactor = 1.0,
  } = options;

  const n = received.samples.length;
  const fs = received.samplingRate;
  const analytic = computeAnalyticSignal(received);
  let envelope = analytic.envelope;
  const lpfCutoff = Math.min(
    carrierFrequency * 0.45,
    Math.max(messageBandwidthHz * 2.2 * lpfCutoffFactor, 40)
  );

  let recoveredRaw: number[];

  if (mode === 'conventional' && detectorMode !== 'coherent') {
    if (detectorMode === 'diode_rc') {
      const rcEnv = diodeRcEnvelopeDetect(received.samples, fs, rcTimeConstantMs);
      envelope = {
        ...analytic.envelope,
        samples: rcEnv,
        label: `Diode+RC Envelope (τ=${rcTimeConstantMs.toFixed(1)} ms)`,
      };
      // Remove DC bias (carrier + discharge offset) after mild audio-band smoothing
      const smoothed = lowPassFilterZeroPhase(
        rcEnv,
        fs,
        Math.min(fs * 0.45, Math.max(messageBandwidthHz * 4 * lpfCutoffFactor, carrierFrequency * 0.35))
      );
      const margin = Math.max(1, Math.floor(n * 0.08));
      let meanEnv = 0;
      let count = 0;
      for (let i = margin; i < n; i++) {
        meanEnv += smoothed[i];
        count++;
      }
      meanEnv /= Math.max(1, count);
      const denom = carrierAmplitude * Math.max(modulationIndex, 1e-6);
      recoveredRaw = smoothed.map((v) => ((v - meanEnv) / denom) * targetMessagePeak);
    } else {
      // Envelope detection: smooth analytic envelope with LPF, remove DC, scale to original peak
      const smoothedEnv = lowPassFilterZeroPhase(envelope.samples, fs, lpfCutoff);
      let meanEnv = 0;
      for (let i = 0; i < n; i++) {
        meanEnv += smoothedEnv[i];
      }
      meanEnv /= n;

      const denom = carrierAmplitude * Math.max(modulationIndex, 1e-6);
      recoveredRaw = smoothedEnv.map((v) => ((v - meanEnv) / denom) * targetMessagePeak);
    }
  } else {
    // Coherent / synchronous detection for DSB-SC, SSB, VSB, and coherent Conventional AM
    const phaseErrRad = (phaseErrorDeg * Math.PI) / 180;
    const twoPiLo = 2 * Math.PI * (carrierFrequency + freqOffsetHz);
    const mixed = new Array<number>(n);

    for (let i = 0; i < n; i++) {
      mixed[i] = received.samples[i] * 2 * Math.cos(twoPiLo * received.time[i] + phaseErrRad);
    }

    const filtered = lowPassFilterZeroPhase(mixed, fs, lpfCutoff);
    // Remove carrier DC term when demodulating Conventional AM coherently
    let dcOffset = 0;
    if (mode === 'conventional' && n > 0) {
      const margin = Math.max(1, Math.floor(n * 0.05));
      let sum = 0;
      let cnt = 0;
      for (let i = margin; i < n - margin; i++) {
        sum += filtered[i];
        cnt++;
      }
      dcOffset = cnt > 0 ? sum / cnt : 0;
    }

    const modScale = modulationIndex > 0 ? modulationIndex : 1;
    // VSB complementary filter satisfies H(fc+f)+H(fc-f) = 1 (vs 2 for unfiltered DSB-SC)
    const vsbFactor = mode === 'vsb' ? 0.5 : 1;
    const scale = carrierAmplitude * modScale * vsbFactor;
    recoveredRaw = filtered.map((v) => ((v - dcOffset) / Math.max(scale, 1e-6)) * targetMessagePeak);
  }

  const demodulated: SignalData = {
    samples: recoveredRaw,
    samplingRate: fs,
    time: [...received.time],
    signalType: 'demodulated',
    label:
      mode === 'conventional' && detectorMode !== 'coherent'
        ? detectorMode === 'diode_rc'
          ? 'Diode+RC Demodulated Message'
          : 'Envelope Demodulated Message'
        : 'Coherent Demodulated Message',
    unit: 'V',
    parameters: {
      mode,
      carrierFrequency,
      lpfCutoff,
      phaseErrorDeg,
      freqOffsetHz,
      detectorMode,
      rcTimeConstantMs,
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
    freqOffsetHz = 0,
    detectorMode = 'analytic',
    rcTimeConstantMs = 2.5,
    vsbVestigeRatio = 0.25,
    generationMethod,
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
    vsbVestigeRatio,
    messageBandwidthHz: messageFrequency,
    generationMethod,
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
    freqOffsetHz,
    detectorMode,
    rcTimeConstantMs,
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
  } else if (mode === 'vsb') {
    // Measure true mean-square power of VSB waveform across interior samples
    let sumSq = 0;
    for (let i = 0; i < numSamples; i++) sumSq += modulated.samples[i] * modulated.samples[i];
    sidebandPower = numSamples > 0 ? sumSq / numSamples : 0;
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
    mode === 'ssb_usb' || mode === 'ssb_lsb'
      ? messageFrequency
      : mode === 'vsb'
        ? (1 + vsbVestigeRatio) * messageFrequency
        : 2 * messageFrequency;

  const cmp = compareSignals(message, demodulated);

  return {
    mode,
    generationMethod: String(modulated.parameters.generationMethod ?? 'direct_product') as ModulationGenerationMethod,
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
