import { describe, expect, it } from 'vitest';
import { analyzeFmPreDeEmphasis } from '../receiver/chapter4';

function bandMeanPowerDb(
  frequencies: number[],
  magnitudes: number[],
  fMin: number,
  fMax: number
): number {
  let sum = 0;
  let count = 0;
  for (let i = 0; i < frequencies.length; i++) {
    const f = frequencies[i];
    if (f >= fMin && f <= fMax) {
      sum += magnitudes[i] * magnitudes[i];
      count++;
    }
  }
  return 10 * Math.log10(Math.max(1e-18, sum / Math.max(1, count)));
}

function pearsonCorrelation(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  const start = Math.floor(n * 0.1);
  const end = Math.ceil(n * 0.9);
  let meanA = 0;
  let meanB = 0;
  const count = end - start;
  for (let i = start; i < end; i++) {
    meanA += a[i];
    meanB += b[i];
  }
  meanA /= count;
  meanB /= count;

  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = start; i < end; i++) {
    const da = a[i] - meanA;
    const db = b[i] - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  return num / Math.sqrt(Math.max(1e-18, denA * denB));
}

describe('FM Pre-Emphasis & De-Emphasis Theory Verification', () => {
  it('verifies |H_pre(fm)| = sqrt(1 + (fm/f1)^2) gain and distortion-free H_pre * H_de = 1 recovery', () => {
    const fm = 800;
    const f1 = 250;
    const res = analyzeFmPreDeEmphasis({
      messageFrequencyHz: fm,
      cornerFrequencyHz: f1,
      messageBandwidthHz: 1200,
      carrierFrequencyHz: 6000,
      frequencyDeviationHz: 1400,
      channelSnrDb: 40,
      seed: 42,
    });

    const expectedGain = Math.sqrt(1 + (fm / f1) ** 2);
    expect(res.preEmphasisPeakGain).toBeCloseTo(expectedGain, 2);
    expect(res.outputSnrWithDb).toBeGreaterThan(55);
    expect(res.thresholdWarning).toBeNull();

    const corrNo = pearsonCorrelation(res.message.samples, res.recoveredWithoutDeemphasis.samples);
    const corrWith = pearsonCorrelation(res.message.samples, res.recoveredWithDeemphasis.samples);
    expect(corrNo).toBeGreaterThan(0.999);
    expect(corrWith).toBeGreaterThan(0.999);
  });

  it('matches textbook I_de = (W/f1)^3 / [3*(W/f1 - atan(W/f1))] at Chapter 4 UI default settings', () => {
    const res = analyzeFmPreDeEmphasis({
      messageFrequencyHz: 800,
      cornerFrequencyHz: 250,
      messageBandwidthHz: Math.max(1200, 800 * 1.4),
      carrierFrequencyHz: 6000,
      frequencyDeviationHz: 1400,
      channelSnrDb: 14,
      seed: 42,
    });

    const x = 1200 / 250;
    const expectedTheoDb = 10 * Math.log10((x ** 3) / (3 * (x - Math.atan(x))));

    expect(res.theoreticalImprovementDb).toBeCloseTo(expectedTheoDb, 3);
    expect(res.thresholdWarning).toBeNull();
    expect(res.ifSnrPreDb).toBeGreaterThan(14);
    expect(res.outputSnrWithDb).toBeGreaterThan(res.outputSnrWithoutDb);
    expect(Math.abs(res.measuredImprovementDb - res.theoreticalImprovementDb)).toBeLessThan(1.5);
  });

  it('scales monotonically with W/f1 across breakpoint settings and extreme slider deviation', () => {
    const weak = analyzeFmPreDeEmphasis({
      messageFrequencyHz: 800,
      cornerFrequencyHz: 600,
      messageBandwidthHz: 1200,
      carrierFrequencyHz: 6000,
      frequencyDeviationHz: 1400,
      channelSnrDb: 20,
      seed: 42,
    });

    const medium = analyzeFmPreDeEmphasis({
      messageFrequencyHz: 800,
      cornerFrequencyHz: 250,
      messageBandwidthHz: 1200,
      carrierFrequencyHz: 6000,
      frequencyDeviationHz: 1400,
      channelSnrDb: 20,
      seed: 42,
    });

    const strong = analyzeFmPreDeEmphasis({
      messageFrequencyHz: 1200,
      cornerFrequencyHz: 150,
      messageBandwidthHz: Math.max(1200, 1200 * 1.4),
      carrierFrequencyHz: 6000,
      frequencyDeviationHz: 1400,
      channelSnrDb: 20,
      seed: 42,
    });

    const extreme = analyzeFmPreDeEmphasis({
      messageFrequencyHz: 1200,
      cornerFrequencyHz: 80,
      messageBandwidthHz: Math.max(1200, 1200 * 1.4),
      carrierFrequencyHz: 6000,
      frequencyDeviationHz: 2400,
      channelSnrDb: 20,
      seed: 42,
    });

    expect(strong.theoreticalImprovementDb).toBeGreaterThan(medium.theoreticalImprovementDb);
    expect(medium.theoreticalImprovementDb).toBeGreaterThan(weak.theoreticalImprovementDb);

    expect(strong.measuredImprovementDb).toBeGreaterThan(medium.measuredImprovementDb);
    expect(medium.measuredImprovementDb).toBeGreaterThan(weak.measuredImprovementDb);

    expect(Math.abs(weak.measuredImprovementDb - weak.theoreticalImprovementDb)).toBeLessThan(1.8);
    expect(Math.abs(medium.measuredImprovementDb - medium.theoreticalImprovementDb)).toBeLessThan(1.5);
    expect(Math.abs(strong.measuredImprovementDb - strong.theoreticalImprovementDb)).toBeLessThan(1.5);
    expect(Math.abs(extreme.measuredImprovementDb - extreme.theoreticalImprovementDb)).toBeLessThan(1.5);
    expect(extreme.effectiveCarrierHz).toBeGreaterThan(40000);
    expect(extreme.effectiveSamplingRateHz).toBeGreaterThan(150000);
  });

  it('produces f^2 rising output noise PSD without de-emphasis and flattens/attenuates high-frequency noise with de-emphasis', () => {
    const res = analyzeFmPreDeEmphasis({
      messageFrequencyHz: 800,
      cornerFrequencyHz: 250,
      messageBandwidthHz: 1200,
      carrierFrequencyHz: 6000,
      frequencyDeviationHz: 1400,
      channelSnrDb: 20,
      seed: 42,
    });

    const noDeLowDb = bandMeanPowerDb(
      res.noiseSpectrumWithout.frequencies,
      res.noiseSpectrumWithout.magnitudes,
      180,
      480
    );
    const noDeHighDb = bandMeanPowerDb(
      res.noiseSpectrumWithout.frequencies,
      res.noiseSpectrumWithout.magnitudes,
      780,
      1140
    );
    const withDeHighDb = bandMeanPowerDb(
      res.noiseSpectrumWith.frequencies,
      res.noiseSpectrumWith.magnitudes,
      780,
      1140
    );

    // Without de-emphasis, parabolic f^2 noise makes upper band strictly noisier than lower band
    expect(noDeHighDb - noDeLowDb).toBeGreaterThan(3);
    // With de-emphasis above f1=250 Hz, upper-band noise PSD drops sharply
    expect(noDeHighDb - withDeHighDb).toBeGreaterThan(8);
  });

  it('flags FM threshold click degradation when IF SNR drops below ~11 dB', () => {
    const lowSnr = analyzeFmPreDeEmphasis({
      messageFrequencyHz: 800,
      cornerFrequencyHz: 250,
      messageBandwidthHz: 1200,
      carrierFrequencyHz: 6000,
      frequencyDeviationHz: 1400,
      channelSnrDb: 6,
      seed: 42,
    });

    expect(lowSnr.ifSnrPreDb).toBeLessThan(11);
    expect(lowSnr.thresholdWarning).not.toBeNull();
  });
});
