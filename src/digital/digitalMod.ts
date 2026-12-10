import { createSeededRng, generateStandardNormalSamples } from '../channel/channel';
import type { ConstellationPoint } from '../components/ConstellationPlot';
import { computeSingleSidedSpectrum } from '../dsp/fft';
import type { SignalData, SpectrumData } from '../types/signal';

export type DigitalModScheme = 'bask' | 'bfsk' | 'bpsk' | 'qpsk' | 'qam16';

export interface DigitalModParams {
  scheme: DigitalModScheme;
  bitStream: number[]; // Visible frame bits (e.g., 16-32 bits) for waveform visualization
  berBurstLengthBits: number; // Statistical burst length (e.g., 1024 bits) for real BER measurement
  bitRateBps: number; // Rb
  carrierFreqHz: number; // fc
  ebN0Db: number; // Eb/N0 in dB
  noiseEnabled: boolean;
  seed: number;
}

export interface DigitalBerSweepPoint {
  ebN0Db: number;
  theoreticalBer: number;
  measuredBer: number;
  bitErrors: number;
  totalBits: number;
}

export interface DigitalModResult {
  scheme: DigitalModScheme;
  bitsPerSymbol: number;
  constellationOrderM: number;
  bitRateBps: number;
  symbolRateBaud: number;
  symbolDurationMs: number;
  frameInputBits: number[];
  frameRecoveredBits: number[];
  frameBitErrors: number;
  nrzWaveform: SignalData;
  cleanPassband: SignalData;
  noisyPassband: SignalData;
  passbandSpectrum: SpectrumData;
  idealConstellation: ConstellationPoint[];
  receivedConstellation: ConstellationPoint[];
  decisionThresholds: number[];
  measuredBer: number;
  theoreticalBer: number;
  measuredSer: number;
  totalBurstBits: number;
  burstBitErrors: number;
  totalBurstSymbols: number;
  burstSymbolErrors: number;
  channelSnrPassbandDb: number;
}

/**
 * Complementary error function erfc(x) using Abramowitz & Stegun 7.1.26 (error < 1.5e-7).
 */
export function erfcApprox(x: number): number {
  if (x < 0) return 2 - erfcApprox(-x);
  const t = 1 / (1 + 0.3275911 * x);
  const poly =
    t *
    (0.254829592 +
      t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  return poly * Math.exp(-x * x);
}

export function qFunc(x: number): number {
  return 0.5 * erfcApprox(x / Math.SQRT2);
}

export function parseBitString(raw: string): { bits: number[]; valid: boolean } {
  const cleaned = raw.replace(/\s+/g, '');
  if (cleaned.length === 0) return { bits: [1, 0, 1, 1, 0, 0, 1, 0], valid: false };
  for (let i = 0; i < cleaned.length; i++) {
    if (cleaned[i] !== '0' && cleaned[i] !== '1') {
      return { bits: [], valid: false };
    }
  }
  return { bits: Array.from(cleaned).map((c) => (c === '1' ? 1 : 0)), valid: true };
}

export function generatePrbsBits(length: number, seed: number): number[] {
  const rng = createSeededRng(seed);
  const out = new Array<number>(length);
  for (let i = 0; i < length; i++) {
    out[i] = rng() >= 0.5 ? 1 : 0;
  }
  return out;
}

export function getSchemeMetadata(scheme: DigitalModScheme): {
  label: string;
  bitsPerSymbol: number;
  orderM: number;
} {
  switch (scheme) {
    case 'bask':
      return { label: 'BASK (OOK)', bitsPerSymbol: 1, orderM: 2 };
    case 'bfsk':
      return { label: 'BFSK (Coherent Orthogonal)', bitsPerSymbol: 1, orderM: 2 };
    case 'bpsk':
      return { label: 'BPSK (Antipodal)', bitsPerSymbol: 1, orderM: 2 };
    case 'qpsk':
      return { label: 'QPSK (Gray-Coded)', bitsPerSymbol: 2, orderM: 4 };
    case 'qam16':
      return { label: '16-QAM (Gray-Coded Square)', bitsPerSymbol: 4, orderM: 16 };
  }
}

export function computeTheoreticalBer(scheme: DigitalModScheme, ebN0Db: number): number {
  const gammaB = Math.pow(10, ebN0Db / 10);
  switch (scheme) {
    case 'bask':
    case 'bfsk':
      return qFunc(Math.sqrt(gammaB));
    case 'bpsk':
    case 'qpsk':
      return qFunc(Math.sqrt(2 * gammaB));
    case 'qam16':
      // Square 16-QAM Gray-coded: Pb approx (3/4)*Q(sqrt(4/5 * Eb/N0))
      return 0.75 * qFunc(Math.sqrt(0.8 * gammaB));
  }
}

interface SymbolMapEntry {
  i: number;
  q: number;
  bits: number[];
  label: string;
}

const QAM16_AXIS_LEVELS = [-3, -1, 1, 3];
const QAM16_GRAY_2BIT: [number, number][] = [
  [0, 0], // -3
  [0, 1], // -1
  [1, 1], // +1
  [1, 0], // +3
];

export function getConstellationTable(scheme: DigitalModScheme): {
  entries: SymbolMapEntry[];
  thresholds: number[];
} {
  if (scheme === 'bask') {
    // OOK normalized so E[I^2] = 0.5*(0^2 + (sqrt(2))^2) = 1
    return {
      entries: [
        { i: 0, q: 0, bits: [0], label: '0' },
        { i: Math.SQRT2, q: 0, bits: [1], label: '1' },
      ],
      thresholds: [Math.SQRT1_2],
    };
  }
  if (scheme === 'bfsk') {
    // Basis (phi_0, phi_1): symbol 0 -> (1, 0), symbol 1 -> (0, 1) in FSK correlator space
    return {
      entries: [
        { i: 1, q: 0, bits: [0], label: '0 (f0)' },
        { i: 0, q: 1, bits: [1], label: '1 (f1)' },
      ],
      thresholds: [],
    };
  }
  if (scheme === 'bpsk') {
    return {
      entries: [
        { i: -1, q: 0, bits: [0], label: '0' },
        { i: 1, q: 0, bits: [1], label: '1' },
      ],
      thresholds: [0],
    };
  }
  if (scheme === 'qpsk') {
    const s = Math.SQRT1_2;
    return {
      entries: [
        { i: -s, q: -s, bits: [0, 0], label: '00' },
        { i: -s, q: s, bits: [0, 1], label: '01' },
        { i: s, q: s, bits: [1, 1], label: '11' },
        { i: s, q: -s, bits: [1, 0], label: '10' },
      ],
      thresholds: [0],
    };
  }

  // 16-QAM Gray coded, normalized by sqrt(10) so E[I^2 + Q^2] = 1
  const norm = Math.sqrt(10);
  const entries: SymbolMapEntry[] = [];
  for (let ix = 0; ix < 4; ix++) {
    for (let qx = 0; qx < 4; qx++) {
      const bI = QAM16_GRAY_2BIT[ix];
      const bQ = QAM16_GRAY_2BIT[qx];
      const bits = [bI[0], bI[1], bQ[0], bQ[1]];
      entries.push({
        i: QAM16_AXIS_LEVELS[ix] / norm,
        q: QAM16_AXIS_LEVELS[qx] / norm,
        bits,
        label: bits.join(''),
      });
    }
  }
  return {
    entries,
    thresholds: [-2 / norm, 0, 2 / norm],
  };
}

function mapBitsToSymbol(scheme: DigitalModScheme, symBits: number[]): { i: number; q: number } {
  if (scheme === 'bask') {
    return { i: symBits[0] === 1 ? Math.SQRT2 : 0, q: 0 };
  }
  if (scheme === 'bfsk') {
    return symBits[0] === 1 ? { i: 0, q: 1 } : { i: 1, q: 0 };
  }
  if (scheme === 'bpsk') {
    return { i: symBits[0] === 1 ? 1 : -1, q: 0 };
  }
  if (scheme === 'qpsk') {
    const s = Math.SQRT1_2;
    return {
      i: symBits[0] === 1 ? s : -s,
      q: symBits[1] === 1 ? s : -s,
    };
  }
  // 16-QAM
  const norm = Math.sqrt(10);
  const map2 = (b0: number, b1: number) => {
    if (b0 === 0 && b1 === 0) return -3 / norm;
    if (b0 === 0 && b1 === 1) return -1 / norm;
    if (b0 === 1 && b1 === 1) return 1 / norm;
    return 3 / norm;
  };
  return {
    i: map2(symBits[0], symBits[1]),
    q: map2(symBits[2], symBits[3]),
  };
}

function demapSymbolToBits(scheme: DigitalModScheme, rxI: number, rxQ: number): number[] {
  if (scheme === 'bask') {
    return [rxI >= Math.SQRT1_2 ? 1 : 0];
  }
  if (scheme === 'bfsk') {
    return [rxQ > rxI ? 1 : 0];
  }
  if (scheme === 'bpsk') {
    return [rxI >= 0 ? 1 : 0];
  }
  if (scheme === 'qpsk') {
    return [rxI >= 0 ? 1 : 0, rxQ >= 0 ? 1 : 0];
  }
  // 16-QAM Gray slicing per dimension
  const norm = Math.sqrt(10);
  const sliceAxis = (val: number): [number, number] => {
    const scaled = val * norm;
    if (scaled < -2) return [0, 0];
    if (scaled < 0) return [0, 1];
    if (scaled < 2) return [1, 1];
    return [1, 0];
  };
  const [i0, i1] = sliceAxis(rxI);
  const [q0, q1] = sliceAxis(rxQ);
  return [i0, i1, q0, q1];
}

function simulatePassbandTransceiver(options: {
  scheme: DigitalModScheme;
  bits: number[];
  samplesPerSymbol: number;
  cyclesPerSymbol: number;
  ebN0Db: number;
  noiseEnabled: boolean;
  seed: number;
  symbolDurationSec: number;
  buildWaveforms: boolean;
}): {
  recoveredBits: number[];
  bitErrors: number;
  symbolErrors: number;
  totalSymbols: number;
  receivedPoints: ConstellationPoint[];
  cleanSamples: number[];
  noisySamples: number[];
  nrzSamples: number[];
  time: number[];
} {
  const {
    scheme,
    bits,
    samplesPerSymbol,
    cyclesPerSymbol,
    ebN0Db,
    noiseEnabled,
    seed,
    symbolDurationSec,
    buildWaveforms,
  } = options;

  const { bitsPerSymbol } = getSchemeMetadata(scheme);
  const padNeeded = (bitsPerSymbol - (bits.length % bitsPerSymbol)) % bitsPerSymbol;
  const paddedBits = padNeeded > 0 ? [...bits, ...new Array<number>(padNeeded).fill(0)] : bits;
  const numSymbols = Math.floor(paddedBits.length / bitsPerSymbol);
  const totalSamples = numSymbols * samplesPerSymbol;

  // Build unit-norm orthonormal basis vectors over one symbol period [0, Ts]
  const u0 = new Float64Array(samplesPerSymbol);
  const u1 = new Float64Array(samplesPerSymbol);
  const scale = Math.sqrt(2 / samplesPerSymbol);

  if (scheme === 'bfsk') {
    const c0 = Math.max(1, cyclesPerSymbol - 1);
    const c1 = cyclesPerSymbol + 1;
    for (let s = 0; s < samplesPerSymbol; s++) {
      const frac = s / samplesPerSymbol;
      u0[s] = scale * Math.cos(2 * Math.PI * c0 * frac);
      u1[s] = scale * Math.cos(2 * Math.PI * c1 * frac);
    }
  } else {
    for (let s = 0; s < samplesPerSymbol; s++) {
      const frac = s / samplesPerSymbol;
      const angle = 2 * Math.PI * cyclesPerSymbol * frac;
      u0[s] = scale * Math.cos(angle);
      u1[s] = -scale * Math.sin(angle);
    }
  }

  // Discrete energy calibration:
  // Average symbol energy Es_disc = 1.0, so Eb_disc = 1.0 / bitsPerSymbol.
  // With unit-norm bases (sum u^2 = 1), sample noise variance sigma^2 = Eb_disc / (2 * Eb/N0).
  const ebN0Linear = Math.pow(10, ebN0Db / 10);
  const ebDisc = 1 / bitsPerSymbol;
  const noiseStd = noiseEnabled ? Math.sqrt(ebDisc / (2 * ebN0Linear)) : 0;
  const noiseVec = noiseEnabled ? generateStandardNormalSamples(totalSamples, seed) : null;

  const recoveredBits = new Array<number>(paddedBits.length);
  const receivedPoints: ConstellationPoint[] = [];
  const cleanSamples = buildWaveforms ? new Array<number>(totalSamples) : [];
  const noisySamples = buildWaveforms ? new Array<number>(totalSamples) : [];
  const nrzSamples = buildWaveforms ? new Array<number>(totalSamples) : [];
  const time = buildWaveforms ? new Array<number>(totalSamples) : [];

  const dt = symbolDurationSec / samplesPerSymbol;
  const displayGain = Math.sqrt(samplesPerSymbol / 2); // Peak carrier amplitude = 1 V for unit symbol

  let bitErrors = 0;
  let symbolErrors = 0;

  for (let sym = 0; sym < numSymbols; sym++) {
    const bitOffset = sym * bitsPerSymbol;
    const symBits = paddedBits.slice(bitOffset, bitOffset + bitsPerSymbol);
    const txPt = mapBitsToSymbol(scheme, symBits);

    let rxI = 0;
    let rxQ = 0;
    const sampleBase = sym * samplesPerSymbol;

    for (let s = 0; s < samplesPerSymbol; s++) {
      const idx = sampleBase + s;
      const cleanDisc = txPt.i * u0[s] + txPt.q * u1[s];
      const nVal = noiseVec ? noiseStd * noiseVec[idx] : 0;
      const rxDisc = cleanDisc + nVal;

      rxI += rxDisc * u0[s];
      rxQ += rxDisc * u1[s];

      if (buildWaveforms) {
        time[idx] = idx * dt;
        cleanSamples[idx] = cleanDisc * displayGain;
        noisySamples[idx] = rxDisc * displayGain;
        // NRZ representation of the active bit at this sub-slot inside symbol
        const subBitIdx = Math.min(bitsPerSymbol - 1, Math.floor((s / samplesPerSymbol) * bitsPerSymbol));
        nrzSamples[idx] = symBits[subBitIdx] === 1 ? 1 : -1;
      }
    }

    const decBits = demapSymbolToBits(scheme, rxI, rxQ);
    let symHasError = false;
    for (let b = 0; b < bitsPerSymbol; b++) {
      recoveredBits[bitOffset + b] = decBits[b];
      if (decBits[b] !== symBits[b]) {
        bitErrors++;
        symHasError = true;
      }
    }
    if (symHasError) symbolErrors++;

    if (receivedPoints.length < 400) {
      receivedPoints.push({ i: rxI, q: rxQ, isError: symHasError });
    }
  }

  return {
    recoveredBits: recoveredBits.slice(0, bits.length),
    bitErrors,
    symbolErrors,
    totalSymbols: numSymbols,
    receivedPoints,
    cleanSamples,
    noisySamples,
    nrzSamples,
    time,
  };
}

export function runDigitalModulation(params: DigitalModParams): DigitalModResult {
  const {
    scheme,
    bitStream,
    berBurstLengthBits,
    bitRateBps,
    carrierFreqHz,
    ebN0Db,
    noiseEnabled,
    seed,
  } = params;

  const meta = getSchemeMetadata(scheme);
  const symbolRateBaud = bitRateBps / meta.bitsPerSymbol;
  const symbolDurationSec = 1 / symbolRateBaud;

  // Ensure integer carrier cycles per symbol (>= 2) and clean Nyquist sampling (>= 8 samples/cycle)
  const cyclesPerSymbol = Math.max(2, Math.round(carrierFreqHz / symbolRateBaud));
  const samplesPerSymbol = Math.max(24, Math.min(64, cyclesPerSymbol * 10));
  const simFs = samplesPerSymbol * symbolRateBaud;

  // 1. Visual frame run (for clean waveforms & bit comparison)
  const frameSim = simulatePassbandTransceiver({
    scheme,
    bits: bitStream,
    samplesPerSymbol,
    cyclesPerSymbol,
    ebN0Db,
    noiseEnabled,
    seed,
    symbolDurationSec,
    buildWaveforms: true,
  });

  // 2. Statistical burst run (full passband matched-filter simulation for real BER & constellation)
  const burstBits = generatePrbsBits(berBurstLengthBits, seed + 101);
  const burstSamplesPerSym = Math.max(16, cyclesPerSymbol * 6);
  const burstSim = simulatePassbandTransceiver({
    scheme,
    bits: burstBits,
    samplesPerSymbol: burstSamplesPerSym,
    cyclesPerSymbol,
    ebN0Db,
    noiseEnabled,
    seed: seed + 202,
    symbolDurationSec,
    buildWaveforms: false,
  });

  const nrzWaveform: SignalData = {
    samples: frameSim.nrzSamples,
    samplingRate: simFs,
    time: frameSim.time,
    signalType: 'message',
    label: 'Input NRZ Bitstream',
    unit: 'V',
    parameters: { bitRateBps },
  };
  const cleanPassband: SignalData = {
    samples: frameSim.cleanSamples,
    samplingRate: simFs,
    time: frameSim.time,
    signalType: 'am_conventional',
    label: `Clean ${meta.label} Waveform`,
    unit: 'V',
    parameters: { carrierFreqHz: cyclesPerSymbol * symbolRateBaud },
  };
  const noisyPassband: SignalData = {
    samples: frameSim.noisySamples,
    samplingRate: simFs,
    time: frameSim.time,
    signalType: 'channel_output',
    label: `Noisy Rx Waveform (Eb/N0 = ${ebN0Db} dB)`,
    unit: 'V',
    parameters: { ebN0Db, noiseEnabled },
  };

  const { entries, thresholds } = getConstellationTable(scheme);
  const idealConstellation: ConstellationPoint[] = entries.map((e) => ({
    i: e.i,
    q: e.q,
    label: e.label,
  }));

  const measuredBer = burstBits.length > 0 ? burstSim.bitErrors / burstBits.length : 0;
  const measuredSer = burstSim.totalSymbols > 0 ? burstSim.symbolErrors / burstSim.totalSymbols : 0;
  const theoreticalBer = noiseEnabled ? computeTheoreticalBer(scheme, ebN0Db) : 0;

  // Passband SNR in simulation Nyquist band: Es / (N0/2 * samplesPerSym) or Eb/N0 * Rb / (simFs/2)
  const channelSnrPassbandDb =
    ebN0Db + 10 * Math.log10((2 * bitRateBps) / (burstSamplesPerSym * symbolRateBaud));

  return {
    scheme,
    bitsPerSymbol: meta.bitsPerSymbol,
    constellationOrderM: meta.orderM,
    bitRateBps,
    symbolRateBaud,
    symbolDurationMs: symbolDurationSec * 1000,
    frameInputBits: bitStream,
    frameRecoveredBits: frameSim.recoveredBits,
    frameBitErrors: frameSim.bitErrors,
    nrzWaveform,
    cleanPassband,
    noisyPassband,
    passbandSpectrum: computeSingleSidedSpectrum(cleanPassband),
    idealConstellation,
    receivedConstellation: burstSim.receivedPoints,
    decisionThresholds: thresholds,
    measuredBer,
    theoreticalBer,
    measuredSer,
    totalBurstBits: burstBits.length,
    burstBitErrors: burstSim.bitErrors,
    totalBurstSymbols: burstSim.totalSymbols,
    burstSymbolErrors: burstSim.symbolErrors,
    channelSnrPassbandDb,
  };
}

export function sweepDigitalBerCurve(options: {
  scheme: DigitalModScheme;
  burstBitsCount?: number;
  seed: number;
  ebN0ValuesDb?: number[];
}): DigitalBerSweepPoint[] {
  const {
    scheme,
    burstBitsCount = 1024,
    seed,
    ebN0ValuesDb = [0, 2, 4, 6, 8, 10, 12, 14],
  } = options;

  const bits = generatePrbsBits(burstBitsCount, seed + 505);
  return ebN0ValuesDb.map((ebN0Db, idx) => {
    const sim = simulatePassbandTransceiver({
      scheme,
      bits,
      samplesPerSymbol: 16,
      cyclesPerSymbol: 2,
      ebN0Db,
      noiseEnabled: true,
      seed: seed + idx * 31 + 707,
      symbolDurationSec: 0.001,
      buildWaveforms: false,
    });
    return {
      ebN0Db,
      theoreticalBer: computeTheoreticalBer(scheme, ebN0Db),
      measuredBer: sim.bitErrors / bits.length,
      bitErrors: sim.bitErrors,
      totalBits: bits.length,
    };
  });
}
