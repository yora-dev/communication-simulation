import type { SignalData, SignalTransformOptions } from '../types/signal';

export const DEFAULT_SIGNAL_TRANSFORM: SignalTransformOptions = {
  amplitudeScale: 1,
  invert: false,
  dcShift: 0,
  rectification: 'none',
  timeShiftMs: 0,
  timeScaleFactor: 1,
  reverseTime: false,
  periodicWrap: false,
  calculusOp: 'none',
};

export function isIdentityTransform(opts: SignalTransformOptions): boolean {
  return (
    Math.abs(opts.amplitudeScale - 1) < 1e-9 &&
    !opts.invert &&
    Math.abs(opts.dcShift) < 1e-9 &&
    opts.rectification === 'none' &&
    Math.abs(opts.timeShiftMs) < 1e-9 &&
    Math.abs(opts.timeScaleFactor - 1) < 1e-9 &&
    !opts.reverseTime &&
    opts.calculusOp === 'none'
  );
}

/**
 * Evaluates a discrete buffer at floating-point sample index `idxFloat`
 * using linear interpolation. Out-of-bounds indices either wrap modulo N
 * (periodic extension) or evaluate to 0 (finite-duration zero extension).
 */
function sampleInterpolated(samples: number[], idxFloat: number, periodicWrap: boolean): number {
  const nLen = samples.length;
  if (nLen === 0) return 0;

  if (periodicWrap) {
    const wrapped = ((idxFloat % nLen) + nLen) % nLen;
    const i0 = Math.floor(wrapped);
    const i1 = (i0 + 1) % nLen;
    const frac = wrapped - i0;
    return samples[i0] * (1 - frac) + samples[i1] * frac;
  }

  if (idxFloat < -1e-9 || idxFloat > nLen - 1 + 1e-9) {
    return 0;
  }
  const clamped = Math.max(0, Math.min(nLen - 1, idxFloat));
  const i0 = Math.floor(clamped);
  const i1 = Math.min(nLen - 1, i0 + 1);
  const frac = clamped - i0;
  return samples[i0] * (1 - frac) + samples[i1] * frac;
}

/**
 * Applies elementary signal operations & transformations without mutating the input signal:
 * 1. Time operations: shift x(t - t0), reversal x(T_obs - t), and time scaling x(alpha * t).
 * 2. Nonlinear & amplitude operations: full/half-wave rectification, scaling k, inversion -x(t), DC shift +C.
 * 3. Calculus & symmetry decomposition: derivative dx/dt, integral ∫x(t)dt, even part x_e(t), odd part x_o(t).
 */
export function applySignalTransformations(
  input: SignalData,
  opts: SignalTransformOptions
): SignalData {
  if (isIdentityTransform(opts)) {
    return input;
  }

  const nLen = input.samples.length;
  const fs = input.samplingRate;
  const dt = 1 / fs;
  const tObs = nLen > 1 ? (nLen - 1) * dt : 0;
  const shiftSec = opts.timeShiftMs / 1000;
  const timeScale = Math.max(0.05, Math.min(10, opts.timeScaleFactor));

  const stage1 = new Array<number>(nLen);
  const needsTimeWarp =
    Math.abs(shiftSec) > 1e-12 || Math.abs(timeScale - 1) > 1e-9 || opts.reverseTime;

  for (let n = 0; n < nLen; n++) {
    let val: number;
    if (!needsTimeWarp) {
      val = input.samples[n];
    } else {
      const t = input.time[n];
      // Shift first: t_shifted = t - t0
      let tEval = t - shiftSec;
      // Time reversal over observation window [0, T_obs]
      if (opts.reverseTime) {
        tEval = tObs - tEval;
      }
      // Time scaling: x(alpha * t_eval)
      const tSrc = timeScale * tEval;
      val = sampleInterpolated(input.samples, tSrc * fs, opts.periodicWrap);
    }

    if (opts.rectification === 'full_wave') {
      val = Math.abs(val);
    } else if (opts.rectification === 'half_wave') {
      val = Math.max(0, val);
    }

    const signedScale = opts.invert ? -opts.amplitudeScale : opts.amplitudeScale;
    stage1[n] = val * signedScale + opts.dcShift;
  }

  let finalSamples = stage1;
  let unit = input.unit;
  const opTags: string[] = [];

  if (Math.abs(opts.timeShiftMs) > 1e-6) {
    opTags.push(`Shift ${opts.timeShiftMs > 0 ? '+' : ''}${opts.timeShiftMs.toFixed(1)} ms`);
  }
  if (Math.abs(timeScale - 1) > 1e-4) {
    opTags.push(`Time ×${timeScale.toFixed(2)}`);
  }
  if (opts.reverseTime) opTags.push('Reversed x(-t)');
  if (opts.rectification === 'full_wave') opTags.push('|x(t)|');
  if (opts.rectification === 'half_wave') opTags.push('Half-Wave');
  if (opts.invert) opTags.push('Inverted');
  if (Math.abs(opts.amplitudeScale - 1) > 1e-4) {
    opTags.push(`Gain ×${opts.amplitudeScale.toFixed(2)}`);
  }
  if (Math.abs(opts.dcShift) > 1e-4) {
    opTags.push(`DC ${opts.dcShift > 0 ? '+' : ''}${opts.dcShift.toFixed(2)} V`);
  }

  if (opts.calculusOp === 'derivative' && nLen >= 2) {
    const deriv = new Array<number>(nLen);
    deriv[0] = (stage1[1] - stage1[0]) / dt;
    for (let n = 1; n < nLen - 1; n++) {
      deriv[n] = (stage1[n + 1] - stage1[n - 1]) / (2 * dt);
    }
    deriv[nLen - 1] = (stage1[nLen - 1] - stage1[nLen - 2]) / dt;
    finalSamples = deriv;
    unit = 'V/s';
    opTags.push('dx/dt');
  } else if (opts.calculusOp === 'integral' && nLen >= 1) {
    const integ = new Array<number>(nLen);
    integ[0] = 0;
    for (let n = 1; n < nLen; n++) {
      integ[n] = integ[n - 1] + 0.5 * (stage1[n - 1] + stage1[n]) * dt;
    }
    finalSamples = integ;
    unit = 'V·s';
    opTags.push('∫x(t)dt');
  } else if (opts.calculusOp === 'even_part') {
    const even = new Array<number>(nLen);
    for (let n = 0; n < nLen; n++) {
      even[n] = 0.5 * (stage1[n] + stage1[nLen - 1 - n]);
    }
    finalSamples = even;
    opTags.push('Even xₑ(t)');
  } else if (opts.calculusOp === 'odd_part') {
    const odd = new Array<number>(nLen);
    for (let n = 0; n < nLen; n++) {
      odd[n] = 0.5 * (stage1[n] - stage1[nLen - 1 - n]);
    }
    finalSamples = odd;
    opTags.push('Odd xₒ(t)');
  }

  return {
    samples: finalSamples,
    samplingRate: fs,
    time: [...input.time],
    signalType: 'transformed',
    label: opTags.length > 0 ? `Transformed (${opTags.join(' · ')})` : `${input.label} (Transformed)`,
    unit,
    parameters: {
      ...input.parameters,
      amplitudeScale: opts.amplitudeScale,
      invert: opts.invert,
      dcShift: opts.dcShift,
      rectification: opts.rectification,
      timeShiftMs: opts.timeShiftMs,
      timeScaleFactor: timeScale,
      reverseTime: opts.reverseTime,
      periodicWrap: opts.periodicWrap,
      calculusOp: opts.calculusOp,
    },
  };
}
