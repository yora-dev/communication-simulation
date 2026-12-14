import {
  bandPassFilterZeroPhase,
  lowPassFilterZeroPhase,
} from '../dsp/fft';
import { computeAnalyticSignal } from '../dsp/hilbert';
import type { AmMode, DemodulatorKind, SignalData, SystemModulationType } from '../types/signal';
import { demodulateAmSignal } from './am';
import { demodulateFmSignal } from './fm';
import { demodulatePmSignal } from './pm';
import { validateModDemodCompatibility } from './registry';

export interface DemodulateByMethodOptions {
  received: SignalData;
  modulationType: SystemModulationType;
  demodulatorType: DemodulatorKind;
  carrierFrequency: number;
  carrierAmplitude: number;
  amModulationIndex: number;
  fmFrequencyDeviationHz: number;
  pmPhaseDeviationRad: number;
  messageBandwidthHz: number;
  targetMessagePeak: number;
  carsonBandwidthHz?: number;
  rcTimeConstantMs?: number;
  phaseErrorDeg?: number;
  freqOffsetHz?: number;
  pllLoopBwHz?: number;
  lpfCutoffFactor?: number;
  enforceCompatibility?: boolean;
}

const AM_MODE_MAP: Record<Exclude<SystemModulationType, 'fm' | 'pm'>, AmMode> = {
  am_conventional: 'conventional',
  am_dsb_sc: 'dsb_sc',
  am_ssb_usb: 'ssb_usb',
  am_ssb_lsb: 'ssb_lsb',
  am_vsb: 'vsb',
};

function cubicLagrangeInterpolate(arr: number[], pos: number): number {
  const n = arr.length;
  if (n === 0) return 0;
  if (pos <= 0) return arr[0];
  if (pos >= n - 1) return arr[n - 1];

  const i1 = Math.floor(pos);
  const t = pos - i1;
  const i0 = Math.max(0, i1 - 1);
  const i2 = Math.min(n - 1, i1 + 1);
  const i3 = Math.min(n - 1, i1 + 2);

  const y0 = arr[i0];
  const y1 = arr[i1];
  const y2 = arr[i2];
  const y3 = arr[i3];

  const c0 = (-t * (t - 1) * (t - 2)) / 6;
  const c1 = ((t + 1) * (t - 1) * (t - 2)) / 2;
  const c2 = (-(t + 1) * t * (t - 2)) / 2;
  const c3 = ((t + 1) * t * (t - 1)) / 6;

  return c0 * y0 + c1 * y1 + c2 * y2 + c3 * y3;
}

/**
 * Self-synchronizing Costas Carrier-Recovery Loop for DSB-SC and Conventional AM.
 */
function demodulateCostasLoop(options: DemodulateByMethodOptions): SignalData {
  const {
    received,
    modulationType,
    carrierFrequency,
    carrierAmplitude,
    amModulationIndex,
    messageBandwidthHz,
    targetMessagePeak,
    phaseErrorDeg = 0,
    freqOffsetHz = 0,
    pllLoopBwHz = 120,
    lpfCutoffFactor = 1.0,
  } = options;

  const n = received.samples.length;
  const fs = received.samplingRate;
  const ts = 1 / fs;

  const halfBpf = Math.max(messageBandwidthHz * 1.8 + Math.abs(freqOffsetHz), 80);
  const bpLow = Math.max(10, carrierFrequency - halfBpf);
  const bpHigh = Math.min(fs * 0.48, carrierFrequency + halfBpf);
  const filteredRf = bandPassFilterZeroPhase(received.samples, fs, bpLow, bpHigh);

  let sumSq = 0;
  for (let i = 0; i < n; i++) sumSq += filteredRf[i] * filteredRf[i];
  const rms = Math.sqrt(sumSq / Math.max(1, n));
  const normGain = rms > 1e-9 ? 1 / (rms * Math.SQRT2) : 1;

  const armFreq = Math.min(carrierFrequency * 0.42, Math.max(messageBandwidthHz * 3.5, 500));
  const armAlpha = 1 - Math.exp(-2 * Math.PI * armFreq * ts);

  // Keep Costas loop bandwidth safely below arm filter corner so loop maintains >= 70 deg phase margin
  const safeBw = Math.max(20, Math.min(armFreq * 0.25, pllLoopBwHz));
  const omegaN = Math.min(0.25 * fs, 2 * Math.PI * safeBw);
  const zeta = 0.85;
  const kp = 2 * zeta * omegaN;
  const ki = omegaN * omegaN * ts;

  let theta = (phaseErrorDeg * Math.PI) / 180;
  let freqIntegrandRad = 2 * Math.PI * freqOffsetHz;
  const maxTrackRad = 2 * Math.PI * Math.max(150, carrierFrequency * 0.25);

  let iFilt = 0;
  let qFilt = 0;
  const thetaTrace = new Array<number>(n);

  for (let k = 0; k < n; k++) {
    thetaTrace[k] = theta;
    const x = filteredRf[k] * normGain;
    const iMix = 2 * x * Math.cos(theta);
    const qMix = -2 * x * Math.sin(theta);

    iFilt += armAlpha * (iMix - iFilt);
    qFilt += armAlpha * (qMix - qFilt);

    // Classic Costas I*Q phase error: -m^2(t)*sin(2*phi_e) vanishes cleanly at 0° and 180°
    const phaseErr = Math.max(-1.5, Math.min(1.5, iFilt * qFilt));
    freqIntegrandRad = Math.max(-maxTrackRad, Math.min(maxTrackRad, freqIntegrandRad + ki * phaseErr));
    const instOmega = 2 * Math.PI * carrierFrequency + freqIntegrandRad + kp * phaseErr;
    theta += instOmega * ts;
  }

  const mixed = new Array<number>(n);
  for (let k = 0; k < n; k++) {
    mixed[k] = received.samples[k] * 2 * Math.cos(thetaTrace[k]);
  }

  const lpfCutoff = Math.min(
    carrierFrequency * 0.45,
    Math.max(messageBandwidthHz * 2.2 * lpfCutoffFactor, 40)
  );
  const filtered = lowPassFilterZeroPhase(mixed, fs, lpfCutoff);

  let dcOffset = 0;
  if (modulationType === 'am_conventional' && n > 0) {
    const margin = Math.max(1, Math.floor(n * 0.1));
    let sum = 0;
    let cnt = 0;
    for (let k = margin; k < n - margin; k++) {
      sum += filtered[k];
      cnt++;
    }
    dcOffset = cnt > 0 ? sum / cnt : 0;
  }

  const modScale = amModulationIndex > 0 ? amModulationIndex : 1;
  const scale = carrierAmplitude * modScale;
  const recovered = filtered.map((v) => ((v - dcOffset) / Math.max(scale, 1e-6)) * targetMessagePeak);

  return {
    samples: recovered,
    samplingRate: fs,
    time: [...received.time],
    signalType: 'demodulated',
    label: 'Costas Loop Demodulated Message',
    unit: 'V',
    parameters: {
      demodulatorType: 'costas_coherent',
      pllLoopBwHz: safeBw,
      initialPhaseErrorDeg: phaseErrorDeg,
      initialFreqOffsetHz: freqOffsetHz,
    },
  };
}

/**
 * Hartley I/Q Phasing SSB Detector:
 * Cancels unwanted image-sideband noise using 0.5 * (I -/+ H{Q}).
 */
function demodulateHartleyPhasingSsb(options: DemodulateByMethodOptions): SignalData {
  const {
    received,
    modulationType,
    carrierFrequency,
    carrierAmplitude,
    amModulationIndex,
    messageBandwidthHz,
    targetMessagePeak,
    phaseErrorDeg = 0,
    freqOffsetHz = 0,
    lpfCutoffFactor = 1.0,
  } = options;

  const n = received.samples.length;
  const fs = received.samplingRate;
  const phaseRad = (phaseErrorDeg * Math.PI) / 180;
  const twoPiLo = 2 * Math.PI * (carrierFrequency + freqOffsetHz);

  // Symmetric RF bandpass lets both sidebands into mixer so Hartley phasing genuinely rejects image noise
  const halfBpf = Math.max(messageBandwidthHz * 1.45, 50);
  const rfBp = bandPassFilterZeroPhase(
    received.samples,
    fs,
    Math.max(10, carrierFrequency - halfBpf),
    Math.min(fs * 0.48, carrierFrequency + halfBpf)
  );

  const iRaw = new Array<number>(n);
  const qRaw = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const arg = twoPiLo * received.time[i] + phaseRad;
    iRaw[i] = 2 * rfBp[i] * Math.cos(arg);
    qRaw[i] = -2 * rfBp[i] * Math.sin(arg);
  }

  const lpfCutoff = Math.min(
    carrierFrequency * 0.45,
    Math.max(messageBandwidthHz * 1.8 * lpfCutoffFactor, 40)
  );
  const iBase = lowPassFilterZeroPhase(iRaw, fs, lpfCutoff);
  const qBase = lowPassFilterZeroPhase(qRaw, fs, lpfCutoff);

  const qSignal: SignalData = {
    ...received,
    samples: qBase,
    label: 'SSB Q-Arm',
  };
  const qHilbert = computeAnalyticSignal(qSignal).quadrature.samples;

  const isLsb = modulationType === 'am_ssb_lsb';
  const modScale = amModulationIndex > 0 ? amModulationIndex : 1;
  const scale = carrierAmplitude * modScale;

  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const combined = isLsb ? 0.5 * (iBase[i] + qHilbert[i]) : 0.5 * (iBase[i] - qHilbert[i]);
    out[i] = (combined / Math.max(scale, 1e-6)) * targetMessagePeak;
  }

  return {
    samples: out,
    samplingRate: fs,
    time: [...received.time],
    signalType: 'demodulated',
    label: `Hartley I/Q Phasing SSB (${isLsb ? 'LSB' : 'USB'})`,
    unit: 'V',
    parameters: {
      demodulatorType: 'coherent_phasing',
      phaseErrorDeg,
      freqOffsetHz,
      lpfCutoff,
    },
  };
}

/**
 * FM Hard-Limiter + Quarter-Cycle Delay Quadrature Coincidence Detector.
 */
function demodulateFmQuadrature(options: DemodulateByMethodOptions): SignalData {
  const {
    received,
    carrierFrequency,
    fmFrequencyDeviationHz,
    messageBandwidthHz,
    targetMessagePeak,
    carsonBandwidthHz,
    lpfCutoffFactor = 1.0,
  } = options;

  const n = received.samples.length;
  const fs = received.samplingRate;
  const carson = carsonBandwidthHz ?? 2 * (fmFrequencyDeviationHz + messageBandwidthHz);

  const halfBpf = Math.max(carson * 0.65, fmFrequencyDeviationHz + 2 * messageBandwidthHz);
  const bpLow = Math.max(10, carrierFrequency - halfBpf);
  const bpHigh = Math.min(fs * 0.48, carrierFrequency + halfBpf);
  const filteredRf = bandPassFilterZeroPhase(received.samples, fs, bpLow, bpHigh);

  // Hard-limit amplitude via analytic envelope to eliminate AM noise ripples
  const analytic = computeAnalyticSignal({ ...received, samples: filteredRf });
  const u = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const env = analytic.envelope.samples[i];
    u[i] = env > 1e-9 ? filteredRf[i] / env : 0;
  }

  const tauQ = 1 / (4 * carrierFrequency);
  const delaySamples = tauQ * fs;

  const prod = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const uDelayed = cubicLagrangeInterpolate(u, i - delaySamples);
    prod[i] = -2 * u[i] * uDelayed;
  }

  const lpfCutoff = Math.min(
    carrierFrequency * 0.4,
    Math.max(messageBandwidthHz * 2.2 * lpfCutoffFactor, 40)
  );
  const sinDemod = lowPassFilterZeroPhase(prod, fs, lpfCutoff);

  const sensitivity = 2 * Math.PI * fmFrequencyDeviationHz * tauQ;
  const scale = sensitivity > 1e-9 ? targetMessagePeak / sensitivity : 0;

  const recovered = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const clamped = Math.max(-0.995, Math.min(0.995, sinDemod[i]));
    recovered[i] = Math.asin(clamped) * scale;
  }

  const cleanStart = Math.min(n - 3, Math.max(2, Math.ceil(delaySamples) + 2));
  if (n > cleanStart + 4) {
    for (let i = 0; i < cleanStart; i++) {
      recovered[i] = recovered[cleanStart];
    }
  }

  const finalOut = lowPassFilterZeroPhase(recovered, fs, lpfCutoff);

  return {
    samples: finalOut,
    samplingRate: fs,
    time: [...received.time],
    signalType: 'demodulated',
    label: 'FM Quadrature Coincidence Demodulated',
    unit: 'V',
    parameters: {
      demodulatorType: 'fm_quadrature',
      tauQ,
      lpfCutoff,
    },
  };
}

/**
 * Second-Order Phase-Locked Loop (PLL) FM Demodulator.
 */
function demodulateFmPll(options: DemodulateByMethodOptions): SignalData {
  const {
    received,
    carrierFrequency,
    fmFrequencyDeviationHz,
    messageBandwidthHz,
    targetMessagePeak,
    carsonBandwidthHz,
    freqOffsetHz = 0,
    pllLoopBwHz,
    lpfCutoffFactor = 1.0,
  } = options;

  const n = received.samples.length;
  const fs = received.samplingRate;
  const ts = 1 / fs;
  const carson = carsonBandwidthHz ?? 2 * (fmFrequencyDeviationHz + messageBandwidthHz);

  const halfBpf = Math.max(carson * 0.65, fmFrequencyDeviationHz + 2 * messageBandwidthHz);
  const bpLow = Math.max(10, carrierFrequency - halfBpf);
  const bpHigh = Math.min(fs * 0.48, carrierFrequency + halfBpf);
  const filteredRf = bandPassFilterZeroPhase(received.samples, fs, bpLow, bpHigh);

  // Ideal hard limiter prior to phase detector fixes Kd = 1 independent of RF signal level
  const analytic = computeAnalyticSignal({ ...received, samples: filteredRf });
  const rLim = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const env = analytic.envelope.samples[i];
    rLim[i] = env > 1e-9 ? filteredRf[i] / env : 0;
  }

  const desiredBw =
    pllLoopBwHz ??
    Math.min(carrierFrequency * 0.35, Math.max(messageBandwidthHz * 3.0, fmFrequencyDeviationHz * 1.3 + messageBandwidthHz));
  const safeBw = Math.max(messageBandwidthHz * 1.5, Math.min(fs * 0.12, desiredBw));
  const omegaN = Math.min(0.4 * fs, 2 * Math.PI * safeBw);
  const zeta = 0.707;
  const kp = 2 * zeta * omegaN;
  const ki = omegaN * omegaN * ts;

  const maxDevRad = 2 * Math.PI * Math.max(fmFrequencyDeviationHz * 2.8, carrierFrequency * 0.35);
  let theta = 0;
  let intRadPerSec = 2 * Math.PI * freqOffsetHz;
  const devHzTrace = new Array<number>(n);

  for (let i = 0; i < n; i++) {
    const err = rLim[i] * (-2 * Math.sin(theta));
    intRadPerSec = Math.max(-maxDevRad, Math.min(maxDevRad, intRadPerSec + ki * err));
    const ctrlRadPerSec = intRadPerSec + kp * err;
    devHzTrace[i] = ctrlRadPerSec / (2 * Math.PI);
    theta += (2 * Math.PI * carrierFrequency + ctrlRadPerSec) * ts;
  }

  const scale = fmFrequencyDeviationHz > 1e-9 ? targetMessagePeak / fmFrequencyDeviationHz : 0;
  const rawBaseband = devHzTrace.map((df) => df * scale);

  const lpfCutoff = Math.min(
    carrierFrequency * 0.4,
    Math.max(messageBandwidthHz * 2.2 * lpfCutoffFactor, 40)
  );
  const cleaned = lowPassFilterZeroPhase(rawBaseband, fs, lpfCutoff);

  return {
    samples: cleaned,
    samplingRate: fs,
    time: [...received.time],
    signalType: 'demodulated',
    label: 'FM Second-Order PLL Demodulated',
    unit: 'V',
    parameters: {
      demodulatorType: 'fm_pll',
      pllLoopBwHz: safeBw,
      freqOffsetHz,
      lpfCutoff,
    },
  };
}

/**
 * PM Limiter-Discriminator + Baseband Integrator:
 * Extracts instantaneous frequency deviation dφ/dt/(2π) and integrates to recover Δφ(t) = kp·m(t).
 */
function demodulatePmDiscriminatorIntegrator(options: DemodulateByMethodOptions): SignalData {
  const {
    received,
    carrierFrequency,
    pmPhaseDeviationRad,
    messageBandwidthHz,
    targetMessagePeak,
    carsonBandwidthHz,
    lpfCutoffFactor = 1.0,
  } = options;

  const n = received.samples.length;
  const fs = received.samplingRate;
  const dt = 1 / fs;
  const equivDeltaF = pmPhaseDeviationRad * messageBandwidthHz;
  const carson = carsonBandwidthHz ?? 2 * (equivDeltaF + messageBandwidthHz);

  const halfBpf = Math.max(carson * 0.65, (pmPhaseDeviationRad + 2) * messageBandwidthHz);
  const bpLow = Math.max(10, carrierFrequency - halfBpf);
  const bpHigh = Math.min(fs * 0.48, carrierFrequency + halfBpf);
  const filteredRf = bandPassFilterZeroPhase(received.samples, fs, bpLow, bpHigh);

  const analytic = computeAnalyticSignal({ ...received, samples: filteredRf });
  const instFreq = analytic.instantaneousFrequency.samples;

  // d(delta_phi)/dt = 2*pi*(f_i(t) - fc)
  const dPhiDt = new Array<number>(n);
  const twoPi = 2 * Math.PI;
  for (let i = 0; i < n; i++) {
    dPhiDt[i] = twoPi * (instFreq[i] - carrierFrequency);
  }
  if (n > 6) {
    dPhiDt[0] = dPhiDt[2];
    dPhiDt[1] = dPhiDt[2];
    dPhiDt[n - 1] = dPhiDt[n - 3];
    dPhiDt[n - 2] = dPhiDt[n - 3];
  }

  // Trapezoidal integration back to phase deviation (rad)
  const integrated = new Array<number>(n);
  integrated[0] = 0;
  for (let i = 1; i < n; i++) {
    integrated[i] = integrated[i - 1] + 0.5 * (dPhiDt[i - 1] + dPhiDt[i]) * dt;
  }

  const margin = Math.max(1, Math.floor(n * 0.05));
  let meanPhase = 0;
  let cnt = 0;
  for (let i = margin; i < n - margin; i++) {
    meanPhase += integrated[i];
    cnt++;
  }
  meanPhase /= Math.max(1, cnt);

  const scale = pmPhaseDeviationRad > 1e-9 ? targetMessagePeak / pmPhaseDeviationRad : 0;
  const rawBaseband = integrated.map((v) => (v - meanPhase) * scale);

  const lpfCutoff = Math.min(
    carrierFrequency * 0.4,
    Math.max(messageBandwidthHz * 2.2 * lpfCutoffFactor, 40)
  );
  const cleaned = lowPassFilterZeroPhase(rawBaseband, fs, lpfCutoff);

  return {
    samples: cleaned,
    samplingRate: fs,
    time: [...received.time],
    signalType: 'demodulated',
    label: 'PM Discriminator + Integrator',
    unit: 'V',
    parameters: {
      demodulatorType: 'pm_limiter_integrator',
      pmPhaseDeviationRad,
      lpfCutoff,
    },
  };
}

/**
 * Unified Demodulator Dispatcher supporting all 10 implemented detector topologies.
 * Validates compatibility via registry unless enforceCompatibility=false.
 */
export function demodulateByMethod(options: DemodulateByMethodOptions): {
  demodulated: SignalData;
  synchronizationNote: string;
} {
  const {
    received,
    modulationType,
    demodulatorType,
    carrierFrequency,
    carrierAmplitude,
    amModulationIndex,
    fmFrequencyDeviationHz,
    pmPhaseDeviationRad,
    messageBandwidthHz,
    targetMessagePeak,
    carsonBandwidthHz,
    rcTimeConstantMs = 2.5,
    phaseErrorDeg = 0,
    freqOffsetHz = 0,
    lpfCutoffFactor = 1.0,
    enforceCompatibility = true,
  } = options;

  const check = validateModDemodCompatibility(modulationType, demodulatorType, {
    amModulationIndex,
    phaseErrorDeg,
    freqOffsetHz,
    rcTimeConstantMs,
    carrierFrequencyHz: carrierFrequency,
    messageFrequencyHz: messageBandwidthHz,
  });

  if (enforceCompatibility && !check.compatible) {
    throw new Error(`${check.summary}: ${check.reason}`);
  }

  let demodulated: SignalData;

  switch (demodulatorType) {
    case 'envelope_analytic':
    case 'envelope_diode_rc': {
      const mode = modulationType === 'fm' || modulationType === 'pm' ? 'conventional' : AM_MODE_MAP[modulationType];
      demodulated = demodulateAmSignal({
        received,
        mode,
        carrierFrequency,
        carrierAmplitude,
        modulationIndex: amModulationIndex,
        messageBandwidthHz,
        targetMessagePeak,
        detectorMode: demodulatorType === 'envelope_diode_rc' ? 'diode_rc' : 'analytic',
        rcTimeConstantMs,
        lpfCutoffFactor,
      }).demodulated;
      break;
    }

    case 'coherent_product': {
      const mode = modulationType === 'fm' || modulationType === 'pm' ? 'dsb_sc' : AM_MODE_MAP[modulationType];
      demodulated = demodulateAmSignal({
        received,
        mode,
        carrierFrequency,
        carrierAmplitude,
        modulationIndex: amModulationIndex,
        messageBandwidthHz,
        targetMessagePeak,
        detectorMode: 'coherent',
        phaseErrorDeg,
        freqOffsetHz,
        lpfCutoffFactor,
      }).demodulated;
      break;
    }

    case 'costas_coherent': {
      demodulated = demodulateCostasLoop(options);
      break;
    }

    case 'coherent_phasing': {
      demodulated = demodulateHartleyPhasingSsb(options);
      break;
    }

    case 'fm_analytic_diff': {
      const bw = carsonBandwidthHz ?? 2 * (fmFrequencyDeviationHz + messageBandwidthHz);
      const res = demodulateFmSignal({
        received,
        carrierFrequency,
        frequencyDeviationHz: fmFrequencyDeviationHz,
        messageBandwidthHz: messageBandwidthHz * lpfCutoffFactor,
        targetMessagePeak,
        carsonBandwidthHz: bw,
      });
      demodulated = res.demodulated;
      break;
    }

    case 'fm_quadrature': {
      demodulated = demodulateFmQuadrature(options);
      break;
    }

    case 'fm_pll': {
      demodulated = demodulateFmPll(options);
      break;
    }

    case 'pm_coherent_phase': {
      const bw = carsonBandwidthHz ?? 2 * (pmPhaseDeviationRad + 1) * messageBandwidthHz;
      // Apply optional LO phase/freq offset cleanly if non-zero
      let rxForPm = received;
      if (Math.abs(phaseErrorDeg) > 1e-6 || Math.abs(freqOffsetHz) > 1e-6) {
        // Shift received phase relative to LO reference (exp(-j * (2*pi*df*t + dtheta)))
        const n = received.samples.length;
        const offsetSamples = new Array<number>(n);
        const phaseRad = (phaseErrorDeg * Math.PI) / 180;
        const twoPi = 2 * Math.PI;
        const analytic = computeAnalyticSignal(received);
        for (let i = 0; i < n; i++) {
          const shift = -(twoPi * freqOffsetHz * received.time[i] + phaseRad);
          const c = Math.cos(shift);
          const s = Math.sin(shift);
          offsetSamples[i] = analytic.real.samples[i] * c - analytic.quadrature.samples[i] * s;
        }
        rxForPm = { ...received, samples: offsetSamples };
      }
      demodulated = demodulatePmSignal({
        received: rxForPm,
        carrierFrequency,
        phaseDeviationRad: pmPhaseDeviationRad,
        messageBandwidthHz: messageBandwidthHz * lpfCutoffFactor,
        targetMessagePeak,
        carsonBandwidthHz: bw,
      }).demodulated;
      break;
    }

    case 'pm_limiter_integrator': {
      demodulated = demodulatePmDiscriminatorIntegrator(options);
      break;
    }
  }

  return {
    demodulated,
    synchronizationNote: check.synchronizationNote,
  };
}
