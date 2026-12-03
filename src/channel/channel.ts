import type { ChannelResult, SignalData } from '../types/signal';

/**
 * Deterministic 32-bit PRNG (Mulberry32) for reproducible AWGN noise experiments.
 */
export function createSeededRng(seed: number): () => number {
  let state = (Math.floor(seed) >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates zero-mean unit-variance Gaussian random samples using the Box-Muller transform.
 */
export function generateStandardNormalSamples(length: number, seed: number): number[] {
  const rng = createSeededRng(seed);
  const out = new Array<number>(length);

  for (let i = 0; i < length; i += 2) {
    let u1 = rng();
    if (u1 < 1e-12) u1 = 1e-12;
    const u2 = rng();
    const mag = Math.sqrt(-2.0 * Math.log(u1));
    const angle = 2.0 * Math.PI * u2;
    out[i] = mag * Math.cos(angle);
    if (i + 1 < length) {
      out[i + 1] = mag * Math.sin(angle);
    }
  }
  return out;
}

export function computeMeanSquarePower(samples: number[]): number {
  if (samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    sumSq += samples[i] * samples[i];
  }
  return sumSq / samples.length;
}

export interface ChannelOptions {
  attenuationDb: number; // >= 0 dB (loss applied as -attenuationDb)
  snrDb: number; // Requested SNR in dB
  seed: number;
  noiseEnabled?: boolean;
}

/**
 * Passes a SignalData through an attenuating AWGN communication channel.
 * - Linear gain: G = 10^(-attenuationDb / 20)
 * - Noise variance: Pn = Ps / 10^(snrDb / 10) where Ps is mean-square power of attenuated signal.
 * - Reports both requested SNR and empirical finite-sample measured SNR.
 */
export function applyChannelEffects(input: SignalData, options: ChannelOptions): ChannelResult {
  const { attenuationDb, snrDb, seed, noiseEnabled = true } = options;
  if (!Number.isFinite(attenuationDb) || attenuationDb < 0) {
    throw new Error(`Attenuation must be >= 0 dB. Received: ${attenuationDb}`);
  }
  if (!Number.isFinite(snrDb)) {
    throw new Error(`SNR must be a finite number in dB. Received: ${snrDb}`);
  }

  const n = input.samples.length;
  const gainDb = -attenuationDb;
  const linearGain = Math.pow(10, gainDb / 20);

  const attenSamples = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    attenSamples[i] = input.samples[i] * linearGain;
  }

  const signalPowerBeforeAtten = computeMeanSquarePower(input.samples);
  const signalPowerAfterAtten = computeMeanSquarePower(attenSamples);

  const noiseSamples = new Array<number>(n).fill(0);
  const outputSamples = new Array<number>(n);

  if (noiseEnabled && signalPowerAfterAtten > 0) {
    const targetNoisePower = signalPowerAfterAtten / Math.pow(10, snrDb / 10);
    const sigma = Math.sqrt(targetNoisePower);
    const z = generateStandardNormalSamples(n, seed);
    for (let i = 0; i < n; i++) {
      noiseSamples[i] = sigma * z[i];
      outputSamples[i] = attenSamples[i] + noiseSamples[i];
    }
  } else {
    for (let i = 0; i < n; i++) {
      outputSamples[i] = attenSamples[i];
    }
  }

  const noisePowerMeasured = computeMeanSquarePower(noiseSamples);
  const measuredSnrDb =
    noiseEnabled && noisePowerMeasured > 1e-18 && signalPowerAfterAtten > 0
      ? 10 * Math.log10(signalPowerAfterAtten / noisePowerMeasured)
      : Infinity;

  return {
    input,
    attenuated: {
      ...input,
      samples: attenSamples,
      signalType: 'channel_attenuated',
      label: `Attenuated Signal (-${attenuationDb.toFixed(1)} dB)`,
      parameters: { ...input.parameters, attenuationDb, linearGain },
    },
    noise: {
      ...input,
      samples: noiseSamples,
      signalType: 'channel_noise',
      label: 'AWGN Noise Component',
      parameters: { snrDb, seed },
    },
    output: {
      ...input,
      samples: outputSamples,
      signalType: 'channel_output',
      label: 'Channel Output r(t)',
      parameters: { attenuationDb, snrDb, measuredSnrDb, seed, noiseEnabled },
    },
    attenuationDb,
    linearGain,
    requestedSnrDb: snrDb,
    measuredSnrDb,
    signalPowerBeforeAtten,
    signalPowerAfterAtten,
    noisePowerMeasured,
    seed,
    noiseEnabled,
  };
}
