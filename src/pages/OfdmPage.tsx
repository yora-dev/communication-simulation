import React, { useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { BlockDiagramCard } from '../components/BlockDiagramCard';
import { ConstellationPlot } from '../components/ConstellationPlot';
import { SelectControl, SliderControl } from '../components/ControlDeck';
import { MeasurementsPanel } from '../components/MeasurementsPanel';
import { SignalPlot } from '../components/SignalPlot';
import { runOfdmSimulation, type OfdmSubcarrierMod } from '../digital/ofdm';

const SUBCARRIER_COLORS = ['#0284C7', '#059669', '#D97706', '#7C3AED', '#DC2626', '#0F172A'];

export const OfdmPage: React.FC = () => {
  const [numSubcarriers, setNumSubcarriers] = useState(16);
  const [subcarrierMod, setSubcarrierMod] = useState<OfdmSubcarrierMod>('qpsk');
  const [subcarrierSpacingHz, setSubcarrierSpacingHz] = useState(1000);
  const [cpSamples, setCpSamples] = useState(4);
  const [ebN0Db, setEbN0Db] = useState(10);
  const [noiseEnabled, setNoiseEnabled] = useState(true);
  const [seed, setSeed] = useState(42);

  const maxCp = Math.floor(numSubcarriers / 2);
  const effectiveCp = Math.min(cpSamples, maxCp);

  const handleReset = () => {
    setNumSubcarriers(16);
    setSubcarrierMod('qpsk');
    setSubcarrierSpacingHz(1000);
    setCpSamples(4);
    setEbN0Db(10);
    setNoiseEnabled(true);
    setSeed(42);
  };

  const result = useMemo(
    () =>
      runOfdmSimulation({
        numSubcarriers,
        subcarrierMod,
        subcarrierSpacingHz,
        cyclicPrefixSamples: effectiveCp,
        ebN0Db,
        noiseEnabled,
        seed,
        numOfdmSymbols: 64,
      }),
    [numSubcarriers, subcarrierMod, subcarrierSpacingHz, effectiveCp, ebN0Db, noiseEnabled, seed]
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg px-4 py-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            Chapter 5D: Introductory OFDM (IFFT Synthesis & FFT Demodulation)
          </h1>
          <p className="text-xs text-slate-500">
            Orthogonal subcarriers · Cyclic prefix · Sinc spectral orthogonality · PAPR & AWGN
            constellation recovery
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
        title="OFDM Transceiver Block Diagram (IFFT Synthesis, Cyclic Prefix & FFT Recovery)"
        subtitle="Maps bits to parallel subcarriers, transforms to time domain via N-point IFFT, guards with CP, and recovers via FFT"
        rightBadge={`N_sc = ${numSubcarriers} ${subcarrierMod.toUpperCase()} · CP = ${effectiveCp} (${result.cpOverheadPercent.toFixed(1)}%) · BW = ${result.totalBandwidthHz} Hz`}
        defaultSelectedId="of_ifft"
        nodes={[
          {
            id: 'of_map',
            title: `${subcarrierMod.toUpperCase()} + S/P`,
            metric: `${numSubcarriers} subcarriers`,
            subtext: `Δf = ${subcarrierSpacingHz} Hz`,
            formula: 'X[0 … N−1]',
            glyph: 'constellation',
            tone: 'slate',
            arrowLabel: 'X[k]',
            arrowSubLabel: `N=${numSubcarriers}`,
            detailTitle: '1. Bit Mapping & Serial-to-Parallel Conversion',
            detailText: `Maps incoming bits into ${numSubcarriers} parallel ${subcarrierMod.toUpperCase()} frequency-domain subcarrier symbols X[0…${numSubcarriers - 1}].`,
          },
          {
            id: 'of_ifft',
            title: `${numSubcarriers}-pt IFFT`,
            metric: `T_u = ${result.usefulSymbolDurationMs.toFixed(2)} ms`,
            subtext: 'Orthogonal Sum',
            formula: 'x[n] = (1/N)Σ X[k]e^(j2πkn/N)',
            glyph: 'ifft',
            tone: 'sky',
            arrowLabel: 'x[n]',
            arrowSubLabel: `Δf=${subcarrierSpacingHz}Hz`,
            detailTitle: '2. Inverse FFT Multicarrier Modulator',
            detailText: `Synthesizes composite time-domain waveform x[n] by summing ${numSubcarriers} orthogonal subcarriers spaced by Δf = 1/T_u = ${subcarrierSpacingHz} Hz.`,
          },
          {
            id: 'of_cp',
            title: `Add CP + AWGN`,
            metric: `+${effectiveCp} smp CP`,
            subtext: noiseEnabled ? `Eb/N0 ${ebN0Db} dB` : 'Noise OFF',
            formula: `T_sym = ${result.totalSymbolDurationMs.toFixed(2)} ms`,
            glyph: 'delay',
            tone: noiseEnabled ? 'amber' : 'violet',
            arrowLabel: 'r[n]',
            arrowSubLabel: `CP ${result.cpOverheadPercent.toFixed(0)}%`,
            detailTitle: '3. Cyclic Prefix Insertion & AWGN Channel',
            detailText: `Prepends the last ${effectiveCp} samples (${result.cpDurationMs.toFixed(3)} ms, ${result.cpOverheadPercent.toFixed(1)}% overhead) to form guard interval [-T_CP, 0) before AWGN.`,
          },
          {
            id: 'of_fft',
            title: `Strip CP + FFT`,
            metric: `${numSubcarriers}-pt FFT`,
            subtext: `PAPR ${result.paprDb.toFixed(1)} dB`,
            formula: 'Y[k] = Σ r[n]e^(-j2πkn/N)',
            glyph: 'fft',
            tone: 'violet',
            arrowLabel: 'Y[k]',
            arrowSubLabel: 'ICI-free',
            detailTitle: '4. Cyclic Prefix Removal & FFT Demodulator',
            detailText: `Discards the ${effectiveCp}-sample CP and takes ${numSubcarriers}-point FFT over [0, T_u) to separate all subcarriers without inter-carrier interference.`,
          },
          {
            id: 'of_demap',
            title: 'P/S & Demap',
            metric: `BER ${(result.measuredBer * 100).toFixed(2)}%`,
            subtext: `${result.bitErrors} bit errs`,
            formula: `${(result.dataBitRateBps / 1000).toFixed(1)} kbps net`,
            glyph: 'encoder',
            tone: 'emerald',
            detailTitle: '5. Subcarrier Decision & Bit Recovery',
            detailText: `Decodes received constellation symbols Y[k] across 64 OFDM symbols (${result.totalBits} total bits tested).`,
          },
        ]}
      />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-4 space-y-4 bg-white border border-slate-200 rounded-lg p-4">
          <SelectControl
            label="Number of Subcarriers (N_sc = FFT Size)"
            value={String(numSubcarriers)}
            onChange={(v) => setNumSubcarriers(parseInt(v, 10))}
            options={[
              { value: '4', label: '4 Subcarriers' },
              { value: '8', label: '8 Subcarriers' },
              { value: '16', label: '16 Subcarriers' },
              { value: '32', label: '32 Subcarriers' },
            ]}
          />

          <SelectControl
            label="Subcarrier Modulation"
            value={subcarrierMod}
            onChange={setSubcarrierMod}
            options={[
              { value: 'bpsk', label: 'BPSK (1 bit / subcarrier)' },
              { value: 'qpsk', label: 'QPSK (2 bits / subcarrier)' },
            ]}
          />

          <SliderControl
            label="Subcarrier Spacing (Δf)"
            value={subcarrierSpacingHz}
            min={250}
            max={4000}
            step={250}
            unit="Hz"
            onChange={setSubcarrierSpacingHz}
            hint={`Useful symbol T_u = 1/Δf = ${result.usefulSymbolDurationMs.toFixed(3)} ms · Total BW = ${result.totalBandwidthHz} Hz`}
          />

          <SliderControl
            label="Cyclic Prefix Length (N_CP samples)"
            value={effectiveCp}
            min={0}
            max={maxCp}
            step={1}
            unit="smp"
            onChange={setCpSamples}
            hint={`CP duration = ${result.cpDurationMs.toFixed(3)} ms (${result.cpOverheadPercent.toFixed(1)}% overhead)`}
          />

          <div className="pt-3 border-t border-slate-200 space-y-3">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={noiseEnabled}
                onChange={(e) => setNoiseEnabled(e.target.checked)}
              />
              Enable Complex Baseband AWGN
            </label>

            <SliderControl
              label="Channel Eb / N0"
              value={ebN0Db}
              min={0}
              max={18}
              step={0.5}
              unit="dB"
              disabled={!noiseEnabled}
              onChange={setEbN0Db}
            />

            <div className="flex items-center gap-2">
              <label className="text-xs font-medium text-slate-700 shrink-0">PRNG Seed:</label>
              <input
                type="number"
                value={seed}
                onChange={(e) => setSeed(parseInt(e.target.value, 10) || 1)}
                className="w-20 px-2 py-1 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded"
              />
              <button
                type="button"
                onClick={() => setSeed((s) => s + 1)}
                className="px-2.5 py-1 text-xs font-medium border border-slate-200 rounded hover:bg-slate-50"
              >
                New Seed
              </button>
            </div>
          </div>

          <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed space-y-1.5">
            <div className="font-semibold text-slate-900">
              Simplified Introductory Model Scope
            </div>
            <ul className="list-disc pl-4 space-y-1 text-[11px] text-slate-600">
              {result.limitationsNote.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          </div>
        </div>

        <div className="xl:col-span-8 space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <SignalPlot
              title="OFDM Time-Domain Symbol (IFFT Output + Cyclic Prefix)"
              subtitle={`t < 0: Cyclic Prefix (${effectiveCp} samples) · t ≥ 0: Useful Symbol T_u = ${result.usefulSymbolDurationMs.toFixed(2)} ms`}
              description="Plots the composite baseband OFDM waveform formed by summing all orthogonal subcarriers via IFFT. Notice how negative time t ∈ [-T_CP, 0) copies the tail of the useful symbol [0, T_u) and how constructive peaks elevate PAPR."
              xLabel="Time Relative to Useful Start (s)"
              yLabel="Amplitude (V)"
              height={240}
              traces={[
                {
                  id: 'ofdm_re',
                  label: 'In-Phase Re{x(t)}',
                  x: result.combinedRealWaveform.time,
                  y: result.combinedRealWaveform.samples,
                  color: '#0284C7',
                  lineWidth: 2,
                },
                {
                  id: 'ofdm_im',
                  label: 'Quadrature Im{x(t)}',
                  x: result.combinedImagWaveform.time,
                  y: result.combinedImagWaveform.samples,
                  color: '#D97706',
                  dashed: true,
                  lineWidth: 1.4,
                },
              ]}
            />

            <SignalPlot
              title="Individual Orthogonal Subcarriers (First 4 Bins)"
              subtitle={`Exact integer cycle counts k = 0, 1, 2, 3 inside T_u = 1/Δf`}
              description="Overlays the first four subcarrier sinusoids (scaled for visibility) prior to summation. Because each subcarrier completes an exact integer number of cycles in T_u, their inner products vanish in the receiver FFT."
              xLabel="Time Relative to Useful Start (s)"
              yLabel="Scaled Subcarrier (V)"
              height={240}
              traces={result.subcarrierWaveforms.map((w, idx) => ({
                id: `sub_${idx}`,
                label: w.label,
                x: w.time,
                y: w.samples,
                color: SUBCARRIER_COLORS[idx % SUBCARRIER_COLORS.length],
                lineWidth: 1.5,
              }))}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <SignalPlot
              title="Frequency-Domain Subcarrier Orthogonality (Sinc Spectra)"
              subtitle={`Subcarrier spacing Δf = ${subcarrierSpacingHz} Hz · Peak-to-null alignment`}
              description="Illustrates the |sinc((f - k·Δf)/Δf)| frequency response of a rectangular-windowed OFDM symbol. Every subcarrier peak at k·Δf coincides with zero-crossings of all neighboring subcarriers, permitting overlapping spectra with zero inter-carrier interference."
              xLabel="Frequency (Hz)"
              yLabel="Normalized |Sinc|"
              yZeroLine={false}
              height={270}
              traces={result.orthogonalityCurves.map((c, idx) => ({
                id: `sinc_${c.subcarrierIndex}`,
                label: `k=${c.subcarrierIndex} (${c.subcarrierIndex * subcarrierSpacingHz} Hz)`,
                x: result.orthogonalityFreqGridHz,
                y: c.magnitudes,
                color: SUBCARRIER_COLORS[idx % SUBCARRIER_COLORS.length],
                lineWidth: 1.6,
              }))}
            />

            <ConstellationPlot
              title={`Recovered FFT Subcarrier Constellation (${subcarrierMod.toUpperCase()})`}
              subtitle={`${result.totalBits} bits across 64 OFDM symbols · BER = ${result.measuredBer.toExponential(3)}`}
              description="Plots the complex FFT output Y[k] after cyclic prefix removal. Under AWGN, each subcarrier symbol clusters around its ideal BPSK/QPSK constellation point."
              idealPoints={result.idealConstellation}
              receivedPoints={result.receivedConstellation}
              decisionThresholds={[0]}
              height={270}
            />
          </div>

          <MeasurementsPanel
            title="OFDM System & Link Performance"
            showTheoreticalColumn
            rows={[
              {
                label: 'Subcarriers (N_sc) / Modulation',
                measured: `${numSubcarriers} subcarriers · ${subcarrierMod.toUpperCase()} (${subcarrierMod === 'bpsk' ? 1 : 2} bits/subcarrier)`,
              },
              {
                label: 'Symbol Timing (T_u + T_CP = T_sym)',
                measured: `${result.usefulSymbolDurationMs.toFixed(3)} + ${result.cpDurationMs.toFixed(3)} = ${result.totalSymbolDurationMs.toFixed(3)} ms (${result.cpOverheadPercent.toFixed(1)}% CP overhead)`,
              },
              {
                label: 'Occupied Bandwidth & Aggregate Bit Rate',
                measured: `BW = ${(result.totalBandwidthHz / 1000).toFixed(2)} kHz · R_b = ${(result.dataBitRateBps / 1000).toFixed(2)} kbps`,
              },
              {
                label: 'Peak-to-Average Power Ratio (PAPR)',
                measured: `${result.paprDb.toFixed(2)} dB`,
              },
              {
                label: 'Simulated OFDM Bit Error Rate (64 symbols)',
                theoretical: noiseEnabled ? result.theoreticalBer.toExponential(3) : '0.000e+0',
                measured: `${result.measuredBer.toExponential(3)} (${result.bitErrors} / ${result.totalBits} errors)`,
              },
            ]}
          />

          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <h3 className="text-sm font-semibold text-slate-900 mb-2">
              OFDM Symbol #0 Subcarrier Demapping Table (First {Math.min(16, numSubcarriers)} Bins)
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 text-left">
                    <th className="py-1.5 pr-3 font-medium">Bin k</th>
                    <th className="py-1.5 px-3 font-medium text-right">f_k (Hz)</th>
                    <th className="py-1.5 px-3 font-medium text-right">Tx Bits</th>
                    <th className="py-1.5 px-3 font-medium text-right">Tx X[k]</th>
                    <th className="py-1.5 px-3 font-medium text-right">Rx FFT Y[k]</th>
                    <th className="py-1.5 pl-3 font-medium text-right">Rx Bits</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {result.firstSymbolSubcarriers.slice(0, 16).map((row) => (
                    <tr key={row.index} className={row.bitError ? 'bg-rose-50/70' : ''}>
                      <td className="py-1.5 pr-3 text-slate-600">{row.index}</td>
                      <td className="py-1.5 px-3 text-right">{row.freqHz}</td>
                      <td className="py-1.5 px-3 text-right font-semibold text-slate-900">
                        {row.txBits}
                      </td>
                      <td className="py-1.5 px-3 text-right text-slate-600">
                        {row.txI.toFixed(2)} {row.txQ >= 0 ? '+' : '-'} j{Math.abs(row.txQ).toFixed(2)}
                      </td>
                      <td className="py-1.5 px-3 text-right text-slate-700">
                        {row.rxI.toFixed(2)} {row.rxQ >= 0 ? '+' : '-'} j{Math.abs(row.rxQ).toFixed(2)}
                      </td>
                      <td
                        className={`py-1.5 pl-3 text-right font-semibold ${
                          row.bitError ? 'text-rose-700' : 'text-emerald-700'
                        }`}
                      >
                        {row.rxBits}
                        {row.bitError ? ' (ERR)' : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
