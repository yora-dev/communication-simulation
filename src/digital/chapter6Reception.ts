import { createSeededRng, generateStandardNormalSamples } from '../channel/channel';
import type { ConstellationPoint } from '../components/ConstellationPlot';
import {
  generatePrbsBits,
  getConstellationTable,
  qFunc,
} from './digitalMod';
import type { SignalData } from '../types/signal';

// ============================================================================
// SHARED CLOSED-FORM BER FORMULAS (AWGN, Gray coding where M > 2, equal E_b)
// ============================================================================

export type RxBerScheme =
  | 'bask_coh'
  | 'bask_noncoh'
  | 'bfsk_coh'
  | 'bfsk_noncoh'
  | 'bpsk_coh'
  | 'dpsk'
  | 'qpsk_coh'
  | 'psk8_coh'
  | 'qam16_coh'
  | 'qam64_coh'
  | 'qam256_coh';

export interface RxSchemeMeta {
  id: RxBerScheme;
  label: string;
  shortLabel: string;
  family: 'ASK' | 'FSK' | 'PSK' | 'QAM';
  detection: 'Coherent' | 'Non-Coherent';
  orderM: number;
  bitsPerSymbol: number;
  envelope: 'Varying' | 'Constant';
  formula: string;
  color: string;
}

export const RX_SCHEME_META: Record<RxBerScheme, RxSchemeMeta> = {
  bask_coh: {
    id: 'bask_coh',
    label: 'BASK / OOK (Coherent)',
    shortLabel: 'OOK Coh',
    family: 'ASK',
    detection: 'Coherent',
    orderM: 2,
    bitsPerSymbol: 1,
    envelope: 'Varying',
    formula: 'P_b = Q(√(E_b/N_0))',
    color: '#DC2626',
  },
  bask_noncoh: {
    id: 'bask_noncoh',
    label: 'BASK / OOK (Non-Coherent Env.)',
    shortLabel: 'OOK Env',
    family: 'ASK',
    detection: 'Non-Coherent',
    orderM: 2,
    bitsPerSymbol: 1,
    envelope: 'Varying',
    formula: 'P_b ≈ 0.5·e^(−E_b/2N_0) + 0.5·Q(√(E_b/N_0))',
    color: '#F97316',
  },
  bfsk_coh: {
    id: 'bfsk_coh',
    label: 'BFSK (Coherent Orthogonal)',
    shortLabel: 'BFSK Coh',
    family: 'FSK',
    detection: 'Coherent',
    orderM: 2,
    bitsPerSymbol: 1,
    envelope: 'Constant',
    formula: 'P_b = Q(√(E_b/N_0))',
    color: '#7C3AED',
  },
  bfsk_noncoh: {
    id: 'bfsk_noncoh',
    label: 'BFSK (Non-Coherent Env.)',
    shortLabel: 'BFSK Env',
    family: 'FSK',
    detection: 'Non-Coherent',
    orderM: 2,
    bitsPerSymbol: 1,
    envelope: 'Constant',
    formula: 'P_b = 0.5·e^(−E_b/2N_0)',
    color: '#A855F7',
  },
  bpsk_coh: {
    id: 'bpsk_coh',
    label: 'BPSK (Coherent Antipodal)',
    shortLabel: 'BPSK',
    family: 'PSK',
    detection: 'Coherent',
    orderM: 2,
    bitsPerSymbol: 1,
    envelope: 'Constant',
    formula: 'P_b = Q(√(2·E_b/N_0))',
    color: '#0284C7',
  },
  dpsk: {
    id: 'dpsk',
    label: 'DBPSK (Differential Non-Coh.)',
    shortLabel: 'DPSK',
    family: 'PSK',
    detection: 'Non-Coherent',
    orderM: 2,
    bitsPerSymbol: 1,
    envelope: 'Constant',
    formula: 'P_b = 0.5·e^(−E_b/N_0)',
    color: '#0EA5E9',
  },
  qpsk_coh: {
    id: 'qpsk_coh',
    label: 'QPSK (Coherent Gray)',
    shortLabel: 'QPSK',
    family: 'PSK',
    detection: 'Coherent',
    orderM: 4,
    bitsPerSymbol: 2,
    envelope: 'Constant',
    formula: 'P_b = Q(√(2·E_b/N_0))',
    color: '#059669',
  },
  psk8_coh: {
    id: 'psk8_coh',
    label: '8-PSK (Coherent Gray)',
    shortLabel: '8-PSK',
    family: 'PSK',
    detection: 'Coherent',
    orderM: 8,
    bitsPerSymbol: 3,
    envelope: 'Constant',
    formula: 'P_b ≈ (2/3)·Q(√(6·E_b/N_0)·sin(π/8))',
    color: '#10B981',
  },
  qam16_coh: {
    id: 'qam16_coh',
    label: '16-QAM (Coherent Gray)',
    shortLabel: '16-QAM',
    family: 'QAM',
    detection: 'Coherent',
    orderM: 16,
    bitsPerSymbol: 4,
    envelope: 'Varying',
    formula: 'P_b ≈ (3/4)·Q(√(4/5·E_b/N_0))',
    color: '#D97706',
  },
  qam64_coh: {
    id: 'qam64_coh',
    label: '64-QAM (Coherent Gray)',
    shortLabel: '64-QAM',
    family: 'QAM',
    detection: 'Coherent',
    orderM: 64,
    bitsPerSymbol: 6,
    envelope: 'Varying',
    formula: 'P_b ≈ (7/12)·Q(√(2/7·E_b/N_0))',
    color: '#B45309',
  },
  qam256_coh: {
    id: 'qam256_coh',
    label: '256-QAM (Coherent Gray)',
    shortLabel: '256-QAM',
    family: 'QAM',
    detection: 'Coherent',
    orderM: 256,
    bitsPerSymbol: 8,
    envelope: 'Varying',
    formula: 'P_b ≈ (15/32)·Q(√(8/85·E_b/N_0))',
    color: '#92400E',
  },
};

/**
 * Exact or standard textbook high-SNR Gray-coded BER expressions in AWGN
 * parameterized by average energy per bit to single-sided noise PSD (Eb/N0 in dB).
 */
export function computeRxTheoreticalBer(
  scheme: RxBerScheme,
  ebN0Db: number,
  phaseErrorDeg = 0
): number {
  const gammaB = Math.pow(10, ebN0Db / 10);
  const cosPhi = Math.max(0, Math.cos((phaseErrorDeg * Math.PI) / 180));
  switch (scheme) {
    case 'bask_coh':
      // Average-energy normalized OOK: Es = Eb, peak energy for '1' is 2*Eb.
      return qFunc(Math.sqrt(gammaB) * cosPhi);
    case 'bask_noncoh':
      // Envelope-detected OOK with optimal threshold (high-SNR textbook approx):
      // P_FA ≈ exp(-Eb / (2*N0)), P_MD ≈ Q(sqrt(Eb/N0)) -> P_b = 0.5*P_FA + 0.5*P_MD
      return Math.min(0.5, 0.5 * Math.exp(-0.5 * gammaB) + 0.5 * qFunc(Math.sqrt(gammaB)));
    case 'bfsk_coh':
      return qFunc(Math.sqrt(gammaB) * cosPhi);
    case 'bfsk_noncoh':
      return 0.5 * Math.exp(-0.5 * gammaB);
    case 'bpsk_coh':
    case 'qpsk_coh':
      return qFunc(Math.sqrt(2 * gammaB) * cosPhi);
    case 'dpsk':
      return 0.5 * Math.exp(-gammaB);
    case 'psk8_coh': {
      const k = 3;
      const arg = Math.sqrt(2 * k * gammaB) * Math.sin(Math.PI / 8) * cosPhi;
      return Math.min(0.5, (2 / k) * qFunc(arg));
    }
    case 'qam16_coh':
    case 'qam64_coh':
    case 'qam256_coh': {
      const M = scheme === 'qam16_coh' ? 16 : scheme === 'qam64_coh' ? 64 : 256;
      const k = Math.log2(M);
      const sqrtM = Math.sqrt(M);
      // General square M-QAM Gray-coded: Pb ≈ (4/k)*(1 - 1/sqrt(M))*Q(sqrt(3*k/(M-1) * Eb/N0))
      const factor = (4 / k) * (1 - 1 / sqrtM);
      const arg = Math.sqrt((3 * k * gammaB) / (M - 1)) * cosPhi;
      return Math.min(0.5, factor * qFunc(arg));
    }
  }
}

/**
 * Computes exact required Eb/N0 (dB) to achieve targetBer via bisection.
 */
export function solveRequiredEbN0Db(scheme: RxBerScheme, targetBer: number): number {
  let lo = -4;
  let hi = 32;
  const clampedTarget = Math.min(0.45, Math.max(1e-12, targetBer));
  for (let i = 0; i < 64; i++) {
    const mid = 0.5 * (lo + hi);
    const ber = computeRxTheoreticalBer(scheme, mid);
    if (ber > clampedTarget) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return 0.5 * (lo + hi);
}

/**
 * Shannon capacity limit Eb/N0 (dB) for a given spectral efficiency eta = R/B (bits/s/Hz).
 * Derived from eta = log2(1 + eta * Eb/N0) => Eb/N0 = (2^eta - 1) / eta.
 */
export function shannonEbN0LimitDb(spectralEfficiencyBpsHz: number): number {
  if (spectralEfficiencyBpsHz <= 1e-6) return -1.5917;
  const linear = (Math.pow(2, spectralEfficiencyBpsHz) - 1) / spectralEfficiencyBpsHz;
  return 10 * Math.log10(linear);
}

// ============================================================================
// TOPIC 1: COHERENT VS NON-COHERENT DETECTION & DECISION THRESHOLDS
// ============================================================================

export type DetectionScheme = 'bask' | 'bfsk' | 'bpsk';

export interface DetectionComparisonParams {
  scheme: DetectionScheme;
  ebN0Db: number;
  phaseErrorDeg: number; // Coherent LO phase mismatch
  thresholdOffset: number; // Relative shift around optimal normalized threshold
  burstBits: number;
  seed: number;
}

export interface DetectionSweepPoint {
  ebN0Db: number;
  coherentTheoryBer: number;
  nonCoherentTheoryBer: number;
  coherentMeasuredBer: number;
  nonCoherentMeasuredBer: number;
}

export interface DetectionHistogramBin {
  center: number;
  bit0Count: number;
  bit1Count: number;
}

export interface DetectionComparisonResult {
  scheme: DetectionScheme;
  coherentLabel: string;
  nonCoherentLabel: string;
  optimalCoherentThreshold: number;
  activeCoherentThreshold: number;
  optimalNonCoherentThreshold: number;
  activeNonCoherentThreshold: number;
  // Single-symbol matched filter response trace (proving SNR peaks at t = Ts)
  mfResponseTrace: SignalData;
  rxSymbolTrace: SignalData;
  // Summary BER metrics
  coherentMeasuredBer: number;
  coherentTheoryBer: number;
  coherentIdealTheoryBer: number; // With phaseError = 0
  coherentFalseAlarm: number;
  coherentMissedDetect: number;
  coherentErrors: number;
  nonCoherentMeasuredBer: number;
  nonCoherentTheoryBer: number;
  nonCoherentFalseAlarm: number;
  nonCoherentMissedDetect: number;
  nonCoherentErrors: number;
  // Decision statistic distributions (coherent & non-coherent)
  coherentHistogram: DetectionHistogramBin[];
  nonCoherentHistogram: DetectionHistogramBin[];
  // Bit decision preview (first 24 bits)
  txBitsPreview: number[];
  cohRxBitsPreview: number[];
  nonCohRxBitsPreview: number[];
  // Swept BER curves
  sweep: DetectionSweepPoint[];
  penaltyDbAtCurrentEbN0: number;
  // Exact assumptions note
  assumptions: string;
}

function buildHistogram(
  stats0: number[],
  stats1: number[],
  bins = 28
): DetectionHistogramBin[] {
  let minVal = Infinity;
  let maxVal = -Infinity;
  for (const v of stats0) {
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
  }
  for (const v of stats1) {
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
  }
  if (!Number.isFinite(minVal) || Math.abs(maxVal - minVal) < 1e-6) {
    minVal = -1;
    maxVal = 1;
  }
  const pad = 0.05 * (maxVal - minVal);
  minVal -= pad;
  maxVal += pad;
  const width = (maxVal - minVal) / bins;

  const out: DetectionHistogramBin[] = Array.from({ length: bins }, (_, i) => ({
    center: minVal + (i + 0.5) * width,
    bit0Count: 0,
    bit1Count: 0,
  }));
  for (const v of stats0) {
    const idx = Math.max(0, Math.min(bins - 1, Math.floor((v - minVal) / width)));
    out[idx].bit0Count++;
  }
  for (const v of stats1) {
    const idx = Math.max(0, Math.min(bins - 1, Math.floor((v - minVal) / width)));
    out[idx].bit1Count++;
  }
  return out;
}

function simulateCoherentNonCoherentBurst(options: {
  scheme: DetectionScheme;
  bits: number[];
  ebN0Db: number;
  phaseErrorDeg: number;
  thresholdOffset: number;
  seed: number;
  collectStats?: boolean;
}): {
  cohErrors: number;
  cohFA: number;
  cohMD: number;
  nonCohErrors: number;
  nonCohFA: number;
  nonCohMD: number;
  cohStats0: number[];
  cohStats1: number[];
  nonCohStats0: number[];
  nonCohStats1: number[];
  cohDecisions: number[];
  nonCohDecisions: number[];
} {
  const { scheme, bits, ebN0Db, phaseErrorDeg, thresholdOffset, seed, collectStats = false } =
    options;
  const nBits = bits.length;
  const gammaB = Math.pow(10, ebN0Db / 10);
  const sigma = Math.sqrt(1 / (2 * gammaB)); // Complex/quadrature noise per real dim (Eb = 1)
  const phiRad = (phaseErrorDeg * Math.PI) / 180;
  const rng = createSeededRng(seed);
  const z = generateStandardNormalSamples(nBits * 4, seed + 17);

  // Optimal thresholds
  // BASK: '0' -> 0, '1' -> sqrt(2) (so avg Es = 0.5*(0 + 2) = 1 = Eb)
  // Coherent optimal threshold = sqrt(2)/2 = 0.7071
  // Non-coherent optimal envelope threshold ≈ sqrt(2)/2 + sigma^2 / sqrt(2)
  const optCohTh = scheme === 'bask' ? Math.SQRT1_2 : 0;
  const optNonCohTh =
    scheme === 'bask' ? Math.min(1.15, Math.SQRT1_2 + (sigma * sigma) * 0.8) : 0;
  const cohTh = optCohTh + thresholdOffset;
  const nonCohTh = optNonCohTh + thresholdOffset;

  const cohStats0: number[] = [];
  const cohStats1: number[] = [];
  const nonCohStats0: number[] = [];
  const nonCohStats1: number[] = [];
  const cohDecisions: number[] = [];
  const nonCohDecisions: number[] = [];

  let cohErrors = 0;
  let cohFA = 0;
  let cohMD = 0;
  let nonCohErrors = 0;
  let nonCohFA = 0;
  let nonCohMD = 0;
  let total0 = 0;
  let total1 = 0;

  // Previous complex received sample for DPSK
  let prevI = 1;
  let prevQ = 0;
  let prevDiffBit = 1;

  for (let i = 0; i < nBits; i++) {
    const bit = bits[i];
    if (bit === 0) total0++;
    else total1++;
    // Random unknown channel carrier phase for non-coherent link
    const randTheta = rng() * 2 * Math.PI;
    const n0 = sigma * z[i * 4];
    const n1 = sigma * z[i * 4 + 1];
    const n2 = sigma * z[i * 4 + 2];
    const n3 = sigma * z[i * 4 + 3];

    let cohStat = 0;
    let nonCohStat = 0;
    let cohDec = 0;
    let nonCohDec = 0;

    if (scheme === 'bask') {
      const amp = bit === 1 ? Math.SQRT2 : 0;
      // Coherent correlator with LO phase offset phiRad
      cohStat = amp * Math.cos(phiRad) + n0;
      cohDec = cohStat >= cohTh ? 1 : 0;

      // Non-coherent I/Q envelope detector invariant to randTheta
      const rI = amp * Math.cos(randTheta) + n2;
      const rQ = amp * Math.sin(randTheta) + n3;
      nonCohStat = Math.hypot(rI, rQ);
      nonCohDec = nonCohStat >= nonCohTh ? 1 : 0;
    } else if (scheme === 'bfsk') {
      // Orthogonal unit-energy bases (phi0, phi1): bit 0 -> (1, 0), bit 1 -> (0, 1)
      const s0 = bit === 0 ? 1 : 0;
      const s1 = bit === 1 ? 1 : 0;
      // Coherent decision statistic = r1 - r0 (projected with LO phase offset)
      const r0c = s0 * Math.cos(phiRad) + n0;
      const r1c = s1 * Math.cos(phiRad) + n1;
      cohStat = r1c - r0c;
      cohDec = cohStat >= cohTh ? 1 : 0;

      // Non-coherent dual-branch envelope detector: |Z1| - |Z0|
      const e0 = Math.hypot(s0 * Math.cos(randTheta) + n0, s0 * Math.sin(randTheta) + n1);
      const e1 = Math.hypot(s1 * Math.cos(randTheta) + n2, s1 * Math.sin(randTheta) + n3);
      nonCohStat = e1 - e0;
      nonCohDec = nonCohStat >= nonCohTh ? 1 : 0;
    } else {
      // BPSK coherent vs DBPSK differential non-coherent
      const symC = bit === 1 ? 1 : -1;
      cohStat = symC * Math.cos(phiRad) + n0;
      cohDec = cohStat >= cohTh ? 1 : 0;

      // Differential encoding: bit=1 keeps phase, bit=0 flips phase
      const currDiffBit = bit === 1 ? prevDiffBit : -prevDiffBit;
      // Rotate both consecutive symbols by the same unknown channel phase theta;
      // in Re{ r_k * conj(r_{k-1}) } the common phase factor e^{jθ}·e^{-jθ} = 1 cancels identically.
      const rxCurrI = currDiffBit + n2;
      const rxCurrQ = n3;
      const dot = rxCurrI * prevI + rxCurrQ * prevQ;
      nonCohStat = dot;
      nonCohDec = nonCohStat >= nonCohTh ? 1 : 0;
      prevI = rxCurrI;
      prevQ = rxCurrQ;
      prevDiffBit = currDiffBit;
    }

    if (cohDec !== bit) {
      cohErrors++;
      if (bit === 0) cohFA++;
      else cohMD++;
    }
    if (nonCohDec !== bit) {
      nonCohErrors++;
      if (bit === 0) nonCohFA++;
      else nonCohMD++;
    }

    if (collectStats) {
      if (bit === 0) {
        cohStats0.push(cohStat);
        nonCohStats0.push(nonCohStat);
      } else {
        cohStats1.push(cohStat);
        nonCohStats1.push(nonCohStat);
      }
      if (cohDecisions.length < 24) {
        cohDecisions.push(cohDec);
        nonCohDecisions.push(nonCohDec);
      }
    }
  }

  return {
    cohErrors,
    cohFA: total0 > 0 ? cohFA / total0 : 0,
    cohMD: total1 > 0 ? cohMD / total1 : 0,
    nonCohErrors,
    nonCohFA: total0 > 0 ? nonCohFA / total0 : 0,
    nonCohMD: total1 > 0 ? nonCohMD / total1 : 0,
    cohStats0,
    cohStats1,
    nonCohStats0,
    nonCohStats1,
    cohDecisions,
    nonCohDecisions,
  };
}

export function runDetectionComparison(params: DetectionComparisonParams): DetectionComparisonResult {
  const { scheme, ebN0Db, phaseErrorDeg, thresholdOffset, burstBits, seed } = params;
  const bits = generatePrbsBits(burstBits, seed + 11);

  const run = simulateCoherentNonCoherentBurst({
    scheme,
    bits,
    ebN0Db,
    phaseErrorDeg,
    thresholdOffset,
    seed: seed + 29,
    collectStats: true,
  });

  // Build single-symbol matched filter output trace showing peak SNR at t = Ts (1 ms)
  const samplesPerSym = 64;
  const tsSec = 0.001;
  const time: number[] = [];
  const mfOut: number[] = [];
  const rxWave: number[] = [];
  const gammaB = Math.pow(10, ebN0Db / 10);
  const sampleSigma = Math.sqrt(samplesPerSym / (2 * gammaB));
  const noiseSample = generateStandardNormalSamples(samplesPerSym, seed + 91);
  const cosPhi = Math.cos((phaseErrorDeg * Math.PI) / 180);

  let runningCorr = 0;
  const normScale = Math.sqrt(2 / samplesPerSym);
  for (let n = 0; n < samplesPerSym; n++) {
    const t = (n / samplesPerSym) * tsSec;
    const carrier = Math.cos(2 * Math.PI * 3 * (n / samplesPerSym));
    const tx = scheme === 'bfsk' ? carrier : scheme === 'bask' ? Math.SQRT2 * carrier : carrier;
    const rx = tx * cosPhi + (sampleSigma / Math.sqrt(samplesPerSym)) * noiseSample[n];
    // Matched filter running convolution / correlation output normalized to unit peak at n = Ts
    const h = carrier * normScale;
    runningCorr += (rx * h) * normScale;
    time.push(t * 1000); // ms
    mfOut.push(runningCorr);
    rxWave.push(rx);
  }

  const cohKey: RxBerScheme =
    scheme === 'bask' ? 'bask_coh' : scheme === 'bfsk' ? 'bfsk_coh' : 'bpsk_coh';
  const nonCohKey: RxBerScheme =
    scheme === 'bask' ? 'bask_noncoh' : scheme === 'bfsk' ? 'bfsk_noncoh' : 'dpsk';

  const ebN0SweepDb = [0, 2, 4, 6, 8, 10, 12, 14];
  const sweep: DetectionSweepPoint[] = ebN0SweepDb.map((snr, idx) => {
    const sRun = simulateCoherentNonCoherentBurst({
      scheme,
      bits,
      ebN0Db: snr,
      phaseErrorDeg,
      thresholdOffset,
      seed: seed + 100 + idx * 19,
      collectStats: false,
    });
    return {
      ebN0Db: snr,
      coherentTheoryBer: computeRxTheoreticalBer(cohKey, snr, phaseErrorDeg),
      nonCoherentTheoryBer: computeRxTheoreticalBer(nonCohKey, snr, 0),
      coherentMeasuredBer: sRun.cohErrors / bits.length,
      nonCoherentMeasuredBer: sRun.nonCohErrors / bits.length,
    };
  });

  const optCohTh = scheme === 'bask' ? Math.SQRT1_2 : 0;
  const sigmaNow = Math.sqrt(1 / (2 * gammaB));
  const optNonCohTh =
    scheme === 'bask' ? Math.min(1.15, Math.SQRT1_2 + sigmaNow * sigmaNow * 0.8) : 0;

  const cohTheoryAtTarget = computeRxTheoreticalBer(cohKey, ebN0Db, phaseErrorDeg);
  const nonCohTheoryAtTarget = computeRxTheoreticalBer(nonCohKey, ebN0Db, 0);
  const reqCoh = solveRequiredEbN0Db(cohKey, Math.max(1e-4, nonCohTheoryAtTarget));
  const penaltyDbAtCurrentEbN0 = Math.max(0, ebN0Db - reqCoh);

  return {
    scheme,
    coherentLabel:
      scheme === 'bask'
        ? 'Coherent OOK Correlator'
        : scheme === 'bfsk'
          ? 'Coherent BFSK (r1 − r0)'
          : 'Coherent BPSK Correlator',
    nonCoherentLabel:
      scheme === 'bask'
        ? 'OOK Envelope Detector (|Z|)'
        : scheme === 'bfsk'
          ? 'BFSK Dual Envelope (|Z1| − |Z0|)'
          : 'DBPSK Differential (Re{r_k·r*_{k−1}})',
    optimalCoherentThreshold: optCohTh,
    activeCoherentThreshold: optCohTh + thresholdOffset,
    optimalNonCoherentThreshold: optNonCohTh,
    activeNonCoherentThreshold: optNonCohTh + thresholdOffset,
    mfResponseTrace: {
      samples: mfOut,
      samplingRate: samplesPerSym / tsSec,
      time,
      signalType: 'demodulated',
      label: 'Matched-Filter Output y(t)',
      unit: 'norm',
      parameters: { ebN0Db },
    },
    rxSymbolTrace: {
      samples: rxWave,
      samplingRate: samplesPerSym / tsSec,
      time,
      signalType: 'channel_output',
      label: 'Received Noisy Symbol r(t)',
      unit: 'V',
      parameters: { ebN0Db },
    },
    coherentMeasuredBer: run.cohErrors / bits.length,
    coherentTheoryBer: cohTheoryAtTarget,
    coherentIdealTheoryBer: computeRxTheoreticalBer(cohKey, ebN0Db, 0),
    coherentFalseAlarm: run.cohFA,
    coherentMissedDetect: run.cohMD,
    coherentErrors: run.cohErrors,
    nonCoherentMeasuredBer: run.nonCohErrors / bits.length,
    nonCoherentTheoryBer: nonCohTheoryAtTarget,
    nonCoherentFalseAlarm: run.nonCohFA,
    nonCoherentMissedDetect: run.nonCohMD,
    nonCoherentErrors: run.nonCohErrors,
    coherentHistogram: buildHistogram(run.cohStats0, run.cohStats1),
    nonCoherentHistogram: buildHistogram(run.nonCohStats0, run.nonCohStats1),
    txBitsPreview: bits.slice(0, 24),
    cohRxBitsPreview: run.cohDecisions,
    nonCohRxBitsPreview: run.nonCohDecisions,
    sweep,
    penaltyDbAtCurrentEbN0,
    assumptions:
      scheme === 'bpsk'
        ? 'BPSK has constant envelope so standard envelope detection fails; comparison pairs coherent BPSK against differential non-coherent DBPSK assuming slow phase variation between consecutive symbols.'
        : 'Equal prior probabilities P(0) = P(1) = 0.5, average bit energy E_b = 1, AWGN variance σ² = N_0/2 per quadrature branch, perfect symbol timing. Non-coherent detector assumes random unknown carrier phase θ ~ U[0, 2π).',
  };
}

// ============================================================================
// TOPIC 2: MATCHED FILTER VS TRAINED NEURAL-NETWORK RECEIVER
// ============================================================================

export type NnSignalType = 'bpsk_rect' | 'bpsk_sine' | 'bask_sine' | 'bfsk_sine';
export type NnArchitecture = 'perceptron' | 'mlp';
export type NnImpairment = 'awgn' | 'phase_offset' | 'clipping' | 'impulsive';

export interface MatchedFilterNnParams {
  signalType: NnSignalType;
  architecture: NnArchitecture;
  impairment: NnImpairment;
  trainEbN0Db: number;
  testEbN0Db: number;
  epochs: number;
  learningRate: number;
  phaseOffsetDeg: number;
  seed: number;
}

export interface NnTrainingEpoch {
  epoch: number;
  loss: number;
  accuracy: number;
}

export interface NnSweepPoint {
  ebN0Db: number;
  theoryBer: number;
  mfBer: number;
  nnBer: number;
}

export interface MatchedFilterNnResult {
  samplesPerSymbol: number;
  epochsHistory: NnTrainingEpoch[];
  matchedFilterTemplate: number[];
  nnLearnedWeights: number[]; // Normalized linear input weights (exact for perceptron; input sensitivity for MLP)
  weightCosineSimilarity: number;
  // Unseen test burst comparison on IDENTICAL received signals
  testTotalBits: number;
  mfErrors: number;
  nnErrors: number;
  mfBer: number;
  nnBer: number;
  mfAccuracy: number;
  nnAccuracy: number;
  theoryBer: number;
  agreementPct: number;
  disagreementCount: number;
  // Visual preview (first 24 test symbols)
  txPreview: number[];
  mfPreview: number[];
  nnPreview: number[];
  // Sample symbol waveform (noisy received bit=1 vs clean template)
  sampleRxWaveform: number[];
  cleanBit1Template: number[];
  cleanBit0Template: number[];
  // Swept BER curves
  sweep: NnSweepPoint[];
  explanationNote: string;
}

function makeBinaryTemplates(signalType: NnSignalType, ns: number): {
  s0: number[];
  s1: number[];
} {
  const s0 = new Array<number>(ns);
  const s1 = new Array<number>(ns);
  if (signalType === 'bpsk_rect') {
    const amp = 1 / Math.sqrt(ns);
    for (let i = 0; i < ns; i++) {
      s0[i] = -amp;
      s1[i] = amp;
    }
    return { s0, s1 };
  }
  const scale = Math.sqrt(2 / ns);
  if (signalType === 'bpsk_sine') {
    for (let i = 0; i < ns; i++) {
      const v = scale * Math.cos(2 * Math.PI * 2 * (i / ns));
      s0[i] = -v;
      s1[i] = v;
    }
    return { s0, s1 };
  }
  if (signalType === 'bask_sine') {
    // OOK normalized so average Eb = 0.5*(0 + E1) = 1 -> E1 = 2
    for (let i = 0; i < ns; i++) {
      s0[i] = 0;
      s1[i] = Math.SQRT2 * scale * Math.cos(2 * Math.PI * 2 * (i / ns));
    }
    return { s0, s1 };
  }
  // Orthogonal BFSK (1 cycle vs 3 cycles over symbol)
  for (let i = 0; i < ns; i++) {
    s0[i] = scale * Math.cos(2 * Math.PI * 1 * (i / ns));
    s1[i] = scale * Math.cos(2 * Math.PI * 3 * (i / ns));
  }
  return { s0, s1 };
}

function applySignalImpairment(
  clean: number[],
  noiseVec: number[],
  noiseStd: number,
  impairment: NnImpairment,
  phaseOffsetDeg: number,
  rng: () => number,
  signalType: NnSignalType,
  bit: 0 | 1
): number[] {
  const ns = clean.length;
  const out = new Array<number>(ns);
  const phi = (phaseOffsetDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);
  const scale = Math.sqrt(2 / ns);

  for (let i = 0; i < ns; i++) {
    let val = clean[i];
    if (impairment === 'phase_offset' && signalType !== 'bpsk_rect') {
      // Shift passband symbol carrier phase using the symbol's matching quadrature tone
      const cycles = signalType === 'bfsk_sine' ? (bit === 1 ? 3 : 1) : 2;
      const ampScale = signalType === 'bask_sine' ? (bit === 1 ? Math.SQRT2 : 0) : bit === 1 || signalType === 'bfsk_sine' ? 1 : -1;
      const quad = Math.sin(2 * Math.PI * cycles * (i / ns)) * scale * ampScale;
      val = clean[i] * cosPhi + quad * sinPhi;
    }
    let sample = val + noiseStd * noiseVec[i];
    if (impairment === 'clipping') {
      const clipLvl = 0.28;
      if (sample > clipLvl) sample = clipLvl;
      if (sample < -clipLvl) sample = -clipLvl;
    } else if (impairment === 'impulsive') {
      // Middleton-style sparse heavy-tail impulsive spike (8% chance)
      if (rng() < 0.08) {
        sample += (rng() < 0.5 ? -1 : 1) * 4.5 * noiseStd;
      }
    }
    out[i] = sample;
  }
  return out;
}

function sigmoid(x: number): number {
  if (x > 25) return 1;
  if (x < -25) return 0;
  return 1 / (1 + Math.exp(-x));
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na < 1e-12 || nb < 1e-12) return 0;
  return dot / Math.sqrt(na * nb);
}

function normalizeVec(v: number[]): number[] {
  let norm = 0;
  for (let i = 0; i < v.length; i++) norm += v[i] * v[i];
  norm = Math.sqrt(norm);
  if (norm < 1e-12) return v.map(() => 0);
  return v.map((x) => x / norm);
}

function generateDataset(
  count: number,
  signalType: NnSignalType,
  s0: number[],
  s1: number[],
  ebN0Db: number,
  impairment: NnImpairment,
  phaseOffsetDeg: number,
  seed: number
): { X: number[][]; y: number[] } {
  const ns = s0.length;
  const rng = createSeededRng(seed);
  const gammaB = Math.pow(10, ebN0Db / 10);
  // Eb = 1, unit-norm discrete templates => sample variance sigma^2 = 1 / (2 * Eb/N0)
  const noiseStd = Math.sqrt(1 / (2 * gammaB));
  const noiseAll = generateStandardNormalSamples(count * ns, seed + 71);
  const X: number[][] = new Array(count);
  const y: number[] = new Array(count);
  for (let i = 0; i < count; i++) {
    const bit: 0 | 1 = rng() >= 0.5 ? 1 : 0;
    const clean = bit === 1 ? s1 : s0;
    const slice = noiseAll.slice(i * ns, (i + 1) * ns);
    X[i] = applySignalImpairment(clean, slice, noiseStd, impairment, phaseOffsetDeg, rng, signalType, bit);
    y[i] = bit;
  }
  return { X, y };
}

export function runMatchedFilterVsNn(params: MatchedFilterNnParams): MatchedFilterNnResult {
  const {
    signalType,
    architecture,
    impairment,
    trainEbN0Db,
    testEbN0Db,
    epochs,
    learningRate,
    phaseOffsetDeg,
    seed,
  } = params;

  const ns = 16;
  const { s0, s1 } = makeBinaryTemplates(signalType, ns);

  // Classical matched-filter template h[n] = s1[n] - s0[n], threshold = (||s1||^2 - ||s0||^2)/2
  const mfDiff = s1.map((v, i) => v - s0[i]);
  let e1 = 0;
  let e0 = 0;
  for (let i = 0; i < ns; i++) {
    e1 += s1[i] * s1[i];
    e0 += s0[i] * s0[i];
  }
  const mfThreshold = 0.5 * (e1 - e0);
  const mfNorm = normalizeVec(mfDiff);

  const predictMf = (x: number[]): number => {
    let dot = 0;
    for (let i = 0; i < ns; i++) dot += x[i] * mfDiff[i];
    return dot >= mfThreshold ? 1 : 0;
  };

  // Generate training dataset (500 symbols) & unseen test burst (1200 symbols)
  const trainData = generateDataset(
    500,
    signalType,
    s0,
    s1,
    trainEbN0Db,
    impairment,
    phaseOffsetDeg,
    seed + 31
  );
  const testData = generateDataset(
    1200,
    signalType,
    s0,
    s1,
    testEbN0Db,
    impairment,
    phaseOffsetDeg,
    seed + 503
  );

  // Deterministic weight initialization
  const wRng = createSeededRng(seed + 13);
  const epochsHistory: NnTrainingEpoch[] = [];

  let predictNn: (x: number[]) => number;
  let learnedWeightsRaw = new Array<number>(ns).fill(0);

  if (architecture === 'perceptron') {
    const w = new Array<number>(ns).fill(0).map(() => (wRng() - 0.5) * 0.2);
    let b = 0;
    const nTrain = trainData.X.length;

    for (let ep = 1; ep <= epochs; ep++) {
      let lossSum = 0;
      let correct = 0;
      const gW = new Array<number>(ns).fill(0);
      let gB = 0;

      for (let i = 0; i < nTrain; i++) {
        const x = trainData.X[i];
        const target = trainData.y[i];
        let z = b;
        for (let j = 0; j < ns; j++) z += w[j] * x[j];
        const p = sigmoid(z);
        const err = p - target;
        lossSum -=
          target * Math.log(Math.max(1e-7, p)) + (1 - target) * Math.log(Math.max(1e-7, 1 - p));
        if ((p >= 0.5 ? 1 : 0) === target) correct++;
        for (let j = 0; j < ns; j++) gW[j] += err * x[j];
        gB += err;
      }

      const step = (learningRate * 4) / nTrain;
      for (let j = 0; j < ns; j++) w[j] -= step * gW[j];
      b -= step * gB;

      epochsHistory.push({
        epoch: ep,
        loss: lossSum / nTrain,
        accuracy: correct / nTrain,
      });
    }

    learnedWeightsRaw = w;
    predictNn = (x: number[]) => {
      let z = b;
      for (let j = 0; j < ns; j++) z += w[j] * x[j];
      return z >= 0 ? 1 : 0;
    };
  } else {
    // 1-Hidden-Layer MLP: 16 -> 8 (tanh) -> 1 (sigmoid)
    const hidden = 8;
    const w1 = Array.from({ length: hidden }, () =>
      Array.from({ length: ns }, () => (wRng() - 0.5) * 0.45)
    );
    const b1 = new Array<number>(hidden).fill(0);
    const w2 = Array.from({ length: hidden }, () => (wRng() - 0.5) * 0.45);
    let b2 = 0;
    const nTrain = trainData.X.length;

    const hAct = new Array<number>(hidden);
    for (let ep = 1; ep <= epochs; ep++) {
      let lossSum = 0;
      let correct = 0;

      const gw1 = Array.from({ length: hidden }, () => new Array<number>(ns).fill(0));
      const gb1 = new Array<number>(hidden).fill(0);
      const gw2 = new Array<number>(hidden).fill(0);
      let gb2 = 0;

      for (let i = 0; i < nTrain; i++) {
        const x = trainData.X[i];
        const target = trainData.y[i];

        for (let k = 0; k < hidden; k++) {
          let sum = b1[k];
          for (let j = 0; j < ns; j++) sum += w1[k][j] * x[j];
          hAct[k] = Math.tanh(sum);
        }
        let zOut = b2;
        for (let k = 0; k < hidden; k++) zOut += w2[k] * hAct[k];
        const p = sigmoid(zOut);

        const dOut = p - target;
        lossSum -=
          target * Math.log(Math.max(1e-7, p)) + (1 - target) * Math.log(Math.max(1e-7, 1 - p));
        if ((p >= 0.5 ? 1 : 0) === target) correct++;

        gb2 += dOut;
        for (let k = 0; k < hidden; k++) {
          gw2[k] += dOut * hAct[k];
          const dH = dOut * w2[k] * (1 - hAct[k] * hAct[k]);
          gb1[k] += dH;
          for (let j = 0; j < ns; j++) gw1[k][j] += dH * x[j];
        }
      }

      const step = (learningRate * 3.2) / nTrain;
      b2 -= step * gb2;
      for (let k = 0; k < hidden; k++) {
        w2[k] -= step * gw2[k];
        b1[k] -= step * gb1[k];
        for (let j = 0; j < ns; j++) w1[k][j] -= step * gw1[k][j];
      }

      epochsHistory.push({
        epoch: ep,
        loss: lossSum / nTrain,
        accuracy: correct / nTrain,
      });
    }

    // Effective input-gradient correlation template: w_eff = W2^T * W1 (around origin)
    learnedWeightsRaw = new Array<number>(ns).fill(0);
    for (let j = 0; j < ns; j++) {
      let s = 0;
      for (let k = 0; k < hidden; k++) s += w2[k] * w1[k][j];
      learnedWeightsRaw[j] = s;
    }

    predictNn = (x: number[]) => {
      let zOut = b2;
      for (let k = 0; k < hidden; k++) {
        let sum = b1[k];
        for (let j = 0; j < ns; j++) sum += w1[k][j] * x[j];
        zOut += w2[k] * Math.tanh(sum);
      }
      return zOut >= 0 ? 1 : 0;
    };
  }

  const nnNorm = normalizeVec(learnedWeightsRaw);
  const weightCosineSimilarity = cosineSimilarity(mfNorm, nnNorm);

  // Evaluate both receivers on the EXACT SAME unseen received signals
  let mfErrors = 0;
  let nnErrors = 0;
  let agreements = 0;
  const mfPreview: number[] = [];
  const nnPreview: number[] = [];
  const txPreview: number[] = [];

  for (let i = 0; i < testData.X.length; i++) {
    const x = testData.X[i];
    const t = testData.y[i];
    const pm = predictMf(x);
    const pn = predictNn(x);
    if (pm !== t) mfErrors++;
    if (pn !== t) nnErrors++;
    if (pm === pn) agreements++;
    if (i < 24) {
      txPreview.push(t);
      mfPreview.push(pm);
      nnPreview.push(pn);
    }
  }

  const theoryScheme: RxBerScheme =
    signalType === 'bask_sine'
      ? 'bask_coh'
      : signalType === 'bfsk_sine'
        ? 'bfsk_coh'
        : 'bpsk_coh';

  const sweepSnrs = [0, 2, 4, 6, 8, 10, 12];
  const sweep: NnSweepPoint[] = sweepSnrs.map((snr, idx) => {
    const td = generateDataset(
      800,
      signalType,
      s0,
      s1,
      snr,
      impairment,
      phaseOffsetDeg,
      seed + 900 + idx * 41
    );
    let em = 0;
    let en = 0;
    for (let i = 0; i < td.X.length; i++) {
      if (predictMf(td.X[i]) !== td.y[i]) em++;
      if (predictNn(td.X[i]) !== td.y[i]) en++;
    }
    return {
      ebN0Db: snr,
      theoryBer: computeRxTheoreticalBer(
        theoryScheme,
        snr,
        impairment === 'phase_offset' && signalType !== 'bpsk_rect' ? phaseOffsetDeg : 0
      ),
      mfBer: em / td.X.length,
      nnBer: en / td.X.length,
    };
  });

  const sampleIdx = Math.max(0, testData.y.indexOf(1));
  const explanationNote =
    impairment === 'awgn'
      ? `Under pure AWGN, the classical matched filter achieves the Bayes/Neyman-Pearson optimum. After ${epochs} epochs, the ${architecture === 'perceptron' ? 'linear perceptron' : 'MLP'} achieves cosine similarity ρ = ${weightCosineSimilarity.toFixed(3)} with h_MF[n] = s_1[n] − s_0[n], confirming it learns correlation detection directly from data.`
      : impairment === 'phase_offset'
        ? `With a ${phaseOffsetDeg}° phase mismatch, the static matched filter loses coherent projection energy by cos(${phaseOffsetDeg}°). The neural network adapts its learned weights directly to the shifted waveform to recover correlation gain.`
        : impairment === 'clipping'
          ? `Nonlinear front-end clipping violates the linear AWGN matched-filter assumption. Both receivers are tested on identical clipped signals; the MLP can bend decision surfaces around saturation artifacts.`
          : `Heavy-tailed impulsive spikes break Gaussian optimality of a linear correlator. An MLP with saturating tanh hidden units naturally dampens extreme sample outliers compared to an unbounded dot product.`;

  return {
    samplesPerSymbol: ns,
    epochsHistory,
    matchedFilterTemplate: mfNorm,
    nnLearnedWeights: nnNorm,
    weightCosineSimilarity,
    testTotalBits: testData.X.length,
    mfErrors,
    nnErrors,
    mfBer: mfErrors / testData.X.length,
    nnBer: nnErrors / testData.X.length,
    mfAccuracy: 1 - mfErrors / testData.X.length,
    nnAccuracy: 1 - nnErrors / testData.X.length,
    theoryBer: computeRxTheoreticalBer(
      theoryScheme,
      testEbN0Db,
      impairment === 'phase_offset' && signalType !== 'bpsk_rect' ? phaseOffsetDeg : 0
    ),
    agreementPct: (agreements / testData.X.length) * 100,
    disagreementCount: testData.X.length - agreements,
    txPreview,
    mfPreview,
    nnPreview,
    sampleRxWaveform: testData.X[sampleIdx] ?? s1,
    cleanBit1Template: s1,
    cleanBit0Template: s0,
    sweep,
    explanationNote,
  };
}

// ============================================================================
// TOPIC 3: COMPARATIVE BER PERFORMANCE (ASK/OOK, FSK, PSK, QAM)
// ============================================================================

export interface BerCurveSeries {
  scheme: RxBerScheme;
  label: string;
  color: string;
  dashed: boolean;
  ebN0Db: number[];
  theoreticalBer: number[];
  measuredBer: number[];
}

export interface BerPerformanceResult {
  focusScheme: RxBerScheme;
  ebN0Db: number;
  burstBits: number;
  focusMeasuredBer: number;
  focusTheoreticalBer: number;
  focusErrors: number;
  txFrameBits: number[];
  rxFrameBits: number[];
  frameErrors: number;
  cleanTrace: SignalData;
  noisyTrace: SignalData;
  idealConstellation: ConstellationPoint[];
  receivedConstellation: ConstellationPoint[];
  decisionThresholds: number[];
  series: BerCurveSeries[];
}

function simulateSchemeBitsBer(
  scheme: RxBerScheme,
  bits: number[],
  ebN0Db: number,
  seed: number
): { errors: number; rxBits: number[]; points: ConstellationPoint[] } {
  const gammaB = Math.pow(10, ebN0Db / 10);
  const k = RX_SCHEME_META[scheme].bitsPerSymbol;
  const eb = 1;
  const sigma = Math.sqrt(eb / (2 * gammaB)); // per real orthogonal dim
  const rng = createSeededRng(seed);
  const z = generateStandardNormalSamples(bits.length * 4, seed + 53);

  const rxBits: number[] = [];
  const points: ConstellationPoint[] = [];
  let errors = 0;

  if (scheme === 'bask_coh' || scheme === 'bask_noncoh') {
    const th =
      scheme === 'bask_coh' ? Math.SQRT1_2 : Math.min(1.15, Math.SQRT1_2 + sigma * sigma * 0.8);
    for (let i = 0; i < bits.length; i++) {
      const b = bits[i];
      const amp = b === 1 ? Math.SQRT2 : 0;
      const thRand = rng() * 2 * Math.PI;
      let stat = 0;
      let rI = 0;
      let rQ = 0;
      if (scheme === 'bask_coh') {
        rI = amp + sigma * z[i * 2];
        rQ = sigma * z[i * 2 + 1];
        stat = rI;
      } else {
        rI = amp * Math.cos(thRand) + sigma * z[i * 2];
        rQ = amp * Math.sin(thRand) + sigma * z[i * 2 + 1];
        stat = Math.hypot(rI, rQ);
      }
      const dec = stat >= th ? 1 : 0;
      rxBits.push(dec);
      if (dec !== b) errors++;
      if (points.length < 320) points.push({ i: rI, q: rQ, isError: dec !== b });
    }
    return { errors, rxBits, points };
  }

  if (scheme === 'bfsk_coh' || scheme === 'bfsk_noncoh') {
    for (let i = 0; i < bits.length; i++) {
      const b = bits[i];
      const s0 = b === 0 ? 1 : 0;
      const s1 = b === 1 ? 1 : 0;
      const thRand = rng() * 2 * Math.PI;
      let r0 = 0;
      let r1 = 0;
      if (scheme === 'bfsk_coh') {
        r0 = s0 + sigma * z[i * 2];
        r1 = s1 + sigma * z[i * 2 + 1];
      } else {
        r0 = Math.hypot(s0 * Math.cos(thRand) + sigma * z[i * 4], s0 * Math.sin(thRand) + sigma * z[i * 4 + 1]);
        r1 = Math.hypot(s1 * Math.cos(thRand) + sigma * z[i * 4 + 2], s1 * Math.sin(thRand) + sigma * z[i * 4 + 3]);
      }
      const dec = r1 > r0 ? 1 : 0;
      rxBits.push(dec);
      if (dec !== b) errors++;
      if (points.length < 320) points.push({ i: r0, q: r1, isError: dec !== b });
    }
    return { errors, rxBits, points };
  }

  if (scheme === 'bpsk_coh' || scheme === 'dpsk') {
    let prevBit = 1;
    let prevI = 1;
    let prevQ = 0;
    for (let i = 0; i < bits.length; i++) {
      const b = bits[i];
      if (scheme === 'bpsk_coh') {
        const rI = (b === 1 ? 1 : -1) + sigma * z[i * 2];
        const rQ = sigma * z[i * 2 + 1];
        const dec = rI >= 0 ? 1 : 0;
        rxBits.push(dec);
        if (dec !== b) errors++;
        if (points.length < 320) points.push({ i: rI, q: rQ, isError: dec !== b });
      } else {
        const curBit = b === 1 ? prevBit : -prevBit;
        const rI = curBit + sigma * z[i * 2];
        const rQ = sigma * z[i * 2 + 1];
        const dec = rI * prevI + rQ * prevQ >= 0 ? 1 : 0;
        rxBits.push(dec);
        if (dec !== b) errors++;
        if (points.length < 320) points.push({ i: rI, q: rQ, isError: dec !== b });
        prevBit = curBit;
        prevI = rI;
        prevQ = rQ;
      }
    }
    return { errors, rxBits, points };
  }

  if (scheme === 'qpsk_coh') {
    // Es = 2*Eb = 2 => each dim has amplitude 1, sigma = sqrt(Eb/(2*gammaB)) = sqrt(1/(2*gammaB))
    const scale = Math.SQRT1_2;
    const sigmaEs = Math.sqrt(1 / (2 * k * gammaB));
    for (let i = 0; i + 1 < bits.length; i += 2) {
      const b0 = bits[i];
      const b1 = bits[i + 1];
      const rI = (b0 === 1 ? scale : -scale) + sigmaEs * z[i];
      const rQ = (b1 === 1 ? scale : -scale) + sigmaEs * z[i + 1];
      const d0 = rI >= 0 ? 1 : 0;
      const d1 = rQ >= 0 ? 1 : 0;
      rxBits.push(d0, d1);
      const symErr = d0 !== b0 || d1 !== b1;
      if (d0 !== b0) errors++;
      if (d1 !== b1) errors++;
      if (points.length < 320) points.push({ i: rI, q: rQ, isError: symErr });
    }
    return { errors, rxBits, points };
  }

  if (scheme === 'psk8_coh') {
    const gray3 = [
      [0, 0, 0],
      [0, 0, 1],
      [0, 1, 1],
      [0, 1, 0],
      [1, 1, 0],
      [1, 1, 1],
      [1, 0, 1],
      [1, 0, 0],
    ];
    const sigmaEs = Math.sqrt(1 / (2 * k * gammaB));
    for (let i = 0; i + 2 < bits.length; i += 3) {
      const b0 = bits[i];
      const b1 = bits[i + 1];
      const b2 = bits[i + 2];
      const idx = gray3.findIndex((g) => g[0] === b0 && g[1] === b1 && g[2] === b2);
      const ang = (2 * Math.PI * Math.max(0, idx)) / 8;
      const rI = Math.cos(ang) + sigmaEs * z[i];
      const rQ = Math.sin(ang) + sigmaEs * z[i + 1];
      let rxAng = Math.atan2(rQ, rI);
      if (rxAng < 0) rxAng += 2 * Math.PI;
      const decIdx = Math.round((rxAng / (2 * Math.PI)) * 8) % 8;
      const dec = gray3[decIdx];
      rxBits.push(dec[0], dec[1], dec[2]);
      const symErr = dec[0] !== b0 || dec[1] !== b1 || dec[2] !== b2;
      if (dec[0] !== b0) errors++;
      if (dec[1] !== b1) errors++;
      if (dec[2] !== b2) errors++;
      if (points.length < 320) points.push({ i: rI, q: rQ, isError: symErr });
    }
    return { errors, rxBits, points };
  }

  // Square Gray-coded M-QAM (16, 64, 256) normalized to Es = 1
  const M = scheme === 'qam16_coh' ? 16 : scheme === 'qam64_coh' ? 64 : 256;
  const sideBits = k / 2;
  const levels = Math.sqrt(M);
  const norm = Math.sqrt((2 * (M - 1)) / 3);
  const sigmaEs = Math.sqrt(1 / (2 * k * gammaB));

  const binaryToGray = (n: number) => n ^ (n >> 1);
  const grayToBinary = (g: number) => {
    let n = g;
    for (let shift = 1; shift < 8; shift <<= 1) n ^= n >> shift;
    return n;
  };
  const sliceLevel = (val: number): number => {
    const scaled = val * norm;
    const rawIdx = Math.round((scaled + (levels - 1)) / 2);
    return Math.max(0, Math.min(levels - 1, rawIdx));
  };

  for (let i = 0; i + k - 1 < bits.length; i += k) {
    let gI = 0;
    let gQ = 0;
    for (let b = 0; b < sideBits; b++) {
      gI = (gI << 1) | bits[i + b];
      gQ = (gQ << 1) | bits[i + sideBits + b];
    }
    const lvlI = grayToBinary(gI);
    const lvlQ = grayToBinary(gQ);
    const sI = (2 * lvlI - (levels - 1)) / norm;
    const sQ = (2 * lvlQ - (levels - 1)) / norm;
    const rI = sI + sigmaEs * z[i];
    const rQ = sQ + sigmaEs * z[i + 1];

    const decG_I = binaryToGray(sliceLevel(rI));
    const decG_Q = binaryToGray(sliceLevel(rQ));
    let symErr = false;
    for (let b = 0; b < sideBits; b++) {
      const dBit = (decG_I >> (sideBits - 1 - b)) & 1;
      rxBits.push(dBit);
      if (dBit !== bits[i + b]) {
        errors++;
        symErr = true;
      }
    }
    for (let b = 0; b < sideBits; b++) {
      const dBit = (decG_Q >> (sideBits - 1 - b)) & 1;
      rxBits.push(dBit);
      if (dBit !== bits[i + sideBits + b]) {
        errors++;
        symErr = true;
      }
    }
    if (points.length < 320) points.push({ i: rI, q: rQ, isError: symErr });
  }

  return { errors, rxBits, points };
}

export function runBerPerformanceLab(options: {
  focusScheme: RxBerScheme;
  comparedSchemes: RxBerScheme[];
  ebN0Db: number;
  burstBits: number;
  seed: number;
}): BerPerformanceResult {
  const { focusScheme, comparedSchemes, ebN0Db, burstBits, seed } = options;
  const activeBurstBits = generatePrbsBits(burstBits, seed + 211);
  const frameBits = generatePrbsBits(16, seed + 307);

  const focusBurst = simulateSchemeBitsBer(focusScheme, activeBurstBits, ebN0Db, seed + 401);
  const focusFrame = simulateSchemeBitsBer(focusScheme, frameBits, ebN0Db, seed + 409);

  // Build visible waveform trace for first 12 bits (passband carrier)
  const spb = 24;
  const tArr: number[] = [];
  const cleanArr: number[] = [];
  const noisyArr: number[] = [];
  const gammaB = Math.pow(10, ebN0Db / 10);
  const sampleSigma = Math.sqrt(spb / (4 * gammaB));
  const noiseW = generateStandardNormalSamples(12 * spb, seed + 613);
  for (let b = 0; b < 12; b++) {
    const bit = frameBits[b];
    for (let s = 0; s < spb; s++) {
      const frac = s / spb;
      const idx = b * spb + s;
      let val = 0;
      if (focusScheme === 'bask_coh' || focusScheme === 'bask_noncoh') {
        val = bit === 1 ? Math.SQRT2 * Math.cos(2 * Math.PI * 2 * frac) : 0;
      } else if (focusScheme === 'bfsk_coh' || focusScheme === 'bfsk_noncoh') {
        val = Math.cos(2 * Math.PI * (bit === 1 ? 3 : 1) * frac);
      } else {
        val = (bit === 1 ? 1 : -1) * Math.cos(2 * Math.PI * 2 * frac);
      }
      tArr.push((idx / spb) * 1.0); // ms (1 ms/bit)
      cleanArr.push(val);
      noisyArr.push(val + sampleSigma * noiseW[idx] * 0.45);
    }
  }

  // Constellation reference points
  let idealConstellation: ConstellationPoint[] = [];
  let decisionThresholds: number[] = [0];
  if (focusScheme === 'bask_coh' || focusScheme === 'bask_noncoh') {
    const tbl = getConstellationTable('bask');
    idealConstellation = tbl.entries.map((e) => ({ i: e.i, q: e.q, label: e.label }));
    decisionThresholds = tbl.thresholds;
  } else if (focusScheme === 'bfsk_coh' || focusScheme === 'bfsk_noncoh') {
    const tbl = getConstellationTable('bfsk');
    idealConstellation = tbl.entries.map((e) => ({ i: e.i, q: e.q, label: e.label }));
    decisionThresholds = [];
  } else if (focusScheme === 'bpsk_coh' || focusScheme === 'dpsk') {
    const tbl = getConstellationTable('bpsk');
    idealConstellation = tbl.entries.map((e) => ({ i: e.i, q: e.q, label: e.label }));
    decisionThresholds = [0];
  } else if (focusScheme === 'qpsk_coh') {
    const tbl = getConstellationTable('qpsk');
    idealConstellation = tbl.entries.map((e) => ({ i: e.i, q: e.q, label: e.label }));
    decisionThresholds = [0];
  } else if (focusScheme === 'psk8_coh') {
    const labels = ['000', '001', '011', '010', '110', '111', '101', '100'];
    idealConstellation = labels.map((lbl, idx) => ({
      i: Math.cos((2 * Math.PI * idx) / 8),
      q: Math.sin((2 * Math.PI * idx) / 8),
      label: lbl,
    }));
    decisionThresholds = [];
  } else if (focusScheme === 'qam16_coh') {
    const tbl = getConstellationTable('qam16');
    idealConstellation = tbl.entries.map((e) => ({ i: e.i, q: e.q, label: e.label }));
    decisionThresholds = tbl.thresholds;
  } else if (focusScheme === 'qam64_coh' || focusScheme === 'qam256_coh') {
    const M = focusScheme === 'qam64_coh' ? 64 : 256;
    const levels = Math.sqrt(M);
    const norm = Math.sqrt((2 * (M - 1)) / 3);
    idealConstellation = [];
    for (let li = 0; li < levels; li++) {
      for (let lq = 0; lq < levels; lq++) {
        idealConstellation.push({
          i: (2 * li - (levels - 1)) / norm,
          q: (2 * lq - (levels - 1)) / norm,
        });
      }
    }
    const thList: number[] = [];
    for (let li = 0; li < levels - 1; li++) {
      thList.push((2 * li - (levels - 2)) / norm);
    }
    decisionThresholds = thList;
  } else {
    idealConstellation = [];
    decisionThresholds = [0];
  }

  const snrGrid = [0, 2, 4, 6, 8, 10, 12, 14, 16];
  const sweepBitsCount = Math.min(burstBits, 1536);
  const sweepBits = generatePrbsBits(sweepBitsCount, seed + 701);

  const series: BerCurveSeries[] = comparedSchemes.map((sch, sIdx) => {
    const meta = RX_SCHEME_META[sch];
    const theory: number[] = [];
    const meas: number[] = [];
    snrGrid.forEach((snr, idx) => {
      theory.push(computeRxTheoreticalBer(sch, snr));
      const sim = simulateSchemeBitsBer(sch, sweepBits, snr, seed + 800 + sIdx * 97 + idx * 17);
      meas.push(sim.errors / sim.rxBits.length);
    });
    return {
      scheme: sch,
      label: meta.shortLabel,
      color: meta.color,
      dashed: meta.detection === 'Non-Coherent',
      ebN0Db: snrGrid,
      theoreticalBer: theory,
      measuredBer: meas,
    };
  });

  const frameErrors = frameBits.reduce(
    (acc, b, idx) => acc + (focusFrame.rxBits[idx] !== undefined && focusFrame.rxBits[idx] !== b ? 1 : 0),
    0
  );

  return {
    focusScheme,
    ebN0Db,
    burstBits: focusBurst.rxBits.length,
    focusMeasuredBer: focusBurst.rxBits.length > 0 ? focusBurst.errors / focusBurst.rxBits.length : 0,
    focusTheoreticalBer: computeRxTheoreticalBer(focusScheme, ebN0Db),
    focusErrors: focusBurst.errors,
    txFrameBits: frameBits.slice(0, focusFrame.rxBits.length),
    rxFrameBits: focusFrame.rxBits,
    frameErrors,
    cleanTrace: {
      samples: cleanArr,
      samplingRate: spb * 1000,
      time: tArr,
      signalType: 'am_conventional',
      label: `Clean ${RX_SCHEME_META[focusScheme].shortLabel}`,
      unit: 'V',
      parameters: {},
    },
    noisyTrace: {
      samples: noisyArr,
      samplingRate: spb * 1000,
      time: tArr,
      signalType: 'channel_output',
      label: `Noisy Rx (Eb/N0=${ebN0Db} dB)`,
      unit: 'V',
      parameters: {},
    },
    idealConstellation,
    receivedConstellation: focusBurst.points,
    decisionThresholds,
    series,
  };
}

// ============================================================================
// TOPIC 4: BANDWIDTH-POWER TRADE-OFFS & SHANNON LIMIT
// ============================================================================

export interface BandwidthPowerRow {
  scheme: RxBerScheme;
  label: string;
  shortLabel: string;
  orderM: number;
  bitsPerSymbol: number;
  symbolRateMbaud: number;
  bandwidthMhz: number;
  spectralEfficiencyBpsHz: number;
  requiredEbN0Db: number;
  requiredSnrDb: number; // Eb/N0 + 10*log10(eta)
  shannonLimitDb: number;
  gapToShannonDb: number;
  relativePowerDbVsBpsk: number;
  envelope: 'Varying' | 'Constant';
  complexity: 'Low' | 'Moderate' | 'High';
  color: string;
}

export function computeBandwidthPowerTradeoffs(options: {
  bitRateMbps: number;
  targetBer: number;
  rollOffAlpha: number;
}): {
  rows: BandwidthPowerRow[];
  shannonCurveX: number[]; // Eb/N0 (dB)
  shannonCurveY: number[]; // Spectral efficiency (bits/s/Hz)
} {
  const { bitRateMbps, targetBer, rollOffAlpha } = options;
  const order: RxBerScheme[] = [
    'bask_coh',
    'bask_noncoh',
    'bfsk_coh',
    'bfsk_noncoh',
    'bpsk_coh',
    'dpsk',
    'qpsk_coh',
    'psk8_coh',
    'qam16_coh',
    'qam64_coh',
    'qam256_coh',
  ];

  const bpskReq = solveRequiredEbN0Db('bpsk_coh', targetBer);

  const rows: BandwidthPowerRow[] = order.map((id) => {
    const meta = RX_SCHEME_META[id];
    const k = meta.bitsPerSymbol;
    const rsMbaud = bitRateMbps / k;
    // Raised-cosine passband bandwidth B = Rs * (1 + alpha) for linear ASK/PSK/QAM;
    // For orthogonal BFSK with tone spacing Δf = Rs (or 0.5*Rs coherent), use Carson-style 2*Rs + alpha*Rs ≈ (2+alpha)*Rb.
    const bwMhz =
      meta.family === 'FSK'
        ? bitRateMbps * (id === 'bfsk_coh' ? 1.5 + rollOffAlpha : 2.0 + rollOffAlpha)
        : rsMbaud * (1 + rollOffAlpha);
    const eta = bitRateMbps / bwMhz;
    const reqEbN0Db = solveRequiredEbN0Db(id, targetBer);
    const reqSnrDb = reqEbN0Db + 10 * Math.log10(eta);
    const shanDb = shannonEbN0LimitDb(eta);

    return {
      scheme: id,
      label: meta.label,
      shortLabel: meta.shortLabel,
      orderM: meta.orderM,
      bitsPerSymbol: k,
      symbolRateMbaud: rsMbaud,
      bandwidthMhz: bwMhz,
      spectralEfficiencyBpsHz: eta,
      requiredEbN0Db: reqEbN0Db,
      requiredSnrDb: reqSnrDb,
      shannonLimitDb: shanDb,
      gapToShannonDb: reqEbN0Db - shanDb,
      relativePowerDbVsBpsk: reqEbN0Db - bpskReq,
      envelope: meta.envelope,
      complexity:
        meta.detection === 'Non-Coherent'
          ? 'Low'
          : meta.orderM <= 4
            ? 'Moderate'
            : 'High',
      color: meta.color,
    };
  });

  const shannonCurveX: number[] = [];
  const shannonCurveY: number[] = [];
  for (let eta = 0.2; eta <= 8.0; eta += 0.2) {
    shannonCurveX.push(shannonEbN0LimitDb(eta));
    shannonCurveY.push(eta);
  }

  return { rows, shannonCurveX, shannonCurveY };
}

// ============================================================================
// TOPIC 5: REAL-WORLD APPLICATIONS & SCENARIO MATCHER
// ============================================================================

export interface RealWorldApplicationCard {
  id: string;
  system: string;
  standard: string;
  modulations: string;
  primaryFamily: 'ASK' | 'FSK' | 'PSK' | 'QAM';
  typicalSnrRange: string;
  typicalBandwidth: string;
  whyChosen: string;
  receiverType: string;
  tradeOff: string;
}

export const REAL_WORLD_APPLICATIONS: RealWorldApplicationCard[] = [
  {
    id: 'rfid',
    system: 'RFID Tags & Wireless Remotes',
    standard: 'ISO 14443 / UHF Gen2 / 433 MHz Keyfobs',
    modulations: 'ASK / OOK (with Manchester / Miller)',
    primaryFamily: 'ASK',
    typicalSnrRange: '10 – 25 dB (short range)',
    typicalBandwidth: '20 kHz – 500 kHz',
    whyChosen:
      'Ultra-low-cost passive envelope detector (single diode + RC) runs on microwatts harvested from the RF carrier without a local oscillator.',
    receiverType: 'Non-coherent envelope detector',
    tradeOff: 'Poor noise immunity and sensitivity to amplitude fading, acceptable at short distances.',
  },
  {
    id: 'bluetooth',
    system: 'Bluetooth Classic / BLE & Modems',
    standard: 'IEEE 802.15.1 (GFSK) / Bell 202 / V.22bis',
    modulations: 'GFSK / BFSK / CPFSK (and 8-DPSK / π/4-DQPSK in EDR)',
    primaryFamily: 'FSK',
    typicalSnrRange: '8 – 18 dB',
    typicalBandwidth: '1 MHz – 2 MHz (BLE/BR)',
    whyChosen:
      'Constant-envelope frequency shift tolerates cheap nonlinear Class-C power amplifiers and simplifies frequency-discriminator / non-coherent demodulation.',
    receiverType: 'Non-coherent limiter-discriminator or correlator',
    tradeOff: 'Wider occupied bandwidth per bit than PSK/QAM, trading spectrum for battery life and low PA cost.',
  },
  {
    id: 'satcom',
    system: 'Satellite & Deep-Space Links',
    standard: 'DVB-S2 / CCSDS / GPS L1',
    modulations: 'BPSK, QPSK, 8-PSK, 16/32-APSK',
    primaryFamily: 'PSK',
    typicalSnrRange: '−2 dB to 16 dB (power-limited)',
    typicalBandwidth: '1 MHz – 72 MHz transponders',
    whyChosen:
      'Near-constant envelope prevents AM-to-AM/AM-to-PM distortion in saturated satellite TWTA/SSPA amplifiers while maximizing power efficiency near the Shannon limit.',
    receiverType: 'Coherent matched filter + Costas/PLL + LDPC',
    tradeOff: 'Requires carrier/phase recovery loops and strong FEC at low SNR.',
  },
  {
    id: 'cellular',
    system: 'Cellular Networks (4G LTE & 5G NR)',
    standard: '3GPP Release 15–18 (OFDMA)',
    modulations: 'QPSK, 16-QAM, 64-QAM, 256-QAM (+ 1024-QAM DL)',
    primaryFamily: 'QAM',
    typicalSnrRange: '0 – 32 dB (cell-edge to line-of-sight)',
    typicalBandwidth: '5 MHz – 100 MHz (FR1), up to 400 MHz (FR2)',
    whyChosen:
      'High spectral efficiency packs 2–10 bits/subcarrier inside expensive licensed spectrum; AMC drops back to QPSK at cell edge for reliability.',
    receiverType: 'Coherent OFDM FFT + MMSE/ML + LDPC/Turbo',
    tradeOff: 'High PAPR demands linear amplifiers with back-off and precise channel estimation.',
  },
  {
    id: 'wifi',
    system: 'Wi-Fi Local Wireless LAN',
    standard: 'IEEE 802.11a/n/ac/ax (Wi-Fi 6) / 11be (Wi-Fi 7)',
    modulations: 'BPSK, QPSK, 16-QAM, 64-QAM, 256-QAM, 1024/4096-QAM',
    primaryFamily: 'QAM',
    typicalSnrRange: '4 – 40 dB (high indoor SNR)',
    typicalBandwidth: '20 / 40 / 80 / 160 / 320 MHz',
    whyChosen:
      'Short-range indoor links enjoy high SNR, letting 1024-QAM/4096-QAM achieve multi-Gbps rates through multi-carrier OFDM with adaptive per-packet MCS.',
    receiverType: 'Coherent OFDM + pilot phase tracking + BCC/LDPC',
    tradeOff: 'Very tight constellation spacing requires ultra-low EVM, phase noise, and linear front-end.',
  },
];

export type AppPriority = 'low_cost' | 'power_limited' | 'constant_env' | 'max_throughput';

export function recommendSchemeForScenario(options: {
  priority: AppPriority;
  availableSnrDb: number;
  channelBandwidthMhz: number;
}): {
  recommended: RxBerScheme;
  title: string;
  achievableRateMbps: number;
  rationale: string;
  realWorldMatch: string;
} {
  const { priority, availableSnrDb, channelBandwidthMhz } = options;

  if (priority === 'low_cost') {
    const rec: RxBerScheme = availableSnrDb >= 13 ? 'bask_noncoh' : 'bfsk_noncoh';
    const eff = rec === 'bask_noncoh' ? 0.8 : 0.45;
    return {
      recommended: rec,
      title: RX_SCHEME_META[rec].label,
      achievableRateMbps: channelBandwidthMhz * eff,
      rationale:
        rec === 'bask_noncoh'
          ? 'At moderate-to-high SNR, OOK envelope detection minimizes hardware cost (no LO or phase tracker needed).'
          : 'When SNR is modest and low cost matters, non-coherent BFSK avoids threshold sensitivity to fading.',
      realWorldMatch: rec === 'bask_noncoh' ? 'RFID / 433 MHz remotes' : 'Sub-GHz sensors / BLE',
    };
  }

  if (priority === 'constant_env') {
    const rec: RxBerScheme =
      availableSnrDb >= 15 ? 'psk8_coh' : availableSnrDb >= 8 ? 'qpsk_coh' : 'bfsk_noncoh';
    const eff = rec === 'psk8_coh' ? 2.4 : rec === 'qpsk_coh' ? 1.6 : 0.45;
    return {
      recommended: rec,
      title: RX_SCHEME_META[rec].label,
      achievableRateMbps: channelBandwidthMhz * eff,
      rationale:
        'Constant-envelope modulation allows efficient nonlinear/saturated power amplifiers without spectral regrowth.',
      realWorldMatch: rec === 'bfsk_noncoh' ? 'Bluetooth / ISM telemetry' : 'Satellite TWTA / microwave links',
    };
  }

  if (priority === 'power_limited') {
    const rec: RxBerScheme = availableSnrDb >= 11 ? 'qpsk_coh' : 'bpsk_coh';
    const eff = rec === 'qpsk_coh' ? 1.6 : 0.8;
    return {
      recommended: rec,
      title: RX_SCHEME_META[rec].label,
      achievableRateMbps: channelBandwidthMhz * eff,
      rationale:
        'Coherent BPSK and QPSK share the best energy-per-bit BER curve Q(√(2Eb/N0)) among uncoded bandpass schemes.',
      realWorldMatch: 'Deep-space CCSDS / GPS / Satellite uplinks',
    };
  }

  // max_throughput: select highest order scheme supported near BER ~ 1e-4 (uncoded)
  const candidates: RxBerScheme[] = ['qam256_coh', 'qam64_coh', 'qam16_coh', 'qpsk_coh', 'bpsk_coh'];
  let chosen: RxBerScheme = 'bpsk_coh';
  for (const c of candidates) {
    const meta = RX_SCHEME_META[c];
    const reqSnr = solveRequiredEbN0Db(c, 1e-4) + 10 * Math.log10(meta.bitsPerSymbol / 1.2);
    if (availableSnrDb >= reqSnr) {
      chosen = c;
      break;
    }
  }
  const eta = RX_SCHEME_META[chosen].bitsPerSymbol / 1.2;
  return {
    recommended: chosen,
    title: RX_SCHEME_META[chosen].label,
    achievableRateMbps: channelBandwidthMhz * eta,
    rationale: `At ${availableSnrDb.toFixed(1)} dB SNR, ${RX_SCHEME_META[chosen].shortLabel} maximizes bits/s/Hz while meeting ~10⁻⁴ uncoded BER (α = 0.2).`,
    realWorldMatch: chosen.includes('qam') ? 'Wi-Fi 6/7 & 4G/5G NR' : 'Cell-edge LTE/5G fallback',
  };
}

// ============================================================================
// TOPIC 6: ADAPTIVE MODULATION AND CODING (AMC)
// ============================================================================

export interface AmcMcsEntry {
  index: number;
  name: string;
  scheme: RxBerScheme;
  modulationLabel: string;
  bitsPerSymbol: number;
  codeRate: number;
  codingGainDb: number; // Parametric LDPC/Turbo abstraction coding gain
  spectralEffBpsHz: number; // k * codeRate (before CP/pilot overhead)
  minRequiredSnrDb: number; // Calculated for target post-FEC BER
}

export type AmcChannelProfile = 'static' | 'mobile_fading' | 'distance_walk' | 'burst_shadowing';

export interface AmcSlotPoint {
  slot: number;
  timeMs: number;
  trueSnrDb: number;
  estimatedSnrDb: number;
  selectedMcs: number;
  throughputMbps: number;
  fixedBaselineMbps: number;
  shannonMbps: number;
  blerEstimate: number;
  isOutage: boolean;
}

export interface AmcSimulationResult {
  mcsTable: AmcMcsEntry[];
  activeMcsIndex: number;
  activeMcs: AmcMcsEntry;
  instantThroughputMbps: number;
  shannonAtCurrentSnrMbps: number;
  slots: AmcSlotPoint[];
  avgAmcThroughputMbps: number;
  avgFixedThroughputMbps: number;
  outageRatePct: number;
  fixedOutageRatePct: number;
  mcsSwitchCount: number;
  // Staircase curve: Throughput vs SNR (0..32 dB)
  curveSnrDb: number[];
  curveAmcMbps: number[];
  curveFixedMbps: number[];
  curveShannonMbps: number[];
  efficiencyFactor: number;
}

const BASE_MCS_DEFS: {
  name: string;
  scheme: RxBerScheme;
  codeRate: number;
  codingGainDb: number;
}[] = [
  { name: 'MCS 0 · BPSK 1/2', scheme: 'bpsk_coh', codeRate: 0.5, codingGainDb: 5.5 },
  { name: 'MCS 1 · QPSK 1/2', scheme: 'qpsk_coh', codeRate: 0.5, codingGainDb: 5.5 },
  { name: 'MCS 2 · QPSK 3/4', scheme: 'qpsk_coh', codeRate: 0.75, codingGainDb: 4.0 },
  { name: 'MCS 3 · 16-QAM 1/2', scheme: 'qam16_coh', codeRate: 0.5, codingGainDb: 5.2 },
  { name: 'MCS 4 · 16-QAM 3/4', scheme: 'qam16_coh', codeRate: 0.75, codingGainDb: 3.8 },
  { name: 'MCS 5 · 64-QAM 2/3', scheme: 'qam64_coh', codeRate: 2 / 3, codingGainDb: 4.2 },
  { name: 'MCS 6 · 64-QAM 5/6', scheme: 'qam64_coh', codeRate: 5 / 6, codingGainDb: 3.0 },
  { name: 'MCS 7 · 256-QAM 3/4', scheme: 'qam256_coh', codeRate: 0.75, codingGainDb: 3.6 },
  { name: 'MCS 8 · 256-QAM 5/6', scheme: 'qam256_coh', codeRate: 5 / 6, codingGainDb: 2.6 },
];

export function buildAmcMcsTable(targetBer: number): AmcMcsEntry[] {
  return BASE_MCS_DEFS.map((def, idx) => {
    const meta = RX_SCHEME_META[def.scheme];
    const eff = meta.bitsPerSymbol * def.codeRate;
    const uncodedReqEbN0 = solveRequiredEbN0Db(def.scheme, targetBer);
    // SNR = Eb/N0_coded + 10*log10(k * R)
    const minRequiredSnrDb = uncodedReqEbN0 - def.codingGainDb + 10 * Math.log10(eff);
    return {
      index: idx,
      name: def.name,
      scheme: def.scheme,
      modulationLabel: meta.shortLabel,
      bitsPerSymbol: meta.bitsPerSymbol,
      codeRate: def.codeRate,
      codingGainDb: def.codingGainDb,
      spectralEffBpsHz: eff,
      minRequiredSnrDb,
    };
  });
}

function estimateCodedBer(mcs: AmcMcsEntry, snrDb: number): number {
  const effectiveEbN0Db =
    snrDb - 10 * Math.log10(mcs.spectralEffBpsHz) + mcs.codingGainDb;
  return computeRxTheoreticalBer(mcs.scheme, effectiveEbN0Db);
}

export function runAmcSimulation(options: {
  meanSnrDb: number;
  bandwidthMhz: number;
  targetBer: number;
  overheadPct: number;
  hysteresisDb: number;
  feedbackDelaySlots: number;
  fixedMcsIndex: number;
  profile: AmcChannelProfile;
  seed: number;
}): AmcSimulationResult {
  const {
    meanSnrDb,
    bandwidthMhz,
    targetBer,
    overheadPct,
    hysteresisDb,
    feedbackDelaySlots,
    fixedMcsIndex,
    profile,
    seed,
  } = options;

  const mcsTable = buildAmcMcsTable(targetBer);
  const efficiencyFactor = Math.max(0.4, 1 - overheadPct / 100);

  const selectMcsForSnr = (snr: number, prevIdx: number | null): number => {
    // Pick highest MCS whose required SNR <= snr (apply hysteresis if stepping up)
    let best = -1;
    for (let i = 0; i < mcsTable.length; i++) {
      const margin = prevIdx !== null && i > prevIdx ? hysteresisDb : 0;
      if (snr >= mcsTable[i].minRequiredSnrDb + margin) {
        best = i;
      }
    }
    return best; // -1 means outage / link drop
  };

  const activeMcsIdxRaw = Math.max(0, selectMcsForSnr(meanSnrDb, null));
  const activeMcs = mcsTable[activeMcsIdxRaw];
  const activeIsOutage = meanSnrDb < mcsTable[0].minRequiredSnrDb;
  const instantThroughputMbps = activeIsOutage
    ? 0
    : bandwidthMhz * efficiencyFactor * activeMcs.spectralEffBpsHz;
  const shannonAtCurrentSnrMbps =
    bandwidthMhz * Math.log2(1 + Math.pow(10, meanSnrDb / 10));

  // Simulate 60 transmission time slots (TTIs, 1 ms each)
  const numSlots = 60;
  const rng = createSeededRng(seed + 419);
  const trueSnrs: number[] = [];
  for (let t = 0; t < numSlots; t++) {
    let s = meanSnrDb;
    if (profile === 'mobile_fading') {
      s =
        meanSnrDb +
        7.5 * Math.sin((2 * Math.PI * t) / 22) +
        3.2 * Math.cos((2 * Math.PI * t) / 9 + 0.7) +
        (rng() - 0.5) * 1.5;
    } else if (profile === 'distance_walk') {
      // Moves from cell center (+10 dB) to edge (-10 dB) and back
      s = meanSnrDb + 12 * Math.cos((2 * Math.PI * t) / 59) + (rng() - 0.5) * 1.0;
    } else if (profile === 'burst_shadowing') {
      const drop = t >= 18 && t <= 28 ? -12 : t >= 42 && t <= 47 ? -9 : 2.5;
      s = meanSnrDb + drop + (rng() - 0.5) * 1.8;
    } else {
      s = meanSnrDb + (rng() - 0.5) * 0.6;
    }
    trueSnrs.push(Math.max(-4, Math.min(34, s)));
  }

  const fixedMcs = mcsTable[Math.min(mcsTable.length - 1, Math.max(0, fixedMcsIndex))];
  const slots: AmcSlotPoint[] = [];
  let lastMcs: number | null = null;
  let mcsSwitchCount = 0;
  let sumAmc = 0;
  let sumFixed = 0;
  let amcOutages = 0;
  let fixedOutages = 0;

  for (let t = 0; t < numSlots; t++) {
    const measIdx = Math.max(0, t - feedbackDelaySlots);
    const estSnr = trueSnrs[measIdx];
    const selIdx = selectMcsForSnr(estSnr, lastMcs);
    if (lastMcs !== null && selIdx !== lastMcs) mcsSwitchCount++;
    lastMcs = selIdx;

    const trueSnr = trueSnrs[t];
    let amcMbps = 0;
    let blerEst = 1;
    let isOutage = false;

    if (selIdx < 0) {
      isOutage = true;
      amcOutages++;
    } else {
      const mcs = mcsTable[selIdx];
      const ber = estimateCodedBer(mcs, trueSnr);
      // Approximate 1000-bit transport block error rate
      blerEst = 1 - Math.pow(1 - Math.min(0.5, ber), 1000);
      const rawRate = bandwidthMhz * efficiencyFactor * mcs.spectralEffBpsHz;
      // Goodput accounts for HARQ retransmissions when BLER rises
      amcMbps = rawRate * Math.max(0, 1 - blerEst);
      if (blerEst > 0.5) isOutage = true;
    }

    const fixedBer = estimateCodedBer(fixedMcs, trueSnr);
    const fixedBler = 1 - Math.pow(1 - Math.min(0.5, fixedBer), 1000);
    const fixedMbps =
      bandwidthMhz * efficiencyFactor * fixedMcs.spectralEffBpsHz * Math.max(0, 1 - fixedBler);
    if (trueSnr < fixedMcs.minRequiredSnrDb) fixedOutages++;

    sumAmc += amcMbps;
    sumFixed += fixedMbps;

    slots.push({
      slot: t,
      timeMs: t,
      trueSnrDb: trueSnr,
      estimatedSnrDb: estSnr,
      selectedMcs: selIdx,
      throughputMbps: amcMbps,
      fixedBaselineMbps: fixedMbps,
      shannonMbps: bandwidthMhz * Math.log2(1 + Math.pow(10, trueSnr / 10)),
      blerEstimate: blerEst,
      isOutage,
    });
  }

  // Static SNR -> Throughput staircase curve (0 to 32 dB)
  const curveSnrDb: number[] = [];
  const curveAmcMbps: number[] = [];
  const curveFixedMbps: number[] = [];
  const curveShannonMbps: number[] = [];
  for (let s = -2; s <= 32; s += 1) {
    curveSnrDb.push(s);
    const idx = selectMcsForSnr(s, null);
    curveAmcMbps.push(
      idx >= 0 ? bandwidthMhz * efficiencyFactor * mcsTable[idx].spectralEffBpsHz : 0
    );
    const fBer = estimateCodedBer(fixedMcs, s);
    const fBler = 1 - Math.pow(1 - Math.min(0.5, fBer), 1000);
    curveFixedMbps.push(
      bandwidthMhz * efficiencyFactor * fixedMcs.spectralEffBpsHz * Math.max(0, 1 - fBler)
    );
    curveShannonMbps.push(bandwidthMhz * Math.log2(1 + Math.pow(10, s / 10)));
  }

  return {
    mcsTable,
    activeMcsIndex: activeIsOutage ? -1 : activeMcs.index,
    activeMcs,
    instantThroughputMbps,
    shannonAtCurrentSnrMbps,
    slots,
    avgAmcThroughputMbps: sumAmc / numSlots,
    avgFixedThroughputMbps: sumFixed / numSlots,
    outageRatePct: (amcOutages / numSlots) * 100,
    fixedOutageRatePct: (fixedOutages / numSlots) * 100,
    mcsSwitchCount,
    curveSnrDb,
    curveAmcMbps,
    curveFixedMbps,
    curveShannonMbps,
    efficiencyFactor,
  };
}
