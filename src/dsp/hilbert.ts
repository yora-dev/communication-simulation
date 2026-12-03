import type { HilbertAnalysis, SignalData } from '../types/signal';
import { computeComplexFft } from './fft';

/**
 * Unwraps phase angle array (radians) to remove +/- 2*pi discontinuities.
 */
export function unwrapPhase(phases: number[]): number[] {
  const n = phases.length;
  if (n === 0) return [];
  const out = new Array<number>(n);
  out[0] = phases[0];
  let offset = 0;
  for (let i = 1; i < n; i++) {
    const diff = phases[i] - phases[i - 1];
    if (diff > Math.PI) {
      offset -= 2 * Math.PI;
    } else if (diff < -Math.PI) {
      offset += 2 * Math.PI;
    }
    out[i] = phases[i] + offset;
  }
  return out;
}

/**
 * Computes the discrete-time analytic signal z[n] = x[n] + j * H{x[n]}
 * via the frequency-domain Hilbert multiplier:
 * - k = 0 and k = N/2 (if N even): multiply by 1
 * - 0 < k < N/2: multiply by 2
 * - N/2 < k < N: multiply by 0
 */
export function computeAnalyticSignal(signal: SignalData): HilbertAnalysis {
  const n = signal.samples.length;
  if (n === 0) {
    throw new Error('Cannot compute Hilbert transform of an empty signal.');
  }

  const { re, im } = computeComplexFft(signal.samples);
  const hRe = new Float64Array(n);
  const hIm = new Float64Array(n);

  const half = Math.floor(n / 2);
  const isEven = n % 2 === 0;

  hRe[0] = re[0];
  hIm[0] = im[0];

  const posLimit = isEven ? half : half + 1;
  for (let k = 1; k < posLimit; k++) {
    hRe[k] = 2 * re[k];
    hIm[k] = 2 * im[k];
  }

  if (isEven) {
    hRe[half] = re[half];
    hIm[half] = im[half];
  }

  const analytic = computeComplexFft(hRe, hIm, true);
  const realArr = [...signal.samples];
  const quadArr = new Array<number>(n);
  const envArr = new Array<number>(n);
  const wrappedPhase = new Array<number>(n);

  for (let i = 0; i < n; i++) {
    const xr = analytic.re[i];
    const xi = analytic.im[i];
    quadArr[i] = xi;
    envArr[i] = Math.hypot(xr, xi);
    wrappedPhase[i] = Math.atan2(xi, xr);
  }

  const unwrapped = unwrapPhase(wrappedPhase);
  const instFreq = new Array<number>(n);
  const fs = signal.samplingRate;
  const twoPi = 2 * Math.PI;

  for (let i = 0; i < n; i++) {
    if (n === 1) {
      instFreq[i] = 0;
    } else if (i === 0) {
      instFreq[i] = ((unwrapped[1] - unwrapped[0]) * fs) / twoPi;
    } else if (i === n - 1) {
      instFreq[i] = ((unwrapped[n - 1] - unwrapped[n - 2]) * fs) / twoPi;
    } else {
      instFreq[i] = ((unwrapped[i + 1] - unwrapped[i - 1]) * fs) / (2 * twoPi);
    }
  }

  return {
    real: {
      ...signal,
      samples: realArr,
      label: `${signal.label} (In-Phase)`,
    },
    quadrature: {
      ...signal,
      samples: quadArr,
      signalType: 'quadrature',
      label: 'Hilbert Quadrature H{x(t)}',
      unit: signal.unit,
    },
    envelope: {
      ...signal,
      samples: envArr,
      signalType: 'envelope',
      label: 'Analytic Envelope |z(t)|',
      unit: signal.unit,
    },
    instantaneousPhase: {
      ...signal,
      samples: unwrapped,
      signalType: 'instantaneous_phase',
      label: 'Instantaneous Phase φ(t)',
      unit: 'rad',
    },
    instantaneousFrequency: {
      ...signal,
      samples: instFreq,
      signalType: 'instantaneous_frequency',
      label: 'Instantaneous Frequency f_i(t)',
      unit: 'Hz',
    },
  };
}
