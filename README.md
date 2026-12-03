# ECEG-3174 CommLab — Communication Systems Simulator

An interactive educational web application built for **ECEG-3174: Introduction to Communication Systems**. It implements real-time numerical signal synthesis, Fourier spectral analysis, analog AM/FM modulation and demodulation, attenuating AWGN communication channels, and an integrated 5-stage end-to-end communication link simulator.

## Key Modules

1. **Dashboard**: Interactive 5-stage communication-system signal path (`Message Source → Modulator → Channel → Receiver/Demodulator → Recovered Message`) with live waveform preview.
2. **Signal Processing Lab**: Sinusoidal, triangular, rectangular pulse (with duty cycle & polarity), multi-tone superposition, exact-N / zero-padded FFT, Rectangular/Hann/Hamming/Blackman windows with coherent-gain correction, Phasor Explorer, and Hilbert Analytic Signal Explorer.
3. **AM Modulation & Demodulation**: Conventional AM, DSB-SC, and SSB (USB/LSB), modulation index presets ($\mu = 0.5, 1.0, 1.5$), envelope vs coherent detection, carrier/sideband power, and efficiency ($\eta$).
4. **FM Modulation & Demodulation**: Single-tone and arbitrary-message FM, coupled $\Delta f$ and $\beta$, Bessel $J_n(\beta)$ spectrum explorer, Carson's rule bandwidth $B_T = 2(\Delta f + f_m)$, instantaneous frequency, and Hilbert phase-derivative demodulation.
5. **Communication Channel & AWGN**: Decibel attenuation ($G = 10^{-\alpha/20}$) and repeatable seeded Box-Muller AWGN comparing requested vs finite-sample measured SNR.
6. **End-to-End System & AM vs FM Comparison**: Unified `SignalData` pipeline running transmitter, channel, and receiver stages with side-by-side trade-off metrics and Web Audio API waveform auditioning.
7. **Theory & Guided Experiments**: Core equations and 7 structured university experiments with one-click parameter presets.

## Folder Structure

```text
src/
  types/          Shared SignalData, SpectrumData, and result interfaces
  utils/          Input validation, SI formatting, CSV/JSON export, Web Audio playback
  dsp/            Waveform generators, window functions, Radix-2 & Bluestein FFT, Hilbert, measurements
  modulation/     AM (Conventional, DSB-SC, SSB) and FM (Bessel, Carson, demodulation)
  channel/        Attenuation, seeded AWGN, and unified end-to-end pipeline
  components/     High-DPI interactive Canvas plots, Phasor SVG, ControlDeck, MeasurementsPanel
  pages/          Dashboard, SignalLab, AmLab, FmLab, ChannelLab, SystemSim, Compare, Theory
  data/           Theory reference sections and 7 guided experiments
  tests/          Automated Vitest mathematical and workflow test suite
```

## Local Development & Testing

```bash
# Install dependencies
npm install

# Run development server on port 3000
npm run dev

# Run TypeScript type check
npm run lint

# Run automated DSP & communication system tests
npm test

# Build for production
npm run build
```

## Pushing to GitHub

Ensure `.env` or secrets are never committed (only `.env.example` belongs in Git):

```bash
git init
git add .
git commit -m "Build ECEG-3174 Communication Systems Simulator"
git branch -M main
git remote add origin https://github.com/<your-username>/eceg-3174-commlab.git
git push -u origin main
```

## Deploying to Vercel or Netlify

### Vercel
1. Push the repository to GitHub.
2. Import the repository in [Vercel](https://vercel.com).
3. Framework Preset: **Vite**.
4. Build Command: `npm run build` · Output Directory: `dist`.
5. Click **Deploy** (no API keys or backend environment variables are required for the core simulator).

### Netlify
1. Connect the GitHub repository in [Netlify](https://app.netlify.com).
2. Build Command: `npm run build` · Publish Directory: `dist`.
3. Click **Deploy site**.
