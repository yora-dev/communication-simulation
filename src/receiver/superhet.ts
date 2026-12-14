import { bandPassFilterZeroPhase, computeSingleSidedSpectrum, lowPassFilterZeroPhase } from '../dsp/fft';
import { applyChannelEffects } from '../channel/channel';
import { createTimeAxis, generateWaveformByKind, validateSamplingAndDuration } from '../dsp/generators';
import { compareSignals, getSpectrumMagnitudeNear } from '../dsp/measurements';
import { demodulateAmSignal, modulateAmSignal } from '../modulation/am';
import { demodulateFmSignal, modulateFmSignal } from '../modulation/fm';
import type { SignalData, SpectrumData, WaveformKind } from '../types/signal';

export type SuperhetDemodMode = 'am' | 'fm';

export interface SuperhetParams {
  mode: SuperhetDemodMode;
  desiredWaveform?: WaveformKind;
  desiredDutyCycle?: number;
  desiredStationFreqHz: number; // e.g. 4500 Hz
  desiredMessageFreqHz: number; // e.g. 120 Hz
  adjacentStationFreqHz: number; // e.g. 6000 Hz
  adjacentMessageFreqHz: number; // e.g. 210 Hz
  adjacentAmplitude: number; // V
  imageAmplitude: number; // V (placed at f_image = receiverTuneFreqHz + 2 * ifFrequencyHz)
  imageMessageFreqHz: number; // e.g. 320 Hz
  receiverTuneFreqHz: number; // User tuning dial
  ifFrequencyHz: number; // Fixed Intermediate Frequency, e.g. 2000 Hz
  rfPreselectorBwHz: number; // Tunable RF BPF bandwidth (wide leaks image, narrow rejects image)
  ifFilterBwHz: number; // Fixed IF BPF bandwidth
  amModIndex: number;
  fmDeviationHz: number;
  channelSnrDb: number;
  noiseEnabled: boolean;
  agcEnabled: boolean;
  attenuationDb: number;
  seed: number;
  samplingRate?: number;
  duration?: number;
}

export interface SuperhetResult {
  desiredMessage: SignalData;
  rfCompositeInput: SignalData;
  rfPreselectorOutput: SignalData;
  mixerOutput: SignalData;
  ifFilteredOutput: SignalData;
  demodulatedOutput: SignalData;
  rfInputSpectrum: SpectrumData;
  rfPreselectorSpectrum: SpectrumData;
  ifOutputSpectrum: SpectrumData;
  demodSpectrum: SpectrumData;
  localOscillatorFreqHz: number;
  imageFreqHz: number;
  ifFrequencyHz: number;
  desiredInIfHz: number;
  imageInIfHz: number;
  adjacentInIfHz: number;
  imageRejectionRatioDb: number;
  adjacentRejectionDb: number;
  reconstructionCorrelation: number;
  reconstructionRmse: number;
}

/**
 * Simulates a complete Superheterodyne AM/FM receiver chain:
 *  1. Multi-station RF spectrum at antenna: Desired + Adjacent + Image (f_tune + 2*f_IF) + AWGN/Attenuation
 *  2. Tunable RF Preselector BPF centered at receiverTuneFreqHz
 *  3. High-side Local Oscillator Mixer: f_LO = f_tune + f_IF
 *  4. Fixed IF Bandpass Filter centered at f_IF
 *  5. Optional AGC + AM Envelope Detector or FM Quadrature Discriminator
 */
export function runSuperheterodyneSimulation(params: SuperhetParams): SuperhetResult {
  const fs = params.samplingRate ?? 48000;
  const duration = params.duration ?? 0.08;
  const n = validateSamplingAndDuration(fs, duration);
  const time = createTimeAxis(n, fs);

  const fIF = params.ifFrequencyHz;
  const fLO = params.receiverTuneFreqHz + fIF;
  const fImage = params.receiverTuneFreqHz + 2 * fIF;

  const desiredWaveform = params.desiredWaveform ?? 'cosine';
  const desiredDutyCycle = params.desiredDutyCycle ?? 0.3;
  const isSingleToneDesired = desiredWaveform === 'sinusoid' || desiredWaveform === 'cosine';
  const desiredMsgBwHz = isSingleToneDesired
    ? params.desiredMessageFreqHz
    : Math.min(fIF * 0.42, params.desiredMessageFreqHz * 3);

  // Baseband messages for each station
  const mDesired = generateWaveformByKind({
    waveform: desiredWaveform,
    amplitude: 1.0,
    frequency: params.desiredMessageFreqHz,
    dutyCycle: desiredDutyCycle,
    polarity: 'bipolar',
    samplingRate: fs,
    duration,
    signalType: 'message',
    label: `Desired Station Message (${params.desiredMessageFreqHz} Hz)`,
  });

  const mAdjacent: SignalData = {
    samples: time.map((t) => Math.cos(2 * Math.PI * params.adjacentMessageFreqHz * t)),
    samplingRate: fs,
    time,
    signalType: 'message',
    label: 'Adjacent Station Message',
    unit: 'V',
    parameters: {},
  };

  const mImage: SignalData = {
    samples: time.map((t) => Math.cos(2 * Math.PI * params.imageMessageFreqHz * t)),
    samplingRate: fs,
    time,
    signalType: 'message',
    label: 'Image Station Message',
    unit: 'V',
    parameters: {},
  };

  const modulateStation = (msg: SignalData, fc: number, amp: number): number[] => {
    if (amp <= 0) return new Array<number>(n).fill(0);
    if (params.mode === 'am') {
      return modulateAmSignal({
        mode: 'conventional',
        carrierAmplitude: amp,
        carrierFrequency: fc,
        modulationIndex: params.amModIndex,
        message: msg,
      }).modulated.samples;
    }
    return modulateFmSignal({
      carrierAmplitude: amp,
      carrierFrequency: fc,
      frequencyDeviationHz: params.fmDeviationHz,
      message: msg,
    }).modulated.samples;
  };

  const sDesired = modulateStation(mDesired, params.desiredStationFreqHz, 1.0);
  const sAdjacent = modulateStation(mAdjacent, params.adjacentStationFreqHz, params.adjacentAmplitude);
  const sImage = modulateStation(mImage, fImage, params.imageAmplitude);

  const rfCombinedSamples = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    rfCombinedSamples[i] = sDesired[i] + sAdjacent[i] + sImage[i];
  }

  const cleanComposite: SignalData = {
    samples: rfCombinedSamples,
    samplingRate: fs,
    time,
    signalType: 'channel_input' as unknown as SignalData['signalType'],
    label: 'Multi-Station Antenna Input',
    unit: 'V',
    parameters: {},
  };

  const channel = applyChannelEffects(
    { ...cleanComposite, signalType: 'carrier' },
    {
      attenuationDb: params.attenuationDb,
      snrDb: params.channelSnrDb,
      seed: params.seed,
      noiseEnabled: params.noiseEnabled,
    }
  );

  const rfCompositeInput: SignalData = {
    ...channel.output,
    label: 'Antenna RF + AWGN Input',
  };

  // Stage 1: Tunable RF Preselector BPF centered at receiverTuneFreqHz
  const rfLow = Math.max(50, params.receiverTuneFreqHz - params.rfPreselectorBwHz / 2);
  const rfHigh = Math.min(fs * 0.48, params.receiverTuneFreqHz + params.rfPreselectorBwHz / 2);
  const rfTrans = Math.max(80, params.rfPreselectorBwHz * 0.25);
  const rfFilteredSamples = bandPassFilterZeroPhase(
    rfCompositeInput.samples,
    fs,
    rfLow,
    rfHigh,
    rfTrans
  );

  const rfPreselectorOutput: SignalData = {
    samples: rfFilteredSamples,
    samplingRate: fs,
    time,
    signalType: 'channel_output',
    label: `RF Preselector Output (fc = ${params.receiverTuneFreqHz} Hz)`,
    unit: 'V',
    parameters: {},
  };

  // Stage 2: High-Side Mixer: multiply by 2 * cos(2*pi*f_LO*t)
  const twoPiLo = 2 * Math.PI * fLO;
  const mixerSamples = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    mixerSamples[i] = rfFilteredSamples[i] * 2 * Math.cos(twoPiLo * time[i]);
  }
  const mixerOutput: SignalData = {
    samples: mixerSamples,
    samplingRate: fs,
    time,
    signalType: 'carrier',
    label: `Mixer Output (f_LO = ${fLO} Hz)`,
    unit: 'V',
    parameters: {},
  };

  // Stage 3: Fixed IF Bandpass Filter centered at f_IF
  const ifLow = Math.max(50, fIF - params.ifFilterBwHz / 2);
  const ifHigh = Math.min(fs * 0.45, fIF + params.ifFilterBwHz / 2);
  const ifSamples = bandPassFilterZeroPhase(mixerSamples, fs, ifLow, ifHigh, 120);

  const agcGain = params.agcEnabled && channel.linearGain > 1e-9 ? 1 / channel.linearGain : 1;
  const ifGainAdjusted = ifSamples.map((v) => v * agcGain);

  const ifFilteredOutput: SignalData = {
    samples: ifGainAdjusted,
    samplingRate: fs,
    time,
    signalType: 'channel_output',
    label: `IF Filter Output (f_IF = ${fIF} Hz)`,
    unit: 'V',
    parameters: {},
  };

  // Stage 4: Demodulate at f_IF
  let demodRaw: SignalData;
  if (params.mode === 'am') {
    demodRaw = demodulateAmSignal({
      received: ifFilteredOutput,
      mode: 'conventional',
      carrierFrequency: fIF,
      carrierAmplitude: 1.0,
      modulationIndex: params.amModIndex,
      messageBandwidthHz: desiredMsgBwHz,
      targetMessagePeak: 1.0,
    }).demodulated;
  } else {
    demodRaw = demodulateFmSignal({
      received: ifFilteredOutput,
      carrierFrequency: fIF,
      frequencyDeviationHz: params.fmDeviationHz,
      messageBandwidthHz: desiredMsgBwHz,
      targetMessagePeak: 1.0,
      carsonBandwidthHz: params.ifFilterBwHz,
    }).demodulated;
  }

  const lpfBaseband = lowPassFilterZeroPhase(
    demodRaw.samples,
    fs,
    Math.min(fIF * 0.45, Math.max(desiredMsgBwHz * 1.8, params.imageMessageFreqHz * 1.4)),
    60
  );

  const demodulatedOutput: SignalData = {
    ...demodRaw,
    samples: lpfBaseband,
    label: params.mode === 'am' ? 'Recovered Baseband (AM Envelope)' : 'Recovered Baseband (FM Discriminator)',
  };

  const rfInputSpectrum = computeSingleSidedSpectrum(rfCompositeInput, { windowType: 'hann' });
  const rfPreselectorSpectrum = computeSingleSidedSpectrum(rfPreselectorOutput, { windowType: 'hann' });
  const ifOutputSpectrum = computeSingleSidedSpectrum(ifFilteredOutput, { windowType: 'hann' });
  const demodSpectrum = computeSingleSidedSpectrum(demodulatedOutput, { windowType: 'hann' });

  // Measure Image Rejection Ratio (IRR) & Adjacent Rejection in preselector spectrum
  const desIn = Math.max(1e-6, getSpectrumMagnitudeNear(rfInputSpectrum, params.desiredStationFreqHz, 80));
  const desOut = Math.max(1e-6, getSpectrumMagnitudeNear(rfPreselectorSpectrum, params.desiredStationFreqHz, 80));
  const imgIn = getSpectrumMagnitudeNear(rfInputSpectrum, fImage, 80);
  const imgOut = getSpectrumMagnitudeNear(rfPreselectorSpectrum, fImage, 80);
  const adjIn = getSpectrumMagnitudeNear(rfInputSpectrum, params.adjacentStationFreqHz, 80);
  const adjOut = getSpectrumMagnitudeNear(rfPreselectorSpectrum, params.adjacentStationFreqHz, 80);

  const imageRejectionRatioDb =
    params.imageAmplitude > 0 && imgIn > 1e-6
      ? 20 * Math.log10((desOut / desIn) / Math.max(1e-6, imgOut / imgIn))
      : 60;

  const adjacentRejectionDb =
    params.adjacentAmplitude > 0 && adjIn > 1e-6
      ? 20 * Math.log10((desOut / desIn) / Math.max(1e-6, adjOut / adjIn))
      : 60;

  const cmp = compareSignals(mDesired, demodulatedOutput);

  return {
    desiredMessage: mDesired,
    rfCompositeInput,
    rfPreselectorOutput,
    mixerOutput,
    ifFilteredOutput,
    demodulatedOutput,
    rfInputSpectrum,
    rfPreselectorSpectrum,
    ifOutputSpectrum,
    demodSpectrum,
    localOscillatorFreqHz: fLO,
    imageFreqHz: fImage,
    ifFrequencyHz: fIF,
    desiredInIfHz: Math.abs(fLO - params.desiredStationFreqHz),
    imageInIfHz: Math.abs(fLO - fImage),
    adjacentInIfHz: Math.abs(fLO - params.adjacentStationFreqHz),
    imageRejectionRatioDb,
    adjacentRejectionDb,
    reconstructionCorrelation: cmp.correlation,
    reconstructionRmse: cmp.rmse,
  };
}
