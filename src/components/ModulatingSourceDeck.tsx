import React, { useRef } from 'react';
import { Upload } from 'lucide-react';
import { SelectControl, SliderControl } from './ControlDeck';
import type { DecodedAudioClip } from '../media/audioPipeline';
import { buildSampleVoiceBandWavFile } from '../media/audioSnippet';
import type { WaveformKind } from '../types/signal';

export type MessageSourceKind = 'waveform' | 'audio';

export const WAVEFORM_OPTIONS: { value: WaveformKind; label: string }[] = [
  { value: 'sinusoid', label: 'Sine Wave' },
  { value: 'cosine', label: 'Cosine Wave' },
  { value: 'square', label: 'Square Wave (Bipolar)' },
  { value: 'sawtooth', label: 'Sawtooth Wave' },
  { value: 'triangular', label: 'Triangular Wave' },
  { value: 'rectangular_pulse', label: 'Rectangular Pulse' },
];

interface ModulatingSourceDeckProps {
  sourceKind: MessageSourceKind;
  onSourceKindChange: (kind: MessageSourceKind) => void;
  waveform: WaveformKind;
  onWaveformChange: (waveform: WaveformKind) => void;
  dutyCycle: number;
  onDutyCycleChange: (dutyCycle: number) => void;
  messageFrequency: number;
  onMessageFrequencyChange: (freqHz: number) => void;
  minFreq?: number;
  maxFreq?: number;
  stepFreq?: number;
  freqHint?: string;
  audioClip: DecodedAudioClip | null;
  audioError: string | null;
  audioBandHz?: number;
  onAudioFileSelected: (file: File | undefined) => void;
}

export const ModulatingSourceDeck: React.FC<ModulatingSourceDeckProps> = ({
  sourceKind,
  onSourceKindChange,
  waveform,
  onWaveformChange,
  dutyCycle,
  onDutyCycleChange,
  messageFrequency,
  onMessageFrequencyChange,
  minFreq = 20,
  maxFreq = 400,
  stepFreq = 10,
  freqHint,
  audioClip,
  audioError,
  audioBandHz,
  onAudioFileSelected,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="space-y-3 pb-3 border-b border-slate-200">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-800">Modulating Signal Source</span>
        <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded text-[11px]">
          <button
            type="button"
            onClick={() => onSourceKindChange('waveform')}
            className={`px-2 py-0.5 rounded font-medium whitespace-nowrap ${
              sourceKind === 'waveform' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Waveform
          </button>
          <button
            type="button"
            onClick={() => onSourceKindChange('audio')}
            className={`px-2 py-0.5 rounded font-medium whitespace-nowrap ${
              sourceKind === 'audio' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Audio Clip
          </button>
        </div>
      </div>

      {sourceKind === 'waveform' ? (
        <>
          <SelectControl
            label="Modulating Signal Type"
            value={waveform}
            onChange={onWaveformChange}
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
              onChange={(v) => onDutyCycleChange(v / 100)}
            />
          )}
          <SliderControl
            label="Message Frequency (f_m)"
            value={messageFrequency}
            min={minFreq}
            max={maxFreq}
            step={stepFreq}
            unit="Hz"
            onChange={onMessageFrequencyChange}
            hint={freqHint}
          />
        </>
      ) : (
        <div className="space-y-2">
          <label className="flex flex-col items-center justify-center gap-1 border border-dashed border-slate-300 rounded-md p-2.5 bg-slate-50 hover:bg-slate-100/70 cursor-pointer text-center">
            <Upload className="w-4 h-4 text-sky-600" />
            <span className="text-xs font-medium text-slate-800">
              Upload Audio (WAV, MP3, OGG, M4A)
            </span>
            <input
              ref={inputRef}
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => onAudioFileSelected(e.target.files?.[0])}
            />
          </label>

          <button
            type="button"
            onClick={() => onAudioFileSelected(buildSampleVoiceBandWavFile())}
            className="w-full py-1.5 px-3 text-xs font-medium border border-slate-200 rounded text-slate-700 hover:bg-slate-50"
          >
            Load Built-In Test WAV
          </button>

          {audioError && <p className="text-[11px] text-red-600">{audioError}</p>}

          {audioClip ? (
            <div className="p-2 rounded border border-slate-200 bg-slate-50 text-[11px] text-slate-700">
              <div className="font-semibold text-slate-900 truncate">{audioClip.fileName}</div>
              <div>
                {audioClip.durationSec.toFixed(2)} s · Active slice LPF{' '}
                {audioBandHz ? `≤ ${audioBandHz.toFixed(0)} Hz` : ''}
              </div>
            </div>
          ) : (
            <p className="text-[11px] text-amber-700">
              Upload an audio file or load the built-in test WAV to modulate it.
            </p>
          )}
        </div>
      )}
    </div>
  );
};
