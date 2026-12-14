import { describe, expect, it } from 'vitest';
import {
  runDemodulationComparison,
  runEndToEndSimulation,
  runGenerationComparison,
  runModulationComparison,
} from '../channel/endToEnd';
import {
  AUDIO_BASEBAND_RATE_HZ,
  runAudioCommunicationPipeline,
  type DecodedAudioClip,
} from '../media/audioPipeline';
import { runSingleToneAmSimulation } from '../modulation/am';
import {
  MODULATION_ORDER,
  getDefaultDemodulator,
  getGenerationMethodsForMod,
  validateModDemodCompatibility,
} from '../modulation/registry';

describe('Interactive Modulation & Demodulation Selection, VSB, Multi-Topologies, and Comparison Labs', () => {
  const baseParams = {
    waveform: 'sinusoid' as const,
    messageAmplitude: 1.0,
    messageFrequency: 100,
    carrierAmplitude: 1.0,
    carrierFrequency: 1800,
    amModulationIndex: 0.75,
    vsbVestigeRatio: 0.35,
    fmFrequencyDeviationHz: 400,
    pmPhaseDeviationRad: 1.8,
    attenuationDb: 3,
    snrDb: 28,
    noiseEnabled: false,
    seed: 42,
    samplingRate: 24000,
    duration: 0.08,
  };

  it('Modulates and demodulates all 7 analog schemes cleanly using their default demodulators', () => {
    for (const modulationType of MODULATION_ORDER) {
      const res = runEndToEndSimulation({
        ...baseParams,
        modulationType,
        demodulatorType: getDefaultDemodulator(modulationType),
      });
      expect(res.compatibility.compatible).toBe(true);
      expect(res.reconstructionCorrelation).toBeGreaterThan(0.96);
      expect(res.reconstructionRmse).toBeLessThan(0.2);
    }
  });

  it('VSB exhibits asymmetric vestige spectrum and recovers triangular multi-harmonic waves cleanly', () => {
    const vsbTri = runEndToEndSimulation({
      ...baseParams,
      waveform: 'triangular',
      modulationType: 'am_vsb',
      demodulatorType: 'coherent_product',
      vsbVestigeRatio: 0.45,
    });
    expect(vsbTri.reconstructionCorrelation).toBeGreaterThan(0.95);
    expect(vsbTri.bandwidthEstimateHz).toBeCloseTo((1 + 0.45) * 300, 1);

    const vsbTone = runSingleToneAmSimulation({
      mode: 'vsb',
      carrierAmplitude: 1.0,
      carrierFrequency: 1800,
      messageFrequency: 100,
      modulationIndex: 0.8,
      samplingRate: 24000,
      duration: 0.08,
      vsbVestigeRatio: 0.3,
    });
    expect(vsbTone.measured.reconstructionCorrelation).toBeGreaterThan(0.98);
    expect(vsbTone.measured.usbBinMagnitude).toBeGreaterThan(0.3);
    expect(vsbTone.measured.carrierBinMagnitude).toBeLessThan(0.02);
  });

  it('Shows envelope distortion on overmodulated AM (mu=1.8) while Coherent Product recovers cleanly', () => {
    const envOver = runEndToEndSimulation({
      ...baseParams,
      modulationType: 'am_conventional',
      demodulatorType: 'envelope_analytic',
      amModulationIndex: 1.8,
    });
    const cohOver = runEndToEndSimulation({
      ...baseParams,
      modulationType: 'am_conventional',
      demodulatorType: 'coherent_product',
      amModulationIndex: 1.8,
    });
    expect(envOver.compatibility.severity).toBe('warning');
    expect(envOver.reconstructionCorrelation).toBeLessThan(0.95);
    expect(envOver.reconstructionRmse).toBeGreaterThan(0.2);
    expect(cohOver.reconstructionCorrelation).toBeGreaterThan(0.99);
    expect(cohOver.reconstructionRmse).toBeLessThan(0.05);
  });

  it('DSB-SC Costas loop pulls in phase offset while fixed coherent LO suffers cos(delta_theta) drop', () => {
    const costasLocked = runEndToEndSimulation({
      ...baseParams,
      modulationType: 'am_dsb_sc',
      demodulatorType: 'costas_coherent',
      phaseErrorDeg: 30,
      pllLoopBwHz: 220,
      duration: 0.12,
    });
    const cohQuarterNull = runEndToEndSimulation({
      ...baseParams,
      modulationType: 'am_dsb_sc',
      demodulatorType: 'coherent_product',
      phaseErrorDeg: 85,
    });
    expect(costasLocked.reconstructionCorrelation).toBeGreaterThan(0.95);
    expect(cohQuarterNull.reconstructionCorrelation).toBeGreaterThan(0.8);
    expect(cohQuarterNull.reconstructionRmse).toBeGreaterThan(0.5);
  });

  it('Hartley I/Q phasing recovers SSB-USB/LSB cleanly and rejects opposite-sideband noise', () => {
    const usbPhasing = runEndToEndSimulation({
      ...baseParams,
      modulationType: 'am_ssb_usb',
      demodulatorType: 'coherent_phasing',
      noiseEnabled: true,
      snrDb: 12,
    });
    const lsbPhasing = runEndToEndSimulation({
      ...baseParams,
      modulationType: 'am_ssb_lsb',
      demodulatorType: 'coherent_phasing',
      noiseEnabled: false,
    });
    expect(usbPhasing.reconstructionCorrelation).toBeGreaterThan(0.92);
    expect(lsbPhasing.reconstructionCorrelation).toBeGreaterThan(0.99);
  });

  it('Demodulates FM via Analytic dφ/dt, Quadrature Coincidence, and 2nd-Order PLL and PM via Phase & Integrator', () => {
    const fmAnalytic = runEndToEndSimulation({
      ...baseParams,
      modulationType: 'fm',
      demodulatorType: 'fm_analytic_diff',
    });
    const fmQuad = runEndToEndSimulation({
      ...baseParams,
      modulationType: 'fm',
      demodulatorType: 'fm_quadrature',
    });
    const fmPll = runEndToEndSimulation({
      ...baseParams,
      modulationType: 'fm',
      demodulatorType: 'fm_pll',
      pllLoopBwHz: 320,
    });
    expect(fmAnalytic.reconstructionCorrelation).toBeGreaterThan(0.98);
    expect(fmQuad.reconstructionCorrelation).toBeGreaterThan(0.97);
    expect(fmPll.reconstructionCorrelation).toBeGreaterThan(0.96);

    const pmDirect = runEndToEndSimulation({
      ...baseParams,
      waveform: 'triangular',
      modulationType: 'pm',
      demodulatorType: 'pm_coherent_phase',
    });
    const pmInteg = runEndToEndSimulation({
      ...baseParams,
      waveform: 'triangular',
      modulationType: 'pm',
      demodulatorType: 'pm_limiter_integrator',
    });
    expect(pmDirect.reconstructionCorrelation).toBeGreaterThan(0.96);
    expect(pmInteg.reconstructionCorrelation).toBeGreaterThan(0.94);
  });

  it('Rejects incompatible modulation-demodulation combinations without silent substitution', () => {
    const badPairs: Array<[Parameters<typeof validateModDemodCompatibility>[0], Parameters<typeof validateModDemodCompatibility>[1]]> = [
      ['am_dsb_sc', 'envelope_analytic'],
      ['fm', 'envelope_diode_rc'],
      ['fm', 'coherent_product'],
      ['pm', 'fm_analytic_diff'],
      ['am_ssb_usb', 'costas_coherent'],
      ['am_conventional', 'coherent_phasing'],
      ['am_dsb_sc', 'pm_coherent_phase'],
    ];
    for (const [mod, demod] of badPairs) {
      const check = validateModDemodCompatibility(mod, demod);
      expect(check.compatible).toBe(false);
      expect(check.severity).toBe('error');
      expect(check.reason.length).toBeGreaterThan(20);
      expect(() =>
        runEndToEndSimulation({
          ...baseParams,
          modulationType: mod,
          demodulatorType: demod,
        })
      ).toThrow();
    }
  });

  it('Compares modulation schemes on identical input and compares demodulators on identical received r(t)', () => {
    const modCmp = runModulationComparison({
      ...baseParams,
      schemes: ['am_conventional', 'am_dsb_sc', 'am_ssb_usb', 'am_vsb', 'fm'],
      noiseEnabled: true,
      snrDb: 16,
    });
    expect(modCmp.entries.length).toBe(5);
    const ssbEntry = modCmp.entries.find((e) => e.modulationType === 'am_ssb_usb')!;
    const vsbEntry = modCmp.entries.find((e) => e.modulationType === 'am_vsb')!;
    const amEntry = modCmp.entries.find((e) => e.modulationType === 'am_conventional')!;
    const fmEntry = modCmp.entries.find((e) => e.modulationType === 'fm')!;
    expect(ssbEntry.result.bandwidthEstimateHz).toBeLessThan(vsbEntry.result.bandwidthEstimateHz);
    expect(vsbEntry.result.bandwidthEstimateHz).toBeLessThan(amEntry.result.bandwidthEstimateHz);
    expect(amEntry.result.bandwidthEstimateHz).toBeLessThan(fmEntry.result.bandwidthEstimateHz);
    expect(amEntry.result.powerEfficiencyPercent).toBeLessThan(40);
    expect(ssbEntry.result.carrierPowerW).toBe(0);

    const demodCmp = runDemodulationComparison({
      ...baseParams,
      modulationType: 'fm',
      demodulators: ['fm_analytic_diff', 'fm_quadrature', 'fm_pll'],
      noiseEnabled: true,
      snrDb: 18,
    });
    expect(demodCmp.entries.length).toBe(3);
    expect(demodCmp.received.samples.length).toBe(Math.round(baseParams.samplingRate * baseParams.duration));
    for (const entry of demodCmp.entries) {
      expect(entry.compatibility.compatible).toBe(true);
      expect(entry.correlation).toBeGreaterThan(0.9);
      expect(entry.mse).toBeLessThan(0.15);
    }
  });

  it('Executes real AM, DSB-SC, SSB, FM, and PM hardware generation topologies and compares them accurately', () => {
    // Conventional AM: Square-law & Switching
    for (const gen of ['direct_product', 'square_law', 'switching'] as const) {
      const amSim = runSingleToneAmSimulation({
        mode: 'conventional',
        carrierAmplitude: 1.0,
        carrierFrequency: 1800,
        messageFrequency: 100,
        modulationIndex: 0.65,
        samplingRate: 24000,
        duration: 0.08,
        generationMethod: gen,
      });
      expect(amSim.measured.reconstructionCorrelation).toBeGreaterThan(0.98);
      expect(amSim.measured.carrierBinMagnitude).toBeGreaterThan(0.85);
    }

    // DSB-SC: Dual-AM Balanced & Ring Modulator (carrier heavily suppressed)
    for (const gen of ['balanced_multiplier', 'dual_am_balanced', 'ring_modulator'] as const) {
      const dsbSim = runSingleToneAmSimulation({
        mode: 'dsb_sc',
        carrierAmplitude: 1.0,
        carrierFrequency: 1800,
        messageFrequency: 100,
        modulationIndex: 0.8,
        samplingRate: 24000,
        duration: 0.08,
        generationMethod: gen,
      });
      expect(dsbSim.measured.reconstructionCorrelation).toBeGreaterThan(0.98);
      expect(dsbSim.measured.carrierBinMagnitude).toBeLessThan(0.02);
    }

    // SSB-USB: Hartley Phasing, Frequency Filter, Weaver's Third Method (LSB suppressed)
    for (const gen of ['phasing_hartley', 'frequency_filter', 'weaver_third'] as const) {
      const ssbSim = runSingleToneAmSimulation({
        mode: 'ssb_usb',
        carrierAmplitude: 1.0,
        carrierFrequency: 1800,
        messageFrequency: 120,
        modulationIndex: 0.8,
        samplingRate: 24000,
        duration: 0.08,
        generationMethod: gen,
      });
      expect(ssbSim.measured.reconstructionCorrelation).toBeGreaterThan(0.98);
      expect(ssbSim.measured.usbBinMagnitude).toBeGreaterThan(0.5);
      expect(ssbSim.measured.lsbBinMagnitude).toBeLessThan(0.05);
    }

    // FM: Indirect Armstrong x12 closely matches Direct VCO; small multiplier N=2 shows arctan nonlinearity
    const fmDirect = runEndToEndSimulation({
      ...baseParams,
      modulationType: 'fm',
      generationMethod: 'direct_vco',
      fmFrequencyDeviationHz: 400,
    });
    const fmArm12 = runEndToEndSimulation({
      ...baseParams,
      modulationType: 'fm',
      generationMethod: 'indirect_armstrong',
      armstrongMultiplierN: 12,
      fmFrequencyDeviationHz: 400,
    });
    const fmArm2 = runEndToEndSimulation({
      ...baseParams,
      modulationType: 'fm',
      generationMethod: 'indirect_armstrong',
      armstrongMultiplierN: 2,
      fmFrequencyDeviationHz: 400,
    });
    expect(fmDirect.reconstructionCorrelation).toBeGreaterThan(0.99);
    expect(fmArm12.reconstructionCorrelation).toBeGreaterThan(0.98);
    expect(fmArm2.reconstructionRmse).toBeGreaterThan(fmArm12.reconstructionRmse);

    // PM: Indirect NBPM x12 recovers cleanly
    const pmArm12 = runEndToEndSimulation({
      ...baseParams,
      modulationType: 'pm',
      generationMethod: 'indirect_armstrong_pm',
      armstrongMultiplierN: 12,
      pmPhaseDeviationRad: 2.0,
    });
    expect(pmArm12.reconstructionCorrelation).toBeGreaterThan(0.98);

    // Generation comparison engine across AM, SSB, FM
    for (const mod of ['am_conventional', 'am_ssb_usb', 'fm'] as const) {
      const report = runGenerationComparison({
        ...baseParams,
        modulationType: mod,
        generationMethods: getGenerationMethodsForMod(mod).map((g) => g.id),
        armstrongMultiplierN: 10,
      });
      expect(report.entries.length).toBeGreaterThanOrEqual(2);
      for (const e of report.entries) {
        expect(e.result.reconstructionCorrelation).toBeGreaterThan(0.97);
      }
    }
  });

  it('Executes real audio pipeline through user-selected VSB+Coherent and FM+PLL chains', async () => {
    const dur = 0.4;
    const n8 = Math.round(AUDIO_BASEBAND_RATE_HZ * dur);
    const baseband = new Float32Array(n8);
    for (let i = 0; i < n8; i++) {
      const t = i / AUDIO_BASEBAND_RATE_HZ;
      baseband[i] = 0.65 * Math.sin(2 * Math.PI * 500 * t) + 0.25 * Math.sin(2 * Math.PI * 1200 * t);
    }
    const clip: DecodedAudioClip = {
      fileName: 'speech_band.wav',
      fileSizeBytes: n8 * 2,
      mimeType: 'audio/wav',
      originalSampleRate: AUDIO_BASEBAND_RATE_HZ,
      originalChannels: 1,
      durationSec: dur,
      rawMonoSamples: baseband,
      basebandSamples: baseband,
      basebandRateHz: AUDIO_BASEBAND_RATE_HZ,
      peakAmplitude: 0.9,
      rmsAmplitude: 0.49,
      isSilent: false,
    };

    const vsbAudio = await runAudioCommunicationPipeline(clip, {
      modulationType: 'am_vsb',
      demodulatorType: 'coherent_product',
      carrierAmplitude: 1.0,
      amModulationIndex: 0.85,
      vsbVestigeRatio: 0.35,
      fmFrequencyDeviationHz: 2500,
      pmPhaseDeviationRad: 1.5,
      attenuationDb: 4,
      snrDb: 26,
      noiseEnabled: true,
      agcEnabled: true,
      seed: 42,
    });
    expect(vsbAudio.metrics.normalizedCorrelation).toBeGreaterThan(0.95);

    const fmPllAudio = await runAudioCommunicationPipeline(clip, {
      modulationType: 'fm',
      demodulatorType: 'fm_pll',
      carrierAmplitude: 1.0,
      amModulationIndex: 0.8,
      fmFrequencyDeviationHz: 2400,
      pmPhaseDeviationRad: 1.5,
      attenuationDb: 4,
      snrDb: 26,
      noiseEnabled: true,
      agcEnabled: true,
      seed: 42,
      pllLoopBwHz: 3200,
    });
    expect(fmPllAudio.metrics.normalizedCorrelation).toBeGreaterThan(0.9);
  });
});
