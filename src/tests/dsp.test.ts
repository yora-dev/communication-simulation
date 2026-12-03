import { describe, expect, it } from 'vitest';
import { applyChannelEffects } from '../channel/channel';
import { runEndToEndSimulation } from '../channel/endToEnd';
import { computeSingleSidedSpectrum } from '../dsp/fft';
import {
  generateMultiTone,
  generateRectangularPulse,
  generateSinusoid,
  validateSamplingAndDuration,
} from '../dsp/generators';
import { getSpectrumMagnitudeNear, measureSignal } from '../dsp/measurements';
import { runSingleToneAmSimulation } from '../modulation/am';
import { besselJ, runSingleToneFmSimulation } from '../modulation/fm';
import { runSingleTonePmSimulation } from '../modulation/pm';
import { validateSamplingParameters } from '../utils/validation';

describe('ECEG-3174 Signal Engine & Communication Systems Tests', () => {
  // 1 & 2. 100 Hz sinusoid sampled at 2000 Hz: period, phase, peak amplitude, RMS
  it('generates a 100 Hz sinusoid at 2000 Hz with exact amplitude, RMS, period, and phase', () => {
    const sig = generateSinusoid({
      amplitude: 2.0,
      frequency: 100,
      phaseDeg: 90,
      dcOffset: 0,
      samplingRate: 2000,
      duration: 0.1,
    });
    expect(sig.samples.length).toBe(200);
    // At t = 0 with phase = 90 deg, sin(pi/2) = 1.0 -> 2.0 V
    expect(sig.samples[0]).toBeCloseTo(2.0, 6);

    const spec = computeSingleSidedSpectrum(sig);
    const m = measureSignal(sig, spec);
    expect(m.peakAmplitude).toBeCloseTo(2.0, 4);
    expect(m.rms).toBeCloseTo(2.0 / Math.SQRT2, 4);
    expect(m.dominantFrequencyHz).toBeCloseTo(100, 3);
    expect(m.periodSeconds).toBeCloseTo(0.01, 5);
  });

  // 3. Rectangular pulse with 25% duty cycle
  it('generates a rectangular pulse with exact 25% duty cycle', () => {
    const pulse = generateRectangularPulse({
      amplitude: 4.0,
      frequency: 50,
      dutyCycle: 0.25,
      polarity: 'unipolar',
      samplingRate: 2000,
      duration: 0.1,
    });
    const highCount = pulse.samples.filter((v) => v > 2.0).length;
    expect(highCount / pulse.samples.length).toBeCloseTo(0.25, 4);
    const m = measureSignal(pulse);
    expect(m.mean).toBeCloseTo(1.0, 4); // 0.25 * 4.0 V
  });

  // 4. Combination of three sinusoids
  it('combines three sinusoids linearly and resolves all three spectral peaks', () => {
    const { combined } = generateMultiTone(
      [
        { id: '1', amplitude: 1.0, frequency: 100, phaseDeg: 0, enabled: true },
        { id: '2', amplitude: 0.6, frequency: 250, phaseDeg: 45, enabled: true },
        { id: '3', amplitude: 0.4, frequency: 450, phaseDeg: -90, enabled: true },
      ],
      0,
      2000,
      0.2
    );
    const spec = computeSingleSidedSpectrum(combined);
    expect(getSpectrumMagnitudeNear(spec, 100, 0)).toBeCloseTo(1.0, 4);
    expect(getSpectrumMagnitudeNear(spec, 250, 0)).toBeCloseTo(0.6, 4);
    expect(getSpectrumMagnitudeNear(spec, 450, 0)).toBeCloseTo(0.4, 4);
  });

  // 5. FFT frequency-bin alignment
  it('aligns coherent tones cleanly onto exact FFT bins with df = fs / N', () => {
    const sig = generateSinusoid({
      amplitude: 1.5,
      frequency: 100,
      samplingRate: 2000,
      duration: 0.1,
    });
    const spec = computeSingleSidedSpectrum(sig);
    expect(spec.binSpacingHz).toBeCloseTo(10, 6);
    const bin10 = spec.magnitudes[10]; // 10 * 10 Hz = 100 Hz
    const bin9 = spec.magnitudes[9];
    const bin11 = spec.magnitudes[11];
    expect(bin10).toBeCloseTo(1.5, 5);
    expect(bin9).toBeLessThan(1e-6);
    expect(bin11).toBeLessThan(1e-6);
  });

  // 6. Spectral leakage and windowing
  it('exhibits spectral leakage for non-bin tones and suppresses sidelobes with Hann window', () => {
    const sig = generateSinusoid({
      amplitude: 1.0,
      frequency: 105, // midway between 100 Hz and 110 Hz for df=10 Hz
      samplingRate: 2000,
      duration: 0.1,
    });
    const rectSpec = computeSingleSidedSpectrum(sig, { windowType: 'rectangular' });
    const hannSpec = computeSingleSidedSpectrum(sig, { windowType: 'hann' });
    // Distant sidelobe at bin 15 (150 Hz) should be much smaller with Hann than Rectangular
    expect(hannSpec.magnitudes[15]).toBeLessThan(rectSpec.magnitudes[15] * 0.25);
  });

  // 7. Zero-padding behavior
  it('increases displayed bin density via zero padding without changing fundamental resolution or amplitude', () => {
    const sig = generateSinusoid({
      amplitude: 1.0,
      frequency: 105,
      samplingRate: 2000,
      duration: 0.1,
    });
    const zp4 = computeSingleSidedSpectrum(sig, { windowType: 'hann', zeroPadFactor: 4 });
    expect(zp4.fundamentalResolutionHz).toBeCloseTo(10, 5);
    expect(zp4.binSpacingHz).toBeCloseTo(2.5, 5);
    // Interpolated peak at 105 Hz (bin 42) should recover close to 1.0 V
    expect(zp4.magnitudes[42]).toBeGreaterThan(0.95);
    expect(zp4.magnitudes[42]).toBeLessThanOrEqual(1.02);
  });

  // 8, 9, 10. AM at mu = 0.5, 1.0, and > 1.0; carrier & sidebands; AM demodulation
  it('simulates AM accurately for mu = 0.5, 1.0, and > 1.0 with correct sidebands and demodulation', () => {
    const am05 = runSingleToneAmSimulation({
      mode: 'conventional',
      carrierAmplitude: 1.0,
      carrierFrequency: 1000,
      messageFrequency: 100,
      modulationIndex: 0.5,
      samplingRate: 20000,
      duration: 0.05,
    });
    expect(am05.measured.estimatedModIndex).toBeCloseTo(0.5, 2);
    expect(am05.measured.carrierBinMagnitude).toBeCloseTo(1.0, 2);
    expect(am05.measured.usbBinMagnitude).toBeCloseTo(0.25, 2);
    expect(am05.measured.lsbBinMagnitude).toBeCloseTo(0.25, 2);
    expect(am05.measured.reconstructionCorrelation).toBeGreaterThan(0.99);

    const am10 = runSingleToneAmSimulation({
      mode: 'conventional',
      carrierAmplitude: 1.0,
      carrierFrequency: 1000,
      messageFrequency: 100,
      modulationIndex: 1.0,
      samplingRate: 20000,
      duration: 0.05,
    });
    expect(am10.measured.estimatedModIndex).toBeCloseTo(1.0, 2);
    expect(am10.measured.reconstructionCorrelation).toBeGreaterThan(0.98);

    const am15 = runSingleToneAmSimulation({
      mode: 'conventional',
      carrierAmplitude: 1.0,
      carrierFrequency: 1000,
      messageFrequency: 100,
      modulationIndex: 1.5,
      samplingRate: 20000,
      duration: 0.05,
    });
    expect(am15.theoretical.isOvermodulated).toBe(true);
    // Overmodulation folds the envelope at zero, creating 2nd-harmonic distortion and high RMSE
    expect(am15.measured.reconstructionCorrelation).toBeLessThan(0.99);
    expect(am15.measured.reconstructionRmse).toBeGreaterThan(0.2);
    expect(getSpectrumMagnitudeNear(am15.demodulatedSpectrum, 200)).toBeGreaterThan(0.15);

    const dsb = runSingleToneAmSimulation({
      mode: 'dsb_sc',
      carrierAmplitude: 1.0,
      carrierFrequency: 1000,
      messageFrequency: 100,
      modulationIndex: 0.8,
      samplingRate: 20000,
      duration: 0.05,
    });
    expect(dsb.measured.carrierBinMagnitude).toBeLessThan(1e-4);
    expect(dsb.measured.reconstructionCorrelation).toBeGreaterThan(0.99);

    const ssb = runSingleToneAmSimulation({
      mode: 'ssb_usb',
      carrierAmplitude: 1.0,
      carrierFrequency: 1000,
      messageFrequency: 100,
      modulationIndex: 0.8,
      samplingRate: 20000,
      duration: 0.05,
    });
    expect(ssb.measured.lsbBinMagnitude).toBeLessThan(0.02);
    expect(ssb.measured.usbBinMagnitude).toBeGreaterThan(0.75);
    expect(ssb.measured.reconstructionCorrelation).toBeGreaterThan(0.99);
  });

  // 11, 12, 13. FM deviation, Carson's rule, Bessel spectrum & FM demodulation
  it('computes FM deviation, Carson bandwidth, Bessel sidebands, and FM demodulation', () => {
    const fm = runSingleToneFmSimulation({
      carrierAmplitude: 1.0,
      carrierFrequency: 1500,
      messageFrequency: 100,
      frequencyDeviationHz: 300,
      samplingRate: 20000,
      duration: 0.1,
    });
    expect(fm.theoretical.modulationIndexBeta).toBeCloseTo(3.0, 5);
    expect(fm.theoretical.carsonBandwidthHz).toBeCloseTo(800, 5);
    expect(fm.measured.envelopeRippleVpp).toBeLessThan(0.05);
    expect(fm.measured.reconstructionCorrelation).toBeGreaterThan(0.98);

    // Bessel check: J_0(2.4048) ~ 0 and J_0(0) = 1
    expect(besselJ(0, 0)).toBeCloseTo(1.0, 6);
    expect(Math.abs(besselJ(0, 2.4048255577))).toBeLessThan(1e-4);
    expect(getSpectrumMagnitudeNear(fm.modulatedSpectrum, 1500)).toBeCloseTo(
      Math.abs(besselJ(0, 3.0)),
      2
    );
  });

  // 14, 15, 16. Channel attenuation, AWGN SNR, and deterministic seed reproducibility
  it('applies exact dB attenuation and reproducible seeded AWGN at target SNR', () => {
    const tone = generateSinusoid({
      amplitude: 2.0,
      frequency: 100,
      samplingRate: 2000,
      duration: 0.5,
    });

    const ch0 = applyChannelEffects(tone, {
      attenuationDb: 0,
      snrDb: 20,
      seed: 123,
      noiseEnabled: false,
    });
    expect(ch0.linearGain).toBeCloseTo(1.0, 6);
    expect(ch0.output.samples[1]).toBeCloseTo(tone.samples[1], 6);

    const ch6 = applyChannelEffects(tone, {
      attenuationDb: 6.0206,
      snrDb: 15,
      seed: 123,
      noiseEnabled: true,
    });
    expect(ch6.linearGain).toBeCloseTo(0.5, 3);
    expect(ch6.measuredSnrDb).toBeGreaterThan(13.5);
    expect(ch6.measuredSnrDb).toBeLessThan(16.5);

    const ch6Repeat = applyChannelEffects(tone, {
      attenuationDb: 6.0206,
      snrDb: 15,
      seed: 123,
      noiseEnabled: true,
    });
    expect(ch6Repeat.noise.samples[17]).toBe(ch6.noise.samples[17]);
  });

  // 17 & 18. Complete AM and FM transmit-channel-receive operation
  it('completes end-to-end AM and FM transmit-channel-receive simulations accurately', () => {
    const amEnd = runEndToEndSimulation({
      waveform: 'sinusoid',
      messageAmplitude: 1.0,
      messageFrequency: 100,
      modulationType: 'am_conventional',
      carrierAmplitude: 1.0,
      carrierFrequency: 1500,
      amModulationIndex: 0.8,
      fmFrequencyDeviationHz: 300,
      attenuationDb: 6,
      snrDb: 25,
      noiseEnabled: true,
      seed: 77,
      samplingRate: 20000,
      duration: 0.08,
    });
    expect(amEnd.reconstructionCorrelation).toBeGreaterThan(0.95);

    const fmEnd = runEndToEndSimulation({
      waveform: 'sinusoid',
      messageAmplitude: 1.0,
      messageFrequency: 100,
      modulationType: 'fm',
      carrierAmplitude: 1.0,
      carrierFrequency: 1500,
      amModulationIndex: 0.8,
      fmFrequencyDeviationHz: 300,
      attenuationDb: 6,
      snrDb: 25,
      noiseEnabled: true,
      seed: 77,
      samplingRate: 20000,
      duration: 0.08,
    });
    expect(fmEnd.reconstructionCorrelation).toBeGreaterThan(0.96);

    const pmEnd = runEndToEndSimulation({
      waveform: 'sinusoid',
      messageAmplitude: 1.0,
      messageFrequency: 100,
      modulationType: 'pm',
      carrierAmplitude: 1.0,
      carrierFrequency: 1500,
      amModulationIndex: 0.8,
      fmFrequencyDeviationHz: 300,
      pmPhaseDeviationRad: 2.0,
      attenuationDb: 6,
      snrDb: 25,
      noiseEnabled: true,
      seed: 77,
      samplingRate: 20000,
      duration: 0.08,
    });
    expect(pmEnd.reconstructionCorrelation).toBeGreaterThan(0.96);
  });

  it('computes PM phase deviation, equivalent frequency deviation, Bessel sidebands, and PM demodulation', () => {
    const pm = runSingleTonePmSimulation({
      carrierAmplitude: 1.0,
      carrierFrequency: 1500,
      messageFrequency: 100,
      phaseDeviationRad: 2.4,
      samplingRate: 20000,
      duration: 0.1,
    });
    expect(pm.theoretical.phaseDeviationRad).toBeCloseTo(2.4, 5);
    expect(pm.theoretical.equivalentFreqDeviationHz).toBeCloseTo(240, 5);
    expect(pm.theoretical.carsonBandwidthHz).toBeCloseTo(680, 5);
    expect(pm.measured.peakPhaseDeviationRad).toBeCloseTo(2.4, 1);
    expect(pm.measured.envelopeRippleVpp).toBeLessThan(0.05);
    expect(pm.measured.reconstructionCorrelation).toBeGreaterThan(0.99);
    // Carrier line near J_0(2.4) ~ 0.0025
    expect(getSpectrumMagnitudeNear(pm.modulatedSpectrum, 1500)).toBeCloseTo(
      Math.abs(besselJ(0, 2.4)),
      2
    );
  });

  // 19. Invalid settings and undersampling
  it('detects undersampling aliasing warnings and rejects invalid parameters', () => {
    const issues = validateSamplingParameters({
      signalFreqHz: 1200,
      samplingRateHz: 2000, // Nyquist = 1000 Hz -> aliasing
      durationSec: 0.1,
    });
    expect(issues.some((i) => i.code === 'NYQUIST_ALIASING' && i.severity === 'warning')).toBe(
      true
    );

    expect(() => validateSamplingAndDuration(0, 0.1)).toThrow();
    expect(() => validateSamplingAndDuration(2000, -1)).toThrow();
  });
});
