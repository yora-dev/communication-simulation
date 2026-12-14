import type {
  AmMode,
  DemodulatorKind,
  ModulationGenerationMethod,
  SystemModulationType,
} from '../types/signal';

export type ReceiverControlKey =
  | 'rcTimeConstantMs'
  | 'phaseErrorDeg'
  | 'freqOffsetHz'
  | 'pllLoopBwHz'
  | 'lpfCutoffFactor';

export interface ModulationMetadata {
  id: SystemModulationType;
  name: string;
  shortName: string;
  family: 'amplitude' | 'angle';
  variedCarrierParameter: string;
  carrierStatus: string;
  bandwidthFormula: string;
  powerCharacteristics: string;
  equations: string[];
  compatibleDemodulators: DemodulatorKind[];
  defaultDemodulator: DemodulatorKind;
  assumptionsAndLimitations: string;
  studentPrompts: string[];
}

export interface DemodulatorMetadata {
  id: DemodulatorKind;
  name: string;
  shortName: string;
  category: 'Envelope' | 'Coherent / I-Q' | 'FM Angle' | 'PM Angle';
  compatibleModulations: SystemModulationType[];
  requiredConditions: string;
  synchronizationNeeds: string;
  theorySummary: string;
  equation: string;
  complexity: 'Low' | 'Moderate' | 'High';
  controls: ReceiverControlKey[];
}

export interface CompatibilityCheckParams {
  amModulationIndex?: number;
  vsbVestigeRatio?: number;
  fmFrequencyDeviationHz?: number;
  pmPhaseDeviationRad?: number;
  phaseErrorDeg?: number;
  freqOffsetHz?: number;
  rcTimeConstantMs?: number;
  carrierFrequencyHz?: number;
  messageFrequencyHz?: number;
}

export interface CompatibilityCheckResult {
  compatible: boolean;
  severity: 'ok' | 'warning' | 'error';
  summary: string;
  reason: string;
  recommendation: string;
  synchronizationNote: string;
  warningNote?: string;
}

export const MODULATION_ORDER: SystemModulationType[] = [
  'am_conventional',
  'am_dsb_sc',
  'am_ssb_usb',
  'am_ssb_lsb',
  'am_vsb',
  'fm',
  'pm',
];

export const DEMODULATOR_ORDER: DemodulatorKind[] = [
  'envelope_analytic',
  'envelope_diode_rc',
  'coherent_product',
  'costas_coherent',
  'coherent_phasing',
  'fm_analytic_diff',
  'fm_quadrature',
  'fm_pll',
  'pm_coherent_phase',
  'pm_limiter_integrator',
];

export const MODULATION_CATALOG: Record<SystemModulationType, ModulationMetadata> = {
  am_conventional: {
    id: 'am_conventional',
    name: 'Conventional AM (DSB-LC)',
    shortName: 'Conv. AM',
    family: 'amplitude',
    variedCarrierParameter: 'Carrier envelope amplitude: Ac[1 + μ·m_n(t)]',
    carrierStatus: 'Transmitted carrier at fc (large continuous carrier component)',
    bandwidthFormula: 'B_T = 2·W (twice baseband bandwidth)',
    powerCharacteristics:
      'Power-inefficient: carrier takes Pc = Ac²/2; max single-tone efficiency η ≤ 33.3% at μ = 1.0.',
    equations: [
      's(t) = Ac [1 + μ·m_n(t)] cos(2πfc t)',
      'P_t = P_c (1 + μ²/2),  η = μ² / (2 + μ²)',
    ],
    compatibleDemodulators: [
      'envelope_analytic',
      'envelope_diode_rc',
      'coherent_product',
      'costas_coherent',
    ],
    defaultDemodulator: 'envelope_analytic',
    assumptionsAndLimitations:
      'Non-coherent envelope detectors require μ ≤ 1 and Ac ≫ noise; overmodulation (μ > 1) flips carrier phase and distorts envelope detection (though coherent detection still recovers m(t)).',
    studentPrompts: [
      'Raise μ to 1.4 and compare Analytic Envelope vs Coherent Product recovery.',
      'Observe how the strong carrier spike at fc enables envelope detection at the cost of power efficiency.',
    ],
  },
  am_dsb_sc: {
    id: 'am_dsb_sc',
    name: 'DSB-SC (Suppressed Carrier)',
    shortName: 'DSB-SC',
    family: 'amplitude',
    variedCarrierParameter: 'Signed carrier amplitude: Ac·μ·m_n(t) (180° phase flip on zero crossings)',
    carrierStatus: 'Suppressed carrier (0 W at fc)',
    bandwidthFormula: 'B_T = 2·W (both USB and LSB transmitted)',
    powerCharacteristics:
      '100% of transmitted power is carried in the two information sidebands (twice the power efficiency of 100%-modulated AM).',
    equations: [
      's(t) = Ac·m_s(t)·cos(2πfc t)',
      'SNR_o = γ = 2·SNR_IF (with synchronous local oscillator)',
    ],
    compatibleDemodulators: ['coherent_product', 'costas_coherent'],
    defaultDemodulator: 'coherent_product',
    assumptionsAndLimitations:
      'Cannot use envelope detection because the envelope |m(t)| rectifies negative values. Requires phase- and frequency-synchronized local oscillator or a Costas carrier-recovery loop.',
    studentPrompts: [
      'Test a 30° LO phase offset with Coherent Product vs Costas Loop self-synchronization.',
      'Try forcing an Envelope Detector in Manual Mode to inspect rectified |m(t)| distortion.',
    ],
  },
  am_ssb_usb: {
    id: 'am_ssb_usb',
    name: 'SSB-USB (Upper Sideband)',
    shortName: 'SSB-USB',
    family: 'amplitude',
    variedCarrierParameter: 'Analytical upper-sideband quadrature pair (envelope + phase)',
    carrierStatus: 'Suppressed carrier and suppressed lower sideband',
    bandwidthFormula: 'B_T = W (minimum analog RF bandwidth)',
    powerCharacteristics:
      '100% power efficiency in a single sideband; half the RF bandwidth of DSB-SC/AM and same output SNR as DSB-SC for equal signal power.',
    equations: [
      's_USB(t) = Ac [m_n(t) cos(2πfc t) − H{m_n(t)} sin(2πfc t)]',
      'B_T = W,  SNR_o = γ = SNR_IF',
    ],
    compatibleDemodulators: ['coherent_product', 'coherent_phasing'],
    defaultDemodulator: 'coherent_phasing',
    assumptionsAndLimitations:
      'Hilbert phase-shift modulation struggles with sharp DC/very-low-frequency components. Standard Costas loops cannot lock on asymmetric SSB; coherent LO or I/Q Hartley phasing is required.',
    studentPrompts: [
      'Compare occupied spectrum width against Conventional AM and DSB-SC.',
      'Compare Coherent Product vs I/Q Hartley Phasing under low SNR to inspect image-sideband noise rejection.',
    ],
  },
  am_ssb_lsb: {
    id: 'am_ssb_lsb',
    name: 'SSB-LSB (Lower Sideband)',
    shortName: 'SSB-LSB',
    family: 'amplitude',
    variedCarrierParameter: 'Analytical lower-sideband quadrature pair (fc − fm)',
    carrierStatus: 'Suppressed carrier and suppressed upper sideband',
    bandwidthFormula: 'B_T = W (occupies [fc − W, fc])',
    powerCharacteristics:
      'Identical spectral and power efficiency to SSB-USB, placing all message energy immediately below fc.',
    equations: [
      's_LSB(t) = Ac [m_n(t) cos(2πfc t) + H{m_n(t)} sin(2πfc t)]',
      'B_T = W,  SNR_o = γ = SNR_IF',
    ],
    compatibleDemodulators: ['coherent_product', 'coherent_phasing'],
    defaultDemodulator: 'coherent_phasing',
    assumptionsAndLimitations:
      'Requires fc > W so the lower sideband does not fold past 0 Hz. Requires coherent reference or Hartley phasing detector.',
    studentPrompts: [
      'Inspect the passband spectrum to confirm energy sits strictly below fc.',
      'Observe frequency-offset speech/tone pitch shift when Δf_LO ≠ 0 Hz.',
    ],
  },
  am_vsb: {
    id: 'am_vsb',
    name: 'VSB (Vestigial Sideband)',
    shortName: 'VSB',
    family: 'amplitude',
    variedCarrierParameter: 'Asymmetric vestige-shaped suppressed-carrier AM',
    carrierStatus: 'Suppressed carrier; full USB + shaped partial LSB vestige',
    bandwidthFormula: 'B_T = (1 + α_v)·W  (typical vestige α_v = 0.15–0.40)',
    powerCharacteristics:
      'Trades a modest vestige bandwidth above SSB (W + fv) to preserve near-DC baseband components without an abrupt brick-wall Hilbert filter.',
    equations: [
      'H(fc − δ) + H(fc + δ) = 1  for |δ| ≤ fv = α_v·W',
      'B_T = W + f_v = (1 + α_v)·W',
    ],
    compatibleDemodulators: ['coherent_product'],
    defaultDemodulator: 'coherent_product',
    assumptionsAndLimitations:
      'Complementary filter symmetry around fc is essential so USB + vestigial LSB recombine without amplitude tilt during synchronous coherent detection.',
    studentPrompts: [
      'Vary the VSB vestige ratio α_v and watch the LSB vestige grow or shrink in the RF spectrum.',
      'Compare Square/Pulse wave recovery between SSB and VSB near low frequencies.',
    ],
  },
  fm: {
    id: 'fm',
    name: 'Frequency Modulation (FM)',
    shortName: 'FM',
    family: 'angle',
    variedCarrierParameter: 'Instantaneous frequency: f_i(t) = fc + k_f · m(t)',
    carrierStatus: 'Constant-envelope carrier; power shared across Bessel sidebands Jn(β)',
    bandwidthFormula: "Carson's Rule: B_T ≈ 2(Δf + W) = 2(β + 1)W",
    powerCharacteristics:
      'Constant envelope Pt = Ac²/2 regardless of message; trades RF bandwidth for (3/2)β² SNR gain above ~10 dB threshold.',
    equations: [
      's_FM(t) = Ac cos(2πfc t + 2πk_f ∫ m(τ)dτ)',
      'SNR_o = (3/2)·β²·γ   (above threshold)',
    ],
    compatibleDemodulators: ['fm_analytic_diff', 'fm_quadrature', 'fm_pll'],
    defaultDemodulator: 'fm_analytic_diff',
    assumptionsAndLimitations:
      'Non-linear below ~10 dB IF SNR (FM threshold clicks). Envelope detectors yield constant DC; coherent AM mixers distort cos(φ(t)).',
    studentPrompts: [
      'Compare Phase-Derivative Discriminator, Quadrature Coincidence, and 2nd-Order PLL at SNR = 10 dB vs 22 dB.',
      'Increase Δf to observe wideband Bessel spectral spreading and post-detection noise suppression.',
    ],
  },
  pm: {
    id: 'pm',
    name: 'Phase Modulation (PM)',
    shortName: 'PM',
    family: 'angle',
    variedCarrierParameter: 'Instantaneous phase deviation: Δφ(t) = k_p · m(t)',
    carrierStatus: 'Constant-envelope carrier; sidebands governed by Jn(Δθ)',
    bandwidthFormula: "Carson's Rule: B_T ≈ 2(Δθ + 1)W",
    powerCharacteristics:
      'Constant envelope Pt = Ac²/2; flat baseband noise PSD yields SNR_o = (1/2)Δθ² γ above threshold.',
    equations: [
      's_PM(t) = Ac cos(2πfc t + k_p·m(t))',
      'SNR_o = (1/2)·Δθ²·γ   (above threshold)',
    ],
    compatibleDemodulators: ['pm_coherent_phase', 'pm_limiter_integrator'],
    defaultDemodulator: 'pm_coherent_phase',
    assumptionsAndLimitations:
      'Direct phase unwrapping requires |Δφ(t)| step changes < π rad/sample and a known carrier frequency reference; an FM discriminator + integrator recovers PM up to a DC constant.',
    studentPrompts: [
      'Compare Direct Unwrapped Phase Demodulation against FM Limiter-Discriminator + Integrator.',
      'Test a triangular or square wave to see how PM phase steps create sharp frequency spikes.',
    ],
  },
};

export const DEMODULATOR_CATALOG: Record<DemodulatorKind, DemodulatorMetadata> = {
  envelope_analytic: {
    id: 'envelope_analytic',
    name: 'Ideal Analytic Envelope Detector',
    shortName: 'Analytic Env.',
    category: 'Envelope',
    compatibleModulations: ['am_conventional'],
    requiredConditions: 'Conventional AM with μ ≤ 1 and adequate carrier-to-noise ratio.',
    synchronizationNeeds: 'Non-coherent (no local oscillator phase or frequency reference required).',
    theorySummary:
      'Extracts the instantaneous analytic envelope |z(t)| = |r(t) + j·H{r(t)}|, removes the DC carrier term Ac, and applies baseband low-pass filtering.',
    equation: 'm̂(t) ∝ LPF{|r(t) + j·H{r(t)}|} − mean',
    complexity: 'Low',
    controls: ['lpfCutoffFactor'],
  },
  envelope_diode_rc: {
    id: 'envelope_diode_rc',
    name: 'Diode + RC Peak Detector',
    shortName: 'Diode + RC',
    category: 'Envelope',
    compatibleModulations: ['am_conventional'],
    requiredConditions: 'Conventional AM (μ ≤ 1) with RC chosen such that 1/fc ≪ τ_RC ≪ 1/fm.',
    synchronizationNeeds: 'Non-coherent passive circuit; sensitive to RC time-constant tuning.',
    theorySummary:
      'Models half-wave diode rectification and capacitor exponential decay v[n] = max(r[n], v[n−1]·e^(−Ts/τ)). Small τ causes carrier ripple; large τ causes diagonal clipping.',
    equation: 'v_C[n] = max(r[n], v_C[n−1]·exp(−T_s / τ_RC))',
    complexity: 'Low',
    controls: ['rcTimeConstantMs', 'lpfCutoffFactor'],
  },
  coherent_product: {
    id: 'coherent_product',
    name: 'Coherent Synchronous Product Detector',
    shortName: 'Coherent Product',
    category: 'Coherent / I-Q',
    compatibleModulations: ['am_conventional', 'am_dsb_sc', 'am_ssb_usb', 'am_ssb_lsb', 'am_vsb'],
    requiredConditions: 'Linear AM-family modulation (works even for overmodulated AM μ > 1).',
    synchronizationNeeds: 'Requires accurate LO carrier frequency (Δf_LO ≈ 0) and phase (cos Δθ).',
    theorySummary:
      'Multiplies the received signal by 2·cos(2π(fc + Δf_LO)t + Δθ_LO) and extracts baseband with a zero-phase LPF. Phase offset attenuates gain by cos(Δθ_LO).',
    equation: 'm̂(t) ∝ LPF{ r(t) · 2 cos(2π(fc + Δf_LO)t + Δθ_LO) }',
    complexity: 'Moderate',
    controls: ['phaseErrorDeg', 'freqOffsetHz', 'lpfCutoffFactor'],
  },
  costas_coherent: {
    id: 'costas_coherent',
    name: 'Costas Carrier-Recovery Loop',
    shortName: 'Costas Loop',
    category: 'Coherent / I-Q',
    compatibleModulations: ['am_dsb_sc', 'am_conventional'],
    requiredConditions: 'Symmetric double-sideband AM or DSB-SC with moderate initial LO offset.',
    synchronizationNeeds: 'Self-synchronizing feedback loop; pulls in phase/frequency offsets automatically.',
    theorySummary:
      'Uses coupled I and Q arms with a decision-directed phase detector e = sign(I)·Q driving a PI loop filter to lock the local VCO onto a suppressed carrier.',
    equation: 'e[n] = sign(I[n])·Q[n],   ω_vco[n+1] = ω_vco[n] + Kp·e + Ki∫e',
    complexity: 'High',
    controls: ['phaseErrorDeg', 'freqOffsetHz', 'pllLoopBwHz', 'lpfCutoffFactor'],
  },
  coherent_phasing: {
    id: 'coherent_phasing',
    name: 'I/Q Hartley Phasing SSB Detector',
    shortName: 'Hartley I/Q',
    category: 'Coherent / I-Q',
    compatibleModulations: ['am_ssb_usb', 'am_ssb_lsb'],
    requiredConditions: 'True Single-Sideband (USB or LSB) transmission.',
    synchronizationNeeds: 'Requires coherent I/Q quadrature local oscillators at fc.',
    theorySummary:
      'Demodulates both I and Q baseband rails, phase-shifts Q by 90° via Hilbert transform, and adds/subtracts 0.5·(I ∓ H{Q}) to cancel out-of-band image noise.',
    equation: 'm̂_USB = ½(I − H{Q}),   m̂_LSB = ½(I + H{Q})',
    complexity: 'High',
    controls: ['phaseErrorDeg', 'freqOffsetHz', 'lpfCutoffFactor'],
  },
  fm_analytic_diff: {
    id: 'fm_analytic_diff',
    name: 'FM Analytic Phase-Derivative Discriminator',
    shortName: 'FM Analytic dφ/dt',
    category: 'FM Angle',
    compatibleModulations: ['fm'],
    requiredConditions: 'FM signal pre-filtered to Carson IF bandwidth above ~10 dB threshold.',
    synchronizationNeeds: 'Frequency-referenced (knows fc); immune to constant phase shifts.',
    theorySummary:
      'Bandpass-filters the received signal, computes unwrapped analytic phase via Hilbert transform, differentiates dφ/dt/(2π), and subtracts fc.',
    equation: 'm̂(t) = (1 / 2πk_f)·(d/dt arg{z_IF(t)} − 2πfc)',
    complexity: 'Moderate',
    controls: ['lpfCutoffFactor'],
  },
  fm_quadrature: {
    id: 'fm_quadrature',
    name: 'FM Limiter + Quadrature Coincidence Detector',
    shortName: 'FM Quadrature',
    category: 'FM Angle',
    compatibleModulations: ['fm'],
    requiredConditions: 'FM signal with carrier well above baseband (fc > 2·(Δf + W)).',
    synchronizationNeeds: 'Non-coherent RF delay line τ_q ≈ 1/(4·fc); includes hard amplitude limiter.',
    theorySummary:
      'Hard-limits the IF waveform to strip AM noise, multiplies it with a quarter-cycle delayed replica r_lim(t−τ_q), and low-pass filters to recover sin(2π·Δf·τ_q·m_n(t)).',
    equation: 'm̂(t) ∝ arcsin(LPF{ −2 · u(t) · u(t − τ_q) })',
    complexity: 'Moderate',
    controls: ['lpfCutoffFactor'],
  },
  fm_pll: {
    id: 'fm_pll',
    name: 'FM Second-Order Phase-Locked Loop (PLL)',
    shortName: 'FM PLL',
    category: 'FM Angle',
    compatibleModulations: ['fm'],
    requiredConditions: 'FM signal inside VCO capture/hold-in range; loop BW > message BW.',
    synchronizationNeeds: 'Closed-loop VCO tracks instantaneous frequency deviation around fc + Δf_LO.',
    theorySummary:
      'Tracks incoming FM carrier phase with an amplitude-normalized VCO and PI loop filter; the VCO control voltage tracks k_f·m(t) directly while rejecting out-of-band noise.',
    equation: 'v_ctrl(t) = Kp·e(t) + Ki∫e(τ)dτ  →  ω_vco(t) ≈ ω_c + 2πk_f·m(t)',
    complexity: 'High',
    controls: ['freqOffsetHz', 'pllLoopBwHz', 'lpfCutoffFactor'],
  },
  pm_coherent_phase: {
    id: 'pm_coherent_phase',
    name: 'PM Unwrapped Analytic Phase Detector',
    shortName: 'PM Analytic φ(t)',
    category: 'PM Angle',
    compatibleModulations: ['pm'],
    requiredConditions: 'PM signal within Carson IF bandwidth; phase changes < π rad/sample.',
    synchronizationNeeds: 'Requires known carrier frequency and static phase reference (DC aligned).',
    theorySummary:
      'Bandpass-filters around fc, unwraps analytic phase, subtracts 2π(fc + Δf_LO)t + Δθ_LO, removes static mean phase, and scales by 1/k_p.',
    equation: 'm̂(t) = [ unwrap(arg{z_IF(t)}) − 2πfc·t − φ_0 ] / k_p',
    complexity: 'Moderate',
    controls: ['phaseErrorDeg', 'freqOffsetHz', 'lpfCutoffFactor'],
  },
  pm_limiter_integrator: {
    id: 'pm_limiter_integrator',
    name: 'PM Limiter-Discriminator + Integrator',
    shortName: 'PM Discrim.+Int',
    category: 'PM Angle',
    compatibleModulations: ['pm'],
    requiredConditions: 'Zero-mean AC message waveforms (integrates instantaneous frequency).',
    synchronizationNeeds: 'No static phase reference needed; DC component removed by integration coupling.',
    theorySummary:
      'Demodulates PM using an FM frequency discriminator to obtain dφ/dt = k_p·dm/dt, then integrates over time and removes the DC integration constant.',
    equation: 'm̂(t) = (1/k_p) ∫ (ω_i(t) − ω_c) dt − DC',
    complexity: 'Moderate',
    controls: ['lpfCutoffFactor'],
  },
};

export interface GenerationMethodMetadata {
  id: ModulationGenerationMethod;
  name: string;
  shortName: string;
  compatibleModulations: SystemModulationType[];
  circuitTopology: string;
  equation: string;
  theorySummary: string;
  tradeoffs: string;
  complexity: 'Low' | 'Moderate' | 'High';
  usesMultiplierN?: boolean;
}

export const GENERATION_METHOD_ORDER: ModulationGenerationMethod[] = [
  'direct_product',
  'square_law',
  'switching',
  'balanced_multiplier',
  'dual_am_balanced',
  'ring_modulator',
  'phasing_hartley',
  'frequency_filter',
  'weaver_third',
  'vsb_complementary_filter',
  'direct_vco',
  'indirect_armstrong',
  'direct_phase',
  'indirect_armstrong_pm',
];

export const GENERATION_METHOD_CATALOG: Record<
  ModulationGenerationMethod,
  GenerationMethodMetadata
> = {
  direct_product: {
    id: 'direct_product',
    name: 'Linear Envelope / Product Modulator',
    shortName: 'Linear Product',
    compatibleModulations: ['am_conventional'],
    circuitTopology: 'DC-biased baseband adder + analog four-quadrant multiplier',
    equation: 's(t) = A_c [1 + μ·m_n(t)] cos(2πfc t)',
    theorySummary:
      'Directly multiplies the DC-shifted message [1 + μ·m_n(t)] by the carrier cosine without generating unwanted harmonic products.',
    tradeoffs: 'Cleanest spectrum; requires a linear analog multiplier across the full carrier dynamic range.',
    complexity: 'Low',
  },
  square_law: {
    id: 'square_law',
    name: 'Square-Law Nonlinear Modulator',
    shortName: 'Square-Law',
    compatibleModulations: ['am_conventional'],
    circuitTopology: 'Adder + nonlinear diode/FET (a₁v + a₂v²) + bandpass filter at fc',
    equation: 'v_o = a₁[m(t)+Ac cos ωct] + a₂[m(t)+Ac cos ωct]² → BPF(fc)',
    theorySummary:
      'Sums message and carrier into a square-law nonlinear device; the cross term 2a₂·m(t)·Ac cos(ωct) creates AM sidebands alongside m²(t) and 2fc distortion removed by the BPF.',
    tradeoffs: 'Simple single-diode/FET hardware, but m²(t) spectral tails at 2W leak into the passband if fc is too close to 3W.',
    complexity: 'Low',
  },
  switching: {
    id: 'switching',
    name: 'Switching Chopper Modulator',
    shortName: 'Switching',
    compatibleModulations: ['am_conventional'],
    circuitTopology: 'Carrier-gated half-wave diode switch + bandpass filter at fc',
    equation: 'v_o(t) = [m(t) + Ac cos ωct] · u(cos ωct) → BPF(fc)',
    theorySummary:
      'Uses the carrier as a high-amplitude gating switch (½ + 2/π cos ωct − …) to chop the message + carrier sum, isolating the AM signal at fc with a bandpass filter.',
    tradeoffs: 'High efficiency and low active linearity requirements, but generates odd carrier harmonics (3fc, 5fc) requiring BPF rejection.',
    complexity: 'Moderate',
  },
  balanced_multiplier: {
    id: 'balanced_multiplier',
    name: 'Balanced Product Multiplier',
    shortName: 'Balanced Mult.',
    compatibleModulations: ['am_dsb_sc'],
    circuitTopology: 'Gilbert cell / double-balanced analog multiplier',
    equation: 's(t) = A_c · μ · m_n(t) · cos(2πfc t)',
    theorySummary:
      'Directly forms the bipolar signed product of m(t) and carrier cosine, suppressing the carrier completely at fc.',
    tradeoffs: 'Ideal suppression and zero harmonic spurs; relies on matched differential multiplier transistor pairs.',
    complexity: 'Low',
  },
  dual_am_balanced: {
    id: 'dual_am_balanced',
    name: 'Dual-AM Balanced Canceler',
    shortName: 'Dual-AM Bal.',
    compatibleModulations: ['am_dsb_sc'],
    circuitTopology: 'Two matched AM modulators driven out-of-phase (+m, −m) + subtractor',
    equation: 's(t) = ½ (A_c[1+μm]cos ωct − A_c[1−μm]cos ωct) = A_c μ m cos ωct',
    theorySummary:
      'Uses two conventional AM stages fed with +m(t) and −m(t) and subtracts their outputs so the common carrier cancels out while sidebands add constructively.',
    tradeoffs: 'Built from standard AM blocks; carrier suppression degrades if the two AM branches drift out of amplitude balance.',
    complexity: 'Moderate',
  },
  ring_modulator: {
    id: 'ring_modulator',
    name: 'Diode Ring Switching Modulator',
    shortName: 'Ring Mod.',
    compatibleModulations: ['am_dsb_sc'],
    circuitTopology: '4-diode bridge switched by ±1 square-wave LO + bandpass filter at fc',
    equation: 's(t) = BPF{ (π/4) A_c μ m_n(t) · sgn(cos 2πfc t) }',
    theorySummary:
      'Polarity-reverses the message every carrier half-cycle via a diode ring driven by a square-wave local oscillator, isolating the fundamental DSB-SC component at fc.',
    tradeoffs: 'Classic passive RF hardware with strong carrier isolation; creates 3fc, 5fc switching sidebands filtered at the output.',
    complexity: 'Moderate',
  },
  phasing_hartley: {
    id: 'phasing_hartley',
    name: 'Hartley Phase-Shift (Hilbert I/Q) Method',
    shortName: 'Hartley Phasing',
    compatibleModulations: ['am_ssb_usb', 'am_ssb_lsb'],
    circuitTopology: 'Hilbert 90° phase shifter + quadrature I/Q balanced mixers + summer',
    equation: 's_SSB(t) = A_c [ m(t) cos ωct ∓ H{m(t)} sin ωct ]',
    theorySummary:
      'Generates I and Q modulated paths whose Hilbert phase-shifted sidebands cancel either the LSB (USB mode) or USB (LSB mode) across the whole band simultaneously.',
    tradeoffs: 'Works cleanly down to low fc without sharp crystal filters, but broadband 90° audio phase shifters struggle near DC.',
    complexity: 'High',
  },
  frequency_filter: {
    id: 'frequency_filter',
    name: 'Frequency Discrimination (BPF) Method',
    shortName: 'Filter Method',
    compatibleModulations: ['am_ssb_usb', 'am_ssb_lsb'],
    circuitTopology: 'DSB-SC balanced modulator + steep sideband bandpass filter',
    equation: 's_SSB(t) = H_BPF(f) · [ A_c μ m_n(t) cos ωct ]',
    theorySummary:
      'First produces full DSB-SC and then passes only the desired upper or lower sideband through a realizable sharp bandpass filter with finite transition roll-off near fc.',
    tradeoffs: 'Conceptually straightforward, but low message frequencies near fc experience partial transition-skirt attenuation unless a high-Q crystal filter is used.',
    complexity: 'Moderate',
  },
  weaver_third: {
    id: 'weaver_third',
    name: "Weaver's Third SSB Method",
    shortName: 'Weaver I/Q',
    compatibleModulations: ['am_ssb_usb', 'am_ssb_lsb'],
    circuitTopology: 'Sub-carrier I/Q mixers (f₀ = W/2) → baseband LPFs → RF quadrature upconverter',
    equation: 'Mix at f₀=W/2 → LPF(W/2) → Upconvert to fc ± W/2',
    theorySummary:
      'Avoids wideband 90° Hilbert audio networks by folding the baseband spectrum around its midpoint f₀ = W/2 with simple LPFs, then upconverting via quadrature RF carriers.',
    tradeoffs: 'Eliminates broadband audio phase-shifter tolerances; any sub-carrier leakage lands inside the speech band at fc ± W/2.',
    complexity: 'High',
  },
  vsb_complementary_filter: {
    id: 'vsb_complementary_filter',
    name: 'Complementary Vestigial Sideband Filter',
    shortName: 'Comp. VSB Filter',
    compatibleModulations: ['am_vsb'],
    circuitTopology: 'DSB-SC balanced modulator + complementary roll-off filter around fc',
    equation: 'H(fc − δ) + H(fc + δ) = 1   for |δ| ≤ α_v·W',
    theorySummary:
      'Shapes a gradual odd-symmetric transition skirt across ±α_v·W around fc so USB + vestigial LSB recombine flatly without phase or low-frequency distortion.',
    tradeoffs: 'Preserves DC/low-frequency video/pulse content cleanly at the expense of (1 + α_v)·W bandwidth.',
    complexity: 'Moderate',
  },
  direct_vco: {
    id: 'direct_vco',
    name: 'Direct FM (Voltage-Controlled Oscillator)',
    shortName: 'Direct VCO',
    compatibleModulations: ['fm'],
    circuitTopology: 'Integrates message directly inside carrier VCO instantaneous frequency',
    equation: 's(t) = A_c cos( 2πfc t + 2πk_f ∫ m(τ) dτ )',
    theorySummary:
      'Drives oscillator frequency directly in proportion to m(t), maintaining strictly constant amplitude envelope Ac and linear Δf regardless of modulation index β.',
    tradeoffs: 'Produces arbitrarily wide β linearly without multipliers, though real RF VCOs require AFC stabilization for carrier frequency accuracy.',
    complexity: 'Moderate',
  },
  indirect_armstrong: {
    id: 'indirect_armstrong',
    name: 'Indirect FM (Armstrong NBFM + ×N Multiplier)',
    shortName: 'Armstrong ×N',
    compatibleModulations: ['fm'],
    circuitTopology: 'Message integrator → small-angle NBFM (β_NB = β/N) → ×N multiplier + limiter',
    equation: 'z_NB = 1 + j(β/N)φ_n(t) → Limiter{ Re[z_NB^N · e^(jωct)] }',
    theorySummary:
      'Generates crystal-stable Narrowband FM with β_NB = β/N via quadrature carrier addition and expands deviation ×N through frequency multiplication and hard limiting.',
    tradeoffs: 'Excellent crystal carrier stability; requires β_NB = β/N ≲ 0.3 rad (large N) or arctan(β_NB) introduces odd-harmonic FM distortion.',
    complexity: 'High',
    usesMultiplierN: true,
  },
  direct_phase: {
    id: 'direct_phase',
    name: 'Direct Phase Modulator',
    shortName: 'Direct PM',
    compatibleModulations: ['pm'],
    circuitTopology: 'Linear voltage-variable phase shifter driven by k_p · m(t)',
    equation: 's(t) = A_c cos( 2πfc t + k_p · m(t) )',
    theorySummary:
      'Directly shifts carrier phase linearly with m(t), guaranteeing constant envelope Ac and zero phase nonlinearity even for wide phase deviations Δθ.',
    tradeoffs: 'Ideal linear phase response across large Δθ, whereas analog varactor phase shifters alone are limited to small linear phase spans.',
    complexity: 'Moderate',
  },
  indirect_armstrong_pm: {
    id: 'indirect_armstrong_pm',
    name: 'Indirect NBPM + ×N Phase Multiplier',
    shortName: 'Indirect PM ×N',
    compatibleModulations: ['pm'],
    circuitTopology: 'Small-angle NBPM (Δθ/N) quadrature combiner → ×N multiplier + limiter',
    equation: 'z_NB = 1 + j(Δθ/N)m_n(t) → Limiter{ Re[z_NB^N · e^(jωct)] }',
    theorySummary:
      'Synthesizes narrowband PM at crystal stability using quadrature addition [cos ωct − (Δθ/N)m_n(t) sin ωct], then multiplies phase deviation by N.',
    tradeoffs: 'Practical hardware path for wideband PM from small linear varactor/quadrature modulators; shows arctan compression if Δθ/N > 0.3 rad.',
    complexity: 'High',
    usesMultiplierN: true,
  },
};

export function getGenerationMethodsForMod(
  mod: SystemModulationType
): GenerationMethodMetadata[] {
  return GENERATION_METHOD_ORDER.map((id) => GENERATION_METHOD_CATALOG[id]).filter((meta) =>
    meta.compatibleModulations.includes(mod)
  );
}

export function getDefaultGenerationMethod(
  mod: SystemModulationType
): ModulationGenerationMethod {
  const list = getGenerationMethodsForMod(mod);
  return list[0].id;
}

export function amModeToSystemMod(mode: AmMode): Exclude<SystemModulationType, 'fm' | 'pm'> {
  switch (mode) {
    case 'conventional':
      return 'am_conventional';
    case 'dsb_sc':
      return 'am_dsb_sc';
    case 'ssb_usb':
      return 'am_ssb_usb';
    case 'ssb_lsb':
      return 'am_ssb_lsb';
    case 'vsb':
      return 'am_vsb';
  }
}

export function systemModToAmMode(mod: Exclude<SystemModulationType, 'fm' | 'pm'>): AmMode {
  switch (mod) {
    case 'am_conventional':
      return 'conventional';
    case 'am_dsb_sc':
      return 'dsb_sc';
    case 'am_ssb_usb':
      return 'ssb_usb';
    case 'am_ssb_lsb':
      return 'ssb_lsb';
    case 'am_vsb':
      return 'vsb';
  }
}

export function getCompatibleDemodulators(mod: SystemModulationType): DemodulatorMetadata[] {
  return MODULATION_CATALOG[mod].compatibleDemodulators.map((id) => DEMODULATOR_CATALOG[id]);
}

export function getDefaultDemodulator(mod: SystemModulationType): DemodulatorKind {
  return MODULATION_CATALOG[mod].defaultDemodulator;
}

export function validateModDemodCompatibility(
  modulation: SystemModulationType,
  demodulator: DemodulatorKind,
  params: CompatibilityCheckParams = {}
): CompatibilityCheckResult {
  const modMeta = MODULATION_CATALOG[modulation];
  const demodMeta = DEMODULATOR_CATALOG[demodulator];
  const isCompatible = modMeta.compatibleDemodulators.includes(demodulator);

  if (!isCompatible) {
    let reason = `${demodMeta.name} cannot demodulate ${modMeta.name}.`;
    const recommendation = `Switch to ${DEMODULATOR_CATALOG[modMeta.defaultDemodulator].name} (or another compatible ${modMeta.shortName} detector) in Guided Mode.`;

    if (
      (demodulator === 'envelope_analytic' || demodulator === 'envelope_diode_rc') &&
      (modulation === 'am_dsb_sc' ||
        modulation === 'am_ssb_usb' ||
        modulation === 'am_ssb_lsb' ||
        modulation === 'am_vsb')
    ) {
      reason = `${modMeta.shortName} suppresses the carrier component, so the signal envelope tracks |m(t)| (or its analytic magnitude) and flips carrier phase by 180° at message zero crossings. An envelope detector rectifies negative halves and creates severe harmonic distortion.`;
    } else if (
      (demodulator === 'envelope_analytic' || demodulator === 'envelope_diode_rc') &&
      (modulation === 'fm' || modulation === 'pm')
    ) {
      reason = `${modMeta.shortName} is a constant-envelope angle modulation scheme where information resides entirely in phase/frequency rather than amplitude. Envelope detection yields only a flat DC constant Ac plus noise.`;
    } else if (
      (demodulator === 'coherent_product' ||
        demodulator === 'costas_coherent' ||
        demodulator === 'coherent_phasing') &&
      (modulation === 'fm' || modulation === 'pm')
    ) {
      reason = `Multiplying constant-envelope ${modMeta.shortName} by a local cosine yields 0.5·Ac·cos(φ(t)), a nonlinear cosine warping of angle rather than recovering m(t) linearly.`;
    } else if (
      demodulator === 'coherent_phasing' &&
      (modulation === 'am_conventional' || modulation === 'am_dsb_sc' || modulation === 'am_vsb')
    ) {
      reason = `Hartley I/Q phasing (I ∓ H{Q}) is mathematically tailored to single-sideband spectra. On double-sideband or vestigial signals, the Hilbert cancellation leaves residual sideband crosstalk and distortion.`;
    } else if (
      demodulator === 'costas_coherent' &&
      (modulation === 'am_ssb_usb' || modulation === 'am_ssb_lsb' || modulation === 'am_vsb')
    ) {
      reason = `A standard Costas I/Q loop relies on symmetric double sidebands so Q-arm energy vanishes when locked. Asymmetric ${modMeta.shortName} generates a permanent Hilbert quadrature term that biases the phase detector and prevents clean carrier lock.`;
    } else if (
      (demodulator === 'fm_analytic_diff' ||
        demodulator === 'fm_quadrature' ||
        demodulator === 'fm_pll') &&
      modulation.startsWith('am_')
    ) {
      reason = `Amplitude-modulated waveforms encode information in envelope amplitude, not carrier frequency. Frequency discriminators differentiate noise and produce impulse spikes at DSB-SC 180° phase reversals.`;
    } else if (
      (demodulator === 'fm_analytic_diff' ||
        demodulator === 'fm_quadrature' ||
        demodulator === 'fm_pll') &&
      modulation === 'pm'
    ) {
      reason = `An FM discriminator measures instantaneous frequency (dφ/dt), which for PM recovers the time derivative dm(t)/dt rather than m(t). Pair PM with Unwrapped Phase Detection or Discriminator + Integrator.`;
    } else if (
      (demodulator === 'pm_coherent_phase' || demodulator === 'pm_limiter_integrator') &&
      modulation.startsWith('am_')
    ) {
      reason = `${modMeta.shortName} stores the message in amplitude, whereas PM demodulators extract carrier phase Δφ(t) (which is constant 0 rad for AM/DSB-LC or jumps by ±π at DSB-SC zero crossings).`;
    } else if (
      (demodulator === 'pm_coherent_phase' || demodulator === 'pm_limiter_integrator') &&
      modulation === 'fm'
    ) {
      reason = `FM encodes the time integral ∫m(τ)dτ in carrier phase, so a PM phase detector outputs ∫m(τ)dτ instead of m(t). Use an FM Phase-Derivative Discriminator, Quadrature Detector, or PLL.`;
    }

    return {
      compatible: false,
      severity: 'error',
      summary: `Incompatible Pair: ${modMeta.shortName} × ${demodMeta.shortName}`,
      reason,
      recommendation,
      synchronizationNote: demodMeta.synchronizationNeeds,
    };
  }

  // Compatible pair: check parameter-dependent warnings
  const warnings: string[] = [];

  if (
    modulation === 'am_conventional' &&
    (demodulator === 'envelope_analytic' || demodulator === 'envelope_diode_rc') &&
    (params.amModulationIndex ?? 0.8) > 1.0
  ) {
    warnings.push(
      `Overmodulation active (μ = ${(params.amModulationIndex ?? 0).toFixed(2)} > 1.0): envelope pinches through 0 V with 180° carrier reversals, distorting envelope detection. Lower μ ≤ 1.0 or switch to Coherent Product Detection.`
    );
  }

  if (
    demodulator === 'envelope_diode_rc' &&
    params.rcTimeConstantMs !== undefined &&
    params.carrierFrequencyHz &&
    params.messageFrequencyHz
  ) {
    const tauSec = params.rcTimeConstantMs / 1000;
    const tc = 1 / params.carrierFrequencyHz;
    const tm = 1 / params.messageFrequencyHz;
    const mu = Math.min(0.99, Math.max(0.05, params.amModulationIndex ?? 0.7));
    const maxDiagTau = Math.sqrt(Math.max(0.01, 1 - mu * mu)) / (2 * Math.PI * params.messageFrequencyHz * mu);
    if (tauSec < 2.2 * tc) {
      warnings.push(
        `Small RC time constant (${params.rcTimeConstantMs.toFixed(1)} ms ≈ ${(tauSec / tc).toFixed(1)}/fc): carrier ripple leaks through the rectifier.`
      );
    } else if (tauSec > maxDiagTau || tauSec > 0.7 * tm) {
      warnings.push(
        `Large RC time constant (${params.rcTimeConstantMs.toFixed(1)} ms): capacitor discharges too slowly during modulation troughs, causing diagonal clipping.`
      );
    }
  }

  if (
    (demodulator === 'coherent_product' ||
      demodulator === 'coherent_phasing' ||
      demodulator === 'pm_coherent_phase') &&
    Math.abs(params.phaseErrorDeg ?? 0) >= 75
  ) {
    warnings.push(
      `Severe LO phase offset (${params.phaseErrorDeg}°): cos(Δθ) approaches quadrature null, heavily attenuating or inverting the recovered signal.`
    );
  }

  if (
    (demodulator === 'coherent_product' ||
      demodulator === 'coherent_phasing' ||
      demodulator === 'pm_coherent_phase') &&
    Math.abs(params.freqOffsetHz ?? 0) > 0
  ) {
    warnings.push(
      `LO frequency offset Δf_LO = ${params.freqOffsetHz} Hz introduces multiplicative beat drift / phase ramp distortion.`
    );
  }

  const warningNote = warnings.length > 0 ? warnings.join(' ') : undefined;

  return {
    compatible: true,
    severity: warningNote ? 'warning' : 'ok',
    summary: `Compatible: ${modMeta.shortName} → ${demodMeta.shortName}`,
    reason: demodMeta.theorySummary,
    recommendation: warningNote ?? `Matched receiver topology for ${modMeta.name}.`,
    synchronizationNote: demodMeta.synchronizationNeeds,
    warningNote,
  };
}
