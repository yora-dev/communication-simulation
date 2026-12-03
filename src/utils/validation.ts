import type { SignalData, SpectrumData, ValidationMessage } from '../types/signal';
import { MAX_SAMPLES } from '../dsp/generators';

export function validateSamplingParameters(params: {
  signalFreqHz: number;
  samplingRateHz: number;
  durationSec: number;
  dutyCycle?: number;
  carrierFreqHz?: number;
}): ValidationMessage[] {
  const issues: ValidationMessage[] = [];
  const { signalFreqHz, samplingRateHz, durationSec, dutyCycle, carrierFreqHz } = params;

  if (!Number.isFinite(samplingRateHz) || samplingRateHz <= 0) {
    issues.push({
      severity: 'error',
      code: 'INVALID_FS',
      message: 'Sampling frequency must be greater than 0 Hz.',
    });
  }

  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    issues.push({
      severity: 'error',
      code: 'INVALID_DURATION',
      message: 'Observation duration must be greater than 0 seconds.',
    });
  }

  if (samplingRateHz > 0 && durationSec > 0) {
    const totalSamples = Math.round(samplingRateHz * durationSec);
    if (totalSamples < 8) {
      issues.push({
        severity: 'error',
        code: 'TOO_FEW_SAMPLES',
        message: `Current settings produce only ${totalSamples} samples. Increase duration or sampling rate.`,
      });
    } else if (totalSamples > MAX_SAMPLES) {
      issues.push({
        severity: 'error',
        code: 'TOO_MANY_SAMPLES',
        message: `Sample count (${totalSamples.toLocaleString()}) exceeds ${MAX_SAMPLES.toLocaleString()} limit.`,
      });
    }
  }

  if (dutyCycle !== undefined && (dutyCycle <= 0 || dutyCycle > 1)) {
    issues.push({
      severity: 'error',
      code: 'INVALID_DUTY_CYCLE',
      message: 'Duty cycle must be strictly greater than 0% and at most 100%.',
    });
  }

  if (signalFreqHz > 0 && samplingRateHz > 0) {
    const nyquist = samplingRateHz / 2;
    if (signalFreqHz >= nyquist) {
      const aliased = Math.abs(
        signalFreqHz - Math.round(signalFreqHz / samplingRateHz) * samplingRateHz
      );
      issues.push({
        severity: 'warning',
        code: 'NYQUIST_ALIASING',
        message: `Aliasing active: signal frequency (${signalFreqHz.toFixed(1)} Hz) >= Nyquist limit (${nyquist.toFixed(1)} Hz). Apparent aliased frequency ≈ ${aliased.toFixed(1)} Hz.`,
      });
    } else if (samplingRateHz < 5 * signalFreqHz) {
      issues.push({
        severity: 'info',
        code: 'LOW_OVERSAMPLING',
        message: `Sampling ratio is ${(samplingRateHz / signalFreqHz).toFixed(1)}x. Use >= 10x for smooth time-domain display.`,
      });
    }
  }

  if (carrierFreqHz !== undefined && samplingRateHz > 0) {
    const nyquist = samplingRateHz / 2;
    if (carrierFreqHz >= nyquist) {
      issues.push({
        severity: 'error',
        code: 'CARRIER_ALIASING',
        message: `Carrier frequency (${carrierFreqHz} Hz) must be below Nyquist (${nyquist} Hz) to prevent carrier aliasing.`,
      });
    } else if (samplingRateHz < 6 * carrierFreqHz) {
      issues.push({
        severity: 'warning',
        code: 'CARRIER_OVERSAMPLING',
        message: `Carrier oversampling is ${(samplingRateHz / carrierFreqHz).toFixed(1)}x. Increase fs >= 8*fc for clean envelope and FM sidebands.`,
      });
    }
    if (signalFreqHz >= carrierFreqHz) {
      issues.push({
        severity: 'warning',
        code: 'MESSAGE_EXCEEDS_CARRIER',
        message: `Message frequency (${signalFreqHz} Hz) should be much smaller than carrier frequency (${carrierFreqHz} Hz) to avoid spectral overlap.`,
      });
    }
  }

  return issues;
}

export function formatEngineering(value: number, unit = '', decimals = 3): string {
  if (!Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  if (abs === 0) return `0 ${unit}`.trim();
  if (abs >= 1e6) return `${(value / 1e6).toFixed(decimals)} M${unit}`.trim();
  if (abs >= 1e3) return `${(value / 1e3).toFixed(decimals)} k${unit}`.trim();
  if (abs >= 1) return `${value.toFixed(decimals)} ${unit}`.trim();
  if (abs >= 1e-3) return `${(value * 1e3).toFixed(decimals)} m${unit}`.trim();
  if (abs >= 1e-6) return `${(value * 1e6).toFixed(decimals)} µ${unit}`.trim();
  return `${value.toExponential(2)} ${unit}`.trim();
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportSignalsToCsv(filename: string, signals: SignalData[]): void {
  if (signals.length === 0) return;
  const maxLen = Math.max(...signals.map((s) => s.samples.length));
  const timeAxis = signals[0].time;
  const headers = ['time_s', ...signals.map((s) => `${s.label.replace(/,/g, '')} (${s.unit})`)];
  const rows = [headers.join(',')];

  for (let i = 0; i < maxLen; i++) {
    const t = timeAxis[i] !== undefined ? timeAxis[i].toFixed(8) : '';
    const vals = signals.map((s) => (s.samples[i] !== undefined ? s.samples[i].toFixed(8) : ''));
    rows.push([t, ...vals].join(','));
  }

  downloadTextFile(filename, rows.join('\n'), 'text/csv;charset=utf-8;');
}

export function exportSpectrumToCsv(filename: string, spectrum: SpectrumData): void {
  const headers = ['frequency_hz', 'magnitude_linear', 'magnitude_db', 'phase_rad'];
  const rows = [headers.join(',')];
  for (let i = 0; i < spectrum.frequencies.length; i++) {
    rows.push(
      [
        spectrum.frequencies[i].toFixed(6),
        spectrum.magnitudes[i].toFixed(8),
        spectrum.magnitudesDb[i].toFixed(4),
        spectrum.phasesRad[i].toFixed(6),
      ].join(',')
    );
  }
  downloadTextFile(filename, rows.join('\n'), 'text/csv;charset=utf-8;');
}

export function exportExperimentJson(filename: string, payload: Record<string, unknown>): void {
  downloadTextFile(filename, JSON.stringify(payload, null, 2), 'application/json;charset=utf-8;');
}
