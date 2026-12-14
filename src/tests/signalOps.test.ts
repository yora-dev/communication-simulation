import { describe, expect, it } from 'vitest';
import { computeSingleSidedSpectrum } from '../dsp/fft';
import {
  generateCosine,
  generateMultiTone,
  generateSawtooth,
  generateSinusoid,
  generateSquareWave,
  generateWaveformByKind,
} from '../dsp/generators';
import { getSpectrumMagnitudeNear, measureSignal } from '../dsp/measurements';
import { applySignalTransformations, DEFAULT_SIGNAL_TRANSFORM } from '../dsp/operations';
import type { WaveformKind } from '../types/signal';

describe('Extended Waveforms, Multi-Signal Combinations & Signal Operations', () => {
  it('generates cosine, square, and sawtooth waveforms with exact amplitude and RMS', () => {
    const cos = generateCosine({
      amplitude: 2.0,
      frequency: 100,
      samplingRate: 4000,
      duration: 0.1,
      signalType: 'cosine',
    });
    expect(cos.samples[0]).toBeCloseTo(2.0, 6);
    expect(measureSignal(cos).rms).toBeCloseTo(2.0 / Math.SQRT2, 4);

    const sq = generateSquareWave({
      amplitude: 3.0,
      frequency: 50,
      polarity: 'bipolar',
      samplingRate: 4000,
      duration: 0.1,
    });
    expect(sq.samples[0]).toBeCloseTo(3.0, 6);
    expect(measureSignal(sq).rms).toBeCloseTo(3.0, 4);
    expect(measureSignal(sq).mean).toBeCloseTo(0.0, 4);

    const sqSpec = computeSingleSidedSpectrum(sq);
    // Fundamental harmonic of +/-A square wave is 4A / pi
    expect(getSpectrumMagnitudeNear(sqSpec, 50, 0)).toBeCloseTo((4 * 3.0) / Math.PI, 1);

    const saw = generateSawtooth({
      amplitude: 3.0,
      frequency: 50,
      slope: 'rising',
      samplingRate: 8000,
      duration: 0.1,
    });
    // RMS of zero-mean sawtooth amplitude A is A / sqrt(3)
    expect(measureSignal(saw).rms).toBeCloseTo(3.0 / Math.sqrt(3), 2);
  });

  it('supports all six waveform kinds through generateWaveformByKind', () => {
    const kinds: WaveformKind[] = [
      'sinusoid',
      'cosine',
      'square',
      'sawtooth',
      'triangular',
      'rectangular_pulse',
    ];
    for (const kind of kinds) {
      const sig = generateWaveformByKind({
        waveform: kind,
        amplitude: 1.5,
        frequency: 100,
        samplingRate: 4000,
        duration: 0.05,
      });
      expect(sig.samples.length).toBe(200);
    }
  });

  it('combines mixed waveforms via addition, subtraction, multiplication, and averaging', () => {
    const comps = [
      { id: 'c1', waveform: 'cosine' as const, amplitude: 2.0, frequency: 100, phaseDeg: 0, enabled: true },
      { id: 'c2', waveform: 'cosine' as const, amplitude: 1.0, frequency: 300, phaseDeg: 0, enabled: true },
    ];

    const sumOut = generateMultiTone(comps, 0, 4000, 0.1, 'add');
    expect(sumOut.combined.samples[0]).toBeCloseTo(3.0, 6);

    const subOut = generateMultiTone(comps, 0, 4000, 0.1, 'subtract');
    expect(subOut.combined.samples[0]).toBeCloseTo(1.0, 6);

    const avgOut = generateMultiTone(comps, 0, 4000, 0.1, 'average');
    expect(avgOut.combined.samples[0]).toBeCloseTo(1.5, 6);

    // Product of 2*cos(2pi*100t) * 1*cos(2pi*300t) = cos(2pi*200t) + cos(2pi*400t)
    const mulOut = generateMultiTone(comps, 0, 4000, 0.1, 'multiply');
    const mulSpec = computeSingleSidedSpectrum(mulOut.combined);
    expect(getSpectrumMagnitudeNear(mulSpec, 200, 0)).toBeCloseTo(1.0, 3);
    expect(getSpectrumMagnitudeNear(mulSpec, 400, 0)).toBeCloseTo(1.0, 3);
  });

  it('applies amplitude scaling, inversion, rectification, time shift, time scale, reversal, calculus, and even/odd decomposition', () => {
    const base = generateSinusoid({
      amplitude: 1.0,
      frequency: 100,
      samplingRate: 4000,
      duration: 0.1,
    });

    // Rectification + Scaling
    const rect = applySignalTransformations(base, {
      ...DEFAULT_SIGNAL_TRANSFORM,
      amplitudeScale: 2.0,
      rectification: 'full_wave',
    });
    expect(Math.min(...rect.samples)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...rect.samples)).toBeCloseTo(2.0, 3);

    const half = applySignalTransformations(base, {
      ...DEFAULT_SIGNAL_TRANSFORM,
      rectification: 'half_wave',
    });
    expect(Math.min(...half.samples)).toBeGreaterThanOrEqual(0);
    expect(measureSignal(half).mean).toBeCloseTo(1 / Math.PI, 2);

    // Time shift +2.5 ms on 100 Hz sin -> cos becomes -cos / shifted by quarter cycle
    const shifted = applySignalTransformations(base, {
      ...DEFAULT_SIGNAL_TRANSFORM,
      timeShiftMs: 2.5,
      periodicWrap: true,
    });
    // sin(2pi*100*(0 - 0.0025)) = sin(-pi/2) = -1
    expect(shifted.samples[0]).toBeCloseTo(-1.0, 3);

    // Time scaling 2x doubles frequency from 100 Hz to 200 Hz
    const scaled = applySignalTransformations(base, {
      ...DEFAULT_SIGNAL_TRANSFORM,
      timeScaleFactor: 2.0,
      periodicWrap: true,
    });
    expect(measureSignal(scaled, computeSingleSidedSpectrum(scaled)).dominantFrequencyHz).toBeCloseTo(200, 1);

    // Time reversal mirrors exact array
    const rev = applySignalTransformations(base, {
      ...DEFAULT_SIGNAL_TRANSFORM,
      reverseTime: true,
    });
    expect(rev.samples[0]).toBeCloseTo(base.samples[base.samples.length - 1], 6);

    // Derivative of sin(2*pi*100*t) has amplitude ~ 200*pi
    const deriv = applySignalTransformations(base, {
      ...DEFAULT_SIGNAL_TRANSFORM,
      calculusOp: 'derivative',
    });
    expect(deriv.unit).toBe('V/s');
    expect(deriv.samples[10]).toBeCloseTo(2 * Math.PI * 100 * Math.cos(2 * Math.PI * 100 * base.time[10]), -1);

    // Even + Odd decomposition sums back to asymmetric input identically
    const asym = generateSawtooth({
      amplitude: 1.5,
      frequency: 75,
      dcOffset: 0.4,
      samplingRate: 2000,
      duration: 0.05,
    });
    const even = applySignalTransformations(asym, {
      ...DEFAULT_SIGNAL_TRANSFORM,
      calculusOp: 'even_part',
    });
    const odd = applySignalTransformations(asym, {
      ...DEFAULT_SIGNAL_TRANSFORM,
      calculusOp: 'odd_part',
    });
    for (let i = 0; i < asym.samples.length; i++) {
      expect(even.samples[i] + odd.samples[i]).toBeCloseTo(asym.samples[i], 10);
      expect(even.samples[i]).toBeCloseTo(even.samples[asym.samples.length - 1 - i], 10);
      expect(odd.samples[i]).toBeCloseTo(-odd.samples[asym.samples.length - 1 - i], 10);
    }
  });
});
