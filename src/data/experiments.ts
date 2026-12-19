import type { GuidedExperiment } from '../types/signal';

export type TheoryChapterTag =
  | 'Ch. 1–2 · Signals & Spectra'
  | 'Ch. 3 · Analog Modulation'
  | 'Ch. 4 · Receivers & Noise'
  | 'Ch. 5 · Digital & OFDM'
  | 'Ch. 6 · Digital Reception';

export interface TheoryEquation {
  label: string;
  formula: string;
  note?: string;
}

export interface TheorySection {
  id: string;
  chapterTag: TheoryChapterTag;
  title: string;
  summary: string;
  intuition: string;
  equations: TheoryEquation[];
  keyPoints: string[];
  workedExample: {
    problem: string;
    solution: string;
  };
  commonPitfalls: string[];
  relatedLab: {
    label: string;
    target: GuidedExperiment['moduleTarget'];
  };
}

export const THEORY_SECTIONS: TheorySection[] = [
  {
    id: 'comm_chain',
    chapterTag: 'Ch. 1–2 · Signals & Spectra',
    title: '01. Communication System Architecture & Channel Model',
    summary:
      'Every communication link converts an information-bearing baseband message m(t) into a passband waveform s(t) matched to the physical channel, propagates through attenuation and thermal noise, and reconstructs m̂(t) at the receiver.',
    intuition:
      'Low-frequency baseband signals (speech, music, sensor waveforms) cannot radiate efficiently from practical antennas and would interfere if broadcast simultaneously. Modulation shifts m(t) to an assigned carrier frequency fc, allowing frequency-division multiplexing (FDM) and manageable antenna dimensions (λ/4). Every real channel then scales amplitude by propagation loss G and adds zero-mean Additive White Gaussian Noise (AWGN).',
    equations: [
      {
        label: 'Attenuating AWGN Channel',
        formula: 'r(t) = G · s(t) + n(t),   G = 10^(-α_dB / 20)',
        note: 'α_dB ≥ 0 is channel attenuation in dB; n(t) ~ N(0, σ²)',
      },
      {
        label: 'Signal & Noise Power',
        formula: 'P_s = (1/N) Σ (G·s[n])²,   P_n = P_s / 10^(SNR_dB / 10)',
        note: 'Noise variance σ² = P_n across the discrete Nyquist band [0, fs/2]',
      },
      {
        label: 'Decibel & Ratio Forms',
        formula: 'SNR_dB = 10 · log10(P_s / P_n),   G_dB = 20 · log10(V_out / V_in)',
        note: 'Use 10·log10 for power ratios and 20·log10 for voltage/amplitude ratios',
      },
    ],
    keyPoints: [
      'A 6 dB increase in attenuation halves signal voltage (G = 0.5) and reduces signal power by 4×.',
      'AWGN has flat two-sided power spectral density N0/2 across all frequencies; discrete simulation noise variance σ² spans [0, fs/2].',
      'End-to-end reconstruction quality is quantified via RMSE, Pearson correlation ρ(m, m̂), and recovered baseband SNR.',
      'Deterministic PRNG seeds let you repeat the exact noise waveform across AM, DSB-SC, SSB, FM, and PM for fair comparisons.',
    ],
    workedExample: {
      problem:
        'A modulated signal with unattenuated power 0.5 W passes through a 6 dB attenuating channel with target Channel SNR = 14 dB. Find the attenuated signal power and AWGN noise variance.',
      solution:
        'Linear voltage gain G = 10^(-6/20) = 0.5012, so power drops by 10^(-6/10) = 0.2512: P_s = 0.5 × 0.2512 = 0.1256 W. Noise power P_n = P_s / 10^(14/10) = 0.1256 / 25.119 = 5.00 mW (σ = √0.005 = 0.0707 V).',
    },
    commonPitfalls: [
      'Confusing 20·log10 (voltage gain) with 10·log10 (power ratio).',
      'Comparing channel SNR defined over [0, fs/2] directly to post-detection output SNR without accounting for bandpass/lowpass noise filtering.',
    ],
    relatedLab: { label: 'Open End-to-End System', target: 'system_sim' },
  },
  {
    id: 'signals_sampling',
    chapterTag: 'Ch. 1–2 · Signals & Spectra',
    title: '02. Continuous vs. Discrete Signals, Waveforms & Sampling Theorem',
    summary:
      'Continuous-time waveforms are represented digitally by uniform samples x[n] = x(n/fs) spaced by Ts = 1/fs, where exact reconstruction requires fs > 2·f_max.',
    intuition:
      'Sampling a continuous signal in time creates periodic copies of its baseband spectrum spaced every fs Hz. As long as fs exceeds twice the highest signal frequency f_max (the Nyquist rate), the spectral copies never overlap and an ideal lowpass filter with cutoff fs/2 recovers x(t) identically. If any harmonic exceeds fs/2, it folds back into [0, fs/2] as an indistinguishable alias.',
    equations: [
      {
        label: 'Sinusoidal Standard Form',
        formula: 'x(t) = A · sin(2πft + φ) + C,   V_rms = √(C² + A²/2)',
        note: 'Phase φ in degrees maps to radians via φ_rad = φ_deg · π / 180',
      },
      {
        label: 'Harmonic Expansions',
        formula: 'Square: (4A/π) Σ_{k odd} sin(2πkft)/k   |   Triangle: (8A/π²) Σ_{k odd} (-1)^((k-1)/2) sin(2πkft)/k²',
        note: 'Harmonic amplitudes decay as 1/k (square/sawtooth) vs 1/k² (triangle)',
      },
      {
        label: 'Nyquist Criterion & Folding',
        formula: 'fs > 2 · f_max   ⇒   f_alias = |f - round(f / fs) · fs|',
        note: 'f_Nyquist = fs / 2 is the maximum unaliased frequency',
      },
    ],
    keyPoints: [
      'Non-sinusoidal waveforms (square, sawtooth, triangle, rectangular pulse) contain harmonics at integer multiples of f0—these still alias if k·f0 > fs/2.',
      'A zero-mean sinusoid has RMS A/√2 ≈ 0.7071·A; a symmetric square wave has RMS A; a triangle/sawtooth has RMS A/√3 ≈ 0.5774·A.',
      'Rectangular pulses of duty cycle D have sinc-envelope harmonic magnitudes peaking at DC = A·D.',
    ],
    workedExample: {
      problem:
        'A 900 Hz tone is sampled at fs = 1200 Hz. What apparent frequency appears in the time waveform and FFT spectrum?',
      solution:
        'Here f_Nyquist = 1200/2 = 600 Hz < 900 Hz, so aliasing occurs. f_alias = |900 - round(900/1200)·1200| = |900 - 1200| = 300 Hz.',
    },
    commonPitfalls: [
      'Setting fs = 2·f0 for a square or triangular wave—only the fundamental sits below Nyquist while the 3rd, 5th, and higher harmonics alias.',
      'Forgetting that sampling right at fs = 2·f0 for a sine wave yields zero samples if phase is 0° (sin(nπ) = 0).',
    ],
    relatedLab: { label: 'Open Signal Processing Lab', target: 'signal_lab' },
  },
  {
    id: 'fourier_windowing',
    chapterTag: 'Ch. 1–2 · Signals & Spectra',
    title: '03. DFT/FFT, Spectral Leakage, Windowing & Zero Padding',
    summary:
      'Finite-duration FFT analysis multiplies an infinitely long waveform by a finite window w[n], convolving its true line spectrum with the window’s Dirichlet/taper kernel.',
    intuition:
      'The DFT treats an N-sample record as one period of an infinitely repeating waveform. If an exact integer number of cycles fits inside T_obs = N/fs, periodic extension is seamless and all energy lands in a single bin. When cycles are non-integer, periodic repetition introduces a jump discontinuity at the boundary, spraying energy across every bin (spectral leakage). Tapering the edges with a window smooths the discontinuity at the cost of widening the main lobe.',
    equations: [
      {
        label: 'Bin Spacing & True Resolution',
        formula: 'Δf_bin = fs / N_fft,   Δf_res = 1 / T_obs = fs / N',
        note: 'True ability to separate two close tones depends on T_obs, NOT N_fft',
      },
      {
        label: 'Coherent Gain Normalization',
        formula: 'CG = (1/N) Σ_{n=0}^{N-1} w[n],   |X_single[k]| = 2|X[k]| / (N · CG)',
        note: 'Interior bins (0 < k < N_fft/2) double to account for negative-frequency energy',
      },
      {
        label: 'Hann vs Rectangular Sidelobes',
        formula: 'Rect first sidelobe: -13.3 dB   |   Hann: -31.5 dB   |   Blackman: -58.1 dB',
        note: 'Main-lobe 6 dB width widens from ~1.2 bins (Rect) to ~2.0 (Hann) and ~2.8 (Blackman)',
      },
    ],
    keyPoints: [
      'Coherent sampling condition: (f · T_obs) ∈ ℤ ensures exact bin alignment and zero leakage.',
      'Dividing FFT magnitude by Σ w[n] (= N·CG) preserves exact peak Volts of sinusoids regardless of window shape.',
      'Zero-padding appends zeros after windowing to interpolate extra bins along the DTFT curve—it reduces scalloping loss but cannot resolve closer tones than 1/T_obs.',
      'Always use dB scale (20·log10) when comparing window sidelobes; linear magnitude hides -40 dB leakage skirts.',
    ],
    workedExample: {
      problem:
        'You sample a signal at fs = 2000 Hz for T_obs = 0.1 s (N = 200 samples) and apply 4× zero-padding (N_fft = 800). What is the displayed bin spacing vs. true frequency resolution?',
      solution:
        'Displayed bin spacing Δf_bin = 2000 / 800 = 2.5 Hz. However, because data was only observed for T_obs = 0.1 s, true Rayleigh resolution remains Δf_res = 1 / 0.1 = 10 Hz.',
    },
    commonPitfalls: [
      'Believing zero-padding increases true spectral resolution (it only interpolates existing data).',
      'Applying zero-padding BEFORE windowing, which leaves a step discontinuity at sample N and defeats the window.',
    ],
    relatedLab: { label: 'Open Signal Processing Lab', target: 'signal_lab' },
  },
  {
    id: 'phasors_hilbert',
    chapterTag: 'Ch. 1–2 · Signals & Spectra',
    title: '04. Rotating Phasors, Hilbert Analytic Signals & STFT Spectrograms',
    summary:
      'Complex analytic representations separate instantaneous envelope A(t) and phase φ(t) of arbitrary waveforms, while the Short-Time Fourier Transform (STFT) tracks non-stationary spectra over time.',
    intuition:
      'A real cosine cos(ωt) is the sum of two counter-rotating phasors ½e^{+jωt} + ½e^{-jωt}, mixing positive and negative frequencies. Zeroing the negative-frequency bins via the Hilbert transform leaves a single counter-clockwise complex phasor z(t) = A(t)e^{jφ(t)}. Its radius |z(t)| gives the instantaneous envelope (used in AM envelope detection), and the derivative of its unwrapped angle gives instantaneous frequency (used in FM demodulation).',
    equations: [
      {
        label: 'Hilbert & Analytic Signal',
        formula: 'H{cos(ωt)} = sin(ωt),   z(t) = x(t) + j·H{x(t)} = A(t)·e^{jφ(t)}',
        note: 'Frequency response: H_hilb(f) = -j·sgn(f) (-90° for f>0, +90° for f<0)',
      },
      {
        label: 'Instantaneous Envelope & Frequency',
        formula: 'A(t) = √(x(t)² + x̂(t)²),   f_i(t) = (1 / 2π) · d[unwrap(atan2(x̂, x))] / dt',
        note: 'Phase unwrapping removes ±π discontinuities before differentiation',
      },
      {
        label: 'STFT Time-Frequency Uncertainty',
        formula: 'X(m, k) = Σ x[n] · w[n - mH] · e^{-j2πkn/N},   Δt · Δf ≥ 1 / (4π)',
        note: 'Longer STFT windows sharpen Δf but blur rapid time transients Δt',
      },
    ],
    keyPoints: [
      'Rotating phasor diagrams visualize real signals x(t) = Re{A·e^{j(2πft+φ0)}} as horizontal projections.',
      'For multi-component signals, the Hilbert instantaneous frequency matches a single dominant tone cleanly but fluctuates when multiple carriers beat.',
      'The STFT spectrogram reveals how audio speech formants, chirps, or frequency-hopped signals evolve in time.',
    ],
    workedExample: {
      problem:
        'Find the analytic signal and instantaneous envelope of an AM carrier s(t) = 2[1 + 0.5 cos(200πt)] cos(2000πt).',
      solution:
        'By Bedrosian’s theorem (since 100 Hz < 1000 Hz), H{m_env(t)·cos(2000πt)} = m_env(t)·sin(2000πt). Thus z(t) = 2[1 + 0.5 cos(200πt)]·e^{j2000πt}, and |z(t)| = 2[1 + 0.5 cos(200πt)] oscillates between 1.0 V and 3.0 V.',
    },
    commonPitfalls: [
      'Using atan2 directly without unwrapping phase, which creates massive ±fs/2 derivative spikes every carrier cycle.',
      'Expecting one STFT window size to give simultaneous millisecond time precision and 1 Hz frequency precision.',
    ],
    relatedLab: { label: 'Open Signal Processing Lab', target: 'signal_lab' },
  },
  {
    id: 'am_theory',
    chapterTag: 'Ch. 3 · Analog Modulation',
    title: '05. Linear Amplitude Modulation: Conventional AM, DSB-SC, SSB & VSB',
    summary:
      'Linear modulation translates the message spectrum to ±fc while preserving amplitude linearity, trading carrier power efficiency and RF bandwidth against receiver synchronization complexity.',
    intuition:
      'Multiplying m(t) by cos(2πfct) (DSB-SC) shifts the message symmetrically to fc ± fm with 100% power efficiency, but requires an exact phase- and frequency-locked local oscillator at the receiver. Adding a large DC carrier A_c creates Conventional AM so the envelope never crosses zero (μ ≤ 1), allowing cheap envelope detection at the cost of wasting ≥ 67% of transmitted power in the unmodulated carrier. SSB removes one redundant sideband to halve RF bandwidth, while VSB passes one full sideband plus a small vestige to avoid sharp brickwall filter phase distortion on DC-rich signals like video.',
    equations: [
      {
        label: 'Conventional AM & Efficiency',
        formula: 's(t) = Ac[1 + μ·m_n(t)]cos(2πfct),   Pt = Pc(1 + μ²P_mn),   η = (μ²/2) / (1 + μ²/2)',
        note: 'Single-tone max efficiency at μ = 1 is η = 33.3%; μ > 1 causes envelope distortion',
      },
      {
        label: 'DSB-SC & SSB (Hilbert)',
        formula: 'DSB-SC: Ac·m(t)cos(ωct)   |   SSB(±): Ac[m(t)cos(ωct) ∓ m̂(t)sin(ωct)]',
        note: 'Minus yields USB (fc + fm); Plus yields LSB (fc - fm); RF bandwidth B_SSB = W',
      },
      {
        label: 'Coherent Phase/Freq Error Effect',
        formula: 'y_demod(t) ∝ m(t) · cos(2π·Δf·t + Δφ)   [DSB-SC]',
        note: 'At Δφ = 90°, recovered DSB-SC output vanishes completely (quadrature null)',
      },
    ],
    keyPoints: [
      'Conventional AM can be generated by direct multiplication or a nonlinear switching/chopper modulator + BPF.',
      'Envelope detection uses either ideal analytic |z(t)| or physical Diode + RC decay (requires 1/fc ≪ RC ≪ 1/W to prevent diagonal clipping).',
      'SSB can be synthesized via Sharp Bandpass Filtering or Weaver/Hartley Phase-Shift Quadrature cancellation.',
      'VSB is standard for analog television because sharp SSB filters distort low-frequency video sync pulses.',
    ],
    workedExample: {
      problem:
        'A conventional AM transmitter radiates P_c = 100 W unmodulated carrier. With a single-tone modulation index μ = 0.8, find total transmitted power, sideband power, and modulation efficiency.',
      solution:
        'P_t = P_c(1 + μ²/2) = 100(1 + 0.64/2) = 132 W. Both sidebands together carry P_SB = 32 W (16 W each in USB and LSB). Efficiency η = 32 / 132 = 24.24%.',
    },
    commonPitfalls: [
      'Attempting envelope detection on DSB-SC or SSB, which outputs |m(t)| (frequency-doubled rectified distortion) instead of m(t).',
      'Setting Diode+RC time constant τ = RC too large (causes diagonal clipping on falling slopes) or too small (causes high carrier ripple).',
    ],
    relatedLab: { label: 'Open AM Modulation Lab', target: 'am_lab' },
  },
  {
    id: 'fm_theory',
    chapterTag: 'Ch. 3 · Analog Modulation',
    title: '06. Frequency Modulation (FM): Bessel Sidebands, Carson’s Rule & Detectors',
    summary:
      'Frequency modulation embeds m(t) inside the integral of instantaneous frequency deviation, producing a constant-envelope signal whose bandwidth expands nonlinearly to suppress channel noise.',
    intuition:
      'Unlike AM where noise adds directly onto signal amplitude, FM varies zero-crossing timing while holding carrier amplitude A_c constant. Amplitude fluctuations from fading or nonlinear power amplifiers can be sliced off by a hard limiter before demodulation without harming the message. Expanding cos(ω_c t + β sin ω_m t) reveals an infinite series of sidebands weighted by Bessel functions J_n(β), which decay rapidly beyond Carson’s bandwidth.',
    equations: [
      {
        label: 'Time-Domain FM & Index β',
        formula: 's(t) = Ac cos[2πfct + 2πkf ∫₀ᵗ m(τ)dτ],   β = Δf / fm',
        note: 'Peak frequency deviation Δf = kf · max|m(t)|; NBFM for β ≪ 1, WBFM for β > 1',
      },
      {
        label: 'Bessel Series Expansion',
        formula: 's(t) = Ac Σ_{n=-∞}^{∞} J_n(β) cos[2π(fc + n·fm)t],   Σ J_n²(β) = 1',
        note: 'Carrier component J_0(β) = 0 at β ≈ 2.405, 5.520, 8.654 (carrier null points)',
      },
      {
        label: 'Carson’s Bandwidth Rule',
        formula: 'B_T ≈ 2(Δf + W) = 2W(β + 1)',
        note: 'Captures ≥ 98% of total FM signal power; W is message bandwidth',
      },
    ],
    keyPoints: [
      'Direct VCO FM varies oscillator frequency linearly with m(t); Indirect Armstrong FM generates narrowband NBFM at low β and passes through frequency multipliers ×N.',
      'Three equivalent demodulators exist: Analytic Frequency Discriminator (dφ/dt), Delay/Quadrature Product Detector, and Phase-Locked Loop (PLL) tracking.',
      'Total RF power Pc = Ac²/2 stays invariant regardless of β—modulation redistributes carrier power into sidebands.',
    ],
    workedExample: {
      problem:
        'An FM broadcast signal has peak frequency deviation Δf = 75 kHz and maximum audio frequency W = 15 kHz. Compute deviation ratio β (D) and Carson’s bandwidth.',
      solution:
        'Deviation ratio D = Δf / W = 75 / 15 = 5.0. Carson’s Rule gives B_T ≈ 2(75 + 15) = 180 kHz (which fits standard 200 kHz FM channel spacing with a 20 kHz guard band).',
    },
    commonPitfalls: [
      'Assuming FM spectrum bandwidth is simply 2·Δf (must add 2·W for message sidebands, especially when β < 1 where B_T ≈ 2W).',
      'Running Armstrong NBFM with large initial phase deviation φ_nb without ×N multiplication, which introduces arctan compression distortion.',
    ],
    relatedLab: { label: 'Open FM Modulation Lab', target: 'fm_lab' },
  },
  {
    id: 'pm_theory',
    chapterTag: 'Ch. 3 · Analog Modulation',
    title: '07. Phase Modulation (PM) & Angle Modulation Duality',
    summary:
      'Phase modulation varies instantaneous carrier phase directly with m(t), making instantaneous frequency proportional to dm(t)/dt and linking PM and FM via pure differentiation/integration.',
    intuition:
      'PM and FM are both constant-envelope angle modulation. If you pass m(t) through a differentiator before an FM modulator, you get PM; if you integrate m(t) before a PM modulator, you get FM. Because PM phase deviation Δθ = kp·Am does not depend on message frequency fm, increasing fm leaves the number of Bessel sidebands unchanged while stretching their spacing proportionally.',
    equations: [
      {
        label: 'PM Signal & Phase Deviation',
        formula: 's(t) = Ac cos[2πfct + kp · m(t)],   Δθ = kp · max|m(t)| (rad)',
        note: 'Constant envelope |z(t)| = Ac; zero-lag proportionality Δφ(t) ∝ m(t)',
      },
      {
        label: 'Instantaneous Frequency & Carson BW',
        formula: 'f_i(t) = fc + (kp / 2π) · dm/dt,   Δf_eq = Δθ · fm,   B_T ≈ 2(Δθ + 1)fm',
        note: 'Doubling fm doubles equivalent frequency deviation Δf_eq and doubles B_T',
      },
      {
        label: 'Direct Phase vs Discriminator+Integrator',
        formula: 'm̂(t) = [unwrap(φ(t)) - 2πfct] / kp  =  (1/kp) ∫ 2π(f_i(t) - fc) dt',
        note: 'PM demodulates via direct unwrapped phase extraction or integrated FM discriminator output',
      },
    ],
    keyPoints: [
      'For a single cosine tone m(t) = cos(2πfmt), PM shifts instantaneous frequency by -Δθ·fm·sin(2πfmt) (90° derivative phase lead).',
      'Sharp steps in a square or pulse message produce huge dm/dt spikes in instantaneous frequency f_i(t), widening PM sidebands.',
      'PM is the direct analog precursor to digital PSK (BPSK, QPSK, 8-PSK) where discrete symbols map to discrete phase states.',
    ],
    workedExample: {
      problem:
        'A PM modulator with Δθ = 2.4 rad modulates a 100 Hz sinusoid, then the tone increases to 300 Hz. How do β_PM and Carson’s bandwidth change?',
      solution:
        'Unlike FM, the modulation index Δθ stays fixed at 2.4 rad (so J_0(2.4) ≈ 0 remains nulled). At 100 Hz, Δf_eq = 2.4×100 = 240 Hz and B_T = 2(240+100) = 680 Hz. At 300 Hz, Δf_eq = 720 Hz and B_T = 2(720+300) = 2040 Hz.',
    },
    commonPitfalls: [
      'Forgetting that PM modulation index Δθ is independent of fm (for a tone), whereas FM modulation index β = Δf/fm decreases inversely with fm.',
      'Misreading 2.4 rad vs 2.4°—phase deviation Δθ in Bessel expansions is always in radians.',
    ],
    relatedLab: { label: 'Open PM Modulation Lab', target: 'pm_lab' },
  },
  {
    id: 'superhet_rx',
    chapterTag: 'Ch. 4 · Receivers & Noise',
    title: '08. Superheterodyne Receivers, LO Injection & Image Rejection',
    summary:
      'Superheterodyne receivers translate any tuned RF carrier fc to a fixed Intermediate Frequency f_IF where sharp, high-Q channel filtering and high-gain amplification happen identically for all stations.',
    intuition:
      'Building a tunable, brickwall RF filter that maintains constant 10 kHz bandwidth across 530 kHz to 1700 kHz (or VHF/UHF) is physically impractical. Instead, the superheterodyne mixes the incoming signal with a tunable Local Oscillator (LO) so |f_RF - f_LO| always equals a fixed f_IF. However, multiplication produces sum and difference beats from BOTH f_c and an unwanted mirror image f_im = f_c ± 2·f_IF on the opposite side of f_LO—so an RF preselector filter before the mixer must attenuate f_im before downconversion.',
    equations: [
      {
        label: 'High-Side vs Low-Side LO Tuning',
        formula: 'High-Side: f_LO = fc + f_IF,  f_im = fc + 2·f_IF   |   Low-Side: f_LO = fc - f_IF,  f_im = fc - 2·f_IF',
        note: 'High-side injection requires a smaller LO tuning ratio (f_LO,max / f_LO,min)',
      },
      {
        label: 'RF Preselector Image Rejection (Q-Stage)',
        formula: 'IRR_dB = 10 · log10(1 + Q² · ρ²),   ρ = (f_im / fc) - (fc / f_im)',
        note: 'Higher preselector Q and larger f_IF increase image rejection ratio IRR',
      },
      {
        label: 'Mixer & IF Filtering Chain',
        formula: 'v_mix(t) = r_RF(t) · 2 cos(2π·f_LO·t)  →  BPF_IF(f_IF ± B_IF/2)  →  Demod',
        note: 'All stations share the identical fixed IF bandpass filter and demodulator stage',
      },
    ],
    keyPoints: [
      'Once an interfering signal at f_im passes through the mixer, it lands directly on top of f_IF and CANNOT be separated by the IF filter.',
      'Increasing f_IF pushes f_im farther from fc (boosting preselector IRR) at the expense of harder adjacent-channel IF selectivity.',
      'Dual-conversion receivers use a high first IF (for image rejection) followed by a low second IF (for sharp channel selectivity).',
    ],
    workedExample: {
      problem:
        'An AM broadcast superheterodyne tuned to fc = 1000 kHz uses standard f_IF = 455 kHz with high-side LO injection and an RF preselector of Q = 50. Find f_LO, f_im, and Image Rejection Ratio.',
      solution:
        'f_LO = 1000 + 455 = 1455 kHz. Image frequency f_im = 1000 + 2(455) = 1910 kHz. Fractional detuning ρ = 1910/1000 - 1000/1910 = 1.3864. IRR_dB = 10·log10(1 + 50² × 1.3864²) = 36.8 dB.',
    },
    commonPitfalls: [
      'Computing f_im = fc + f_IF instead of fc + 2·f_IF (forgetting the image is spaced f_IF on the OTHER side of f_LO).',
      'Trying to reject the image frequency using the narrow IF filter after mixing—it is already too late once mixed.',
    ],
    relatedLab: { label: 'Open Superheterodyne Rx', target: 'superhet_lab' },
  },
  {
    id: 'rx_snr_preemphasis',
    chapterTag: 'Ch. 4 · Receivers & Noise',
    title: '09. Analog Receiver Noise, FM Threshold & Pre/De-Emphasis',
    summary:
      'Post-detection baseband SNR depends on modulation processing gain above threshold, while FM Pre-Emphasis/De-Emphasis suppresses the parabolic f² discriminator noise spectrum.',
    intuition:
      'Using the baseband benchmark γ = S_i / (N_0·W), coherent DSB-SC and SSB achieve SNR_o = γ (no threshold). Conventional AM envelope detection suffers carrier power penalty μ²/(2 + μ²) and degrades below ~10 dB IF SNR. Wideband FM achieves huge gain (3/2)·β²·γ because its demodulator differentiates phase, turning flat RF noise into a parabolic f² PSD that concentrates noise power at high audio frequencies. Boosting highs before modulation (Pre-Emphasis) and cutting them after demodulation (De-Emphasis) leaves the message untouched while flattening the upper noise spectrum.',
    equations: [
      {
        label: 'AM / DSB / SSB / PM Output SNR',
        formula: 'DSB/SSB: SNR_o = γ   |   AM: [μ²/(2+μ²)]·γ   |   PM: (1/2)·Δθ²·γ',
        note: 'Benchmark γ = S_i / (N_0·W) compares all schemes at equal received signal power and noise density',
      },
      {
        label: 'Wideband FM & Threshold',
        formula: 'SNR_o,FM = (3/2)·β²·γ = 3β²(β+1)·SNR_IF   (for SNR_IF ≳ 10 dB)',
        note: 'Below ~10 dB IF SNR, Rayleigh noise spikes cause 2π phase clicks and steep SNR collapse',
      },
      {
        label: 'FM Pre/De-Emphasis Filters & Gain',
        formula: 'H_pre(f) = 1 + j(f/f1),   H_de(f) = 1/(1 + j(f/f1)),   I_de = (W/f1)³ / [3(W/f1 - atan(W/f1))]',
        note: 'Standard broadcast τ = 75 μs (USA, f1 ≈ 2.12 kHz) or τ = 50 μs (EU, f1 ≈ 3.18 kHz)',
      },
    ],
    keyPoints: [
      'At equal SNR_IF, DSB-SC has 3 dB higher output SNR than IF (SNR_o = 2·SNR_IF) because coherent quadrature noise is rejected.',
      'Pre-emphasis only boosts frequencies above f1 = 1/(2πτ); because speech/music energy falls off at high frequencies, average deviation stays bounded.',
      'For a continuous high-frequency test tone, strong pre-emphasis (fm ≫ f1) increases peak deviation by √(1 + (fm/f1)²), widening Carson bandwidth and lowering SNR_IF toward threshold if channel SNR is tight.',
    ],
    workedExample: {
      problem:
        'An FM audio link has message bandwidth W = 1200 Hz and breakpoint f1 = 250 Hz (W/f1 = 4.8). Calculate the theoretical SNR improvement provided by Pre-Emphasis / De-Emphasis.',
      solution:
        'Let x = W/f1 = 4.8. Then x - atan(x) = 4.8 - 1.3654 = 3.4346 rad. Linear gain I_de = 4.8³ / (3 × 3.4346) = 110.592 / 10.3038 = 10.733, which equals 10·log10(10.733) = +10.31 dB.',
    },
    commonPitfalls: [
      'Applying pre-emphasis WITHOUT de-emphasis (or vice versa), which tilts the audio frequency response instead of keeping H_pre·H_de = 1.',
      'Applying the high-SNR FM formula (3/2)·β²·γ when SNR_IF < 10 dB, ignoring FM threshold click collapse.',
    ],
    relatedLab: { label: 'Open Ch. 4 Receiver & Link Budget', target: 'chapter4_rx' },
  },
  {
    id: 'nf_friis_link_budget',
    chapterTag: 'Ch. 4 · Receivers & Noise',
    title: '10. Noise Figure, Cascaded Friis Formula, Sensitivity & RF Link Budget',
    summary:
      'Noise figure quantifies internal receiver SNR degradation, Friis’s formula governs front-end LNA design, and the RF link budget determines maximum range and fade margin.',
    intuition:
      'Every amplifier adds thermal noise on top of amplifying incoming signal + noise. Because stage 1 (the Low-Noise Amplifier, LNA) amplifies both the signal and input thermal noise by G1 before stage 2 even sees them, the noise contributions of downstream mixers and IF amplifiers are divided by G1. That is why placing a low-NF, high-gain LNA right at the antenna dominates the total receiver Noise Figure and sets the minimum detectable signal S_min.',
    equations: [
      {
        label: 'Noise Factor & Thermal Noise Floor',
        formula: 'F = SNR_in / SNR_out = 1 + N_added / (G · N_in),   N_th(dBm) = -174 + 10·log10(B_Hz)',
        note: '-174 dBm/Hz holds at standard room temperature T0 = 290 K (kT0 = 4.004×10⁻²¹ W/Hz)',
      },
      {
        label: 'Cascaded Friis Noise Formula',
        formula: 'F_total = F1 + (F2 - 1)/G1 + (F3 - 1)/(G1·G2) + …',
        note: 'ALL F_i and G_i in Friis MUST be linear power ratios (never dB values!)',
      },
      {
        label: 'Sensitivity & Friis Link Budget',
        formula: 'S_min(dBm) = -174 + 10·log10(B) + NF + SNR_min   |   FSPL = 20·log10(4πdf/c)',
        note: 'Link Margin = P_rx - (S_min + Fade Margin); doubling distance or frequency adds +6 dB FSPL',
      },
    ],
    keyPoints: [
      'A passive lossy cable or attenuator with loss L_dB placed BEFORE the LNA has F = L and adds L_dB directly to NF_total.',
      'Receiver sensitivity improves (S_min becomes more negative) when IF bandwidth B shrinks or required SNR_min decreases.',
      'Positive Link Margin (> 0 dB) means received power exceeds sensitivity plus fade margin.',
    ],
    workedExample: {
      problem:
        'A 3-stage front-end has LNA (G1 = 20 dB, NF1 = 1 dB), Mixer (G2 = 10 dB, NF2 = 6 dB), and IF Amp (G3 = 10 dB, NF3 = 10 dB). Find F_total and NF_total, plus S_min for B = 200 kHz and SNR_min = 12 dB.',
      solution:
        'Convert to linear: G1 = 100, F1 = 1.2589; G2 = 10, F2 = 3.9811; F3 = 10. F_total = 1.2589 + (3.9811 - 1)/100 + (10 - 1)/(100×10) = 1.2589 + 0.0298 + 0.0090 = 1.2977 → NF_total = 1.13 dB. Sensitivity S_min = -174 + 10·log10(2e5) + 1.13 + 12 = -174 + 53.01 + 1.13 + 12 = -107.86 dBm.',
    },
    commonPitfalls: [
      'Plugging dB gains or dB noise figures directly into Friis’s equation instead of converting to linear ratios 10^(dB/10).',
      'Forgetting that a passive loss (e.g., -6 dB mixer conversion loss) has linear gain G = 0.25, which MULTIPLIES the next stage’s noise factor by 4×!',
    ],
    relatedLab: { label: 'Open Ch. 4 Receiver & Link Budget', target: 'chapter4_rx' },
  },
  {
    id: 'sampling_pcm_coding',
    chapterTag: 'Ch. 5 · Digital & OFDM',
    title: '11. Quantization, Uniform PCM, DPCM/ADPCM & Delta Modulation',
    summary:
      'Waveform coding digitizes sampled amplitudes into finite bit streams, balancing bit rate R_b = n·fs against quantization error, prediction gain, and slope overload.',
    intuition:
      'Uniform PCM quantizes each sample independently to L = 2^n levels: each extra bit halves the step size Δ, cutting quantization noise power by 4× (+6.02 dB SQNR per bit). Because smooth audio/sensor signals change slowly between samples, DPCM quantizes only the prediction residual d[n] = x[n] - αx̂[n] for higher SNR at the same bit rate. Jayant ADPCM adapts Δ[n] dynamically (expanding on outer codes, shrinking on inner codes), while 1-bit Delta Modulation trades high oversampling for a single comparator.',
    equations: [
      {
        label: 'Uniform PCM SQNR & Bit Rate',
        formula: 'Δ = 2·X_max / 2ⁿ,   SQNR_dB ≈ 6.02·n + 1.76 + 10·log10(P_x / P_full),   R_b = n · fs',
        note: 'Peak 6.02n + 1.76 dB applies to a full-scale sinusoid; lower amplitudes suffer loading penalty',
      },
      {
        label: 'Closed-Loop DPCM & Jayant ADPCM',
        formula: 'x̂[n] = α·x̃[n-1],   d[n] = x[n] - x̂[n],   Δ[n+1] = M(|code|) · Δ[n]',
        note: 'Using decoded x̃[n-1] in the encoder predictor prevents cumulative quantization drift',
      },
      {
        label: 'Delta Modulation Slope Constraint',
        formula: 'Δ · fs ≥ max|dx/dt| = 2π · fm · Am   (to prevent slope overload)',
        note: 'Too-small Δ causes slope overload on steep edges; too-large Δ causes granular staircase noise',
      },
    ],
    keyPoints: [
      'Signal-to-Quantization-Noise Ratio increases ~6.02 dB for every bit added in uniform PCM.',
      'DPCM/ADPCM requires strong sample-to-sample correlation (fs ≫ 2·fm); on uncorrelated white noise, prediction cannot help.',
      'In DM, increasing Δ reduces slope overload on fast slopes but increases idle granular noise on flat regions.',
    ],
    workedExample: {
      problem:
        'A 1 kHz sinusoid of peak 2 V is digitized with 6-bit full-scale uniform PCM at fs = 16 kHz. Compute step size Δ, bit rate, and theoretical SQNR. What minimum step size avoids DM slope overload at fs = 32 kHz?',
      solution:
        'L = 2⁶ = 64 levels, Δ = (2 × 2 V)/64 = 0.0625 V. Bit rate R_b = 6 × 16,000 = 96 kbps. Full-scale SQNR = 6.02(6) + 1.76 = 37.88 dB. For DM at fs = 32 kHz: Δ_min = (2π × 1000 × 2) / 32000 = 0.393 V/step.',
    },
    commonPitfalls: [
      'Expecting 6.02n + 1.76 dB when the input peak is smaller than full-scale X_max (under-loading reduces SQNR by 20·log10(A/X_max)).',
      'Predicting off raw x[n-1] instead of quantized x̃[n-1] inside DPCM—real encoders run a local decoder loop so Tx and Rx predictors stay identical.',
    ],
    relatedLab: { label: 'Open Sampling, PCM & DM', target: 'sampling_coding' },
  },
  {
    id: 'digital_ofdm',
    chapterTag: 'Ch. 5 · Digital & OFDM',
    title: '12. Pulse Modulation (PAM/PWM/PPM), Digital Constellations & OFDM',
    summary:
      'Analog pulse schemes encode samples into pulse width or timing, digital bandpass schemes map bit groups to I/Q constellations, and OFDM divides wideband streams into orthogonal IFFT/FFT subcarriers.',
    intuition:
      'Instead of sending one bit per pulse (BPSK), M-ary modulation groups k = log2(M) bits into a single complex symbol s_I + j·s_Q, shrinking symbol rate by k× and saving bandwidth—at the cost of closer constellation points and higher required Eb/N0. In multipath or high-rate channels, OFDM eliminates inter-symbol interference (ISI) by transforming N_sc parallel QAM/PSK symbols into the time domain via an IFFT and prepending a Cyclic Prefix (CP) longer than channel delay spread.',
    equations: [
      {
        label: 'M-ary Symbol Rate & Passband Waveform',
        formula: 'R_s = R_b / log2(M),   s(t) = I(t)cos(2πfct) - Q(t)sin(2πfct)',
        note: 'BPSK (M=2): 1 bit/sym; QPSK (M=4): 2 bits/sym; 8-PSK: 3; 16-QAM: 4 bits/sym',
      },
      {
        label: 'Theoretical AWGN BER Benchmarks',
        formula: 'BPSK/QPSK: BER = Q(√(2·Eb/N0))   |   16-QAM: ≈ (3/4)·Q(√(4·Eb / (5·N0)))',
        note: 'QPSK doubles bit rate over BPSK with identical energy-per-bit BER performance',
      },
      {
        label: 'OFDM Orthogonality & CP Overhead',
        formula: 'x[n] = (1/N) Σ X[k] e^{j2πkn/N},   Δf = fs / N = 1 / T_u,   η_CP = N / (N + N_CP)',
        note: 'Subcarrier sinc peaks sit directly on neighboring zero-crossings spaced by Δf = 1/T_u',
      },
    ],
    keyPoints: [
      'PAM varies pulse amplitude (vulnerable to amplitude noise), whereas PWM and PPM use constant-amplitude pulses encoding samples in width or delay.',
      'Matched-filter I/Q correlation demodulation projects received passband bursts onto cos(ωct) and -sin(ωct) basis functions.',
      'Adding a Cyclic Prefix copies the last N_CP samples of each IFFT block to the front, converting linear channel convolution into clean circular convolution.',
    ],
    workedExample: {
      problem:
        'Compare symbol rate and occupied symbol bandwidth for a R_b = 12 Mbps bitstream modulated with BPSK vs. 16-QAM, and compute CP efficiency for N_sc = 64 with N_CP = 16.',
      solution:
        'BPSK (1 bit/sym): R_s = 12 Mbaud. 16-QAM (4 bits/sym): R_s = 12 / 4 = 3 Mbaud (4× narrower main lobe!). For OFDM with N = 64 and N_CP = 16, symbol length is 80 samples, so useful throughput efficiency η_CP = 64 / 80 = 80% (20% CP overhead).',
    },
    commonPitfalls: [
      'Confusing SNR per symbol (Es/N0) with SNR per bit (Eb/N0): Es/N0 = log2(M)·(Eb/N0) (+6.02 dB higher for 16-QAM than Eb/N0).',
      'Assuming overlapping OFDM subcarrier spectra cause inter-carrier interference (orthogonality over T_u guarantees zero ICI when synchronized).',
    ],
    relatedLab: { label: 'Open Digital Mod / OFDM Lab', target: 'digital_mod' },
  },
  {
    id: 'ch6_detection_nn',
    chapterTag: 'Ch. 6 · Digital Reception',
    title: '08. Matched Filtering, Coherent vs. Non-Coherent Detection & Neural Receivers',
    summary:
      'Optimal digital reception projects each received waveform onto its known signal basis (matched filter) and applies a maximum-likelihood decision threshold. When phase tracking is unavailable or too costly, non-coherent envelope or differential detection trades modest SNR penalty for simplicity.',
    intuition:
      'A matched filter is the time-reversed template of the pulse you are looking for—correlation peaks exactly at t = T_s because the signal aligns constructively while white noise adds incoherently. A trained linear perceptron discovers the very same impulse response h[n] ∝ s_1[n] − s_0[n] directly from labeled noisy examples via gradient descent.',
    equations: [
      {
        label: 'Matched Filter & Output SNR',
        formula: 'h_opt(t) = s*(T_s − t),   SNR_out,max = 2·E_b / N_0',
        note: 'Achieves Bayes-optimal error probability in linear AWGN with accurate timing',
      },
      {
        label: 'Coherent Phase-Mismatch Penalty',
        formula: 'y(T_s) = ±√E_b·cos(Δφ) + n_k   ⇒   BER = Q(√(2·E_b/N_0)·cos(Δφ))',
        note: 'Carrier phase error Δφ degrades coherent SNR by cos²(Δφ)',
      },
      {
        label: 'Neural Receiver Equivalent Form',
        formula: 'ŷ = σ(wᵀx + b)  (Perceptron)   |   σ(W₂ tanh(W₁x + b₁) + b₂)  (MLP)',
        note: 'MLP hidden nonlinearities help adapt around clipping and impulsive noise',
      },
    ],
    keyPoints: [
      'Equal-prior binary AWGN detection sets the optimal coherent threshold midway between projected symbol means.',
      'Shifting threshold γ trades False Alarm probability P(b̂=1|b=0) against Missed Detect probability P(b̂=0|b=1).',
      'Non-coherent detectors (OOK envelope, BFSK dual envelope, DBPSK differential) remove LO phase sensitivity at roughly 1–3 dB SNR cost.',
    ],
    workedExample: {
      problem:
        'A coherent BPSK link operates at E_b/N_0 = 8 dB (6.31 linear). How much SNR penalty does a 30° local oscillator phase error cause?',
      solution:
        'cos(30°) = 0.866, so cos²(30°) = 0.75. Loss = 10·log10(0.75) = −1.25 dB. Effective E_b/N_0 drops from 8.0 dB to 6.75 dB.',
    },
    commonPitfalls: [
      'Attempting standard envelope detection on BPSK (constant envelope carries zero amplitude variation, so DBPSK is used instead).',
      'Assuming a neural receiver can beat the matched filter in pure linear AWGN (matched filtering is mathematically optimal for Gaussian noise).',
    ],
    relatedLab: { label: 'Open Ch. 6 Reception & AI Lab', target: 'chapter6_rx' },
  },
  {
    id: 'ch6_ber_tradeoffs_amc',
    chapterTag: 'Ch. 6 · Digital Reception',
    title: '09. BER Performance, Bandwidth–Power Trade-offs & AMC',
    summary:
      'Every digital modulation occupies a distinct point on the bandwidth–power plane bounded by Shannon’s channel capacity. Adaptive Modulation and Coding (AMC) dynamically selects constellation order M and FEC code rate R to track real-world fading channels.',
    intuition:
      'High-order QAM packs more bits per symbol into scarce spectrum but shrinks the distance between constellation points, demanding much higher SNR. Rather than sizing a cellular or Wi-Fi link for the worst-case fade, AMC shifts up to 256/1024-QAM near the base station and falls back to QPSK/BPSK at cell edge.',
    equations: [
      {
        label: 'Shannon Bandwidth–Power Limit',
        formula: 'η = C / B = log₂(1 + η·E_b/N_0)   ⇒   E_b/N_0 ≥ (2^η − 1) / η',
        note: 'Absolute ultimate power limit as η → 0 is ln(2) ≈ −1.59 dB',
      },
      {
        label: 'Raised-Cosine Bandwidth & Spectral Efficiency',
        formula: 'B = R_s·(1 + α) = (R_b / log₂M)·(1 + α),   η = log₂(M) / (1 + α)',
        note: 'Higher M reduces occupied bandwidth linearly with log₂(M)',
      },
      {
        label: 'AMC Effective Goodput',
        formula: 'R_eff = B · (1 − overhead) · (k · R_c) · (1 − BLER)',
        note: 'Hysteresis ΔH suppresses ping-pong switching; delay D causes stale CQI',
      },
    ],
    keyPoints: [
      'Under equal average bit energy E_b, BPSK and QPSK share the exact same BER curve Q(√(2E_b/N_0)) while QPSK halves bandwidth.',
      'RFID/remotes choose OOK for microwatt simplicity; Bluetooth chooses GFSK for nonlinear PA efficiency; satellite links favor PSK; Wi-Fi/LTE/5G rely on adaptive QAM.',
      'Square M-QAM Gray-coded BER increases monotonically from 16-QAM to 64-QAM to 256-QAM for fixed E_b/N_0.',
    ],
    workedExample: {
      problem:
        'A 20 MHz channel uses 64-QAM (k = 6) with rate 5/6 coding and 20% CP/pilot overhead. Find peak error-free goodput.',
      solution:
        'Spectral efficiency before overhead = 6 × (5/6) = 5.0 b/s/Hz. With 20% overhead, η_net = 5.0 × 0.8 = 4.0 b/s/Hz. Net goodput = 20 MHz × 4.0 = 80 Mbps.',
    },
    commonPitfalls: [
      'Comparing BER curves using unnormalized symbol energy E_s instead of average energy per bit E_b.',
      'Ignoring feedback delay in AMC: stale CQI reports during fast fades trigger excessive BLER and HARQ retransmissions.',
    ],
    relatedLab: { label: 'Open Ch. 6 BER & AMC Lab', target: 'chapter6_rx' },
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
    id: 'exp_ch4_superhet',
    number: 'Experiment 09',
    title: 'Superheterodyne Tuning, LO Injection & Image Frequency Interference',
    moduleTarget: 'superhet_lab',
    objective:
      'Verify LO frequency tracking f_LO = f_c ± f_IF and demonstrate why RF preselector filtering is essential to reject the image frequency f_im.',
    instructions: [
      'Open Superheterodyne Rx and toggle between High-Side and Low-Side LO injection.',
      'Inject a strong interfering signal at f_im = f_c + 2·f_IF and switch RF Preselector Q from low selectivity to high selectivity.',
      'Inspect the Mixer Output spectrum to see both f_c and f_im beat down onto f_IF when the preselector is bypassed.',
    ],
    parametersSummary: 'Superhet Rx · High-Side/Low-Side LO · Preselector Q Sweep · Image f_im',
    expectedObservations: [
      'Without RF preselection, the image station mixes directly onto f_IF and corrupts the baseband output.',
      'Raising preselector Q attenuates f_im prior to mixing while passing the desired RF channel f_c cleanly.',
    ],
    conclusion:
      'Because mixing folds both f_c and f_im onto the same f_IF, image suppression must happen ahead of the mixer.',
    presetConfig: {},
  },
  {
    id: 'exp_ch4_rx',
    number: 'Experiment 10',
    title: 'Pre-/Post-Detection SNR, Noise Figure & Link Budget',
    moduleTarget: 'chapter4_rx',
    objective:
      'Compare measured post-detection SNR against theory across channel noise sweeps, verify FM Pre/De-Emphasis gain, and close an RF link budget.',
    instructions: [
      'Open Ch. 4 Receiver & Link Budget and sweep channel SNR on FM vs Conventional AM.',
      'Switch to the FM Pre/De-Emphasis tab and adjust breakpoint f1 from 600 Hz down to 150 Hz to match measured vs. theoretical gain I_de.',
      'Inspect Cascaded Friis Noise Figure, thermal sensitivity S_min, and distance crossover in Link Budget.',
    ],
    parametersSummary: 'FM vs AM · Pre/De-Emphasis · Friis NF · B = 200 kHz · 915 MHz @ 5 km',
    expectedObservations: [
      'FM achieves substantial post-detection SNR gain above ~10 dB IF SNR and drops sharply below threshold.',
      'Lowering corner frequency f1 increases de-emphasis high-frequency noise roll-off in the baseband noise spectrum.',
    ],
    conclusion:
      'Receiver noise figure, bandwidth, modulation processing gain, emphasis filtering, and path loss jointly govern link viability.',
    presetConfig: {},
  },
  {
    id: 'exp_ch5_sampling',
    number: 'Experiment 11',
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
    number: 'Experiment 12',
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
    number: 'Experiment 13',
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
  {
    id: 'exp_ch6_detection_ai',
    number: 'Experiment 14',
    title: 'Matched Filtering, Phase Error & Neural-Network Receiver Learning',
    moduleTarget: 'chapter6_rx',
    objective:
      'Compare coherent vs. non-coherent detection under LO phase error, then verify that a trained neural receiver learns the classical matched-filter template from noisy signals.',
    instructions: [
      'In Tab 1 (Detection Methods), compare BPSK vs. DBPSK and increase LO Phase Error Δφ from 0° to 45°.',
      'Shift Threshold Offset Δγ to ±0.3 and observe False Alarm vs. Missed Detect trade-offs in the decision histograms.',
      'Switch to Tab 2 (Matched Filter & AI), train the Perceptron under pure AWGN, and inspect cosine similarity ρ and test agreement %.',
      'Switch impairment to Nonlinear Clipping or Phase Offset and compare the MLP against the static matched filter.',
    ],
    parametersSummary: 'Ch. 6 Tabs 1–2 · Δφ = 0°–45° · Perceptron & MLP (16→8→1)',
    expectedObservations: [
      'Phase mismatch degrades coherent BPSK monotonically while non-coherent DBPSK remains invariant.',
      'Under pure AWGN, the learned perceptron weights align closely with h_MF[n] (ρ > 0.9).',
    ],
    conclusion:
      'Classical matched filtering is Bayes-optimal in linear AWGN; neural receivers rediscover correlation filtering from data and adapt to non-Gaussian/nonlinear impairments.',
    presetConfig: {},
  },
  {
    id: 'exp_ch6_ber_amc',
    number: 'Experiment 15',
    title: 'Multi-Scheme BER, Shannon Plane & Adaptive Modulation (AMC)',
    moduleTarget: 'chapter6_rx',
    objective:
      'Verify ASK/FSK/PSK/QAM BER rankings under equal Eb/N0, map schemes onto the Shannon bandwidth–power plane, and evaluate AMC over mobile fading.',
    instructions: [
      'In Tab 3 (BER Performance), overlay BASK, BFSK, BPSK, DPSK, QPSK, and 16-QAM and verify BPSK overlaps QPSK.',
      'In Tab 4 (BW–Power Trade-offs), raise target BER from 10⁻³ to 10⁻⁷ and observe each scheme shifting rightward while staying above the Shannon curve.',
      'In Tab 6 (Adaptive Mod & Coding), select Mobile Multipath Fading and vary CQI feedback delay from 0 to 4 slots to observe goodput vs. outage.',
    ],
    parametersSummary: 'Ch. 6 Tabs 3–6 · Eb/N0 = 0–16 dB · MCS 0–8 (BPSK 1/2 to 256-QAM 5/6)',
    expectedObservations: [
      'BPSK and QPSK share identical theoretical BER vs. Eb/N0 while 16/64/256-QAM require progressively higher SNR.',
      'AMC outperforms a fixed MCS baseline over fading channels by adapting modulation order and coding rate to SNR.',
    ],
    conclusion:
      'Modern wireless standards (Wi-Fi, LTE, 5G NR) combine QAM spectral efficiency with closed-loop AMC to stay reliably close to Shannon capacity across dynamic channels.',
    presetConfig: {},
  },
];
