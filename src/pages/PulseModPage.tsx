import React, { useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { BlockDiagramCard } from '../components/BlockDiagramCard';
import { SelectControl, SliderControl, ValidationBanner } from '../components/ControlDeck';
import { MeasurementsPanel } from '../components/MeasurementsPanel';
import { SignalPlot } from '../components/SignalPlot';
import { runPulseModulation, type PamSamplingMode } from '../digital/pulseModulation';
import type { ValidationMessage, WaveformKind } from '../types/signal';

export const PulseModPage: React.FC = () => {
  const [waveform, setWaveform] = useState<WaveformKind>('sinusoid');
  const [dutyCycle, setDutyCycle] = useState(0.3);
  const [messageFreqHz, setMessageFreqHz] = useState(50);
  const [messageAmplitude, setMessageAmplitude] = useState(1.0);
  const [pulseRateHz, setPulseRateHz] = useState(500);
  const [pulseAmplitude, setPulseAmplitude] = useState(2.5);
  const [baseDutyCycle, setBaseDutyCycle] = useState(0.45);
  const [modulationDepth, setModulationDepth] = useState(0.8);
  const [pamMode, setPamMode] = useState<PamSamplingMode>('flat_top');
  const [durationMs, setDurationMs] = useState(40);

  const handleReset = () => {
    setWaveform('sinusoid');
    setDutyCycle(0.3);
    setMessageFreqHz(50);
    setMessageAmplitude(1.0);
    setPulseRateHz(500);
    setPulseAmplitude(2.5);
    setBaseDutyCycle(0.45);
    setModulationDepth(0.8);
    setPamMode('flat_top');
    setDurationMs(40);
  };

  const result = useMemo(
    () =>
      runPulseModulation({
        waveform,
        dutyCycle,
        messageFreqHz,
        messageAmplitude,
        pulseRateHz,
        pulseAmplitude,
        baseDutyCycle,
        modulationDepth,
        pamMode,
        durationSec: durationMs / 1000,
      }),
    [
      waveform,
      dutyCycle,
      messageFreqHz,
      messageAmplitude,
      pulseRateHz,
      pulseAmplitude,
      baseDutyCycle,
      modulationDepth,
      pamMode,
      durationMs,
    ]
  );

  const warnings: ValidationMessage[] = [];
  if (pulseRateHz < 2 * messageFreqHz) {
    warnings.push({
      severity: 'warning',
      code: 'PULSE_NYQUIST',
      message: `Pulse sampling rate (${pulseRateHz} Hz) is below 2·f_m (${2 * messageFreqHz} Hz). Sampled pulses will alias the analog message.`,
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg px-4 py-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            Chapter 5B: Pulse Analog Modulation (PAM, PWM, PPM)
          </h1>
          <p className="text-xs text-slate-500">
            Time-aligned comparison showing how baseband amplitude modulates pulse height (PAM),
            width (PWM), or position (PPM)
          </p>
        </div>

        <button
          type="button"
          onClick={handleReset}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset
        </button>
      </div>

      <BlockDiagramCard
        title="Analog Pulse Modulation Chain: PAM, PWM & PPM Synthesis"
        subtitle="Samples m(t) at rate f_s and converts sample amplitude into pulse height (PAM), width (PWM), or timing shift (PPM)"
        rightBadge={`f_s = ${pulseRateHz} Hz · T_s = ${(1000 / pulseRateHz).toFixed(2)} ms · Depth = ${(modulationDepth * 100).toFixed(0)}%`}
        defaultSelectedId="pm_gen"
        nodes={[
          {
            id: 'pm_src',
            title: 'Message m(t)',
            metric: `${messageFreqHz} Hz (${messageAmplitude.toFixed(1)} V)`,
            subtext: waveform.replace('_', ' '),
            formula: `Am = ${messageAmplitude.toFixed(1)} V`,
            glyph: 'wave',
            tone: 'slate',
            arrowLabel: 'm(t)',
            arrowSubLabel: `${messageFreqHz}Hz`,
            detailTitle: '1. Analog Baseband Input',
            detailText: `Continuous ${waveform.replace('_', ' ')} message at ${messageFreqHz} Hz before periodic sampling.`,
          },
          {
            id: 'pm_smp',
            title: pamMode === 'flat_top' ? 'Sample & Hold' : 'Natural Sampler',
            metric: `f_s = ${pulseRateHz} Hz`,
            subtext: pulseRateHz < 2 * messageFreqHz ? 'Aliasing (<2·fm)' : `T_s = ${(1000 / pulseRateHz).toFixed(2)} ms`,
            formula: 'Ts = 1/fs, Ramp Comp.',
            glyph: 'sampler',
            tone: pulseRateHz < 2 * messageFreqHz ? 'amber' : 'sky',
            arrowLabel: 'm(kTs)',
            arrowSubLabel: `Ts=${(1000 / pulseRateHz).toFixed(1)}ms`,
            detailTitle: '2. Pulse Sampling & Sawtooth Ramp Comparator',
            detailText: `Samples m(t) at ${pulseRateHz} Hz for PAM and compares m(t) against a periodic ramp for PWM edge modulation.`,
          },
          {
            id: 'pm_gen',
            title: 'PAM / PWM / PPM',
            metric: `Peak ${pulseAmplitude.toFixed(1)} V`,
            subtext: `Base Duty ${(baseDutyCycle * 100).toFixed(0)}%`,
            formula: 'Height | Width | Delay',
            glyph: 'quantizer',
            tone: 'violet',
            arrowLabel: 'pulses',
            arrowSubLabel: `Depth ${(modulationDepth * 100).toFixed(0)}%`,
            detailTitle: '3. Parallel Pulse Train Generators',
            detailText: `PAM scales pulse amplitude; PWM varies pulse width around ${(baseDutyCycle * 100).toFixed(0)}% duty; PPM triggers narrow pulses on the falling edge of PWM.`,
          },
          {
            id: 'pm_rec',
            title: 'LPF / Integrator Rx',
            metric: 'Amplitude vs Timing',
            subtext: 'Baseband Recovery',
            formula: 'PPM→PWM→LPF→m̂(t)',
            glyph: 'lpf',
            tone: 'emerald',
            detailTitle: '4. Receiver Reconstruction Principle',
            detailText: `PAM & PWM recover m(t) via lowpass filtering (with sinc droop correction for flat-top PAM), while PPM converts pulse delay back to PWM/voltage before LPF.`,
          },
        ]}
      />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-4 space-y-4 bg-white border border-slate-200 rounded-lg p-4">
          <SelectControl
            label="Modulating Signal Type"
            value={waveform}
            onChange={setWaveform}
            options={[
              { value: 'sinusoid', label: 'Sine Wave' },
              { value: 'cosine', label: 'Cosine Wave' },
              { value: 'square', label: 'Square Wave (Bipolar)' },
              { value: 'sawtooth', label: 'Sawtooth Wave' },
              { value: 'triangular', label: 'Triangular Wave' },
              { value: 'rectangular_pulse', label: 'Rectangular Pulse' },
            ]}
          />

          {waveform === 'rectangular_pulse' && (
            <SliderControl
              label="Message Pulse Duty Cycle"
              value={Math.round(dutyCycle * 100)}
              min={10}
              max={90}
              step={5}
              unit="%"
              onChange={(v) => setDutyCycle(v / 100)}
            />
          )}

          <SelectControl
            label="PAM Sampling Type"
            value={pamMode}
            onChange={setPamMode}
            options={[
              { value: 'flat_top', label: 'Flat-Top PAM (Sample & Hold)' },
              { value: 'natural', label: 'Natural Sampling PAM' },
            ]}
          />

          <SliderControl
            label="Message Frequency (f_m)"
            value={messageFreqHz}
            min={20}
            max={250}
            step={5}
            unit="Hz"
            onChange={setMessageFreqHz}
          />
          <SliderControl
            label="Message Amplitude (A_m)"
            value={messageAmplitude}
            min={0.5}
            max={3.0}
            step={0.1}
            unit="V"
            onChange={setMessageAmplitude}
          />
          <SliderControl
            label="Pulse Sampling Rate (f_s = 1/T_s)"
            value={pulseRateHz}
            min={150}
            max={1500}
            step={25}
            unit="Hz"
            onChange={setPulseRateHz}
            hint={`Pulse period T_s = ${result.pulsePeriodMs.toFixed(2)} ms (${(pulseRateHz / messageFreqHz).toFixed(1)} pulses/cycle)`}
          />
          <SliderControl
            label="Pulse Peak Amplitude (A_p)"
            value={pulseAmplitude}
            min={1.0}
            max={5.0}
            step={0.1}
            unit="V"
            onChange={setPulseAmplitude}
          />
          <SliderControl
            label="Unmodulated Pulse Duty Cycle"
            value={baseDutyCycle}
            min={0.15}
            max={0.65}
            step={0.05}
            unit=""
            onChange={setBaseDutyCycle}
          />
          <SliderControl
            label="Modulation Depth / Index"
            value={modulationDepth}
            min={0.1}
            max={0.95}
            step={0.05}
            unit=""
            onChange={setModulationDepth}
          />
          <SliderControl
            label="Time Window"
            value={durationMs}
            min={20}
            max={80}
            step={5}
            unit="ms"
            onChange={setDurationMs}
          />

          <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed space-y-1">
            <div className="font-semibold text-slate-900">Constant-Amplitude Trade-off</div>
            <p>
              <strong>PAM</strong> varies pulse height, making it sensitive to amplitude noise.{' '}
              <strong>PWM</strong> and <strong>PPM</strong> keep pulse height fixed at{' '}
              {pulseAmplitude.toFixed(1)} V, encoding information in timing edges—improving noise
              immunity at the expense of wider transmission bandwidth.
            </p>
          </div>
        </div>

        <div className="xl:col-span-8 space-y-4">
          <ValidationBanner messages={warnings} />

          <SignalPlot
            title="1. Baseband Message & PAM (Pulse Amplitude Modulation)"
            subtitle={`${pamMode === 'flat_top' ? 'Flat-Top' : 'Natural'} PAM · f_m = ${messageFreqHz} Hz · f_s = ${pulseRateHz} Hz`}
            description="Shows the continuous message m(t) alongside the unipolar-shifted PAM pulse train. Each pulse's height scales directly with the sampled message amplitude while width and timing remain fixed."
            xLabel="Time (s)"
            yLabel="Voltage (V)"
            height={215}
            traces={[
              {
                id: 'pam',
                label: 'PAM Waveform',
                x: result.pamSignal.time,
                y: result.pamSignal.samples,
                color: '#0284C7',
                lineWidth: 1.7,
              },
              {
                id: 'msg1',
                label: 'Original Message m(t)',
                x: result.message.time,
                y: result.message.samples,
                color: '#0F172A',
                dashed: true,
                lineWidth: 1.4,
              },
            ]}
          />

          <SignalPlot
            title="2. PWM (Pulse Width Modulation) & LPF Recovery"
            subtitle={`Pulse width swings from ${result.minPwmWidthMs.toFixed(2)} ms to ${result.maxPwmWidthMs.toFixed(2)} ms · LPF recovery r = ${result.pwmRecoveryCorrelation.toFixed(4)}`}
            description="Trailing-edge PWM keeps amplitude constant at A_p while widening pulses at positive peaks and narrowing them at negative troughs. Passing PWM through a low-pass filter recovers the baseband sinusoid."
            xLabel="Time (s)"
            yLabel="Voltage (V)"
            height={215}
            traces={[
              {
                id: 'pwm',
                label: 'PWM Pulse Train',
                x: result.pwmSignal.time,
                y: result.pwmSignal.samples,
                color: '#D97706',
                lineWidth: 1.7,
              },
              {
                id: 'pwm_demod',
                label: 'LPF Recovered Message',
                x: result.pwmDemodulated.time,
                y: result.pwmDemodulated.samples,
                color: '#059669',
                lineWidth: 1.8,
              },
            ]}
          />

          <SignalPlot
            title="3. PPM (Pulse Position Modulation)"
            subtitle={`Fixed pulse width = ${result.ppmWidthMs.toFixed(2)} ms · Fixed amplitude = ${pulseAmplitude.toFixed(1)} V · Timing shifts with m(nT_s)`}
            description="Derived from trailing edges of PWM: all pulses have identical width and amplitude, while each pulse's horizontal position inside its T_s frame shifts earlier or later according to m(nT_s)."
            xLabel="Time (s)"
            yLabel="Voltage (V)"
            height={215}
            traces={[
              {
                id: 'ppm',
                label: 'PPM Pulse Train',
                x: result.ppmSignal.time,
                y: result.ppmSignal.samples,
                color: '#7C3AED',
                lineWidth: 1.7,
              },
              {
                id: 'msg3',
                label: 'Message Reference m(t)',
                x: result.message.time,
                y: result.message.samples,
                color: '#94A3B8',
                dashed: true,
                lineWidth: 1.2,
              },
            ]}
          />

          <MeasurementsPanel
            title="PAM vs PWM vs PPM Comparison"
            rows={[
              {
                label: 'Pulse Repetition Period (T_s = 1 / f_s)',
                measured: `${result.pulsePeriodMs.toFixed(3)} ms (${pulseRateHz} pulses/s)`,
              },
              {
                label: 'PAM Modulated Parameter',
                measured: `Amplitude varies (${pamMode === 'flat_top' ? 'Flat-top' : 'Natural'}); Duty = ${(baseDutyCycle * 100).toFixed(0)}%`,
              },
              {
                label: 'PWM Modulated Parameter',
                measured: `Width varies (${result.minPwmWidthMs.toFixed(2)} – ${result.maxPwmWidthMs.toFixed(2)} ms); Fixed A = ${pulseAmplitude.toFixed(1)} V`,
              },
              {
                label: 'PPM Modulated Parameter',
                measured: `Position varies inside T_s; Fixed width = ${result.ppmWidthMs.toFixed(2)} ms, Fixed A = ${pulseAmplitude.toFixed(1)} V`,
              },
              {
                label: 'PWM Baseband Low-Pass Recovery Fidelity',
                measured: `Pearson r = ${result.pwmRecoveryCorrelation.toFixed(4)}`,
              },
            ]}
          />
        </div>
      </div>
    </div>
  );
};
