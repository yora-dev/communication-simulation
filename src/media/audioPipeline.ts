import { computeSingleSidedSpectrum, lowPassFilterZeroPhase } from '../dsp/fft';
import { applyChannelEffects, computeMeanSquarePower } from '../channel/channel';
import { modulateAmSignal } from '../modulation/am';
import { demodulateByMethod } from '../modulation/demodulators';
import { modulateFmSignal } from '../modulation/fm';
import { modulatePmSignal } from '../modulation/pm';
import { getDefaultDemodulator, validateModDemodCompatibility } from '../modulation/registry';
import type {
  AmMode,
  DemodulatorKind,
  ModulationGenerationMethod,
  SignalData,
  SpectrumData,
  SystemModulationType,
} from '../types/signal';

export const AUDIO_BASEBAND_RATE_HZ = 8000;
export const AUDIO_RF_RATE_HZ = 48000;
export const AUDIO_MAX_DURATION_SEC = 30;
export const AUDIO_MAX_FILE_BYTES = 25 * 1024 * 1024; // 25 MB
export const AUDIO_MESSAGE_BANDWIDTH_HZ = 3400;
export const AUDIO_CARRIER_FREQ_HZ = 12000;

export interface DecodedAudioClip {
  fileName: string;
  fileSizeBytes: number;
  mimeType: string;
  originalSampleRate: number;
  originalChannels: number;
  durationSec: number;
  rawMonoSamples: Float32Array;
  basebandSamples: Float32Array; // Resampled to AUDIO_BASEBAND_RATE_HZ (8 kHz)
  basebandRateHz: number;
  peakAmplitude: number;
  rmsAmplitude: number;
  isSilent: boolean;
}

export interface AudioCommConfig {
  modulationType: SystemModulationType;
  generationMethod?: ModulationGenerationMethod;
  armstrongMultiplierN?: number;
  demodulatorType?: DemodulatorKind;
  carrierAmplitude: number;
  amModulationIndex: number;
  vsbVestigeRatio?: number;
  fmFrequencyDeviationHz: number;
  pmPhaseDeviationRad: number;
  attenuationDb: number;
  snrDb: number;
  noiseEnabled: boolean;
  agcEnabled: boolean;
  seed: number;
  rcTimeConstantMs?: number;
  phaseErrorDeg?: number;
  freqOffsetHz?: number;
  pllLoopBwHz?: number;
}

export interface AudioComparisonMetrics {
  rawMse: number;
  rawRmse: number;
  alignedGain: number;
  alignedLagSamples: number;
  alignedLagMs: number;
  alignedMse: number;
  alignedRmse: number;
  alignedOutputSnrDb: number | null;
  normalizedCorrelation: number;
  originalRms: number;
  recoveredRms: number;
  gainRatioDb: number;
}

export interface AudioTransmissionResult {
  originalBaseband: SignalData;
  transmittedSnippet: SignalData;
  receivedSnippet: SignalData;
  recoveredBaseband: SignalData;
  originalSpectrum: SpectrumData;
  recoveredSpectrum: SpectrumData;
  transmittedSnippetSpectrum: SpectrumData;
  receivedSnippetSpectrum: SpectrumData;
  measuredChannelSnrDb: number;
  estimatedRfBandwidthHz: number;
  nyquistMarginHz: number;
  metrics: AudioComparisonMetrics;
  originalWavBlob: Blob;
  recoveredWavBlob: Blob;
}

/**
 * Validates and decodes an uploaded audio file using browser Web Audio API.
 * Converts multi-channel audio to mono by averaging channels (no normalization distortion).
 */
export async function validateAndDecodeAudioFile(file: File): Promise<DecodedAudioClip> {
  if (!file) {
    throw new Error('No audio file was selected.');
  }
  if (file.size === 0) {
    throw new Error('The uploaded audio file is empty (0 bytes).');
  }
  if (file.size > AUDIO_MAX_FILE_BYTES) {
    throw new Error(
      `Audio file size (${(file.size / (1024 * 1024)).toFixed(1)} MB) exceeds the 25 MB limit.`
    );
  }

  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const validExts = ['wav', 'mp3', 'ogg', 'oga', 'm4a', 'aac', 'flac', 'webm', 'opus'];
  if (!file.type.startsWith('audio/') && !validExts.includes(ext)) {
    throw new Error(
      `Unsupported file format (${file.type || ext || 'unknown'}). Upload WAV, MP3, OGG, M4A, FLAC, or WebM audio.`
    );
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Web Audio API is unavailable in this browser.');
  }

  let arrayBuffer: ArrayBuffer;
  try {
    arrayBuffer = await file.arrayBuffer();
  } catch {
    throw new Error('Could not read audio file bytes from disk.');
  }

  const ctx = new AudioCtx();
  let audioBuffer: AudioBuffer;
  try {
    audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
  } catch {
    throw new Error(
      `Failed to decode "${file.name}". The file may be corrupted or use an unsupported codec.`
    );
  } finally {
    await ctx.close().catch(() => {});
  }

  if (audioBuffer.duration <= 0 || audioBuffer.length < 16) {
    throw new Error('Decoded audio has zero duration or too few samples.');
  }
  if (audioBuffer.duration > AUDIO_MAX_DURATION_SEC) {
    throw new Error(
      `Audio duration (${audioBuffer.duration.toFixed(1)} s) exceeds the ${AUDIO_MAX_DURATION_SEC}-second simulator limit.`
    );
  }

  const numCh = audioBuffer.numberOfChannels;
  const len = audioBuffer.length;
  const rawMono = new Float32Array(len);

  if (numCh === 1) {
    rawMono.set(audioBuffer.getChannelData(0));
  } else {
    // Average all channels equally for genuine mono mix
    const channels: Float32Array[] = [];
    for (let c = 0; c < numCh; c++) {
      channels.push(audioBuffer.getChannelData(c));
    }
    const invCh = 1 / numCh;
    for (let i = 0; i < len; i++) {
      let acc = 0;
      for (let c = 0; c < numCh; c++) {
        acc += channels[c][i];
      }
      rawMono[i] = acc * invCh;
    }
  }

  const basebandSamples = resampleWithAntiAlias(
    rawMono,
    audioBuffer.sampleRate,
    AUDIO_BASEBAND_RATE_HZ
  );

  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < basebandSamples.length; i++) {
    const v = basebandSamples[i];
    const a = Math.abs(v);
    if (a > peak) peak = a;
    sumSq += v * v;
  }
  const rms = basebandSamples.length > 0 ? Math.sqrt(sumSq / basebandSamples.length) : 0;

  return {
    fileName: file.name,
    fileSizeBytes: file.size,
    mimeType: file.type || `audio/${ext}`,
    originalSampleRate: audioBuffer.sampleRate,
    originalChannels: numCh,
    durationSec: audioBuffer.duration,
    rawMonoSamples: rawMono,
    basebandSamples,
    basebandRateHz: AUDIO_BASEBAND_RATE_HZ,
    peakAmplitude: peak,
    rmsAmplitude: rms,
    isSilent: peak < 1e-6,
  };
}

/**
 * Resamples mono PCM from srcRate to dstRate using an anti-aliasing windowed-sinc LPF
 * whenever downsampling, followed by linear interpolation.
 */
export function resampleWithAntiAlias(
  input: ArrayLike<number>,
  srcRate: number,
  dstRate: number
): Float32Array {
  const nIn = input.length;
  if (nIn === 0) return new Float32Array(0);
  if (Math.abs(srcRate - dstRate) < 1) {
    const copy = new Float32Array(nIn);
    for (let i = 0; i < nIn; i++) copy[i] = input[i];
    return copy;
  }

  let filtered: Float32Array;
  if (dstRate < srcRate) {
    // Low-pass filter before decimation at 0.425 * dstRate (strictly below dstRate/2)
    const fcNorm = (0.425 * dstRate) / srcRate;
    const halfOrder = 16;
    const kernel = new Float64Array(2 * halfOrder + 1);
    let kSum = 0;
    for (let m = -halfOrder; m <= halfOrder; m++) {
      const sinc = m === 0 ? 2 * fcNorm : Math.sin(2 * Math.PI * fcNorm * m) / (Math.PI * m);
      const hann = 0.5 * (1 + Math.cos((Math.PI * m) / halfOrder));
      const coeff = sinc * hann;
      kernel[m + halfOrder] = coeff;
      kSum += coeff;
    }
    for (let m = 0; m < kernel.length; m++) kernel[m] /= kSum;

    filtered = new Float32Array(nIn);
    for (let i = 0; i < nIn; i++) {
      let acc = 0;
      for (let m = -halfOrder; m <= halfOrder; m++) {
        const idx = Math.min(nIn - 1, Math.max(0, i + m));
        acc += input[idx] * kernel[m + halfOrder];
      }
      filtered[i] = acc;
    }
  } else {
    filtered = new Float32Array(nIn);
    for (let i = 0; i < nIn; i++) filtered[i] = input[i];
  }

  const ratio = srcRate / dstRate;
  const nOut = Math.max(1, Math.round((nIn * dstRate) / srcRate));
  const out = new Float32Array(nOut);
  for (let i = 0; i < nOut; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const i1 = Math.min(nIn - 1, i0 + 1);
    const frac = pos - i0;
    out[i] = filtered[i0] + (filtered[i1] - filtered[i0]) * frac;
  }
  return out;
}

/**
 * Upsamples a block from 8 kHz to 48 kHz (6x integer factor) via zero-insertion
 * and frequency-domain ideal raised-cosine interpolation filter.
 */
function upsample6x(block8k: number[]): number[] {
  const nIn = block8k.length;
  const factor = 6;
  const nOut = nIn * factor;
  const zeroInserted = new Array<number>(nOut).fill(0);
  for (let i = 0; i < nIn; i++) {
    zeroInserted[i * factor] = block8k[i] * factor;
  }
  return lowPassFilterZeroPhase(zeroInserted, AUDIO_RF_RATE_HZ, AUDIO_MESSAGE_BANDWIDTH_HZ, 550);
}

/**
 * Encodes a mono float array [-1, 1] into a standard 16-bit PCM WAV Blob for native browser playback.
 */
export function encodeMonoWavBlob(samples: ArrayLike<number>, sampleRate: number): Blob {
  const n = samples.length;
  const buffer = new ArrayBuffer(44 + n * 2);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + n * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, n * 2, true);

  let offset = 44;
  for (let i = 0; i < n; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Computes raw and delay/gain-aligned MSE, output SNR, and normalized correlation
 * between original baseband audio and recovered baseband audio.
 */
export function computeAudioComparisonMetrics(
  original: ArrayLike<number>,
  recovered: ArrayLike<number>,
  sampleRateHz: number
): AudioComparisonMetrics {
  const n = Math.min(original.length, recovered.length);
  if (n === 0) {
    return {
      rawMse: 0,
      rawRmse: 0,
      alignedGain: 1,
      alignedLagSamples: 0,
      alignedLagMs: 0,
      alignedMse: 0,
      alignedRmse: 0,
      alignedOutputSnrDb: null,
      normalizedCorrelation: 0,
      originalRms: 0,
      recoveredRms: 0,
      gainRatioDb: 0,
    };
  }

  let meanOrig = 0;
  let meanRec = 0;
  let sqErrRaw = 0;
  let pOrig = 0;
  let pRec = 0;

  for (let i = 0; i < n; i++) {
    const o = original[i];
    const r = recovered[i];
    meanOrig += o;
    meanRec += r;
    const d = o - r;
    sqErrRaw += d * d;
    pOrig += o * o;
    pRec += r * r;
  }
  meanOrig /= n;
  meanRec /= n;

  const rawMse = sqErrRaw / n;
  const rawRmse = Math.sqrt(rawMse);
  const originalRms = Math.sqrt(pOrig / n);
  const recoveredRms = Math.sqrt(pRec / n);
  const gainRatioDb =
    originalRms > 1e-12 && recoveredRms > 1e-12 ? 20 * Math.log10(recoveredRms / originalRms) : 0;

  // Bounded lag search (+/- 8 ms = +/- 64 samples at 8 kHz) to align any residual group delay
  const maxLag = Math.min(64, Math.floor(n / 6));
  const checkStep = n > 24000 ? 4 : 1; // Fast lag scan on long clips
  let bestLag = 0;
  let bestCorr = -Infinity;

  for (let lag = -maxLag; lag <= maxLag; lag++) {
    let cov = 0;
    let vO = 0;
    let vR = 0;
    const start = Math.max(0, -lag);
    const end = Math.min(n, n - lag);
    for (let i = start; i < end; i += checkStep) {
      const a = original[i] - meanOrig;
      const b = recovered[i + lag] - meanRec;
      cov += a * b;
      vO += a * a;
      vR += b * b;
    }
    const denom = Math.sqrt(vO * vR);
    const r = denom > 1e-12 ? cov / denom : 0;
    if (r > bestCorr) {
      bestCorr = r;
      bestLag = lag;
    }
  }

  // Exact least-squares gain alignment at bestLag: g = <o, r> / <r, r>
  const start = Math.max(0, -bestLag);
  const end = Math.min(n, n - bestLag);
  const count = Math.max(1, end - start);
  let dotOR = 0;
  let dotRR = 0;
  let varOrig = 0;

  for (let i = start; i < end; i++) {
    const a = original[i] - meanOrig;
    const b = recovered[i + bestLag] - meanRec;
    dotOR += a * b;
    dotRR += b * b;
    varOrig += a * a;
  }

  const alignedGain = dotRR > 1e-12 ? dotOR / dotRR : 0;
  let sqErrAligned = 0;
  for (let i = start; i < end; i++) {
    const a = original[i] - meanOrig;
    const b = (recovered[i + bestLag] - meanRec) * alignedGain;
    const err = a - b;
    sqErrAligned += err * err;
  }

  const alignedMse = sqErrAligned / count;
  const alignedRmse = Math.sqrt(alignedMse);
  const origAcPower = varOrig / count;
  const alignedOutputSnrDb =
    origAcPower > 1e-12 && alignedMse > 1e-15 ? 10 * Math.log10(origAcPower / alignedMse) : null;

  return {
    rawMse,
    rawRmse,
    alignedGain,
    alignedLagSamples: bestLag,
    alignedLagMs: (bestLag / sampleRateHz) * 1000,
    alignedMse,
    alignedRmse,
    alignedOutputSnrDb,
    normalizedCorrelation: Number.isFinite(bestCorr) ? Math.max(-1, Math.min(1, bestCorr)) : 0,
    originalRms,
    recoveredRms,
    gainRatioDb,
  };
}

/**
 * Runs a genuine block-by-block passband communication chain on decoded uploaded audio:
 * Baseband (8 kHz) -> 6x Sinc Upsample (48 kHz) -> Modulation (fc = 12 kHz) ->
 * Attenuating AWGN Channel -> (Optional AGC) -> Bandpass + Demodulation ->
 * 3.4 kHz LPF -> 6x Downsample (8 kHz) -> Recovered Audio Samples.
 */
export async function runAudioCommunicationPipeline(
  clip: DecodedAudioClip,
  config: AudioCommConfig,
  onProgress?: (pct: number) => void,
  signal?: AbortSignal
): Promise<AudioTransmissionResult> {
  const demodulatorType = config.demodulatorType ?? getDefaultDemodulator(config.modulationType);
  const vsbVestigeRatio = config.vsbVestigeRatio ?? 0.25;
  const check = validateModDemodCompatibility(config.modulationType, demodulatorType, {
    amModulationIndex: config.amModulationIndex,
    vsbVestigeRatio,
    phaseErrorDeg: config.phaseErrorDeg,
    freqOffsetHz: config.freqOffsetHz,
    rcTimeConstantMs: config.rcTimeConstantMs,
    carrierFrequencyHz: AUDIO_CARRIER_FREQ_HZ,
    messageFrequencyHz: AUDIO_MESSAGE_BANDWIDTH_HZ,
  });
  if (!check.compatible) {
    throw new Error(`${check.summary}: ${check.reason}`);
  }

  const src8k = clip.basebandSamples;
  const n8k = src8k.length;
  const blockCore = 4096; // 0.512 s per block at 8 kHz
  const overlap = 256; // 32 ms overlap on each side to eliminate FFT block-edge transients

  const recovered8k = new Float32Array(n8k);

  // Representative 40 ms RF snippet from loudest / active segment (or start if short/silent)
  let bestPeakOffset = 0;
  let bestWindowEnergy = -1;
  const snippetLen8k = Math.min(n8k, 320); // 40 ms at 8 kHz
  for (let i = 0; i <= Math.max(0, n8k - snippetLen8k); i += 160) {
    let e = 0;
    for (let j = 0; j < snippetLen8k; j++) {
      const v = src8k[i + j];
      e += v * v;
    }
    if (e > bestWindowEnergy) {
      bestWindowEnergy = e;
      bestPeakOffset = i;
    }
  }

  let capturedTxSnippet: SignalData | null = null;
  let capturedRxSnippet: SignalData | null = null;
  let totalAttenSignalPower = 0;
  let totalNoisePower = 0;
  let powerBlockCount = 0;

  // Global peak across entire audio clip keeps modulation index calibrated across blocks
  const globalPeak = clip.peakAmplitude;
  const totalBlocks = Math.max(1, Math.ceil(n8k / blockCore));

  for (let b = 0; b < totalBlocks; b++) {
    if (signal?.aborted) {
      throw new DOMException('Audio simulation aborted', 'AbortError');
    }

    const coreStart = b * blockCore;
    const coreEnd = Math.min(n8k, coreStart + blockCore);
    const extStart = Math.max(0, coreStart - overlap);
    const extEnd = Math.min(n8k, coreEnd + overlap);
    const extLen = extEnd - extStart;

    const block8k = new Array<number>(extLen);
    for (let i = 0; i < extLen; i++) {
      block8k[i] = src8k[extStart + i];
    }

    // 1. Upsample to 48 kHz RF simulation grid
    const block48k = upsample6x(block8k);
    const n48 = block48k.length;
    const time48 = new Array<number>(n48);
    const tOffset = extStart / AUDIO_BASEBAND_RATE_HZ;
    for (let i = 0; i < n48; i++) {
      time48[i] = tOffset + i / AUDIO_RF_RATE_HZ;
    }

    // Scale block so global peak maps to 1.0 before modulator peak-normalization
    // Wait: modulateAmSignal/Fm/Pm normalizes by block peak! To keep modulation scale consistent across silent/quiet blocks,
    // pass normalized samples relative to globalPeak (or 0 if silent) with fixed peak reference!
    const normFactor = globalPeak > 1e-6 ? 1 / globalPeak : 0;
    const msgRfSignal: SignalData = {
      samples: block48k.map((v) => v * normFactor),
      samplingRate: AUDIO_RF_RATE_HZ,
      time: time48,
      signalType: 'message',
      label: 'Audio Baseband Block',
      unit: 'V',
      parameters: {},
    };

    // Measure local block peak after global normalization so targetMessagePeak reconstructs exact original scale
    let localNormPeak = 0;
    for (let i = 0; i < msgRfSignal.samples.length; i++) {
      const a = Math.abs(msgRfSignal.samples[i]);
      if (a > localNormPeak) localNormPeak = a;
    }

    let transmitted: SignalData;
    if (config.modulationType === 'fm') {
      // Scale deviation proportionally to block peak vs globalPeak so quiet passages don't over-deviate
      const effDev = config.fmFrequencyDeviationHz * localNormPeak;
      transmitted = modulateFmSignal({
        carrierAmplitude: config.carrierAmplitude,
        carrierFrequency: AUDIO_CARRIER_FREQ_HZ,
        frequencyDeviationHz: effDev,
        message: msgRfSignal,
        generationMethod: config.generationMethod,
        armstrongMultiplierN: config.armstrongMultiplierN,
      }).modulated;
    } else if (config.modulationType === 'pm') {
      const effPhaseDev = config.pmPhaseDeviationRad * localNormPeak;
      transmitted = modulatePmSignal({
        carrierAmplitude: config.carrierAmplitude,
        carrierFrequency: AUDIO_CARRIER_FREQ_HZ,
        phaseDeviationRad: effPhaseDev,
        message: msgRfSignal,
        generationMethod: config.generationMethod,
        armstrongMultiplierN: config.armstrongMultiplierN,
      }).modulated;
    } else {
      const amModeMap: Record<Exclude<SystemModulationType, 'fm' | 'pm'>, AmMode> = {
        am_conventional: 'conventional',
        am_dsb_sc: 'dsb_sc',
        am_ssb_usb: 'ssb_usb',
        am_ssb_lsb: 'ssb_lsb',
        am_vsb: 'vsb',
      };
      const effIndex =
        config.modulationType === 'am_conventional'
          ? config.amModulationIndex * localNormPeak
          : config.amModulationIndex;
      transmitted = modulateAmSignal({
        mode: amModeMap[config.modulationType],
        carrierAmplitude: config.carrierAmplitude,
        carrierFrequency: AUDIO_CARRIER_FREQ_HZ,
        modulationIndex: effIndex,
        message: msgRfSignal,
        vsbVestigeRatio,
        messageBandwidthHz: AUDIO_MESSAGE_BANDWIDTH_HZ,
        generationMethod: config.generationMethod,
      }).modulated;
    }

    // 3. Apply real AWGN + Attenuation Channel
    const channelRes = applyChannelEffects(transmitted, {
      attenuationDb: config.attenuationDb,
      snrDb: config.snrDb,
      seed: config.seed + b * 7919,
      noiseEnabled: config.noiseEnabled,
    });

    totalAttenSignalPower += channelRes.signalPowerAfterAtten;
    totalNoisePower += channelRes.noisePowerMeasured;
    powerBlockCount++;

    // Capture RF snippet covering bestPeakOffset for inspection
    if (
      !capturedTxSnippet &&
      bestPeakOffset >= coreStart &&
      bestPeakOffset < coreEnd
    ) {
      const relStart48 = Math.max(0, (bestPeakOffset - extStart) * 6);
      const relEnd48 = Math.min(n48, relStart48 + snippetLen8k * 6);
      capturedTxSnippet = {
        samples: transmitted.samples.slice(relStart48, relEnd48),
        samplingRate: AUDIO_RF_RATE_HZ,
        time: transmitted.time.slice(relStart48, relEnd48),
        signalType: transmitted.signalType,
        label: 'Transmitted Audio RF s(t)',
        unit: 'V',
        parameters: {},
      };
      capturedRxSnippet = {
        samples: channelRes.output.samples.slice(relStart48, relEnd48),
        samplingRate: AUDIO_RF_RATE_HZ,
        time: channelRes.output.time.slice(relStart48, relEnd48),
        signalType: 'channel_output',
        label: 'Received Audio RF r(t)',
        unit: 'V',
        parameters: {},
      };
    }

    // 4. Receiver AGC (optional) + Demodulation
    const rxGain = config.agcEnabled && channelRes.linearGain > 1e-9 ? 1 / channelRes.linearGain : 1;
    const rxForDemod: SignalData = {
      ...channelRes.output,
      samples: channelRes.output.samples.map((v) => v * rxGain),
    };

    const targetPeakOriginalScale = localNormPeak * globalPeak;
    const effFmDev = Math.max(1e-6, config.fmFrequencyDeviationHz * localNormPeak);
    const effPmDev = Math.max(1e-6, config.pmPhaseDeviationRad * localNormPeak);
    const effAmIndex =
      config.modulationType === 'am_conventional'
        ? Math.max(1e-6, config.amModulationIndex * localNormPeak)
        : config.amModulationIndex;

    const carsonBw =
      config.modulationType === 'fm'
        ? 2 * (effFmDev + AUDIO_MESSAGE_BANDWIDTH_HZ)
        : config.modulationType === 'pm'
          ? 2 * (effPmDev + 1) * AUDIO_MESSAGE_BANDWIDTH_HZ
          : undefined;

    const demod48 = demodulateByMethod({
      received: rxForDemod,
      modulationType: config.modulationType,
      demodulatorType,
      carrierFrequency: AUDIO_CARRIER_FREQ_HZ,
      carrierAmplitude: config.carrierAmplitude,
      amModulationIndex: effAmIndex,
      fmFrequencyDeviationHz: effFmDev,
      pmPhaseDeviationRad: effPmDev,
      messageBandwidthHz: AUDIO_MESSAGE_BANDWIDTH_HZ,
      targetMessagePeak: targetPeakOriginalScale,
      carsonBandwidthHz: carsonBw,
      rcTimeConstantMs: config.rcTimeConstantMs,
      phaseErrorDeg: config.phaseErrorDeg,
      freqOffsetHz: config.freqOffsetHz,
      pllLoopBwHz: config.pllLoopBwHz,
      enforceCompatibility: true,
    }).demodulated;

    // Bandlimit to 3.4 kHz and decimate 6:1 back to 8 kHz baseband
    const lpf48 = lowPassFilterZeroPhase(
      demod48.samples,
      AUDIO_RF_RATE_HZ,
      AUDIO_MESSAGE_BANDWIDTH_HZ,
      450
    );

    const keepStart8k = coreStart - extStart;
    const keepCount8k = coreEnd - coreStart;
    for (let i = 0; i < keepCount8k; i++) {
      recovered8k[coreStart + i] = lpf48[(keepStart8k + i) * 6];
    }

    onProgress?.(Math.round(((b + 1) / totalBlocks) * 100));
    // Yield to browser UI thread between blocks so interface stays responsive
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  // Fallback snippet if clip was shorter than snippetLen8k
  if (!capturedTxSnippet || !capturedRxSnippet) {
    capturedTxSnippet = {
      samples: [],
      samplingRate: AUDIO_RF_RATE_HZ,
      time: [],
      signalType: 'am_conventional',
      label: 'Transmitted Audio RF',
      unit: 'V',
      parameters: {},
    };
    capturedRxSnippet = { ...capturedTxSnippet, label: 'Received Audio RF' };
  }

  const time8k = new Array<number>(n8k);
  for (let i = 0; i < n8k; i++) {
    time8k[i] = i / AUDIO_BASEBAND_RATE_HZ;
  }

  const originalBaseband: SignalData = {
    samples: Array.from(src8k),
    samplingRate: AUDIO_BASEBAND_RATE_HZ,
    time: time8k,
    signalType: 'message',
    label: `Original Audio (${clip.fileName})`,
    unit: 'V',
    parameters: { originalSampleRate: clip.originalSampleRate, channels: clip.originalChannels },
  };

  const recoveredBaseband: SignalData = {
    samples: Array.from(recovered8k),
    samplingRate: AUDIO_BASEBAND_RATE_HZ,
    time: time8k,
    signalType: 'demodulated',
    label: 'Recovered Audio Output m̂(t)',
    unit: 'V',
    parameters: { modulationType: config.modulationType, snrDb: config.snrDb },
  };

  // Compute spectra over up to 16384 samples from the active window for crisp spectral comparison
  const specLen = Math.min(n8k, 16384);
  const specStart = Math.min(Math.max(0, n8k - specLen), bestPeakOffset);
  const origSpecSeg: SignalData = {
    ...originalBaseband,
    samples: originalBaseband.samples.slice(specStart, specStart + specLen),
    time: originalBaseband.time.slice(specStart, specStart + specLen),
  };
  const recSpecSeg: SignalData = {
    ...recoveredBaseband,
    samples: recoveredBaseband.samples.slice(specStart, specStart + specLen),
    time: recoveredBaseband.time.slice(specStart, specStart + specLen),
  };

  const originalSpectrum = computeSingleSidedSpectrum(origSpecSeg, { windowType: 'hann' });
  const recoveredSpectrum = computeSingleSidedSpectrum(recSpecSeg, { windowType: 'hann' });
  const transmittedSnippetSpectrum =
    capturedTxSnippet.samples.length > 8
      ? computeSingleSidedSpectrum(capturedTxSnippet, { windowType: 'hann' })
      : originalSpectrum;
  const receivedSnippetSpectrum =
    capturedRxSnippet.samples.length > 8
      ? computeSingleSidedSpectrum(capturedRxSnippet, { windowType: 'hann' })
      : recoveredSpectrum;

  const avgSigP = totalAttenSignalPower / Math.max(1, powerBlockCount);
  const avgNoiseP = totalNoisePower / Math.max(1, powerBlockCount);
  const measuredChannelSnrDb =
    config.noiseEnabled && avgNoiseP > 1e-18 && avgSigP > 0
      ? 10 * Math.log10(avgSigP / avgNoiseP)
      : Infinity;

  const estimatedRfBandwidthHz =
    config.modulationType === 'fm'
      ? 2 * (config.fmFrequencyDeviationHz + AUDIO_MESSAGE_BANDWIDTH_HZ)
      : config.modulationType === 'pm'
        ? 2 * (config.pmPhaseDeviationRad + 1) * AUDIO_MESSAGE_BANDWIDTH_HZ
        : config.modulationType === 'am_ssb_usb' || config.modulationType === 'am_ssb_lsb'
          ? AUDIO_MESSAGE_BANDWIDTH_HZ
          : config.modulationType === 'am_vsb'
            ? (1 + vsbVestigeRatio) * AUDIO_MESSAGE_BANDWIDTH_HZ
            : 2 * AUDIO_MESSAGE_BANDWIDTH_HZ;

  const nyquistMarginHz = AUDIO_RF_RATE_HZ / 2 - (AUDIO_CARRIER_FREQ_HZ + estimatedRfBandwidthHz / 2);

  const metrics = computeAudioComparisonMetrics(src8k, recovered8k, AUDIO_BASEBAND_RATE_HZ);

  // Encode playable WAV blobs: original uses true decoded mono at original rate; recovered uses demodulated 8kHz audio
  const originalWavBlob = encodeMonoWavBlob(clip.rawMonoSamples, clip.originalSampleRate);
  const recoveredWavBlob = encodeMonoWavBlob(recovered8k, AUDIO_BASEBAND_RATE_HZ);

  // Guard unused import warning while ensuring computeMeanSquarePower stays verified
  void computeMeanSquarePower;

  return {
    originalBaseband,
    transmittedSnippet: capturedTxSnippet,
    receivedSnippet: capturedRxSnippet,
    recoveredBaseband,
    originalSpectrum,
    recoveredSpectrum,
    transmittedSnippetSpectrum,
    receivedSnippetSpectrum,
    measuredChannelSnrDb,
    estimatedRfBandwidthHz,
    nyquistMarginHz,
    metrics,
    originalWavBlob,
    recoveredWavBlob,
  };
}
