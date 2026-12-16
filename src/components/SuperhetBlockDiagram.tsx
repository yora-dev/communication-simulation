import React, { useState } from 'react';
import { ArrowDown, ChevronLeft, ChevronRight } from 'lucide-react';
import type { SuperhetDemodMode } from '../receiver/superhet';

type StageId =
  | 'antenna'
  | 'rf_preselector'
  | 'mixer_lo'
  | 'if_filter'
  | 'agc'
  | 'demod'
  | 'baseband';

const STAGE_ORDER: StageId[] = [
  'antenna',
  'rf_preselector',
  'mixer_lo',
  'if_filter',
  'agc',
  'demod',
  'baseband',
];

export interface SuperhetBlockDiagramProps {
  mode: SuperhetDemodMode;
  desiredStationFreqHz: number;
  adjacentStationFreqHz: number;
  receiverTuneFreqHz: number;
  ifFrequencyHz: number;
  localOscillatorFreqHz: number;
  imageFreqHz: number;
  rfPreselectorBwHz: number;
  ifFilterBwHz: number;
  desiredInIfHz: number;
  imageInIfHz: number;
  adjacentInIfHz: number;
  imageRejectionRatioDb: number;
  adjacentRejectionDb: number;
  agcEnabled: boolean;
  imageLeaks: boolean;
  correlation: number;
}

export const SuperhetBlockDiagram: React.FC<SuperhetBlockDiagramProps> = ({
  mode,
  desiredStationFreqHz,
  adjacentStationFreqHz,
  receiverTuneFreqHz,
  ifFrequencyHz,
  localOscillatorFreqHz,
  imageFreqHz,
  rfPreselectorBwHz,
  ifFilterBwHz,
  desiredInIfHz,
  imageInIfHz,
  adjacentInIfHz,
  imageRejectionRatioDb,
  adjacentRejectionDb,
  agcEnabled,
  imageLeaks,
  correlation,
}) => {
  const [selectedStage, setSelectedStage] = useState<StageId>('mixer_lo');

  const sumFreqHz = localOscillatorFreqHz + desiredStationFreqHz;

  const stageDetails: Record<
    StageId,
    { title: string; io: string; formula: string; summary: string }
  > = {
    antenna: {
      title: '1. Multi-Station RF Antenna Input',
      io: `RF Spectrum → ${desiredStationFreqHz} / ${adjacentStationFreqHz} / ${imageFreqHz} Hz`,
      formula: `r_ant(t) = s_des(${desiredStationFreqHz}Hz) + s_adj(${adjacentStationFreqHz}Hz) + s_img(${imageFreqHz}Hz) + n(t)`,
      summary: `Captures all airborne stations simultaneously across the RF band alongside propagation loss and additive white Gaussian noise before front-end selectivity.`,
    },
    rf_preselector: {
      title: '2. Tunable RF Preselector BPF (Ganged with LO)',
      io: `All RF → Attenuated ${imageFreqHz} Hz (IRR ${imageRejectionRatioDb.toFixed(1)} dB)`,
      formula: `f_img = f_tune + 2·f_IF = ${imageFreqHz} Hz  |  H_RF(f) centered at ${receiverTuneFreqHz} Hz (BW ${rfPreselectorBwHz} Hz)`,
      summary: imageLeaks
        ? `Wide RF bandwidth (${rfPreselectorBwHz} Hz) fails to suppress the image station at ${imageFreqHz} Hz (IRR = ${imageRejectionRatioDb.toFixed(1)} dB), allowing image interference to reach the mixer.`
        : `Rejects the image station at ${imageFreqHz} Hz by ${imageRejectionRatioDb.toFixed(1)} dB prior to mixing while passing the desired channel at ${receiverTuneFreqHz} Hz.`,
    },
    mixer_lo: {
      title: '3. RF Mixer & High-Side Local Oscillator',
      io: `${desiredStationFreqHz} Hz × ${localOscillatorFreqHz} Hz → ${desiredInIfHz} Hz (diff) & ${sumFreqHz} Hz (sum)`,
      formula: `f_LO = f_tune + f_IF = ${localOscillatorFreqHz} Hz  |  cos(2πf_RF t)·cos(2πf_LO t) → ½[f_LO−f_RF] + ½[f_LO+f_RF]`,
      summary: `Non-linear frequency translation shifts both the desired station (|${localOscillatorFreqHz}−${desiredStationFreqHz}| = ${desiredInIfHz} Hz) and any surviving image (|${localOscillatorFreqHz}−${imageFreqHz}| = ${imageInIfHz} Hz) onto f_IF.`,
    },
    if_filter: {
      title: '4. Fixed Intermediate Frequency (IF) Bandpass Filter',
      io: `|f_LO ± f_RF| → ${ifFrequencyHz} Hz IF (BW ${ifFilterBwHz} Hz)`,
      formula: `H_IF(f) fixed at f_IF = ${ifFrequencyHz} Hz  |  Adjacent ${adjacentInIfHz} Hz suppressed (${adjacentRejectionDb.toFixed(1)} dB)`,
      summary: `Provides high-Q channel selectivity at a constant IF regardless of tuned station. Eliminates the ${sumFreqHz} Hz upper mixing sideband and rejects the adjacent channel at ${adjacentInIfHz} Hz.`,
    },
    agc: {
      title: '5. IF Amplifier & Automatic Gain Control (AGC)',
      io: `Filtered IF → ${agcEnabled ? 'Normalized IF Amplitude' : 'Uncompensated IF'}`,
      formula: agcEnabled
        ? `A_IF_out = K_AGC · v_IF(t)  where K_AGC tracks 1 / env_rms`
        : `A_IF_out = v_IF(t)  (AGC loop open; attenuation uncorrected)`,
      summary: agcEnabled
        ? 'Closed-loop feedback measures post-IF carrier level and scales IF gain automatically so fading and path loss do not distort demodulation.'
        : 'AGC disabled: channel attenuation passes straight to the demodulator, reducing recovered baseband amplitude.',
    },
    demod: {
      title:
        mode === 'am'
          ? '6. AM Envelope Detector at f_IF'
          : '6. FM Quadrature Discriminator at f_IF',
      io: `${ifFrequencyHz} Hz IF → Raw Baseband + Residual IF Ripple`,
      formula:
        mode === 'am'
          ? `e(t) = |s_IF(t) + j·H{s_IF(t)}| − DC_carrier`
          : `m̂(t) ∝ (1 / 2πk_f) · d/dt[unwrap ∠ s_a(t)] − f_IF`,
      summary:
        mode === 'am'
          ? `Rectifies/detects the ${ifFrequencyHz} Hz IF envelope and strips the DC carrier pedestal to extract the modulating waveform.`
          : `Converts instantaneous frequency variations around f_IF = ${ifFrequencyHz} Hz into baseband voltage via phase differentiation.`,
    },
    baseband: {
      title: '7. Baseband Audio LPF & Output m̂(t)',
      io: `Raw Demod → Baseband m̂(t) (r = ${correlation.toFixed(4)})`,
      formula: `H_LPF(f): pass [0, f_m], reject 2·f_IF (${2 * ifFrequencyHz} Hz) harmonics`,
      summary: `Smooths high-frequency detector switching products and IF leakage to deliver clean recovered baseband audio m̂(t) with correlation r = ${correlation.toFixed(4)}.`,
    },
  };

  const boxFill = (id: StageId, defaultFill = '#F8FAFC') =>
    selectedStage === id ? '#E0F2FE' : defaultFill;
  const boxStroke = (id: StageId, defaultStroke = '#64748B') =>
    selectedStage === id ? '#0284C7' : defaultStroke;

  const stepStage = (delta: number) => {
    const idx = STAGE_ORDER.indexOf(selectedStage);
    const next = (idx + delta + STAGE_ORDER.length) % STAGE_ORDER.length;
    setSelectedStage(STAGE_ORDER[next]);
  };

  const mobileStages: {
    id: StageId;
    label: string;
    metric: string;
    note: string;
    nextSignal?: string;
  }[] = [
    {
      id: 'antenna',
      label: '1. RF Antenna',
      metric: `${desiredStationFreqHz} / ${adjacentStationFreqHz} Hz`,
      note: `Image: ${imageFreqHz} Hz`,
      nextSignal: 'RF Band',
    },
    {
      id: 'rf_preselector',
      label: '2. RF Preselector BPF',
      metric: `BW ${rfPreselectorBwHz} Hz · IRR ${imageRejectionRatioDb.toFixed(1)} dB`,
      note: `Tuned: ${receiverTuneFreqHz} Hz (Ganged w/ LO)`,
      nextSignal: 'Filtered RF',
    },
    {
      id: 'mixer_lo',
      label: '3. Mixer & High-Side LO',
      metric: `f_LO = ${localOscillatorFreqHz} Hz`,
      note: `Diff = ${desiredInIfHz} Hz · Sum = ${sumFreqHz} Hz`,
      nextSignal: '|f_LO ± f_RF|',
    },
    {
      id: 'if_filter',
      label: '4. Fixed IF Bandpass Filter',
      metric: `f_IF = ${ifFrequencyHz} Hz (BW ${ifFilterBwHz} Hz)`,
      note: `Adj Rej: ${adjacentRejectionDb.toFixed(1)} dB`,
      nextSignal: `IF ${ifFrequencyHz} Hz`,
    },
    {
      id: 'agc',
      label: '5. IF Amp & AGC',
      metric: agcEnabled ? 'AGC Closed Loop' : 'AGC Open (Bypass)',
      note: agcEnabled ? 'Normalized IF envelope' : 'Gain uncompensated',
      nextSignal: 'Leveled IF',
    },
    {
      id: 'demod',
      label: mode === 'am' ? '6. AM Envelope Detector' : '6. FM Discriminator',
      metric: `at ${ifFrequencyHz} Hz IF`,
      note: mode === 'am' ? '|z_IF(t)| − DC' : 'd/dt(∠z_IF)',
      nextSignal: 'Raw Demod',
    },
    {
      id: 'baseband',
      label: '7. Audio LPF & Output',
      metric: `r = ${correlation.toFixed(3)}`,
      note: 'Recovers m̂(t)',
    },
  ];

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-900 leading-snug">
            Superheterodyne Receiver Architecture (Detailed Signal & Frequency Flow)
          </h2>
          <p className="text-[11px] text-slate-500 break-words">
            Click any block or use Prev/Next below to inspect frequency conversion, selectivity, and feedback control
          </p>
        </div>
        <div className="text-[11px] font-mono tabular-nums text-slate-700 break-words">
          f_tune = {receiverTuneFreqHz} Hz · f_LO = {localOscillatorFreqHz} Hz · f_IF = {ifFrequencyHz} Hz
        </div>
      </div>

      {/* Mobile Compact Vertical Signal Flow (< 640px) */}
      <div className="sm:hidden space-y-1">
        {mobileStages.map((st, idx) => {
          const isSel = selectedStage === st.id;
          return (
            <React.Fragment key={st.id}>
              <button
                type="button"
                onClick={() => setSelectedStage(st.id)}
                className={`w-full text-left rounded-md border px-3 py-2 transition-colors ${
                  isSel
                    ? 'bg-sky-50 border-sky-600 ring-1 ring-sky-600/20'
                    : 'bg-slate-50/70 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900">{st.label}</span>
                  <span className="text-[11px] font-mono tabular-nums font-semibold text-sky-700 text-right">
                    {st.metric}
                  </span>
                </div>
                <div className="text-[11px] font-mono text-slate-500 mt-0.5">{st.note}</div>
              </button>
              {idx < mobileStages.length - 1 && (
                <div className="flex items-center justify-center gap-1.5 py-0.5 text-[10px] font-mono text-slate-500">
                  <ArrowDown className="w-3 h-3 text-slate-400 shrink-0" />
                  {st.nextSignal && <span>{st.nextSignal}</span>}
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>

      {/* Tablet & Desktop Full-Width SVG Schematic */}
      <div className="hidden sm:block w-full">
        <svg
          viewBox="0 0 1040 278"
          className="w-full h-auto select-none block"
          role="img"
          aria-label="Detailed superheterodyne receiver block diagram"
        >
          <defs>
            <marker
              id="sh-arrow"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#475569" />
            </marker>
            <marker
              id="sh-arrow-amber"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#D97706" />
            </marker>
          </defs>

          {/* Subtle Functional Zone Brackets */}
          <g fill="#64748B" fontSize="9" fontFamily="ui-monospace, monospace" fontWeight="600">
            <path d="M 14 22 V 16 H 294 V 22" fill="none" stroke="#CBD5E1" strokeWidth="1" />
            <text x="154" y="12" textAnchor="middle">RF FRONT-END &amp; IMAGE REJECTION</text>

            <path d="M 306 22 V 16 H 416 V 22" fill="none" stroke="#CBD5E1" strokeWidth="1" />
            <text x="361" y="12" textAnchor="middle">CONVERSION</text>

            <path d="M 428 22 V 16 H 726 V 22" fill="none" stroke="#CBD5E1" strokeWidth="1" />
            <text x="577" y="12" textAnchor="middle">FIXED IF SELECTIVITY &amp; AGC</text>

            <path d="M 738 22 V 16 H 1026 V 22" fill="none" stroke="#CBD5E1" strokeWidth="1" />
            <text x="882" y="12" textAnchor="middle">DETECTION &amp; BASEBAND</text>
          </g>

          {/* Ganged Tuning Mechanical/Varactor Linkage */}
          <path
            d="M 216 124 L 216 232 L 296 232"
            fill="none"
            stroke="#0284C7"
            strokeWidth="1.5"
            strokeDasharray="4 3"
          />
          <text
            x="248"
            y="248"
            textAnchor="middle"
            fontSize="9.5"
            fontFamily="ui-monospace, monospace"
            fill="#0369A1"
            fontWeight="600"
          >
            Ganged Tuning (Δf_LO = Δf_tune)
          </text>

          {/* Block 0: Antenna */}
          <g onClick={() => setSelectedStage('antenna')} className="cursor-pointer">
            <rect
              x="12"
              y="38"
              width="86"
              height="86"
              rx="6"
              fill={boxFill('antenna')}
              stroke={boxStroke('antenna')}
              strokeWidth={selectedStage === 'antenna' ? 2.2 : 1.4}
            />
            <line x1="55" y1="73" x2="55" y2="48" stroke="#0F172A" strokeWidth="1.8" />
            <line x1="42" y1="48" x2="55" y2="61" stroke="#0F172A" strokeWidth="1.8" />
            <line x1="68" y1="48" x2="55" y2="61" stroke="#0F172A" strokeWidth="1.8" />
            <text x="55" y="88" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#0F172A">
              RF Antenna
            </text>
            <text x="55" y="102" textAnchor="middle" fontSize="8.8" fontFamily="ui-monospace, monospace" fill="#475569">
              {desiredStationFreqHz} / {adjacentStationFreqHz}
            </text>
            <text x="55" y="114" textAnchor="middle" fontSize="8.5" fontFamily="ui-monospace, monospace" fill="#64748B">
              img {imageFreqHz} Hz
            </text>
          </g>

          {/* Arrow: Antenna -> Preselector */}
          <line x1="98" y1="81" x2="140" y2="81" stroke="#475569" strokeWidth="1.8" markerEnd="url(#sh-arrow)" />
          <text x="119" y="72" textAnchor="middle" fontSize="8.2" fontFamily="ui-monospace, monospace" fill="#475569">
            RF Band
          </text>

          {/* Block 1: RF Preselector BPF */}
          <g onClick={() => setSelectedStage('rf_preselector')} className="cursor-pointer">
            <rect
              x="142"
              y="36"
              width="148"
              height="90"
              rx="6"
              fill={
                selectedStage === 'rf_preselector'
                  ? '#E0F2FE'
                  : imageLeaks
                  ? '#FFFBEB'
                  : '#F8FAFC'
              }
              stroke={
                selectedStage === 'rf_preselector'
                  ? '#0284C7'
                  : imageLeaks
                  ? '#D97706'
                  : '#64748B'
              }
              strokeWidth={selectedStage === 'rf_preselector' || imageLeaks ? 2.2 : 1.4}
            />
            <circle cx="142" cy="81" r="2.6" fill="#FFFFFF" stroke="#475569" strokeWidth="1.2" />
            <circle cx="290" cy="81" r="2.6" fill="#FFFFFF" stroke="#475569" strokeWidth="1.2" />
            <text x="151" y="53" textAnchor="start" fontSize="10.5" fontWeight="700" fill="#0F172A">
              RF Preselector
            </text>
            {/* Bandpass response glyph */}
            <g stroke={imageLeaks ? '#D97706' : '#0284C7'} strokeWidth="1.3" fill="none">
              <path d="M 263 55 Q 267 44 271.5 44 Q 276 44 280 55" />
              <line x1="262" y1="56" x2="281" y2="56" strokeOpacity="0.35" strokeWidth="1" />
            </g>
            <line x1="150" y1="60" x2="282" y2="60" stroke="#94A3B8" strokeOpacity="0.3" />
            <text x="216" y="76" textAnchor="middle" fontSize="9.8" fontFamily="ui-monospace, monospace" fontWeight="700" fill="#0369A1">
              f_c = {receiverTuneFreqHz} Hz
            </text>
            <text x="216" y="92" textAnchor="middle" fontSize="9" fontFamily="ui-monospace, monospace" fill="#475569">
              BW_RF = {rfPreselectorBwHz} Hz
            </text>
            <text
              x="216"
              y="112"
              textAnchor="middle"
              fontSize="9"
              fontFamily="ui-monospace, monospace"
              fontWeight="600"
              fill={imageLeaks ? '#B45309' : '#047857'}
            >
              {imageLeaks ? `IMG LEAK (${imageRejectionRatioDb.toFixed(1)} dB)` : `IRR = ${imageRejectionRatioDb.toFixed(1)} dB`}
            </text>
          </g>

          {/* Arrow: Preselector -> Mixer */}
          <line
            x1="292"
            y1="81"
            x2="334"
            y2="81"
            stroke={imageLeaks ? '#D97706' : '#475569'}
            strokeWidth="1.8"
            markerEnd={imageLeaks ? 'url(#sh-arrow-amber)' : 'url(#sh-arrow)'}
          />
          <text
            x="313"
            y="72"
            textAnchor="middle"
            fontSize="8.2"
            fontFamily="ui-monospace, monospace"
            fill={imageLeaks ? '#B45309' : '#475569'}
          >
            {imageLeaks ? 'des+img!' : 'f_RF'}
          </text>

          {/* Block 2: Mixer & LO */}
          <g onClick={() => setSelectedStage('mixer_lo')} className="cursor-pointer">
            <circle
              cx="362"
              cy="81"
              r="25"
              fill={selectedStage === 'mixer_lo' ? '#E0F2FE' : '#FFFFFF'}
              stroke={selectedStage === 'mixer_lo' ? '#0284C7' : '#334155'}
              strokeWidth={selectedStage === 'mixer_lo' ? 2.3 : 1.7}
            />
            <line x1="352" y1="71" x2="372" y2="91" stroke="#0F172A" strokeWidth="2" />
            <line x1="372" y1="71" x2="352" y2="91" stroke="#0F172A" strokeWidth="2" />
            <text x="362" y="45" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#0F172A">
              RF Mixer
            </text>

            {/* Arrow: LO -> Mixer */}
            <line x1="362" y1="176" x2="362" y2="109" stroke="#475569" strokeWidth="1.8" markerEnd="url(#sh-arrow)" />
            <text x="394" y="146" textAnchor="middle" fontSize="8.2" fontFamily="ui-monospace, monospace" fill="#0369A1">
              {localOscillatorFreqHz} Hz
            </text>

            {/* Local Oscillator */}
            <rect
              x="294"
              y="178"
              width="136"
              height="74"
              rx="6"
              fill={boxFill('mixer_lo', '#F0F9FF')}
              stroke={boxStroke('mixer_lo', '#0284C7')}
              strokeWidth={selectedStage === 'mixer_lo' ? 2.2 : 1.4}
            />
            <text x="303" y="196" textAnchor="start" fontSize="10.2" fontWeight="700" fill="#0F172A">
              Local Osc.
            </text>
            {/* Sine oscillator glyph */}
            <g stroke="#0284C7" strokeWidth="1.2" fill="none">
              <circle cx="412" cy="192" r="6.5" />
              <path d="M 407.5 192 Q 409.7 188 412 192 T 416.5 192" />
            </g>
            <text x="362" y="216" textAnchor="middle" fontSize="9.8" fontFamily="ui-monospace, monospace" fontWeight="700" fill="#0369A1">
              f_LO = {localOscillatorFreqHz} Hz
            </text>
            <text x="362" y="233" textAnchor="middle" fontSize="8.5" fontFamily="ui-monospace, monospace" fill="#475569">
              f_tune + f_IF (High-Side)
            </text>
          </g>

          {/* Arrow: Mixer -> IF Filter */}
          <line x1="387" y1="81" x2="432" y2="81" stroke="#475569" strokeWidth="1.8" markerEnd="url(#sh-arrow)" />
          <text x="410" y="72" textAnchor="middle" fontSize="8.4" fontFamily="ui-monospace, monospace" fill="#334155">
            |f_LO±f|
          </text>
          <text x="410" y="96" textAnchor="middle" fontSize="7.6" fontFamily="ui-monospace, monospace" fill="#64748B">
            {desiredInIfHz} / {sumFreqHz}
          </text>

          {/* Block 3: Fixed IF BPF */}
          <g onClick={() => setSelectedStage('if_filter')} className="cursor-pointer">
            <rect
              x="434"
              y="36"
              width="146"
              height="90"
              rx="6"
              fill={boxFill('if_filter', '#F5F3FF')}
              stroke={boxStroke('if_filter', '#7C3AED')}
              strokeWidth={selectedStage === 'if_filter' ? 2.2 : 1.4}
            />
            <circle cx="434" cy="81" r="2.6" fill="#FFFFFF" stroke="#475569" strokeWidth="1.2" />
            <circle cx="580" cy="81" r="2.6" fill="#FFFFFF" stroke="#475569" strokeWidth="1.2" />
            <text x="443" y="53" textAnchor="start" fontSize="10.5" fontWeight="700" fill="#0F172A">
              Fixed IF Filter
            </text>
            <g stroke="#7C3AED" strokeWidth="1.3" fill="none">
              <path d="M 553 55 Q 557 44 561.5 44 Q 566 44 570 55" />
              <line x1="552" y1="56" x2="571" y2="56" strokeOpacity="0.35" strokeWidth="1" />
            </g>
            <line x1="442" y1="60" x2="572" y2="60" stroke="#7C3AED" strokeOpacity="0.22" />
            <text x="507" y="76" textAnchor="middle" fontSize="9.8" fontFamily="ui-monospace, monospace" fontWeight="700" fill="#6D28D9">
              f_IF = {ifFrequencyHz} Hz
            </text>
            <text x="507" y="92" textAnchor="middle" fontSize="9" fontFamily="ui-monospace, monospace" fill="#475569">
              BW_IF = {ifFilterBwHz} Hz
            </text>
            <text x="507" y="112" textAnchor="middle" fontSize="8.6" fontFamily="ui-monospace, monospace" fill="#5B21B6">
              Adj→{adjacentInIfHz} Hz (-{adjacentRejectionDb.toFixed(0)}dB)
            </text>
          </g>

          {/* Arrow: IF Filter -> IF Amp & AGC */}
          <line x1="582" y1="81" x2="612" y2="81" stroke="#475569" strokeWidth="1.8" markerEnd="url(#sh-arrow)" />
          <text x="597" y="72" textAnchor="middle" fontSize="8.2" fontFamily="ui-monospace, monospace" fill="#475569">
            {ifFrequencyHz}Hz
          </text>

          {/* Block 4: IF Amp & AGC */}
          <g onClick={() => setSelectedStage('agc')} className="cursor-pointer">
            <rect
              x="614"
              y="38"
              width="112"
              height="86"
              rx="6"
              fill={boxFill('agc')}
              stroke={boxStroke('agc')}
              strokeWidth={selectedStage === 'agc' ? 2.2 : 1.4}
            />
            <circle cx="614" cy="81" r="2.6" fill="#FFFFFF" stroke="#475569" strokeWidth="1.2" />
            <circle cx="726" cy="81" r="2.6" fill="#FFFFFF" stroke="#475569" strokeWidth="1.2" />
            <text x="622" y="54" textAnchor="start" fontSize="10.2" fontWeight="700" fill="#0F172A">
              IF Amp &amp; AGC
            </text>
            {/* Variable-gain amplifier triangle glyph */}
            <g stroke={agcEnabled ? '#059669' : '#64748B'} strokeWidth="1.2" fill="none">
              <polygon points="704,44 704,55 717,49.5" />
              <line x1="702" y1="55" x2="716" y2="44" strokeWidth="1" />
            </g>
            <line x1="622" y1="60" x2="718" y2="60" stroke="#94A3B8" strokeOpacity="0.3" />
            <text
              x="670"
              y="79"
              textAnchor="middle"
              fontSize="9.8"
              fontFamily="ui-monospace, monospace"
              fontWeight="700"
              fill={agcEnabled ? '#047857' : '#64748B'}
            >
              {agcEnabled ? 'AGC: ACTIVE' : 'AGC: OFF'}
            </text>
            <text x="670" y="96" textAnchor="middle" fontSize="8.6" fontFamily="ui-monospace, monospace" fill="#475569">
              {agcEnabled ? 'Level Norm.' : 'Gain = 1.0×'}
            </text>
            <text x="670" y="113" textAnchor="middle" fontSize="8.2" fontFamily="ui-monospace, monospace" fill="#64748B">
              v_IF(t)
            </text>
          </g>

          {/* Arrow: IF Amp -> Demodulator */}
          <line x1="728" y1="81" x2="758" y2="81" stroke="#475569" strokeWidth="1.8" markerEnd="url(#sh-arrow)" />
          <text x="743" y="72" textAnchor="middle" fontSize="8.2" fontFamily="ui-monospace, monospace" fill="#475569">
            IF
          </text>

          {/* Block 5: Demodulator */}
          <g onClick={() => setSelectedStage('demod')} className="cursor-pointer">
            <rect
              x="760"
              y="38"
              width="134"
              height="86"
              rx="6"
              fill={boxFill('demod')}
              stroke={boxStroke('demod')}
              strokeWidth={selectedStage === 'demod' ? 2.2 : 1.4}
            />
            <circle cx="760" cy="81" r="2.6" fill="#FFFFFF" stroke="#475569" strokeWidth="1.2" />
            <circle cx="894" cy="81" r="2.6" fill="#FFFFFF" stroke="#475569" strokeWidth="1.2" />
            <text x="769" y="54" textAnchor="start" fontSize="10.2" fontWeight="700" fill="#0F172A">
              {mode === 'am' ? 'AM Envelope' : 'FM Discrim.'}
            </text>
            {mode === 'am' ? (
              <g stroke="#0284C7" strokeWidth="1.2" fill="none">
                <polygon points="872,44 872,54 880,49" />
                <line x1="880" y1="44" x2="880" y2="54" />
              </g>
            ) : (
              <g stroke="#0284C7" strokeWidth="1.2" fill="none">
                <path d="M 871 54 Q 875 54 878 49 T 885 44" />
              </g>
            )}
            <line x1="768" y1="60" x2="886" y2="60" stroke="#94A3B8" strokeOpacity="0.3" />
            <text x="827" y="78" textAnchor="middle" fontSize="9.5" fontFamily="ui-monospace, monospace" fontWeight="600" fill="#334155">
              {mode === 'am' ? '|z_IF(t)| − DC' : 'd/dt(∠z_IF)'}
            </text>
            <text x="827" y="95" textAnchor="middle" fontSize="8.8" fontFamily="ui-monospace, monospace" fill="#475569">
              at f_IF = {ifFrequencyHz} Hz
            </text>
            <text x="827" y="113" textAnchor="middle" fontSize="8.2" fontFamily="ui-monospace, monospace" fill="#64748B">
              Detector Stage
            </text>
          </g>

          {/* Arrow: Demodulator -> Audio LPF */}
          <line x1="896" y1="81" x2="926" y2="81" stroke="#475569" strokeWidth="1.8" markerEnd="url(#sh-arrow)" />
          <text x="911" y="72" textAnchor="middle" fontSize="8" fontFamily="ui-monospace, monospace" fill="#475569">
            raw
          </text>

          {/* Block 6: Baseband Audio LPF */}
          <g onClick={() => setSelectedStage('baseband')} className="cursor-pointer">
            <rect
              x="928"
              y="38"
              width="100"
              height="86"
              rx="6"
              fill={boxFill('baseband', '#ECFDF5')}
              stroke={boxStroke('baseband', '#059669')}
              strokeWidth={selectedStage === 'baseband' ? 2.2 : 1.4}
            />
            <circle cx="928" cy="81" r="2.6" fill="#FFFFFF" stroke="#475569" strokeWidth="1.2" />
            <text x="936" y="54" textAnchor="start" fontSize="10.2" fontWeight="700" fill="#0F172A">
              Audio LPF
            </text>
            <g stroke="#059669" strokeWidth="1.25" fill="none">
              <path d="M 1004 45 L 1012 45 Q 1016 45 1019 54" />
              <line x1="1004" y1="55" x2="1020" y2="55" strokeOpacity="0.35" strokeWidth="1" />
            </g>
            <line x1="935" y1="60" x2="1021" y2="60" stroke="#059669" strokeOpacity="0.22" />
            <text x="978" y="79" textAnchor="middle" fontSize="10" fontFamily="ui-monospace, monospace" fontWeight="700" fill="#047857">
              Out m̂(t)
            </text>
            <text x="978" y="96" textAnchor="middle" fontSize="9" fontFamily="ui-monospace, monospace" fill="#065F46">
              r = {correlation.toFixed(3)}
            </text>
            <text x="978" y="113" textAnchor="middle" fontSize="8" fontFamily="ui-monospace, monospace" fill="#047857">
              LPF Cutoff f_m
            </text>
          </g>

          {/* AGC Closed-Loop Feedback */}
          {agcEnabled && (
            <g>
              <path
                d="M 910 81 L 910 152 L 670 152 L 670 126"
                fill="none"
                stroke="#059669"
                strokeWidth="1.4"
                strokeDasharray="3 3"
                markerEnd="url(#sh-arrow)"
              />
              <text
                x="790"
                y="167"
                textAnchor="middle"
                fontSize="9"
                fontFamily="ui-monospace, monospace"
                fontWeight="600"
                fill="#047857"
              >
                AGC Envelope Level Feedback (K_AGC)
              </text>
            </g>
          )}
        </svg>
      </div>

      {/* Selected Block Live Technical Inspector */}
      <div className="bg-slate-50 border border-slate-200 rounded-md px-3 sm:px-3.5 py-2.5 text-xs space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="font-semibold text-slate-900">{stageDetails[selectedStage].title}</span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className="font-mono text-[11px] text-sky-700 break-words">
              {stageDetails[selectedStage].io}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => stepStage(-1)}
              className="inline-flex items-center gap-0.5 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded transition-colors whitespace-nowrap shrink-0"
              aria-label="Inspect previous receiver stage"
            >
              <ChevronLeft className="w-3 h-3" />
              Prev
            </button>
            <button
              type="button"
              onClick={() => stepStage(1)}
              className="inline-flex items-center gap-0.5 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded transition-colors whitespace-nowrap shrink-0"
              aria-label="Inspect next receiver stage"
            >
              Next
              <ChevronRight className="w-3 h-3" />
            </button>
          </div>
        </div>
        <div className="font-mono text-[11px] text-slate-800 bg-white border border-slate-200 rounded px-2.5 py-1 overflow-x-auto">
          {stageDetails[selectedStage].formula}
        </div>
        <div className="text-slate-600 leading-relaxed">{stageDetails[selectedStage].summary}</div>
      </div>
    </div>
  );
};
