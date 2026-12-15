import React, { useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { SelectControl, SliderControl } from '../components/ControlDeck';
import { MeasurementsPanel } from '../components/MeasurementsPanel';
import { WAVEFORM_OPTIONS } from '../components/ModulatingSourceDeck';
import { SignalPlot } from '../components/SignalPlot';
import { SuperhetBlockDiagram } from '../components/SuperhetBlockDiagram';
import { runSuperheterodyneSimulation, type SuperhetDemodMode } from '../receiver/superhet';
import type { WaveformKind } from '../types/signal';

export const SuperhetPage: React.FC = () => {
  const [mode, setMode] = useState<SuperhetDemodMode>('am');
  const [desiredWaveform, setDesiredWaveform] = useState<WaveformKind>('cosine');
  const [desiredDutyCycle, setDesiredDutyCycle] = useState(0.3);
  const [desiredStationFreqHz, setDesiredStationFreqHz] = useState(5000);
  const [receiverTuneFreqHz, setReceiverTuneFreqHz] = useState(5000);
  const [ifFrequencyHz, setIfFrequencyHz] = useState(2000);
  const [rfPreselectorBwHz, setRfPreselectorBwHz] = useState(1400);
  const [ifFilterBwHz, setIfFilterBwHz] = useState(800);

  const [adjacentAmplitude, setAdjacentAmplitude] = useState(0.9);
  const [imageAmplitude, setImageAmplitude] = useState(1.0);
  const [amModIndex, setAmModIndex] = useState(0.75);
  const [fmDeviationHz, setFmDeviationHz] = useState(350);
  const [channelSnrDb, setChannelSnrDb] = useState(24);
  const [attenuationDb, setAttenuationDb] = useState(4);
  const [noiseEnabled, setNoiseEnabled] = useState(true);
  const [agcEnabled, setAgcEnabled] = useState(true);

  const handleReset = () => {
    setMode('am');
    setDesiredWaveform('cosine');
    setDesiredDutyCycle(0.3);
    setDesiredStationFreqHz(5000);
    setReceiverTuneFreqHz(5000);
    setIfFrequencyHz(2000);
    setRfPreselectorBwHz(1400);
    setIfFilterBwHz(800);
    setAdjacentAmplitude(0.9);
    setImageAmplitude(1.0);
    setAmModIndex(0.75);
    setFmDeviationHz(350);
    setChannelSnrDb(24);
    setAttenuationDb(4);
    setNoiseEnabled(true);
    setAgcEnabled(true);
  };

  const result = useMemo(
    () =>
      runSuperheterodyneSimulation({
        mode,
        desiredWaveform,
        desiredDutyCycle,
        desiredStationFreqHz,
        desiredMessageFreqHz: 120,
        adjacentStationFreqHz: desiredStationFreqHz + 1400,
        adjacentMessageFreqHz: 210,
        adjacentAmplitude,
        imageAmplitude,
        imageMessageFreqHz: 320,
        receiverTuneFreqHz,
        ifFrequencyHz,
        rfPreselectorBwHz,
        ifFilterBwHz: mode === 'fm' ? Math.max(ifFilterBwHz, 2 * (fmDeviationHz + 150)) : ifFilterBwHz,
        amModIndex,
        fmDeviationHz,
        channelSnrDb,
        noiseEnabled,
        agcEnabled,
        attenuationDb,
        seed: 42,
      }),
    [
      mode,
      desiredWaveform,
      desiredDutyCycle,
      desiredStationFreqHz,
      receiverTuneFreqHz,
      ifFrequencyHz,
      rfPreselectorBwHz,
      ifFilterBwHz,
      adjacentAmplitude,
      imageAmplitude,
      amModIndex,
      fmDeviationHz,
      channelSnrDb,
      noiseEnabled,
      agcEnabled,
      attenuationDb,
    ]
  );

  const fImage = receiverTuneFreqHz + 2 * ifFrequencyHz;
  const fLo = receiverTuneFreqHz + ifFrequencyHz;
  const imageLeaks = rfPreselectorBwHz > 2.2 * ifFrequencyHz;
  const effectiveIfBwHz =
    mode === 'fm' ? Math.max(ifFilterBwHz, 2 * (fmDeviationHz + 150)) : ifFilterBwHz;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg px-4 py-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            Superheterodyne Tuner &amp; Complete AM/FM Receiver Chain
          </h1>
          <p className="text-xs text-slate-500">
            Multi-station RF spectrum · Tunable RF preselector · High-side LO mixer (f_LO = f_tune + f_IF) ·
            Image frequency interference (f_img = f_tune + 2f_IF) · Fixed IF filter · AGC &amp; Demodulator
          </p>
        </div>

        <button
          type="button"
          onClick={handleReset}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-4 space-y-4 bg-white border border-slate-200 rounded-lg p-4">
          <SelectControl
            label="Receiver Demodulator Chain"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'am', label: 'Superheterodyne AM Receiver (Envelope)' },
              { value: 'fm', label: 'Superheterodyne FM Receiver (Discriminator)' },
            ]}
          />

          <SelectControl
            label="Desired Station Signal Type"
            value={desiredWaveform}
            onChange={setDesiredWaveform}
            options={WAVEFORM_OPTIONS}
          />
          {desiredWaveform === 'rectangular_pulse' && (
            <SliderControl
              label="Message Pulse Duty Cycle"
              value={Math.round(desiredDutyCycle * 100)}
              min={10}
              max={90}
              step={5}
              unit="%"
              onChange={(v) => setDesiredDutyCycle(v / 100)}
            />
          )}

          <SliderControl
            label="Receiver Tuning Dial (f_tune)"
            value={receiverTuneFreqHz}
            min={3500}
            max={7500}
            step={100}
            unit="Hz"
            onChange={setReceiverTuneFreqHz}
            hint={`Desired station is at ${desiredStationFreqHz} Hz · f_LO = ${fLo} Hz · f_image = ${fImage} Hz`}
          />

          <SliderControl
            label="Desired Station Carrier (f_des)"
            value={desiredStationFreqHz}
            min={3500}
            max={7000}
            step={250}
            unit="Hz"
            onChange={(v) => {
              setDesiredStationFreqHz(v);
              setReceiverTuneFreqHz(v);
            }}
          />

          <SliderControl
            label="Intermediate Frequency (f_IF)"
            value={ifFrequencyHz}
            min={1200}
            max={3000}
            step={100}
            unit="Hz"
            onChange={setIfFrequencyHz}
          />

          <div className="pt-3 border-t border-slate-200 space-y-3">
            <h3 className="text-xs font-semibold text-slate-700">RF &amp; IF Selectivity</h3>
            <SliderControl
              label="RF Preselector Filter BW"
              value={rfPreselectorBwHz}
              min={600}
              max={10000}
              step={200}
              unit="Hz"
              onChange={setRfPreselectorBwHz}
              hint={
                imageLeaks
                  ? `Wide RF filter (> 2·f_IF = ${2 * ifFrequencyHz} Hz) lets image at ${fImage} Hz hit the mixer!`
                  : `Narrow RF filter rejects image station at ${fImage} Hz before mixing.`
              }
            />
            <SliderControl
              label="Fixed IF Bandpass Width"
              value={ifFilterBwHz}
              min={400}
              max={2000}
              step={100}
              unit="Hz"
              onChange={setIfFilterBwHz}
            />
          </div>

          <div className="pt-3 border-t border-slate-200 space-y-3">
            <h3 className="text-xs font-semibold text-slate-700">Interferers &amp; Channel</h3>
            <SliderControl
              label="Adjacent Station Amplitude"
              value={adjacentAmplitude}
              min={0}
              max={1.8}
              step={0.1}
              unit="V"
              onChange={setAdjacentAmplitude}
            />
            <SliderControl
              label="Image Station Amplitude (at f_img)"
              value={imageAmplitude}
              min={0}
              max={1.8}
              step={0.1}
              unit="V"
              onChange={setImageAmplitude}
            />
            {mode === 'am' ? (
              <SliderControl
                label="AM Modulation Index (μ)"
                value={amModIndex}
                min={0.2}
                max={1.0}
                step={0.05}
                unit=""
                onChange={setAmModIndex}
              />
            ) : (
              <SliderControl
                label="FM Deviation (Δf)"
                value={fmDeviationHz}
                min={100}
                max={700}
                step={25}
                unit="Hz"
                onChange={setFmDeviationHz}
              />
            )}
            <SliderControl
              label="Channel SNR"
              value={channelSnrDb}
              min={4}
              max={36}
              step={1}
              unit="dB"
              disabled={!noiseEnabled}
              onChange={setChannelSnrDb}
            />
            <SliderControl
              label="Path Loss (α)"
              value={attenuationDb}
              min={0}
              max={20}
              step={1}
              unit="dB"
              onChange={setAttenuationDb}
            />
            <div className="flex items-center justify-between text-xs">
              <label className="inline-flex items-center gap-1.5 text-slate-700">
                <input
                  type="checkbox"
                  checked={noiseEnabled}
                  onChange={(e) => setNoiseEnabled(e.target.checked)}
                />
                Channel AWGN
              </label>
              <label className="inline-flex items-center gap-1.5 text-slate-700">
                <input
                  type="checkbox"
                  checked={agcEnabled}
                  onChange={(e) => setAgcEnabled(e.target.checked)}
                />
                IF AGC Enabled
              </label>
            </div>
          </div>
        </div>

        <div className="xl:col-span-8 space-y-4">
          <SuperhetBlockDiagram
            mode={mode}
            desiredStationFreqHz={desiredStationFreqHz}
            adjacentStationFreqHz={desiredStationFreqHz + 1400}
            receiverTuneFreqHz={receiverTuneFreqHz}
            ifFrequencyHz={ifFrequencyHz}
            localOscillatorFreqHz={result.localOscillatorFreqHz}
            imageFreqHz={result.imageFreqHz}
            rfPreselectorBwHz={rfPreselectorBwHz}
            ifFilterBwHz={effectiveIfBwHz}
            desiredInIfHz={result.desiredInIfHz}
            imageInIfHz={result.imageInIfHz}
            adjacentInIfHz={result.adjacentInIfHz}
            imageRejectionRatioDb={result.imageRejectionRatioDb}
            adjacentRejectionDb={result.adjacentRejectionDb}
            agcEnabled={agcEnabled}
            imageLeaks={imageLeaks}
            correlation={result.reconstructionCorrelation}
          />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <SignalPlot
              title="1. Antenna RF Input vs RF Preselector Output Spectrum"
              subtitle={`Tuned = ${receiverTuneFreqHz} Hz · Adjacent = ${desiredStationFreqHz + 1400} Hz · Image = ${fImage} Hz`}
              description="Shows all broadcast stations at the antenna (black) overlaid with the RF Preselector BPF output (blue). Widening the RF filter lets the image station pass into the mixer."
              xLabel="Frequency (Hz)"
              yLabel="Magnitude (V)"
              defaultXRange={[1500, Math.min(20000, fImage + 2500)]}
              height={240}
              traces={[
                {
                  id: 'rf_in',
                  label: 'Antenna Composite RF',
                  x: result.rfInputSpectrum.frequencies,
                  y: result.rfInputSpectrum.magnitudes,
                  color: '#0F172A',
                  lineWidth: 1.5,
                },
                {
                  id: 'rf_pre',
                  label: 'After RF Preselector BPF',
                  x: result.rfPreselectorSpectrum.frequencies,
                  y: result.rfPreselectorSpectrum.magnitudes,
                  color: '#0284C7',
                  lineWidth: 1.8,
                },
              ]}
            />

            <SignalPlot
              title="2. Fixed IF Bandpass Filter Output Spectrum"
              subtitle={`f_IF = ${ifFrequencyHz} Hz · f_LO = ${fLo} Hz · IRR = ${result.imageRejectionRatioDb.toFixed(1)} dB`}
              description="After mixing with f_LO = f_tune + f_IF, the desired station translates cleanly to f_IF. Any unrejected image energy at f_img folds directly onto the same f_IF!"
              xLabel="Frequency (Hz)"
              yLabel="Magnitude (V)"
              defaultXRange={[0, Math.max(5000, ifFrequencyHz * 2.5)]}
              height={240}
              traces={[
                {
                  id: 'if_spec',
                  label: 'IF Bandpass Output',
                  x: result.ifOutputSpectrum.frequencies,
                  y: result.ifOutputSpectrum.magnitudes,
                  color: '#7C3AED',
                  lineWidth: 1.8,
                },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <SignalPlot
              title="3. Recovered Baseband Message vs Desired Station m(t)"
              subtitle={`Correlation r = ${result.reconstructionCorrelation.toFixed(4)} · RMSE = ${result.reconstructionRmse.toFixed(4)} V`}
              description="Overlays the transmitted 120 Hz desired station message against the complete superheterodyne receiver output. Image bleed-through injects 320 Hz interference."
              xLabel="Time (s)"
              yLabel="Amplitude (V)"
              defaultXRange={[0.005, 0.045]}
              height={235}
              traces={[
                {
                  id: 'm_des',
                  label: `Desired Message (${desiredWaveform.replace('_', ' ')}, 120 Hz)`,
                  x: result.desiredMessage.time,
                  y: result.desiredMessage.samples,
                  color: '#0F172A',
                  lineWidth: 2,
                },
                {
                  id: 'm_rec',
                  label: 'Receiver Output m̂(t)',
                  x: result.demodulatedOutput.time,
                  y: result.demodulatedOutput.samples,
                  color: '#059669',
                  dashed: true,
                  lineWidth: 1.9,
                },
              ]}
            />

            <SignalPlot
              title="4. Demodulated Baseband Output Spectrum"
              subtitle="Desired tone (120 Hz) vs image bleed-through (320 Hz)"
              description="Reveals whether the 320 Hz image interference tone survived into the final audio output when the RF preselector filter was too wide."
              xLabel="Frequency (Hz)"
              yLabel="Magnitude (V)"
              defaultXRange={[0, 700]}
              height={235}
              traces={[
                {
                  id: 'dem_spec',
                  label: 'Recovered Baseband |M̂(f)|',
                  x: result.demodSpectrum.frequencies,
                  y: result.demodSpectrum.magnitudes,
                  color: '#0284C7',
                  stem: true,
                  lineWidth: 1.8,
                },
              ]}
            />
          </div>

          <MeasurementsPanel
            title="Superheterodyne Frequency Plan & Selectivity Metrics"
            rows={[
              {
                label: 'Local Oscillator Frequency (f_LO = f_tune + f_IF)',
                measured: `${result.localOscillatorFreqHz.toFixed(0)} Hz (high-side injection)`,
              },
              {
                label: 'Image Frequency (f_image = f_tune + 2·f_IF)',
                measured: `${result.imageFreqHz.toFixed(0)} Hz → mixes to |f_image − f_LO| = ${result.imageInIfHz.toFixed(0)} Hz`,
              },
              {
                label: 'Image Rejection Ratio (IRR)',
                measured: `${result.imageRejectionRatioDb.toFixed(2)} dB`,
              },
              {
                label: 'Adjacent Channel Rejection',
                measured: `${result.adjacentRejectionDb.toFixed(2)} dB (mixes to ${result.adjacentInIfHz.toFixed(0)} Hz before IF filter)`,
              },
              {
                label: 'Recovered Message Fidelity',
                measured: `r = ${result.reconstructionCorrelation.toFixed(4)} · RMSE = ${result.reconstructionRmse.toFixed(4)} V`,
              },
            ]}
          />
        </div>
      </div>
    </div>
  );
};
