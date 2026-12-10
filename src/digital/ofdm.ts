import { generateStandardNormalSamples } from '../channel/channel';
import type { ConstellationPoint } from '../components/ConstellationPlot';
import { computeComplexFft } from '../dsp/fft';
import type { SignalData } from '../types/signal';
import { computeTheoreticalBer, generatePrbsBits } from './digitalMod';

export type OfdmSubcarrierMod = 'bpsk' | 'qpsk';

export interface OfdmParams {
  numSubcarriers: number; // 4, 8, 16, 32
  subcarrierMod: OfdmSubcarrierMod;
  subcarrierSpacingHz: number; // delta_f
  cyclicPrefixSamples: number; // 0..N/2
  ebN0Db: number;
  noiseEnabled: boolean;
  seed: number;
  numOfdmSymbols?: number;
}

export interface OfdmSubcarrierRow {
  index: number;
  freqHz: number;
  txBits: string;
  txI: number;
  txQ: number;
  rxI: number;
  rxQ: number;
  rxBits: string;
  bitError: boolean;
}

export interface OfdmResult {
  numSubcarriers: number;
  subcarrierMod: OfdmSubcarrierMod;
  subcarrierSpacingHz: number;
  usefulSymbolDurationMs: number;
  cpDurationMs: number;
  totalSymbolDurationMs: number;
  totalBandwidthHz: number;
  cpOverheadPercent: number;
  dataBitRateBps: number;
  combinedRealWaveform: SignalData;
  combinedImagWaveform: SignalData;
  subcarrierWaveforms: SignalData[]; // First up to 4 subcarriers for clarity
  orthogonalityFreqGridHz: number[];
  orthogonalityCurves: { subcarrierIndex: number; magnitudes: number[] }[];
  idealConstellation: ConstellationPoint[];
  receivedConstellation: ConstellationPoint[];
  firstSymbolSubcarriers: OfdmSubcarrierRow[];
  paprDb: number;
  totalBits: number;
  bitErrors: number;
  measuredBer: number;
  theoreticalBer: number;
  limitationsNote: string[];
}

function mapOfdmBits(mod: OfdmSubcarrierMod, b0: number, b1 = 0): { i: number; q: number } {
  if (mod === 'bpsk') {
    return { i: b0 === 1 ? 1 : -1, q: 0 };
  }
  const s = Math.SQRT1_2;
  return {
    i: b0 === 1 ? s : -s,
    q: b1 === 1 ? s : -s,
  };
}

function demapOfdmSymbol(mod: OfdmSubcarrierMod, rxI: number, rxQ: number): number[] {
  if (mod === 'bpsk') {
    return [rxI >= 0 ? 1 : 0];
  }
  return [rxI >= 0 ? 1 : 0, rxQ >= 0 ? 1 : 0];
}

export function runOfdmSimulation(params: OfdmParams): OfdmResult {
  const {
    numSubcarriers,
    subcarrierMod,
    subcarrierSpacingHz,
    cyclicPrefixSamples,
    ebN0Db,
    noiseEnabled,
    seed,
    numOfdmSymbols = 64,
  } = params;

  const bitsPerSubcarrier = subcarrierMod === 'bpsk' ? 1 : 2;
  const bitsPerOfdmSymbol = numSubcarriers * bitsPerSubcarrier;
  const totalBits = numOfdmSymbols * bitsPerOfdmSymbol;
  const allBits = generatePrbsBits(totalBits, seed);

  const cpLen = Math.max(0, Math.min(Math.floor(numSubcarriers / 2), cyclicPrefixSamples));
  const totalTimeSamplesPerSym = numSubcarriers + cpLen;

  // Useful OFDM symbol duration Tu = 1 / delta_f
  const tuSec = 1 / subcarrierSpacingHz;
  const dtSample = tuSec / numSubcarriers;
  const cpSec = cpLen * dtSample;
  const totalSymSec = tuSec + cpSec;
  const cpOverheadPercent = (cpLen / (numSubcarriers + cpLen)) * 100;
  const dataBitRateBps = bitsPerOfdmSymbol / totalSymSec;

  // Noise calibration in discrete IFFT/FFT domain (useful energy E_sym = 1 across N samples)
  const ebN0Lin = Math.pow(10, ebN0Db / 10);
  const sigma = noiseEnabled
    ? Math.sqrt(1 / (2 * numSubcarriers * bitsPerSubcarrier * ebN0Lin))
    : 0;
  const totalComplexNoiseSamples = numOfdmSymbols * totalTimeSamplesPerSym * 2;
  const normalNoise = noiseEnabled
    ? generateStandardNormalSamples(totalComplexNoiseSamples, seed + 409)
    : null;

  const receivedConstellation: ConstellationPoint[] = [];
  const firstSymbolSubcarriers: OfdmSubcarrierRow[] = [];

  let firstSymTxRe: Float64Array = new Float64Array(numSubcarriers);
  let firstSymTxIm: Float64Array = new Float64Array(numSubcarriers);

  let bitErrors = 0;
  let noiseCursor = 0;
  let peakInstPower = 0;
  let sumInstPower = 0;
  let powerSampleCount = 0;

  for (let sym = 0; sym < numOfdmSymbols; sym++) {
    const freqRe = new Float64Array(numSubcarriers);
    const freqIm = new Float64Array(numSubcarriers);
    const symTxBits: number[][] = [];

    for (let k = 0; k < numSubcarriers; k++) {
      const bitBase = sym * bitsPerOfdmSymbol + k * bitsPerSubcarrier;
      const b0 = allBits[bitBase];
      const b1 = bitsPerSubcarrier === 2 ? allBits[bitBase + 1] : 0;
      const pt = mapOfdmBits(subcarrierMod, b0, b1);
      freqRe[k] = pt.i;
      freqIm[k] = pt.q;
      symTxBits.push(bitsPerSubcarrier === 2 ? [b0, b1] : [b0]);
    }

    if (sym === 0) {
      firstSymTxRe = new Float64Array(freqRe);
      firstSymTxIm = new Float64Array(freqIm);
    }

    // IFFT Transmitter
    const timeDomain = computeComplexFft(freqRe, freqIm, true);

    // Prepend Cyclic Prefix + Add Complex AWGN + Strip Cyclic Prefix
    const rxUsefulRe = new Float64Array(numSubcarriers);
    const rxUsefulIm = new Float64Array(numSubcarriers);

    for (let n = 0; n < totalTimeSamplesPerSym; n++) {
      const srcIdx = n < cpLen ? numSubcarriers - cpLen + n : n - cpLen;
      const txR = timeDomain.re[srcIdx];
      const txI = timeDomain.im[srcIdx];
      const pwr = txR * txR + txI * txI;
      if (pwr > peakInstPower) peakInstPower = pwr;
      sumInstPower += pwr;
      powerSampleCount++;

      const nR = normalNoise ? sigma * normalNoise[noiseCursor++] : 0;
      const nI = normalNoise ? sigma * normalNoise[noiseCursor++] : 0;
      const rxR = txR + nR;
      const rxI = txI + nI;

      if (n >= cpLen) {
        const uIdx = n - cpLen;
        rxUsefulRe[uIdx] = rxR;
        rxUsefulIm[uIdx] = rxI;
      }
    }

    // FFT Receiver
    const rxFreq = computeComplexFft(rxUsefulRe, rxUsefulIm, false);

    for (let k = 0; k < numSubcarriers; k++) {
      const dec = demapOfdmSymbol(subcarrierMod, rxFreq.re[k], rxFreq.im[k]);
      const txB = symTxBits[k];
      let hasErr = false;
      for (let b = 0; b < bitsPerSubcarrier; b++) {
        if (dec[b] !== txB[b]) {
          bitErrors++;
          hasErr = true;
        }
      }

      if (receivedConstellation.length < 400) {
        receivedConstellation.push({ i: rxFreq.re[k], q: rxFreq.im[k], isError: hasErr });
      }

      if (sym === 0) {
        firstSymbolSubcarriers.push({
          index: k,
          freqHz: k * subcarrierSpacingHz,
          txBits: txB.join(''),
          txI: freqRe[k],
          txQ: freqIm[k],
          rxI: rxFreq.re[k],
          rxQ: rxFreq.im[k],
          rxBits: dec.join(''),
          bitError: hasErr,
        });
      }
    }
  }

  const avgPower = sumInstPower / Math.max(1, powerSampleCount);
  const paprDb = avgPower > 0 ? 10 * Math.log10(peakInstPower / avgPower) : 0;

  // Oversampled waveform synthesis for OFDM Symbol #0 (shows smooth subcarriers + CP extension)
  const oversample = 12;
  const totalDisplayPts = totalTimeSamplesPerSym * oversample;
  const displayFs = totalDisplayPts / totalSymSec;
  const timeAxis = new Array<number>(totalDisplayPts);
  const combRe = new Array<number>(totalDisplayPts).fill(0);
  const combIm = new Array<number>(totalDisplayPts).fill(0);

  const displaySubCount = Math.min(4, numSubcarriers);
  const subTracks: number[][] = Array.from({ length: displaySubCount }, () =>
    new Array<number>(totalDisplayPts)
  );

  for (let i = 0; i < totalDisplayPts; i++) {
    // t runs from -cpSec to +tuSec so CP sits on [-cpSec, 0) and useful symbol on [0, tuSec)
    const t = -cpSec + (i / totalDisplayPts) * totalSymSec;
    timeAxis[i] = t;

    let accRe = 0;
    let accIm = 0;
    for (let k = 0; k < numSubcarriers; k++) {
      const angle = 2 * Math.PI * k * subcarrierSpacingHz * t;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const xkRe = firstSymTxRe[k];
      const xkIm = firstSymTxIm[k];
      const termRe = (xkRe * cosA - xkIm * sinA) / numSubcarriers;
      const termIm = (xkRe * sinA + xkIm * cosA) / numSubcarriers;
      accRe += termRe;
      accIm += termIm;
      if (k < displaySubCount) {
        subTracks[k][i] = termRe * numSubcarriers * 0.25; // Scaled for clear overlay inspection
      }
    }
    combRe[i] = accRe;
    combIm[i] = accIm;
  }

  const combinedRealWaveform: SignalData = {
    samples: combRe,
    samplingRate: displayFs,
    time: timeAxis,
    signalType: 'composite',
    label: 'OFDM Baseband Re{x(t)}',
    unit: 'V',
    parameters: { numSubcarriers, cpLen },
  };
  const combinedImagWaveform: SignalData = {
    samples: combIm,
    samplingRate: displayFs,
    time: timeAxis,
    signalType: 'quadrature',
    label: 'OFDM Baseband Im{x(t)}',
    unit: 'V',
    parameters: { numSubcarriers, cpLen },
  };
  const subcarrierWaveforms: SignalData[] = subTracks.map((samples, idx) => ({
    samples,
    samplingRate: displayFs,
    time: timeAxis,
    signalType: 'sinusoid',
    label: `Subcarrier k=${idx} (${idx * subcarrierSpacingHz} Hz)`,
    unit: 'V',
    parameters: { subcarrierIndex: idx },
  }));

  // Frequency-domain subcarrier orthogonality plot: sinc((f - k*df)/df)
  const plotSubCount = Math.min(6, numSubcarriers);
  const fMin = -subcarrierSpacingHz;
  const fMax = plotSubCount * subcarrierSpacingHz;
  const fGridPts = 240;
  const orthogonalityFreqGridHz = new Array<number>(fGridPts);
  for (let i = 0; i < fGridPts; i++) {
    orthogonalityFreqGridHz[i] = fMin + (i / (fGridPts - 1)) * (fMax - fMin);
  }
  const orthogonalityCurves = Array.from({ length: plotSubCount }, (_, k) => ({
    subcarrierIndex: k,
    magnitudes: orthogonalityFreqGridHz.map((f) => {
      const u = (f - k * subcarrierSpacingHz) / subcarrierSpacingHz;
      if (Math.abs(u) < 1e-8) return 1;
      const arg = Math.PI * u;
      return Math.abs(Math.sin(arg) / arg);
    }),
  }));

  const idealConstellation: ConstellationPoint[] =
    subcarrierMod === 'bpsk'
      ? [
          { i: -1, q: 0, label: '0' },
          { i: 1, q: 0, label: '1' },
        ]
      : [
          { i: -Math.SQRT1_2, q: -Math.SQRT1_2, label: '00' },
          { i: -Math.SQRT1_2, q: Math.SQRT1_2, label: '01' },
          { i: Math.SQRT1_2, q: Math.SQRT1_2, label: '11' },
          { i: Math.SQRT1_2, q: -Math.SQRT1_2, label: '10' },
        ];

  const measuredBer = totalBits > 0 ? bitErrors / totalBits : 0;
  const theoreticalBer = noiseEnabled ? computeTheoreticalBer(subcarrierMod, ebN0Db) : 0;

  return {
    numSubcarriers,
    subcarrierMod,
    subcarrierSpacingHz,
    usefulSymbolDurationMs: tuSec * 1000,
    cpDurationMs: cpSec * 1000,
    totalSymbolDurationMs: totalSymSec * 1000,
    totalBandwidthHz: numSubcarriers * subcarrierSpacingHz,
    cpOverheadPercent,
    dataBitRateBps,
    combinedRealWaveform,
    combinedImagWaveform,
    subcarrierWaveforms,
    orthogonalityFreqGridHz,
    orthogonalityCurves,
    idealConstellation,
    receivedConstellation,
    firstSymbolSubcarriers,
    paprDb,
    totalBits,
    bitErrors,
    measuredBer,
    theoreticalBer,
    limitationsNote: [
      'Uses an ideal flat AWGN discrete-time complex baseband channel without frequency-selective multipath fading or channel equalization.',
      'Assumes perfect frame timing synchronization, zero carrier frequency offset (CFO), and zero phase noise.',
      'In a real wireless channel, the Cyclic Prefix prevents Inter-Symbol Interference (ISI) across delay spread at the cost of spectral/energy overhead.',
    ],
  };
}
