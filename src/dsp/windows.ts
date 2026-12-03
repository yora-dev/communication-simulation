import type { WindowType } from '../types/signal';

export interface WindowResult {
  coefficients: number[];
  coherentGain: number;
  equivalentNoiseBandwidthBins: number;
}

/**
 * Generates window coefficients w[n] for n = 0..N-1 and computes
 * the coherent gain CG = (1/N) * sum(w[n]) for amplitude correction.
 */
export function generateWindow(length: number, type: WindowType): WindowResult {
  if (!Number.isInteger(length) || length <= 0) {
    throw new Error(`Window length must be a positive integer. Received: ${length}`);
  }

  const coefficients = new Array<number>(length);

  if (length === 1) {
    coefficients[0] = 1;
    return { coefficients, coherentGain: 1, equivalentNoiseBandwidthBins: 1 };
  }

  const denom = length - 1;
  let sum = 0;
  let sumSq = 0;

  for (let n = 0; n < length; n++) {
    let w = 1;
    const ratio = (2 * Math.PI * n) / denom;
    switch (type) {
      case 'rectangular':
        w = 1;
        break;
      case 'hann':
        w = 0.5 * (1 - Math.cos(ratio));
        break;
      case 'hamming':
        w = 0.54 - 0.46 * Math.cos(ratio);
        break;
      case 'blackman':
        w = 0.42 - 0.5 * Math.cos(ratio) + 0.08 * Math.cos(2 * ratio);
        break;
    }
    coefficients[n] = w;
    sum += w;
    sumSq += w * w;
  }

  const coherentGain = sum / length;
  const enbw = length * (sumSq / (sum * sum));

  return {
    coefficients,
    coherentGain,
    equivalentNoiseBandwidthBins: enbw,
  };
}
