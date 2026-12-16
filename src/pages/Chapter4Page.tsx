import React, { useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { BlockDiagramCard } from '../components/BlockDiagramCard';
import { SelectControl, SliderControl, ValidationBanner } from '../components/ControlDeck';
import { MeasurementsPanel } from '../components/MeasurementsPanel';
import { WAVEFORM_OPTIONS } from '../components/ModulatingSourceDeck';
import { SignalPlot } from '../components/SignalPlot';
import {
  analyzeFmPreDeEmphasis,
  analyzeReceiverNoisePerformance,
  computeCascadedNoiseFigure,
  computeLinkBudget,
  computeReceiverNoiseFigure,
  computeReceiverSensitivity,
  sweepReceiverSnrCurve,
  type NoiseFigureInputMode,
} from '../receiver/chapter4';
import type { SystemModulationType, WaveformKind } from '../types/signal';

type Chapter4Tab = 'noise_snr' | 'pre_emphasis' | 'noise_figure' | 'sensitivity' | 'link_budget';

function formatWatts(w: number): string {
  if (!Number.isFinite(w) || w === 0) return '0 W';
  const abs = Math.abs(w);
  if (abs >= 1) return `${w.toFixed(4)} W`;
  if (abs >= 1e-3) return `${(w * 1e3).toFixed(3)} mW`;
  if (abs >= 1e-6) return `${(w * 1e6).toFixed(3)} µW`;
  if (abs >= 1e-9) return `${(w * 1e9).toFixed(3)} nW`;
  if (abs >= 1e-12) return `${(w * 1e12).toFixed(3)} pW`;
  if (abs >= 1e-15) return `${(w * 1e15).toFixed(3)} fW`;
  return `${w.toExponential(3)} W`;
}

export const Chapter4Page: React.FC = () => {
  const [activeTab, setActiveTab] = useState<Chapter4Tab>('noise_snr');

  // Tab 1: Analog Noise & Pre/Post SNR
  const [modType, setModType] = useState<SystemModulationType>('fm');
  const [waveform, setWaveform] = useState<WaveformKind>('sinusoid');
  const [dutyCycle, setDutyCycle] = useState(0.3);
  const [messageAmplitude, setMessageAmplitude] = useState(1.0);
  const [messageFrequency, setMessageFrequency] = useState(100);
  const [carrierFrequency, setCarrierFrequency] = useState(1500);
  const [amModIndex, setAmModIndex] = useState(0.8);
  const [fmDevHz, setFmDevHz] = useState(400);
  const [pmDevRad, setPmDevRad] = useState(2.0);
  const [channelSnrDb, setChannelSnrDb] = useState(12);
  const [attenuationDb, setAttenuationDb] = useState(3);
  const [seed, setSeed] = useState(42);
  const samplingRate = 20000;
  const duration = 0.08;

  // Tab 2: Noise Figure
  const [nfMode, setNfMode] = useState<NoiseFigureInputMode>('direct_powers');
  const [sInMw, setSInMw] = useState(1.0);
  const [nInUw, setNInUw] = useState(1.0); // 1 uW -> SNR_in = 1000 (30 dB)
  const [sOutMw, setSOutMw] = useState(10.0); // Gain = 10 (10 dB)
  const [nOutUw, setNOutUw] = useState(25.0); // 10 uW amplified + 15 uW added -> F = 2.5 (3.98 dB)
  const [rxGainDb, setRxGainDb] = useState(10.0);
  const [addedNoiseUw, setAddedNoiseUw] = useState(15.0);

  // Tab 3: Receiver Sensitivity
  const [reqSnrMinDb, setReqSnrMinDb] = useState(12);
  const [rxBandwidthKhz, setRxBandwidthKhz] = useState(200);
  const [rxNoiseFigureDb, setRxNoiseFigureDb] = useState(4.0);
  const [refTempK, setRefTempK] = useState(290);

  // Tab 4: Link Budget
  const [txPowerDbm, setTxPowerDbm] = useState(20);
  const [txGainDbi, setTxGainDbi] = useState(3);
  const [rxGainDbi, setRxGainDbi] = useState(2);
  const [sysLossDb, setSysLossDb] = useState(2);
  const [distanceKm, setDistanceKm] = useState(5.0);
  const [carrierFreqMhz, setCarrierFreqMhz] = useState(915);
  const [fadeMarginDb, setFadeMarginDb] = useState(0);
  const [customSensitivityDbm, setCustomSensitivityDbm] = useState(-95);
  const [syncSensitivityFromCalc, setSyncSensitivityFromCalc] = useState(true);

  // Tab 1B: FM Pre-emphasis & De-emphasis
  const [peMessageFreqHz, setPeMessageFreqHz] = useState(800);
  const [peCornerFreqHz, setPeCornerFreqHz] = useState(250);
  const [peFmDevHz, setPeFmDevHz] = useState(1400);
  const [peSnrDb, setPeSnrDb] = useState(14);

  // Tab 2B: Cascaded Friis Noise Figure Stages
  const [lnaGainDb, setLnaGainDb] = useState(18);
  const [lnaNfDb, setLnaNfDb] = useState(1.2);
  const [mixGainDb, setMixGainDb] = useState(-6);
  const [mixNfDb, setMixNfDb] = useState(7.0);
  const [ifGainDb, setIfGainDb] = useState(25);
  const [ifNfDb, setIfNfDb] = useState(5.0);

  const handleReset = () => {
    setModType('fm');
    setWaveform('sinusoid');
    setDutyCycle(0.3);
    setMessageAmplitude(1.0);
    setMessageFrequency(100);
    setCarrierFrequency(1500);
    setAmModIndex(0.8);
    setFmDevHz(400);
    setPmDevRad(2.0);
    setChannelSnrDb(12);
    setAttenuationDb(3);
    setSeed(42);

    setNfMode('direct_powers');
    setSInMw(1.0);
    setNInUw(1.0);
    setSOutMw(10.0);
    setNOutUw(25.0);
    setRxGainDb(10.0);
    setAddedNoiseUw(15.0);

    setReqSnrMinDb(12);
    setRxBandwidthKhz(200);
    setRxNoiseFigureDb(4.0);
    setRefTempK(290);

    setTxPowerDbm(20);
    setTxGainDbi(3);
    setRxGainDbi(2);
    setSysLossDb(2);
    setDistanceKm(5.0);
    setCarrierFreqMhz(915);
    setFadeMarginDb(0);
    setSyncSensitivityFromCalc(true);

    setPeMessageFreqHz(800);
    setPeCornerFreqHz(250);
    setPeFmDevHz(1400);
    setPeSnrDb(14);

    setLnaGainDb(18);
    setLnaNfDb(1.2);
    setMixGainDb(-6);
    setMixNfDb(7.0);
    setIfGainDb(25);
    setIfNfDb(5.0);
  };

  // Calculations
  const noiseAnalysis = useMemo(
    () =>
      analyzeReceiverNoisePerformance({
        modulationType: modType,
        waveform,
        dutyCycle,
        messageAmplitude,
        messageFrequency,
        carrierAmplitude: 1.0,
        carrierFrequency,
        amModulationIndex: amModIndex,
        fmFrequencyDeviationHz: fmDevHz,
        pmPhaseDeviationRad: pmDevRad,
        channelSnrDb,
        attenuationDb,
        seed,
        samplingRate,
        duration,
      }),
    [
      modType,
      waveform,
      dutyCycle,
      messageAmplitude,
      messageFrequency,
      carrierFrequency,
      amModIndex,
      fmDevHz,
      pmDevRad,
      channelSnrDb,
      attenuationDb,
      seed,
    ]
  );

  const snrSweep = useMemo(
    () =>
      sweepReceiverSnrCurve({
        modulationType: modType,
        waveform,
        dutyCycle,
        messageAmplitude,
        messageFrequency,
        carrierAmplitude: 1.0,
        carrierFrequency,
        amModulationIndex: amModIndex,
        fmFrequencyDeviationHz: fmDevHz,
        pmPhaseDeviationRad: pmDevRad,
        attenuationDb,
        seed,
        samplingRate,
        duration,
      }),
    [
      modType,
      waveform,
      dutyCycle,
      messageAmplitude,
      messageFrequency,
      carrierFrequency,
      amModIndex,
      fmDevHz,
      pmDevRad,
      attenuationDb,
      seed,
    ]
  );

  const nfResult = useMemo(
    () =>
      computeReceiverNoiseFigure({
        mode: nfMode,
        signalInW: sInMw * 1e-3,
        noiseInW: nInUw * 1e-6,
        signalOutW: sOutMw * 1e-3,
        noiseOutW: nOutUw * 1e-6,
        gainDb: rxGainDb,
        addedOutputNoiseW: addedNoiseUw * 1e-6,
      }),
    [nfMode, sInMw, nInUw, sOutMw, nOutUw, rxGainDb, addedNoiseUw]
  );

  const sensitivityResult = useMemo(
    () =>
      computeReceiverSensitivity({
        requiredSnrMinDb: reqSnrMinDb,
        bandwidthHz: rxBandwidthKhz * 1e3,
        noiseFigureDb: rxNoiseFigureDb,
        temperatureK: refTempK,
      }),
    [reqSnrMinDb, rxBandwidthKhz, rxNoiseFigureDb, refTempK]
  );

  const activeSensitivityDbm =
    syncSensitivityFromCalc && sensitivityResult.valid
      ? sensitivityResult.sensitivityDbm
      : customSensitivityDbm;

  const linkBudgetResult = useMemo(
    () =>
      computeLinkBudget({
        txPowerDbm,
        txAntennaGainDbi: txGainDbi,
        rxAntennaGainDbi: rxGainDbi,
        systemLossesDb: sysLossDb,
        distanceMeters: distanceKm * 1000,
        carrierFreqHz: carrierFreqMhz * 1e6,
        receiverSensitivityDbm: activeSensitivityDbm,
        fadeMarginDb,
      }),
    [
      txPowerDbm,
      txGainDbi,
      rxGainDbi,
      sysLossDb,
      distanceKm,
      carrierFreqMhz,
      activeSensitivityDbm,
      fadeMarginDb,
    ]
  );

  // Sensitivity vs Bandwidth sweep (kHz)
  const sensitivityCurve = useMemo(() => {
    const bwGridKhz = [5, 10, 25, 50, 100, 200, 500, 1000, 2000, 5000];
    const nf0 = bwGridKhz.map(
      (bw) =>
        computeReceiverSensitivity({
          requiredSnrMinDb: reqSnrMinDb,
          bandwidthHz: bw * 1000,
          noiseFigureDb: 0,
          temperatureK: refTempK,
        }).sensitivityDbm
    );
    const nfCurrent = bwGridKhz.map(
      (bw) =>
        computeReceiverSensitivity({
          requiredSnrMinDb: reqSnrMinDb,
          bandwidthHz: bw * 1000,
          noiseFigureDb: Math.max(0, rxNoiseFigureDb),
          temperatureK: refTempK,
        }).sensitivityDbm
    );
    const nf10 = bwGridKhz.map(
      (bw) =>
        computeReceiverSensitivity({
          requiredSnrMinDb: reqSnrMinDb,
          bandwidthHz: bw * 1000,
          noiseFigureDb: 10,
          temperatureK: refTempK,
        }).sensitivityDbm
    );
    return { bwGridKhz, nf0, nfCurrent, nf10 };
  }, [reqSnrMinDb, rxNoiseFigureDb, refTempK]);

  // Link Distance Sweep
  const distanceSweep = useMemo(() => {
    const maxDist = Math.max(10, distanceKm * 2);
    const steps = 40;
    const dArr: number[] = [];
    const prxArr: number[] = [];
    const sensArr: number[] = [];
    for (let i = 1; i <= steps; i++) {
      const d = (i / steps) * maxDist;
      const res = computeLinkBudget({
        txPowerDbm,
        txAntennaGainDbi: txGainDbi,
        rxAntennaGainDbi: rxGainDbi,
        systemLossesDb: sysLossDb,
        distanceMeters: d * 1000,
        carrierFreqHz: carrierFreqMhz * 1e6,
        receiverSensitivityDbm: activeSensitivityDbm,
        fadeMarginDb,
      });
      dArr.push(d);
      prxArr.push(res.receivedPowerDbm);
      sensArr.push(activeSensitivityDbm + fadeMarginDb);
    }
    return { dArr, prxArr, sensArr };
  }, [
    txPowerDbm,
    txGainDbi,
    rxGainDbi,
    sysLossDb,
    distanceKm,
    carrierFreqMhz,
    activeSensitivityDbm,
    fadeMarginDb,
  ]);

  const preDeResult = useMemo(
    () =>
      analyzeFmPreDeEmphasis({
        messageFrequencyHz: peMessageFreqHz,
        cornerFrequencyHz: peCornerFreqHz,
        messageBandwidthHz: Math.max(1200, peMessageFreqHz * 1.4),
        carrierFrequencyHz: 6000,
        frequencyDeviationHz: peFmDevHz,
        channelSnrDb: peSnrDb,
        seed,
      }),
    [peMessageFreqHz, peCornerFreqHz, peFmDevHz, peSnrDb, seed]
  );

  const friisCascade = useMemo(
    () =>
      computeCascadedNoiseFigure([
        { name: 'Stage 1: LNA Front-End', gainDb: lnaGainDb, noiseFigureDb: lnaNfDb },
        { name: 'Stage 2: Mixer / Cable Loss', gainDb: mixGainDb, noiseFigureDb: mixNfDb },
        { name: 'Stage 3: IF Amplifier', gainDb: ifGainDb, noiseFigureDb: ifNfDb },
      ]),
    [lnaGainDb, lnaNfDb, mixGainDb, mixNfDb, ifGainDb, ifNfDb]
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg px-3 sm:px-4 py-3">
        <div className="min-w-0">
          <h1 className="text-base sm:text-lg font-bold text-slate-900">
            Chapter 4: Analog Receiver Performance & Link Budget
          </h1>
          <p className="text-xs text-slate-500">
            Noise effects on AM/FM/PM · Pre- vs post-detection SNR · Receiver noise figure · Thermal
            sensitivity · Friis link budget
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'noise_snr', label: 'Noise & Pre/Post SNR' },
                { id: 'pre_emphasis', label: 'FM Pre/De-Emphasis' },
                { id: 'noise_figure', label: 'Noise Figure & Friis' },
                { id: 'sensitivity', label: 'Sensitivity' },
                { id: 'link_budget', label: 'Link Budget' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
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
      </div>

      {/* TAB 1: NOISE EFFECTS & PRE/POST-DETECTION SNR */}
      {activeTab === 'noise_snr' && (
        <>
          <BlockDiagramCard
            title="Analog Receiver Noise Chain: Channel → Pre-Detection IF → Post-Detection Baseband"
            subtitle="Tracks SNR across the IF bandpass filter (B_IF) and demodulator processing gain into baseband bandwidth W"
            rightBadge={`SNR_IF = ${noiseAnalysis.preDetectionMeasuredSnrDb.toFixed(1)} dB → SNR_out = ${noiseAnalysis.postDetectionMeasuredSnrDb.toFixed(1)} dB`}
            defaultSelectedId="c4_if"
            nodes={[
              {
                id: 'c4_tx',
                title: `${modType.toUpperCase()} Tx`,
                metric: `fc = ${carrierFrequency} Hz`,
                subtext: `${waveform.replace('_', ' ')} ${messageFrequency}Hz`,
                formula: `W = ${messageFrequency} Hz`,
                glyph: modType === 'fm' || modType === 'pm' ? 'vco' : 'oscillator',
                tone: 'slate',
                arrowLabel: 's(t)',
                arrowSubLabel: `fc=${carrierFrequency}Hz`,
                detailTitle: '1. Modulated RF Signal',
                detailText: `Generates ${modType.toUpperCase()} waveform centered at ${carrierFrequency} Hz.`,
              },
              {
                id: 'c4_ch',
                title: 'Loss + AWGN',
                metric: `SNR_ch ${channelSnrDb} dB`,
                subtext: `-${attenuationDb} dB · N0`,
                formula: 'N_nyq = N0·(fs/2)',
                glyph: 'noise',
                tone: 'amber',
                arrowLabel: 'r(t)',
                arrowSubLabel: `SNR ${channelSnrDb} dB`,
                detailTitle: '2. Attenuating AWGN Channel',
                detailText: `Flat noise spectral density N0 across Nyquist band [0, fs/2] gives channel SNR ${channelSnrDb} dB.`,
              },
              {
                id: 'c4_if',
                title: 'IF Bandpass BPF',
                metric: `B_IF = ${noiseAnalysis.ifBandwidthHz.toFixed(0)} Hz`,
                subtext: `SNR_IF = ${noiseAnalysis.preDetectionMeasuredSnrDb.toFixed(1)} dB`,
                formula: 'SNR_IF = S_i / (N0·B_IF)',
                glyph: 'bpf',
                tone: noiseAnalysis.thresholdWarning ? 'amber' : 'violet',
                arrowLabel: 'IF',
                arrowSubLabel: `${noiseAnalysis.preDetectionMeasuredSnrDb.toFixed(1)} dB`,
                detailTitle: '3. Pre-Detection IF Bandpass Filter',
                detailText: `Rejects out-of-band AWGN outside B_IF = ${noiseAnalysis.ifBandwidthHz.toFixed(0)} Hz, yielding pre-detection IF SNR = ${noiseAnalysis.preDetectionMeasuredSnrDb.toFixed(2)} dB (Theory: ${noiseAnalysis.preDetectionTheoreticalSnrDb.toFixed(2)} dB).`,
              },
              {
                id: 'c4_rx',
                title: 'Demod + LPF (W)',
                metric: `SNR_o = ${noiseAnalysis.postDetectionMeasuredSnrDb.toFixed(1)} dB`,
                subtext: `Gain ${noiseAnalysis.processingGainMeasuredDb >= 0 ? '+' : ''}${noiseAnalysis.processingGainMeasuredDb.toFixed(1)} dB`,
                formula: 'γ = S_i / (N0·W)',
                glyph: 'lpf',
                tone: 'emerald',
                detailTitle: '4. Demodulator & Baseband LPF',
                detailText: noiseAnalysis.theoreticalEquationNote,
              },
            ]}
          />

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          <div className="xl:col-span-4 space-y-4 bg-white border border-slate-200 rounded-lg p-4">
            <SelectControl
              label="Modulation Scheme"
              value={modType}
              onChange={setModType}
              options={[
                { value: 'am_conventional', label: 'Conventional AM (Envelope Detection)' },
                { value: 'am_dsb_sc', label: 'DSB-SC (Coherent Detection)' },
                { value: 'am_ssb_usb', label: 'SSB-USB (Coherent Detection)' },
                { value: 'fm', label: 'FM (Angle Demodulation)' },
                { value: 'pm', label: 'PM (Phase Demodulation)' },
              ]}
            />

            <SelectControl
              label="Modulating Signal Type"
              value={waveform}
              onChange={setWaveform}
              options={WAVEFORM_OPTIONS}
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

            <SliderControl
              label="Message Amplitude (A_m)"
              value={messageAmplitude}
              min={0.2}
              max={3.0}
              step={0.1}
              unit="V"
              onChange={setMessageAmplitude}
            />
            <SliderControl
              label="Message Frequency (f_m / W)"
              value={messageFrequency}
              min={40}
              max={400}
              step={10}
              unit="Hz"
              onChange={setMessageFrequency}
            />
            <SliderControl
              label="Carrier Frequency (f_c)"
              value={carrierFrequency}
              min={800}
              max={4000}
              step={100}
              unit="Hz"
              onChange={setCarrierFrequency}
            />

            {(modType === 'am_conventional' ||
              modType === 'am_dsb_sc' ||
              modType === 'am_ssb_usb') && (
              <SliderControl
                label={modType === 'am_conventional' ? 'AM Modulation Index (μ)' : 'Amplitude Scale (μ)'}
                value={amModIndex}
                min={0.1}
                max={1.4}
                step={0.05}
                unit=""
                onChange={setAmModIndex}
              />
            )}

            {modType === 'fm' && (
              <SliderControl
                label="FM Frequency Deviation (Δf)"
                value={fmDevHz}
                min={50}
                max={1000}
                step={25}
                unit="Hz"
                onChange={setFmDevHz}
                hint={`Modulation index β = Δf / f_m = ${(fmDevHz / messageFrequency).toFixed(2)}`}
              />
            )}

            {modType === 'pm' && (
              <SliderControl
                label="PM Phase Deviation (Δθ)"
                value={pmDevRad}
                min={0.2}
                max={4.0}
                step={0.1}
                unit="rad"
                onChange={setPmDevRad}
              />
            )}

            <div className="pt-3 border-t border-slate-200 space-y-3">
              <h3 className="text-xs font-semibold text-slate-700">Channel & Receiver Noise</h3>
              <SliderControl
                label="Channel Input SNR (Full Nyquist)"
                value={channelSnrDb}
                min={-8}
                max={30}
                step={1}
                unit="dB"
                onChange={setChannelSnrDb}
              />
              <SliderControl
                label="Channel Attenuation (α)"
                value={attenuationDb}
                min={0}
                max={20}
                step={1}
                unit="dB"
                onChange={setAttenuationDb}
              />
              <div className="flex items-center gap-2">
                <label className="text-xs font-medium text-slate-700 shrink-0">Noise Seed:</label>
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
                  Next Seed
                </button>
              </div>
            </div>

            <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed space-y-1">
              <div className="font-semibold text-slate-900">Theoretical Output SNR Formula</div>
              <div className="font-mono text-[11px] text-sky-800">
                {noiseAnalysis.theoreticalEquationNote}
              </div>
              <p className="text-[11px] text-slate-500">
                Discrete channel AWGN spans B_sim = f_s/2 = {samplingRate / 2} Hz. Pre-detection IF
                bandpass filtering narrows noise to B_IF = {noiseAnalysis.ifBandwidthHz.toFixed(0)}{' '}
                Hz, giving γ = S_i / (N_0·W) = {noiseAnalysis.gammaBasebandTheoreticalDb.toFixed(2)}{' '}
                dB.
              </p>
            </div>
          </div>

          <div className="xl:col-span-8 space-y-4">
            {noiseAnalysis.thresholdWarning && (
              <ValidationBanner
                messages={[
                  {
                    severity: 'warning',
                    code: 'THRESHOLD_ALERT',
                    message: noiseAnalysis.thresholdWarning,
                  },
                ]}
              />
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <SignalPlot
                title="Pre-Detection RF Waveform: Clean vs Noisy Received"
                subtitle={`Channel SNR = ${channelSnrDb} dB · Pre-Detection IF SNR = ${noiseAnalysis.preDetectionMeasuredSnrDb.toFixed(2)} dB`}
                description="Compares the clean attenuated RF signal at the receiver front-end with the AWGN-corrupted received waveform prior to IF filtering and demodulation."
                xLabel="Time (s)"
                yLabel="Amplitude (V)"
                defaultXRange={[0, 0.025]}
                height={230}
                traces={[
                  {
                    id: 'rf_clean',
                    label: 'Clean Attenuated Signal',
                    x: noiseAnalysis.cleanRun.received.time,
                    y: noiseAnalysis.cleanRun.received.samples,
                    color: '#0F172A',
                    lineWidth: 1.4,
                  },
                  {
                    id: 'rf_noisy',
                    label: 'Noisy Received r(t)',
                    x: noiseAnalysis.noisyRun.received.time,
                    y: noiseAnalysis.noisyRun.received.samples,
                    color: '#D97706',
                    lineWidth: 1.1,
                  },
                ]}
              />

              <SignalPlot
                title="Post-Detection Recovered Message: Clean vs Noisy"
                subtitle={`Measured Output SNR = ${noiseAnalysis.postDetectionMeasuredSnrDb.toFixed(2)} dB (Theory: ${noiseAnalysis.postDetectionTheoreticalSnrDb.toFixed(2)} dB)`}
                description="Overlays the recovered baseband message without channel noise against the recovered output under AWGN (both low-pass filtered to message bandwidth W)."
                xLabel="Time (s)"
                yLabel="Amplitude (V)"
                defaultXRange={[0.006, 0.046]}
                height={230}
                traces={[
                  {
                    id: 'msg_clean',
                    label: 'Noise-Free Recovered',
                    x: noiseAnalysis.recoveredCleanBandlimited.time,
                    y: noiseAnalysis.recoveredCleanBandlimited.samples,
                    color: '#0284C7',
                    lineWidth: 2,
                  },
                  {
                    id: 'msg_noisy',
                    label: 'Noisy Recovered m̂(t)',
                    x: noiseAnalysis.recoveredNoisyBandlimited.time,
                    y: noiseAnalysis.recoveredNoisyBandlimited.samples,
                    color: '#059669',
                    dashed: true,
                    lineWidth: 1.8,
                  },
                ]}
              />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <SignalPlot
                title="Pre-Detection RF Spectrum: Clean vs Noisy (dBV)"
                subtitle={`Carrier f_c = ${carrierFrequency} Hz · B_IF = ${noiseAnalysis.ifBandwidthHz.toFixed(0)} Hz`}
                description="Shows how AWGN raises a flat spectral floor across the entire RF band relative to the modulated carrier and sidebands."
                xLabel="Frequency (Hz)"
                yLabel="Magnitude (dBV)"
                yZeroLine={false}
                defaultXRange={[0, Math.min(samplingRate / 2, carrierFrequency + 2500)]}
                height={220}
                traces={[
                  {
                    id: 'spec_clean',
                    label: 'Clean RF Spectrum',
                    x: noiseAnalysis.cleanSpectrum.frequencies,
                    y: noiseAnalysis.cleanSpectrum.magnitudesDb,
                    color: '#0F172A',
                    lineWidth: 1.4,
                  },
                  {
                    id: 'spec_noisy',
                    label: 'Noisy RF Spectrum',
                    x: noiseAnalysis.noisySpectrum.frequencies,
                    y: noiseAnalysis.noisySpectrum.magnitudesDb,
                    color: '#D97706',
                    lineWidth: 1.2,
                  },
                ]}
              />

              <SignalPlot
                title="Pre- vs Post-Detection SNR Across Channel Noise Sweep"
                subtitle="Measured simulation output SNR vs theoretical prediction"
                description="Sweeps channel SNR from -8 dB to +28 dB. Notice FM/PM wideband gain above threshold and sharp threshold breakdown when pre-detection IF SNR drops below ~10 dB."
                xLabel="Channel Input SNR (dB)"
                yLabel="SNR (dB)"
                height={220}
                traces={[
                  {
                    id: 'sw_pre',
                    label: 'Pre-Detection IF SNR (dB)',
                    x: snrSweep.map((p) => p.channelSnrDb),
                    y: snrSweep.map((p) => p.preDetectionSnrDb),
                    color: '#64748B',
                    dashed: true,
                    lineWidth: 1.5,
                  },
                  {
                    id: 'sw_theo',
                    label: 'Theoretical Post-Detection SNR',
                    x: snrSweep.map((p) => p.channelSnrDb),
                    y: snrSweep.map((p) => p.theoreticalOutputSnrDb),
                    color: '#0284C7',
                    lineWidth: 2,
                  },
                  {
                    id: 'sw_meas',
                    label: 'Measured Simulation Output SNR',
                    x: snrSweep.map((p) => p.channelSnrDb),
                    y: snrSweep.map((p) => p.measuredOutputSnrDb),
                    color: '#059669',
                    showPoints: true,
                    lineWidth: 2,
                  },
                ]}
              />

              <MeasurementsPanel
                title="Pre-Detection & Post-Detection SNR Analysis (1 Ω Reference)"
                showTheoreticalColumn
                rows={[
                  {
                    label: 'Channel Input Signal / Noise Power',
                    measured: `${noiseAnalysis.channelInputPowerW.toExponential(3)} W / ${noiseAnalysis.channelNoisePowerW.toExponential(3)} W`,
                    note: `Full Nyquist band f_s/2 = ${samplingRate / 2} Hz`,
                  },
                  {
                    label: 'Channel Input SNR (Linear / dB)',
                    theoretical: `${Math.pow(10, channelSnrDb / 10).toFixed(2)} (${channelSnrDb.toFixed(2)} dB)`,
                    measured: `${noiseAnalysis.channelSnrLinear.toFixed(2)} (${noiseAnalysis.channelSnrDb.toFixed(2)} dB)`,
                  },
                  {
                    label: `Pre-Detection IF Bandpass SNR (B_IF = ${noiseAnalysis.ifBandwidthHz.toFixed(0)} Hz)`,
                    theoretical: `${noiseAnalysis.preDetectionTheoreticalSnrLinear.toFixed(2)} (${noiseAnalysis.preDetectionTheoreticalSnrDb.toFixed(2)} dB)`,
                    measured: `${noiseAnalysis.preDetectionMeasuredSnrLinear.toFixed(2)} (${noiseAnalysis.preDetectionMeasuredSnrDb.toFixed(2)} dB)`,
                  },
                  {
                    label: 'Baseband Benchmark γ = S_i / (N_0·W)',
                    theoretical: `${noiseAnalysis.gammaBasebandTheoreticalLinear.toFixed(2)} (${noiseAnalysis.gammaBasebandTheoreticalDb.toFixed(2)} dB)`,
                    measured: `W = ${noiseAnalysis.basebandBandwidthHz.toFixed(0)} Hz`,
                  },
                  {
                    label: 'Post-Detection Output Signal / Noise Power',
                    measured: `${noiseAnalysis.postDetectionMeasuredSignalPowerW.toExponential(3)} W / ${noiseAnalysis.postDetectionMeasuredNoisePowerW.toExponential(3)} W`,
                  },
                  {
                    label: 'Post-Detection Output SNR (Linear / dB)',
                    theoretical: `${noiseAnalysis.postDetectionTheoreticalSnrLinear.toFixed(2)} (${noiseAnalysis.postDetectionTheoreticalSnrDb.toFixed(2)} dB)`,
                    measured: `${noiseAnalysis.postDetectionMeasuredSnrLinear.toFixed(2)} (${noiseAnalysis.postDetectionMeasuredSnrDb.toFixed(2)} dB)`,
                  },
                  {
                    label: 'Demodulator Processing Gain (SNR_out - SNR_IF)',
                    theoretical: `${noiseAnalysis.processingGainTheoreticalDb >= 0 ? '+' : ''}${noiseAnalysis.processingGainTheoreticalDb.toFixed(2)} dB`,
                    measured: `${noiseAnalysis.processingGainMeasuredDb >= 0 ? '+' : ''}${noiseAnalysis.processingGainMeasuredDb.toFixed(2)} dB`,
                  },
                ]}
              />
            </div>
          </div>
          </div>
        </>
      )}

      {/* TAB 1B: FM PRE-EMPHASIS & DE-EMPHASIS */}
      {activeTab === 'pre_emphasis' && (
        <>
          <BlockDiagramCard
            title="Dual-Branch FM Pre-Emphasis & De-Emphasis Comparison Architecture"
            subtitle="Compares Standard FM (neither pre- nor de-emphasized) against Full Pre/De-Emphasis (H_pre · H_de = 1, f² noise rolled off)"
            rightBadge={`Gain: ${preDeResult.measuredImprovementDb >= 0 ? '+' : ''}${preDeResult.measuredImprovementDb.toFixed(2)} dB (Theory +${preDeResult.theoreticalImprovementDb.toFixed(2)} dB)`}
            defaultSelectedId="b_pre"
            primaryBranchLabel="BRANCH A — WITHOUT DE-EMPHASIS (STANDARD FM BASELINE)"
            nodes={[
              {
                id: 'a_src',
                title: 'Message m(t)',
                metric: `${peMessageFreqHz} Hz`,
                subtext: 'Flat 1.0 V',
                formula: 'H(f) = 1 (Bypassed)',
                glyph: 'wave',
                tone: 'slate',
                arrowLabel: 'm(t)',
                arrowSubLabel: `${peMessageFreqHz}Hz`,
                detailTitle: 'Branch A: Original Message',
                detailText: `Modulates FM carrier directly with no pre-emphasis boost.`,
              },
              {
                id: 'a_fm',
                title: 'Standard FM Tx',
                metric: `Δf = ${peFmDevHz} Hz`,
                subtext: `fc = ${(preDeResult.effectiveCarrierHz / 1000).toFixed(0)} kHz`,
                formula: `AWGN SNR = ${peSnrDb} dB`,
                glyph: 'vco',
                tone: 'amber',
                arrowLabel: 'AWGN',
                arrowSubLabel: 'r_A(t)',
                detailTitle: 'Branch A: Standard FM Modulator + AWGN',
                detailText: `Transmits standard FM through AWGN at Channel SNR = ${peSnrDb} dB.`,
              },
              {
                id: 'a_rx',
                title: 'FM Discrim + LPF',
                metric: `SNR_o = ${preDeResult.outputSnrWithoutDb.toFixed(2)} dB`,
                subtext: 'Rising f² Noise',
                formula: 'S_no(f) ∝ f²·N0/Ac²',
                glyph: 'diff',
                tone: 'amber',
                detailTitle: 'Branch A: Standard FM Demodulator Output',
                detailText: `Output contains rising parabolic f² discriminator noise across [0, W], yielding ${preDeResult.outputSnrWithoutDb.toFixed(2)} dB.`,
              },
            ]}
            secondaryBranch={{
              label: 'BRANCH B — WITH PRE-EMPHASIS & DE-EMPHASIS (FULL NOISE-SHAPING LINK)',
              nodes: [
                {
                  id: 'b_pre',
                  title: 'Pre-Emphasis',
                  metric: `H_pre = 1 + jf/${peCornerFreqHz}`,
                  subtext: `Boost ${preDeResult.preEmphasisPeakGain.toFixed(2)}×`,
                  formula: `f1 = ${peCornerFreqHz} Hz (+20dB/dec)`,
                  glyph: 'hpf',
                  tone: 'sky',
                  arrowLabel: 'boosted',
                  arrowSubLabel: `${preDeResult.preEmphasisPeakGain.toFixed(2)}×`,
                  detailTitle: 'Branch B: Pre-Emphasis Filter H_pre(f)',
                  detailText: `Boosts high-frequency message components above f1 = ${peCornerFreqHz} Hz by |H_pre(${peMessageFreqHz})| = ${preDeResult.preEmphasisPeakGain.toFixed(2)}× before FM modulation.`,
                },
                {
                  id: 'b_fm',
                  title: 'FM Tx + AWGN',
                  metric: `Δf_eff = ${(peFmDevHz * preDeResult.preEmphasisPeakGain).toFixed(0)} Hz`,
                  subtext: `SNR_IF ≈ ${preDeResult.ifSnrPreDb.toFixed(1)} dB`,
                  formula: 'Ac·cos(ωc t + 2πkf∫m_pre)',
                  glyph: 'vco',
                  tone: preDeResult.thresholdWarning ? 'amber' : 'sky',
                  arrowLabel: 'r(t)',
                  arrowSubLabel: `SNR ${peSnrDb}dB`,
                  detailTitle: 'Branch B: Pre-Emphasized FM + AWGN',
                  detailText: `Fixed FM sensitivity kf yields effective peak deviation ${(peFmDevHz * preDeResult.preEmphasisPeakGain).toFixed(0)} Hz across the same AWGN channel.`,
                },
                {
                  id: 'b_rx',
                  title: 'FM Discrim + LPF',
                  metric: 'Parabolic f² Noise',
                  subtext: 'Signal Boosted',
                  formula: 'Out = H_pre·m + n_f²',
                  glyph: 'diff',
                  tone: 'violet',
                  arrowLabel: 'boosted+f²',
                  arrowSubLabel: 'before H_de',
                  detailTitle: 'Branch B: FM Discriminator Output',
                  detailText: `Demodulates pre-emphasized message alongside parabolic f² noise prior to de-emphasis.`,
                },
                {
                  id: 'b_de',
                  title: 'De-Emphasis H_de',
                  metric: `SNR_o = ${preDeResult.outputSnrWithDb.toFixed(2)} dB`,
                  subtext: `1 / (1 + jf/${peCornerFreqHz})`,
                  formula: 'H_pre·H_de = 1, f²→flat',
                  glyph: 'lpf',
                  tone: 'emerald',
                  detailTitle: 'Branch B: De-Emphasis Filter H_de(f)',
                  detailText: `Cancels H_pre so the message returns flat (H_pre·H_de = 1) while attenuating high-frequency f² noise by +${preDeResult.measuredImprovementDb.toFixed(2)} dB.`,
                },
              ],
            }}
          />

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          <div className="xl:col-span-4 space-y-4 bg-white border border-slate-200 rounded-lg p-4">
            <h2 className="text-xs font-semibold text-slate-700 uppercase tracking-wider">
              FM Pre-Emphasis &amp; De-Emphasis Filter
            </h2>
            <SliderControl
              label="Test Tone Frequency (f_m)"
              value={peMessageFreqHz}
              min={200}
              max={1200}
              step={50}
              unit="Hz"
              onChange={setPeMessageFreqHz}
            />
            <SliderControl
              label="Emphasis Breakpoint (f_1 = 1/2πτ)"
              value={peCornerFreqHz}
              min={80}
              max={600}
              step={10}
              unit="Hz"
              onChange={setPeCornerFreqHz}
              hint="Smaller f_1 increases high-frequency boost & de-emphasis noise suppression."
            />
            <SliderControl
              label="FM Frequency Deviation (Δf)"
              value={peFmDevHz}
              min={600}
              max={2400}
              step={100}
              unit="Hz"
              onChange={setPeFmDevHz}
            />
            <SliderControl
              label="Channel Input SNR"
              value={peSnrDb}
              min={6}
              max={28}
              step={1}
              unit="dB"
              onChange={setPeSnrDb}
            />

            <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed space-y-1">
              <div className="font-semibold text-slate-900">Why Pre/De-Emphasis Works in FM</div>
              <p>
                An FM discriminator converts flat RF AWGN into parabolic output noise PSD{' '}
                <span className="font-mono">S_n(f) ∝ f²</span>. Boosting high-frequency audio with{' '}
                <span className="font-mono">H_pre(f) = 1 + jf/f_1</span> before the modulator and
                applying <span className="font-mono">H_de(f) = 1/(1 + jf/f_1)</span> after
                demodulation leaves the signal flat while rolling off high-frequency FM noise.
              </p>
            </div>
          </div>

          <div className="xl:col-span-8 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="bg-white border border-slate-200 rounded-lg p-3.5">
                <div className="text-xs text-slate-500">Output SNR (Standard FM)</div>
                <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {preDeResult.outputSnrWithoutDb.toFixed(2)} dB
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg p-3.5">
                <div className="text-xs text-slate-500">Output SNR (Pre + De-Emphasis)</div>
                <div className="text-xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
                  {preDeResult.outputSnrWithDb.toFixed(2)} dB
                </div>
                <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                  |H_pre| = {preDeResult.preEmphasisPeakGain.toFixed(2)}× · SNR_IF ≈ {preDeResult.ifSnrPreDb.toFixed(1)} dB
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg p-3.5">
                <div className="text-xs text-slate-500">Measured SNR Gain (Theory)</div>
                <div className="text-xl font-bold font-mono tabular-nums text-sky-700 mt-1">
                  {preDeResult.measuredImprovementDb >= 0 ? '+' : ''}
                  {preDeResult.measuredImprovementDb.toFixed(2)} dB
                </div>
                <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                  Theory: +{preDeResult.theoreticalImprovementDb.toFixed(2)} dB
                </div>
              </div>
            </div>

            {preDeResult.thresholdWarning && (
              <ValidationBanner
                messages={[
                  {
                    severity: 'warning',
                    code: 'FM_PREEMPH_THRESHOLD',
                    message: preDeResult.thresholdWarning,
                  },
                ]}
              />
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <SignalPlot
                title="Demodulated Output Waveform: Standard FM vs De-Emphasized"
                subtitle={`fm = ${peMessageFreqHz} Hz · Corner f1 = ${peCornerFreqHz} Hz`}
                description="Compares recovered baseband waveforms under identical AWGN. Pre/de-emphasis reduces high-frequency hiss without distorting the message tone."
                xLabel="Time (s)"
                yLabel="Amplitude (V)"
                defaultXRange={[0.01, 0.035]}
                height={230}
                traces={[
                  {
                    id: 'pe_no',
                    label: 'Without De-Emphasis',
                    x: preDeResult.recoveredWithoutDeemphasis.time,
                    y: preDeResult.recoveredWithoutDeemphasis.samples,
                    color: '#D97706',
                    lineWidth: 1.5,
                  },
                  {
                    id: 'pe_yes',
                    label: 'With Pre/De-Emphasis',
                    x: preDeResult.recoveredWithDeemphasis.time,
                    y: preDeResult.recoveredWithDeemphasis.samples,
                    color: '#059669',
                    lineWidth: 2,
                  },
                ]}
              />

              <SignalPlot
                title="Baseband Output Noise Spectrum: f² Growth vs De-Emphasis Roll-Off"
                subtitle="Residual demodulator output noise PSD (dBV)"
                description="Shows the characteristic rising triangular/parabolic FM noise floor without de-emphasis (amber) versus flattened/attenuated noise above f1 with de-emphasis (blue)."
                xLabel="Frequency (Hz)"
                yLabel="Noise Magnitude (dBV)"
                yZeroLine={false}
                defaultXRange={[0, Math.max(1500, peMessageFreqHz * 1.6)]}
                height={230}
                traces={[
                  {
                    id: 'ns_no',
                    label: 'Noise Without De-Emphasis',
                    x: preDeResult.noiseSpectrumWithout.frequencies,
                    y: preDeResult.noiseSpectrumWithout.magnitudesDb,
                    color: '#D97706',
                    lineWidth: 1.4,
                  },
                  {
                    id: 'ns_yes',
                    label: 'Noise With De-Emphasis',
                    x: preDeResult.noiseSpectrumWith.frequencies,
                    y: preDeResult.noiseSpectrumWith.magnitudesDb,
                    color: '#0284C7',
                    lineWidth: 1.6,
                  },
                ]}
              />
            </div>
          </div>
          </div>
        </>
      )}

      {/* TAB 2: RECEIVER NOISE FIGURE */}
      {activeTab === 'noise_figure' && (
        <>
          <BlockDiagramCard
            title="Cascaded Receiver Front-End (Friis Noise Figure Chain)"
            subtitle="Stage 1 (LNA) sets the sensitivity floor because downstream noise factors (F_k − 1) are divided by preceding linear gains"
            rightBadge={`NF_total = ${friisCascade.totalNoiseFigureDb.toFixed(2)} dB · G_total = ${(lnaGainDb + mixGainDb + ifGainDb).toFixed(1)} dB`}
            defaultSelectedId="fr_lna"
            nodes={[
              {
                id: 'fr_ant',
                title: 'Antenna Input',
                metric: 'T_0 = 290 K',
                subtext: 'SNR_in',
                formula: 'N_in = k·T0·B (-174dBm/Hz)',
                glyph: 'antenna',
                tone: 'slate',
                arrowLabel: 'RF',
                arrowSubLabel: `${nfResult.snrInDb.toFixed(1)} dB`,
                detailTitle: 'Antenna Thermal Reference',
                detailText: 'Delivers incoming signal plus reference thermal noise k·T0·B (-174 dBm/Hz at 290 K).',
              },
              {
                id: 'fr_lna',
                title: 'Stage 1: LNA',
                metric: `G=${lnaGainDb}dB NF=${lnaNfDb}dB`,
                subtext: `${friisCascade.stageContributions[0]?.percentShare.toFixed(1) ?? '0'}% of F_tot`,
                formula: 'Term 1: F1',
                glyph: 'amp',
                tone: 'emerald',
                arrowLabel: 'G1',
                arrowSubLabel: `${Math.pow(10, lnaGainDb / 10).toFixed(1)}× pwr`,
                detailTitle: 'Stage 1: Low-Noise Amplifier (LNA)',
                detailText: `Dominates system noise figure (${friisCascade.stageContributions[0]?.percentShare.toFixed(1)}% share) because its gain G1 attenuates all subsequent stage noise.`,
              },
              {
                id: 'fr_mix',
                title: 'Stage 2: Mixer',
                metric: `G=${mixGainDb}dB NF=${mixNfDb}dB`,
                subtext: `${friisCascade.stageContributions[1]?.percentShare.toFixed(1) ?? '0'}% of F_tot`,
                formula: 'Term 2: (F2 − 1)/G1',
                glyph: 'oscillator',
                tone: mixGainDb < 0 ? 'amber' : 'sky',
                arrowLabel: 'G1·G2',
                arrowSubLabel: `÷ G1`,
                detailTitle: 'Stage 2: Mixer / Passive Loss',
                detailText: `Contributes (F2 − 1)/G1 = ${friisCascade.stageContributions[1]?.contributionF.toFixed(4) ?? '0'} to total noise factor F_total.`,
              },
              {
                id: 'fr_if',
                title: 'Stage 3: IF Amp',
                metric: `G=${ifGainDb}dB NF=${ifNfDb}dB`,
                subtext: `${friisCascade.stageContributions[2]?.percentShare.toFixed(1) ?? '0'}% of F_tot`,
                formula: 'Term 3: (F3 − 1)/(G1·G2)',
                glyph: 'amp',
                tone: 'violet',
                arrowLabel: 'SNR_out',
                detailTitle: 'Stage 3: IF Amplifier',
                detailText: `Divided by G1·G2, contributing ${friisCascade.stageContributions[2]?.contributionF.toFixed(4) ?? '0'} (${friisCascade.stageContributions[2]?.percentShare.toFixed(1)}% share) to F_total = ${friisCascade.totalNoiseFactorF.toFixed(3)}.`,
              },
            ]}
          />

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          <div className="xl:col-span-4 space-y-4 bg-white border border-slate-200 rounded-lg p-4">
            <SelectControl
              label="Calculation Input Mode"
              value={nfMode}
              onChange={setNfMode}
              options={[
                { value: 'direct_powers', label: 'Direct Input & Output Powers (S_in, N_in, S_out, N_out)' },
                { value: 'gain_and_added_noise', label: 'Input Powers + Receiver Gain & Added Noise' },
              ]}
            />

            <SliderControl
              label="Input Signal Power (S_in)"
              value={sInMw}
              min={0.05}
              max={20}
              step={0.05}
              unit="mW"
              onChange={setSInMw}
            />
            <SliderControl
              label="Input Noise Power (N_in)"
              value={nInUw}
              min={0.1}
              max={50}
              step={0.1}
              unit="µW"
              onChange={setNInUw}
            />

            {nfMode === 'direct_powers' ? (
              <>
                <SliderControl
                  label="Output Signal Power (S_out)"
                  value={sOutMw}
                  min={0.05}
                  max={200}
                  step={0.1}
                  unit="mW"
                  onChange={setSOutMw}
                />
                <SliderControl
                  label="Output Noise Power (N_out)"
                  value={nOutUw}
                  min={0.1}
                  max={500}
                  step={0.5}
                  unit="µW"
                  onChange={setNOutUw}
                />
              </>
            ) : (
              <>
                <SliderControl
                  label="Receiver Power Gain (G)"
                  value={rxGainDb}
                  min={-10}
                  max={30}
                  step={0.5}
                  unit="dB"
                  onChange={setRxGainDb}
                />
                <SliderControl
                  label="Internal Added Output Noise (N_added)"
                  value={addedNoiseUw}
                  min={0}
                  max={200}
                  step={0.5}
                  unit="µW"
                  onChange={setAddedNoiseUw}
                />
              </>
            )}

            <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed space-y-1.5">
              <div className="font-semibold text-slate-900">Noise Factor vs Noise Figure</div>
              <p>
                <strong>Noise Factor (F)</strong> is the dimensionless linear ratio{' '}
                <span className="font-mono">F = SNR_in / SNR_out ≥ 1</span>.
              </p>
              <p>
                <strong>Noise Figure (NF)</strong> is the logarithmic decibel value{' '}
                <span className="font-mono">NF = 10·log10(F) dB ≥ 0 dB</span>. Never use NF (dB)
                directly inside linear thermal sensitivity multiplications.
              </p>
            </div>
          </div>

          <div className="xl:col-span-8 space-y-4">
            <ValidationBanner messages={nfResult.messages} />

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
              <div className="bg-white border border-slate-200 rounded-lg p-3.5">
                <div className="text-xs text-slate-500">Input SNR</div>
                <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {nfResult.valid ? `${nfResult.snrInDb.toFixed(2)} dB` : '—'}
                </div>
                <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                  Linear: {nfResult.valid ? nfResult.snrInLinear.toFixed(1) : '—'}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg p-3.5">
                <div className="text-xs text-slate-500">Output SNR</div>
                <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {nfResult.valid ? `${nfResult.snrOutDb.toFixed(2)} dB` : '—'}
                </div>
                <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                  Linear: {nfResult.valid ? nfResult.snrOutLinear.toFixed(1) : '—'}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg p-3.5">
                <div className="text-xs text-slate-500">Noise Factor (F)</div>
                <div className="text-xl font-bold font-mono tabular-nums text-sky-700 mt-1">
                  {nfResult.noiseFactorF.toFixed(3)}
                </div>
                <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                  Dimensionless ratio
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg p-3.5">
                <div className="text-xs text-slate-500">Noise Figure (NF)</div>
                <div className="text-xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
                  {nfResult.noiseFigureDb.toFixed(2)} dB
                </div>
                <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                  T_e = {nfResult.equivalentNoiseTempK.toFixed(1)} K
                </div>
              </div>
            </div>

            <SignalPlot
              title="Output SNR Degradation vs Receiver Noise Figure (NF)"
              subtitle={`Input SNR = ${nfResult.snrInDb.toFixed(2)} dB · Active operating point NF = ${nfResult.noiseFigureDb.toFixed(2)} dB`}
              description="Illustrates the linear relationship SNR_out(dB) = SNR_in(dB) - NF(dB). An ideal noiseless receiver (NF = 0 dB, F = 1) preserves input SNR; every decibel of Noise Figure directly reduces output SNR by 1 dB."
              xLabel="Receiver Noise Figure NF (dB)"
              yLabel="Output SNR (dB)"
              height={250}
              traces={[
                {
                  id: 'nf_line',
                  label: 'Output SNR Curve (SNR_in - NF)',
                  x: [0, 2, 4, 6, 8, 10, 12, 15],
                  y: [0, 2, 4, 6, 8, 10, 12, 15].map((nf) => nfResult.snrInDb - nf),
                  color: '#0284C7',
                  lineWidth: 2,
                },
                {
                  id: 'nf_op',
                  label: 'Current Receiver Operating Point',
                  x: [Math.max(0, nfResult.noiseFigureDb)],
                  y: [nfResult.snrOutDb],
                  color: '#DC2626',
                  showPoints: true,
                  lineWidth: 2,
                },
              ]}
            />

            {/* Cascaded Friis Noise Figure Section */}
            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    3-Stage Cascaded Receiver Friis Noise Figure
                  </h3>
                  <p className="text-xs text-slate-500 font-mono">
                    F_total = F₁ + (F₂ − 1)/G₁ + (F₃ − 1)/(G₁·G₂)
                  </p>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <div className="text-sm font-bold text-sky-700">
                    Total NF = {friisCascade.totalNoiseFigureDb.toFixed(2)} dB (F ={' '}
                    {friisCascade.totalNoiseFactorF.toFixed(3)})
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Net Chain Gain = {friisCascade.totalGainDb.toFixed(1)} dB
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="p-3 rounded border border-slate-200 bg-slate-50/70 space-y-2">
                  <div className="text-xs font-semibold text-slate-800">Stage 1: LNA Front-End</div>
                  <SliderControl
                    label="LNA Gain (G₁)"
                    value={lnaGainDb}
                    min={0}
                    max={30}
                    step={1}
                    unit="dB"
                    onChange={setLnaGainDb}
                  />
                  <SliderControl
                    label="LNA Noise Figure (NF₁)"
                    value={lnaNfDb}
                    min={0.3}
                    max={10}
                    step={0.1}
                    unit="dB"
                    onChange={setLnaNfDb}
                  />
                </div>
                <div className="p-3 rounded border border-slate-200 bg-slate-50/70 space-y-2">
                  <div className="text-xs font-semibold text-slate-800">Stage 2: Mixer / Loss</div>
                  <SliderControl
                    label="Mixer Gain (G₂)"
                    value={mixGainDb}
                    min={-15}
                    max={15}
                    step={1}
                    unit="dB"
                    onChange={setMixGainDb}
                  />
                  <SliderControl
                    label="Mixer Noise Figure (NF₂)"
                    value={mixNfDb}
                    min={1}
                    max={15}
                    step={0.5}
                    unit="dB"
                    onChange={setMixNfDb}
                  />
                </div>
                <div className="p-3 rounded border border-slate-200 bg-slate-50/70 space-y-2">
                  <div className="text-xs font-semibold text-slate-800">Stage 3: IF Amplifier</div>
                  <SliderControl
                    label="IF Gain (G₃)"
                    value={ifGainDb}
                    min={0}
                    max={40}
                    step={1}
                    unit="dB"
                    onChange={setIfGainDb}
                  />
                  <SliderControl
                    label="IF Noise Figure (NF₃)"
                    value={ifNfDb}
                    min={1}
                    max={15}
                    step={0.5}
                    unit="dB"
                    onChange={setIfNfDb}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs font-mono tabular-nums">
                {friisCascade.stageContributions.map((st) => (
                  <div
                    key={st.name}
                    className="p-2.5 rounded border border-slate-200 flex items-center justify-between"
                  >
                    <span className="text-slate-700 font-sans font-medium truncate pr-2">
                      {st.name}
                    </span>
                    <span className="text-slate-900 font-semibold shrink-0">
                      ΔF = {st.contributionF.toFixed(3)} ({st.percentShare.toFixed(1)}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <MeasurementsPanel
              title="Two-Port Receiver Noise Breakdown"
              rows={[
                {
                  label: 'Input Signal / Noise Power',
                  measured: `${formatWatts(sInMw * 1e-3)} / ${formatWatts(nInUw * 1e-6)}`,
                },
                {
                  label: 'Output Signal / Noise Power',
                  measured: `${formatWatts(nfResult.signalOutComputedW)} / ${formatWatts(nfResult.noiseOutComputedW)}`,
                },
                {
                  label: 'Receiver Power Gain (G)',
                  measured: `${nfResult.gainLinear.toFixed(3)}× (${nfResult.gainDb.toFixed(2)} dB)`,
                },
                {
                  label: 'Input / Output SNR (Linear)',
                  measured: `${nfResult.snrInLinear.toFixed(2)} → ${nfResult.snrOutLinear.toFixed(2)}`,
                },
                {
                  label: 'Noise Factor (F = SNR_in / SNR_out)',
                  measured: `${nfResult.noiseFactorF.toFixed(4)} (linear)`,
                },
                {
                  label: 'Noise Figure (NF = 10 log10 F)',
                  measured: `${nfResult.noiseFigureDb.toFixed(3)} dB`,
                },
                {
                  label: 'Equivalent Input Noise Temperature (T_e = 290(F - 1))',
                  measured: `${nfResult.equivalentNoiseTempK.toFixed(1)} K`,
                },
              ]}
            />
          </div>
          </div>
        </>
      )}

      {/* TAB 3: RECEIVER SENSITIVITY */}
      {activeTab === 'sensitivity' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          <div className="xl:col-span-4 space-y-4 bg-white border border-slate-200 rounded-lg p-4">
            <SliderControl
              label="Required Minimum SNR (SNR_min)"
              value={reqSnrMinDb}
              min={0}
              max={30}
              step={0.5}
              unit="dB"
              onChange={setReqSnrMinDb}
            />
            <SliderControl
              label="Receiver Bandwidth (B)"
              value={rxBandwidthKhz}
              min={1}
              max={5000}
              step={5}
              unit="kHz"
              onChange={setRxBandwidthKhz}
            />
            <SliderControl
              label="Receiver Noise Figure (NF)"
              value={rxNoiseFigureDb}
              min={0}
              max={15}
              step={0.2}
              unit="dB"
              onChange={setRxNoiseFigureDb}
            />
            <SliderControl
              label="Reference Temperature (T)"
              value={refTempK}
              min={50}
              max={450}
              step={5}
              unit="K"
              onChange={setRefTempK}
              hint={`Standard room temperature IEEE reference is 290 K (kT ≈ ${sensitivityResult.thermalNoiseDensityDbmPerHz.toFixed(2)} dBm/Hz)`}
            />

            <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed space-y-1">
              <div className="font-semibold text-slate-900">Sensitivity Equation</div>
              <div className="font-mono text-[11px] text-sky-800">
                S_min(W) = k · T · B · F · SNR_min
              </div>
              <div className="font-mono text-[11px] text-sky-800">
                S_min(dBm) = 10·log10(kTB·1000) + NF_dB + SNR_min,dB
              </div>
              <p className="text-[11px] text-slate-500">
                Uses Boltzmann constant k = 1.380649 × 10⁻²³ J/K and assumes matched thermal noise at
                temperature T across rectangular noise bandwidth B.
              </p>
            </div>
          </div>

          <div className="xl:col-span-8 space-y-4">
            <ValidationBanner messages={sensitivityResult.messages} />

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="bg-white border border-slate-200 rounded-lg p-3.5">
                <div className="text-xs text-slate-500">Thermal Noise Floor (kTB)</div>
                <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {sensitivityResult.thermalNoisePowerDbm.toFixed(2)} dBm
                </div>
                <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                  {formatWatts(sensitivityResult.thermalNoisePowerW)}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg p-3.5">
                <div className="text-xs text-slate-500">Receiver Noise Floor (kTBF)</div>
                <div className="text-xl font-bold font-mono tabular-nums text-amber-700 mt-1">
                  {sensitivityResult.effectiveNoiseFloorDbm.toFixed(2)} dBm
                </div>
                <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                  F = {sensitivityResult.noiseFactorF.toFixed(3)} ({rxNoiseFigureDb.toFixed(1)} dB)
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg p-3.5">
                <div className="text-xs text-slate-500">Receiver Sensitivity (S_min)</div>
                <div className="text-xl font-bold font-mono tabular-nums text-sky-700 mt-1">
                  {sensitivityResult.sensitivityDbm.toFixed(2)} dBm
                </div>
                <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                  {formatWatts(sensitivityResult.sensitivityW)}
                </div>
              </div>
            </div>

            <SignalPlot
              title="Receiver Sensitivity (dBm) vs Receiver Bandwidth"
              subtitle={`T = ${refTempK} K · Required SNR_min = ${reqSnrMinDb} dB · Active B = ${rxBandwidthKhz} kHz`}
              description="Shows how widening receiver bandwidth admits more thermal noise power (kTB), making sensitivity worse (less negative dBm) by 10 dB per decade of bandwidth."
              xLabel="Receiver Bandwidth (kHz)"
              yLabel="Minimum Detectable Signal S_min (dBm)"
              yZeroLine={false}
              height={250}
              traces={[
                {
                  id: 'sens_nf0',
                  label: 'Ideal Receiver (NF = 0 dB)',
                  x: sensitivityCurve.bwGridKhz,
                  y: sensitivityCurve.nf0,
                  color: '#059669',
                  dashed: true,
                  lineWidth: 1.5,
                },
                {
                  id: 'sens_cur',
                  label: `Active Receiver (NF = ${rxNoiseFigureDb.toFixed(1)} dB)`,
                  x: sensitivityCurve.bwGridKhz,
                  y: sensitivityCurve.nfCurrent,
                  color: '#0284C7',
                  showPoints: true,
                  lineWidth: 2,
                },
                {
                  id: 'sens_nf10',
                  label: 'Noisy Front-End (NF = 10 dB)',
                  x: sensitivityCurve.bwGridKhz,
                  y: sensitivityCurve.nf10,
                  color: '#D97706',
                  dashed: true,
                  lineWidth: 1.5,
                },
              ]}
            />

            <MeasurementsPanel
              title="Receiver Sensitivity Summary"
              rows={[
                {
                  label: 'Thermal Noise Density (k·T)',
                  measured: `${sensitivityResult.thermalNoiseDensityDbmPerHz.toFixed(3)} dBm/Hz`,
                },
                {
                  label: `Thermal Noise Power (k·T·B for B = ${rxBandwidthKhz} kHz)`,
                  measured: `${sensitivityResult.thermalNoisePowerDbm.toFixed(2)} dBm (${formatWatts(sensitivityResult.thermalNoisePowerW)})`,
                },
                {
                  label: 'Linear Noise Factor (F = 10^(NF/10))',
                  measured: `${sensitivityResult.noiseFactorF.toFixed(4)}`,
                },
                {
                  label: 'Required Minimum SNR (Linear / dB)',
                  measured: `${sensitivityResult.requiredSnrMinLinear.toFixed(2)} (${reqSnrMinDb.toFixed(2)} dB)`,
                },
                {
                  label: 'Minimum Detectable Signal / Sensitivity',
                  measured: `${sensitivityResult.sensitivityDbm.toFixed(2)} dBm (${formatWatts(sensitivityResult.sensitivityW)})`,
                },
              ]}
            />
          </div>
        </div>
      )}

      {/* TAB 4: LINK BUDGET */}
      {activeTab === 'link_budget' && (
        <>
          <BlockDiagramCard
            title="RF Free-Space Link Budget Block Diagram"
            subtitle="Tracks power gains and propagation losses in dBm/dB from transmitter output to receiver sensitivity threshold"
            rightBadge={`Status: ${linkBudgetResult.status} · Margin = ${linkBudgetResult.linkMarginDb >= 0 ? '+' : ''}${linkBudgetResult.linkMarginDb.toFixed(2)} dB`}
            defaultSelectedId="lb_fspl"
            nodes={[
              {
                id: 'lb_tx',
                title: 'Tx Output + Ant',
                metric: `EIRP ${(txPowerDbm + txGainDbi).toFixed(1)} dBm`,
                subtext: `${txPowerDbm}dBm + ${txGainDbi}dBi`,
                formula: 'EIRP = P_tx + G_tx',
                glyph: 'antenna',
                tone: 'sky',
                arrowLabel: 'EIRP',
                arrowSubLabel: `${(txPowerDbm + txGainDbi).toFixed(1)} dBm`,
                detailTitle: '1. Transmitter & Antenna Gain',
                detailText: `Radiates Effective Isotropic Radiated Power EIRP = P_tx (${txPowerDbm} dBm) + G_tx (${txGainDbi} dBi) = ${(txPowerDbm + txGainDbi).toFixed(1)} dBm.`,
              },
              {
                id: 'lb_fspl',
                title: 'Free-Space Loss',
                metric: `-${linkBudgetResult.fsplDb.toFixed(1)} dB`,
                subtext: `${distanceKm} km @ ${carrierFreqMhz} MHz`,
                formula: '20log10(4π·d·f / c)',
                glyph: 'noise',
                tone: 'amber',
                arrowLabel: '-FSPL',
                arrowSubLabel: `${(txPowerDbm + txGainDbi - linkBudgetResult.fsplDb).toFixed(1)} dBm`,
                detailTitle: '2. Free-Space Path Loss (FSPL)',
                detailText: `20·log10(4π·d·f / c) = ${linkBudgetResult.fsplDb.toFixed(2)} dB spherical spreading loss over ${distanceKm} km at ${carrierFreqMhz} MHz.`,
              },
              {
                id: 'lb_sys',
                title: 'Losses + Rx Ant',
                metric: `Net ${(rxGainDbi - sysLossDb).toFixed(1)} dB`,
                subtext: `+${rxGainDbi}dBi − ${sysLossDb}dB`,
                formula: `P_rx = ${linkBudgetResult.receivedPowerDbm.toFixed(1)} dBm`,
                glyph: 'amp',
                tone: 'violet',
                arrowLabel: 'P_rx',
                arrowSubLabel: `${linkBudgetResult.receivedPowerDbm.toFixed(1)} dBm`,
                detailTitle: '3. Cable Losses & Receiver Antenna',
                detailText: `Applies system cable/connector loss (-${sysLossDb} dB) and receiver antenna gain (+${rxGainDbi} dBi), giving P_rx = ${linkBudgetResult.receivedPowerDbm.toFixed(2)} dBm.`,
              },
              {
                id: 'lb_rx',
                title: 'Rx Sensitivity',
                metric: `S_min ${activeSensitivityDbm.toFixed(1)} dBm`,
                subtext: `Margin ${linkBudgetResult.linkMarginDb >= 0 ? '+' : ''}${linkBudgetResult.linkMarginDb.toFixed(1)} dB`,
                formula: 'Margin = P_rx−(S_min+M_fade)',
                glyph: 'threshold',
                tone:
                  linkBudgetResult.status === 'PASS'
                    ? 'emerald'
                    : linkBudgetResult.status === 'MARGINAL'
                    ? 'amber'
                    : 'rose',
                detailTitle: '4. Receiver Threshold & Link Margin',
                detailText: `Compares P_rx (${linkBudgetResult.receivedPowerDbm.toFixed(2)} dBm) against S_min + fade margin (${(activeSensitivityDbm + fadeMarginDb).toFixed(2)} dBm).`,
              },
            ]}
          />

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          <div className="xl:col-span-4 space-y-4 bg-white border border-slate-200 rounded-lg p-4">
            <SliderControl
              label="Transmit Power (P_tx)"
              value={txPowerDbm}
              min={-10}
              max={50}
              step={1}
              unit="dBm"
              onChange={setTxPowerDbm}
            />
            <SliderControl
              label="Tx Antenna Gain (G_tx)"
              value={txGainDbi}
              min={-5}
              max={30}
              step={0.5}
              unit="dBi"
              onChange={setTxGainDbi}
            />
            <SliderControl
              label="Rx Antenna Gain (G_rx)"
              value={rxGainDbi}
              min={-5}
              max={30}
              step={0.5}
              unit="dBi"
              onChange={setRxGainDbi}
            />
            <SliderControl
              label="System & Cable Losses (L_sys)"
              value={sysLossDb}
              min={0}
              max={20}
              step={0.5}
              unit="dB"
              onChange={setSysLossDb}
            />
            <SliderControl
              label="Link Distance (d)"
              value={distanceKm}
              min={0.05}
              max={100}
              step={0.1}
              unit="km"
              onChange={setDistanceKm}
            />
            <SliderControl
              label="Carrier Frequency (f)"
              value={carrierFreqMhz}
              min={50}
              max={6000}
              step={5}
              unit="MHz"
              onChange={setCarrierFreqMhz}
              hint={`Wavelength λ = ${(linkBudgetResult.wavelengthMeters * 100).toFixed(2)} cm`}
            />

            <div className="pt-3 border-t border-slate-200 space-y-3">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={syncSensitivityFromCalc}
                  onChange={(e) => setSyncSensitivityFromCalc(e.target.checked)}
                />
                Use Receiver Sensitivity from Sensitivity Tab ({sensitivityResult.sensitivityDbm.toFixed(1)} dBm)
              </label>

              {!syncSensitivityFromCalc && (
                <SliderControl
                  label="Custom Receiver Sensitivity (S_min)"
                  value={customSensitivityDbm}
                  min={-140}
                  max={-40}
                  step={1}
                  unit="dBm"
                  onChange={setCustomSensitivityDbm}
                />
              )}

              <SliderControl
                label="Required Fade Margin"
                value={fadeMarginDb}
                min={0}
                max={25}
                step={1}
                unit="dB"
                onChange={setFadeMarginDb}
              />
            </div>

            <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed">
              <strong>Free-Space LOS Assumptions:</strong> Assumes unobstructed far-field
              line-of-sight propagation (d ≫ λ), matched polarization, and isotropic antenna
              references (dBi). Real terrestrial paths suffer extra multipath fading, terrain
              diffraction, and atmospheric attenuation.
            </div>
          </div>

          <div className="xl:col-span-8 space-y-4">
            <ValidationBanner messages={linkBudgetResult.messages} />

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
              <div className="bg-white border border-slate-200 rounded-lg p-3.5">
                <div className="text-xs text-slate-500">FSPL Path Loss</div>
                <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {linkBudgetResult.fsplDb.toFixed(2)} dB
                </div>
                <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                  d = {distanceKm.toFixed(2)} km
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg p-3.5">
                <div className="text-xs text-slate-500">Received Power (P_rx)</div>
                <div className="text-xl font-bold font-mono tabular-nums text-sky-700 mt-1">
                  {linkBudgetResult.receivedPowerDbm.toFixed(2)} dBm
                </div>
                <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                  {formatWatts(linkBudgetResult.receivedPowerW)}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg p-3.5">
                <div className="text-xs text-slate-500">Sensitivity Threshold</div>
                <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {activeSensitivityDbm.toFixed(2)} dBm
                </div>
                <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                  + {fadeMarginDb} dB fade margin
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg p-3.5">
                <div className="text-xs text-slate-500">Net Link Margin</div>
                <div
                  className={`text-xl font-bold font-mono tabular-nums mt-1 ${
                    linkBudgetResult.status === 'PASS'
                      ? 'text-emerald-700'
                      : linkBudgetResult.status === 'MARGINAL'
                        ? 'text-amber-700'
                        : 'text-rose-700'
                  }`}
                >
                  {linkBudgetResult.linkMarginDb >= 0 ? '+' : ''}
                  {linkBudgetResult.linkMarginDb.toFixed(2)} dB
                </div>
                <div
                  className={`text-[11px] font-semibold mt-0.5 ${
                    linkBudgetResult.status === 'PASS'
                      ? 'text-emerald-700'
                      : linkBudgetResult.status === 'MARGINAL'
                        ? 'text-amber-700'
                        : 'text-rose-700'
                  }`}
                >
                  {linkBudgetResult.status === 'PASS'
                    ? '● Link Viable (≥ 10 dB margin)'
                    : linkBudgetResult.status === 'MARGINAL'
                      ? '▲ Marginal Link (0–10 dB)'
                      : '✖ Link Fails (< 0 dB margin)'}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <SignalPlot
                title="Link Power Progression (Tx → EIRP → FSPL → Rx)"
                subtitle="Step-by-step power level in dBm compared against sensitivity threshold"
                description="Tracks signal power across each stage of the RF link: Stage 1 (P_tx), Stage 2 (+G_tx = EIRP), Stage 3 (-L_sys), Stage 4 (-FSPL), Stage 5 (+G_rx = P_rx)."
                xLabel="Link Stage Index (1=Tx, 2=EIRP, 3=-Loss, 4=-FSPL, 5=Rx)"
                yLabel="Power Level (dBm)"
                yZeroLine={false}
                height={240}
                traces={[
                  {
                    id: 'lb_chain',
                    label: 'Signal Power Level (dBm)',
                    x: [1, 2, 3, 4, 5],
                    y: [
                      txPowerDbm,
                      linkBudgetResult.eirpDbm,
                      linkBudgetResult.eirpDbm - sysLossDb,
                      linkBudgetResult.eirpDbm - sysLossDb - linkBudgetResult.fsplDb,
                      linkBudgetResult.receivedPowerDbm,
                    ],
                    color: '#0284C7',
                    showPoints: true,
                    lineWidth: 2,
                  },
                  {
                    id: 'lb_sens',
                    label: 'Effective Sensitivity Threshold',
                    x: [1, 2, 3, 4, 5],
                    y: new Array(5).fill(activeSensitivityDbm + fadeMarginDb),
                    color: '#DC2626',
                    dashed: true,
                    lineWidth: 1.6,
                  },
                ]}
              />

              <SignalPlot
                title="Received Power vs Distance Sweep"
                subtitle={`f = ${carrierFreqMhz} MHz · Active distance d = ${distanceKm.toFixed(1)} km`}
                description="Plots P_rx(d) under inverse-square Friis attenuation against the receiver sensitivity limit. Where the blue curve drops below the dashed threshold, the link margin becomes negative."
                xLabel="Distance d (km)"
                yLabel="Power (dBm)"
                yZeroLine={false}
                height={240}
                traces={[
                  {
                    id: 'dist_prx',
                    label: 'Received Power P_rx(d)',
                    x: distanceSweep.dArr,
                    y: distanceSweep.prxArr,
                    color: '#0284C7',
                    lineWidth: 2,
                  },
                  {
                    id: 'dist_sens',
                    label: 'Sensitivity + Fade Threshold',
                    x: distanceSweep.dArr,
                    y: distanceSweep.sensArr,
                    color: '#DC2626',
                    dashed: true,
                    lineWidth: 1.6,
                  },
                ]}
              />

              <MeasurementsPanel
                title="Complete Friis Link Budget Ledger"
                rows={[
                  { label: 'Transmitter Output Power (P_tx)', measured: `${txPowerDbm.toFixed(2)} dBm` },
                  {
                    label: 'Effective Isotropic Radiated Power (EIRP = P_tx + G_tx)',
                    measured: `${linkBudgetResult.eirpDbm.toFixed(2)} dBm`,
                  },
                  {
                    label: 'Free-Space Path Loss (FSPL = 20 log10(4πdf/c))',
                    measured: `-${linkBudgetResult.fsplDb.toFixed(2)} dB`,
                  },
                  {
                    label: 'Receiver Antenna Gain / System Loss (+G_rx - L_sys)',
                    measured: `${(rxGainDbi - sysLossDb) >= 0 ? '+' : ''}${(rxGainDbi - sysLossDb).toFixed(2)} dB`,
                  },
                  {
                    label: 'Received Signal Power (P_rx)',
                    measured: `${linkBudgetResult.receivedPowerDbm.toFixed(2)} dBm (${formatWatts(linkBudgetResult.receivedPowerW)})`,
                  },
                  {
                    label: 'Gross Margin (P_rx - S_min)',
                    measured: `${linkBudgetResult.grossMarginDb >= 0 ? '+' : ''}${linkBudgetResult.grossMarginDb.toFixed(2)} dB`,
                  },
                  {
                    label: 'Net Margin After Fade Allowance',
                    measured: `${linkBudgetResult.linkMarginDb >= 0 ? '+' : ''}${linkBudgetResult.linkMarginDb.toFixed(2)} dB`,
                  },
                ]}
              />
            </div>
          </div>
          </div>
        </>
      )}
    </div>
  );
};
