import { computeSingleSidedSpectrum, lowPassFilterZeroPhase } from '../dsp/fft';
import { compareSignals } from '../dsp/measurements';
import type { SignalData, SpectrumData, WaveformKind } from '../types/signal';

export type PamSamplingMode = 'flat_top' | 'natural';

export interface PulseModParams {
  waveform?: WaveformKind;
  dutyCycle?: number;
  messageFreqHz: number;
  messageAmplitude: number;
  pulseRateHz: number; // fs = 1/Ts
  pulseAmplitude: number; // Ap
  baseDutyCycle: number; // d0 in [0.15, 0.6]
  modulationDepth: number; // in [0.1, 0.95]
  pamMode: PamSamplingMode;
  durationSec: number;
}

export interface PulseModResult {
  message: SignalData;
  pamSignal: SignalData;
  pwmSignal: SignalData;
  ppmSignal: SignalData;
  pwmDemodulated: SignalData;
  pamSpectrum: SpectrumData;
  pwmSpectrum: SpectrumData;
  ppmSpectrum: SpectrumData;
  pulsePeriodMs: number;
  minPwmWidthMs: number;
  maxPwmWidthMs: number;
  ppmWidthMs: number;
  pwmRecoveryCorrelation: number;
}

export function evaluateNormalizedWaveform(
  waveform: WaveformKind,
  frequencyHz: number,
  t: number,
  dutyCycle = 0.3
): number {
  const twoPiF = 2 * Math.PI * frequencyHz;
  switch (waveform) {
    case 'sinusoid':
      return Math.sin(twoPiF * t);
    case 'cosine':
      return Math.cos(twoPiF * t);
    case 'triangular': {
      const s = Math.max(-1, Math.min(1, Math.sin(twoPiF * t)));
      return (2 / Math.PI) * Math.asin(s);
    }
    case 'square': {
      const rawCycles = frequencyHz * t;
      let frac = rawCycles - Math.floor(rawCycles);
      if (frac >= 1 - 1e-12) frac = 0;
      return frac < 0.5 - 1e-12 ? 1 : -1;
    }
    case 'sawtooth': {
      const rawCycles = frequencyHz * t;
      let frac = rawCycles - Math.floor(rawCycles);
      if (frac >= 1 - 1e-12) frac = 0;
      return 2 * frac - 1;
    }
    case 'rectangular_pulse': {
      const d = Math.max(0.05, Math.min(0.95, dutyCycle));
      const rawCycles = frequencyHz * t;
      let frac = rawCycles - Math.floor(rawCycles);
      if (frac >= 1 - 1e-12) frac = 0;
      return frac < d - 1e-12 ? 1 : -1;
    }
  }
}

export function runPulseModulation(params: PulseModParams): PulseModResult {
  const {
    waveform = 'sinusoid',
    dutyCycle = 0.3,
    messageFreqHz,
    messageAmplitude,
    pulseRateHz,
    pulseAmplitude,
    baseDutyCycle,
    modulationDepth,
    pamMode,
    durationSec,
  } = params;

  if (pulseRateHz <= 0 || messageFreqHz <= 0 || durationSec <= 0) {
    throw new Error('Pulse rate, message frequency, and duration must be positive.');
  }

  // High oversampling per pulse period so pulse edges are crisp
  const samplesPerPeriod = 64;
  const fs = Math.min(80000, Math.max(10000, pulseRateHz * samplesPerPeriod));
  const n = Math.max(64, Math.round(fs * durationSec));
  const dt = 1 / fs;
  const Ts = 1 / pulseRateHz;

  const time = new Array<number>(n);
  const msgSamples = new Array<number>(n);
  const pamSamples = new Array<number>(n);
  const pwmSamples = new Array<number>(n);
  const ppmSamples = new Array<number>(n);

  const ppmDuty = Math.min(0.16, Math.max(0.06, baseDutyCycle * 0.35));
  const maxDutySwing = Math.min(baseDutyCycle - 0.04, 0.94 - baseDutyCycle);
  const effectiveWidthSwing = maxDutySwing * modulationDepth;
  const maxPosSwing = (0.86 - ppmDuty - 0.08) * 0.5 * modulationDepth;
  const ppmCenterDuty = 0.5 - ppmDuty * 0.5;

  let minDutyObs = 1;
  let maxDutyObs = 0;

  for (let i = 0; i < n; i++) {
    const t = i * dt;
    time[i] = t;

    const mInstNorm = evaluateNormalizedWaveform(waveform, messageFreqHz, t, dutyCycle);
    msgSamples[i] = messageAmplitude * mInstNorm;

    const slotIdx = Math.floor(t / Ts);
    const tSlot = slotIdx * Ts;
    const fracInSlot = (t - tSlot) / Ts;

    // Sampled message at start of pulse period t_n = n*Ts
    const mSampledNorm = evaluateNormalizedWaveform(waveform, messageFreqHz, tSlot, dutyCycle);

    // 1. PAM (unipolar shifted 1 + mu*m_norm so pulse polarity stays clear, or natural)
    const pamFactor =
      pamMode === 'flat_top'
        ? 1 + modulationDepth * 0.75 * mSampledNorm
        : 1 + modulationDepth * 0.75 * mInstNorm;
    pamSamples[i] = fracInSlot < baseDutyCycle ? pulseAmplitude * pamFactor : 0;

    // 2. PWM (trailing-edge pulse width proportional to mSampledNorm)
    const duty = Math.min(0.94, Math.max(0.04, baseDutyCycle + effectiveWidthSwing * mSampledNorm));
    if (duty < minDutyObs) minDutyObs = duty;
    if (duty > maxDutyObs) maxDutyObs = duty;
    pwmSamples[i] = fracInSlot < duty ? pulseAmplitude : 0;

    // 3. PPM (narrow pulse of width ppmDuty shifted around frame midpoint)
    const posStart = Math.min(
      0.94 - ppmDuty,
      Math.max(0.04, ppmCenterDuty + maxPosSwing * mSampledNorm)
    );
    ppmSamples[i] = fracInSlot >= posStart && fracInSlot < posStart + ppmDuty ? pulseAmplitude : 0;
  }

  // Demodulate PWM via baseband low-pass filtering + carrier DC removal + scaling
  const isSingleTone = waveform === 'sinusoid' || waveform === 'cosine';
  const desiredCut = isSingleTone ? messageFreqHz * 1.6 : messageFreqHz * 3.5;
  const lpfCut = Math.min(pulseRateHz * 0.42, Math.max(desiredCut, 30));
  const pwmFiltered = lowPassFilterZeroPhase(pwmSamples, fs, lpfCut);
  const unmodulatedDc = pulseAmplitude * baseDutyCycle;
  const expectedAmpScale = pulseAmplitude * Math.max(effectiveWidthSwing, 1e-4);
  const pwmDemodSamples = pwmFiltered.map(
    (v) => ((v - unmodulatedDc) / expectedAmpScale) * messageAmplitude
  );

  const message: SignalData = {
    samples: msgSamples,
    samplingRate: fs,
    time,
    signalType: 'message',
    label: `Message m(t) (${waveform}, ${messageFreqHz} Hz)`,
    unit: 'V',
    parameters: { waveform, messageFreqHz, messageAmplitude },
  };
  const pamSignal: SignalData = {
    samples: pamSamples,
    samplingRate: fs,
    time,
    signalType: 'am_conventional',
    label: `PAM (${pamMode === 'flat_top' ? 'Flat-Top' : 'Natural'})`,
    unit: 'V',
    parameters: { pulseRateHz, baseDutyCycle },
  };
  const pwmSignal: SignalData = {
    samples: pwmSamples,
    samplingRate: fs,
    time,
    signalType: 'rectangular_pulse',
    label: 'PWM (Pulse Width Modulation)',
    unit: 'V',
    parameters: { pulseRateHz, baseDutyCycle },
  };
  const ppmSignal: SignalData = {
    samples: ppmSamples,
    samplingRate: fs,
    time,
    signalType: 'rectangular_pulse',
    label: 'PPM (Pulse Position Modulation)',
    unit: 'V',
    parameters: { pulseRateHz, ppmDuty },
  };
  const pwmDemodulated: SignalData = {
    samples: pwmDemodSamples,
    samplingRate: fs,
    time,
    signalType: 'demodulated',
    label: 'LPF Demodulated PWM',
    unit: 'V',
    parameters: { lpfCut },
  };

  const margin = Math.max(4, Math.floor(n * 0.08));
  const cmp = compareSignals(
    { ...message, samples: msgSamples.slice(margin, n - margin) },
    { ...pwmDemodulated, samples: pwmDemodSamples.slice(margin, n - margin) }
  );

  return {
    message,
    pamSignal,
    pwmSignal,
    ppmSignal,
    pwmDemodulated,
    pamSpectrum: computeSingleSidedSpectrum(pamSignal),
    pwmSpectrum: computeSingleSidedSpectrum(pwmSignal),
    ppmSpectrum: computeSingleSidedSpectrum(ppmSignal),
    pulsePeriodMs: Ts * 1000,
    minPwmWidthMs: minDutyObs * Ts * 1000,
    maxPwmWidthMs: maxDutyObs * Ts * 1000,
    ppmWidthMs: ppmDuty * Ts * 1000,
    pwmRecoveryCorrelation: cmp.correlation,
  };
}
