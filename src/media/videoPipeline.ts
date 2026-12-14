import { createSeededRng } from '../channel/channel';

export const VIDEO_MAX_DURATION_SEC = 30;
export const VIDEO_MAX_FILE_BYTES = 50 * 1024 * 1024; // 50 MB

export type VideoSourceCodec = 'dct_8x8' | 'pixel_pcm';
export type VideoDigitalMod = 'bpsk' | 'qpsk';

export interface VideoFrameRgba {
  index: number;
  timestampSec: number;
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

export interface DecodedVideoClip {
  fileName: string;
  fileSizeBytes: number;
  mimeType: string;
  originalWidth: number;
  originalHeight: number;
  processingWidth: number;
  processingHeight: number;
  durationSec: number;
  fps: number;
  hasAudioTrack: boolean | null; // null if browser metadata cannot conclusively confirm
  frames: VideoFrameRgba[];
}

export interface VideoCommConfig {
  codec: VideoSourceCodec;
  dctQuality: number; // 10..95 for 8x8 DCT quantization
  pcmBitDepth: number; // 2..8 bits per channel for Pixel PCM
  modulation: VideoDigitalMod;
  ebN0Db: number;
  noiseEnabled: boolean;
  packetLossPercent: number; // 0..30%
  seed: number;
}

export interface VideoFrameMetrics {
  frameIndex: number;
  timestampSec: number;
  mse: number;
  psnrDb: number; // capped at 60 dB when lossless
  ssim: number; // luminance SSIM in [-1, 1]
  bitErrors: number;
  totalBits: number;
  ber: number;
  packetsDropped: number;
  totalPackets: number;
}

export interface VideoTransmissionResult {
  reconstructedFrames: VideoFrameRgba[];
  frameMetrics: VideoFrameMetrics[];
  averageMse: number;
  averagePsnrDb: number;
  averageSsim: number;
  overallBer: number;
  totalBitErrors: number;
  totalBitsTransmitted: number;
  packetsDropped: number;
  totalPackets: number;
  sourceRateKbps: number;
  channelRateKbps: number;
}

// Standard JPEG luminance quantization matrix (scaled by quality factor)
const JPEG_LUMA_Q = [
  16, 11, 10, 16, 24, 40, 51, 61,
  12, 12, 14, 19, 26, 58, 60, 55,
  14, 13, 16, 24, 40, 57, 69, 56,
  14, 17, 22, 29, 51, 87, 80, 62,
  18, 22, 37, 56, 68, 109, 103, 77,
  24, 35, 55, 64, 81, 104, 113, 92,
  49, 64, 78, 87, 103, 121, 120, 101,
  72, 92, 95, 98, 112, 100, 103, 99,
];

// Precompute 8x8 separable DCT cosine matrix C[u][x] = alpha(u) * cos((2x+1)*u*pi/16)
const DCT_COS: number[][] = (() => {
  const mat: number[][] = [];
  for (let u = 0; u < 8; u++) {
    const row = new Array<number>(8);
    const alpha = u === 0 ? Math.SQRT1_2 * 0.5 : 0.5;
    for (let x = 0; x < 8; x++) {
      row[x] = alpha * Math.cos(((2 * x + 1) * u * Math.PI) / 16);
    }
    mat.push(row);
  }
  return mat;
})();

function forwardDct8x8(block: Float64Array, out: Float64Array): void {
  const tmp = new Float64Array(64);
  for (let y = 0; y < 8; y++) {
    const rowOff = y * 8;
    for (let v = 0; v < 8; v++) {
      let sum = 0;
      const cv = DCT_COS[v];
      for (let x = 0; x < 8; x++) {
        sum += block[rowOff + x] * cv[x];
      }
      tmp[rowOff + v] = sum;
    }
  }
  for (let u = 0; u < 8; u++) {
    const cu = DCT_COS[u];
    for (let v = 0; v < 8; v++) {
      let sum = 0;
      for (let y = 0; y < 8; y++) {
        sum += tmp[y * 8 + v] * cu[y];
      }
      out[u * 8 + v] = sum;
    }
  }
}

function inverseDct8x8(coeffs: Float64Array, out: Float64Array): void {
  const tmp = new Float64Array(64);
  for (let x = 0; x < 8; x++) {
    for (let u = 0; u < 8; u++) {
      let sum = 0;
      for (let v = 0; v < 8; v++) {
        sum += coeffs[u * 8 + v] * DCT_COS[v][x];
      }
      tmp[u * 8 + x] = sum;
    }
  }
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      let sum = 0;
      for (let u = 0; u < 8; u++) {
        sum += tmp[u * 8 + x] * DCT_COS[u][y];
      }
      out[y * 8 + x] = sum;
    }
  }
}

function clampByte(v: number): number {
  if (v <= 0) return 0;
  if (v >= 255) return 255;
  return Math.round(v);
}

/**
 * Computes Gaussian Box-Muller pair from RNG.
 */
function nextGaussian(rng: () => number): number {
  let u1 = rng();
  if (u1 < 1e-12) u1 = 1e-12;
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * Transmits an integer symbol/value across a BPSK or QPSK AWGN channel bit-by-bit.
 * Returns decoded unsigned integer and counts exact bit errors.
 * For BPSK: bit b in {0,1} -> s = 2b-1, noise sigma = 1/sqrt(2 * Eb/N0).
 * For QPSK: two bits per symbol (Gray I/Q), each orthogonal rail has same BER formula
 * sigma_rail = 1/sqrt(2 * Eb/N0) with unit Eb=1.
 */
function transmitBitsAwgn(
  value: number,
  numBits: number,
  noiseSigma: number,
  noiseEnabled: boolean,
  rng: () => number
): { decoded: number; errors: number } {
  let decoded = 0;
  let errors = 0;
  for (let b = 0; b < numBits; b++) {
    const txBit = (value >>> b) & 1;
    let rxBit = txBit;
    if (noiseEnabled) {
      const symbol = txBit === 1 ? 1 : -1;
      const rx = symbol + noiseSigma * nextGaussian(rng);
      rxBit = rx >= 0 ? 1 : 0;
    }
    if (rxBit !== txBit) errors++;
    if (rxBit === 1) decoded |= 1 << b;
  }
  return { decoded, errors };
}

/**
 * Computes genuine frame-level MSE, PSNR (dB), and luminance SSIM (8x8 window average)
 * between original RGBA frame and reconstructed RGBA frame.
 */
export function computeFrameQualityMetrics(
  orig: Uint8ClampedArray,
  rec: Uint8ClampedArray,
  width: number,
  height: number
): { mse: number; psnrDb: number; ssim: number } {
  const numPixels = width * height;
  if (numPixels === 0) return { mse: 0, psnrDb: 60, ssim: 1 };

  let sqErr = 0;
  const lumA = new Float64Array(numPixels);
  const lumB = new Float64Array(numPixels);

  for (let p = 0; p < numPixels; p++) {
    const idx = p * 4;
    const rA = orig[idx];
    const gA = orig[idx + 1];
    const bA = orig[idx + 2];
    const rB = rec[idx];
    const gB = rec[idx + 1];
    const bB = rec[idx + 2];

    const dr = rA - rB;
    const dg = gA - gB;
    const db = bA - bB;
    sqErr += dr * dr + dg * dg + db * db;

    lumA[p] = 0.299 * rA + 0.587 * gA + 0.114 * bA;
    lumB[p] = 0.299 * rB + 0.587 * gB + 0.114 * bB;
  }

  const mse = sqErr / (numPixels * 3);
  const psnrDb = mse > 1e-9 ? Math.min(60, 10 * Math.log10((255 * 255) / mse)) : 60;

  // Luminance SSIM over 8x8 blocks
  const c1 = (0.01 * 255) ** 2;
  const c2 = (0.03 * 255) ** 2;
  let ssimSum = 0;
  let blockCount = 0;

  for (let by = 0; by + 8 <= height; by += 8) {
    for (let bx = 0; bx + 8 <= width; bx += 8) {
      let meanA = 0;
      let meanB = 0;
      for (let dy = 0; dy < 8; dy++) {
        const row = (by + dy) * width + bx;
        for (let dx = 0; dx < 8; dx++) {
          meanA += lumA[row + dx];
          meanB += lumB[row + dx];
        }
      }
      meanA /= 64;
      meanB /= 64;

      let varA = 0;
      let varB = 0;
      let covAB = 0;
      for (let dy = 0; dy < 8; dy++) {
        const row = (by + dy) * width + bx;
        for (let dx = 0; dx < 8; dx++) {
          const da = lumA[row + dx] - meanA;
          const db = lumB[row + dx] - meanB;
          varA += da * da;
          varB += db * db;
          covAB += da * db;
        }
      }
      varA /= 63;
      varB /= 63;
      covAB /= 63;

      const num = (2 * meanA * meanB + c1) * (2 * covAB + c2);
      const den = (meanA * meanA + meanB * meanB + c1) * (varA + varB + c2);
      ssimSum += den > 1e-12 ? num / den : 1;
      blockCount++;
    }
  }

  const ssim = blockCount > 0 ? ssimSum / blockCount : 1;
  return { mse, psnrDb, ssim };
}

/**
 * Generates a realistic synthetic moving test video clip (rotating colorbar + moving geometric wave target)
 * so instructors/students can test digital video transmission immediately without needing an external file.
 */
export function generateSyntheticTestVideoClip(
  width = 96,
  height = 72,
  fps = 8,
  durationSec = 3.0
): DecodedVideoClip {
  const numFrames = Math.max(8, Math.round(fps * durationSec));
  const frames: VideoFrameRgba[] = [];

  for (let f = 0; f < numFrames; f++) {
    const t = f / fps;
    const rgba = new Uint8ClampedArray(width * height * 4);
    const cx = width * (0.5 + 0.28 * Math.cos(2 * Math.PI * 0.45 * t));
    const cy = height * (0.5 + 0.25 * Math.sin(2 * Math.PI * 0.65 * t));
    const radius = Math.min(width, height) * 0.2;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        // Background SMPTE-inspired color bars + moving diagonal sine texture
        const bar = Math.floor((x / width) * 6);
        const barColors: [number, number, number][] = [
          [210, 210, 210],
          [215, 195, 45],
          [40, 195, 205],
          [55, 185, 70],
          [190, 65, 175],
          [35, 85, 195],
        ];
        let [r, g, b] = barColors[bar % 6];
        const wave = 18 * Math.sin(0.22 * x + 0.16 * y - t * 6);
        r = clampByte(r + wave);
        g = clampByte(g + wave);
        b = clampByte(b + wave);

        // Moving target circle
        const dist = Math.hypot(x - cx, y - cy);
        if (dist < radius) {
          r = 225;
          g = 55;
          b = 45;
        } else if (dist < radius + 3) {
          r = 250;
          g = 250;
          b = 250;
        }

        rgba[idx] = r;
        rgba[idx + 1] = g;
        rgba[idx + 2] = b;
        rgba[idx + 3] = 255;
      }
    }
    frames.push({ index: f, timestampSec: t, width, height, rgba });
  }

  return {
    fileName: 'synthetic_motion_pattern.raw',
    fileSizeBytes: numFrames * width * height * 4,
    mimeType: 'video/synthetic',
    originalWidth: width,
    originalHeight: height,
    processingWidth: width,
    processingHeight: height,
    durationSec,
    fps,
    hasAudioTrack: false,
    frames,
  };
}

/**
 * Validates and extracts downsampled frames asynchronously from an uploaded browser video file
 * (up to 30 seconds, <= 50 MB). Never blocks the UI thread.
 */
export async function validateAndExtractVideoFrames(
  file: File,
  options: {
    targetWidth?: number;
    targetHeight?: number;
    targetFps?: number;
    onProgress?: (pct: number) => void;
    signal?: AbortSignal;
  } = {}
): Promise<{ clip: DecodedVideoClip; previewObjectUrl: string }> {
  if (!file) {
    throw new Error('No video file selected.');
  }
  if (file.size === 0) {
    throw new Error('Uploaded video file is empty (0 bytes).');
  }
  if (file.size > VIDEO_MAX_FILE_BYTES) {
    throw new Error(
      `Video file size (${(file.size / (1024 * 1024)).toFixed(1)} MB) exceeds the 50 MB limit.`
    );
  }

  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const validExts = ['mp4', 'webm', 'ogg', 'ogv', 'mov', 'm4v'];
  if (!file.type.startsWith('video/') && !validExts.includes(ext)) {
    throw new Error(
      `Unsupported video format (${file.type || ext || 'unknown'}). Upload MP4, WebM, OGG, or MOV.`
    );
  }

  const targetWidth = options.targetWidth ?? 96;
  const targetHeight = options.targetHeight ?? 72;
  const targetFps = options.targetFps ?? 6;

  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;
  video.src = objectUrl;

  try {
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        video.onloadedmetadata = null;
        video.onerror = null;
      };
      video.onloadedmetadata = () => {
        cleanup();
        resolve();
      };
      video.onerror = () => {
        cleanup();
        reject(new Error(`Unable to decode "${file.name}". Codec may not be supported by this browser.`));
      };
    });

    const durationSec = video.duration;
    if (!Number.isFinite(durationSec) || durationSec <= 0) {
      throw new Error('Video duration could not be determined or is zero.');
    }
    if (durationSec > VIDEO_MAX_DURATION_SEC) {
      throw new Error(
        `Video duration (${durationSec.toFixed(1)} s) exceeds the ${VIDEO_MAX_DURATION_SEC}-second limit.`
      );
    }

    const origW = video.videoWidth || targetWidth;
    const origH = video.videoHeight || targetHeight;
    // Align processing dimensions to multiples of 8 for exact 8x8 DCT blocking
    const procW = Math.max(16, Math.round(targetWidth / 8) * 8);
    const procH = Math.max(16, Math.round(targetHeight / 8) * 8);

    const canvas = document.createElement('canvas');
    canvas.width = procW;
    canvas.height = procH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('2D Canvas context is unavailable for frame extraction.');
    }

    // Cap extracted frame count to keep memory & CPU lightweight on limited-RAM machines
    const rawCount = Math.max(2, Math.floor(durationSec * targetFps));
    const frameCount = Math.min(rawCount, 120);
    const effectiveFps = frameCount / durationSec;
    const frames: VideoFrameRgba[] = [];

    for (let i = 0; i < frameCount; i++) {
      if (options.signal?.aborted) {
        throw new DOMException('Video frame extraction aborted', 'AbortError');
      }
      const targetTime = Math.min(durationSec - 0.01, (i + 0.01) / effectiveFps);
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const timer = window.setTimeout(() => {
          if (!settled) {
            settled = true;
            video.onseeked = null;
            resolve();
          }
        }, 1200);
        video.onseeked = () => {
          if (!settled) {
            settled = true;
            window.clearTimeout(timer);
            video.onseeked = null;
            resolve();
          }
        };
        video.onerror = () => {
          if (!settled) {
            settled = true;
            window.clearTimeout(timer);
            reject(new Error('Error while seeking video frames.'));
          }
        };
        video.currentTime = Math.max(0, targetTime);
      });

      ctx.drawImage(video, 0, 0, procW, procH);
      const imageData = ctx.getImageData(0, 0, procW, procH);
      frames.push({
        index: i,
        timestampSec: targetTime,
        width: procW,
        height: procH,
        rgba: new Uint8ClampedArray(imageData.data),
      });

      options.onProgress?.(Math.round(((i + 1) / frameCount) * 100));
      await new Promise((r) => setTimeout(r, 0));
    }

    const vidAny = video as unknown as {
      mozHasAudio?: boolean;
      webkitAudioDecodedByteCount?: number;
      audioTracks?: { length: number };
    };
    let hasAudioTrack: boolean | null = null;
    if (typeof vidAny.mozHasAudio === 'boolean') {
      hasAudioTrack = vidAny.mozHasAudio;
    } else if (vidAny.audioTracks && typeof vidAny.audioTracks.length === 'number') {
      hasAudioTrack = vidAny.audioTracks.length > 0;
    } else if (typeof vidAny.webkitAudioDecodedByteCount === 'number') {
      hasAudioTrack = vidAny.webkitAudioDecodedByteCount > 0 ? true : null;
    }

    return {
      clip: {
        fileName: file.name,
        fileSizeBytes: file.size,
        mimeType: file.type || `video/${ext}`,
        originalWidth: origW,
        originalHeight: origH,
        processingWidth: procW,
        processingHeight: procH,
        durationSec,
        fps: effectiveFps,
        hasAudioTrack,
        frames,
      },
      previewObjectUrl: objectUrl,
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

/**
 * Runs a genuine simplified digital video communication pipeline frame-by-frame:
 *   Frames -> Source Coder (8x8 DCT Quantization OR Pixel PCM) -> Packetization ->
 *   BPSK / QPSK over AWGN Channel + Packet Drops -> Channel Decoder + Concealment ->
 *   Reconstructed Frames + MSE / PSNR / SSIM / BER Metrics.
 */
export async function runVideoCommunicationPipeline(
  clip: DecodedVideoClip,
  config: VideoCommConfig,
  onProgress?: (pct: number) => void,
  signal?: AbortSignal
): Promise<VideoTransmissionResult> {
  const rng = createSeededRng(config.seed);
  const ebN0Linear = Math.pow(10, config.ebN0Db / 10);
  // BPSK / Gray-QPSK per-rail noise standard deviation for unit bit energy Eb = 1
  const noiseSigma = 1 / Math.sqrt(2 * Math.max(1e-6, ebN0Linear));
  const dropProb = Math.max(0, Math.min(1, config.packetLossPercent / 100));

  const reconstructedFrames: VideoFrameRgba[] = [];
  const frameMetrics: VideoFrameMetrics[] = [];

  let prevReconstructedRgba: Uint8ClampedArray | null = null;
  let totalBitErrors = 0;
  let totalBitsTransmitted = 0;
  let totalPacketsDropped = 0;
  let totalPackets = 0;
  let sumMse = 0;
  let sumPsnr = 0;
  let sumSsim = 0;

  // Compute quantization table for 8x8 DCT
  const qScale =
    config.dctQuality < 50
      ? 5000 / Math.max(5, config.dctQuality)
      : 200 - 2 * Math.min(99, config.dctQuality);
  const qTable = JPEG_LUMA_Q.map((q) => Math.max(1, Math.min(255, Math.floor((q * qScale + 50) / 100))));

  const srcBlock = new Float64Array(64);
  const dctBlock = new Float64Array(64);
  const recBlock = new Float64Array(64);

  for (let fIdx = 0; fIdx < clip.frames.length; fIdx++) {
    if (signal?.aborted) {
      throw new DOMException('Video transmission aborted', 'AbortError');
    }

    const frame = clip.frames[fIdx];
    const { width, height, rgba } = frame;
    const outRgba = new Uint8ClampedArray(rgba.length);
    for (let i = 3; i < outRgba.length; i += 4) outRgba[i] = 255;

    let frameBitErrors = 0;
    let frameBits = 0;
    let frameDropped = 0;
    let framePackets = 0;

    if (config.codec === 'pixel_pcm') {
      const bits = Math.max(2, Math.min(8, Math.round(config.pcmBitDepth)));
      const levels = (1 << bits) - 1;
      const packetRowStep = 8; // 8 scanlines per transport packet

      for (let py = 0; py < height; py += packetRowStep) {
        const yEnd = Math.min(height, py + packetRowStep);
        const packetLost = dropProb > 0 && rng() < dropProb;
        framePackets++;
        if (packetLost) {
          frameDropped++;
          for (let y = py; y < yEnd; y++) {
            for (let x = 0; x < width; x++) {
              const p = (y * width + x) * 4;
              // Packet loss concealment: freeze previous frame slice, or mid-gray if first frame
              if (prevReconstructedRgba) {
                outRgba[p] = prevReconstructedRgba[p];
                outRgba[p + 1] = prevReconstructedRgba[p + 1];
                outRgba[p + 2] = prevReconstructedRgba[p + 2];
              } else {
                outRgba[p] = 110;
                outRgba[p + 1] = 110;
                outRgba[p + 2] = 110;
              }
            }
          }
          frameBits += (yEnd - py) * width * 3 * bits;
          continue;
        }

        for (let y = py; y < yEnd; y++) {
          for (let x = 0; x < width; x++) {
            const p = (y * width + x) * 4;
            for (let ch = 0; ch < 3; ch++) {
              const qVal = Math.round((rgba[p + ch] / 255) * levels);
              const { decoded, errors } = transmitBitsAwgn(
                qVal,
                bits,
                noiseSigma,
                config.noiseEnabled,
                rng
              );
              frameBitErrors += errors;
              frameBits += bits;
              outRgba[p + ch] = clampByte((decoded / levels) * 255);
            }
          }
        }
      }
    } else {
      // 8x8 Block DCT Source Coder on YCbCr planes
      const numPx = width * height;
      const yPlane = new Float64Array(numPx);
      const cbPlane = new Float64Array(numPx);
      const crPlane = new Float64Array(numPx);

      for (let p = 0; p < numPx; p++) {
        const idx = p * 4;
        const r = rgba[idx];
        const g = rgba[idx + 1];
        const b = rgba[idx + 2];
        yPlane[p] = 0.299 * r + 0.587 * g + 0.114 * b - 128;
        cbPlane[p] = -0.168736 * r - 0.331264 * g + 0.5 * b;
        crPlane[p] = 0.5 * r - 0.418688 * g - 0.081312 * b;
      }

      const recY = new Float64Array(numPx);
      const recCb = new Float64Array(numPx);
      const recCr = new Float64Array(numPx);

      // Process each 8x8 macroblock row as a transport slice/packet
      for (let by = 0; by < height; by += 8) {
        const packetLost = dropProb > 0 && rng() < dropProb;
        framePackets++;

        const blockCols = Math.ceil(width / 8);
        if (packetLost) {
          frameDropped++;
          // Approximate encoded bits of dropped macroblock row for accurate throughput reporting
          frameBits += blockCols * 96;
          for (let y = by; y < Math.min(height, by + 8); y++) {
            for (let x = 0; x < width; x++) {
              const p = (y * width + x) * 4;
              if (prevReconstructedRgba) {
                outRgba[p] = prevReconstructedRgba[p];
                outRgba[p + 1] = prevReconstructedRgba[p + 1];
                outRgba[p + 2] = prevReconstructedRgba[p + 2];
              } else {
                outRgba[p] = 110;
                outRgba[p + 1] = 110;
                outRgba[p + 2] = 110;
              }
            }
          }
          continue;
        }

        for (let bx = 0; bx < width; bx += 8) {
          // Helper to encode & transmit one 8x8 plane block (keep top-left 15 zig-zag / low-freq coefficients;
          // chroma transmits DC + 5 low-freq coefficients)
          const processPlaneBlock = (
            inPlane: Float64Array,
            outPlane: Float64Array,
            maxUVSum: number,
            qMult: number
          ) => {
            for (let dy = 0; dy < 8; dy++) {
              const sy = Math.min(height - 1, by + dy);
              for (let dx = 0; dx < 8; dx++) {
                const sx = Math.min(width - 1, bx + dx);
                srcBlock[dy * 8 + dx] = inPlane[sy * width + sx];
              }
            }

            forwardDct8x8(srcBlock, dctBlock);

            for (let u = 0; u < 8; u++) {
              for (let v = 0; v < 8; v++) {
                const k = u * 8 + v;
                if (u + v > maxUVSum) {
                  dctBlock[k] = 0;
                  continue;
                }
                const step = qTable[k] * qMult;
                const qCoeff = Math.round(dctBlock[k] / step);
                if (u === 0 && v === 0) {
                  // 10-bit signed DC coefficient [-511, 511] -> 10 bits offset-binary
                  const clamped = Math.max(-511, Math.min(511, qCoeff));
                  const encoded = clamped + 511;
                  const { decoded, errors } = transmitBitsAwgn(
                    encoded,
                    10,
                    noiseSigma,
                    config.noiseEnabled,
                    rng
                  );
                  frameBitErrors += errors;
                  frameBits += 10;
                  dctBlock[k] = (decoded - 511) * step;
                } else if (qCoeff !== 0) {
                  // Transmit 9-bit signed AC coefficient + 4-bit position header when non-zero
                  const clamped = Math.max(-255, Math.min(255, qCoeff));
                  const encoded = clamped + 255;
                  const { decoded, errors } = transmitBitsAwgn(
                    encoded,
                    9,
                    noiseSigma,
                    config.noiseEnabled,
                    rng
                  );
                  frameBitErrors += errors;
                  frameBits += 13; // 9-bit level + 4-bit run/index overhead
                  dctBlock[k] = (decoded - 255) * step;
                } else {
                  // Zero AC run-length bit flag
                  const { decoded, errors } = transmitBitsAwgn(
                    0,
                    1,
                    noiseSigma,
                    config.noiseEnabled,
                    rng
                  );
                  frameBitErrors += errors;
                  frameBits += 1;
                  dctBlock[k] = decoded === 1 ? step * 0.5 : 0;
                }
              }
            }

            inverseDct8x8(dctBlock, recBlock);
            for (let dy = 0; dy < 8; dy++) {
              const sy = by + dy;
              if (sy >= height) continue;
              for (let dx = 0; dx < 8; dx++) {
                const sx = bx + dx;
                if (sx >= width) continue;
                outPlane[sy * width + sx] = recBlock[dy * 8 + dx];
              }
            }
          };

          processPlaneBlock(yPlane, recY, 8, 1.0);
          processPlaneBlock(cbPlane, recCb, 5, 1.3);
          processPlaneBlock(crPlane, recCr, 5, 1.3);
        }

        // Convert non-lost macroblock row back from YCbCr to RGB
        for (let y = by; y < Math.min(height, by + 8); y++) {
          for (let x = 0; x < width; x++) {
            const p = y * width + x;
            const yVal = recY[p] + 128;
            const cb = recCb[p];
            const cr = recCr[p];
            const r = yVal + 1.402 * cr;
            const g = yVal - 0.344136 * cb - 0.714136 * cr;
            const b = yVal + 1.772 * cb;
            const outIdx = p * 4;
            outRgba[outIdx] = clampByte(r);
            outRgba[outIdx + 1] = clampByte(g);
            outRgba[outIdx + 2] = clampByte(b);
          }
        }
      }
    }

    const qm = computeFrameQualityMetrics(rgba, outRgba, width, height);
    const ber = frameBits > 0 ? frameBitErrors / frameBits : 0;

    reconstructedFrames.push({
      index: frame.index,
      timestampSec: frame.timestampSec,
      width,
      height,
      rgba: outRgba,
    });
    prevReconstructedRgba = outRgba;

    frameMetrics.push({
      frameIndex: frame.index,
      timestampSec: frame.timestampSec,
      mse: qm.mse,
      psnrDb: qm.psnrDb,
      ssim: qm.ssim,
      bitErrors: frameBitErrors,
      totalBits: frameBits,
      ber,
      packetsDropped: frameDropped,
      totalPackets: framePackets,
    });

    totalBitErrors += frameBitErrors;
    totalBitsTransmitted += frameBits;
    totalPacketsDropped += frameDropped;
    totalPackets += framePackets;
    sumMse += qm.mse;
    sumPsnr += qm.psnrDb;
    sumSsim += qm.ssim;

    onProgress?.(Math.round(((fIdx + 1) / clip.frames.length) * 100));
    if (fIdx % 2 === 1) {
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  const nFrames = Math.max(1, clip.frames.length);
  const rawPixelBitsPerSec =
    (clip.processingWidth * clip.processingHeight * 24 * clip.fps) / 1000;
  const channelRateKbps =
    clip.durationSec > 0 ? totalBitsTransmitted / clip.durationSec / 1000 : 0;

  return {
    reconstructedFrames,
    frameMetrics,
    averageMse: sumMse / nFrames,
    averagePsnrDb: sumPsnr / nFrames,
    averageSsim: sumSsim / nFrames,
    overallBer: totalBitsTransmitted > 0 ? totalBitErrors / totalBitsTransmitted : 0,
    totalBitErrors,
    totalBitsTransmitted,
    packetsDropped: totalPacketsDropped,
    totalPackets,
    sourceRateKbps: rawPixelBitsPerSec,
    channelRateKbps,
  };
}
