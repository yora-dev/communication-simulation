import type { SignalData, SignalMeasurements, SpectrumData } from '../types/signal';
import { computeSingleSidedSpectrum } from './fft';

/**
 * Computes comprehensive time and frequency measurements for a SignalData object.
 * Power in Watts is only computed when a finite positive loadResistanceOhm is supplied.
 */
export function measureSignal(
  signal: SignalData,
  spectrum?: SpectrumData,
  loadResistanceOhm: number | null = null
): SignalMeasurements {
  const samples = signal.samples;
  const n = samples.length;

  if (n === 0) {
    throw new Error('Cannot measure an empty signal.');
  }

  let peakMax = -Infinity;
  let peakMin = Infinity;
  let sum = 0;
  let sumSq = 0;

  for (let i = 0; i < n; i++) {
    const v = samples[i];
    if (v > peakMax) peakMax = v;
    if (v < peakMin) peakMin = v;
    sum += v;
    sumSq += v * v;
  }

  const mean = sum / n;
  const normalizedPower = sumSq / n;
  const rms = Math.sqrt(normalizedPower);
  const peakAmplitude = Math.max(Math.abs(peakMax), Math.abs(peakMin));
  const peakToPeak = peakMax - peakMin;

  const spec = spectrum ?? computeSingleSidedSpectrum(signal);

  // Dominant AC frequency (skip DC bin k=0 unless signal is purely DC)
  let dominantIdx = 0;
  let dominantMag = -1;
  for (let k = 1; k < spec.magnitudes.length; k++) {
    if (spec.magnitudes[k] > dominantMag) {
      dominantMag = spec.magnitudes[k];
      dominantIdx = k;
    }
  }

  if (dominantMag < 1e-9 && spec.magnitudes.length > 0) {
    dominantIdx = 0;
    dominantMag = spec.magnitudes[0];
  }

  const dominantFrequencyHz = spec.frequencies[dominantIdx] ?? 0;
  const periodSeconds = dominantFrequencyHz > 0 ? 1 / dominantFrequencyHz : null;
  const observationDurationSec = n / signal.samplingRate;
  const loadPowerWatts =
    loadResistanceOhm !== null && loadResistanceOhm > 0
      ? normalizedPower / loadResistanceOhm
      : null;

  return {
    peakMax,
    peakMin,
    peakAmplitude,
    peakToPeak,
    mean,
    rms,
    normalizedPower,
    loadPowerWatts,
    loadResistanceOhm,
    dominantFrequencyHz,
    dominantMagnitude: dominantMag,
    periodSeconds,
    samplingRateHz: signal.samplingRate,
    numSamples: n,
    observationDurationSec,
    frequencyBinSpacingHz: spec.binSpacingHz,
  };
}

/**
 * Computes Pearson correlation coefficient and RMSE between two equal-length signals.
 * Optionally aligns scale using normalized zero-mean comparison if requested.
 */
export function compareSignals(
  reference: SignalData,
  recovered: SignalData
): { correlation: number; rmse: number; snrEstimateDb: number | null } {
  const n = Math.min(reference.samples.length, recovered.samples.length);
  if (n === 0) {
    return { correlation: 0, rmse: 0, snrEstimateDb: null };
  }

  let meanRef = 0;
  let meanRec = 0;
  for (let i = 0; i < n; i++) {
    meanRef += reference.samples[i];
    meanRec += recovered.samples[i];
  }
  meanRef /= n;
  meanRec /= n;

  let cov = 0;
  let varRef = 0;
  let varRec = 0;
  let sqErr = 0;
  let refPower = 0;

  for (let i = 0; i < n; i++) {
    const a = reference.samples[i] - meanRef;
    const b = recovered.samples[i] - meanRec;
    cov += a * b;
    varRef += a * a;
    varRec += b * b;
    const diff = reference.samples[i] - recovered.samples[i];
    sqErr += diff * diff;
    refPower += a * a;
  }

  const denom = Math.sqrt(varRef * varRec);
  const correlation = denom > 1e-12 ? cov / denom : 0;
  const mse = sqErr / n;
  const rmse = Math.sqrt(mse);

  // Zero-mean error power relative to zero-mean reference power
  let acErrSq = 0;
  for (let i = 0; i < n; i++) {
    const a = reference.samples[i] - meanRef;
    const b = recovered.samples[i] - meanRec;
    acErrSq += (a - b) * (a - b);
  }
  const acMse = acErrSq / n;
  const acRefPower = refPower / n;
  const snrEstimateDb =
    acRefPower > 1e-12 && acMse > 1e-15 ? 10 * Math.log10(acRefPower / acMse) : null;

  return { correlation, rmse, snrEstimateDb };
}

/**
 * Extracts magnitude at the bin closest to targetFreqHz from a SpectrumData.
 */
export function getSpectrumMagnitudeNear(
  spectrum: SpectrumData,
  targetFreqHz: number,
  searchHalfBins = 1
): number {
  if (spectrum.frequencies.length === 0) return 0;
  const approxIdx = Math.round(targetFreqHz / spectrum.binSpacingHz);
  const start = Math.max(0, approxIdx - searchHalfBins);
  const end = Math.min(spectrum.frequencies.length - 1, approxIdx + searchHalfBins);
  let maxMag = 0;
  for (let i = start; i <= end; i++) {
    if (spectrum.magnitudes[i] > maxMag) {
      maxMag = spectrum.magnitudes[i];
    }
  }
  return maxMag;
}
