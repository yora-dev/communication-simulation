import type { SignalData, SpectrumData, WindowType } from '../types/signal';
import { generateWindow } from './windows';

export interface ComplexArray {
  re: Float64Array;
  im: Float64Array;
}

function isPowerOfTwo(n: number): boolean {
  return n > 0 && (n & (n - 1)) === 0;
}

function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) {
    p <<= 1;
  }
  return p;
}

/**
 * In-place iterative Radix-2 Cooley-Tukey FFT.
 * Length N must be a power of 2.
 */
export function radix2FftInPlace(re: Float64Array, im: Float64Array, inverse = false): void {
  const n = re.length;
  if (!isPowerOfTwo(n)) {
    throw new Error(`Radix-2 FFT requires power-of-two length. Received: ${n}`);
  }

  // Bit-reversal permutation
  let j = 0;
  for (let i = 1; i < n; i++) {
    let bit = n >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }

  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const angleStep = (sign * 2 * Math.PI) / len;
    const wStepRe = Math.cos(angleStep);
    const wStepIm = Math.sin(angleStep);

    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let k = 0; k < half; k++) {
        const idx1 = i + k;
        const idx2 = idx1 + half;
        const tRe = wRe * re[idx2] - wIm * im[idx2];
        const tIm = wRe * im[idx2] + wIm * re[idx2];

        re[idx2] = re[idx1] - tRe;
        im[idx2] = im[idx1] - tIm;
        re[idx1] += tRe;
        im[idx1] += tIm;

        const nextWRe = wRe * wStepRe - wIm * wStepIm;
        wIm = wRe * wStepIm + wIm * wStepRe;
        wRe = nextWRe;
      }
    }
  }

  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

/**
 * Exact arbitrary-length FFT using Bluestein's chirp-z algorithm (O(N log N)).
 * Preserves exact bin spacing df = fs / N for non-power-of-2 N (e.g. N=200, 1000).
 */
export function computeComplexFft(
  realInput: ArrayLike<number>,
  imagInput?: ArrayLike<number>,
  inverse = false
): ComplexArray {
  const n = realInput.length;
  if (n === 0) {
    return { re: new Float64Array(0), im: new Float64Array(0) };
  }

  if (isPowerOfTwo(n)) {
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      re[i] = realInput[i];
      im[i] = imagInput ? imagInput[i] : 0;
    }
    radix2FftInPlace(re, im, inverse);
    return { re, im };
  }

  // Bluestein's algorithm for arbitrary N
  const m = nextPowerOfTwo(2 * n - 1);
  const cosTable = new Float64Array(n);
  const sinTable = new Float64Array(n);
  const sign = inverse ? 1 : -1;

  for (let i = 0; i < n; i++) {
    // Use (i * i) % (2 * n) to avoid precision loss on large i^2
    const modSq = (i * i) % (2 * n);
    const angle = (sign * Math.PI * modSq) / n;
    cosTable[i] = Math.cos(angle);
    sinTable[i] = Math.sin(angle);
  }

  const aRe = new Float64Array(m);
  const aIm = new Float64Array(m);
  const bRe = new Float64Array(m);
  const bIm = new Float64Array(m);

  for (let i = 0; i < n; i++) {
    const xRe = realInput[i];
    const xIm = imagInput ? imagInput[i] : 0;
    aRe[i] = xRe * cosTable[i] - xIm * sinTable[i];
    aIm[i] = xRe * sinTable[i] + xIm * cosTable[i];
  }

  bRe[0] = cosTable[0];
  bIm[0] = -sinTable[0];
  for (let i = 1; i < n; i++) {
    bRe[i] = cosTable[i];
    bIm[i] = -sinTable[i];
    bRe[m - i] = cosTable[i];
    bIm[m - i] = -sinTable[i];
  }

  radix2FftInPlace(aRe, aIm, false);
  radix2FftInPlace(bRe, bIm, false);

  const cRe = new Float64Array(m);
  const cIm = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    cRe[i] = aRe[i] * bRe[i] - aIm[i] * bIm[i];
    cIm[i] = aRe[i] * bIm[i] + aIm[i] * bRe[i];
  }

  radix2FftInPlace(cRe, cIm, true);

  const outRe = new Float64Array(n);
  const outIm = new Float64Array(n);
  const invScale = inverse ? 1 / n : 1;

  for (let i = 0; i < n; i++) {
    const cr = cRe[i];
    const ci = cIm[i];
    outRe[i] = (cr * cosTable[i] - ci * sinTable[i]) * invScale;
    outIm[i] = (cr * sinTable[i] + ci * cosTable[i]) * invScale;
  }

  return { re: outRe, im: outIm };
}

export interface SpectrumOptions {
  windowType?: WindowType;
  zeroPadFactor?: number; // 1 = no zero padding, 2 = 2x N, 4 = 4x N, etc.
  targetFftLength?: number; // optional explicit FFT length >= N
}

/**
 * Computes the single-sided magnitude and phase spectrum of a real-valued SignalData.
 * Correctly handles:
 * - Windowing with coherent-gain amplitude normalization
 * - Zero padding (appended AFTER windowing, keeping original window sum normalization)
 * - Exact DC (k=0) and Nyquist (k=Nfft/2 when even) single-sided scaling
 */
export function computeSingleSidedSpectrum(
  signal: SignalData,
  options: SpectrumOptions = {}
): SpectrumData {
  const { windowType = 'rectangular', zeroPadFactor = 1, targetFftLength } = options;
  const origN = signal.samples.length;

  if (origN === 0) {
    throw new Error('Cannot compute spectrum of an empty signal.');
  }

  const fftLength = targetFftLength
    ? Math.max(origN, Math.round(targetFftLength))
    : Math.max(origN, Math.round(origN * Math.max(1, zeroPadFactor)));

  const win = generateWindow(origN, windowType);
  const padded = new Float64Array(fftLength);
  let windowSum = 0;

  for (let n = 0; n < origN; n++) {
    const w = win.coefficients[n];
    padded[n] = signal.samples[n] * w;
    windowSum += w;
  }

  const { re, im } = computeComplexFft(padded);
  const numBins = Math.floor(fftLength / 2) + 1;
  const isEvenFft = fftLength % 2 === 0;

  const frequencies = new Array<number>(numBins);
  const magnitudes = new Array<number>(numBins);
  const magnitudesDb = new Array<number>(numBins);
  const phasesRad = new Array<number>(numBins);

  const binSpacingHz = signal.samplingRate / fftLength;
  const fundamentalResolutionHz = signal.samplingRate / origN;

  for (let k = 0; k < numBins; k++) {
    frequencies[k] = k * binSpacingHz;
    const rawMag = Math.hypot(re[k], im[k]);

    // Single-sided amplitude scaling:
    // DC and Nyquist (if even Nfft) are not doubled; interior positive frequencies are doubled.
    const isDcOrNyquist = k === 0 || (isEvenFft && k === fftLength / 2);
    const scaleFactor = isDcOrNyquist ? 1 / windowSum : 2 / windowSum;
    const mag = rawMag * scaleFactor;

    magnitudes[k] = mag;
    magnitudesDb[k] = 20 * Math.log10(Math.max(mag, 1e-12));
    phasesRad[k] = Math.atan2(im[k], re[k]);
  }

  return {
    frequencies,
    magnitudes,
    magnitudesDb,
    phasesRad,
    binSpacingHz,
    fundamentalResolutionHz,
    fftLength,
    originalLength: origN,
    windowType,
    coherentGain: win.coherentGain,
    nyquistFrequency: signal.samplingRate / 2,
  };
}

/**
 * Zero-phase frequency-domain raised-cosine low-pass filter for clean baseband recovery
 * without phase lag or group delay distortion.
 */
export function lowPassFilterZeroPhase(
  samples: number[],
  samplingRate: number,
  cutoffHz: number,
  transitionHz?: number
): number[] {
  const n = samples.length;
  if (n === 0) return [];
  const { re, im } = computeComplexFft(samples);
  const bw = transitionHz ?? Math.max(10, cutoffHz * 0.25);
  const fPass = Math.max(0, cutoffHz - bw * 0.5);
  const fStop = Math.min(samplingRate / 2, cutoffHz + bw * 0.5);

  for (let k = 0; k < n; k++) {
    const freq = k <= n / 2 ? (k * samplingRate) / n : ((n - k) * samplingRate) / n;
    let gain = 1;
    if (freq > fStop) {
      gain = 0;
    } else if (freq > fPass && fStop > fPass) {
      const t = (freq - fPass) / (fStop - fPass);
      gain = 0.5 * (1 + Math.cos(Math.PI * t));
    }
    re[k] *= gain;
    im[k] *= gain;
  }

  const out = computeComplexFft(re, im, true);
  return Array.from(out.re);
}

/**
 * Zero-phase frequency-domain bandpass filter around [lowHz, highHz].
 */
export function bandPassFilterZeroPhase(
  samples: number[],
  samplingRate: number,
  lowHz: number,
  highHz: number,
  transitionHz?: number
): number[] {
  const n = samples.length;
  if (n === 0) return [];
  const { re, im } = computeComplexFft(samples);
  const fLow = Math.max(0, lowHz);
  const fHigh = Math.min(samplingRate / 2, highHz);
  const trans = transitionHz ?? Math.max(5, (fHigh - fLow) * 0.1);

  for (let k = 0; k < n; k++) {
    const freq = k <= n / 2 ? (k * samplingRate) / n : ((n - k) * samplingRate) / n;
    let gain = 1;
    if (freq < fLow - trans || freq > fHigh + trans) {
      gain = 0;
    } else if (freq < fLow) {
      const t = (fLow - freq) / trans;
      gain = 0.5 * (1 + Math.cos(Math.PI * t));
    } else if (freq > fHigh) {
      const t = (freq - fHigh) / trans;
      gain = 0.5 * (1 + Math.cos(Math.PI * t));
    }
    re[k] *= gain;
    im[k] *= gain;
  }

  const out = computeComplexFft(re, im, true);
  return Array.from(out.re);
}
