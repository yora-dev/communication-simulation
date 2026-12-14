import { encodeMonoWavBlob, resampleWithAntiAlias, type DecodedAudioClip } from './audioPipeline';
import type { SignalData } from '../types/signal';

/**
 * Generates a realistic 2.4-second multi-syllable speech-band WAV File in memory
 * so students and instructors can test real audio transmission immediately.
 */
export function buildSampleVoiceBandWavFile(): File {
  const fs = 16000;
  const dur = 2.4;
  const n = Math.round(fs * dur);
  const samples = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / fs;
    const syllEnv =
      0.55 * Math.max(0, Math.sin(Math.PI * (t / 0.6))) +
      0.45 * Math.max(0, Math.sin(Math.PI * ((t - 0.85) / 0.7)));
    const env =
      t < 0.7 || (t > 0.85 && t < 1.7) || (t > 1.8 && t < 2.3)
        ? Math.min(1, 0.35 + 0.65 * Math.abs(Math.sin(2 * Math.PI * 2.1 * t)) + syllEnv * 0.25)
        : 0.02;
    const f0 = 240 + 110 * Math.sin(2 * Math.PI * 1.3 * t);
    const wave =
      0.55 * Math.sin(2 * Math.PI * f0 * t) +
      0.3 * Math.sin(2 * Math.PI * (2.3 * f0) * t + 0.4) +
      0.15 * Math.sin(2 * Math.PI * 1350 * t);
    samples[i] = Math.max(-0.92, Math.min(0.92, 0.75 * env * wave));
  }
  const blob = encodeMonoWavBlob(samples, fs);
  return new File([blob], 'sample_voiceband_2_4s.wav', { type: 'audio/wav' });
}

/**
 * Extracts the highest-energy baseband audio window (default 80 ms) and resamples it
 * cleanly onto the RF simulator time grid (e.g. 20 kHz) for instant multi-scheme comparison.
 */
export function extractActiveAudioWindowForRf(
  clip: DecodedAudioClip,
  targetFsHz: number,
  durationSec: number
): SignalData {
  const src8k = clip.basebandSamples;
  const srcRate = clip.basebandRateHz;
  const winLen8k = Math.min(src8k.length, Math.max(32, Math.round(srcRate * durationSec)));

  let bestStart = 0;
  let bestEnergy = -1;
  const hop = Math.max(16, Math.floor(winLen8k / 8));
  for (let i = 0; i <= Math.max(0, src8k.length - winLen8k); i += hop) {
    let e = 0;
    for (let j = 0; j < winLen8k; j++) {
      const v = src8k[i + j];
      e += v * v;
    }
    if (e > bestEnergy) {
      bestEnergy = e;
      bestStart = i;
    }
  }

  const slice8k = src8k.slice(bestStart, bestStart + winLen8k);
  const resampled = resampleWithAntiAlias(slice8k, srcRate, targetFsHz);
  const nOut = Math.round(targetFsHz * durationSec);
  const samples = new Array<number>(nOut).fill(0);
  const time = new Array<number>(nOut);

  let peak = 0;
  for (let i = 0; i < nOut; i++) {
    time[i] = i / targetFsHz;
    const v = i < resampled.length ? resampled[i] : 0;
    samples[i] = v;
    const a = Math.abs(v);
    if (a > peak) peak = a;
  }

  // Scale quiet clips softly to ~1.0 V peak for clean normalized RF modulation comparison
  if (peak > 1e-6) {
    const gain = 1.0 / peak;
    for (let i = 0; i < nOut; i++) samples[i] *= gain;
  }

  return {
    samples,
    samplingRate: targetFsHz,
    time,
    signalType: 'message',
    label: `Audio Clip Window (${clip.fileName})`,
    unit: 'V',
    parameters: {
      fileName: clip.fileName,
      offsetSec: bestStart / srcRate,
    },
  };
}
