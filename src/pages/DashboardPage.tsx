import React, { useMemo } from 'react';
import {
  Activity,
  ArrowRight,
  BarChart3,
  Binary,
  BookOpen,
  Cpu,
  Film,
  Gauge,
  GitCompare,
  Layers,
  Radio,
  RadioReceiver,
  ShieldCheck,
  Sliders,
  Waves,
  Workflow,
} from 'lucide-react';
import { runEndToEndSimulation } from '../channel/endToEnd';
import { SignalPlot } from '../components/SignalPlot';

export type NavPageId =
  | 'dashboard'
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
  | 'chapter6_rx'
  | 'theory';

interface DashboardPageProps {
  onNavigate: (page: NavPageId) => void;
}

const CHAIN_STAGES: {
  step: string;
  title: string;
  formula: string;
  detail: string;
  target: NavPageId;
}[] = [
  {
    step: 'Stage 01',
    title: 'Message Source',
    formula: 'm(t) = A sin(2πfmt + φ)',
    detail: 'Baseband signal synthesis, multi-tone superposition, and FFT analysis.',
    target: 'signal_lab',
  },
  {
    step: 'Stage 02',
    title: 'Modulator',
    formula: 'AM / DSB-SC / SSB / FM / PM',
    detail: 'Impresses baseband information onto carrier amplitude, frequency, or phase.',
    target: 'am_lab',
  },
  {
    step: 'Stage 03',
    title: 'Communication Channel',
    formula: 'r(t) = G·s(t) + n(t)',
    detail: 'Applies propagation attenuation (dB) and seeded Additive White Gaussian Noise.',
    target: 'channel_lab',
  },
  {
    step: 'Stage 04',
    title: 'Receiver / Demodulator',
    formula: 'Envelope · Coherent · dφ/dt',
    detail: 'Bandpass filtering, envelope or coherent recovery, and FM phase differentiation.',
    target: 'fm_lab',
  },
  {
    step: 'Stage 05',
    title: 'Recovered Message',
    formula: 'm̂(t) vs m(t)',
    detail: 'Evaluates Pearson correlation, RMSE, and output signal fidelity.',
    target: 'system_sim',
  },
];

export const DashboardPage: React.FC<DashboardPageProps> = ({ onNavigate }) => {
  const preview = useMemo(
    () =>
      runEndToEndSimulation({
        waveform: 'sinusoid',
        messageAmplitude: 1.0,
        messageFrequency: 100,
        modulationType: 'am_conventional',
        carrierAmplitude: 1.0,
        carrierFrequency: 1200,
        amModulationIndex: 0.75,
        fmFrequencyDeviationHz: 300,
        attenuationDb: 3,
        snrDb: 18,
        noiseEnabled: true,
        seed: 42,
        samplingRate: 20000,
        duration: 0.04,
      }),
    []
  );

  const modules: {
    id: NavPageId;
    title: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    {
      id: 'signal_lab',
      title: 'Signal Processing Lab',
      subtitle: 'Sinusoids, triangular, rectangular pulse, multi-tone, FFT, windows, zero padding, phasors & Hilbert.',
      icon: Waves,
    },
    {
      id: 'am_lab',
      title: 'AM Modulation & Demod',
      subtitle: 'Conventional AM, DSB-SC, SSB-USB/LSB, VSB, envelope/Diode-RC/coherent recovery & efficiency.',
      icon: Radio,
    },
    {
      id: 'fm_lab',
      title: 'FM Modulation & Demod',
      subtitle: 'Single-tone FM, Δf & β, Bessel Jn(β) explorer, Carson’s rule & phase-derivative demodulation.',
      icon: Activity,
    },
    {
      id: 'pm_lab',
      title: 'PM Modulation & Demod',
      subtitle: 'Phase deviation Δθ, constant envelope, Bessel sidebands, and coherent phase demodulation.',
      icon: Activity,
    },
    {
      id: 'channel_lab',
      title: 'Channel & AWGN Lab',
      subtitle: 'Decibel attenuation, repeatable seeded Gaussian noise, requested vs finite-sample SNR.',
      icon: Sliders,
    },
    {
      id: 'system_sim',
      title: 'Custom End-to-End Chain',
      subtitle: 'Guided & manual mod/demod method selection across waveforms and uploaded audio with compatibility checking.',
      icon: Workflow,
    },
    {
      id: 'compare',
      title: 'Mod & Demod Comparison',
      subtitle: 'Compare 2–4 modulation methods on the same input, or compare compatible demodulators on the same r(t).',
      icon: GitCompare,
    },
    {
      id: 'media_lab',
      title: 'Audio & Video Comm Lab',
      subtitle: 'Upload real audio (≤ 30 s) or video (≤ 30 s) for modulation, AWGN, spectrogram, DCT/PCM & playback.',
      icon: Film,
    },
    {
      id: 'superhet_lab',
      title: 'Superheterodyne Tuner & Rx',
      subtitle: 'Tunable RF preselector, high-side LO mixer, image rejection (f_tune + 2f_IF), IF BPF, AGC & AM/FM demod.',
      icon: RadioReceiver,
    },
    {
      id: 'chapter4_rx',
      title: 'Ch. 4: Receiver & Link Budget',
      subtitle: 'Noise effects on AM/FM/PM, pre/post-detection SNR, FM pre/de-emphasis, Noise Figure & Friis link budget.',
      icon: ShieldCheck,
    },
    {
      id: 'sampling_coding',
      title: 'Ch. 5A: Sampling, PCM & DM',
      subtitle: 'Nyquist aliasing, sinc/ZOH reconstruction, uniform PCM, DPCM/Jayant ADPCM & 1-bit Delta Modulation.',
      icon: BarChart3,
    },
    {
      id: 'pulse_mod',
      title: 'Ch. 5B: Pulse Mod (PAM/PWM/PPM)',
      subtitle: 'Time-aligned PAM, trailing-edge PWM with LPF recovery, and constant-width PPM comparison.',
      icon: Cpu,
    },
    {
      id: 'digital_mod',
      title: 'Ch. 5C: Digital Mod (ASK–16QAM)',
      subtitle: 'BASK, BFSK, BPSK, QPSK & 16-QAM passband waveforms, constellations, coherent detection & real BER.',
      icon: Binary,
    },
    {
      id: 'ofdm_lab',
      title: 'Ch. 5D: Introductory OFDM',
      subtitle: 'IFFT/FFT multi-carrier synthesis, cyclic prefix, sinc orthogonality, PAPR & AWGN constellation.',
      icon: Layers,
    },
    {
      id: 'chapter6_rx',
      title: 'Ch. 6: Digital Reception & AMC',
      subtitle: 'Coherent vs non-coherent detection, matched filter vs neural receiver, BER curves, BW–power trade-offs & adaptive MCS.',
      icon: Gauge,
    },
    {
      id: 'theory',
      title: 'Theory & Guided Labs',
      subtitle: 'University derivations and structured ECEG-3174 experiments with one-click parameter presets.',
      icon: BookOpen,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-4 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="max-w-3xl">
            <p className="text-xs font-mono text-sky-700 font-medium mb-1">
              ECEG-3174 · Introduction to Communication Systems
            </p>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight leading-snug">
              Interactive Signal & Communication Systems Laboratory
            </h1>
            <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
              Simulate continuous-to-discrete waveforms, Fourier spectra, analog AM and FM
              modulation, attenuating AWGN channels, and receiver demodulation using a unified
              mathematical signal engine.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('system_sim')}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-sky-600 hover:bg-sky-700 text-white text-sm font-medium rounded-md transition-colors whitespace-nowrap"
            >
              Launch End-to-End Simulator
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 5-Stage Communication System Signal Path */}
        <div className="mt-6 pt-5 border-t border-slate-200">
          <h2 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">
            Communication System Signal Path
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-stretch">
            {CHAIN_STAGES.map((stage, idx) => (
              <div key={stage.step} className="flex items-stretch gap-2">
                <button
                  type="button"
                  onClick={() => onNavigate(stage.target)}
                  className="flex-1 text-left p-3 rounded-md border border-slate-200 bg-slate-50/70 hover:bg-white hover:border-sky-400 transition-colors group"
                >
                  <div className="text-[11px] font-mono text-slate-500">{stage.step}</div>
                  <div className="text-sm font-semibold text-slate-900 group-hover:text-sky-700 mt-0.5">
                    {stage.title}
                  </div>
                  <div className="text-[11px] font-mono text-sky-700 mt-1 break-words">{stage.formula}</div>
                  <p className="text-xs text-slate-600 mt-1.5 leading-snug">{stage.detail}</p>
                </button>
                {idx < CHAIN_STAGES.length - 1 && (
                  <div className="hidden lg:flex items-center text-slate-400 shrink-0">
                    <ArrowRight className="w-4 h-4" />
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Live Numerical Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <SignalPlot
          title="Sample Link Preview: Conventional AM Transmission & Channel Noise"
          subtitle="fc = 1200 Hz · fm = 100 Hz · μ = 0.75 · Attenuation = 3 dB · SNR = 18 dB"
          description="Compares the clean modulated AM carrier s(t) leaving the transmitter against the attenuated and AWGN-corrupted waveform r(t) arriving at the receiver input."
          xLabel="Time (s)"
          yLabel="Amplitude (V)"
          height={230}
          traces={[
            {
              id: 'tx',
              label: 'Transmitted AM s(t)',
              x: preview.transmitted.time,
              y: preview.transmitted.samples,
              color: '#0284C7',
              lineWidth: 1.5,
            },
            {
              id: 'rx',
              label: 'Channel Output r(t)',
              x: preview.received.time,
              y: preview.received.samples,
              color: '#D97706',
              lineWidth: 1.2,
            },
          ]}
        />
        <SignalPlot
          title="Sample Link Preview: Original vs Recovered Baseband Message"
          subtitle={`Correlation r = ${preview.reconstructionCorrelation.toFixed(4)} · RMSE = ${preview.reconstructionRmse.toFixed(4)} V`}
          description="Overlays the original baseband message m(t) with the envelope-detected output m̂(t) after channel loss and noise; high correlation indicates faithful waveform recovery."
          xLabel="Time (s)"
          yLabel="Amplitude (V)"
          height={230}
          traces={[
            {
              id: 'orig',
              label: 'Original Message m(t)',
              x: preview.message.time,
              y: preview.message.samples,
              color: '#0F172A',
              lineWidth: 2,
            },
            {
              id: 'rec',
              label: 'Recovered Message m̂(t)',
              x: preview.recovered.time,
              y: preview.recovered.samples,
              color: '#059669',
              dashed: true,
              lineWidth: 2,
            },
          ]}
        />
      </div>

      {/* Module Directory */}
      <div>
        <h2 className="text-sm font-semibold text-slate-900 mb-3">Simulation Modules</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {modules.map((mod) => {
            const Icon = mod.icon;
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => onNavigate(mod.id)}
                className="text-left bg-white border border-slate-200 hover:border-sky-400 rounded-lg p-4 transition-colors flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <Icon className="w-4 h-4 text-sky-600" />
                    <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                  </div>
                  <h3 className="text-sm font-semibold text-slate-900">{mod.title}</h3>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">{mod.subtitle}</p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
