import React, { useEffect, useMemo, useState } from 'react';
import { Download, RotateCcw } from 'lucide-react';
import { runEndToEndSimulation } from '../channel/endToEnd';
import { AudioPlayerBar } from '../components/AudioPlayerBar';
import { SelectControl, SliderControl, ValidationBanner } from '../components/ControlDeck';
import { MeasurementsPanel } from '../components/MeasurementsPanel';
import { SignalPlot } from '../components/SignalPlot';
import type { SystemModulationType, WaveformKind } from '../types/signal';
import {
  exportExperimentJson,
  exportSignalsToCsv,
  exportSpectrumToCsv,
  validateSamplingParameters,
} from '../utils/validation';

export interface SystemSimPreset {
  waveform?: WaveformKind;
  messageFrequency?: number;
  modulationType?: SystemModulationType;
  carrierFrequency?: number;
  amModulationIndex?: number;
  fmFrequencyDeviationHz?: number;
  pmPhaseDeviationRad?: number;
  attenuationDb?: number;
  snrDb?: number;
  noiseEnabled?: boolean;
  seed?: number;
}

export const SystemSimPage: React.FC<{ preset?: SystemSimPreset | null }> = ({ preset }) => {
  const [waveform, setWaveform] = useState<WaveformKind>('sinusoid');
  const [messageAmplitude, setMessageAmplitude] = useState(1.0);
  const [messageFrequency, setMessageFrequency] = useState(100);
  const [dutyCycle, setDutyCycle] = useState(0.3);

  const [modulationType, setModulationType] = useState<SystemModulationType>('am_conventional');
  const [carrierAmplitude, setCarrierAmplitude] = useState(1.0);
  const [carrierFrequency, setCarrierFrequency] = useState(1500);
  const [amModulationIndex, setAmModulationIndex] = useState(0.8);
  const [fmFrequencyDeviationHz, setFmFrequencyDeviationHz] = useState(320);
  const [pmPhaseDeviationRad, setPmPhaseDeviationRad] = useState(2.0);

  const [attenuationDb, setAttenuationDb] = useState(6);
  const [snrDb, setSnrDb] = useState(18);
  const [noiseEnabled, setNoiseEnabled] = useState(true);
  const [seed, setSeed] = useState(101);

  const [samplingRate, setSamplingRate] = useState(20000);
  const [duration, setDuration] = useState(0.08);
  const [stageView, setStageView] = useState<'time' | 'spectrum'>('time');

  useEffect(() => {
    if (!preset) return;
    if (preset.waveform) setWaveform(preset.waveform);
    if (preset.messageFrequency !== undefined) setMessageFrequency(preset.messageFrequency);
    if (preset.modulationType) setModulationType(preset.modulationType);
    if (preset.carrierFrequency !== undefined) setCarrierFrequency(preset.carrierFrequency);
    if (preset.amModulationIndex !== undefined) setAmModulationIndex(preset.amModulationIndex);
    if (preset.fmFrequencyDeviationHz !== undefined)
      setFmFrequencyDeviationHz(preset.fmFrequencyDeviationHz);
    if (preset.pmPhaseDeviationRad !== undefined)
      setPmPhaseDeviationRad(preset.pmPhaseDeviationRad);
    if (preset.attenuationDb !== undefined) setAttenuationDb(preset.attenuationDb);
    if (preset.snrDb !== undefined) setSnrDb(preset.snrDb);
    if (preset.noiseEnabled !== undefined) setNoiseEnabled(preset.noiseEnabled);
    if (preset.seed !== undefined) setSeed(preset.seed);
  }, [preset]);

  const handleReset = () => {
    setWaveform('sinusoid');
    setMessageAmplitude(1.0);
    setMessageFrequency(100);
    setDutyCycle(0.3);
    setModulationType('am_conventional');
    setCarrierAmplitude(1.0);
    setCarrierFrequency(1500);
    setAmModulationIndex(0.8);
    setFmFrequencyDeviationHz(320);
    setPmPhaseDeviationRad(2.0);
    setAttenuationDb(6);
    setSnrDb(18);
    setNoiseEnabled(true);
    setSeed(101);
    setSamplingRate(20000);
    setDuration(0.08);
  };

  const validationIssues = useMemo(
    () =>
      validateSamplingParameters({
        signalFreqHz: messageFrequency,
        carrierFreqHz: carrierFrequency,
        samplingRateHz: samplingRate,
        durationSec: duration,
      }),
    [messageFrequency, carrierFrequency, samplingRate, duration]
  );

  const hasFatal = validationIssues.some((v) => v.severity === 'error');

  const sim = useMemo(() => {
    if (hasFatal) return null;
    try {
      return runEndToEndSimulation({
        waveform,
        messageAmplitude,
        messageFrequency,
        dutyCycle,
        modulationType,
        carrierAmplitude,
        carrierFrequency,
        amModulationIndex,
        fmFrequencyDeviationHz,
        pmPhaseDeviationRad,
        attenuationDb,
        snrDb,
        noiseEnabled,
        seed,
        samplingRate,
        duration,
      });
    } catch {
      return null;
    }
  }, [
    hasFatal,
    waveform,
    messageAmplitude,
    messageFrequency,
    dutyCycle,
    modulationType,
    carrierAmplitude,
    carrierFrequency,
    amModulationIndex,
    fmFrequencyDeviationHz,
    pmPhaseDeviationRad,
    attenuationDb,
    snrDb,
    noiseEnabled,
    seed,
    samplingRate,
    duration,
  ]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg px-4 py-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            End-to-End Communication System Simulation
          </h1>
          <p className="text-xs text-slate-500">
            Message Source → Modulator → Attenuating AWGN Channel → Demodulator → Recovered Message
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
            <button
              type="button"
              onClick={() => setStageView('time')}
              className={`px-3 py-1 text-xs font-medium rounded ${
                stageView === 'time' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Time Waveforms
            </button>
            <button
              type="button"
              onClick={() => setStageView('spectrum')}
              className={`px-3 py-1 text-xs font-medium rounded ${
                stageView === 'spectrum' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Frequency Spectra
            </button>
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
      </div>

      <ValidationBanner messages={validationIssues} />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-4 space-y-4 bg-white border border-slate-200 rounded-lg p-4">
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-slate-800">1. Message Source</h3>
            <SelectControl
              label="Baseband Waveform"
              value={waveform}
              onChange={setWaveform}
              options={[
                { value: 'sinusoid', label: 'Sinusoid' },
                { value: 'triangular', label: 'Triangular Wave' },
                { value: 'rectangular_pulse', label: 'Bipolar Rectangular Pulse' },
              ]}
            />
            <SliderControl
              label="Message Amplitude"
              value={messageAmplitude}
              min={0.2}
              max={3.0}
              step={0.1}
              unit="V"
              onChange={setMessageAmplitude}
            />
            <SliderControl
              label="Message Frequency (f_m)"
              value={messageFrequency}
              min={20}
              max={350}
              step={10}
              unit="Hz"
              onChange={setMessageFrequency}
            />
            {waveform === 'rectangular_pulse' && (
              <SliderControl
                label="Pulse Duty Cycle"
                value={Math.round(dutyCycle * 100)}
                min={10}
                max={90}
                step={5}
                unit="%"
                onChange={(v) => setDutyCycle(v / 100)}
              />
            )}
          </div>

          <div className="pt-3 border-t border-slate-200 space-y-3">
            <h3 className="text-xs font-semibold text-slate-800">2. Modulator & Transmitter</h3>
            <SelectControl
              label="Modulation Scheme"
              value={modulationType}
              onChange={setModulationType}
              options={[
                { value: 'am_conventional', label: 'Conventional AM (Envelope)' },
                { value: 'am_dsb_sc', label: 'DSB-SC (Coherent)' },
                { value: 'am_ssb_usb', label: 'SSB-USB (Coherent)' },
                { value: 'fm', label: 'Frequency Modulation (FM)' },
                { value: 'pm', label: 'Phase Modulation (PM)' },
              ]}
            />
            <SliderControl
              label="Carrier Frequency (f_c)"
              value={carrierFrequency}
              min={500}
              max={4000}
              step={50}
              unit="Hz"
              onChange={setCarrierFrequency}
            />
            <SliderControl
              label="Carrier Amplitude (A_c)"
              value={carrierAmplitude}
              min={0.5}
              max={3.0}
              step={0.1}
              unit="V"
              onChange={setCarrierAmplitude}
            />
            {modulationType === 'fm' ? (
              <SliderControl
                label="FM Frequency Deviation (Δf)"
                value={fmFrequencyDeviationHz}
                min={50}
                max={800}
                step={10}
                unit="Hz"
                onChange={setFmFrequencyDeviationHz}
              />
            ) : modulationType === 'pm' ? (
              <SliderControl
                label="PM Phase Deviation (Δθ)"
                value={pmPhaseDeviationRad}
                min={0.2}
                max={5.0}
                step={0.1}
                unit="rad"
                onChange={setPmPhaseDeviationRad}
              />
            ) : (
              <SliderControl
                label="AM Modulation Index (μ)"
                value={amModulationIndex}
                min={0.2}
                max={1.6}
                step={0.05}
                unit=""
                onChange={setAmModulationIndex}
              />
            )}
          </div>

          <div className="pt-3 border-t border-slate-200 space-y-3">
            <h3 className="text-xs font-semibold text-slate-800">3. Communication Channel</h3>
            <SliderControl
              label="Attenuation"
              value={attenuationDb}
              min={0}
              max={24}
              step={1}
              unit="dB"
              onChange={setAttenuationDb}
            />
            <label className="inline-flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={noiseEnabled}
                onChange={(e) => setNoiseEnabled(e.target.checked)}
              />
              Enable AWGN Noise
            </label>
            <SliderControl
              label="Channel SNR"
              value={snrDb}
              min={0}
              max={35}
              step={1}
              unit="dB"
              disabled={!noiseEnabled}
              onChange={setSnrDb}
            />
            <SliderControl
              label="Noise Seed"
              value={seed}
              min={1}
              max={999}
              step={1}
              unit=""
              onChange={setSeed}
            />
          </div>

          {sim && (
            <div className="pt-3 border-t border-slate-200 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  exportSignalsToCsv('end_to_end_signals.csv', [
                    sim.message,
                    sim.transmitted,
                    sim.received,
                    sim.recovered,
                  ])
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded"
              >
                <Download className="w-3.5 h-3.5" />
                Signals CSV
              </button>
              <button
                type="button"
                onClick={() =>
                  exportSpectrumToCsv('end_to_end_rx_spectrum.csv', sim.receivedSpectrum)
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded"
              >
                <Download className="w-3.5 h-3.5" />
                RX Spectrum CSV
              </button>
              <button
                type="button"
                onClick={() =>
                  exportExperimentJson('end_to_end_report.json', {
                    modulationType,
                    bandwidthEstimateHz: sim.bandwidthEstimateHz,
                    requestedSnrDb: sim.channel.requestedSnrDb,
                    measuredSnrDb: sim.channel.measuredSnrDb,
                    reconstructionCorrelation: sim.reconstructionCorrelation,
                    reconstructionRmse: sim.reconstructionRmse,
                  })
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded"
              >
                <Download className="w-3.5 h-3.5" />
                Report JSON
              </button>
            </div>
          )}
        </div>

        <div className="xl:col-span-8 space-y-4">
          {sim && (
            <>
              <AudioPlayerBar
                signals={[
                  { id: 'msg', label: 'Original m(t)', signal: sim.message },
                  { id: 'tx', label: 'Transmitted s(t)', signal: sim.transmitted },
                  { id: 'rec', label: 'Recovered m̂(t)', signal: sim.recovered },
                ]}
              />

              {stageView === 'time' ? (
                <>
                  <SignalPlot
                    title="Stage 2 & 3: Transmitted s(t) vs Channel Output r(t)"
                    subtitle={`Attenuation = -${attenuationDb} dB · Measured Channel SNR = ${Number.isFinite(sim.channel.measuredSnrDb) ? sim.channel.measuredSnrDb.toFixed(2) + ' dB' : '∞'}`}
                    description="Shows the modulated passband signal leaving the transmitter (gray) versus the attenuated, noise-corrupted signal arriving at the receiver front end (blue)."
                    xLabel="Time (s)"
                    yLabel="Amplitude (V)"
                    defaultXRange={[0, Math.min(duration, 0.03)]}
                    traces={[
                      {
                        id: 'tx',
                        label: 'Transmitted s(t)',
                        x: sim.transmitted.time,
                        y: sim.transmitted.samples,
                        color: '#94A3B8',
                        lineWidth: 1.3,
                      },
                      {
                        id: 'rx',
                        label: 'Received r(t)',
                        x: sim.received.time,
                        y: sim.received.samples,
                        color: '#0284C7',
                        lineWidth: 1.5,
                      },
                    ]}
                    height={250}
                  />

                  <SignalPlot
                    title="Stage 1 vs Stage 5: Original Message m(t) vs Recovered Message m̂(t)"
                    subtitle={`Correlation r = ${sim.reconstructionCorrelation.toFixed(4)} · RMSE = ${sim.reconstructionRmse.toFixed(4)} V`}
                    description="Direct end-to-end fidelity check comparing the source waveform m(t) against the demodulated and low-pass filtered receiver output m̂(t). Bandlimiting rounds sharp pulse/triangle corners slightly."
                    xLabel="Time (s)"
                    yLabel="Amplitude (V)"
                    traces={[
                      {
                        id: 'orig',
                        label: 'Original Message m(t)',
                        x: sim.message.time,
                        y: sim.message.samples,
                        color: '#0F172A',
                        lineWidth: 2,
                      },
                      {
                        id: 'rec',
                        label: 'Recovered Message m̂(t)',
                        x: sim.recovered.time,
                        y: sim.recovered.samples,
                        color: '#059669',
                        dashed: true,
                        lineWidth: 2,
                      },
                    ]}
                    height={260}
                  />
                </>
              ) : (
                <>
                  <SignalPlot
                    title="Transmitted vs Received Passband Spectrum"
                    subtitle={`Estimated RF Bandwidth = ${sim.bandwidthEstimateHz.toFixed(0)} Hz`}
                    description="Compares the clean modulated RF spectrum centered at fc against the received passband spectrum scaled by channel attenuation and embedded in broadband AWGN."
                    xLabel="Frequency (Hz)"
                    yLabel="Magnitude (V)"
                    defaultXRange={[0, Math.min(samplingRate / 2, carrierFrequency + 1500)]}
                    traces={[
                      {
                        id: 'tx_s',
                        label: 'Transmitted |S(f)|',
                        x: sim.transmittedSpectrum.frequencies,
                        y: sim.transmittedSpectrum.magnitudes,
                        color: '#0284C7',
                        lineWidth: 1.6,
                      },
                      {
                        id: 'rx_s',
                        label: 'Received |R(f)|',
                        x: sim.receivedSpectrum.frequencies,
                        y: sim.receivedSpectrum.magnitudes,
                        color: '#D97706',
                        lineWidth: 1.3,
                      },
                    ]}
                    height={250}
                  />

                  <SignalPlot
                    title="Baseband Input vs Recovered Output Spectrum"
                    subtitle={`Fundamental message frequency fm = ${messageFrequency} Hz`}
                    description="Compares the spectral harmonics of the original baseband message m(t) against the demodulated baseband output m̂(t), showing residual in-band noise and filter attenuation of higher harmonics."
                    xLabel="Frequency (Hz)"
                    yLabel="Magnitude (V)"
                    defaultXRange={[0, Math.max(800, messageFrequency * 6)]}
                    traces={[
                      {
                        id: 'm_s',
                        label: 'Original |M(f)|',
                        x: sim.messageSpectrum.frequencies,
                        y: sim.messageSpectrum.magnitudes,
                        color: '#0F172A',
                        lineWidth: 1.8,
                      },
                      {
                        id: 'rec_s',
                        label: 'Recovered |M̂(f)|',
                        x: sim.recoveredSpectrum.frequencies,
                        y: sim.recoveredSpectrum.magnitudes,
                        color: '#059669',
                        dashed: true,
                        lineWidth: 1.8,
                      },
                    ]}
                    height={250}
                  />
                </>
              )}

              <MeasurementsPanel
                title="End-to-End Link Performance Summary"
                showTheoreticalColumn
                rows={[
                  {
                    label: 'Estimated RF Bandwidth',
                    theoretical: `${sim.bandwidthEstimateHz.toFixed(1)} Hz`,
                    measured: `${sim.bandwidthEstimateHz.toFixed(1)} Hz`,
                  },
                  {
                    label: 'Channel Attenuation',
                    theoretical: `G = ${sim.channel.linearGain.toFixed(4)}`,
                    measured: `-${attenuationDb.toFixed(1)} dB`,
                  },
                  {
                    label: 'Channel SNR (Requested vs Measured)',
                    theoretical: noiseEnabled ? `${snrDb.toFixed(2)} dB` : '∞ dB',
                    measured: Number.isFinite(sim.channel.measuredSnrDb)
                      ? `${sim.channel.measuredSnrDb.toFixed(2)} dB`
                      : '∞ dB',
                  },
                  {
                    label: 'Waveform Reconstruction Correlation (r)',
                    theoretical: '1.0000',
                    measured: `${sim.reconstructionCorrelation.toFixed(4)}`,
                  },
                  {
                    label: 'Reconstruction RMSE',
                    theoretical: '0.0000 V',
                    measured: `${sim.reconstructionRmse.toFixed(4)} V`,
                  },
                  {
                    label: 'Post-Detection Output SNR Estimate',
                    measured:
                      sim.recoveredSnrEstimateDb !== null
                        ? `${sim.recoveredSnrEstimateDb.toFixed(2)} dB`
                        : 'High (> 40 dB)',
                  },
                ]}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
};
