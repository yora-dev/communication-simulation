import {
  generateRectangularPulse,
  generateSinusoid,
  generateTriangular,
} from '../dsp/generators';
import { computeSingleSidedSpectrum } from '../dsp/fft';
import { compareSignals } from '../dsp/measurements';
import { demodulateAmSignal, modulateAmSignal } from '../modulation/am';
import { demodulateFmSignal, modulateFmSignal } from '../modulation/fm';
import { demodulatePmSignal, modulatePmSignal } from '../modulation/pm';
import type {
  AmMode,
  EndToEndResult,
  SignalData,
  SystemModulationType,
  WaveformKind,
} from '../types/signal';
import { applyChannelEffects } from './channel';

export interface EndToEndParams {
  waveform: WaveformKind;
  messageAmplitude: number;
  messageFrequency: number;
  dutyCycle?: number;
  modulationType: SystemModulationType;
  carrierAmplitude: number;
  carrierFrequency: number;
  amModulationIndex: number; // mu
  fmFrequencyDeviationHz: number; // delta_f
  pmPhaseDeviationRad?: number; // delta_theta (rad)
  attenuationDb: number;
  snrDb: number;
  noiseEnabled: boolean;
  seed: number;
  samplingRate: number;
  duration: number;
}

export function generateMessageByKind(params: {
  waveform: WaveformKind;
  amplitude: number;
  frequency: number;
  dutyCycle?: number;
  samplingRate: number;
  duration: number;
}): SignalData {
  const { waveform, amplitude, frequency, dutyCycle = 0.25, samplingRate, duration } = params;
  switch (waveform) {
    case 'sinusoid':
      return generateSinusoid({
        amplitude,
        frequency,
        phaseDeg: 0,
        dcOffset: 0,
        samplingRate,
        duration,
        signalType: 'message',
        label: `Message Sinusoid (${frequency} Hz)`,
      });
    case 'triangular':
      return generateTriangular({
        amplitude,
        frequency,
        phaseDeg: 0,
        dcOffset: 0,
        samplingRate,
        duration,
        signalType: 'message',
        label: `Message Triangular (${frequency} Hz)`,
      });
    case 'rectangular_pulse':
      return generateRectangularPulse({
        amplitude,
        frequency,
        phaseDeg: 0,
        dcOffset: 0,
        dutyCycle,
        polarity: 'bipolar',
        samplingRate,
        duration,
        signalType: 'message',
        label: `Message Pulse (${frequency} Hz)`,
      });
  }
}

/**
 * Runs the unified end-to-end communication system simulation:
 * Message Source -> Modulator -> Channel (Attenuation + AWGN) -> Demodulator -> Recovered Message
 */
export function runEndToEndSimulation(params: EndToEndParams): EndToEndResult {
  const message = generateMessageByKind({
    waveform: params.waveform,
    amplitude: params.messageAmplitude,
    frequency: params.messageFrequency,
    dutyCycle: params.dutyCycle,
    samplingRate: params.samplingRate,
    duration: params.duration,
  });

  // Bandwidth margin for non-sinusoidal waveforms (harmonics)
  const msgBandwidthHz =
    params.waveform === 'sinusoid' ? params.messageFrequency : params.messageFrequency * 3;

  let carrier: SignalData;
  let transmitted: SignalData;
  let bandwidthEstimateHz: number;

  const pmDeltaTheta = params.pmPhaseDeviationRad ?? 2.0;

  if (params.modulationType === 'fm') {
    const fmOut = modulateFmSignal({
      carrierAmplitude: params.carrierAmplitude,
      carrierFrequency: params.carrierFrequency,
      frequencyDeviationHz: params.fmFrequencyDeviationHz,
      message,
    });
    carrier = fmOut.carrier;
    transmitted = fmOut.modulated;
    bandwidthEstimateHz = 2 * (params.fmFrequencyDeviationHz + msgBandwidthHz);
  } else if (params.modulationType === 'pm') {
    const pmOut = modulatePmSignal({
      carrierAmplitude: params.carrierAmplitude,
      carrierFrequency: params.carrierFrequency,
      phaseDeviationRad: pmDeltaTheta,
      message,
    });
    carrier = pmOut.carrier;
    transmitted = pmOut.modulated;
    bandwidthEstimateHz = 2 * (pmDeltaTheta + 1) * msgBandwidthHz;
  } else {
    const amModeMap: Record<Exclude<SystemModulationType, 'fm' | 'pm'>, AmMode> = {
      am_conventional: 'conventional',
      am_dsb_sc: 'dsb_sc',
      am_ssb_usb: 'ssb_usb',
    };
    const mode = amModeMap[params.modulationType];
    const amOut = modulateAmSignal({
      mode,
      carrierAmplitude: params.carrierAmplitude,
      carrierFrequency: params.carrierFrequency,
      modulationIndex: params.amModulationIndex,
      message,
    });
    carrier = amOut.carrier;
    transmitted = amOut.modulated;
    bandwidthEstimateHz = mode === 'ssb_usb' ? msgBandwidthHz : 2 * msgBandwidthHz;
  }

  const channel = applyChannelEffects(transmitted, {
    attenuationDb: params.attenuationDb,
    snrDb: params.snrDb,
    seed: params.seed,
    noiseEnabled: params.noiseEnabled,
  });

  const received = channel.output;
  // Receiver AGC compensates for channel attenuation gain so demodulator compares cleanly against message
  const agcGain = channel.linearGain > 1e-9 ? 1 / channel.linearGain : 1;
  const agcNormalizedReceived: SignalData = {
    ...received,
    samples: received.samples.map((v) => v * agcGain),
  };

  let recovered: SignalData;
  if (params.modulationType === 'fm') {
    const fmDemod = demodulateFmSignal({
      received: agcNormalizedReceived,
      carrierFrequency: params.carrierFrequency,
      frequencyDeviationHz: params.fmFrequencyDeviationHz,
      messageBandwidthHz: msgBandwidthHz,
      targetMessagePeak: params.messageAmplitude,
      carsonBandwidthHz: bandwidthEstimateHz,
    });
    recovered = fmDemod.demodulated;
  } else if (params.modulationType === 'pm') {
    const pmDemod = demodulatePmSignal({
      received: agcNormalizedReceived,
      carrierFrequency: params.carrierFrequency,
      phaseDeviationRad: pmDeltaTheta,
      messageBandwidthHz: msgBandwidthHz,
      targetMessagePeak: params.messageAmplitude,
      carsonBandwidthHz: bandwidthEstimateHz,
    });
    recovered = pmDemod.demodulated;
  } else {
    const amModeMap: Record<Exclude<SystemModulationType, 'fm' | 'pm'>, AmMode> = {
      am_conventional: 'conventional',
      am_dsb_sc: 'dsb_sc',
      am_ssb_usb: 'ssb_usb',
    };
    const mode = amModeMap[params.modulationType];
    const amDemod = demodulateAmSignal({
      received: agcNormalizedReceived,
      mode,
      carrierFrequency: params.carrierFrequency,
      carrierAmplitude: params.carrierAmplitude,
      modulationIndex: params.amModulationIndex,
      messageBandwidthHz: msgBandwidthHz,
      targetMessagePeak: params.messageAmplitude,
    });
    recovered = amDemod.demodulated;
  }

  // Evaluate on interior 90% to avoid Hilbert transform edge artifacts
  const n = message.samples.length;
  const margin = Math.max(2, Math.floor(n * 0.05));
  const cmp = compareSignals(
    { ...message, samples: message.samples.slice(margin, n - margin) },
    { ...recovered, samples: recovered.samples.slice(margin, n - margin) }
  );

  return {
    modulationType: params.modulationType,
    message,
    carrier,
    transmitted,
    channel,
    received,
    recovered,
    messageSpectrum: computeSingleSidedSpectrum(message),
    transmittedSpectrum: computeSingleSidedSpectrum(transmitted),
    receivedSpectrum: computeSingleSidedSpectrum(received),
    recoveredSpectrum: computeSingleSidedSpectrum(recovered),
    bandwidthEstimateHz,
    reconstructionCorrelation: cmp.correlation,
    reconstructionRmse: cmp.rmse,
    recoveredSnrEstimateDb: cmp.snrEstimateDb,
  };
}
