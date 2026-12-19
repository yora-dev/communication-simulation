import React, { useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { BlockDiagramCard, type DiagramNode } from '../components/BlockDiagramCard';
import { ConstellationPlot } from '../components/ConstellationPlot';
import { SelectControl, SliderControl } from '../components/ControlDeck';
import { MeasurementsPanel } from '../components/MeasurementsPanel';
import { SignalPlot, type PlotTrace } from '../components/SignalPlot';
import {
  REAL_WORLD_APPLICATIONS,
  RX_SCHEME_META,
  computeBandwidthPowerTradeoffs,
  recommendSchemeForScenario,
  runAmcSimulation,
  runBerPerformanceLab,
  runDetectionComparison,
  runMatchedFilterVsNn,
  shannonEbN0LimitDb,
  type AmcChannelProfile,
  type AppPriority,
  type DetectionHistogramBin,
  type DetectionScheme,
  type NnArchitecture,
  type NnImpairment,
  type NnSignalType,
  type RxBerScheme,
} from '../digital/chapter6Reception';

type Chapter6Tab =
  | 'detection'
  | 'matched_ai'
  | 'ber_lab'
  | 'tradeoffs'
  | 'applications'
  | 'amc';

const TAB_ITEMS: { id: Chapter6Tab; label: string }[] = [
  { id: 'detection', label: '1. Detection Methods' },
  { id: 'matched_ai', label: '2. Matched Filter & AI' },
  { id: 'ber_lab', label: '3. BER Performance' },
  { id: 'tradeoffs', label: '4. BW–Power Trade-offs' },
  { id: 'applications', label: '5. Real-World Apps' },
  { id: 'amc', label: '6. Adaptive Mod & Coding' },
];

const BER_COMPARE_OPTIONS: RxBerScheme[] = [
  'bask_coh',
  'bask_noncoh',
  'bfsk_coh',
  'bfsk_noncoh',
  'bpsk_coh',
  'dpsk',
  'qpsk_coh',
  'psk8_coh',
  'qam16_coh',
];

const ALL_FOCUS_SCHEMES: RxBerScheme[] = [
  ...BER_COMPARE_OPTIONS,
  'qam64_coh',
  'qam256_coh',
];

function safeLog10Ber(ber: number, floor = 1e-6): number {
  return Math.log10(Math.max(floor, Math.min(0.5, ber)));
}

function fmtBer(ber: number): string {
  if (!Number.isFinite(ber)) return '—';
  if (ber === 0) return '0';
  if (ber < 1e-3) return ber.toExponential(2);
  return ber.toFixed(4);
}

const BitCompareStrip: React.FC<{
  title: string;
  txBits: number[];
  rows: { label: string; bits: number[]; accentClass: string }[];
}> = ({ title, txBits, rows }) => (
  <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4 space-y-2.5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      <span className="text-[11px] text-slate-500 font-mono">
        Red cell = bit error vs. transmitted frame
      </span>
    </div>
    <div className="overflow-x-auto pb-1">
      <div className="min-w-[520px] space-y-1.5">
        <div className="grid items-center gap-1" style={{ gridTemplateColumns: `112px repeat(${txBits.length}, minmax(18px, 1fr))` }}>
          <span className="text-[11px] font-semibold text-slate-600 pr-2">Tx Bits</span>
          {txBits.map((b, i) => (
            <span
              key={`tx-${i}`}
              className={`h-6 flex items-center justify-center rounded text-[11px] font-mono tabular-nums font-semibold ${
                b === 1 ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-700 border border-slate-200'
              }`}
            >
              {b}
            </span>
          ))}
        </div>
        {rows.map((row) => (
          <div
            key={row.label}
            className="grid items-center gap-1"
            style={{ gridTemplateColumns: `112px repeat(${txBits.length}, minmax(18px, 1fr))` }}
          >
            <span className={`text-[11px] font-medium pr-2 truncate ${row.accentClass}`}>
              {row.label}
            </span>
            {txBits.map((txB, i) => {
              const rxB = row.bits[i];
              const isErr = rxB !== undefined && rxB !== txB;
              return (
                <span
                  key={`${row.label}-${i}`}
                  className={`h-6 flex items-center justify-center rounded text-[11px] font-mono tabular-nums font-semibold ${
                    isErr
                      ? 'bg-rose-600 text-white'
                      : rxB === 1
                        ? 'bg-sky-50 text-sky-800 border border-sky-200'
                        : 'bg-white text-slate-600 border border-slate-200'
                  }`}
                >
                  {rxB ?? '—'}
                </span>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  </div>
);

const HistogramCard: React.FC<{
  title: string;
  subtitle: string;
  bins: DetectionHistogramBin[];
  threshold: number;
  optimalThreshold: number;
}> = ({ title, subtitle, bins, threshold, optimalThreshold }) => {
  const maxCount = Math.max(1, ...bins.map((b) => Math.max(b.bit0Count, b.bit1Count)));
  const minX = bins[0]?.center ?? -1;
  const maxX = bins[bins.length - 1]?.center ?? 1;
  const span = Math.max(1e-6, maxX - minX);
  const toPct = (v: number) => Math.max(0, Math.min(100, ((v - minX) / span) * 100));

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4 space-y-2.5">
      <div>
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        <p className="text-xs text-slate-500">{subtitle}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-slate-500/75 inline-block" /> Bit 0
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-sky-600/80 inline-block" /> Bit 1
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-0.5 bg-rose-600 inline-block" /> Active γ = {threshold.toFixed(2)}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-0.5 bg-emerald-600 inline-block" /> Opt γ* = {optimalThreshold.toFixed(2)}
        </span>
      </div>

      <div className="relative h-40 w-full border-b border-l border-slate-300 bg-slate-50/40 pt-2">
        {/* Optimal threshold line */}
        <div
          className="absolute top-0 bottom-0 w-px border-l border-dashed border-emerald-600 z-10 pointer-events-none"
          style={{ left: `${toPct(optimalThreshold)}%` }}
        />
        {/* Active threshold line */}
        <div
          className="absolute top-0 bottom-0 w-0.5 bg-rose-600 z-20 pointer-events-none"
          style={{ left: `${toPct(threshold)}%` }}
        />
        <div className="h-full flex items-end gap-px px-0.5">
          {bins.map((bin, idx) => (
            <div key={idx} className="flex-1 h-full flex items-end justify-center gap-px">
              <div
                className="flex-1 bg-slate-500/70 rounded-t-[1px]"
                style={{ height: `${(bin.bit0Count / maxCount) * 100}%` }}
                title={`Stat ≈ ${bin.center.toFixed(2)} | Bit 0: ${bin.bit0Count}`}
              />
              <div
                className="flex-1 bg-sky-600/80 rounded-t-[1px]"
                style={{ height: `${(bin.bit1Count / maxCount) * 100}%` }}
                title={`Stat ≈ ${bin.center.toFixed(2)} | Bit 1: ${bin.bit1Count}`}
              />
            </div>
          ))}
        </div>
      </div>

      <div className="flex justify-between text-[10px] font-mono tabular-nums text-slate-500">
        <span>{minX.toFixed(2)}</span>
        <span>{((minX + maxX) / 2).toFixed(2)}</span>
        <span>{maxX.toFixed(2)}</span>
      </div>
    </div>
  );
};

export const Chapter6Page: React.FC = () => {
  const [activeTab, setActiveTab] = useState<Chapter6Tab>('detection');

  // Tab 1: Detection Methods
  const [detScheme, setDetScheme] = useState<DetectionScheme>('bpsk');
  const [detEbN0Db, setDetEbN0Db] = useState(6);
  const [detPhaseErrorDeg, setDetPhaseErrorDeg] = useState(0);
  const [detThresholdOffset, setDetThresholdOffset] = useState(0);
  const [detBurstBits, setDetBurstBits] = useState(1200);
  const [detSeed, setDetSeed] = useState(42);

  // Tab 2: Matched Filter & AI
  const [nnSignalType, setNnSignalType] = useState<NnSignalType>('bpsk_sine');
  const [nnArch, setNnArch] = useState<NnArchitecture>('perceptron');
  const [nnImpairment, setNnImpairment] = useState<NnImpairment>('awgn');
  const [nnTrainEbN0Db, setNnTrainEbN0Db] = useState(4);
  const [nnTestEbN0Db, setNnTestEbN0Db] = useState(6);
  const [nnEpochs, setNnEpochs] = useState(45);
  const [nnLearningRate, setNnLearningRate] = useState(0.5);
  const [nnPhaseOffsetDeg, setNnPhaseOffsetDeg] = useState(45);
  const [nnSeed, setNnSeed] = useState(77);

  // Tab 3: BER Performance Lab
  const [berFocusScheme, setBerFocusScheme] = useState<RxBerScheme>('qpsk_coh');
  const [berCompared, setBerCompared] = useState<RxBerScheme[]>([
    'bask_coh',
    'bfsk_noncoh',
    'bpsk_coh',
    'dpsk',
    'qpsk_coh',
    'qam16_coh',
  ]);
  const [berEbN0Db, setBerEbN0Db] = useState(8);
  const [berBurstBits, setBerBurstBits] = useState(1200);
  const [berSeed, setBerSeed] = useState(101);

  // Tab 4: Bandwidth–Power Trade-offs
  const [tpBitRateMbps, setTpBitRateMbps] = useState(10);
  const [tpTargetBerExp, setTpTargetBerExp] = useState(5); // 10^-5
  const [tpRollOff, setTpRollOff] = useState(0.25);

  // Tab 5: Real-World Applications Recommender
  const [appPriority, setAppPriority] = useState<AppPriority>('max_throughput');
  const [appSnrDb, setAppSnrDb] = useState(18);
  const [appBwMhz, setAppBwMhz] = useState(20);

  // Tab 6: Adaptive Modulation & Coding (AMC)
  const [amcProfile, setAmcProfile] = useState<AmcChannelProfile>('mobile_fading');
  const [amcMeanSnrDb, setAmcMeanSnrDb] = useState(14);
  const [amcBwMhz, setAmcBwMhz] = useState(20);
  const [amcTargetBerExp, setAmcTargetBerExp] = useState(5); // 10^-5
  const [amcOverheadPct, setAmcOverheadPct] = useState(20);
  const [amcHysteresisDb, setAmcHysteresisDb] = useState(1.0);
  const [amcFeedbackDelay, setAmcFeedbackDelay] = useState(1);
  const [amcFixedMcs, setAmcFixedMcs] = useState(4);
  const [amcSeed, setAmcSeed] = useState(2025);

  // Computations
  const detResult = useMemo(
    () =>
      runDetectionComparison({
        scheme: detScheme,
        ebN0Db: detEbN0Db,
        phaseErrorDeg: detPhaseErrorDeg,
        thresholdOffset: detThresholdOffset,
        burstBits: detBurstBits,
        seed: detSeed,
      }),
    [detScheme, detEbN0Db, detPhaseErrorDeg, detThresholdOffset, detBurstBits, detSeed]
  );

  const nnResult = useMemo(
    () =>
      runMatchedFilterVsNn({
        signalType: nnSignalType,
        architecture: nnArch,
        impairment: nnImpairment,
        trainEbN0Db: nnTrainEbN0Db,
        testEbN0Db: nnTestEbN0Db,
        epochs: nnEpochs,
        learningRate: nnLearningRate,
        phaseOffsetDeg: nnPhaseOffsetDeg,
        seed: nnSeed,
      }),
    [
      nnSignalType,
      nnArch,
      nnImpairment,
      nnTrainEbN0Db,
      nnTestEbN0Db,
      nnEpochs,
      nnLearningRate,
      nnPhaseOffsetDeg,
      nnSeed,
    ]
  );

  const activeCompared = useMemo(() => {
    const set = new Set<RxBerScheme>(berCompared);
    set.add(berFocusScheme);
    return Array.from(set);
  }, [berCompared, berFocusScheme]);

  const berResult = useMemo(
    () =>
      runBerPerformanceLab({
        focusScheme: berFocusScheme,
        comparedSchemes: activeCompared,
        ebN0Db: berEbN0Db,
        burstBits: berBurstBits,
        seed: berSeed,
      }),
    [berFocusScheme, activeCompared, berEbN0Db, berBurstBits, berSeed]
  );

  const targetBerValue = Math.pow(10, -tpTargetBerExp);
  const tradeoffs = useMemo(
    () =>
      computeBandwidthPowerTradeoffs({
        bitRateMbps: tpBitRateMbps,
        targetBer: targetBerValue,
        rollOffAlpha: tpRollOff,
      }),
    [tpBitRateMbps, targetBerValue, tpRollOff]
  );

  const recommendation = useMemo(
    () =>
      recommendSchemeForScenario({
        priority: appPriority,
        availableSnrDb: appSnrDb,
        channelBandwidthMhz: appBwMhz,
      }),
    [appPriority, appSnrDb, appBwMhz]
  );

  const amcResult = useMemo(
    () =>
      runAmcSimulation({
        meanSnrDb: amcMeanSnrDb,
        bandwidthMhz: amcBwMhz,
        targetBer: Math.pow(10, -amcTargetBerExp),
        overheadPct: amcOverheadPct,
        hysteresisDb: amcHysteresisDb,
        feedbackDelaySlots: amcFeedbackDelay,
        fixedMcsIndex: amcFixedMcs,
        profile: amcProfile,
        seed: amcSeed,
      }),
    [
      amcMeanSnrDb,
      amcBwMhz,
      amcTargetBerExp,
      amcOverheadPct,
      amcHysteresisDb,
      amcFeedbackDelay,
      amcFixedMcs,
      amcProfile,
      amcSeed,
    ]
  );

  const toggleComparedScheme = (scheme: RxBerScheme) => {
    setBerCompared((prev) =>
      prev.includes(scheme)
        ? prev.length > 1
          ? prev.filter((s) => s !== scheme)
          : prev
        : [...prev, scheme]
    );
  };

  // Block diagram nodes for active tab
  const blockDiagram = useMemo(() => {
    if (activeTab === 'detection') {
      const nodes: DiagramNode[] = [
        {
          id: 'rx_in',
          title: 'Received r(t)',
          metric: `Eb/N0 = ${detEbN0Db} dB`,
          subtext: `${detBurstBits} bits`,
          formula: 'r(t) = s(t) + n(t)',
          glyph: 'antenna',
          tone: 'slate',
          arrowLabel: 'r(t)',
          detailTitle: 'Received Noisy Signal r(t)',
          detailText:
            'Bandpass signal corrupted by AWGN with PSD N0/2 and optional carrier phase mismatch Δφ.',
        },
        {
          id: 'mf',
          title: 'Matched Filter',
          metric: `Δφ = ${detPhaseErrorDeg}°`,
          subtext: 'h(t) = s*(Ts − t)',
          formula: 'y(Ts) = ∫ r(t)h(Ts−t)dt',
          glyph: 'lpf',
          tone: 'sky',
          arrowLabel: 'y(t)',
          detailTitle: 'Matched Filter / Correlator',
          detailText:
            'Maximizes instantaneous output SNR at the optimal sampling instant t = Ts. Phase error attenuates coherent projection by cos(Δφ).',
        },
        {
          id: 'sampler',
          title: 'Symbol Sampler',
          metric: 't = k·Ts',
          subtext: '1 ms / symbol',
          formula: 'z_k = y(k·Ts)',
          glyph: 'sampler',
          tone: 'violet',
          arrowLabel: 'z_k',
          detailTitle: 'Decision Statistic Sampler',
          detailText:
            'Samples matched-filter peak (coherent) or envelope/differential detector output (non-coherent) once per symbol period.',
        },
        {
          id: 'thresh',
          title: 'Threshold Decision',
          metric: `γ = ${detResult.activeCoherentThreshold.toFixed(2)}`,
          subtext: `Opt ${detResult.optimalCoherentThreshold.toFixed(2)}`,
          formula: 'z_k ≷ γ',
          glyph: 'threshold',
          tone: 'amber',
          arrowLabel: 'b̂_k',
          detailTitle: 'Binary Threshold Comparator',
          detailText:
            'Compares the decision statistic against threshold γ. Shifting γ away from optimal trades False Alarm (0→1) against Missed Detect (1→0).',
        },
        {
          id: 'ber_out',
          title: 'BER Evaluation',
          metric: `Coh ${fmtBer(detResult.coherentMeasuredBer)}`,
          subtext: `Non-C ${fmtBer(detResult.nonCoherentMeasuredBer)}`,
          formula: 'BER = N_err / N_bits',
          glyph: 'encoder',
          tone: 'emerald',
          detailTitle: 'Bit Error Measurement',
          detailText:
            'Counts bit mismatches for both coherent and non-coherent branches over the identical PRBS bit stream.',
        },
      ];
      return {
        title: 'Digital Detection Pipeline (Coherent vs. Non-Coherent)',
        subtitle: 'Matched filtering maximizes SNR at t = Ts; phase error affects only the coherent LO branch.',
        rightBadge: `${detResult.coherentLabel} vs ${detResult.nonCoherentLabel}`,
        nodes,
        secondaryBranch: {
          label: 'Non-Coherent Reference Branch (no LO phase recovery required)',
          nodes: [
            {
              id: 'nc_bpf',
              title: 'Bandpass Filter',
              metric: detScheme.toUpperCase(),
              subtext: 'Random θ ~ U[0,2π)',
              glyph: 'bpf' as const,
              tone: 'slate' as const,
              arrowLabel: 'r_BP(t)',
              detailTitle: 'Receiver Front-End BPF',
              detailText: 'Limits out-of-band noise before envelope or differential detection.',
            },
            {
              id: 'nc_det',
              title: detScheme === 'bpsk' ? 'Diff. Product' : 'I/Q Envelope |Z|',
              metric: detScheme === 'bpsk' ? 'Re{r_k·r*_{k−1}}' : '√(I² + Q²)',
              subtext: 'Phase invariant',
              glyph: 'diode' as const,
              tone: 'amber' as const,
              arrowLabel: 'z_NC',
              detailTitle: detResult.nonCoherentLabel,
              detailText:
                detScheme === 'bpsk'
                  ? 'Uses the previous received symbol as phase reference so constant carrier phase cancels.'
                  : 'Combines quadrature energy √(I²+Q²) to discard unknown carrier phase at a small SNR penalty.',
            },
            {
              id: 'nc_dec',
              title: 'Threshold γ_NC',
              metric: `γ = ${detResult.activeNonCoherentThreshold.toFixed(2)}`,
              subtext: `FA ${(detResult.nonCoherentFalseAlarm * 100).toFixed(1)}%`,
              glyph: 'threshold' as const,
              tone: 'emerald' as const,
              detailTitle: 'Non-Coherent Slicer',
              detailText:
                'Applies threshold to envelope difference (BFSK), Rician/Rayleigh envelope (OOK), or differential dot product (DBPSK).',
            },
          ],
        },
      };
    }

    if (activeTab === 'matched_ai') {
      const nodes: DiagramNode[] = [
        {
          id: 'nn_tx',
          title: 'Binary Symbol Gen',
          metric: nnSignalType.replace('_', ' ').toUpperCase(),
          subtext: `N_s = ${nnResult.samplesPerSymbol} samp/sym`,
          formula: 's_0[n], s_1[n]',
          glyph: 'encoder',
          tone: 'slate',
          arrowLabel: 's[n]',
          detailTitle: 'Discrete Pulse Generator',
          detailText:
            'Generates equal-energy normalized binary templates sampled at 16 samples per symbol.',
        },
        {
          id: 'nn_ch',
          title: 'Channel & Impairment',
          metric: nnImpairment.toUpperCase(),
          subtext: `Test ${nnTestEbN0Db} dB`,
          formula: 'x[n] = g(s[n]) + w[n]',
          glyph: 'noise',
          tone: 'rose',
          arrowLabel: 'x[n]',
          detailTitle: 'Impaired Received Vector',
          detailText:
            'Applies AWGN plus optional carrier phase shift, front-end saturation clipping, or heavy-tail impulsive spikes.',
        },
        {
          id: 'nn_mf',
          title: 'Classical MF',
          metric: `BER ${fmtBer(nnResult.mfBer)}`,
          subtext: 'Fixed h = s1 − s0',
          formula: 'xᵀ(s1 − s0) ≷ τ',
          glyph: 'integ',
          tone: 'sky',
          arrowLabel: 'b̂_MF',
          detailTitle: 'Analytical Matched Filter',
          detailText:
            'Computes the fixed inner product against the clean template difference vector. Optimal under pure linear AWGN.',
        },
        {
          id: 'nn_net',
          title: nnArch === 'perceptron' ? 'Perceptron Rx' : 'MLP Rx (16→8→1)',
          metric: `BER ${fmtBer(nnResult.nnBer)}`,
          subtext: `${nnEpochs} ep · ρ=${nnResult.weightCosineSimilarity.toFixed(2)}`,
          formula: nnArch === 'perceptron' ? 'σ(wᵀx + b)' : 'σ(W₂ tanh(W₁x+b₁)+b₂)',
          glyph: 'constellation',
          tone: 'violet',
          arrowLabel: 'b̂_NN',
          detailTitle: 'In-Browser Trained Neural Receiver',
          detailText:
            'Trained with batch gradient descent and binary cross-entropy loss directly on 500 noisy symbols (no pre-programmed template).',
        },
        {
          id: 'nn_cmp',
          title: 'Head-to-Head Compare',
          metric: `${nnResult.agreementPct.toFixed(1)}% Agree`,
          subtext: `${nnResult.disagreementCount} diffs / ${nnResult.testTotalBits}`,
          formula: 'Same x_test[n]',
          glyph: 'threshold',
          tone: 'emerald',
          detailTitle: 'Decision Agreement Analysis',
          detailText:
            'Evaluates both classical matched filter and neural receiver on the exact same 1200 unseen test symbols.',
        },
      ];
      return {
        title: 'Matched Filter vs. Trained Neural-Network Receiver',
        subtitle: 'Demonstrates how gradient descent learns correlation weights h[n] ≈ s1[n] − s0[n] directly from data.',
        rightBadge: `Weight similarity ρ = ${nnResult.weightCosineSimilarity.toFixed(3)}`,
        nodes,
      };
    }

    if (activeTab === 'ber_lab') {
      const meta = RX_SCHEME_META[berFocusScheme];
      const nodes: DiagramNode[] = [
        {
          id: 'ber_src',
          title: 'PRBS Bit Stream',
          metric: `${berResult.burstBits} bits`,
          subtext: `k = ${meta.bitsPerSymbol} b/sym`,
          formula: 'b_k ∈ {0, 1}',
          glyph: 'encoder',
          tone: 'slate',
          arrowLabel: 'b_k',
          detailTitle: 'PRBS Source',
          detailText: 'Deterministic pseudo-random binary sequence for repeatable BER comparison.',
        },
        {
          id: 'ber_mod',
          title: 'M-ary Modulator',
          metric: meta.shortLabel,
          subtext: `M = ${meta.orderM} (${meta.envelope})`,
          formula: meta.family,
          glyph: 'constellation',
          tone: 'sky',
          arrowLabel: 's_m',
          detailTitle: meta.label,
          detailText: `Gray-coded symbol mapping normalized to unit average energy per bit E_b = 1 so every scheme is compared fairly.`,
        },
        {
          id: 'ber_awgn',
          title: 'AWGN Channel',
          metric: `Eb/N0 = ${berEbN0Db} dB`,
          subtext: 'Per-dim σ²=N0/2',
          formula: 'r = s + n',
          glyph: 'noise',
          tone: 'rose',
          arrowLabel: 'r',
          detailTitle: 'Additive White Gaussian Noise',
          detailText: 'Adds independent Gaussian noise per orthogonal dimension scaled precisely to requested Eb/N0.',
        },
        {
          id: 'ber_dem',
          title: meta.detection === 'Coherent' ? 'Coherent Detector' : 'Non-Coh Detector',
          metric: meta.detection,
          subtext: 'ML / Envelope Slicer',
          formula: meta.formula,
          glyph: meta.detection === 'Coherent' ? 'threshold' : 'diode',
          tone: 'violet',
          arrowLabel: 'b̂_k',
          detailTitle: 'Symbol Detector & Demapper',
          detailText: `Applies optimal Gray-coded decision regions for ${meta.label}.`,
        },
        {
          id: 'ber_cnt',
          title: 'BER Counter',
          metric: fmtBer(berResult.focusMeasuredBer),
          subtext: `Theory ${fmtBer(berResult.focusTheoreticalBer)}`,
          formula: `${berResult.focusErrors} errs`,
          glyph: 'wave',
          tone: 'emerald',
          detailTitle: 'Empirical vs. Closed-Form BER',
          detailText: 'Compares simulated bit error count over the burst against textbook closed-form BER.',
        },
      ];
      return {
        title: 'Multi-Scheme AWGN BER Simulation Chain',
        subtitle: 'Equal average energy per bit (E_b = 1) normalization enables apples-to-apples ASK, FSK, PSK, and QAM curves.',
        rightBadge: meta.formula,
        nodes,
      };
    }

    if (activeTab === 'tradeoffs') {
      const nodes: DiagramNode[] = [
        {
          id: 'tp_in',
          title: 'Link Requirements',
          metric: `${tpBitRateMbps} Mbps`,
          subtext: `BER ≤ 10⁻${tpTargetBerExp}`,
          formula: 'R_b, P_b*',
          glyph: 'encoder',
          tone: 'slate',
          arrowLabel: 'Target',
          detailTitle: 'Target Bit Rate & Reliability',
          detailText: 'Fixes the information rate and maximum acceptable uncoded bit error rate.',
        },
        {
          id: 'tp_rc',
          title: 'Pulse Shaping',
          metric: `α = ${tpRollOff.toFixed(2)}`,
          subtext: 'Raised Cosine',
          formula: 'B = R_s(1 + α)',
          glyph: 'lpf',
          tone: 'sky',
          arrowLabel: 'BW',
          detailTitle: 'Spectral Shaping & Occupied Bandwidth',
          detailText: 'Roll-off factor α controls excess bandwidth beyond the Nyquist minimum R_s = R_b/log2(M).',
        },
        {
          id: 'tp_pwr',
          title: 'BER Inversion',
          metric: 'Bisection Solver',
          subtext: 'Equal E_b basis',
          formula: 'Eb/N0* = f⁻¹(P_b*)',
          glyph: 'threshold',
          tone: 'violet',
          arrowLabel: 'SNR*',
          detailTitle: 'Required Power Calculation',
          detailText: 'Solves each scheme’s closed-form BER equation numerically for the exact Eb/N0 required.',
        },
        {
          id: 'tp_sh',
          title: 'Shannon Bound',
          metric: 'C/B = log₂(1+SNR)',
          subtext: 'Limit −1.59 dB',
          formula: 'Eb/N0 ≥ (2^η−1)/η',
          glyph: 'wave',
          tone: 'emerald',
          detailTitle: 'Distance to Channel Capacity',
          detailText: 'Measures how many decibels above the fundamental Shannon limit each uncoded scheme operates.',
        },
      ];
      return {
        title: 'Bandwidth–Power Efficiency Analysis Pipeline',
        subtitle: 'Higher M shrinks bandwidth (↑ η) while demanding higher Eb/N0; FSK widens bandwidth to save power or complexity.',
        rightBadge: `Target BER = 10⁻${tpTargetBerExp} · α = ${tpRollOff.toFixed(2)}`,
        nodes,
      };
    }

    if (activeTab === 'applications') {
      const nodes: DiagramNode[] = [
        {
          id: 'ap_req',
          title: 'Application Goal',
          metric: appPriority.replace('_', ' '),
          subtext: `SNR ${appSnrDb} dB`,
          glyph: 'threshold',
          tone: 'slate',
          arrowLabel: 'Constraints',
          detailTitle: 'System Design Constraints',
          detailText: 'Balances battery/RF hardware cost, amplifier linearity, link budget, and peak data rate.',
        },
        {
          id: 'ap_bw',
          title: 'Channel Spectrum',
          metric: `${appBwMhz} MHz`,
          subtext: 'Licensed / ISM',
          glyph: 'bpf',
          tone: 'sky',
          arrowLabel: 'B_ch',
          detailTitle: 'Available Channel Bandwidth',
          detailText: 'Determines how much throughput each spectral efficiency tier can deliver.',
        },
        {
          id: 'ap_sel',
          title: 'Recommended Scheme',
          metric: RX_SCHEME_META[recommendation.recommended].shortLabel,
          subtext: `${recommendation.achievableRateMbps.toFixed(1)} Mbps`,
          glyph: 'constellation',
          tone: 'emerald',
          arrowLabel: 'Match',
          detailTitle: recommendation.title,
          detailText: recommendation.rationale,
        },
        {
          id: 'ap_std',
          title: 'Industry Standard',
          metric: recommendation.realWorldMatch,
          subtext: 'Deployed Systems',
          glyph: 'antenna',
          tone: 'violet',
          detailTitle: 'Real-World Mapping',
          detailText: 'Connects classroom modulation trade-offs directly to commercial wireless standards.',
        },
      ];
      return {
        title: 'System Selection Flow: Modulation to Real-World Standards',
        subtitle: 'Explore why RFID uses OOK, Bluetooth uses GFSK, Satcom uses PSK, and Wi-Fi/5G use adaptive QAM.',
        rightBadge: `Match: ${RX_SCHEME_META[recommendation.recommended].shortLabel}`,
        nodes,
      };
    }

    // Tab 6: AMC
    const activeName =
      amcResult.activeMcsIndex >= 0 ? amcResult.activeMcs.modulationLabel : 'OUTAGE';
    const nodes: DiagramNode[] = [
      {
        id: 'amc_ch',
        title: 'Fading Channel',
        metric: `${amcMeanSnrDb} dB avg`,
        subtext: amcProfile.replace('_', ' '),
        formula: 'γ(t) = S/N',
        glyph: 'noise',
        tone: 'rose',
        arrowLabel: 'r(t)',
        detailTitle: 'Time-Varying Wireless Channel',
        detailText: 'Simulates 60 TTI slots (1 ms each) across static, mobile fading, cell-walk, or burst shadowing profiles.',
      },
      {
        id: 'amc_est',
        title: 'CQI / SNR Est.',
        metric: `Delay ${amcFeedbackDelay} slot`,
        subtext: `Hyst ${amcHysteresisDb.toFixed(1)} dB`,
        formula: 'γ̂[n] = γ[n−D]',
        glyph: 'delay',
        tone: 'sky',
        arrowLabel: 'CQI',
        detailTitle: 'Delayed Channel Quality Feedback',
        detailText: 'Models real uplink feedback latency D and hysteresis margin ΔH that prevent ping-pong MCS switching.',
      },
      {
        id: 'amc_lut',
        title: 'MCS Selector',
        metric: activeName,
        subtext: `${amcResult.mcsSwitchCount} switches`,
        formula: 'max{k·R : γ̂ ≥ γ_k}',
        glyph: 'threshold',
        tone: 'violet',
        arrowLabel: 'MCS_k',
        detailTitle: 'Link Adaptation Controller',
        detailText: 'Picks the highest modulation order M and FEC coding rate R that keeps estimated BER below target.',
      },
      {
        id: 'amc_tx',
        title: 'HARQ Goodput',
        metric: `${amcResult.avgAmcThroughputMbps.toFixed(1)} Mbps`,
        subtext: `Outage ${amcResult.outageRatePct.toFixed(1)}%`,
        formula: 'R_eff(1−BLER)',
        glyph: 'encoder',
        tone: 'emerald',
        detailTitle: 'Effective Link Throughput (Goodput)',
        detailText: 'Scales raw bit rate by (1 − overhead) and (1 − BLER) to capture retransmission loss when MCS is too aggressive.',
      },
    ];
    return {
      title: 'Adaptive Modulation & Coding (AMC) Closed-Loop Architecture',
      subtitle: 'Matches constellation order & FEC rate to instantaneous channel quality (Wi-Fi, LTE, 5G NR).',
      rightBadge: `Avg Goodput: ${amcResult.avgAmcThroughputMbps.toFixed(1)} Mbps vs Fixed ${amcResult.avgFixedThroughputMbps.toFixed(1)} Mbps`,
      nodes,
    };
  }, [
    activeTab,
    detEbN0Db,
    detBurstBits,
    detPhaseErrorDeg,
    detResult,
    detScheme,
    nnSignalType,
    nnResult,
    nnImpairment,
    nnTestEbN0Db,
    nnArch,
    nnEpochs,
    berFocusScheme,
    berResult,
    berEbN0Db,
    tpBitRateMbps,
    tpTargetBerExp,
    tpRollOff,
    appPriority,
    appSnrDb,
    appBwMhz,
    recommendation,
    amcMeanSnrDb,
    amcProfile,
    amcFeedbackDelay,
    amcHysteresisDb,
    amcResult,
  ]);

  // Derived plot traces
  const detMfTraces: PlotTrace[] = [
    {
      id: 'rx',
      label: 'Received Noisy r(t)',
      x: detResult.rxSymbolTrace.time,
      y: detResult.rxSymbolTrace.samples,
      color: '#94A3B8',
      lineWidth: 1.2,
    },
    {
      id: 'mf',
      label: 'Matched-Filter Output y(t)',
      x: detResult.mfResponseTrace.time,
      y: detResult.mfResponseTrace.samples,
      color: '#0284C7',
      lineWidth: 2.2,
    },
  ];

  const detSweepTraces: PlotTrace[] = [
    {
      id: 'ct',
      label: 'Coherent Theory',
      x: detResult.sweep.map((p) => p.ebN0Db),
      y: detResult.sweep.map((p) => safeLog10Ber(p.coherentTheoryBer)),
      color: '#0284C7',
      lineWidth: 2,
    },
    {
      id: 'cm',
      label: 'Coherent Measured',
      x: detResult.sweep.map((p) => p.ebN0Db),
      y: detResult.sweep.map((p) => safeLog10Ber(p.coherentMeasuredBer)),
      color: '#0369A1',
      lineWidth: 1.5,
      dashed: true,
      showPoints: true,
    },
    {
      id: 'nt',
      label: 'Non-Coh Theory',
      x: detResult.sweep.map((p) => p.ebN0Db),
      y: detResult.sweep.map((p) => safeLog10Ber(p.nonCoherentTheoryBer)),
      color: '#D97706',
      lineWidth: 2,
    },
    {
      id: 'nm',
      label: 'Non-Coh Measured',
      x: detResult.sweep.map((p) => p.ebN0Db),
      y: detResult.sweep.map((p) => safeLog10Ber(p.nonCoherentMeasuredBer)),
      color: '#B45309',
      lineWidth: 1.5,
      dashed: true,
      showPoints: true,
    },
  ];

  const nnSampleIndices = Array.from({ length: nnResult.samplesPerSymbol }, (_, i) => i);
  const nnTemplateTraces: PlotTrace[] = [
    {
      id: 'mf_w',
      label: 'Analytical MF h_MF[n] = (s1−s0)/‖s1−s0‖',
      x: nnSampleIndices,
      y: nnResult.matchedFilterTemplate,
      color: '#0284C7',
      lineWidth: 2.2,
    },
    {
      id: 'nn_w',
      label:
        nnArch === 'perceptron'
          ? 'Learned Perceptron Weights w[n]'
          : 'MLP Effective Input Weights W₂ᵀW₁',
      x: nnSampleIndices,
      y: nnResult.nnLearnedWeights,
      color: '#D97706',
      lineWidth: 2.0,
      dashed: true,
      showPoints: true,
    },
  ];

  const nnTrainingTraces: PlotTrace[] = [
    {
      id: 'loss',
      label: 'Cross-Entropy Loss',
      x: nnResult.epochsHistory.map((e) => e.epoch),
      y: nnResult.epochsHistory.map((e) => e.loss),
      color: '#DC2626',
      lineWidth: 2,
    },
    {
      id: 'acc',
      label: 'Training Accuracy (0–1)',
      x: nnResult.epochsHistory.map((e) => e.epoch),
      y: nnResult.epochsHistory.map((e) => e.accuracy),
      color: '#059669',
      lineWidth: 2,
    },
  ];

  const nnRxWaveTraces: PlotTrace[] = [
    {
      id: 'c1',
      label: 'Clean Bit 1 Template s1[n]',
      x: nnSampleIndices,
      y: nnResult.cleanBit1Template,
      color: '#059669',
      lineWidth: 1.6,
      dashed: true,
    },
    {
      id: 'rx',
      label: `Noisy Rx Symbol (${nnTestEbN0Db} dB)`,
      x: nnSampleIndices,
      y: nnResult.sampleRxWaveform,
      color: '#0F172A',
      lineWidth: 2,
      showPoints: true,
    },
  ];

  const nnSweepTraces: PlotTrace[] = [
    {
      id: 'th',
      label: 'Theory BER',
      x: nnResult.sweep.map((p) => p.ebN0Db),
      y: nnResult.sweep.map((p) => safeLog10Ber(p.theoryBer)),
      color: '#64748B',
      lineWidth: 1.8,
      dashed: true,
    },
    {
      id: 'mf',
      label: 'Classical MF (Simulated)',
      x: nnResult.sweep.map((p) => p.ebN0Db),
      y: nnResult.sweep.map((p) => safeLog10Ber(p.mfBer)),
      color: '#0284C7',
      lineWidth: 2,
      showPoints: true,
    },
    {
      id: 'nn',
      label: nnArch === 'perceptron' ? 'Perceptron Rx (Simulated)' : 'MLP Rx (Simulated)',
      x: nnResult.sweep.map((p) => p.ebN0Db),
      y: nnResult.sweep.map((p) => safeLog10Ber(p.nnBer)),
      color: '#D97706',
      lineWidth: 2,
      showPoints: true,
    },
  ];

  const berCurveTraces: PlotTrace[] = berResult.series.flatMap((s) => [
    {
      id: `${s.scheme}-th`,
      label: `${s.label} (Th.)`,
      x: s.ebN0Db,
      y: s.theoreticalBer.map((v) => safeLog10Ber(v)),
      color: s.color,
      lineWidth: 2,
      dashed: s.dashed,
    },
    ...(s.scheme === berFocusScheme
      ? [
          {
            id: `${s.scheme}-sim`,
            label: `${s.label} (Sim.)`,
            x: s.ebN0Db,
            y: s.measuredBer.map((v) => safeLog10Ber(v)),
            color: s.color,
            lineWidth: 1.5,
            dashed: true,
            showPoints: true,
          },
        ]
      : []),
  ]);

  const shannonPlaneTraces: PlotTrace[] = [
    {
      id: 'shannon',
      label: 'Shannon Limit C/B = log₂(1 + SNR)',
      x: tradeoffs.shannonCurveX,
      y: tradeoffs.shannonCurveY,
      color: '#0F172A',
      lineWidth: 2.2,
      dashed: true,
    },
    ...tradeoffs.rows.map((r) => ({
      id: r.scheme,
      label: r.shortLabel,
      x: [r.requiredEbN0Db],
      y: [r.spectralEfficiencyBpsHz],
      color: r.color,
      showPoints: true,
      lineWidth: 0,
    })),
  ];

  const amcTimeSnrTraces: PlotTrace[] = [
    {
      id: 'true_snr',
      label: 'True Channel SNR (dB)',
      x: amcResult.slots.map((s) => s.timeMs),
      y: amcResult.slots.map((s) => s.trueSnrDb),
      color: '#0284C7',
      lineWidth: 2,
    },
    {
      id: 'est_snr',
      label: 'Delayed CQI SNR (dB)',
      x: amcResult.slots.map((s) => s.timeMs),
      y: amcResult.slots.map((s) => s.estimatedSnrDb),
      color: '#94A3B8',
      lineWidth: 1.5,
      dashed: true,
    },
  ];

  const amcTimeRateTraces: PlotTrace[] = [
    {
      id: 'amc_rate',
      label: 'AMC Goodput (Mbps)',
      x: amcResult.slots.map((s) => s.timeMs),
      y: amcResult.slots.map((s) => s.throughputMbps),
      color: '#059669',
      lineWidth: 2.2,
    },
    {
      id: 'fixed_rate',
      label: `Fixed MCS ${amcFixedMcs} (Mbps)`,
      x: amcResult.slots.map((s) => s.timeMs),
      y: amcResult.slots.map((s) => s.fixedBaselineMbps),
      color: '#DC2626',
      lineWidth: 1.8,
      dashed: true,
    },
    {
      id: 'shannon_slot',
      label: 'Shannon Capacity (Mbps)',
      x: amcResult.slots.map((s) => s.timeMs),
      y: amcResult.slots.map((s) => s.shannonMbps),
      color: '#64748B',
      lineWidth: 1.4,
      dashed: true,
    },
  ];

  const amcStaircaseTraces: PlotTrace[] = [
    {
      id: 'shannon_c',
      label: 'Shannon Capacity',
      x: amcResult.curveSnrDb,
      y: amcResult.curveShannonMbps,
      color: '#0F172A',
      lineWidth: 1.8,
      dashed: true,
    },
    {
      id: 'amc_c',
      label: 'AMC Staircase (with overhead)',
      x: amcResult.curveSnrDb,
      y: amcResult.curveAmcMbps,
      color: '#0284C7',
      lineWidth: 2.4,
    },
    {
      id: 'fixed_c',
      label: `Fixed MCS ${amcFixedMcs}`,
      x: amcResult.curveSnrDb,
      y: amcResult.curveFixedMbps,
      color: '#DC2626',
      lineWidth: 1.8,
      dashed: true,
    },
  ];

  const resetCurrentTab = () => {
    if (activeTab === 'detection') {
      setDetScheme('bpsk');
      setDetEbN0Db(6);
      setDetPhaseErrorDeg(0);
      setDetThresholdOffset(0);
      setDetBurstBits(1200);
      setDetSeed(42);
    } else if (activeTab === 'matched_ai') {
      setNnSignalType('bpsk_sine');
      setNnArch('perceptron');
      setNnImpairment('awgn');
      setNnTrainEbN0Db(4);
      setNnTestEbN0Db(6);
      setNnEpochs(45);
      setNnLearningRate(0.5);
      setNnPhaseOffsetDeg(45);
      setNnSeed(77);
    } else if (activeTab === 'ber_lab') {
      setBerFocusScheme('qpsk_coh');
      setBerCompared(['bask_coh', 'bfsk_noncoh', 'bpsk_coh', 'dpsk', 'qpsk_coh', 'qam16_coh']);
      setBerEbN0Db(8);
      setBerBurstBits(1200);
      setBerSeed(101);
    } else if (activeTab === 'tradeoffs') {
      setTpBitRateMbps(10);
      setTpTargetBerExp(5);
      setTpRollOff(0.25);
    } else if (activeTab === 'applications') {
      setAppPriority('max_throughput');
      setAppSnrDb(18);
      setAppBwMhz(20);
    } else {
      setAmcProfile('mobile_fading');
      setAmcMeanSnrDb(14);
      setAmcBwMhz(20);
      setAmcTargetBerExp(5);
      setAmcOverheadPct(20);
      setAmcHysteresisDb(1.0);
      setAmcFeedbackDelay(1);
      setAmcFixedMcs(4);
      setAmcSeed(2025);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Tabs */}
      <div className="bg-white border border-slate-200 rounded-lg px-3 sm:px-4 py-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-mono text-sky-700 font-medium">
              ECEG-3174 · Chapter 6 · Digital Reception
            </p>
            <h1 className="text-base sm:text-lg font-bold text-slate-900">
              Demodulation, Detection Performance &amp; Link Adaptation
            </h1>
          </div>
          <button
            type="button"
            onClick={resetCurrentTab}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Tab
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {TAB_ITEMS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                activeTab === tab.id
                  ? 'bg-sky-600 text-white border-sky-600'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Full-width Block Diagram at the top (consistent with Ch. 1–5 layout) */}
      <BlockDiagramCard
        title={blockDiagram.title}
        subtitle={blockDiagram.subtitle}
        rightBadge={blockDiagram.rightBadge}
        nodes={blockDiagram.nodes}
        secondaryBranch={blockDiagram.secondaryBranch}
      />

      {/* TAB 1: DETECTION METHODS */}
      {activeTab === 'detection' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          <div className="xl:col-span-4 space-y-4">
            <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4 space-y-3.5">
              <h2 className="text-sm font-semibold text-slate-900">Detection Controls</h2>
              <SelectControl<DetectionScheme>
                label="Modulation Scheme"
                value={detScheme}
                onChange={setDetScheme}
                options={[
                  { value: 'bpsk', label: 'BPSK (Coherent) vs. DBPSK (Differential)' },
                  { value: 'bfsk', label: 'BFSK (Coherent vs. Dual Envelope)' },
                  { value: 'bask', label: 'BASK / OOK (Coherent vs. Envelope)' },
                ]}
              />
              <SliderControl
                label="Eb/N0"
                value={detEbN0Db}
                min={0}
                max={14}
                step={0.5}
                unit="dB"
                onChange={setDetEbN0Db}
              />
              <SliderControl
                label="Coherent LO Phase Error (Δφ)"
                value={detPhaseErrorDeg}
                min={0}
                max={75}
                step={5}
                unit="deg"
                onChange={setDetPhaseErrorDeg}
                hint="Reduces coherent projection by cos(Δφ); non-coherent stays invariant."
              />
              <SliderControl
                label="Threshold Offset (Δγ)"
                value={detThresholdOffset}
                min={-0.6}
                max={0.6}
                step={0.05}
                unit="norm"
                onChange={setDetThresholdOffset}
                hint="Shifts decision threshold γ around optimal γ* to explore FA vs. MD."
              />
              <SliderControl
                label="Burst Length"
                value={detBurstBits}
                min={400}
                max={3200}
                step={200}
                unit="bits"
                onChange={setDetBurstBits}
              />
              <SliderControl
                label="AWGN Seed"
                value={detSeed}
                min={1}
                max={999}
                step={1}
                unit="#"
                onChange={setDetSeed}
              />
            </div>

            <div className="bg-sky-50/70 border border-sky-200 rounded-lg p-3.5 text-xs text-slate-700 space-y-1.5">
              <div className="font-semibold text-sky-900">Key Equations &amp; Assumptions</div>
              <p className="font-mono text-[11px] text-sky-800">
                h_MF(t) = s(T_s − t) · γ_coh = (E_1 − E_0)/2 · SNR_out = 2E_b/N_0·cos²(Δφ)
              </p>
              <p className="leading-relaxed">{detResult.assumptions}</p>
            </div>
          </div>

          <div className="xl:col-span-8 space-y-4">
            <SignalPlot
              title="Single-Symbol Matched-Filter Output (SNR peaks at t = Ts = 1 ms)"
              subtitle="Running correlation output y(t) reaches its maximum exactly at the symbol sampling instant."
              xLabel="Time (ms)"
              yLabel="Amplitude / Norm"
              traces={detMfTraces}
              height={230}
              animateWave={false}
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <HistogramCard
                title={detResult.coherentLabel}
                subtitle="Decision statistic PDF for transmitted 0 vs. 1"
                bins={detResult.coherentHistogram}
                threshold={detResult.activeCoherentThreshold}
                optimalThreshold={detResult.optimalCoherentThreshold}
              />
              <HistogramCard
                title={detResult.nonCoherentLabel}
                subtitle="Phase-invariant decision statistic PDF"
                bins={detResult.nonCoherentHistogram}
                threshold={detResult.activeNonCoherentThreshold}
                optimalThreshold={detResult.optimalNonCoherentThreshold}
              />
            </div>

            <SignalPlot
              title="Coherent vs. Non-Coherent BER Sweep (log₁₀ scale)"
              subtitle={`Solid = theory, dashed/markers = ${detBurstBits}-bit Monte Carlo burst (Δφ = ${detPhaseErrorDeg}°, Δγ = ${detThresholdOffset.toFixed(2)}).`}
              xLabel="Eb/N0 (dB)"
              yLabel="log₁₀(BER)"
              traces={detSweepTraces}
              height={250}
              yZeroLine={false}
            />

            <BitCompareStrip
              title="First 24 Symbols: Detected Bit Decisions"
              txBits={detResult.txBitsPreview}
              rows={[
                { label: 'Coherent Rx', bits: detResult.cohRxBitsPreview, accentClass: 'text-sky-700' },
                { label: 'Non-Coh Rx', bits: detResult.nonCohRxBitsPreview, accentClass: 'text-amber-700' },
              ]}
            />

            <MeasurementsPanel
              title="Detection Performance Summary"
              showTheoreticalColumn
              rows={[
                {
                  label: `${detResult.coherentLabel} BER`,
                  theoretical: fmtBer(detResult.coherentTheoryBer),
                  measured: `${fmtBer(detResult.coherentMeasuredBer)} (${detResult.coherentErrors} errs)`,
                  note: `Ideal (Δφ=0°) theory: ${fmtBer(detResult.coherentIdealTheoryBer)}`,
                },
                {
                  label: `${detResult.nonCoherentLabel} BER`,
                  theoretical: fmtBer(detResult.nonCoherentTheoryBer),
                  measured: `${fmtBer(detResult.nonCoherentMeasuredBer)} (${detResult.nonCoherentErrors} errs)`,
                },
                {
                  label: 'Coherent False Alarm / Missed Detect',
                  theoretical: 'Balanced at γ*',
                  measured: `FA ${(detResult.coherentFalseAlarm * 100).toFixed(2)}% · MD ${(detResult.coherentMissedDetect * 100).toFixed(2)}%`,
                },
                {
                  label: 'Non-Coherent False Alarm / Missed Detect',
                  theoretical: 'Balanced at γ*',
                  measured: `FA ${(detResult.nonCoherentFalseAlarm * 100).toFixed(2)}% · MD ${(detResult.nonCoherentMissedDetect * 100).toFixed(2)}%`,
                },
                {
                  label: 'Non-Coherent SNR Penalty (at current BER)',
                  theoretical: `≈ ${detResult.penaltyDbAtCurrentEbN0.toFixed(2)} dB`,
                  measured: `${detResult.penaltyDbAtCurrentEbN0.toFixed(2)} dB`,
                  note: 'Extra Eb/N0 required vs. phase-locked coherent detector',
                },
              ]}
            />
          </div>
        </div>
      )}

      {/* TAB 2: MATCHED FILTER & AI */}
      {activeTab === 'matched_ai' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          <div className="xl:col-span-4 space-y-4">
            <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4 space-y-3.5">
              <h2 className="text-sm font-semibold text-slate-900">Neural Receiver Controls</h2>
              <SelectControl<NnSignalType>
                label="Pulse Waveform"
                value={nnSignalType}
                onChange={setNnSignalType}
                options={[
                  { value: 'bpsk_sine', label: 'BPSK Passband Cosine (2 cycles)' },
                  { value: 'bpsk_rect', label: 'BPSK Baseband Rectangular' },
                  { value: 'bask_sine', label: 'BASK / OOK Passband Cosine' },
                  { value: 'bfsk_sine', label: 'BFSK Orthogonal (1 vs 3 cycles)' },
                ]}
              />
              <SelectControl<NnArchitecture>
                label="Neural Architecture"
                value={nnArch}
                onChange={setNnArch}
                options={[
                  { value: 'perceptron', label: 'Linear Perceptron (16 → 1 σ)' },
                  { value: 'mlp', label: '1-Hidden-Layer MLP (16 → 8 tanh → 1 σ)' },
                ]}
              />
              <SelectControl<NnImpairment>
                label="Channel Impairment"
                value={nnImpairment}
                onChange={setNnImpairment}
                options={[
                  { value: 'awgn', label: 'Pure AWGN (Linear Gaussian)' },
                  { value: 'phase_offset', label: 'Carrier Phase Offset (Static MF mismatch)' },
                  { value: 'clipping', label: 'Nonlinear Front-End Clipping' },
                  { value: 'impulsive', label: 'Impulsive Heavy-Tail Noise (8% spikes)' },
                ]}
              />
              {nnImpairment === 'phase_offset' && (
                <SliderControl
                  label="Carrier Phase Offset"
                  value={nnPhaseOffsetDeg}
                  min={0}
                  max={80}
                  step={5}
                  unit="deg"
                  onChange={setNnPhaseOffsetDeg}
                />
              )}
              <SliderControl
                label="Training Eb/N0"
                value={nnTrainEbN0Db}
                min={0}
                max={12}
                step={1}
                unit="dB"
                onChange={setNnTrainEbN0Db}
              />
              <SliderControl
                label="Test Eb/N0"
                value={nnTestEbN0Db}
                min={0}
                max={12}
                step={0.5}
                unit="dB"
                onChange={setNnTestEbN0Db}
              />
              <SliderControl
                label="Training Epochs"
                value={nnEpochs}
                min={5}
                max={100}
                step={5}
                unit="ep"
                onChange={setNnEpochs}
              />
              <SliderControl
                label="Learning Rate"
                value={nnLearningRate}
                min={0.1}
                max={1.2}
                step={0.1}
                unit="η"
                onChange={setNnLearningRate}
              />
              <SliderControl
                label="Seed"
                value={nnSeed}
                min={1}
                max={999}
                step={1}
                unit="#"
                onChange={setNnSeed}
              />
            </div>

            <div className="bg-sky-50/70 border border-sky-200 rounded-lg p-3.5 text-xs text-slate-700 space-y-1.5">
              <div className="font-semibold text-sky-900">Why NN Learns the Matched Filter</div>
              <p className="leading-relaxed">{nnResult.explanationNote}</p>
              <p className="font-mono text-[11px] text-sky-800">
                Real in-browser batch gradient descent on 500 symbols; tested on 1200 unseen symbols.
              </p>
            </div>
          </div>

          <div className="xl:col-span-8 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <SignalPlot
                title="Learned Weights vs. Analytical Matched Filter"
                subtitle={`Normalized cosine similarity ρ = ${nnResult.weightCosineSimilarity.toFixed(3)}`}
                xLabel="Sample Index n"
                yLabel="Normalized Weight"
                traces={nnTemplateTraces}
                height={235}
                animateWave={false}
              />
              <SignalPlot
                title="Training Convergence (Loss & Accuracy)"
                subtitle={`${nnArch === 'perceptron' ? 'Perceptron' : 'MLP (16→8→1)'} cross-entropy optimization`}
                xLabel="Epoch"
                yLabel="Value"
                traces={nnTrainingTraces}
                height={235}
                yZeroLine={false}
                animateWave={false}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <SignalPlot
                title="Example Received Test Symbol (Bit 1)"
                subtitle="Identical noisy vector x[n] fed to both MF and NN detectors."
                xLabel="Sample Index n"
                yLabel="Amplitude"
                traces={nnRxWaveTraces}
                height={230}
                animateWave={false}
              />
              <SignalPlot
                title="MF vs. NN BER Sweep (0–12 dB)"
                subtitle="Both receivers evaluated on identical unseen bursts at every SNR."
                xLabel="Eb/N0 (dB)"
                yLabel="log₁₀(BER)"
                traces={nnSweepTraces}
                height={230}
                yZeroLine={false}
              />
            </div>

            <BitCompareStrip
              title="First 24 Unseen Test Symbols: Classical MF vs. Neural Network"
              txBits={nnResult.txPreview}
              rows={[
                { label: 'Matched Filter', bits: nnResult.mfPreview, accentClass: 'text-sky-700' },
                { label: nnArch === 'perceptron' ? 'Perceptron NN' : 'MLP NN', bits: nnResult.nnPreview, accentClass: 'text-amber-700' },
              ]}
            />

            <MeasurementsPanel
              title="Head-to-Head Test Evaluation (Identical 1200-Bit Burst)"
              showTheoreticalColumn
              rows={[
                {
                  label: 'Classical Matched Filter BER',
                  theoretical: fmtBer(nnResult.theoryBer),
                  measured: `${fmtBer(nnResult.mfBer)} (${nnResult.mfErrors} errs · ${(nnResult.mfAccuracy * 100).toFixed(2)}% acc)`,
                },
                {
                  label: `${nnArch === 'perceptron' ? 'Perceptron' : 'MLP'} Neural Receiver BER`,
                  theoretical: fmtBer(nnResult.theoryBer),
                  measured: `${fmtBer(nnResult.nnBer)} (${nnResult.nnErrors} errs · ${(nnResult.nnAccuracy * 100).toFixed(2)}% acc)`,
                },
                {
                  label: 'Decision Agreement (MF vs. NN)',
                  theoretical: '≈ 100% under AWGN',
                  measured: `${nnResult.agreementPct.toFixed(2)}% (${nnResult.disagreementCount} disagreements)`,
                },
                {
                  label: 'Weight Vector Cosine Similarity ρ',
                  theoretical: '1.000 (linear AWGN)',
                  measured: nnResult.weightCosineSimilarity.toFixed(4),
                  note: '⟨h_MF, w_NN⟩ / (‖h_MF‖·‖w_NN‖)',
                },
              ]}
            />
          </div>
        </div>
      )}

      {/* TAB 3: BER PERFORMANCE LAB */}
      {activeTab === 'ber_lab' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          <div className="xl:col-span-4 space-y-4">
            <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4 space-y-3.5">
              <h2 className="text-sm font-semibold text-slate-900">BER Simulation Controls</h2>
              <SelectControl<RxBerScheme>
                label="Focus Scheme (Waveform & Constellation)"
                value={berFocusScheme}
                onChange={setBerFocusScheme}
                options={ALL_FOCUS_SCHEMES.map((id) => ({
                  value: id,
                  label: RX_SCHEME_META[id].label,
                }))}
              />
              <SliderControl
                label="Eb/N0"
                value={berEbN0Db}
                min={0}
                max={16}
                step={0.5}
                unit="dB"
                onChange={setBerEbN0Db}
              />
              <SliderControl
                label="Burst Size"
                value={berBurstBits}
                min={480}
                max={3600}
                step={240}
                unit="bits"
                onChange={setBerBurstBits}
              />
              <SliderControl
                label="Noise Seed"
                value={berSeed}
                min={1}
                max={999}
                step={1}
                unit="#"
                onChange={setBerSeed}
              />

              <div className="pt-2 border-t border-slate-100 space-y-2">
                <div className="text-xs font-medium text-slate-700">Overlay Curves to Compare</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {BER_COMPARE_OPTIONS.map((id) => {
                    const checked = activeCompared.includes(id);
                    return (
                      <label
                        key={id}
                        className={`flex items-center gap-1.5 px-2 py-1 rounded border text-[11px] cursor-pointer ${
                          checked ? 'bg-sky-50 border-sky-300 text-sky-900' : 'bg-white border-slate-200 text-slate-600'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleComparedScheme(id)}
                          disabled={id === berFocusScheme}
                          className="accent-sky-600"
                        />
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: RX_SCHEME_META[id].color }}
                        />
                        <span className="truncate">{RX_SCHEME_META[id].shortLabel}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="bg-sky-50/70 border border-sky-200 rounded-lg p-3.5 text-xs text-slate-700 space-y-1.5">
              <div className="font-semibold text-sky-900">Normalization Assumptions</div>
              <p className="leading-relaxed">
                Every curve uses average energy per bit <strong>E_b = 1</strong>, single-sided noise PSD{' '}
                <strong>N_0</strong>, independent AWGN per dimension, Gray coding for M &gt; 2, and
                exact timing synchronization. Notice <strong>BPSK = QPSK</strong> on an E_b/N_0 axis!
              </p>
            </div>
          </div>

          <div className="xl:col-span-8 space-y-4">
            <SignalPlot
              title={`Multi-Scheme BER vs. Eb/N0 (${RX_SCHEME_META[berFocusScheme].shortLabel} simulated overlay)`}
              subtitle="Solid = coherent theory, dashed = non-coherent theory, points = simulated AWGN burst."
              xLabel="Eb/N0 (dB)"
              yLabel="log₁₀(BER)"
              traces={berCurveTraces}
              height={280}
              yZeroLine={false}
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <SignalPlot
                title="Transmitted vs. Received Waveform"
                subtitle={`First 12 bits of ${RX_SCHEME_META[berFocusScheme].shortLabel} at Eb/N0 = ${berEbN0Db} dB`}
                xLabel="Time (ms)"
                yLabel="Amplitude (V)"
                traces={[
                  {
                    id: 'clean',
                    label: berResult.cleanTrace.label,
                    x: berResult.cleanTrace.time,
                    y: berResult.cleanTrace.samples,
                    color: '#0284C7',
                    lineWidth: 1.8,
                  },
                  {
                    id: 'noisy',
                    label: berResult.noisyTrace.label,
                    x: berResult.noisyTrace.time,
                    y: berResult.noisyTrace.samples,
                    color: '#94A3B8',
                    lineWidth: 1.2,
                  },
                ]}
                height={265}
                animateWave={false}
              />

              <ConstellationPlot
                title={`${RX_SCHEME_META[berFocusScheme].shortLabel} Constellation / Decision Space`}
                subtitle={
                  berFocusScheme.startsWith('bfsk')
                    ? 'Orthogonal correlator axes (φ₀, φ₁); diagonal boundary r₁ = r₀.'
                    : `Decision grid shown; up to 320 noisy symbols plotted at ${berEbN0Db} dB.`
                }
                idealPoints={berResult.idealConstellation}
                receivedPoints={berResult.receivedConstellation}
                decisionThresholds={berResult.decisionThresholds}
                height={265}
              />
            </div>

            <BitCompareStrip
              title={`16-Bit Frame Recovery (${berResult.frameErrors} frame errors)`}
              txBits={berResult.txFrameBits}
              rows={[
                {
                  label: `Rx (${RX_SCHEME_META[berFocusScheme].shortLabel})`,
                  bits: berResult.rxFrameBits,
                  accentClass: 'text-sky-700',
                },
              ]}
            />

            <MeasurementsPanel
              title="Selected Scheme BER & Closed-Form Reference"
              showTheoreticalColumn
              rows={[
                {
                  label: RX_SCHEME_META[berFocusScheme].label,
                  theoretical: fmtBer(berResult.focusTheoreticalBer),
                  measured: `${fmtBer(berResult.focusMeasuredBer)} (${berResult.focusErrors}/${berResult.burstBits} errs)`,
                  note: RX_SCHEME_META[berFocusScheme].formula,
                },
                {
                  label: 'Bits per Symbol / Constellation Order',
                  theoretical: `${RX_SCHEME_META[berFocusScheme].bitsPerSymbol} bits/sym`,
                  measured: `M = ${RX_SCHEME_META[berFocusScheme].orderM} (${RX_SCHEME_META[berFocusScheme].envelope} envelope)`,
                },
              ]}
            />
          </div>
        </div>
      )}

      {/* TAB 4: BANDWIDTH-POWER TRADE-OFFS */}
      {activeTab === 'tradeoffs' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          <div className="xl:col-span-4 space-y-4">
            <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4 space-y-3.5">
              <h2 className="text-sm font-semibold text-slate-900">Trade-Off Parameters</h2>
              <SliderControl
                label="Target Bit Rate (R_b)"
                value={tpBitRateMbps}
                min={1}
                max={100}
                step={1}
                unit="Mbps"
                onChange={setTpBitRateMbps}
              />
              <SliderControl
                label="Target BER (10⁻ⁿ)"
                value={tpTargetBerExp}
                min={3}
                max={7}
                step={1}
                unit="exp"
                onChange={setTpTargetBerExp}
                hint={`Target uncoded BER = 10⁻${tpTargetBerExp}`}
              />
              <SliderControl
                label="Raised-Cosine Roll-off (α)"
                value={tpRollOff}
                min={0}
                max={0.75}
                step={0.05}
                unit="α"
                onChange={setTpRollOff}
                hint="Passband B = R_s(1 + α) for linear ASK/PSK/QAM."
              />
            </div>

            <div className="bg-sky-50/70 border border-sky-200 rounded-lg p-3.5 text-xs text-slate-700 space-y-1.5">
              <div className="font-semibold text-sky-900">Bandwidth–Power Interpretation</div>
              <p className="leading-relaxed">
                Moving up-right toward 64-QAM/256-QAM saves precious spectrum (higher η = R_b/B) at
                the cost of higher required Eb/N0 and linear amplifiers. Moving left lowers power or
                complexity. No reliable system can operate left of the dashed Shannon limit curve.
              </p>
              <p className="font-mono text-[11px] text-sky-800">
                Shannon Limit at η = 2 b/s/Hz: {shannonEbN0LimitDb(2).toFixed(2)} dB
              </p>
            </div>
          </div>

          <div className="xl:col-span-8 space-y-4">
            <SignalPlot
              title="Bandwidth–Power Plane vs. Shannon Capacity Bound"
              subtitle={`Required Eb/N0 (dB) to achieve BER = 10⁻${tpTargetBerExp} plotted against spectral efficiency η (α = ${tpRollOff.toFixed(2)}).`}
              xLabel="Required Eb/N0 (dB)"
              yLabel="Spectral Efficiency η (bits/s/Hz)"
              traces={shannonPlaneTraces}
              height={295}
              yZeroLine={false}
              animateWave={false}
            />

            <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4">
              <h3 className="text-sm font-semibold text-slate-900 mb-3">
                Complete Comparison Table ({tpBitRateMbps} Mbps · BER = 10⁻{tpTargetBerExp} · α = {tpRollOff.toFixed(2)})
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs whitespace-nowrap">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 text-left">
                      <th className="py-1.5 pr-3">Scheme</th>
                      <th className="py-1.5 px-2 text-right">M (k)</th>
                      <th className="py-1.5 px-2 text-right">BW (MHz)</th>
                      <th className="py-1.5 px-2 text-right">η (b/s/Hz)</th>
                      <th className="py-1.5 px-2 text-right">Req Eb/N0</th>
                      <th className="py-1.5 px-2 text-right">Req SNR</th>
                      <th className="py-1.5 px-2 text-right">Gap to Sh.</th>
                      <th className="py-1.5 px-2 text-right">vs BPSK</th>
                      <th className="py-1.5 px-2">Envelope</th>
                      <th className="py-1.5 pl-2">Complexity</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {tradeoffs.rows.map((r) => (
                      <tr key={r.scheme} className="hover:bg-slate-50">
                        <td className="py-1.5 pr-3 font-sans font-medium text-slate-900 flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: r.color }} />
                          {r.shortLabel}
                        </td>
                        <td className="py-1.5 px-2 text-right text-slate-700">{r.orderM} ({r.bitsPerSymbol})</td>
                        <td className="py-1.5 px-2 text-right text-slate-700">{r.bandwidthMhz.toFixed(2)}</td>
                        <td className="py-1.5 px-2 text-right text-sky-700 font-semibold">{r.spectralEfficiencyBpsHz.toFixed(2)}</td>
                        <td className="py-1.5 px-2 text-right text-slate-900">{r.requiredEbN0Db.toFixed(2)} dB</td>
                        <td className="py-1.5 px-2 text-right text-slate-700">{r.requiredSnrDb.toFixed(2)} dB</td>
                        <td className="py-1.5 px-2 text-right text-amber-700">{r.gapToShannonDb.toFixed(2)} dB</td>
                        <td className={`py-1.5 px-2 text-right ${r.relativePowerDbVsBpsk > 0.05 ? 'text-rose-700' : 'text-emerald-700'}`}>
                          {r.relativePowerDbVsBpsk >= 0 ? '+' : ''}
                          {r.relativePowerDbVsBpsk.toFixed(2)} dB
                        </td>
                        <td className="py-1.5 px-2 font-sans text-slate-600">{r.envelope}</td>
                        <td className="py-1.5 pl-2 font-sans text-slate-600">{r.complexity}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: REAL-WORLD APPLICATIONS */}
      {activeTab === 'applications' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          <div className="xl:col-span-4 space-y-4">
            <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4 space-y-3.5">
              <h2 className="text-sm font-semibold text-slate-900">Link Scenario Recommender</h2>
              <SelectControl<AppPriority>
                label="Primary Design Priority"
                value={appPriority}
                onChange={setAppPriority}
                options={[
                  { value: 'max_throughput', label: 'Maximize Throughput (Spectrum-limited)' },
                  { value: 'power_limited', label: 'Power-Limited (Long range / Satellite)' },
                  { value: 'constant_env', label: 'Constant Envelope (Nonlinear PA)' },
                  { value: 'low_cost', label: 'Ultra-Low Cost / Low Power Rx' },
                ]}
              />
              <SliderControl
                label="Available Channel SNR"
                value={appSnrDb}
                min={0}
                max={34}
                step={1}
                unit="dB"
                onChange={setAppSnrDb}
              />
              <SliderControl
                label="Channel Bandwidth"
                value={appBwMhz}
                min={0.5}
                max={80}
                step={0.5}
                unit="MHz"
                onChange={setAppBwMhz}
              />

              <div className="bg-emerald-50 border border-emerald-200 rounded-md p-3 space-y-1.5 text-xs">
                <div className="text-[11px] font-mono text-emerald-700 font-semibold">
                  RECOMMENDED MODULATION
                </div>
                <div className="text-sm font-bold text-slate-900">{recommendation.title}</div>
                <div className="font-mono text-emerald-800">
                  Est. Rate: {recommendation.achievableRateMbps.toFixed(1)} Mbps ({recommendation.realWorldMatch})
                </div>
                <p className="text-slate-700 leading-relaxed">{recommendation.rationale}</p>
              </div>
            </div>
          </div>

          <div className="xl:col-span-8 grid grid-cols-1 md:grid-cols-2 gap-4">
            {REAL_WORLD_APPLICATIONS.map((app) => (
              <div
                key={app.id}
                className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5 flex flex-col justify-between"
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900">{app.system}</h3>
                    <span className="text-[11px] font-mono font-semibold text-sky-700 bg-sky-50 border border-sky-200 rounded px-1.5 py-0.5 shrink-0">
                      {app.primaryFamily}
                    </span>
                  </div>
                  <p className="text-[11px] font-mono text-slate-500">{app.standard}</p>
                  <div className="text-xs font-medium text-slate-800">{app.modulations}</div>
                  <p className="text-xs text-slate-600 leading-relaxed">{app.whyChosen}</p>
                </div>
                <div className="pt-2 border-t border-slate-100 text-[11px] space-y-1 text-slate-600">
                  <div>
                    <span className="font-semibold text-slate-700">SNR / BW:</span> {app.typicalSnrRange} · {app.typicalBandwidth}
                  </div>
                  <div>
                    <span className="font-semibold text-slate-700">Receiver:</span> {app.receiverType}
                  </div>
                  <div>
                    <span className="font-semibold text-slate-700">Trade-off:</span> {app.tradeOff}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 6: ADAPTIVE MODULATION & CODING (AMC) */}
      {activeTab === 'amc' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          <div className="xl:col-span-4 space-y-4">
            <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4 space-y-3.5">
              <h2 className="text-sm font-semibold text-slate-900">AMC Controls</h2>
              <SelectControl<AmcChannelProfile>
                label="Channel SNR Profile"
                value={amcProfile}
                onChange={setAmcProfile}
                options={[
                  { value: 'mobile_fading', label: 'Mobile Multipath Fading' },
                  { value: 'distance_walk', label: 'Cell-Center to Cell-Edge Walk' },
                  { value: 'burst_shadowing', label: 'Burst Shadowing / Blockage' },
                  { value: 'static', label: 'Static Link' },
                ]}
              />
              <SliderControl
                label="Mean Channel SNR"
                value={amcMeanSnrDb}
                min={0}
                max={30}
                step={0.5}
                unit="dB"
                onChange={setAmcMeanSnrDb}
              />
              <SliderControl
                label="Channel Bandwidth"
                value={amcBwMhz}
                min={5}
                max={100}
                step={5}
                unit="MHz"
                onChange={setAmcBwMhz}
              />
              <SliderControl
                label="Target Post-FEC BER (10⁻ⁿ)"
                value={amcTargetBerExp}
                min={3}
                max={6}
                step={1}
                unit="exp"
                onChange={setAmcTargetBerExp}
              />
              <SliderControl
                label="CP / Pilot Overhead"
                value={amcOverheadPct}
                min={0}
                max={40}
                step={5}
                unit="%"
                onChange={setAmcOverheadPct}
              />
              <SliderControl
                label="Switch Hysteresis"
                value={amcHysteresisDb}
                min={0}
                max={3}
                step={0.5}
                unit="dB"
                onChange={setAmcHysteresisDb}
              />
              <SliderControl
                label="CQI Feedback Delay"
                value={amcFeedbackDelay}
                min={0}
                max={5}
                step={1}
                unit="slot"
                onChange={setAmcFeedbackDelay}
              />
              <SliderControl
                label="Fixed Baseline MCS"
                value={amcFixedMcs}
                min={0}
                max={8}
                step={1}
                unit="#"
                onChange={setAmcFixedMcs}
              />
              <SliderControl
                label="Seed"
                value={amcSeed}
                min={1}
                max={999}
                step={1}
                unit="#"
                onChange={setAmcSeed}
              />
            </div>

            <div className="bg-sky-50/70 border border-sky-200 rounded-lg p-3.5 text-xs text-slate-700 space-y-1.5">
              <div className="font-semibold text-sky-900">Coding Gain Model Note</div>
              <p className="leading-relaxed">
                This simulator models LDPC/Turbo FEC via a parametric coding-gain offset (2.6–5.5 dB
                depending on code rate R) rather than full bit-level parity decoding, combined with a
                1000-bit transport-block HARQ goodput approximation.
              </p>
            </div>
          </div>

          <div className="xl:col-span-8 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <SignalPlot
                title="Channel SNR & Delayed CQI Feedback (60 Slots)"
                subtitle={`Delayed feedback (${amcFeedbackDelay} slot${amcFeedbackDelay === 1 ? '' : 's'}) causes lag during steep fades.`}
                xLabel="Slot Time (ms)"
                yLabel="SNR (dB)"
                traces={amcTimeSnrTraces}
                height={225}
                animateWave={false}
              />
              <SignalPlot
                title="Effective Goodput Over Time (AMC vs. Fixed)"
                subtitle="HARQ-adjusted throughput R_eff × (1 − BLER) against Shannon limit."
                xLabel="Slot Time (ms)"
                yLabel="Goodput (Mbps)"
                traces={amcTimeRateTraces}
                height={225}
                yZeroLine={false}
                animateWave={false}
              />
            </div>

            <SignalPlot
              title="AMC Throughput Staircase vs. Shannon Capacity"
              subtitle={`Discrete MCS steps climb automatically as SNR improves (overhead = ${amcOverheadPct}%).`}
              xLabel="SNR (dB)"
              yLabel="Throughput (Mbps)"
              traces={amcStaircaseTraces}
              height={240}
              yZeroLine={false}
              animateWave={false}
            />

            <MeasurementsPanel
              title="AMC Link Adaptation Summary"
              rows={[
                {
                  label: 'Active MCS at Mean SNR',
                  measured:
                    amcResult.activeMcsIndex >= 0
                      ? `${amcResult.activeMcs.name} (${amcResult.instantThroughputMbps.toFixed(1)} Mbps)`
                      : 'OUTAGE (below MCS 0 threshold)',
                  note: `Shannon ceiling at ${amcMeanSnrDb} dB: ${amcResult.shannonAtCurrentSnrMbps.toFixed(1)} Mbps`,
                },
                {
                  label: 'Average AMC Goodput vs. Fixed Baseline',
                  measured: `${amcResult.avgAmcThroughputMbps.toFixed(1)} Mbps vs. ${amcResult.avgFixedThroughputMbps.toFixed(1)} Mbps (MCS ${amcFixedMcs})`,
                },
                {
                  label: 'Outage Rate (BLER > 0.5)',
                  measured: `AMC ${amcResult.outageRatePct.toFixed(1)}% vs. Fixed ${amcResult.fixedOutageRatePct.toFixed(1)}%`,
                },
                {
                  label: 'Total MCS Transitions (60 slots)',
                  measured: `${amcResult.mcsSwitchCount} switches`,
                  note: `Controlled by ${amcHysteresisDb.toFixed(1)} dB hysteresis margin`,
                },
              ]}
            />

            <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4">
              <h3 className="text-sm font-semibold text-slate-900 mb-2.5">
                MCS Table (active row highlighted for {amcMeanSnrDb} dB)
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs whitespace-nowrap">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 text-left">
                      <th className="py-1.5 pr-3">MCS</th>
                      <th className="py-1.5 px-2 text-right">k</th>
                      <th className="py-1.5 px-2 text-right">Code Rate</th>
                      <th className="py-1.5 px-2 text-right">Gain (dB)</th>
                      <th className="py-1.5 px-2 text-right">Eff (b/s/Hz)</th>
                      <th className="py-1.5 px-2 text-right">Min SNR</th>
                      <th className="py-1.5 pl-2 text-right">Net Rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {amcResult.mcsTable.map((m) => {
                      const isActive = m.index === amcResult.activeMcsIndex;
                      const netMbps = amcBwMhz * amcResult.efficiencyFactor * m.spectralEffBpsHz;
                      return (
                        <tr
                          key={m.index}
                          className={isActive ? 'bg-sky-50 text-sky-900 font-semibold' : 'hover:bg-slate-50 text-slate-700'}
                        >
                          <td className="py-1.5 pr-3 font-sans">{m.name}</td>
                          <td className="py-1.5 px-2 text-right">{m.bitsPerSymbol}</td>
                          <td className="py-1.5 px-2 text-right">{m.codeRate.toFixed(2)}</td>
                          <td className="py-1.5 px-2 text-right">{m.codingGainDb.toFixed(1)}</td>
                          <td className="py-1.5 px-2 text-right">{m.spectralEffBpsHz.toFixed(2)}</td>
                          <td className="py-1.5 px-2 text-right">{m.minRequiredSnrDb.toFixed(1)} dB</td>
                          <td className="py-1.5 pl-2 text-right">{netMbps.toFixed(1)} Mbps</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {[
                {
                  std: 'Wi-Fi (802.11ax/be)',
                  detail: 'Rate control adapts per packet (BPSK 1/2 to 1024/4096-QAM 5/6) using ACK/PER statistics and HE/EHT CSI feedback.',
                },
                {
                  std: '4G LTE (3GPP)',
                  detail: 'UE sends 4-bit CQI reports to eNodeB every few subframes; scheduler maps CQI to QPSK–256-QAM with Turbo coding and HARQ.',
                },
                {
                  std: '5G NR (3GPP)',
                  detail: 'Uses fast LDPC coding, sub-band CQI + PMI, slot-based outer-loop link adaptation (OLLA), and up to 1024-QAM downlink.',
                },
              ].map((item) => (
                <div key={item.std} className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs space-y-1">
                  <div className="font-semibold text-slate-900">{item.std}</div>
                  <p className="text-slate-600 leading-relaxed">{item.detail}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
