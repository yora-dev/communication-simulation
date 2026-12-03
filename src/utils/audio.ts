import type { SignalData } from '../types/signal';

let sharedAudioCtx: AudioContext | null = null;
let activeSource: AudioBufferSourceNode | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtor();
  }
  return sharedAudioCtx;
}

export function stopSignalAudio(): void {
  if (activeSource) {
    try {
      activeSource.stop();
      activeSource.disconnect();
    } catch {
      // Ignore already-stopped source
    }
    activeSource = null;
  }
}

/**
 * Plays a SignalData waveform through the browser Web Audio API.
 * Loops short observation windows smoothly up to playDurationSec (default 1.2s)
 * and normalizes amplitude safely to 0.25 peak to protect listener hearing.
 */
export async function playSignalAudio(
  signal: SignalData,
  playDurationSec = 1.2,
  onEnded?: () => void
): Promise<boolean> {
  const ctx = getAudioContext();
  if (!ctx || signal.samples.length === 0) return false;

  stopSignalAudio();
  if (ctx.state === 'suspended') {
    await ctx.resume();
  }

  // Clamp playback sample rate to Web Audio API supported range [3000, 96000] Hz
  // If signal samplingRate is outside range, resample proportionally so pitch scales audibly
  const targetRate = Math.min(96000, Math.max(8000, signal.samplingRate));
  const rateScale = targetRate / signal.samplingRate;
  const srcLen = signal.samples.length;

  // Find peak for safe normalization
  let maxAbs = 0;
  let mean = 0;
  for (let i = 0; i < srcLen; i++) {
    mean += signal.samples[i];
  }
  mean /= srcLen;
  for (let i = 0; i < srcLen; i++) {
    const a = Math.abs(signal.samples[i] - mean);
    if (a > maxAbs) maxAbs = a;
  }

  const totalOutSamples = Math.max(1, Math.floor(targetRate * playDurationSec));
  const buffer = ctx.createBuffer(1, totalOutSamples, targetRate);
  const channel = buffer.getChannelData(0);

  const norm = maxAbs > 1e-9 ? 0.22 / maxAbs : 0;
  const fadeSamples = Math.min(Math.floor(targetRate * 0.03), Math.floor(totalOutSamples / 4));

  for (let i = 0; i < totalOutSamples; i++) {
    const srcIdx = Math.floor(i / rateScale) % srcLen;
    let sample = (signal.samples[srcIdx] - mean) * norm;
    if (i < fadeSamples) {
      sample *= i / fadeSamples;
    } else if (i > totalOutSamples - fadeSamples) {
      sample *= (totalOutSamples - i) / fadeSamples;
    }
    channel[i] = sample;
  }

  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  source.onended = () => {
    if (activeSource === source) {
      activeSource = null;
    }
    onEnded?.();
  };
  activeSource = source;
  source.start();
  return true;
}
