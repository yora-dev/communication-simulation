import React, { useEffect, useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { runEndToEndSimulation } from '../channel/endToEnd';
import { SliderControl, ValidationBanner } from '../components/ControlDeck';
import { SignalPlot } from '../components/SignalPlot';
import { validateSamplingParameters } from '../utils/validation';

export interface ComparePreset {
  carrierFrequency?: number;
  messageFrequency?: number;
  amModulationIndex?: number;
  fmFrequencyDeviationHz?: number;
  attenuationDb?: number;
  snrDb?: number;
  seed?: number;
}

export const ComparePage: React.FC<{ preset?: ComparePreset | null }> = ({ preset }) => {
  const [carrierFrequency, setCarrierFrequency] = useState(1500);
  const [messageFrequency, setMessageFrequency] = useState(100);
  const [amModulationIndex, setAmModulationIndex] = useState(0.8);
  const [fmFrequencyDeviationHz, setFmFrequencyDeviationHz] = useState(400);
  const [attenuationDb, setAttenuationDb] = useState(6);
  const [snrDb, setSnrDb] = useState(10);
  const [seed, setSeed] = useState(42);
  const [samplingRate] = useState(20000);
  const [duration] = useState(0.08);

  useEffect(() => {
    if (!preset) return;
    if (preset.carrierFrequency !== undefined) setCarrierFrequency(preset.carrierFrequency);
    if (preset.messageFrequency !== undefined) setMessageFrequency(preset.messageFrequency);
    if (preset.amModulationIndex !== undefined) setAmModulationIndex(preset.amModulationIndex);
    if (preset.fmFrequencyDeviationHz !== undefined)
      setFmFrequencyDeviationHz(preset.fmFrequencyDeviationHz);
    if (preset.attenuationDb !== undefined) setAttenuationDb(preset.attenuationDb);
    if (preset.snrDb !== undefined) setSnrDb(preset.snrDb);
    if (preset.seed !== undefined) setSeed(preset.seed);
  }, [preset]);

  const handleReset = () => {
    setCarrierFrequency(1500);
    setMessageFrequency(100);
    setAmModulationIndex(0.8);
    setFmFrequencyDeviationHz(400);
    setAttenuationDb(6);
    setSnrDb(10);
    setSeed(42);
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

  const comparison = useMemo(() => {
    if (hasFatal) return null;
    const am = runEndToEndSimulation({
      waveform: 'sinusoid',
      messageAmplitude: 1.0,
      messageFrequency,
      modulationType: 'am_conventional',
      carrierAmplitude: 1.0,
      carrierFrequency,
      amModulationIndex,
      fmFrequencyDeviationHz,
      attenuationDb,
      snrDb,
      noiseEnabled: true,
      seed,
      samplingRate,
      duration,
    });

    const fm = runEndToEndSimulation({
      waveform: 'sinusoid',
      messageAmplitude: 1.0,
      messageFrequency,
      modulationType: 'fm',
      carrierAmplitude: 1.0,
      carrierFrequency,
      amModulationIndex,
      fmFrequencyDeviationHz,
      attenuationDb,
      snrDb,
      noiseEnabled: true,
      seed,
      samplingRate,
      duration,
    });

    return { am, fm };
  }, [
    hasFatal,
    messageFrequency,
    carrierFrequency,
    amModulationIndex,
    fmFrequencyDeviationHz,
    attenuationDb,
    snrDb,
    seed,
    samplingRate,
    duration,
  ]);

  const beta = fmFrequencyDeviationHz / messageFrequency;
  const amEfficiency =
    ((amModulationIndex * amModulationIndex) / 2 / (1 + (amModulationIndex * amModulationIndex) / 2)) *
    100;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg px-4 py-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            AM vs FM System Comparison
          </h1>
          <p className="text-xs text-slate-500">
            Matched message, carrier, channel attenuation, and AWGN seed comparing bandwidth,
            efficiency, and receiver fidelity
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

      <ValidationBanner messages={validationIssues} />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-4 space-y-4 bg-white border border-slate-200 rounded-lg p-4">
          <SliderControl
            label="Message Frequency (f_m)"
            value={messageFrequency}
            min={30}
            max={300}
            step={10}
            unit="Hz"
            onChange={setMessageFrequency}
          />
          <SliderControl
            label="Carrier Frequency (f_c)"
            value={carrierFrequency}
            min={600}
            max={3500}
            step={50}
            unit="Hz"
            onChange={setCarrierFrequency}
          />
          <SliderControl
            label="AM Modulation Index (μ)"
            value={amModulationIndex}
            min={0.2}
            max={1.4}
            step={0.05}
            unit=""
            onChange={setAmModulationIndex}
          />
          <SliderControl
            label="FM Deviation (Δf)"
            value={fmFrequencyDeviationHz}
            min={50}
            max={800}
            step={10}
            unit="Hz"
            onChange={setFmFrequencyDeviationHz}
            hint={`FM index β = Δf / f_m = ${beta.toFixed(2)}`}
          />

          <div className="pt-3 border-t border-slate-200 space-y-3">
            <SliderControl
              label="Shared Channel Attenuation"
              value={attenuationDb}
              min={0}
              max={20}
              step={1}
              unit="dB"
              onChange={setAttenuationDb}
            />
            <SliderControl
              label="Shared Channel SNR"
              value={snrDb}
              min={-2}
              max={30}
              step={1}
              unit="dB"
              onChange={setSnrDb}
            />
            <SliderControl
              label="Shared AWGN Seed"
              value={seed}
              min={1}
              max={500}
              step={1}
              unit=""
              onChange={setSeed}
            />
          </div>

          <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1.5 leading-relaxed">
            <div className="font-semibold text-slate-900">Engineering Trade-Offs</div>
            <p>
              Neither modulation scheme is universally superior. <strong>Conventional AM</strong>{' '}
              conserves spectrum (<span className="font-mono">2f_m</span>) and uses an inexpensive
              envelope detector, but wastes power in the carrier and is sensitive to amplitude noise.
            </p>
            <p>
              <strong>Wideband FM</strong> resists amplitude noise and nonlinearity thanks to its
              constant envelope and trading bandwidth (<span className="font-mono">2(Δf+f_m)</span>)
              for SNR gain above threshold, at the cost of wider spectrum and more complex
              phase/frequency discrimination.
            </p>
          </div>
        </div>

        <div className="xl:col-span-8 space-y-4">
          {comparison && (
            <>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <SignalPlot
                  title="Transmitted Waveforms: AM vs FM"
                  subtitle={`AM μ = ${amModulationIndex.toFixed(2)} · FM Δf = ${fmFrequencyDeviationHz} Hz (β = ${beta.toFixed(2)})`}
                  description="Contrasts the amplitude-varying envelope of Conventional AM (blue) with the constant-amplitude, frequency-varying FM carrier (amber) carrying the exact same message."
                  xLabel="Time (s)"
                  yLabel="Amplitude (V)"
                  defaultXRange={[0, 0.02]}
                  traces={[
                    {
                      id: 'am_tx',
                      label: 'Conventional AM s_AM(t)',
                      x: comparison.am.transmitted.time,
                      y: comparison.am.transmitted.samples,
                      color: '#0284C7',
                      lineWidth: 1.4,
                    },
                    {
                      id: 'fm_tx',
                      label: 'FM s_FM(t)',
                      x: comparison.fm.transmitted.time,
                      y: comparison.fm.transmitted.samples,
                      color: '#D97706',
                      lineWidth: 1.3,
                    },
                  ]}
                  height={230}
                />

                <SignalPlot
                  title="Transmitted Spectra: AM (2f_m) vs FM (Carson)"
                  subtitle={`AM BW = ${comparison.am.bandwidthEstimateHz.toFixed(0)} Hz · FM Carson BW = ${comparison.fm.bandwidthEstimateHz.toFixed(0)} Hz`}
                  description="Shows how AM concentrates power into three narrow lines (fc and fc ± fm) while FM distributes constant carrier power across a wider set of Bessel sidebands."
                  xLabel="Frequency (Hz)"
                  yLabel="Magnitude (V)"
                  defaultXRange={[
                    Math.max(0, carrierFrequency - comparison.fm.bandwidthEstimateHz * 0.8),
                    Math.min(
                      samplingRate / 2,
                      carrierFrequency + comparison.fm.bandwidthEstimateHz * 0.8
                    ),
                  ]}
                  traces={[
                    {
                      id: 'am_sp',
                      label: 'AM Spectrum',
                      x: comparison.am.transmittedSpectrum.frequencies,
                      y: comparison.am.transmittedSpectrum.magnitudes,
                      color: '#0284C7',
                      lineWidth: 1.8,
                    },
                    {
                      id: 'fm_sp',
                      label: 'FM Spectrum',
                      x: comparison.fm.transmittedSpectrum.frequencies,
                      y: comparison.fm.transmittedSpectrum.magnitudes,
                      color: '#D97706',
                      lineWidth: 1.5,
                    },
                  ]}
                  height={230}
                />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <SignalPlot
                  title="Noisy Channel Outputs: r_AM(t) vs r_FM(t)"
                  subtitle={`Shared Loss = ${attenuationDb} dB · Target SNR = ${snrDb} dB · Seed = ${seed}`}
                  description="Shows both modulated waveforms after passing through identical path loss and AWGN noise calibrated to each signal's post-attenuation power."
                  xLabel="Time (s)"
                  yLabel="Amplitude (V)"
                  defaultXRange={[0, 0.02]}
                  traces={[
                    {
                      id: 'am_rx',
                      label: 'AM Channel Output',
                      x: comparison.am.received.time,
                      y: comparison.am.received.samples,
                      color: '#0284C7',
                      lineWidth: 1.3,
                    },
                    {
                      id: 'fm_rx',
                      label: 'FM Channel Output',
                      x: comparison.fm.received.time,
                      y: comparison.fm.received.samples,
                      color: '#D97706',
                      lineWidth: 1.3,
                    },
                  ]}
                  height={230}
                />

                <SignalPlot
                  title="Recovered Baseband Messages vs Original m(t)"
                  subtitle={`AM r = ${comparison.am.reconstructionCorrelation.toFixed(3)} · FM r = ${comparison.fm.reconstructionCorrelation.toFixed(3)}`}
                  description="Compares the AM envelope-detected output and FM demodulated output directly against the original message m(t) to evaluate noise immunity under identical SNR."
                  xLabel="Time (s)"
                  yLabel="Amplitude (V)"
                  traces={[
                    {
                      id: 'orig',
                      label: 'Original Message m(t)',
                      x: comparison.am.message.time,
                      y: comparison.am.message.samples,
                      color: '#0F172A',
                      lineWidth: 2,
                    },
                    {
                      id: 'am_rec',
                      label: `AM Recovered (r=${comparison.am.reconstructionCorrelation.toFixed(3)})`,
                      x: comparison.am.recovered.time,
                      y: comparison.am.recovered.samples,
                      color: '#0284C7',
                      dashed: true,
                      lineWidth: 1.8,
                    },
                    {
                      id: 'fm_rec',
                      label: `FM Recovered (r=${comparison.fm.reconstructionCorrelation.toFixed(3)})`,
                      x: comparison.fm.recovered.time,
                      y: comparison.fm.recovered.samples,
                      color: '#059669',
                      lineWidth: 1.8,
                    },
                  ]}
                  height={230}
                />
              </div>

              {/* Quantitative Comparison Table */}
              <div className="bg-white border border-slate-200 rounded-lg p-4">
                <h3 className="text-sm font-semibold text-slate-900 mb-3">
                  Side-by-Side System Metrics
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 text-left">
                        <th className="py-2 pr-3 font-medium">System Metric</th>
                        <th className="py-2 px-3 font-medium text-right">Conventional AM</th>
                        <th className="py-2 pl-3 font-medium text-right">Frequency Modulation (FM)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      <tr>
                        <td className="py-2 pr-3 font-sans font-medium text-slate-700">
                          Bandwidth Estimate
                        </td>
                        <td className="py-2 px-3 text-right text-sky-700">
                          {comparison.am.bandwidthEstimateHz.toFixed(0)} Hz (2f_m)
                        </td>
                        <td className="py-2 pl-3 text-right text-amber-700">
                          {comparison.fm.bandwidthEstimateHz.toFixed(0)} Hz (Carson)
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2 pr-3 font-sans font-medium text-slate-700">
                          Envelope & Power Efficiency
                        </td>
                        <td className="py-2 px-3 text-right text-slate-800">
                          Varying envelope · η = {amEfficiency.toFixed(1)}%
                        </td>
                        <td className="py-2 pl-3 text-right text-slate-800">
                          Constant envelope (100% carrier utilization)
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2 pr-3 font-sans font-medium text-slate-700">
                          Measured Channel SNR
                        </td>
                        <td className="py-2 px-3 text-right text-slate-800">
                          {comparison.am.channel.measuredSnrDb.toFixed(2)} dB
                        </td>
                        <td className="py-2 pl-3 text-right text-slate-800">
                          {comparison.fm.channel.measuredSnrDb.toFixed(2)} dB
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2 pr-3 font-sans font-medium text-slate-700">
                          Reconstruction Correlation (r)
                        </td>
                        <td className="py-2 px-3 text-right font-semibold text-slate-900">
                          {comparison.am.reconstructionCorrelation.toFixed(4)}
                        </td>
                        <td className="py-2 pl-3 text-right font-semibold text-slate-900">
                          {comparison.fm.reconstructionCorrelation.toFixed(4)}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2 pr-3 font-sans font-medium text-slate-700">
                          Reconstruction RMSE
                        </td>
                        <td className="py-2 px-3 text-right text-slate-800">
                          {comparison.am.reconstructionRmse.toFixed(4)} V
                        </td>
                        <td className="py-2 pl-3 text-right text-slate-800">
                          {comparison.fm.reconstructionRmse.toFixed(4)} V
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2 pr-3 font-sans font-medium text-slate-700">
                          Receiver Complexity
                        </td>
                        <td className="py-2 px-3 text-right font-sans text-slate-600">
                          Low (Envelope detector)
                        </td>
                        <td className="py-2 pl-3 text-right font-sans text-slate-600">
                          Moderate–High (BPF + Limiter + Discriminator)
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
