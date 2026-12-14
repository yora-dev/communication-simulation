import { describe, expect, it } from 'vitest';
import { runEndToEndSimulation } from '../channel/endToEnd';
import { runPulseModulation } from '../digital/pulseModulation';
import { runDeltaModulation, runSamplingSimulation } from '../digital/samplingCoding';
import { analyzeReceiverNoisePerformance } from '../receiver/chapter4';
import { runSuperheterodyneSimulation } from '../receiver/superhet';
import type { SystemModulationType, WaveformKind } from '../types/signal';

const ALL_WAVEFORMS: WaveformKind[] = [
  'sinusoid',
  'cosine',
  'square',
  'sawtooth',
  'triangular',
  'rectangular_pulse',
];

describe('Arbitrary Modulating Signal Selection Across All Modulators', () => {
  it('Modulates and recovers all 6 WaveformKind shapes across AM, DSB-SC, SSB, FM, and PM', () => {
    const schemes: SystemModulationType[] = [
      'am_conventional',
      'am_dsb_sc',
      'am_ssb_usb',
      'fm',
      'pm',
    ];

    for (const waveform of ALL_WAVEFORMS) {
      for (const modulationType of schemes) {
        const res = runEndToEndSimulation({
          waveform,
          dutyCycle: 0.3,
          messageAmplitude: 1.0,
          messageFrequency: 80,
          modulationType,
          carrierAmplitude: 1.0,
          carrierFrequency: 2400,
          amModulationIndex: 0.75,
          fmFrequencyDeviationHz: 400,
          pmPhaseDeviationRad: 1.1, // 2 * 1.1 = 2.2 rad < pi so discontinuous square/sawtooth unwrap cleanly
          attenuationDb: 2,
          snrDb: 30,
          noiseEnabled: false,
          seed: 42,
          samplingRate: 24000,
          duration: 0.08,
        });

        expect(res.compatibility.compatible).toBe(true);
        // Smooth waves recover ~0.99; sharp-edge waveforms pass 3*f_m LPF with >0.85 correlation
        const minCorr =
          waveform === 'sinusoid' || waveform === 'cosine' || waveform === 'triangular'
            ? 0.96
            : 0.84;
        expect(res.reconstructionCorrelation).toBeGreaterThan(minCorr);
      }
    }
  });

  it('Pulse modulation (PAM, PWM, PPM) supports all 6 waveforms and preserves pulse DC in PWM recovery', () => {
    for (const waveform of ALL_WAVEFORMS) {
      const res = runPulseModulation({
        waveform,
        dutyCycle: 0.25,
        messageFreqHz: 50,
        messageAmplitude: 1.0,
        pulseRateHz: 800,
        pulseAmplitude: 2.0,
        baseDutyCycle: 0.35,
        modulationDepth: 0.75,
        pamMode: 'natural',
        durationSec: 0.06,
      });

      expect(res.pamSignal.samples.length).toBeGreaterThan(100);
      expect(res.pwmSignal.samples.length).toBe(res.pamSignal.samples.length);
      expect(res.ppmSignal.samples.length).toBe(res.pamSignal.samples.length);

      if (waveform === 'sinusoid' || waveform === 'cosine' || waveform === 'triangular') {
        expect(res.pwmRecoveryCorrelation).toBeGreaterThan(0.92);
      } else {
        expect(res.pwmRecoveryCorrelation).toBeGreaterThan(0.75);
      }
    }

    // Rectangular pulse with 25% duty cycle has bipolar values +1 (25%) and -1 (75%), mean = -0.5 V
    const rectPwm = runPulseModulation({
      waveform: 'rectangular_pulse',
      dutyCycle: 0.25,
      messageFreqHz: 50,
      messageAmplitude: 1.0,
      pulseRateHz: 1000,
      pulseAmplitude: 2.0,
      baseDutyCycle: 0.4,
      modulationDepth: 0.7,
      pamMode: 'flat_top',
      durationSec: 0.08,
    });
    const rec = rectPwm.pwmDemodulated.samples;
    const interior = rec.slice(Math.floor(rec.length * 0.15), Math.floor(rec.length * 0.85));
    const recMean = interior.reduce((a, b) => a + b, 0) / interior.length;
    expect(recMean).toBeLessThan(-0.2);
  });

  it('Chapter 4 receiver noise analysis supports arbitrary modulating waveforms', () => {
    for (const waveform of ['triangular', 'square', 'rectangular_pulse'] as const) {
      const res = analyzeReceiverNoisePerformance({
        modulationType: 'fm',
        waveform,
        dutyCycle: 0.3,
        messageAmplitude: 1.0,
        messageFrequency: 100,
        carrierAmplitude: 1.0,
        carrierFrequency: 2000,
        amModulationIndex: 0.8,
        fmFrequencyDeviationHz: 400,
        pmPhaseDeviationRad: 1.1,
        channelSnrDb: 18,
        attenuationDb: 3,
        seed: 42,
        samplingRate: 20000,
        duration: 0.08,
      });

      expect(Number.isFinite(res.preDetectionMeasuredSnrDb)).toBe(true);
      expect(Number.isFinite(res.postDetectionMeasuredSnrDb)).toBe(true);
      expect(res.postDetectionMeasuredSnrDb).toBeGreaterThan(10);
      expect(res.theoreticalEquationNote).toContain('single-tone theory reference');
    }
  });

  it('Superheterodyne receiver modulates and recovers non-sinusoidal desired station signals', () => {
    const res = runSuperheterodyneSimulation({
      mode: 'am',
      desiredWaveform: 'triangular',
      desiredStationFreqHz: 5000,
      desiredMessageFreqHz: 120,
      adjacentStationFreqHz: 6400,
      adjacentMessageFreqHz: 210,
      adjacentAmplitude: 0.8,
      imageAmplitude: 1.0,
      imageMessageFreqHz: 320,
      receiverTuneFreqHz: 5000,
      ifFrequencyHz: 2000,
      rfPreselectorBwHz: 1200,
      ifFilterBwHz: 900,
      amModIndex: 0.75,
      fmDeviationHz: 350,
      channelSnrDb: 26,
      noiseEnabled: true,
      agcEnabled: true,
      attenuationDb: 4,
      seed: 42,
    });

    expect(res.reconstructionCorrelation).toBeGreaterThan(0.92);
    expect(res.imageRejectionRatioDb).toBeGreaterThan(15);
  });

  it('Sampling/PCM and Delta Modulation evaluate all 6 WaveformKind shapes cleanly', () => {
    for (const waveform of ALL_WAVEFORMS) {
      const samp = runSamplingSimulation({
        waveform,
        amplitude: 1.0,
        frequencyHz: 100,
        secondToneHz: 220,
        dutyCycle: 0.35,
        samplingRateHz: 1200,
        durationSec: 0.04,
      });
      expect(samp.isAliased).toBe(false);
      expect(samp.continuousRef.samples.length).toBeGreaterThan(50);

      const dm = runDeltaModulation({
        waveform,
        dutyCycle: 0.35,
        amplitude: 1.0,
        frequencyHz: 100,
        samplingRateHz: 3000,
        durationSec: 0.04,
        stepSizeDelta: 0.35,
      });
      expect(dm.bitStream.length).toBe(120);
      expect(Number.isFinite(dm.filteredSqnrDb)).toBe(true);
    }
  });
});
