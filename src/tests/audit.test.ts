import { describe, expect, it } from 'vitest';
import {
  AUDIO_BASEBAND_RATE_HZ,
  computeAudioComparisonMetrics,
  encodeMonoWavBlob,
  resampleWithAntiAlias,
  runAudioCommunicationPipeline,
  type DecodedAudioClip,
} from '../media/audioPipeline';
import {
  computeFrameQualityMetrics,
  generateSyntheticTestVideoClip,
  runVideoCommunicationPipeline,
} from '../media/videoPipeline';
import { runSingleToneAmSimulation } from '../modulation/am';
import { analyzeFmPreDeEmphasis, computeCascadedNoiseFigure } from '../receiver/chapter4';
import { runSuperheterodyneSimulation } from '../receiver/superhet';

describe('ECEG-3174 Comprehensive Audit Tests (Audio, Video, Superhet, RC Detector, Pre/De-Emphasis, Friis)', () => {
  it('Audio: encodes standard 16-bit PCM WAV headers and anti-aliases out-of-band tones during downsampling', async () => {
    const samples = [0, 0.5, -0.5, 1.0];
    const wav = encodeMonoWavBlob(samples, 8000);
    expect(wav.size).toBe(44 + samples.length * 2);
    const buf = new DataView(await wav.arrayBuffer());
    const riff = String.fromCharCode(buf.getUint8(0), buf.getUint8(1), buf.getUint8(2), buf.getUint8(3));
    expect(riff).toBe('RIFF');
    expect(buf.getUint32(24, true)).toBe(8000);
    expect(buf.getUint16(22, true)).toBe(1);

    // Resample 48 kHz -> 8 kHz: 500 Hz in-band passes, 6000 Hz (> 4 kHz Nyquist) is attenuated
    const fsIn = 48000;
    const nIn = 4800;
    const inBand = new Float32Array(nIn);
    const outBand = new Float32Array(nIn);
    for (let i = 0; i < nIn; i++) {
      const t = i / fsIn;
      inBand[i] = Math.sin(2 * Math.PI * 500 * t);
      outBand[i] = Math.sin(2 * Math.PI * 6000 * t);
    }
    const dsIn = resampleWithAntiAlias(inBand, fsIn, 8000);
    const dsOut = resampleWithAntiAlias(outBand, fsIn, 8000);
    expect(dsIn.length).toBe(800);
    const rms = (arr: Float32Array) =>
      Math.sqrt(arr.reduce((acc, v) => acc + v * v, 0) / arr.length);
    expect(rms(dsIn)).toBeGreaterThan(0.6);
    expect(rms(dsOut)).toBeLessThan(0.08);
  });

  it('Audio: detects lag and gain accurately in comparison metrics and runs real passband AM/FM roundtrips with SNR sensitivity', async () => {
    // Lag & gain alignment test
    const n = 400;
    const orig = new Array<number>(n);
    const rec = new Array<number>(n).fill(0);
    for (let i = 0; i < n; i++) {
      orig[i] = Math.sin((2 * Math.PI * 350 * i) / 8000);
    }
    for (let i = 3; i < n; i++) {
      rec[i] = 0.5 * orig[i - 3];
    }
    const cmp = computeAudioComparisonMetrics(orig, rec, 8000);
    expect(cmp.alignedLagSamples).toBe(3);
    expect(cmp.alignedGain).toBeCloseTo(2.0, 1);
    expect(cmp.normalizedCorrelation).toBeGreaterThan(0.97);

    // Real 0.5 s speech-band audio clip roundtrip
    const dur = 0.5;
    const n8 = Math.round(AUDIO_BASEBAND_RATE_HZ * dur);
    const baseband = new Float32Array(n8);
    for (let i = 0; i < n8; i++) {
      const t = i / AUDIO_BASEBAND_RATE_HZ;
      baseband[i] = 0.6 * Math.sin(2 * Math.PI * 450 * t) + 0.3 * Math.sin(2 * Math.PI * 1100 * t);
    }
    const clip: DecodedAudioClip = {
      fileName: 'tone_test.wav',
      fileSizeBytes: n8 * 2,
      mimeType: 'audio/wav',
      originalSampleRate: AUDIO_BASEBAND_RATE_HZ,
      originalChannels: 1,
      durationSec: dur,
      rawMonoSamples: baseband,
      basebandSamples: baseband,
      basebandRateHz: AUDIO_BASEBAND_RATE_HZ,
      peakAmplitude: 0.9,
      rmsAmplitude: 0.47,
      isSilent: false,
    };

    const amClean = await runAudioCommunicationPipeline(clip, {
      modulationType: 'am_conventional',
      carrierAmplitude: 1.0,
      amModulationIndex: 0.8,
      fmFrequencyDeviationHz: 2500,
      pmPhaseDeviationRad: 1.5,
      attenuationDb: 6,
      snrDb: 28,
      noiseEnabled: true,
      agcEnabled: true,
      seed: 42,
    });
    const amNoisy = await runAudioCommunicationPipeline(clip, {
      modulationType: 'am_conventional',
      carrierAmplitude: 1.0,
      amModulationIndex: 0.8,
      fmFrequencyDeviationHz: 2500,
      pmPhaseDeviationRad: 1.5,
      attenuationDb: 6,
      snrDb: 6,
      noiseEnabled: true,
      agcEnabled: true,
      seed: 42,
    });

    expect(amClean.metrics.normalizedCorrelation).toBeGreaterThan(0.95);
    expect(amClean.metrics.alignedOutputSnrDb!).toBeGreaterThan(amNoisy.metrics.alignedOutputSnrDb! + 8);
    expect(amClean.recoveredWavBlob.size).toBeGreaterThan(44);

    // Silence edge case does not crash or emit NaN
    const silentSamples = new Float32Array(1600);
    const silentClip: DecodedAudioClip = {
      ...clip,
      durationSec: 0.2,
      rawMonoSamples: silentSamples,
      basebandSamples: silentSamples,
      peakAmplitude: 0,
      rmsAmplitude: 0,
      isSilent: true,
    };
    const silentOut = await runAudioCommunicationPipeline(silentClip, {
      modulationType: 'fm',
      carrierAmplitude: 1.0,
      amModulationIndex: 0.8,
      fmFrequencyDeviationHz: 2500,
      pmPhaseDeviationRad: 1.5,
      attenuationDb: 3,
      snrDb: 20,
      noiseEnabled: true,
      agcEnabled: true,
      seed: 1,
    });
    expect(silentOut.recoveredBaseband.samples.every(Number.isFinite)).toBe(true);
  });

  it('Video: performs 8x8 DCT and Pixel-PCM transmission over BPSK/QPSK AWGN with realistic PSNR/SSIM/BER behavior', async () => {
    const clip = generateSyntheticTestVideoClip(64, 48, 6, 1.5);
    expect(clip.frames.length).toBeGreaterThanOrEqual(8);

    // Pixel PCM 8-bit noiseless should be near lossless
    const pcmClean = await runVideoCommunicationPipeline(clip, {
      codec: 'pixel_pcm',
      dctQuality: 60,
      pcmBitDepth: 8,
      modulation: 'bpsk',
      ebN0Db: 14,
      noiseEnabled: false,
      packetLossPercent: 0,
      seed: 7,
    });
    expect(pcmClean.reconstructedFrames.length).toBe(clip.frames.length);
    expect(pcmClean.totalBitErrors).toBe(0);
    expect(pcmClean.averagePsnrDb).toBeGreaterThan(55);
    expect(pcmClean.averageSsim).toBeGreaterThan(0.99);

    // DCT 8x8 clean vs low Eb/N0 + packet drops
    const dctClean = await runVideoCommunicationPipeline(clip, {
      codec: 'dct_8x8',
      dctQuality: 65,
      pcmBitDepth: 4,
      modulation: 'qpsk',
      ebN0Db: 12,
      noiseEnabled: false,
      packetLossPercent: 0,
      seed: 11,
    });
    const dctNoisy = await runVideoCommunicationPipeline(clip, {
      codec: 'dct_8x8',
      dctQuality: 65,
      pcmBitDepth: 4,
      modulation: 'qpsk',
      ebN0Db: 2,
      noiseEnabled: true,
      packetLossPercent: 10,
      seed: 11,
    });
    expect(dctClean.averagePsnrDb).toBeGreaterThan(24);
    expect(dctClean.averageSsim).toBeGreaterThan(0.85);
    expect(dctNoisy.overallBer).toBeGreaterThan(0.01);
    expect(dctNoisy.packetsDropped).toBeGreaterThan(0);
    expect(dctNoisy.averagePsnrDb).toBeLessThan(dctClean.averagePsnrDb);

    // Analytic MSE/PSNR sanity check
    const a = new Uint8ClampedArray(64 * 64 * 4).fill(100);
    const b = new Uint8ClampedArray(64 * 64 * 4).fill(110);
    for (let i = 3; i < a.length; i += 4) {
      a[i] = 255;
      b[i] = 255;
    }
    const qm = computeFrameQualityMetrics(a, b, 64, 64);
    expect(qm.mse).toBeCloseTo(100, 3);
    expect(qm.psnrDb).toBeCloseTo(10 * Math.log10((255 * 255) / 100), 2);
  });

  it('Superheterodyne: rejects image frequency with narrow RF preselector and leaks image when RF filter is wide', () => {
    const narrow = runSuperheterodyneSimulation({
      mode: 'am',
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
      ifFilterBwHz: 700,
      amModIndex: 0.75,
      fmDeviationHz: 350,
      channelSnrDb: 26,
      noiseEnabled: true,
      agcEnabled: true,
      attenuationDb: 4,
      seed: 42,
    });
    expect(narrow.localOscillatorFreqHz).toBe(7000);
    expect(narrow.imageFreqHz).toBe(9000);
    expect(narrow.imageRejectionRatioDb).toBeGreaterThan(25);
    expect(narrow.reconstructionCorrelation).toBeGreaterThan(0.94);

    const wide = runSuperheterodyneSimulation({
      mode: 'am',
      desiredStationFreqHz: 5000,
      desiredMessageFreqHz: 120,
      adjacentStationFreqHz: 6400,
      adjacentMessageFreqHz: 210,
      adjacentAmplitude: 0.8,
      imageAmplitude: 1.0,
      imageMessageFreqHz: 320,
      receiverTuneFreqHz: 5000,
      ifFrequencyHz: 2000,
      rfPreselectorBwHz: 9500, // Wide enough to pass 9000 Hz image!
      ifFilterBwHz: 700,
      amModIndex: 0.75,
      fmDeviationHz: 350,
      channelSnrDb: 26,
      noiseEnabled: true,
      agcEnabled: true,
      attenuationDb: 4,
      seed: 42,
    });
    expect(wide.imageRejectionRatioDb).toBeLessThan(5);
    expect(wide.reconstructionCorrelation).toBeLessThan(narrow.reconstructionCorrelation);
  });

  it('AM Extensions: Diode+RC detector exhibits diagonal clipping at large RC and DSB-SC LO offset degrades coherence', () => {
    const rcGood = runSingleToneAmSimulation({
      mode: 'conventional',
      carrierAmplitude: 1.0,
      carrierFrequency: 1500,
      messageFrequency: 100,
      modulationIndex: 0.7,
      samplingRate: 20000,
      duration: 0.06,
      detectorMode: 'diode_rc',
      rcTimeConstantMs: 1.5,
    });
    const rcClip = runSingleToneAmSimulation({
      mode: 'conventional',
      carrierAmplitude: 1.0,
      carrierFrequency: 1500,
      messageFrequency: 100,
      modulationIndex: 0.7,
      samplingRate: 20000,
      duration: 0.06,
      detectorMode: 'diode_rc',
      rcTimeConstantMs: 18.0, // Far larger than 1/(omega_m*mu) -> diagonal clipping
    });
    expect(rcGood.measured.reconstructionCorrelation).toBeGreaterThan(0.95);
    expect(rcClip.measured.reconstructionCorrelation).toBeLessThan(rcGood.measured.reconstructionCorrelation);

    const dsbLocked = runSingleToneAmSimulation({
      mode: 'dsb_sc',
      carrierAmplitude: 1.0,
      carrierFrequency: 1000,
      messageFrequency: 100,
      modulationIndex: 0.8,
      samplingRate: 20000,
      duration: 0.05,
      freqOffsetHz: 0,
    });
    const dsbDrift = runSingleToneAmSimulation({
      mode: 'dsb_sc',
      carrierAmplitude: 1.0,
      carrierFrequency: 1000,
      messageFrequency: 100,
      modulationIndex: 0.8,
      samplingRate: 20000,
      duration: 0.05,
      freqOffsetHz: 25,
    });
    expect(dsbLocked.measured.reconstructionCorrelation).toBeGreaterThan(0.99);
    expect(dsbDrift.measured.reconstructionCorrelation).toBeLessThan(0.6);
  });

  it('Chapter 4 Extensions: verifies Cascaded Friis Noise Figure and FM Pre/De-Emphasis SNR improvement', () => {
    // Stage 1: G=20 dB (100), NF=1 dB (1.2589)
    // Stage 2: G=10 dB (10), NF=6 dB (3.9811) -> (3.9811-1)/100 = 0.02981
    // Stage 3: G=10 dB (10), NF=10 dB (10) -> (10-1)/1000 = 0.009
    // F_total = 1.258925 + 0.029811 + 0.009 = 1.2977
    const friis = computeCascadedNoiseFigure([
      { name: 'LNA', gainDb: 20, noiseFigureDb: 1 },
      { name: 'Mixer', gainDb: 10, noiseFigureDb: 6 },
      { name: 'IF', gainDb: 10, noiseFigureDb: 10 },
    ]);
    expect(friis.totalNoiseFactorF).toBeCloseTo(1.2977, 2);
    expect(friis.totalNoiseFigureDb).toBeCloseTo(10 * Math.log10(1.2977), 2);
    expect(friis.stageContributions[0].percentShare).toBeGreaterThan(90);

    const pe = analyzeFmPreDeEmphasis({
      messageFrequencyHz: 800,
      cornerFrequencyHz: 250,
      messageBandwidthHz: 1200,
      carrierFrequencyHz: 6000,
      frequencyDeviationHz: 1400,
      channelSnrDb: 16,
      seed: 42,
    });
    expect(pe.theoreticalImprovementDb).toBeGreaterThan(5);
    expect(pe.measuredImprovementDb).toBeGreaterThan(2);
    expect(pe.outputSnrWithDb).toBeGreaterThan(pe.outputSnrWithoutDb);
  });
});
