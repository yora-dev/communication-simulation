import type { GuidedExperiment } from '../types/signal';

export interface TheorySection {
  id: string;
  title: string;
  summary: string;
  equations: { label: string; formula: string }[];
  keyPoints: string[];
}

export const THEORY_SECTIONS: TheorySection[] = [
  {
    id: 'comm_chain',
    title: '01. Communication System Architecture',
    summary:
      'Every analog communication link transforms a baseband message into a passband waveform suited to the physical medium, transports it across an attenuating and noisy channel, and recovers the original information at the receiver.',
    equations: [
      { label: 'Channel Model', formula: 'r(t) = G · s(t) + n(t),  G = 10^(-α_dB / 20)' },
      { label: 'Signal-to-Noise Ratio', formula: 'SNR_dB = 10 · log10(P_s / P_n)' },
    ],
    keyPoints: [
      'Message Source produces a baseband signal m(t) whose energy lies at low frequencies.',
      'Modulator shifts m(t) to a higher carrier frequency fc for efficient radiation and multiplexing.',
      'Channel introduces propagation attenuation (loss in dB) and Additive White Gaussian Noise (AWGN).',
      'Receiver/Demodulator extracts the baseband information using envelope, coherent, or phase-derivative detection.',
    ],
  },
  {
    id: 'signals_sampling',
    title: '02. Signals, Sampling, and Aliasing',
    summary:
      'Continuous-time waveforms are represented in discrete-time simulation by uniform samples x[n] = x(n / fs) spaced by Ts = 1 / fs.',
    equations: [
      { label: 'Sinusoid', formula: 'x(t) = A · sin(2πft + φ) + C' },
      { label: 'Nyquist Criterion', formula: 'fs > 2 · f_max   (f_Nyquist = fs / 2)' },
    ],
    keyPoints: [
      'Phase φ is specified in degrees in the UI and converted to radians (φ_rad = φ_deg · π / 180).',
      'When signal frequency f >= fs / 2, higher frequencies fold back into [0, fs/2] as aliases.',
      'RMS value of a zero-mean sinusoid of peak A is A / √2 ≈ 0.7071 A.',
    ],
  },
  {
    id: 'fourier_windowing',
    title: '03. DFT/FFT, Spectral Leakage, Windowing, and Zero Padding',
    summary:
      'Finite-duration observations multiply the theoretical infinite signal by a time window w[n], convolving its spectrum with the window kernel.',
    equations: [
      { label: 'Bin Spacing & Resolution', formula: 'Δf = fs / N = 1 / T_obs' },
      { label: 'Coherent Gain Correction', formula: 'CG = (1/N) · Σ w[n],  |X_amp[k]| = 2|X[k]| / (N · CG)' },
    ],
    keyPoints: [
      'If an integer number of cycles fits inside T_obs, the tone aligns with an FFT bin and exhibits zero leakage.',
      'Non-integer cycle counts cause energy to spill across adjacent bins (spectral leakage).',
      'Hann, Hamming, and Blackman windows taper the edges to suppress sidelobes at the cost of a wider main lobe.',
      'Zero padding interpolates extra frequency bins (smaller Δf_display = fs / N_fft) without improving true resolution 1 / T_obs.',
    ],
  },
  {
    id: 'phasors_hilbert',
    title: '04. Phasors and the Analytic Signal',
    summary:
      'A real sinusoid can be viewed as the projection of a rotating complex vector (phasor), generalized to arbitrary signals via the Hilbert transform.',
    equations: [
      { label: 'Analytic Signal', formula: 'z(t) = x(t) + j · H{x(t)} = A(t) · e^{jφ(t)}' },
      { label: 'Envelope & Inst. Freq', formula: 'A(t) = |z(t)|,   f_i(t) = (1 / 2π) · dφ(t)/dt' },
    ],
    keyPoints: [
      'H{x(t)} shifts all positive frequency components by -90° and negative frequencies by +90°.',
      'The analytic signal eliminates negative frequencies, enabling exact instantaneous envelope and phase extraction.',
    ],
  },
  {
    id: 'am_theory',
    title: '05. Amplitude Modulation (AM, DSB-SC, SSB)',
    summary:
      'Amplitude modulation varies the instantaneous carrier amplitude linearly with the baseband message.',
    equations: [
      { label: 'Conventional AM', formula: 's(t) = Ac[1 + μ cos(2πfmt)] cos(2πfct)' },
      { label: 'Measured Mod Index', formula: 'μ = (A_max - A_min) / (A_max + A_min)' },
      { label: 'Power & Efficiency', formula: 'Pt = Pc(1 + μ²/2),   η = (μ²/2) / (1 + μ²/2)' },
    ],
    keyPoints: [
      'For μ ≤ 1, the envelope matches 1 + μ m(t) and simple envelope detection recovers the message cleanly.',
      'For μ > 1 (overmodulation), phase reversals occur at zero crossings, causing severe envelope distortion.',
      'DSB-SC suppresses the carrier (η → 100% power in sidebands) but requires a phase-synchronized coherent detector.',
      'SSB transmits only USB or LSB, halving transmission bandwidth from 2fm to fm.',
    ],
  },
  {
    id: 'fm_theory',
    title: '06. Frequency Modulation, Bessel Sidebands, and Carson’s Rule',
    summary:
      'Frequency modulation keeps carrier amplitude constant while varying instantaneous frequency proportionally to the message.',
    equations: [
      { label: 'Single-Tone FM', formula: 's(t) = Ac cos[2πfct + β sin(2πfmt)],   β = Δf / fm' },
      { label: 'Bessel Expansion', formula: 's(t) = Ac Σ_{n=-∞}^{∞} J_n(β) cos[2π(fc + n·fm)t]' },
      { label: 'Carson’s Rule', formula: 'B_T ≈ 2(Δf + fm) = 2fm(β + 1)' },
    ],
    keyPoints: [
      'FM has a constant envelope A_c, making it resilient to amplitude nonlinearities and enabling limiter stages.',
      'The spectrum contains discrete sidebands at fc ± n·fm weighted by Bessel functions J_n(β).',
      'Wideband FM (larger β) trades extra RF bandwidth for superior post-detection SNR above threshold.',
    ],
  },
  {
    id: 'pm_theory',
    title: '07. Phase Modulation (PM) & Angle Modulation Relationship',
    summary:
      'Phase modulation varies the instantaneous carrier phase linearly with the baseband message while keeping carrier amplitude constant.',
    equations: [
      { label: 'PM Signal', formula: 's(t) = Ac cos[2πfct + kp · m(t)],   Δθ = kp · Am' },
      { label: 'Equivalent Deviation', formula: 'Δf_eq = Δθ · fm,   B_T ≈ 2(Δθ + 1)fm' },
    ],
    keyPoints: [
      'Instantaneous phase deviation Δφ(t) = kp m(t) tracks the message directly without integration.',
      'Instantaneous frequency fi(t) = fc + (kp / 2π) dm/dt responds to the time derivative of m(t).',
      'Unlike FM, peak phase deviation Δθ is independent of fm, so Carson bandwidth scales linearly with fm.',
    ],
  },
  {
    id: 'rx_noise_link',
    title: '08. Receiver Noise Figure, Sensitivity & Friis Link Budget (Ch. 4)',
    summary:
      'Receiver sensitivity limits how weak a signal can be reliably demodulated in the presence of thermal noise kTB and internal receiver noise.',
    equations: [
      { label: 'Noise Factor & Figure', formula: 'F = SNR_in / SNR_out ≥ 1,   NF_dB = 10·log10(F)' },
      { label: 'Thermal Sensitivity', formula: 'S_min = k·T·B·F·SNR_min,   k = 1.380649e-23 J/K' },
      { label: 'Friis Link Budget', formula: 'P_rx(dBm) = P_tx + G_tx + G_rx - L_sys - 20·log10(4πdf/c)' },
    ],
    keyPoints: [
      'Noise Factor F is linear and dimensionless, while Noise Figure NF is expressed in dB.',
      'Wideband FM improves post-detection SNR as (3/2)·β²·γ above the ~10 dB pre-detection threshold.',
      'Friis Free-Space Path Loss assumes unobstructed far-field line-of-sight propagation (d ≫ λ).',
    ],
  },
  {
    id: 'sampling_pcm_coding',
    title: '09. Sampling, Quantization, PCM, DPCM/ADPCM & Delta Modulation (Ch. 5)',
    summary:
      'Analog-to-digital waveform coding converts continuous signals into discrete binary streams via sampling, quantization, and differential prediction.',
    equations: [
      { label: 'Uniform PCM SQNR', formula: 'SQNR_dB ≈ 6.02·n + 1.76  (full-scale sinusoid)' },
      { label: 'DPCM Predictor', formula: 'x̂[n] = α·x̃[n-1],   d[n] = x[n] - x̂[n]' },
      { label: 'DM Slope Limit', formula: 'Δ·f_s ≥ 2π·f_m·A_m  (avoids slope overload)' },
    ],
    keyPoints: [
      'Sinc interpolation recovers bandlimited signals without error whenever fs ≥ 2·f_max.',
      'ADPCM adapts the quantizer step size Δ[n] backward via Jayant multipliers to track fast and quiet segments.',
      '1-bit Delta Modulation trades high oversampling rate for simple comparator hardware.',
    ],
  },
  {
    id: 'digital_ofdm',
    title: '10. Pulse Modulation, Bandpass Digital Modulation & OFDM (Ch. 5)',
    summary:
      'Pulse and digital modulation encode analog samples or discrete bits onto carrier pulses, constellations, or orthogonal IFFT subcarriers.',
    equations: [
      { label: 'Symbol vs Bit Rate', formula: 'R_s = R_b / log2(M),   BER_BPSK/QPSK = Q(√(2·Eb/N0))' },
      { label: 'OFDM Subcarrier Spacing', formula: 'Δf = 1 / T_u,   x[n] = IFFT{X[k]}' },
    ],
    keyPoints: [
      'PWM and PPM keep pulse amplitude constant, encoding messages in pulse duration or position.',
      'QPSK doubles spectral efficiency over BPSK at identical BER vs Eb/N0; 16-QAM packs 4 bits/symbol.',
      'OFDM packs overlapping sinc subcarriers whose spectral peaks align with neighboring zero crossings.',
    ],
  },
];

export const GUIDED_EXPERIMENTS: GuidedExperiment[] = [
  {
    id: 'exp_three_tones',
    number: 'Experiment 01',
    title: 'Combining Three Sinusoids in Time and Frequency',
    moduleTarget: 'signal_lab',
    objective:
      'Verify linearity of superposition and confirm that distinct tones separate cleanly into discrete peaks in the single-sided FFT.',
    instructions: [
      'Switch Signal Processing Lab to Multi-Tone mode.',
      'Enable 3 tones: 100 Hz (1.0 V, 0°), 250 Hz (0.6 V, 45°), and 450 Hz (0.4 V, -90°).',
      'Set sampling rate fs = 2000 Hz and duration T_obs = 0.2 s (Δf = 5 Hz).',
    ],
    parametersSummary: 'fs = 2000 Hz · T_obs = 0.2 s · Tones: 100, 250, 450 Hz',
    expectedObservations: [
      'Time-domain waveform exhibits periodic beating with complex shape.',
      'FFT shows three sharp spikes at exactly 100 Hz (1.0 V), 250 Hz (0.6 V), and 450 Hz (0.4 V).',
    ],
    conclusion:
      'Linear addition in time corresponds directly to linear addition of spectral components in frequency.',
    presetConfig: {
      mode: 'multitone',
      samplingRate: 2000,
      duration: 0.2,
      windowType: 'rectangular',
      zeroPadFactor: 1,
      tones: [
        { id: 't1', amplitude: 1.0, frequency: 100, phaseDeg: 0, enabled: true },
        { id: 't2', amplitude: 0.6, frequency: 250, phaseDeg: 45, enabled: true },
        { id: 't3', amplitude: 0.4, frequency: 450, phaseDeg: -90, enabled: true },
      ],
    },
  },
  {
    id: 'exp_leakage',
    number: 'Experiment 02',
    title: 'Observing Spectral Leakage',
    moduleTarget: 'signal_lab',
    objective:
      'Demonstrate how non-integer cycle counts inside the observation window spread spectral energy across bins.',
    instructions: [
      'Generate a single sinusoid at f = 105 Hz with fs = 2000 Hz and T_obs = 0.1 s (Δf = 10 Hz).',
      'Notice 105 Hz lies halfway between bin 10 (100 Hz) and bin 11 (110 Hz).',
      'Compare against f = 100 Hz (exactly 10 cycles in 0.1 s).',
    ],
    parametersSummary: 'f = 105 Hz · fs = 2000 Hz · T_obs = 0.1 s · Rectangular Window',
    expectedObservations: [
      'At 100 Hz, a single bin captures 100% of the tone energy (1.000 V) with zero sidelobes.',
      'At 105 Hz, the peak drops below 1.0 V and wide skirts appear across neighboring bins.',
    ],
    conclusion:
      'Spectral leakage arises from abrupt truncation of non-periodic segments within the finite observation window.',
    presetConfig: {
      mode: 'single',
      waveform: 'sinusoid',
      amplitude: 1.0,
      frequency: 105,
      phaseDeg: 0,
      dcOffset: 0,
      samplingRate: 2000,
      duration: 0.1,
      windowType: 'rectangular',
      zeroPadFactor: 1,
    },
  },
  {
    id: 'exp_windows',
    number: 'Experiment 03',
    title: 'Comparing Window Functions and Zero Padding',
    moduleTarget: 'signal_lab',
    objective:
      'Evaluate sidelobe suppression with a Hann window and understand why zero padding interpolates bins without creating new resolution.',
    instructions: [
      'Start with the leaking 105 Hz tone (fs = 2000 Hz, T_obs = 0.1 s).',
      'Switch Window from Rectangular to Hann and observe sidelobe attenuation and coherent-gain amplitude preservation.',
      'Increase Zero Padding from 1x to 4x to trace the continuous DTFT envelope.',
    ],
    parametersSummary: 'f = 105 Hz · fs = 2000 Hz · Hann Window · 4x Zero Padding',
    expectedObservations: [
      'Hann window suppresses distant sidelobes dramatically while slightly widening the main lobe.',
      'Zero padding reveals the smooth sinc/Hann kernel shape and recovers the peak near 1.0 V between integer bins.',
    ],
    conclusion:
      'Windowing trades main-lobe width for sidelobe suppression; zero padding interpolates the spectrum without increasing 1/T_obs resolution.',
    presetConfig: {
      mode: 'single',
      waveform: 'sinusoid',
      amplitude: 1.0,
      frequency: 105,
      phaseDeg: 0,
      dcOffset: 0,
      samplingRate: 2000,
      duration: 0.1,
      windowType: 'hann',
      zeroPadFactor: 4,
    },
  },
  {
    id: 'exp_am_index',
    number: 'Experiment 04',
    title: 'AM Modulation Index & Overmodulation Distortion',
    moduleTarget: 'am_lab',
    objective:
      'Contrast under-modulation (μ = 0.5), full modulation (μ = 1.0), and overmodulation (μ = 1.5) in envelope detection.',
    instructions: [
      'Open the AM Modulation Lab with fc = 1000 Hz, fm = 100 Hz, fs = 20000 Hz.',
      'Observe envelope and recovered waveform at μ = 0.5 and μ = 1.0.',
      'Increase μ to 1.5 and inspect the pinched envelope crossings and demodulated harmonic distortion.',
    ],
    parametersSummary: 'Conventional AM · fc = 1000 Hz · fm = 100 Hz · μ = 1.5',
    expectedObservations: [
      'At μ = 0.5 and 1.0, envelope detection recovers the 100 Hz cosine with correlation ≈ 1.000.',
      'At μ = 1.5, the envelope folds at zero, introducing severe distortion and dropping correlation.',
    ],
    conclusion:
      'Conventional envelope detection requires μ ≤ 1; overmodulated signals require coherent detection.',
    presetConfig: {
      mode: 'conventional',
      carrierAmplitude: 1.0,
      carrierFrequency: 1000,
      messageFrequency: 100,
      modulationIndex: 1.5,
      samplingRate: 20000,
      duration: 0.05,
    },
  },
  {
    id: 'exp_am_fm_spectra',
    number: 'Experiment 05',
    title: 'Comparing AM and FM Spectra',
    moduleTarget: 'fm_lab',
    objective:
      'Compare narrowband two-sideband AM against multi-sideband Bessel spectra in Wideband FM.',
    instructions: [
      'Open FM Modulation Lab with fc = 1500 Hz, fm = 100 Hz, Δf = 300 Hz (β = 3.0).',
      'Inspect the FM spectrum and compare sideband heights at fc ± n·fm against the Bessel J_n(3.0) table.',
      'Verify Carson’s rule bandwidth BT = 2(300 + 100) = 800 Hz.',
    ],
    parametersSummary: 'FM · fc = 1500 Hz · fm = 100 Hz · Δf = 300 Hz (β = 3.0)',
    expectedObservations: [
      'AM occupies only fc ± fm (200 Hz bandwidth), whereas FM generates multiple Bessel sidebands spaced by 100 Hz.',
      'At β ≈ 2.405, carrier component J_0(β) nearly vanishes while sidebands carry the signal power.',
    ],
    conclusion:
      'FM distributes constant carrier power across theoretically infinite Bessel sidebands, bounded practically by Carson’s rule.',
    presetConfig: {
      carrierAmplitude: 1.0,
      carrierFrequency: 1500,
      messageFrequency: 100,
      frequencyDeviationHz: 300,
      samplingRate: 20000,
      duration: 0.1,
    },
  },
  {
    id: 'exp_noisy_channel',
    number: 'Experiment 06',
    title: 'Passing AM and FM Through a Noisy Channel',
    moduleTarget: 'compare',
    objective:
      'Compare recovered message quality for Conventional AM versus Wideband FM at moderate and low SNR.',
    instructions: [
      'Open the AM vs FM Comparison module.',
      'Set Attenuation = 6 dB, SNR = 10 dB, and FM Deviation = 400 Hz (β = 4.0).',
      'Inspect both recovered waveforms, correlation scores, and bandwidths, then lower SNR to 2 dB to observe FM threshold.',
    ],
    parametersSummary: 'fc = 1500 Hz · fm = 100 Hz · Δf = 400 Hz · SNR = 10 dB · Loss = 6 dB',
    expectedObservations: [
      'At 10 dB SNR, Wideband FM achieves cleaner baseband recovery than Conventional AM.',
      'FM consumes 1000 Hz Carson bandwidth compared to 200 Hz for AM.',
    ],
    conclusion:
      'Wideband FM trades RF spectrum bandwidth for improved noise immunity above the FM threshold.',
    presetConfig: {
      carrierFrequency: 1500,
      messageFrequency: 100,
      amModulationIndex: 0.8,
      fmFrequencyDeviationHz: 400,
      attenuationDb: 6,
      snrDb: 10,
      seed: 42,
    },
  },
  {
    id: 'exp_end_to_end',
    number: 'Experiment 07',
    title: 'End-to-End Waveform Reconstruction Analysis',
    moduleTarget: 'system_sim',
    objective:
      'Trace a non-sinusoidal triangular message from source through modulation, attenuation, AWGN, and receiver filtering.',
    instructions: [
      'Open the Complete System Simulation module.',
      'Select Triangular message at 80 Hz, SSB-USB or FM modulation, fc = 1500 Hz, SNR = 18 dB.',
      'Compare the Original Message and Recovered Message overlay and inspect RMSE and correlation.',
    ],
    parametersSummary: 'Triangular 80 Hz · fc = 1500 Hz · SNR = 18 dB · Seed = 101',
    expectedObservations: [
      'Bandlimiting in the receiver slightly rounds sharp triangle peaks while preserving waveform fidelity.',
      'Correlation remains high (> 0.96) at 18 dB SNR.',
    ],
    conclusion:
      'Every stage in the communication chain—source bandwidth, modulator linearity, channel SNR, and receiver filter cutoff—governs overall fidelity.',
    presetConfig: {
      waveform: 'triangular',
      messageFrequency: 80,
      modulationType: 'fm',
      carrierFrequency: 1500,
      fmFrequencyDeviationHz: 320,
      attenuationDb: 3,
      snrDb: 18,
      noiseEnabled: true,
      seed: 101,
    },
  },
  {
    id: 'exp_phase_modulation',
    number: 'Experiment 08',
    title: 'Phase Modulation (PM) & Derivative Instantaneous Frequency',
    moduleTarget: 'pm_lab',
    objective:
      'Observe how PM maintains a constant envelope, aligns Δφ(t) directly with m(t), and produces Bessel sidebands at fc ± n·fm.',
    instructions: [
      'Open the PM Modulation Lab with fc = 1500 Hz, fm = 100 Hz, and Δθ = 2.4 rad.',
      'Compare the Phase Deviation Δφ(t) curve against m(t) and verify zero phase lag between them.',
      'Increase fm from 100 Hz to 200 Hz and note that equivalent frequency deviation Δf_eq = Δθ·fm doubles.',
    ],
    parametersSummary: 'PM · fc = 1500 Hz · fm = 100 Hz · Δθ = 2.4 rad (J₀ ≈ 0)',
    expectedObservations: [
      'At Δθ ≈ 2.4 rad, the carrier line J_0(2.4) nearly vanishes in the PM spectrum.',
      'PM demodulation recovers m(t) directly by subtracting 2πfct from the unwrapped analytic phase.',
    ],
    conclusion:
      'PM and FM are dual forms of angle modulation: PM modulates phase directly, whereas FM modulates the time derivative of phase.',
    presetConfig: {
      carrierAmplitude: 1.0,
      carrierFrequency: 1500,
      messageFrequency: 100,
      phaseDeviationRad: 2.4,
      samplingRate: 20000,
      duration: 0.1,
    },
  },
  {
    id: 'exp_ch4_rx',
    number: 'Experiment 09',
    title: 'Pre-/Post-Detection SNR, Noise Figure & Link Budget',
    moduleTarget: 'chapter4_rx',
    objective:
      'Compare measured post-detection SNR against theory across channel noise sweeps and close an RF link budget.',
    instructions: [
      'Open Ch. 4 Receiver & Link Budget and sweep channel SNR on FM vs Conventional AM.',
      'Switch to Noise Figure and Sensitivity tabs to observe how NF and bandwidth B raise S_min.',
      'Verify positive link margin in the Link Budget tab and observe distance sweep crossover.',
    ],
    parametersSummary: 'FM vs AM · NF = 4 dB · B = 200 kHz · 915 MHz @ 5 km',
    expectedObservations: [
      'FM achieves substantial post-detection SNR gain above ~10 dB IF SNR and drops sharply below threshold.',
      'Doubling distance increases FSPL by 6 dB.',
    ],
    conclusion:
      'Receiver noise figure, bandwidth, modulation processing gain, and path loss jointly govern link viability.',
    presetConfig: {},
  },
  {
    id: 'exp_ch5_sampling',
    number: 'Experiment 10',
    title: 'Aliasing, Uniform PCM SQNR & Jayant ADPCM',
    moduleTarget: 'sampling_coding',
    objective:
      'Demonstrate Nyquist aliasing, 6.02 dB/bit PCM quantization gain, predictive DPCM/ADPCM, and DM slope overload.',
    instructions: [
      'Lower sampling rate fs below 2·fm to inspect aliasing in time and spectrum.',
      'Switch to PCM tab and increase bit depth from 2 to 6 bits to verify SQNR gain.',
      'Compare PCM, DPCM, and Jayant ADPCM at equal bit rates, then trigger slope overload in Delta Modulation.',
    ],
    parametersSummary: 'f_m = 100 Hz · 3-bit PCM/DPCM/ADPCM · DM Δ = 0.3 V',
    expectedObservations: [
      'ADPCM achieves higher SNR than fixed PCM at the same bit rate on correlated waveforms.',
      'Delta Modulation exhibits slope overload whenever Δ·fs < 2π·fm·Am.',
    ],
    conclusion:
      'Differential prediction and adaptive step-size control squeeze higher fidelity out of low-bit-rate waveform coding.',
    presetConfig: {},
  },
  {
    id: 'exp_ch5_digital',
    number: 'Experiment 11',
    title: 'Digital Constellations & Real Passband BER (BPSK to 16-QAM)',
    moduleTarget: 'digital_mod',
    objective:
      'Observe constellation noise scatter, symbol-rate scaling R_s = R_b/log2(M), and measured vs theoretical BER curves.',
    instructions: [
      'Switch between BPSK, QPSK, and 16-QAM at Eb/N0 = 8 dB.',
      'Observe how symbol rate drops by 2x for QPSK and 4x for 16-QAM at fixed bit rate Rb.',
      'Compare simulated passband BER points against the closed-form Q-function curves.',
    ],
    parametersSummary: 'QPSK / 16-QAM · Rb = 1000 bps · 1024-bit passband burst',
    expectedObservations: [
      'BPSK and QPSK share identical BER vs Eb/N0 while 16-QAM requires higher Eb/N0 for the same BER.',
    ],
    conclusion:
      'Higher-order QAM trades noise margin for bits-per-symbol spectral efficiency.',
    presetConfig: {},
  },
  {
    id: 'exp_ch5_ofdm',
    number: 'Experiment 12',
    title: 'OFDM Subcarrier Orthogonality, IFFT/FFT & Cyclic Prefix',
    moduleTarget: 'ofdm_lab',
    objective:
      'Verify lossless IFFT/FFT roundtrip recovery, sinc subcarrier peak-to-null orthogonality, and AWGN constellation spread.',
    instructions: [
      'Inspect the individual orthogonal subcarriers and sinc frequency spectra.',
      'Adjust Cyclic Prefix length N_CP and observe the [-T_CP, 0) waveform extension and overhead %.',
      'Toggle AWGN and sweep Eb/N0 to measure recovered OFDM BER.',
    ],
    parametersSummary: 'N_sc = 16 QPSK · Δf = 1000 Hz · N_CP = 4 · 64 symbols',
    expectedObservations: [
      'Each sinc subcarrier peak sits cleanly at zeros of all neighboring subcarriers.',
    ],
    conclusion:
      'IFFT/FFT processing converts high-rate serial bitstreams into parallel orthogonal narrowband subcarriers.',
    presetConfig: {},
  },
];
