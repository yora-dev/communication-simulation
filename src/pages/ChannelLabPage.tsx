import React, { useMemo, useState } from 'react';
import { Download, RotateCcw } from 'lucide-react';
import { applyChannelEffects } from '../channel/channel';
import { generateMessageByKind } from '../channel/endToEnd';
import { BlockDiagramCard } from '../components/BlockDiagramCard';
import { SelectControl, SliderControl } from '../components/ControlDeck';
import { MeasurementsPanel } from '../components/MeasurementsPanel';
import { WAVEFORM_OPTIONS } from '../components/ModulatingSourceDeck';
import { SignalPlot } from '../components/SignalPlot';
import { computeSingleSidedSpectrum } from '../dsp/fft';
import { generateWaveformByKind } from '../dsp/generators';
import { modulateAmSignal } from '../modulation/am';
import { modulateFmSignal } from '../modulation/fm';
import type { WaveformKind } from '../types/signal';
import { exportExperimentJson, exportSignalsToCsv } from '../utils/validation';

type ChannelSourceKind = 'sinusoid' | 'am' | 'fm';

export const ChannelLabPage: React.FC = () => {
  const [sourceKind, setSourceKind] = useState<ChannelSourceKind>('am');
  const [waveform, setWaveform] = useState<WaveformKind>('cosine');
  const [dutyCycle, setDutyCycle] = useState(0.3);
  const [carrierAmplitude, setCarrierAmplitude] = useState(1.0);
  const [carrierFreq, setCarrierFreq] = useState(1000);
  const [messageFreq, setMessageFreq] = useState(100);
  const [samplingRate, setSamplingRate] = useState(20000);
  const [duration, setDuration] = useState(0.05);

  const [attenuationDb, setAttenuationDb] = useState(6);
  const [snrDb, setSnrDb] = useState(12);
  const [seed, setSeed] = useState(42);
  const [noiseEnabled, setNoiseEnabled] = useState(true);

  const handleReset = () => {
    setSourceKind('am');
    setWaveform('cosine');
    setDutyCycle(0.3);
    setCarrierAmplitude(1.0);
    setCarrierFreq(1000);
    setMessageFreq(100);
    setSamplingRate(20000);
    setDuration(0.05);
    setAttenuationDb(6);
    setSnrDb(12);
    setSeed(42);
    setNoiseEnabled(true);
  };

  const result = useMemo(() => {
    const inputSignal = (() => {
      if (sourceKind === 'sinusoid') {
        return generateWaveformByKind({
          waveform,
          amplitude: carrierAmplitude,
          frequency: carrierFreq,
          dutyCycle,
          polarity: 'bipolar',
          samplingRate,
          duration,
          label: `Test Signal (${carrierFreq} Hz)`,
        });
      }
      const message = generateMessageByKind({
        waveform,
        amplitude: 1.0,
        frequency: messageFreq,
        dutyCycle,
        samplingRate,
        duration,
      });
      if (sourceKind === 'am') {
        return modulateAmSignal({
          mode: 'conventional',
          carrierAmplitude,
          carrierFrequency: carrierFreq,
          modulationIndex: 0.7,
          message,
        }).modulated;
      }
      return modulateFmSignal({
        carrierAmplitude,
        carrierFrequency: carrierFreq,
        frequencyDeviationHz: 300,
        message,
      }).modulated;
    })();

    const channel = applyChannelEffects(inputSignal, {
      attenuationDb,
      snrDb,
      seed,
      noiseEnabled,
    });

    const inputSpec = computeSingleSidedSpectrum(channel.input);
    const outputSpec = computeSingleSidedSpectrum(channel.output);

    return { channel, inputSpec, outputSpec };
  }, [
    sourceKind,
    waveform,
    dutyCycle,
    carrierAmplitude,
    carrierFreq,
    messageFreq,
    samplingRate,
    duration,
    attenuationDb,
    snrDb,
    seed,
    noiseEnabled,
  ]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg px-4 py-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            Module 4: Communication Channel & AWGN Lab
          </h1>
          <p className="text-xs text-slate-500">
            Decibel path loss G = 10^(-α/20) · Deterministic seeded Box-Muller AWGN · Requested vs
            finite-sample SNR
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
        title="Attenuating AWGN Channel Model: r(t) = G · s(t) + n(t)"
        subtitle="Propagation loss multiplies signal voltage by G before deterministic Box-Muller Gaussian noise adds in"
        rightBadge={`G = ${result.channel.linearGain.toFixed(3)} · SNR_meas = ${Number.isFinite(result.channel.measuredSnrDb) ? result.channel.measuredSnrDb.toFixed(2) + ' dB' : '∞'}`}
        defaultSelectedId="summer"
        nodes={[
          {
            id: 'tx_src',
            title: sourceKind === 'sinusoid' ? `Test (${carrierFreq} Hz)` : `${sourceKind.toUpperCase()} Signal`,
            metric: `P_in = ${result.channel.signalPowerBeforeAtten.toFixed(4)} W`,
            subtext: waveform.replace('_', ' '),
            formula: 'E[s²(t)] = P_in',
            glyph: 'wave',
            tone: 'slate',
            arrowLabel: 's(t)',
            arrowSubLabel: `${result.channel.signalPowerBeforeAtten.toFixed(3)} W`,
            detailTitle: '1. Transmitted Signal s(t)',
            detailText: `Input signal with unattenuated mean-square power P_in = ${result.channel.signalPowerBeforeAtten.toFixed(5)} W.`,
          },
          {
            id: 'atten',
            title: 'Path Loss (× G)',
            metric: `-${attenuationDb.toFixed(1)} dB`,
            subtext: `G = ${result.channel.linearGain.toFixed(3)}`,
            formula: 'G = 10^(-L_dB / 20)',
            glyph: 'amp',
            tone: 'sky',
            arrowLabel: 'G·s(t)',
            arrowSubLabel: `${result.channel.signalPowerAfterAtten.toFixed(3)} W`,
            detailTitle: '2. Linear Propagation Attenuation',
            detailText: `Scales waveform amplitude by G = 10^(-${attenuationDb}/20) = ${result.channel.linearGain.toFixed(4)}, dropping power to ${result.channel.signalPowerAfterAtten.toFixed(5)} W.`,
          },
          {
            id: 'summer',
            title: 'AWGN Summer',
            kind: 'summer',
            metric: noiseEnabled ? `SNR ${snrDb} dB` : 'Noise OFF',
            formula: 'r(t) = G·s(t) + n(t)',
            tone: noiseEnabled ? 'amber' : 'slate',
            arrowLabel: 'r(t)',
            arrowSubLabel: noiseEnabled ? `+ n(t)` : 'clean',
            detailTitle: '3. Additive Channel Summation Node',
            detailText: noiseEnabled
              ? `Sums attenuated signal G·s(t) with zero-mean white Gaussian noise n(t) calibrated to P_s / 10^(SNR/10).`
              : 'Noise disabled: passes attenuated signal G·s(t) cleanly without AWGN.',
          },
          {
            id: 'rx_out',
            title: 'Channel Output',
            metric: `P_n = ${result.channel.noisePowerMeasured.toExponential(2)} W`,
            subtext: Number.isFinite(result.channel.measuredSnrDb) ? `SNR ${result.channel.measuredSnrDb.toFixed(2)} dB` : 'Noise-Free',
            formula: 'SNR = 10log10(P_s/P_n)',
            glyph: 'threshold',
            tone: 'emerald',
            detailTitle: '4. Received Passband Signal r(t)',
            detailText: `Output waveform r(t) = G·s(t) + n(t) entering the receiver front-end.`,
          },
        ]}
        sideBranches={[
          {
            id: 'noise_gen',
            targetNodeId: 'summer',
            title: 'Box-Muller AWGN',
            metric: noiseEnabled ? `Seed #${seed}` : 'Bypassed',
            subtext: noiseEnabled ? `σ = ${Math.sqrt(result.channel.noisePowerMeasured).toFixed(4)} V` : 'σ = 0 V',
            formula: 'n ~ N(0, σ²)',
            glyph: 'noise',
            tone: noiseEnabled ? 'amber' : 'slate',
            detailTitle: 'Seeded Gaussian Noise Generator n(t)',
            detailText: `Generates independent zero-mean Gaussian samples across [0, fs/2] using Mulberry32 PRNG seed ${seed} for reproducible SNR experiments.`,
          },
        ]}
      />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-4 space-y-4 bg-white border border-slate-200 rounded-lg p-4">
          <SelectControl
            label="Transmitted Signal Source"
            value={sourceKind}
            onChange={setSourceKind}
            options={[
              { value: 'am', label: 'Conventional AM Signal (μ = 0.7)' },
              { value: 'fm', label: 'Wideband FM Signal (Δf = 300 Hz)' },
              { value: 'sinusoid', label: 'Unmodulated Test Waveform' },
            ]}
          />

          <SelectControl
            label={sourceKind === 'sinusoid' ? 'Test Waveform Type' : 'Modulating Signal Type'}
            value={waveform}
            onChange={setWaveform}
            options={WAVEFORM_OPTIONS}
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
          {sourceKind !== 'sinusoid' && (
            <SliderControl
              label="Message Frequency (f_m)"
              value={messageFreq}
              min={40}
              max={300}
              step={10}
              unit="Hz"
              onChange={setMessageFreq}
            />
          )}

          <SliderControl
            label="Transmitter Amplitude (A_c)"
            value={carrierAmplitude}
            min={0.5}
            max={5.0}
            step={0.1}
            unit="V"
            onChange={setCarrierAmplitude}
          />
          <SliderControl
            label="Carrier / Tone Frequency"
            value={carrierFreq}
            min={300}
            max={3000}
            step={50}
            unit="Hz"
            onChange={setCarrierFreq}
          />

          <div className="pt-3 border-t border-slate-200 space-y-3">
            <h3 className="text-xs font-semibold text-slate-700">Channel Parameters</h3>
            <SliderControl
              label="Channel Attenuation (α_dB)"
              value={attenuationDb}
              min={0}
              max={30}
              step={0.5}
              unit="dB"
              onChange={setAttenuationDb}
              hint={`Linear amplitude gain G = 10^(-${attenuationDb}/20) = ${result.channel.linearGain.toFixed(4)}`}
            />

            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={noiseEnabled}
                onChange={(e) => setNoiseEnabled(e.target.checked)}
              />
              Enable Additive White Gaussian Noise (AWGN)
            </label>

            <SliderControl
              label="Requested SNR"
              value={snrDb}
              min={-5}
              max={40}
              step={1}
              unit="dB"
              disabled={!noiseEnabled}
              onChange={setSnrDb}
            />

            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">
                Deterministic PRNG Seed
              </label>
              <div className="flex gap-2">
                <input
                  type="number"
                  value={seed}
                  onChange={(e) => setSeed(parseInt(e.target.value, 10) || 1)}
                  className="flex-1 px-2.5 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded"
                />
                <button
                  type="button"
                  onClick={() => setSeed((s) => s + 1)}
                  className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded hover:bg-slate-50"
                >
                  New Seed
                </button>
              </div>
              <p className="text-[11px] text-slate-500">
                Using the same seed produces the exact same noise sequence for reproducible labs.
              </p>
            </div>
          </div>

          <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed">
            <strong>Channel Effect:</strong> Attenuation scales signal amplitude by G while noise is
            referenced to the post-attenuation signal power P_s so SNR remains calibrated. Finite
            sample counts ({result.channel.output.samples.length} pts) cause slight variance between
            requested and measured SNR.
          </div>

          <div className="pt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                exportSignalsToCsv('channel_signals.csv', [
                  result.channel.input,
                  result.channel.attenuated,
                  result.channel.noise,
                  result.channel.output,
                ])
              }
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded"
            >
              <Download className="w-3.5 h-3.5" />
              Channel CSV
            </button>
            <button
              type="button"
              onClick={() =>
                exportExperimentJson('channel_results.json', {
                  attenuationDb,
                  linearGain: result.channel.linearGain,
                  requestedSnrDb: result.channel.requestedSnrDb,
                  measuredSnrDb: result.channel.measuredSnrDb,
                  signalPowerBeforeAtten: result.channel.signalPowerBeforeAtten,
                  signalPowerAfterAtten: result.channel.signalPowerAfterAtten,
                  noisePowerMeasured: result.channel.noisePowerMeasured,
                  seed,
                })
              }
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded"
            >
              <Download className="w-3.5 h-3.5" />
              Results JSON
            </button>
          </div>
        </div>

        <div className="xl:col-span-8 space-y-4">
          <SignalPlot
            title="Channel Input vs Attenuated + AWGN Output"
            subtitle={`Attenuation = ${attenuationDb} dB (G = ${result.channel.linearGain.toFixed(3)}) · Requested SNR = ${snrDb} dB · Measured SNR = ${Number.isFinite(result.channel.measuredSnrDb) ? result.channel.measuredSnrDb.toFixed(2) + ' dB' : '∞'}`}
            description="Overlays the transmitted waveform s(t) (gray) with the channel output r(t) = G·s(t) + n(t) (blue). Notice how decibel attenuation shrinks the signal envelope while AWGN adds random zero-mean fluctuations."
            xLabel="Time (s)"
            yLabel="Amplitude (V)"
            defaultXRange={[0, 0.025]}
            traces={[
              {
                id: 'in',
                label: 'Transmitted s(t)',
                x: result.channel.input.time,
                y: result.channel.input.samples,
                color: '#94A3B8',
                lineWidth: 1.4,
              },
              {
                id: 'out',
                label: 'Channel Output r(t)',
                x: result.channel.output.time,
                y: result.channel.output.samples,
                color: '#0284C7',
                lineWidth: 1.6,
              },
            ]}
            height={260}
          />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <SignalPlot
              title="Isolated AWGN Noise Component n(t)"
              subtitle={`Seed = ${seed} · Measured Noise Power Pn = ${result.channel.noisePowerMeasured.toExponential(3)} V²`}
              description="Displays the standalone zero-mean Gaussian noise sample sequence generated from the active seed. Keeping the seed fixed reproduces the exact same waveform for controlled experiments."
              xLabel="Time (s)"
              yLabel="Noise Amplitude (V)"
              defaultXRange={[0, 0.025]}
              traces={[
                {
                  id: 'noise',
                  label: 'AWGN n(t)',
                  x: result.channel.noise.time,
                  y: result.channel.noise.samples,
                  color: '#DC2626',
                  lineWidth: 1.2,
                },
              ]}
              height={230}
            />

            <SignalPlot
              title="Channel Input vs Output Spectrum (Noise Floor)"
              subtitle="Logarithmic scale (dBV) from DC to 4 kHz"
              description="Compares signal spectral peaks before and after the channel on a dBV scale. White noise raises a flat broadband floor across all frequencies, masking weak spectral components at low SNR."
              xLabel="Frequency (Hz)"
              yLabel="Magnitude (dBV)"
              yZeroLine={false}
              defaultXRange={[0, 4000]}
              traces={[
                {
                  id: 'in_spec',
                  label: 'Input Spectrum (dBV)',
                  x: result.inputSpec.frequencies,
                  y: result.inputSpec.magnitudesDb,
                  color: '#0F172A',
                  lineWidth: 1.4,
                },
                {
                  id: 'out_spec',
                  label: 'Output + AWGN (dBV)',
                  x: result.outputSpec.frequencies,
                  y: result.outputSpec.magnitudesDb,
                  color: '#D97706',
                  lineWidth: 1.3,
                },
              ]}
              height={230}
            />
          </div>

          <MeasurementsPanel
            title="Channel Power & SNR Measurements (1 Ω Reference)"
            showTheoreticalColumn
            rows={[
              {
                label: 'Attenuation Gain (G = 10^(-α/20))',
                theoretical: `${Math.pow(10, -attenuationDb / 20).toFixed(5)}`,
                measured: `${result.channel.linearGain.toFixed(5)} (-${attenuationDb.toFixed(1)} dB)`,
              },
              {
                label: 'Transmitted Signal Power (P_tx)',
                measured: `${result.channel.signalPowerBeforeAtten.toFixed(5)} W`,
              },
              {
                label: 'Attenuated Received Signal Power (P_s)',
                theoretical: `${(result.channel.signalPowerBeforeAtten * result.channel.linearGain ** 2).toFixed(5)} W`,
                measured: `${result.channel.signalPowerAfterAtten.toFixed(5)} W`,
              },
              {
                label: 'AWGN Noise Power (P_n)',
                theoretical: noiseEnabled
                  ? `${(result.channel.signalPowerAfterAtten / Math.pow(10, snrDb / 10)).toExponential(3)} W`
                  : '0 W (Disabled)',
                measured: `${result.channel.noisePowerMeasured.toExponential(3)} W`,
              },
              {
                label: 'Signal-to-Noise Ratio (SNR)',
                theoretical: noiseEnabled ? `${snrDb.toFixed(2)} dB` : '∞ dB',
                measured: Number.isFinite(result.channel.measuredSnrDb)
                  ? `${result.channel.measuredSnrDb.toFixed(2)} dB`
                  : '∞ dB',
              },
            ]}
          />
        </div>
      </div>
    </div>
  );
};
