import React, { useState } from 'react';
import type { SuperhetDemodMode } from '../receiver/superhet';

type StageId = 'antenna' | 'rf_preselector' | 'mixer_lo' | 'if_filter' | 'agc' | 'demod' | 'baseband';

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

  const stageDetails: Record<StageId, { title: string; summary: string }> = {
    antenna: {
      title: '1. Multi-Station RF Antenna Input',
      summary: `Receives desired station (${desiredStationFreqHz} Hz), adjacent channel (${adjacentStationFreqHz} Hz), and image station (${imageFreqHz} Hz) plus channel path loss & AWGN.`,
    },
    rf_preselector: {
      title: '2. Tunable RF Preselector BPF (Ganged with LO)',
      summary: imageLeaks
        ? `Centered at ${receiverTuneFreqHz} Hz with wide BW = ${rfPreselectorBwHz} Hz. Image at ${imageFreqHz} Hz is NOT adequately suppressed (IRR = ${imageRejectionRatioDb.toFixed(1)} dB) and enters the mixer.`
        : `Centered at ${receiverTuneFreqHz} Hz with BW = ${rfPreselectorBwHz} Hz. Rejects the image at ${imageFreqHz} Hz by ${imageRejectionRatioDb.toFixed(1)} dB before frequency translation.`,
    },
    mixer_lo: {
      title: '3. RF Mixer & High-Side Local Oscillator (f_LO = f_tune + f_IF)',
      summary: `Multiplies RF by 2·cos(2π·${localOscillatorFreqHz}·t). Desired station translates to |${localOscillatorFreqHz} − ${desiredStationFreqHz}| = ${desiredInIfHz} Hz; any unrejected image also folds to |${localOscillatorFreqHz} − ${imageFreqHz}| = ${imageInIfHz} Hz.`,
    },
    if_filter: {
      title: '4. Fixed Intermediate Frequency (IF) Bandpass Filter',
      summary: `Always centered at f_IF = ${ifFrequencyHz} Hz (BW = ${ifFilterBwHz} Hz). Suppresses the sum frequency (f_RF + f_LO) and adjacent channel at ${adjacentInIfHz} Hz (${adjacentRejectionDb.toFixed(1)} dB RF rejection + IF selectivity).`,
    },
    agc: {
      title: '5. IF Amplifier & Automatic Gain Control (AGC)',
      summary: agcEnabled
        ? 'AGC active: compensates channel path attenuation ahead of the demodulator so signal level stays normalized.'
        : 'AGC bypassed: received path attenuation passes directly into the demodulator stage.',
    },
    demod: {
      title: mode === 'am' ? '6. AM Envelope Detector at f_IF' : '6. FM Quadrature Discriminator at f_IF',
      summary:
        mode === 'am'
          ? `Extracts the analytic envelope of the ${ifFrequencyHz} Hz IF carrier and removes the DC carrier term.`
          : `Differentiates unwrapped analytic phase around f_IF = ${ifFrequencyHz} Hz to recover instantaneous frequency deviation.`,
    },
    baseband: {
      title: '7. Baseband Audio LPF & Recovered Output m̂(t)',
      summary: `Removes residual high-frequency IF products to output m̂(t) with correlation r = ${correlation.toFixed(4)}.`,
    },
  };

  const boxFill = (id: StageId, defaultFill = '#F8FAFC') =>
    selectedStage === id ? '#E0F2FE' : defaultFill;
  const boxStroke = (id: StageId, defaultStroke = '#94A3B8') =>
    selectedStage === id ? '#0284C7' : defaultStroke;

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Superheterodyne Receiver Architecture (Live Signal Flow)
          </h2>
          <p className="text-[11px] text-slate-500">
            Click any block to inspect its live frequency translation, filtering, or demodulation role
          </p>
        </div>
        <div className="text-[11px] font-mono text-slate-600 bg-slate-50 border border-slate-200 rounded px-2.5 py-1">
          f_tune = {receiverTuneFreqHz} Hz · f_LO = {localOscillatorFreqHz} Hz · f_IF = {ifFrequencyHz} Hz
        </div>
      </div>

      <div className="overflow-x-auto">
        <svg
          viewBox="0 0 980 250"
          className="w-full min-w-[700px] h-auto select-none"
          role="img"
          aria-label="Superheterodyne receiver block diagram"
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

          {/* Ganged Tuning Dashed Linkage: RF Preselector <-> Local Oscillator */}
          <path
            d="M 195 112 L 195 210 L 295 210"
            fill="none"
            stroke="#0284C7"
            strokeWidth="1.5"
            strokeDasharray="4 3"
          />
          <text
            x="245"
            y="225"
            textAnchor="middle"
            fontSize="10"
            fontFamily="ui-monospace, monospace"
            fill="#0369A1"
            fontWeight="600"
          >
            Ganged Tuning
          </text>

          {/* Antenna Symbol & Input Node */}
          <g
            onClick={() => setSelectedStage('antenna')}
            className="cursor-pointer"
          >
            <rect
              x="12"
              y="34"
              width="78"
              height="76"
              rx="6"
              fill={boxFill('antenna')}
              stroke={boxStroke('antenna')}
              strokeWidth={selectedStage === 'antenna' ? 2 : 1.3}
            />
            {/* Antenna icon lines */}
            <line x1="51" y1="68" x2="51" y2="45" stroke="#0F172A" strokeWidth="1.8" />
            <line x1="39" y1="45" x2="51" y2="57" stroke="#0F172A" strokeWidth="1.8" />
            <line x1="63" y1="45" x2="51" y2="57" stroke="#0F172A" strokeWidth="1.8" />
            <text x="51" y="84" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0F172A">
              RF Antenna
            </text>
            <text
              x="51"
              y="98"
              textAnchor="middle"
              fontSize="9.5"
              fontFamily="ui-monospace, monospace"
              fill="#475569"
            >
              des + adj + img
            </text>
          </g>

          {/* Arrow: Antenna -> RF Preselector */}
          <line x1="90" y1="72" x2="122" y2="72" stroke="#475569" strokeWidth="1.8" markerEnd="url(#sh-arrow)" />

          {/* Block 1: Tunable RF Preselector BPF */}
          <g
            onClick={() => setSelectedStage('rf_preselector')}
            className="cursor-pointer"
          >
            <rect
              x="124"
              y="30"
              width="142"
              height="84"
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
              strokeWidth={selectedStage === 'rf_preselector' || imageLeaks ? 2 : 1.3}
            />
            <text x="195" y="50" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0F172A">
              RF Preselector BPF
            </text>
            <text
              x="195"
              y="67"
              textAnchor="middle"
              fontSize="10"
              fontFamily="ui-monospace, monospace"
              fill="#0369A1"
            >
              f_c = {receiverTuneFreqHz} Hz
            </text>
            <text
              x="195"
              y="82"
              textAnchor="middle"
              fontSize="10"
              fontFamily="ui-monospace, monospace"
              fill="#475569"
            >
              BW = {rfPreselectorBwHz} Hz
            </text>
            <text
              x="195"
              y="101"
              textAnchor="middle"
              fontSize="9.5"
              fontWeight="600"
              fill={imageLeaks ? '#B45309' : '#047857'}
            >
              {imageLeaks
                ? `Image Leaks (${imageRejectionRatioDb.toFixed(1)} dB)`
                : `IRR: ${imageRejectionRatioDb.toFixed(1)} dB`}
            </text>
          </g>

          {/* Arrow: RF Preselector -> Mixer */}
          <line
            x1="266"
            y1="72"
            x2="313"
            y2="72"
            stroke={imageLeaks ? '#D97706' : '#475569'}
            strokeWidth="1.8"
            markerEnd={imageLeaks ? 'url(#sh-arrow-amber)' : 'url(#sh-arrow)'}
          />

          {/* Block 2: Mixer (X) + Local Oscillator */}
          <g
            onClick={() => setSelectedStage('mixer_lo')}
            className="cursor-pointer"
          >
            {/* Mixer circle */}
            <circle
              cx="340"
              cy="72"
              r="25"
              fill={selectedStage === 'mixer_lo' ? '#E0F2FE' : '#FFFFFF'}
              stroke={selectedStage === 'mixer_lo' ? '#0284C7' : '#334155'}
              strokeWidth={selectedStage === 'mixer_lo' ? 2.2 : 1.6}
            />
            <line x1="330" y1="62" x2="350" y2="82" stroke="#0F172A" strokeWidth="2" />
            <line x1="350" y1="62" x2="330" y2="82" stroke="#0F172A" strokeWidth="2" />
            <text x="340" y="37" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#0F172A">
              RF Mixer
            </text>

            {/* Arrow: LO -> Mixer */}
            <line x1="340" y1="158" x2="340" y2="99" stroke="#475569" strokeWidth="1.8" markerEnd="url(#sh-arrow)" />

            {/* Local Oscillator box */}
            <rect
              x="275"
              y="160"
              width="130"
              height="68"
              rx="6"
              fill={boxFill('mixer_lo', '#F0F9FF')}
              stroke={boxStroke('mixer_lo', '#0284C7')}
              strokeWidth={selectedStage === 'mixer_lo' ? 2 : 1.4}
            />
            <text x="340" y="180" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0F172A">
              Local Oscillator
            </text>
            <text
              x="340"
              y="197"
              textAnchor="middle"
              fontSize="10"
              fontFamily="ui-monospace, monospace"
              fill="#0369A1"
              fontWeight="600"
            >
              f_LO = {localOscillatorFreqHz} Hz
            </text>
            <text x="340" y="213" textAnchor="middle" fontSize="9.5" fill="#475569">
              High-Side (f_tune + f_IF)
            </text>
          </g>

          {/* Arrow: Mixer -> IF BPF */}
          <line x1="365" y1="72" x2="408" y2="72" stroke="#475569" strokeWidth="1.8" markerEnd="url(#sh-arrow)" />
          <text
            x="387"
            y="62"
            textAnchor="middle"
            fontSize="9"
            fontFamily="ui-monospace, monospace"
            fill="#64748B"
          >
            |f_LO±f|
          </text>

          {/* Block 3: Fixed IF Bandpass Filter */}
          <g
            onClick={() => setSelectedStage('if_filter')}
            className="cursor-pointer"
          >
            <rect
              x="410"
              y="30"
              width="136"
              height="84"
              rx="6"
              fill={boxFill('if_filter', '#F5F3FF')}
              stroke={boxStroke('if_filter', '#7C3AED')}
              strokeWidth={selectedStage === 'if_filter' ? 2.2 : 1.4}
            />
            <text x="478" y="50" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0F172A">
              Fixed IF Filter
            </text>
            <text
              x="478"
              y="67"
              textAnchor="middle"
              fontSize="10"
              fontFamily="ui-monospace, monospace"
              fill="#6D28D9"
              fontWeight="600"
            >
              f_IF = {ifFrequencyHz} Hz
            </text>
            <text
              x="478"
              y="82"
              textAnchor="middle"
              fontSize="10"
              fontFamily="ui-monospace, monospace"
              fill="#475569"
            >
              BW = {ifFilterBwHz} Hz
            </text>
            <text
              x="478"
              y="101"
              textAnchor="middle"
              fontSize="9.5"
              fontFamily="ui-monospace, monospace"
              fill="#5B21B6"
            >
              Des→{desiredInIfHz} · Img→{imageInIfHz} Hz
            </text>
          </g>

          {/* Arrow: IF BPF -> IF Amp & AGC */}
          <line x1="546" y1="72" x2="574" y2="72" stroke="#475569" strokeWidth="1.8" markerEnd="url(#sh-arrow)" />

          {/* Block 4: IF Amplifier & AGC */}
          <g
            onClick={() => setSelectedStage('agc')}
            className="cursor-pointer"
          >
            <rect
              x="576"
              y="34"
              width="104"
              height="76"
              rx="6"
              fill={boxFill('agc')}
              stroke={boxStroke('agc')}
              strokeWidth={selectedStage === 'agc' ? 2 : 1.3}
            />
            <text x="628" y="56" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0F172A">
              IF Amp &amp; AGC
            </text>
            <text
              x="628"
              y="74"
              textAnchor="middle"
              fontSize="10"
              fontFamily="ui-monospace, monospace"
              fontWeight="600"
              fill={agcEnabled ? '#047857' : '#64748B'}
            >
              {agcEnabled ? 'AGC: ACTIVE' : 'AGC: OFF'}
            </text>
            <text x="628" y="92" textAnchor="middle" fontSize="9.5" fill="#475569">
              Path-Loss Gain
            </text>
          </g>

          {/* Arrow: AGC -> Demodulator */}
          <line x1="680" y1="72" x2="708" y2="72" stroke="#475569" strokeWidth="1.8" markerEnd="url(#sh-arrow)" />

          {/* Block 5: Demodulator */}
          <g
            onClick={() => setSelectedStage('demod')}
            className="cursor-pointer"
          >
            <rect
              x="710"
              y="34"
              width="124"
              height="76"
              rx="6"
              fill={boxFill('demod')}
              stroke={boxStroke('demod')}
              strokeWidth={selectedStage === 'demod' ? 2 : 1.3}
            />
            <text x="772" y="56" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0F172A">
              {mode === 'am' ? 'AM Envelope' : 'FM Discriminator'}
            </text>
            <text x="772" y="72" textAnchor="middle" fontSize="10" fill="#334155">
              Demodulator
            </text>
            <text
              x="772"
              y="91"
              textAnchor="middle"
              fontSize="9.5"
              fontFamily="ui-monospace, monospace"
              fill="#475569"
            >
              at f_IF = {ifFrequencyHz} Hz
            </text>
          </g>

          {/* Arrow: Demodulator -> Baseband LPF & Output */}
          <line x1="834" y1="72" x2="862" y2="72" stroke="#475569" strokeWidth="1.8" markerEnd="url(#sh-arrow)" />

          {/* Block 6: Baseband LPF & Output */}
          <g
            onClick={() => setSelectedStage('baseband')}
            className="cursor-pointer"
          >
            <rect
              x="864"
              y="34"
              width="104"
              height="76"
              rx="6"
              fill={boxFill('baseband', '#ECFDF5')}
              stroke={boxStroke('baseband', '#059669')}
              strokeWidth={selectedStage === 'baseband' ? 2.2 : 1.4}
            />
            <text x="916" y="56" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0F172A">
              Audio LPF
            </text>
            <text
              x="916"
              y="74"
              textAnchor="middle"
              fontSize="10.5"
              fontFamily="ui-monospace, monospace"
              fontWeight="700"
              fill="#047857"
            >
              Output m̂(t)
            </text>
            <text
              x="916"
              y="92"
              textAnchor="middle"
              fontSize="9.5"
              fontFamily="ui-monospace, monospace"
              fill="#065F46"
            >
              r = {correlation.toFixed(3)}
            </text>
          </g>

          {/* AGC Feedback Loop (from Demod output back to IF Amp & AGC) */}
          {agcEnabled && (
            <g>
              <path
                d="M 848 72 L 848 134 L 628 134 L 628 112"
                fill="none"
                stroke="#059669"
                strokeWidth="1.3"
                strokeDasharray="3 3"
                markerEnd="url(#sh-arrow)"
              />
              <text
                x="738"
                y="147"
                textAnchor="middle"
                fontSize="9.5"
                fontFamily="ui-monospace, monospace"
                fill="#047857"
              >
                AGC Level Feedback
              </text>
            </g>
          )}
        </svg>
      </div>

      {/* Selected Block Live Summary */}
      <div className="bg-slate-50 border border-slate-200 rounded-md px-3.5 py-2.5 text-xs">
        <div className="font-semibold text-slate-900">{stageDetails[selectedStage].title}</div>
        <div className="text-slate-600 mt-0.5 leading-relaxed">
          {stageDetails[selectedStage].summary}
        </div>
      </div>
    </div>
  );
};
