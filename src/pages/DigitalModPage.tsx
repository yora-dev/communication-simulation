import React, { useMemo, useState } from 'react';
import { RotateCcw, Shuffle } from 'lucide-react';
import { BlockDiagramCard } from '../components/BlockDiagramCard';
import { ConstellationPlot } from '../components/ConstellationPlot';
import { SelectControl, SliderControl, ValidationBanner } from '../components/ControlDeck';
import { MeasurementsPanel } from '../components/MeasurementsPanel';
import { SignalPlot } from '../components/SignalPlot';
import {
  generatePrbsBits,
  getSchemeMetadata,
  parseBitString,
  runDigitalModulation,
  sweepDigitalBerCurve,
  type DigitalModScheme,
} from '../digital/digitalMod';
import type { ValidationMessage } from '../types/signal';

export const DigitalModPage: React.FC = () => {
  const [scheme, setScheme] = useState<DigitalModScheme>('qpsk');
  const [bitString, setBitString] = useState('1011001011100101');
  const [bitRateBps, setBitRateBps] = useState(1000);
  const [carrierFreqHz, setCarrierFreqHz] = useState(2000);
  const [ebN0Db, setEbN0Db] = useState(8);
  const [noiseEnabled, setNoiseEnabled] = useState(true);
  const [burstBits, setBurstBits] = useState(1024);
  const [seed, setSeed] = useState(42);

  const handleReset = () => {
    setScheme('qpsk');
    setBitString('1011001011100101');
    setBitRateBps(1000);
    setCarrierFreqHz(2000);
    setEbN0Db(8);
    setNoiseEnabled(true);
    setBurstBits(1024);
    setSeed(42);
  };

  const parsedBits = useMemo(() => parseBitString(bitString), [bitString]);
  const activeFrameBits = useMemo(
    () => (parsedBits.valid && parsedBits.bits.length > 0 ? parsedBits.bits : [1, 0, 1, 1, 0, 0, 1, 0]),
    [parsedBits]
  );

  const result = useMemo(
    () =>
      runDigitalModulation({
        scheme,
        bitStream: activeFrameBits,
        berBurstLengthBits: burstBits,
        bitRateBps,
        carrierFreqHz,
        ebN0Db,
        noiseEnabled,
        seed,
      }),
    [scheme, activeFrameBits, burstBits, bitRateBps, carrierFreqHz, ebN0Db, noiseEnabled, seed]
  );

  const berSweep = useMemo(
    () =>
      sweepDigitalBerCurve({
        scheme,
        burstBitsCount: burstBits,
        seed,
      }),
    [scheme, burstBits, seed]
  );

  const meta = getSchemeMetadata(scheme);
  const messages: ValidationMessage[] = [];
  if (!parsedBits.valid) {
    messages.push({
      severity: 'error',
      code: 'INVALID_BITS',
      message: 'Bit sequence must contain only binary digits 0 and 1. Using fallback sequence for display.',
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg px-4 py-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            Chapter 5C: Digital Bandpass Modulation (ASK, FSK, BPSK, QPSK, 16-QAM)
          </h1>
          <p className="text-xs text-slate-500">
            Passband waveform synthesis · Coherent matched-filter demodulation · I/Q constellation
            diagram · Real simulated BER vs theory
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
        title={`${meta.label} Passband Tx → AWGN → Matched-Filter I/Q Receiver`}
        subtitle="Maps bit groups to normalized Gray-coded I/Q symbols, modulates cos/sin carriers, and correlates noisy bursts"
        rightBadge={`R_b = ${bitRateBps} bps · R_s = ${result.symbolRateBaud.toFixed(1)} baud · BER = ${(result.measuredBer * 100).toFixed(3)}%`}
        defaultSelectedId="dm_map"
        nodes={[
          {
            id: 'dm_bits',
            title: 'Bit Sequence',
            metric: `${burstBits} burst bits`,
            subtext: `${bitRateBps} bps`,
            formula: `Tb = ${(1000 / bitRateBps).toFixed(2)} ms`,
            glyph: 'encoder',
            tone: 'slate',
            arrowLabel: 'bits',
            arrowSubLabel: `${bitRateBps} bps`,
            detailTitle: '1. Binary Information Source',
            detailText: `Drives ${activeFrameBits.length}-bit visual frame and ${burstBits}-bit Monte Carlo burst for empirical BER testing.`,
          },
          {
            id: 'dm_map',
            title: 'Gray I/Q Mapper',
            metric: `${meta.bitsPerSymbol} bit/sym`,
            subtext: `R_s = ${result.symbolRateBaud.toFixed(0)} baud`,
            formula: 'E_s = log2(M)·E_b = 1',
            glyph: 'constellation',
            tone: 'sky',
            arrowLabel: '(I_k, Q_k)',
            arrowSubLabel: `${result.symbolRateBaud.toFixed(0)} baud`,
            detailTitle: `2. ${meta.label} Constellation Mapper`,
            detailText: `Groups ${meta.bitsPerSymbol} bit(s) per symbol into unit-average-energy constellation coordinates (I_k, Q_k).`,
          },
          {
            id: 'dm_tx',
            title: 'I/Q Carrier Mod',
            metric: `fc = ${carrierFreqHz} Hz`,
            subtext: 'I·cos − Q·sin',
            formula: scheme === 'bfsk' ? 'cos(ω0 t) vs cos(ω1 t)' : 'I·φ_I(t) + Q·φ_Q(t)',
            glyph: 'oscillator',
            tone: 'violet',
            arrowLabel: 's(t)',
            arrowSubLabel: `fc=${carrierFreqHz}Hz`,
            detailTitle: '3. Passband Carrier Synthesizer',
            detailText: `Modulates I(t) onto cos(2π·${carrierFreqHz}t) and Q(t) onto −sin(2π·${carrierFreqHz}t) (or tone frequencies f0/f1 for BFSK).`,
          },
          {
            id: 'dm_ch',
            title: 'AWGN',
            kind: 'summer',
            metric: noiseEnabled ? `Eb/N0 ${ebN0Db} dB` : 'Noise OFF',
            formula: 'r(t) = s(t) + n(t)',
            tone: noiseEnabled ? 'amber' : 'slate',
            arrowLabel: 'r(t)',
            arrowSubLabel: noiseEnabled ? `${ebN0Db} dB` : 'clean',
            detailTitle: '4. AWGN Channel calibrated to Eb/N0',
            detailText: noiseEnabled
              ? `Scales Gaussian noise variance to Eb/N0 = ${ebN0Db} dB (Es/N0 = ${(ebN0Db + 10 * Math.log10(meta.bitsPerSymbol)).toFixed(1)} dB).`
              : 'AWGN disabled (ideal noiseless channel).',
          },
          {
            id: 'dm_rx',
            title: 'Matched Rx + ML',
            metric: `BER ${(result.measuredBer * 100).toFixed(2)}%`,
            subtext: `${result.burstBitErrors}/${result.totalBurstBits} errs`,
            formula: 'arg min ||r_vec − s_m||²',
            glyph: 'threshold',
            tone: 'emerald',
            detailTitle: '5. Coherent Correlator & Minimum-Distance Decision',
            detailText: `Projects noisy passband symbol intervals onto orthogonal basis carriers to plot received (I, Q) scatter and decode bits.`,
          },
        ]}
        sideBranches={[
          {
            id: 'dm_n',
            targetNodeId: 'dm_ch',
            title: 'AWGN Generator',
            metric: noiseEnabled ? `Seed #${seed}` : 'Muted',
            subtext: noiseEnabled ? `${ebN0Db} dB Eb/N0` : 'σ = 0',
            glyph: 'noise',
            tone: noiseEnabled ? 'amber' : 'slate',
            detailTitle: 'Seeded AWGN Generator',
            detailText: `Applies deterministic Box-Muller noise (seed #${seed}) across every passband sample.`,
          },
        ]}
      />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-4 space-y-4 bg-white border border-slate-200 rounded-lg p-4">
          <SelectControl
            label="Digital Modulation Scheme"
            value={scheme}
            onChange={setScheme}
            options={[
              { value: 'bask', label: 'BASK / OOK (1 bit/symbol)' },
              { value: 'bfsk', label: 'BFSK Coherent Orthogonal (1 bit/symbol)' },
              { value: 'bpsk', label: 'BPSK Antipodal (1 bit/symbol)' },
              { value: 'qpsk', label: 'QPSK Gray-Coded (2 bits/symbol)' },
              { value: 'qam16', label: '16-QAM Gray-Coded Square (4 bits/symbol)' },
            ]}
          />

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-medium text-slate-700">
                Visual Frame Bit Sequence ({activeFrameBits.length} bits)
              </label>
              <button
                type="button"
                onClick={() =>
                  setBitString(generatePrbsBits(16, Math.floor(Math.random() * 9000) + 100).join(''))
                }
                className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-700 hover:text-sky-800"
              >
                <Shuffle className="w-3 h-3" />
                Random 16 bits
              </button>
            </div>
            <input
              type="text"
              value={bitString}
              onChange={(e) => setBitString(e.target.value)}
              placeholder="e.g. 1011001011100101"
              className="w-full px-2.5 py-1.5 text-xs font-mono tracking-wider bg-slate-50 border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:border-sky-600"
            />
            <p className="text-[11px] text-slate-500">
              {meta.bitsPerSymbol} bits/symbol → Symbol Rate R_s = R_b / {meta.bitsPerSymbol} ={' '}
              {result.symbolRateBaud.toFixed(1)} baud
            </p>
          </div>

          <SliderControl
            label="Bit Rate (R_b)"
            value={bitRateBps}
            min={200}
            max={4000}
            step={100}
            unit="bps"
            onChange={setBitRateBps}
            hint={`Symbol duration T_s = ${result.symbolDurationMs.toFixed(2)} ms`}
          />
          <SliderControl
            label="Carrier Frequency (f_c)"
            value={carrierFreqHz}
            min={600}
            max={6000}
            step={200}
            unit="Hz"
            onChange={setCarrierFreqHz}
          />

          <div className="pt-3 border-t border-slate-200 space-y-3">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={noiseEnabled}
                onChange={(e) => setNoiseEnabled(e.target.checked)}
              />
              Enable Channel AWGN
            </label>

            <SliderControl
              label="Energy per Bit to Noise (E_b / N_0)"
              value={ebN0Db}
              min={0}
              max={16}
              step={0.5}
              unit="dB"
              disabled={!noiseEnabled}
              onChange={setEbN0Db}
            />

            <SelectControl
              label="Statistical BER Burst Length"
              value={String(burstBits)}
              onChange={(v) => setBurstBits(parseInt(v, 10))}
              options={[
                { value: '512', label: '512 bits (Fast)' },
                { value: '1024', label: '1,024 bits (Balanced)' },
                { value: '2048', label: '2,048 bits (High precision)' },
                { value: '4096', label: '4,096 bits (Deep BER tail)' },
              ]}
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
        </div>

        <div className="xl:col-span-8 space-y-4">
          <ValidationBanner messages={messages} />

          <SignalPlot
            title={`Baseband Bits & Clean ${meta.label} Passband Waveform`}
            subtitle={`R_b = ${bitRateBps} bps · R_s = ${result.symbolRateBaud.toFixed(1)} baud · ${meta.bitsPerSymbol} bit(s)/symbol`}
            description="Displays the input NRZ bit pattern alongside the modulated RF carrier waveform. Notice phase inversions in BPSK/QPSK, amplitude keying in BASK, frequency shifts in BFSK, or multi-level I/Q amplitude-phase states in 16-QAM."
            xLabel="Time (s)"
            yLabel="Amplitude (V)"
            height={230}
            traces={[
              {
                id: 'passband',
                label: `Modulated ${meta.label}`,
                x: result.cleanPassband.time,
                y: result.cleanPassband.samples,
                color: '#0284C7',
                lineWidth: 1.5,
              },
              {
                id: 'nrz',
                label: 'Input NRZ Bitstream',
                x: result.nrzWaveform.time,
                y: result.nrzWaveform.samples,
                color: '#0F172A',
                dashed: true,
                lineWidth: 1.4,
              },
            ]}
          />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <ConstellationPlot
              title={`${meta.label} Receiver Constellation Diagram`}
              subtitle={
                scheme === 'bfsk'
                  ? 'Correlator space (φ0, φ1) · 400 burst symbols shown'
                  : `I/Q matched-filter output · ${result.burstSymbolErrors} / ${result.totalBurstSymbols} symbol errors`
              }
              description={
                scheme === 'bfsk'
                  ? 'Projects received BFSK symbols onto orthogonal frequency bases φ0(f0) and φ1(f1).'
                  : 'Shows received matched-filter I/Q samples scattered around ideal constellation points under AWGN. Red dots cross decision boundaries and cause symbol/bit errors.'
              }
              idealPoints={result.idealConstellation}
              receivedPoints={result.receivedConstellation}
              decisionThresholds={result.decisionThresholds}
              height={280}
            />

            <SignalPlot
              title="Simulated BER vs Theoretical BER Curve"
              subtitle={`log10(BER) across Eb/N0 = 0..14 dB · Burst = ${burstBits} real passband bits/point`}
              description="Compares actual bit error rates measured by running passband modulation, sample-level AWGN, and coherent matched-filter detection against the closed-form Q-function theoretical BER curve (clamped at 1e-4 floor for log plotting when 0 errors occur)."
              xLabel="Eb / N0 (dB)"
              yLabel="log10(BER)"
              yZeroLine={false}
              height={280}
              traces={[
                {
                  id: 'ber_theo',
                  label: 'Theoretical log10(BER)',
                  x: berSweep.map((p) => p.ebN0Db),
                  y: berSweep.map((p) => Math.log10(Math.max(p.theoreticalBer, 1e-4))),
                  color: '#0F172A',
                  lineWidth: 2,
                },
                {
                  id: 'ber_meas',
                  label: 'Simulated Passband log10(BER)',
                  x: berSweep.map((p) => p.ebN0Db),
                  y: berSweep.map((p) => Math.log10(Math.max(p.measuredBer, 1e-4))),
                  color: '#0284C7',
                  showPoints: true,
                  lineWidth: 2,
                },
              ]}
            />
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-900">
                Visual Frame Bit Recovery ({result.frameBitErrors} / {result.frameInputBits.length}{' '}
                bit errors in frame)
              </h3>
              <span className="text-[11px] font-mono text-slate-500">
                TX vs Coherent Matched-Filter RX
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-xs">
              <div className="bg-slate-50 border border-slate-200 rounded p-2.5">
                <span className="text-slate-500 mr-2">TX:</span>
                {result.frameInputBits.map((b, idx) => (
                  <span key={idx} className="inline-block w-3.5 text-center text-slate-900">
                    {b}
                  </span>
                ))}
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded p-2.5">
                <span className="text-slate-500 mr-2">RX:</span>
                {result.frameRecoveredBits.map((b, idx) => {
                  const err = b !== result.frameInputBits[idx];
                  return (
                    <span
                      key={idx}
                      className={`inline-block w-3.5 text-center font-semibold ${
                        err ? 'text-rose-700 bg-rose-100 rounded' : 'text-emerald-700'
                      }`}
                    >
                      {b}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>

          <MeasurementsPanel
            title="Digital Link & BER Measurements"
            showTheoreticalColumn
            rows={[
              {
                label: 'Modulation Order / Bits per Symbol',
                measured: `M = ${result.constellationOrderM} (${result.bitsPerSymbol} bits/symbol)`,
              },
              {
                label: 'Bit Rate (R_b) vs Symbol Rate (R_s = R_b / log2 M)',
                measured: `R_b = ${result.bitRateBps} bps · R_s = ${result.symbolRateBaud.toFixed(1)} baud`,
              },
              {
                label: 'Burst Bit Errors / Total Burst Bits',
                measured: `${result.burstBitErrors} / ${result.totalBurstBits} bits (${result.burstSymbolErrors} / ${result.totalBurstSymbols} symbol errors)`,
              },
              {
                label: 'Bit Error Rate (BER)',
                theoretical: noiseEnabled ? result.theoreticalBer.toExponential(3) : '0.000e+0',
                measured: result.measuredBer.toExponential(3),
              },
              {
                label: 'Measured Symbol Error Rate (SER)',
                measured: result.measuredSer.toExponential(3),
              },
            ]}
          />
        </div>
      </div>
    </div>
  );
};
