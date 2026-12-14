import type {
  SignalCombineOp,
  SignalData,
  SignalStageType,
  ToneComponent,
  WaveformKind,
} from '../types/signal';

export const MAX_SAMPLES = 65536;

export interface BaseSignalParams {
  amplitude: number; // Volts
  frequency: number; // Hz
  phaseDeg?: number; // Degrees
  dcOffset?: number; // Volts
  samplingRate: number; // Hz
  duration: number; // seconds
  signalType?: SignalStageType;
  label?: string;
}

export interface RectPulseParams extends BaseSignalParams {
  dutyCycle: number; // 0 to 1 (e.g. 0.25 for 25%)
  polarity?: 'unipolar' | 'bipolar';
}

export interface SquareWaveParams extends BaseSignalParams {
  dutyCycle?: number; // default 0.5
  polarity?: 'unipolar' | 'bipolar'; // default 'bipolar'
}

export interface SawtoothParams extends BaseSignalParams {
  slope?: 'rising' | 'falling'; // default 'rising'
}

export interface AnyWaveformParams extends BaseSignalParams {
  waveform: WaveformKind;
  dutyCycle?: number;
  polarity?: 'unipolar' | 'bipolar';
  sawtoothSlope?: 'rising' | 'falling';
}

export function validateSamplingAndDuration(samplingRate: number, duration: number): number {
  if (!Number.isFinite(samplingRate) || samplingRate <= 0) {
    throw new Error(`Sampling frequency must be > 0 Hz. Received: ${samplingRate}`);
  }
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error(`Signal duration must be > 0 s. Received: ${duration}`);
  }
  const numSamples = Math.round(samplingRate * duration);
  if (numSamples < 2) {
    throw new Error(
      `Duration (${duration}s) and sampling rate (${samplingRate} Hz) produce fewer than 2 samples.`
    );
  }
  if (numSamples > MAX_SAMPLES) {
    throw new Error(
      `Sample count (${numSamples}) exceeds maximum safety limit (${MAX_SAMPLES}) to preserve browser memory.`
    );
  }
  return numSamples;
}

export function createTimeAxis(numSamples: number, samplingRate: number): number[] {
  const time = new Array<number>(numSamples);
  const dt = 1 / samplingRate;
  for (let n = 0; n < numSamples; n++) {
    time[n] = n * dt;
  }
  return time;
}

/**
 * Generates a sinusoidal waveform:
 * x(t) = A * sin(2*pi*f*t + phi_rad) + C
 * Phase is converted from degrees to radians before evaluation.
 */
export function generateSinusoid(params: BaseSignalParams): SignalData {
  const {
    amplitude,
    frequency,
    phaseDeg = 0,
    dcOffset = 0,
    samplingRate,
    duration,
    signalType = 'sinusoid',
    label = 'Sinusoid',
  } = params;

  if (!Number.isFinite(amplitude) || amplitude < 0) {
    throw new Error(`Amplitude must be >= 0. Received: ${amplitude}`);
  }
  if (!Number.isFinite(frequency) || frequency < 0) {
    throw new Error(`Frequency must be >= 0. Received: ${frequency}`);
  }

  const numSamples = validateSamplingAndDuration(samplingRate, duration);
  const time = createTimeAxis(numSamples, samplingRate);
  const samples = new Array<number>(numSamples);
  const phaseRad = (phaseDeg * Math.PI) / 180;
  const twoPiF = 2 * Math.PI * frequency;

  for (let n = 0; n < numSamples; n++) {
    samples[n] = amplitude * Math.sin(twoPiF * time[n] + phaseRad) + dcOffset;
  }

  return {
    samples,
    samplingRate,
    time,
    signalType,
    label,
    unit: 'V',
    parameters: {
      waveform: 'sinusoid',
      amplitude,
      frequency,
      phaseDeg,
      dcOffset,
      samplingRate,
      duration,
    },
  };
}

/**
 * Generates a cosine waveform:
 * x(t) = A * cos(2*pi*f*t + phi_rad) + C
 */
export function generateCosine(params: BaseSignalParams): SignalData {
  const {
    amplitude,
    frequency,
    phaseDeg = 0,
    dcOffset = 0,
    samplingRate,
    duration,
    signalType = 'carrier',
    label = 'Cosine Carrier',
  } = params;

  if (!Number.isFinite(amplitude) || amplitude < 0) {
    throw new Error(`Amplitude must be >= 0. Received: ${amplitude}`);
  }
  if (!Number.isFinite(frequency) || frequency < 0) {
    throw new Error(`Frequency must be >= 0. Received: ${frequency}`);
  }

  const numSamples = validateSamplingAndDuration(samplingRate, duration);
  const time = createTimeAxis(numSamples, samplingRate);
  const samples = new Array<number>(numSamples);
  const phaseRad = (phaseDeg * Math.PI) / 180;
  const twoPiF = 2 * Math.PI * frequency;

  for (let n = 0; n < numSamples; n++) {
    samples[n] = amplitude * Math.cos(twoPiF * time[n] + phaseRad) + dcOffset;
  }

  return {
    samples,
    samplingRate,
    time,
    signalType,
    label,
    unit: 'V',
    parameters: {
      waveform: 'cosine',
      amplitude,
      frequency,
      phaseDeg,
      dcOffset,
      samplingRate,
      duration,
    },
  };
}

/**
 * Generates a triangular wave using the exact arcsin(sin(...)) identity:
 * x(t) = A * (2/pi) * arcsin(sin(2*pi*f*t + phi_rad)) + C
 * Starts at C (rising) when phaseDeg = 0, peaks at +A + C and -A + C.
 */
export function generateTriangular(params: BaseSignalParams): SignalData {
  const {
    amplitude,
    frequency,
    phaseDeg = 0,
    dcOffset = 0,
    samplingRate,
    duration,
    signalType = 'triangular',
    label = 'Triangular Wave',
  } = params;

  if (!Number.isFinite(amplitude) || amplitude < 0) {
    throw new Error(`Amplitude must be >= 0. Received: ${amplitude}`);
  }
  if (!Number.isFinite(frequency) || frequency < 0) {
    throw new Error(`Frequency must be >= 0. Received: ${frequency}`);
  }

  const numSamples = validateSamplingAndDuration(samplingRate, duration);
  const time = createTimeAxis(numSamples, samplingRate);
  const samples = new Array<number>(numSamples);
  const phaseRad = (phaseDeg * Math.PI) / 180;
  const twoPiF = 2 * Math.PI * frequency;
  const scale = (2 * amplitude) / Math.PI;

  for (let n = 0; n < numSamples; n++) {
    // Clamp sin output inside [-1, 1] to guard against floating-point rounding
    const s = Math.max(-1, Math.min(1, Math.sin(twoPiF * time[n] + phaseRad)));
    samples[n] = scale * Math.asin(s) + dcOffset;
  }

  return {
    samples,
    samplingRate,
    time,
    signalType,
    label,
    unit: 'V',
    parameters: {
      waveform: 'triangular',
      amplitude,
      frequency,
      phaseDeg,
      dcOffset,
      samplingRate,
      duration,
    },
  };
}

/**
 * Generates a periodic rectangular pulse train with configurable duty cycle D in (0, 1].
 * Convention:
 * - Normalized cycle phase u = ((f*t + phaseDeg/360) mod 1 + 1) mod 1 in [0, 1).
 * - Unipolar (default): +A + C when u < dutyCycle, else C.
 * - Bipolar: +A + C when u < dutyCycle, else -A + C.
 */
export function generateRectangularPulse(params: RectPulseParams): SignalData {
  const {
    amplitude,
    frequency,
    phaseDeg = 0,
    dcOffset = 0,
    dutyCycle,
    polarity = 'unipolar',
    samplingRate,
    duration,
    signalType = 'rectangular_pulse',
    label = 'Rectangular Pulse',
  } = params;

  if (!Number.isFinite(amplitude) || amplitude < 0) {
    throw new Error(`Amplitude must be >= 0. Received: ${amplitude}`);
  }
  if (!Number.isFinite(frequency) || frequency < 0) {
    throw new Error(`Frequency must be >= 0. Received: ${frequency}`);
  }
  if (!Number.isFinite(dutyCycle) || dutyCycle <= 0 || dutyCycle > 1) {
    throw new Error(`Duty cycle must be in (0, 1]. Received: ${dutyCycle}`);
  }

  const numSamples = validateSamplingAndDuration(samplingRate, duration);
  const time = createTimeAxis(numSamples, samplingRate);
  const samples = new Array<number>(numSamples);
  const phaseCycles = phaseDeg / 360;
  const lowVal = polarity === 'bipolar' ? -amplitude + dcOffset : dcOffset;
  const highVal = amplitude + dcOffset;

  for (let n = 0; n < numSamples; n++) {
    const rawCycles = frequency * time[n] + phaseCycles;
    // Handle tiny floating point negative noise near integers cleanly
    let frac = rawCycles - Math.floor(rawCycles);
    if (frac >= 1 - 1e-12) {
      frac = 0;
    }
    samples[n] = frac < dutyCycle - 1e-12 ? highVal : lowVal;
  }

  return {
    samples,
    samplingRate,
    time,
    signalType,
    label,
    unit: 'V',
    parameters: {
      waveform: 'rectangular_pulse',
      amplitude,
      frequency,
      phaseDeg,
      dcOffset,
      dutyCycle,
      polarity,
      samplingRate,
      duration,
    },
  };
}

/**
 * Generates a periodic square wave (default 50% duty cycle, bipolar -A to +A).
 * At phaseDeg = 0, first half-cycle is +A + C and second half-cycle is -A + C (matching sgn(sin(2*pi*f*t))).
 */
export function generateSquareWave(params: SquareWaveParams): SignalData {
  const {
    amplitude,
    frequency,
    phaseDeg = 0,
    dcOffset = 0,
    dutyCycle = 0.5,
    polarity = 'bipolar',
    samplingRate,
    duration,
    signalType = 'square',
    label = 'Square Wave',
  } = params;

  if (!Number.isFinite(amplitude) || amplitude < 0) {
    throw new Error(`Amplitude must be >= 0. Received: ${amplitude}`);
  }
  if (!Number.isFinite(frequency) || frequency < 0) {
    throw new Error(`Frequency must be >= 0. Received: ${frequency}`);
  }
  if (!Number.isFinite(dutyCycle) || dutyCycle <= 0 || dutyCycle > 1) {
    throw new Error(`Duty cycle must be in (0, 1]. Received: ${dutyCycle}`);
  }

  const numSamples = validateSamplingAndDuration(samplingRate, duration);
  const time = createTimeAxis(numSamples, samplingRate);
  const samples = new Array<number>(numSamples);
  const phaseCycles = phaseDeg / 360;
  const lowVal = polarity === 'bipolar' ? -amplitude + dcOffset : dcOffset;
  const highVal = amplitude + dcOffset;

  for (let n = 0; n < numSamples; n++) {
    const rawCycles = frequency * time[n] + phaseCycles;
    let frac = rawCycles - Math.floor(rawCycles);
    if (frac >= 1 - 1e-12) {
      frac = 0;
    }
    samples[n] = frac < dutyCycle - 1e-12 ? highVal : lowVal;
  }

  return {
    samples,
    samplingRate,
    time,
    signalType,
    label,
    unit: 'V',
    parameters: {
      waveform: 'square',
      amplitude,
      frequency,
      phaseDeg,
      dcOffset,
      dutyCycle,
      polarity,
      samplingRate,
      duration,
    },
  };
}

/**
 * Generates a periodic sawtooth wave:
 * - rising: x(t) = A * (2 * ((f*t + phi/360) mod 1) - 1) + C  (ramps from -A+C to +A+C)
 * - falling: x(t) = A * (1 - 2 * ((f*t + phi/360) mod 1)) + C (ramps from +A+C to -A+C)
 */
export function generateSawtooth(params: SawtoothParams): SignalData {
  const {
    amplitude,
    frequency,
    phaseDeg = 0,
    dcOffset = 0,
    slope = 'rising',
    samplingRate,
    duration,
    signalType = 'sawtooth',
    label = 'Sawtooth Wave',
  } = params;

  if (!Number.isFinite(amplitude) || amplitude < 0) {
    throw new Error(`Amplitude must be >= 0. Received: ${amplitude}`);
  }
  if (!Number.isFinite(frequency) || frequency < 0) {
    throw new Error(`Frequency must be >= 0. Received: ${frequency}`);
  }

  const numSamples = validateSamplingAndDuration(samplingRate, duration);
  const time = createTimeAxis(numSamples, samplingRate);
  const samples = new Array<number>(numSamples);
  const phaseCycles = phaseDeg / 360;
  const sign = slope === 'falling' ? -1 : 1;

  for (let n = 0; n < numSamples; n++) {
    const rawCycles = frequency * time[n] + phaseCycles;
    let frac = rawCycles - Math.floor(rawCycles);
    if (frac >= 1 - 1e-12) {
      frac = 0;
    }
    samples[n] = sign * amplitude * (2 * frac - 1) + dcOffset;
  }

  return {
    samples,
    samplingRate,
    time,
    signalType,
    label,
    unit: 'V',
    parameters: {
      waveform: 'sawtooth',
      amplitude,
      frequency,
      phaseDeg,
      dcOffset,
      slope,
      samplingRate,
      duration,
    },
  };
}

/**
 * Unified waveform generator supporting sinusoid, cosine, square, sawtooth, triangular, and rectangular pulse.
 */
export function generateWaveformByKind(params: AnyWaveformParams): SignalData {
  const {
    waveform,
    dutyCycle = 0.25,
    polarity,
    sawtoothSlope = 'rising',
    ...base
  } = params;

  switch (waveform) {
    case 'sinusoid':
      return generateSinusoid({
        ...base,
        signalType: base.signalType ?? 'sinusoid',
        label: base.label ?? 'Sine Wave',
      });
    case 'cosine':
      return generateCosine({
        ...base,
        signalType: base.signalType ?? 'cosine',
        label: base.label ?? 'Cosine Wave',
      });
    case 'square':
      return generateSquareWave({
        ...base,
        dutyCycle: 0.5,
        polarity: polarity ?? 'bipolar',
        signalType: base.signalType ?? 'square',
        label: base.label ?? 'Square Wave',
      });
    case 'sawtooth':
      return generateSawtooth({
        ...base,
        slope: sawtoothSlope,
        signalType: base.signalType ?? 'sawtooth',
        label: base.label ?? 'Sawtooth Wave',
      });
    case 'triangular':
      return generateTriangular({
        ...base,
        signalType: base.signalType ?? 'triangular',
        label: base.label ?? 'Triangular Wave',
      });
    case 'rectangular_pulse':
      return generateRectangularPulse({
        ...base,
        dutyCycle,
        polarity: polarity ?? 'unipolar',
        signalType: base.signalType ?? 'rectangular_pulse',
        label: base.label ?? 'Rectangular Pulse',
      });
  }
}

/**
 * Adds multiple SignalData buffers without mutating inputs.
 * All signals must share sampling rate and length.
 */
export function addSignals(
  signals: SignalData[],
  dcOffset = 0,
  label = 'Combined Signal',
  signalType: SignalStageType = 'composite'
): SignalData {
  return combineSignalsByOp(signals, 'add', dcOffset, label, signalType);
}

/**
 * Combines multiple SignalData buffers using addition, subtraction, multiplication, or averaging.
 */
export function combineSignalsByOp(
  signals: SignalData[],
  operation: SignalCombineOp = 'add',
  dcOffset = 0,
  label = 'Combined Signal',
  signalType: SignalStageType = 'composite'
): SignalData {
  if (signals.length === 0) {
    throw new Error('Cannot combine an empty array of signals.');
  }

  const base = signals[0];
  const nLen = base.samples.length;
  const fs = base.samplingRate;

  for (let i = 1; i < signals.length; i++) {
    if (signals[i].samples.length !== nLen) {
      throw new Error(
        `Signal length mismatch at index ${i}: expected ${nLen}, got ${signals[i].samples.length}`
      );
    }
    if (Math.abs(signals[i].samplingRate - fs) > 1e-6) {
      throw new Error(
        `Sampling rate mismatch at index ${i}: expected ${fs} Hz, got ${signals[i].samplingRate} Hz`
      );
    }
  }

  const samples = new Array<number>(nLen);
  const count = signals.length;

  for (let n = 0; n < nLen; n++) {
    let acc = signals[0].samples[n];
    if (operation === 'add' || operation === 'average') {
      for (let i = 1; i < count; i++) {
        acc += signals[i].samples[n];
      }
      if (operation === 'average') {
        acc /= count;
      }
    } else if (operation === 'subtract') {
      for (let i = 1; i < count; i++) {
        acc -= signals[i].samples[n];
      }
    } else if (operation === 'multiply') {
      for (let i = 1; i < count; i++) {
        acc *= signals[i].samples[n];
      }
    }
    samples[n] = acc + dcOffset;
  }

  return {
    samples,
    samplingRate: fs,
    time: [...base.time],
    signalType,
    label,
    unit: base.unit,
    parameters: {
      componentCount: count,
      combineOp: operation,
      dcOffset,
      samplingRate: fs,
      duration: nLen / fs,
    },
  };
}

const WAVEFORM_SHORT_NAME: Record<WaveformKind, string> = {
  sinusoid: 'Sin',
  cosine: 'Cos',
  square: 'Square',
  sawtooth: 'Sawtooth',
  triangular: 'Triangular',
  rectangular_pulse: 'Rect Pulse',
};

/**
 * Generalized builder for multi-signal composition (supports mixed waveforms and algebraic operations):
 * Default operation is 'add': x(t) = sum_k x_k(t) + C.
 */
export function generateMultiTone(
  components: ToneComponent[],
  dcOffset: number,
  samplingRate: number,
  duration: number,
  combineOp: SignalCombineOp = 'add'
): { combined: SignalData; individual: SignalData[] } {
  const active = components.filter((c) => c.enabled);
  const numSamples = validateSamplingAndDuration(samplingRate, duration);

  if (active.length === 0) {
    const time = createTimeAxis(numSamples, samplingRate);
    return {
      combined: {
        samples: new Array<number>(numSamples).fill(dcOffset),
        samplingRate,
        time,
        signalType: 'composite',
        label: 'Combined Signal (DC only)',
        unit: 'V',
        parameters: { dcOffset, samplingRate, duration, componentCount: 0, combineOp },
      },
      individual: [],
    };
  }

  const individual = active.map((comp, idx) => {
    const wf = comp.waveform ?? 'sinusoid';
    return generateWaveformByKind({
      waveform: wf,
      amplitude: comp.amplitude,
      frequency: comp.frequency,
      phaseDeg: comp.phaseDeg,
      dcOffset: 0,
      dutyCycle: comp.dutyCycle ?? 0.25,
      polarity: comp.polarity,
      sawtoothSlope: comp.sawtoothSlope ?? 'rising',
      samplingRate,
      duration,
      label: `S${idx + 1}: ${WAVEFORM_SHORT_NAME[wf]} (${comp.frequency} Hz)`,
    });
  });

  const opLabelMap: Record<SignalCombineOp, string> = {
    add: 'Combined Sum Signal',
    subtract: 'Combined Difference Signal',
    multiply: 'Combined Product Signal',
    average: 'Combined Average Signal',
  };

  const combined = combineSignalsByOp(
    individual,
    combineOp,
    dcOffset,
    opLabelMap[combineOp],
    'composite'
  );
  return { combined, individual };
}
