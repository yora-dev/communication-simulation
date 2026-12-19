/**
 * Shared types for the ECEG-3174 Communication Systems Simulator.
 * Every module exchanges signals using SignalData and SpectrumData.
 */

export type SignalStageType =
  | 'sinusoid'
  | 'cosine'
  | 'square'
  | 'sawtooth'
  | 'triangular'
  | 'rectangular_pulse'
  | 'composite'
  | 'transformed'
  | 'message'
  | 'carrier'
  | 'am_conventional'
  | 'am_dsb_sc'
  | 'am_ssb_usb'
  | 'am_ssb_lsb'
  | 'am_vsb'
  | 'fm_modulated'
  | 'pm_modulated'
  | 'phase_deviation'
  | 'channel_attenuated'
  | 'channel_noise'
  | 'channel_output'
  | 'demodulated'
  | 'quadrature'
  | 'envelope'
  | 'instantaneous_phase'
  | 'instantaneous_frequency';

export type WaveformKind =
  | 'sinusoid'
  | 'cosine'
  | 'square'
  | 'sawtooth'
  | 'triangular'
  | 'rectangular_pulse';

export type SignalCombineOp = 'add' | 'subtract' | 'multiply' | 'average';

export type RectificationMode = 'none' | 'full_wave' | 'half_wave';

export type CalculusOpMode = 'none' | 'derivative' | 'integral' | 'even_part' | 'odd_part';

export interface SignalTransformOptions {
  amplitudeScale: number;
  invert: boolean;
  dcShift: number;
  rectification: RectificationMode;
  timeShiftMs: number;
  timeScaleFactor: number;
  reverseTime: boolean;
  periodicWrap: boolean;
  calculusOp: CalculusOpMode;
}

export type WindowType = 'rectangular' | 'hann' | 'hamming' | 'blackman';

export type AmMode = 'conventional' | 'dsb_sc' | 'ssb_usb' | 'ssb_lsb' | 'vsb';

export type SystemModulationType =
  | 'am_conventional'
  | 'am_dsb_sc'
  | 'am_ssb_usb'
  | 'am_ssb_lsb'
  | 'am_vsb'
  | 'fm'
  | 'pm';

export type DemodulatorKind =
  | 'envelope_analytic'
  | 'envelope_diode_rc'
  | 'coherent_product'
  | 'costas_coherent'
  | 'coherent_phasing'
  | 'fm_analytic_diff'
  | 'fm_quadrature'
  | 'fm_pll'
  | 'pm_coherent_phase'
  | 'pm_limiter_integrator';

export type SelectionInteractionMode = 'guided' | 'manual';

export type ModulationGenerationMethod =
  | 'direct_product'
  | 'square_law'
  | 'switching'
  | 'balanced_multiplier'
  | 'dual_am_balanced'
  | 'ring_modulator'
  | 'phasing_hartley'
  | 'frequency_filter'
  | 'weaver_third'
  | 'vsb_complementary_filter'
  | 'direct_vco'
  | 'indirect_armstrong'
  | 'direct_phase'
  | 'indirect_armstrong_pm';

export interface SignalData {
  samples: number[];
  samplingRate: number;
  time: number[];
  signalType: SignalStageType;
  label: string;
  unit: string;
  parameters: Record<string, number | string | boolean>;
}

export interface ToneComponent {
  id: string;
  waveform?: WaveformKind;
  amplitude: number; // Volts
  frequency: number; // Hz
  phaseDeg: number; // Degrees
  dutyCycle?: number; // For rectangular_pulse in (0, 1]
  polarity?: 'unipolar' | 'bipolar'; // For square / rectangular_pulse
  sawtoothSlope?: 'rising' | 'falling'; // For sawtooth
  enabled: boolean;
}

export interface SpectrumData {
  frequencies: number[];
  magnitudes: number[]; // Single-sided amplitude (V or normalized)
  magnitudesDb: number[]; // 20*log10(mag) relative to 1V
  phasesRad: number[];
  binSpacingHz: number;
  fundamentalResolutionHz: number;
  fftLength: number;
  originalLength: number;
  windowType: WindowType;
  coherentGain: number;
  nyquistFrequency: number;
}

export interface SignalMeasurements {
  peakMax: number;
  peakMin: number;
  peakAmplitude: number;
  peakToPeak: number;
  mean: number;
  rms: number;
  normalizedPower: number; // Mean square (V^2) assuming 1 Ohm reference
  loadPowerWatts: number | null; // V_rms^2 / R_L if loadResistanceOhm provided
  loadResistanceOhm: number | null;
  dominantFrequencyHz: number;
  dominantMagnitude: number;
  periodSeconds: number | null;
  samplingRateHz: number;
  numSamples: number;
  observationDurationSec: number;
  frequencyBinSpacingHz: number;
}

export interface ValidationMessage {
  severity: 'error' | 'warning' | 'info';
  code: string;
  message: string;
}

export interface HilbertAnalysis {
  real: SignalData;
  quadrature: SignalData;
  envelope: SignalData;
  instantaneousPhase: SignalData;
  instantaneousFrequency: SignalData;
}

export interface AmSimulationResult {
  mode: AmMode;
  generationMethod?: ModulationGenerationMethod;
  demodulatorType?: DemodulatorKind;
  message: SignalData;
  carrier: SignalData;
  modulated: SignalData;
  demodulated: SignalData;
  envelope: SignalData;
  messageSpectrum: SpectrumData;
  modulatedSpectrum: SpectrumData;
  demodulatedSpectrum: SpectrumData;
  theoretical: {
    modulationIndex: number;
    isOvermodulated: boolean;
    carrierPower: number;
    sidebandPower: number;
    totalPower: number;
    efficiencyPercent: number;
    bandwidthHz: number;
    carrierFreqHz: number;
    usbFreqHz: number;
    lsbFreqHz: number;
  };
  measured: {
    estimatedModIndex: number | null;
    envelopeMax: number;
    envelopeMin: number;
    reconstructionCorrelation: number;
    reconstructionRmse: number;
    carrierBinMagnitude: number;
    usbBinMagnitude: number;
    lsbBinMagnitude: number;
  };
}

export interface BesselTerm {
  order: number;
  jn: number;
  absJn: number;
  amplitudeVolts: number;
  upperFreqHz: number;
  lowerFreqHz: number;
}

export interface FmSimulationResult {
  generationMethod?: ModulationGenerationMethod;
  demodulatorType?: DemodulatorKind;
  message: SignalData;
  carrier: SignalData;
  modulated: SignalData;
  instantaneousFrequency: SignalData;
  demodulated: SignalData;
  messageSpectrum: SpectrumData;
  modulatedSpectrum: SpectrumData;
  demodulatedSpectrum: SpectrumData;
  besselTable: BesselTerm[];
  theoretical: {
    modulationIndexBeta: number;
    frequencyDeviationHz: number;
    carsonBandwidthHz: number;
    carrierPower: number;
    classification: 'Narrowband FM (β < 0.5)' | 'Wideband FM (β ≥ 0.5)';
  };
  measured: {
    peakFreqDeviationHz: number;
    envelopeRippleVpp: number;
    reconstructionCorrelation: number;
    reconstructionRmse: number;
  };
}

export interface PmSimulationResult {
  generationMethod?: ModulationGenerationMethod;
  demodulatorType?: DemodulatorKind;
  message: SignalData;
  carrier: SignalData;
  modulated: SignalData;
  phaseDeviation: SignalData;
  instantaneousFrequency: SignalData;
  demodulated: SignalData;
  messageSpectrum: SpectrumData;
  modulatedSpectrum: SpectrumData;
  demodulatedSpectrum: SpectrumData;
  besselTable: BesselTerm[];
  theoretical: {
    phaseDeviationRad: number;
    phaseDeviationDeg: number;
    phaseSensitivityRadPerV: number;
    equivalentFreqDeviationHz: number;
    carsonBandwidthHz: number;
    carrierPower: number;
    classification: 'Narrowband PM (Δθ < 0.5 rad)' | 'Wideband PM (Δθ ≥ 0.5 rad)';
  };
  measured: {
    peakPhaseDeviationRad: number;
    peakFreqDeviationHz: number;
    envelopeRippleVpp: number;
    reconstructionCorrelation: number;
    reconstructionRmse: number;
  };
}

export interface ChannelResult {
  input: SignalData;
  attenuated: SignalData;
  noise: SignalData;
  output: SignalData;
  attenuationDb: number;
  linearGain: number;
  requestedSnrDb: number;
  measuredSnrDb: number;
  signalPowerBeforeAtten: number;
  signalPowerAfterAtten: number;
  noisePowerMeasured: number;
  seed: number;
  noiseEnabled: boolean;
}

export interface EndToEndResult {
  modulationType: SystemModulationType;
  message: SignalData;
  carrier: SignalData;
  transmitted: SignalData;
  channel: ChannelResult;
  received: SignalData;
  recovered: SignalData;
  messageSpectrum: SpectrumData;
  transmittedSpectrum: SpectrumData;
  receivedSpectrum: SpectrumData;
  recoveredSpectrum: SpectrumData;
  bandwidthEstimateHz: number;
  reconstructionCorrelation: number;
  reconstructionRmse: number;
  recoveredSnrEstimateDb: number | null;
}

export interface GuidedExperiment {
  id: string;
  number: string;
  title: string;
  moduleTarget:
    | 'signal_lab'
    | 'am_lab'
    | 'fm_lab'
    | 'pm_lab'
    | 'channel_lab'
    | 'system_sim'
    | 'compare'
    | 'media_lab'
    | 'superhet_lab'
    | 'chapter4_rx'
    | 'sampling_coding'
    | 'pulse_mod'
    | 'digital_mod'
    | 'ofdm_lab'
    | 'chapter6_rx';
  objective: string;
  instructions: string[];
  parametersSummary: string;
  expectedObservations: string[];
  conclusion: string;
  presetConfig: Record<string, unknown>;
}
