import { describe, expect, it } from 'vitest';
import {
  REAL_WORLD_APPLICATIONS,
  buildAmcMcsTable,
  computeBandwidthPowerTradeoffs,
  computeRxTheoreticalBer,
  recommendSchemeForScenario,
  runAmcSimulation,
  runBerPerformanceLab,
  runDetectionComparison,
  runMatchedFilterVsNn,
  shannonEbN0LimitDb,
  solveRequiredEbN0Db,
} from '../digital/chapter6Reception';

describe('Chapter 6: Digital Reception & Performance', () => {
  describe('Closed-form BER formulas & Shannon limit', () => {
    it('maintains textbook BER ordering at fixed Eb/N0 = 8 dB', () => {
      const ebN0 = 8;
      const bpsk = computeRxTheoreticalBer('bpsk_coh', ebN0);
      const qpsk = computeRxTheoreticalBer('qpsk_coh', ebN0);
      const dpsk = computeRxTheoreticalBer('dpsk', ebN0);
      const baskCoh = computeRxTheoreticalBer('bask_coh', ebN0);
      const bfskCoh = computeRxTheoreticalBer('bfsk_coh', ebN0);
      const bfskNc = computeRxTheoreticalBer('bfsk_noncoh', ebN0);
      const qam16 = computeRxTheoreticalBer('qam16_coh', ebN0);
      const qam64 = computeRxTheoreticalBer('qam64_coh', ebN0);
      const qam256 = computeRxTheoreticalBer('qam256_coh', ebN0);

      expect(bpsk).toBeCloseTo(qpsk, 12);
      expect(baskCoh).toBeCloseTo(bfskCoh, 12);
      expect(bpsk).toBeLessThan(dpsk);
      expect(dpsk).toBeLessThan(bfskCoh);
      expect(bfskCoh).toBeLessThan(bfskNc);
      expect(qpsk).toBeLessThan(qam16);
      expect(qam16).toBeLessThan(qam64);
      expect(qam64).toBeLessThan(qam256);
    });

    it('degrades coherent BER monotonically with carrier phase error', () => {
      const b0 = computeRxTheoreticalBer('bpsk_coh', 8, 0);
      const b30 = computeRxTheoreticalBer('bpsk_coh', 8, 30);
      const b60 = computeRxTheoreticalBer('bpsk_coh', 8, 60);
      expect(b0).toBeLessThan(b30);
      expect(b30).toBeLessThan(b60);
      // 60 deg phase offset cuts amplitude by cos(60)=0.5 (-6 dB)
      expect(b60).toBeCloseTo(computeRxTheoreticalBer('bpsk_coh', 8 + 20 * Math.log10(0.5), 0), 6);
    });

    it('inverts BER accurately via solveRequiredEbN0Db', () => {
      const schemes = ['bpsk_coh', 'qpsk_coh', 'dpsk', 'bfsk_noncoh', 'qam16_coh', 'qam64_coh'] as const;
      for (const s of schemes) {
        const req = solveRequiredEbN0Db(s, 1e-5);
        expect(computeRxTheoreticalBer(s, req)).toBeCloseTo(1e-5, 6);
      }
    });

    it('computes Shannon limit approaching -1.59 dB as spectral efficiency approaches 0', () => {
      expect(shannonEbN0LimitDb(1e-4)).toBeCloseTo(-1.59, 1);
      expect(shannonEbN0LimitDb(1)).toBeCloseTo(0, 5);
      expect(shannonEbN0LimitDb(2)).toBeCloseTo(10 * Math.log10(1.5), 5);
    });
  });

  describe('Topic 1: Coherent vs Non-Coherent Detection', () => {
    it('simulates BASK, BFSK, and BPSK/DBPSK with valid histograms, FA/MD, and BER sweeps', () => {
      for (const scheme of ['bask', 'bfsk', 'bpsk'] as const) {
        const res = runDetectionComparison({
          scheme,
          ebN0Db: 6,
          phaseErrorDeg: 0,
          thresholdOffset: 0,
          burstBits: 1200,
          seed: 42,
        });
        expect(res.coherentHistogram.length).toBeGreaterThan(10);
        expect(res.nonCoherentHistogram.length).toBeGreaterThan(10);
        expect(res.txBitsPreview).toHaveLength(24);
        expect(res.cohRxBitsPreview).toHaveLength(24);
        expect(res.nonCohRxBitsPreview).toHaveLength(24);
        expect(res.sweep.length).toBeGreaterThan(4);
        expect(res.coherentMeasuredBer).toBeLessThan(0.15);
        expect(res.nonCoherentMeasuredBer).toBeLessThan(0.25);
        expect(res.coherentFalseAlarm).toBeGreaterThanOrEqual(0);
        expect(res.coherentMissedDetect).toBeGreaterThanOrEqual(0);
      }
    });

    it('shifts FA vs MD asymmetrically when decision threshold moves off optimal', () => {
      const lowTh = runDetectionComparison({
        scheme: 'bask',
        ebN0Db: 4,
        phaseErrorDeg: 0,
        thresholdOffset: -0.45,
        burstBits: 1600,
        seed: 7,
      });
      const highTh = runDetectionComparison({
        scheme: 'bask',
        ebN0Db: 4,
        phaseErrorDeg: 0,
        thresholdOffset: 0.45,
        burstBits: 1600,
        seed: 7,
      });
      expect(lowTh.coherentFalseAlarm).toBeGreaterThan(highTh.coherentFalseAlarm);
      expect(highTh.coherentMissedDetect).toBeGreaterThan(lowTh.coherentMissedDetect);
    });
  });

  describe('Topic 2: Matched Filter vs Trained Neural-Network Receiver', () => {
    it('trains a linear perceptron to closely match h_MF[n] and agree on unseen AWGN signals', () => {
      const res = runMatchedFilterVsNn({
        signalType: 'bpsk_sine',
        architecture: 'perceptron',
        impairment: 'awgn',
        trainEbN0Db: 4,
        testEbN0Db: 6,
        epochs: 50,
        learningRate: 0.6,
        phaseOffsetDeg: 0,
        seed: 77,
      });
      const firstLoss = res.epochsHistory[0].loss;
      const lastLoss = res.epochsHistory[res.epochsHistory.length - 1].loss;
      expect(lastLoss).toBeLessThan(firstLoss);
      expect(res.weightCosineSimilarity).toBeGreaterThan(0.9);
      expect(res.agreementPct).toBeGreaterThan(95);
      expect(res.txPreview).toHaveLength(24);
      expect(res.mfPreview).toHaveLength(24);
      expect(res.nnPreview).toHaveLength(24);
    });

    it('trains an MLP receiver cleanly under nonlinear clipping, impulsive noise, and phase offset', () => {
      for (const impairment of ['clipping', 'impulsive', 'phase_offset'] as const) {
        const res = runMatchedFilterVsNn({
          signalType: impairment === 'phase_offset' ? 'bfsk_sine' : 'bpsk_sine',
          architecture: 'mlp',
          impairment,
          trainEbN0Db: 5,
          testEbN0Db: 6,
          epochs: 35,
          learningRate: 0.6,
          phaseOffsetDeg: 55,
          seed: 19,
        });
        expect(res.epochsHistory[res.epochsHistory.length - 1].accuracy).toBeGreaterThan(0.75);
        expect(res.nnAccuracy).toBeGreaterThan(0.75);
        expect(res.sweep.length).toBe(7);
      }
    });
  });

  describe('Topic 3: Multi-Scheme BER Performance Lab', () => {
    it('tracks theoretical BER closely and populates ideal grids for QAM up to 256-QAM', () => {
      const qpsk = runBerPerformanceLab({
        focusScheme: 'qpsk_coh',
        comparedSchemes: ['bask_coh', 'bfsk_noncoh', 'bpsk_coh', 'qpsk_coh', 'qam16_coh'],
        ebN0Db: 6,
        burstBits: 2400,
        seed: 101,
      });
      expect(qpsk.series).toHaveLength(5);
      expect(Math.abs(qpsk.focusMeasuredBer - qpsk.focusTheoreticalBer)).toBeLessThan(0.02);
      expect(qpsk.idealConstellation).toHaveLength(4);

      const qam64 = runBerPerformanceLab({
        focusScheme: 'qam64_coh',
        comparedSchemes: ['qam64_coh'],
        ebN0Db: 12,
        burstBits: 1200,
        seed: 55,
      });
      expect(qam64.idealConstellation).toHaveLength(64);

      const qam256 = runBerPerformanceLab({
        focusScheme: 'qam256_coh',
        comparedSchemes: ['qam256_coh'],
        ebN0Db: 16,
        burstBits: 1200,
        seed: 55,
      });
      expect(qam256.idealConstellation).toHaveLength(256);
    });
  });

  describe('Topic 4: Bandwidth-Power Trade-offs', () => {
    it('places every uncoded modulation strictly above the Shannon limit', () => {
      const res = computeBandwidthPowerTradeoffs({
        bitRateMbps: 10,
        targetBer: 1e-5,
        rollOffAlpha: 0.25,
      });
      expect(res.rows.length).toBe(11);
      for (const row of res.rows) {
        expect(row.gapToShannonDb).toBeGreaterThan(0);
        expect(row.bandwidthMhz).toBeGreaterThan(0);
      }
      const bpsk = res.rows.find((r) => r.scheme === 'bpsk_coh')!;
      const qpsk = res.rows.find((r) => r.scheme === 'qpsk_coh')!;
      const qam256 = res.rows.find((r) => r.scheme === 'qam256_coh')!;
      expect(qpsk.bandwidthMhz).toBeCloseTo(bpsk.bandwidthMhz / 2, 5);
      expect(qam256.spectralEfficiencyBpsHz).toBeGreaterThan(qpsk.spectralEfficiencyBpsHz);
      expect(qam256.requiredEbN0Db).toBeGreaterThan(qpsk.requiredEbN0Db);
    });
  });

  describe('Topic 5: Real-World Applications & Recommender', () => {
    it('covers RFID, Bluetooth, Satellite, Cellular, and Wi-Fi plus priority-based recommendations', () => {
      const ids = REAL_WORLD_APPLICATIONS.map((a) => a.id);
      expect(ids).toEqual(expect.arrayContaining(['rfid', 'bluetooth', 'satcom', 'cellular', 'wifi']));

      expect(
        recommendSchemeForScenario({ priority: 'low_cost', availableSnrDb: 18, channelBandwidthMhz: 1 })
          .recommended
      ).toBe('bask_noncoh');
      expect(
        recommendSchemeForScenario({
          priority: 'power_limited',
          availableSnrDb: 5,
          channelBandwidthMhz: 5,
        }).recommended
      ).toBe('bpsk_coh');
      expect(
        recommendSchemeForScenario({
          priority: 'max_throughput',
          availableSnrDb: 30,
          channelBandwidthMhz: 40,
        }).recommended
      ).toBe('qam256_coh');
    });
  });

  describe('Topic 6: Adaptive Modulation and Coding (AMC)', () => {
    it('builds monotonic MCS thresholds and selects higher MCS at higher SNR within Shannon bound', () => {
      const table = buildAmcMcsTable(1e-5);
      expect(table).toHaveLength(9);
      for (let i = 1; i < table.length; i++) {
        expect(table[i].spectralEffBpsHz).toBeGreaterThan(table[i - 1].spectralEffBpsHz);
        expect(table[i].minRequiredSnrDb).toBeGreaterThan(table[i - 1].minRequiredSnrDb);
      }

      const lowSnr = runAmcSimulation({
        meanSnrDb: 4,
        bandwidthMhz: 20,
        targetBer: 1e-5,
        overheadPct: 20,
        hysteresisDb: 1,
        feedbackDelaySlots: 1,
        fixedMcsIndex: 5,
        profile: 'static',
        seed: 42,
      });
      const highSnr = runAmcSimulation({
        meanSnrDb: 26,
        bandwidthMhz: 20,
        targetBer: 1e-5,
        overheadPct: 20,
        hysteresisDb: 1,
        feedbackDelaySlots: 1,
        fixedMcsIndex: 5,
        profile: 'static',
        seed: 42,
      });
      expect(highSnr.activeMcsIndex).toBeGreaterThan(lowSnr.activeMcsIndex);
      expect(highSnr.instantThroughputMbps).toBeLessThan(highSnr.shannonAtCurrentSnrMbps);
    });

    it('reduces MCS switching with higher hysteresis and reflects fading dynamics', () => {
      const noHyst = runAmcSimulation({
        meanSnrDb: 14,
        bandwidthMhz: 20,
        targetBer: 1e-5,
        overheadPct: 20,
        hysteresisDb: 0,
        feedbackDelaySlots: 1,
        fixedMcsIndex: 4,
        profile: 'mobile_fading',
        seed: 2025,
      });
      const withHyst = runAmcSimulation({
        meanSnrDb: 14,
        bandwidthMhz: 20,
        targetBer: 1e-5,
        overheadPct: 20,
        hysteresisDb: 3.0,
        feedbackDelaySlots: 1,
        fixedMcsIndex: 4,
        profile: 'mobile_fading',
        seed: 2025,
      });
      expect(withHyst.mcsSwitchCount).toBeLessThanOrEqual(noHyst.mcsSwitchCount);
      expect(noHyst.slots).toHaveLength(60);
    });
  });
});
