import React, { useEffect, useState } from 'react';
import { Volume2, Square } from 'lucide-react';
import type { SignalData } from '../types/signal';
import { playSignalAudio, stopSignalAudio } from '../utils/audio';

interface AudioPlayerBarProps {
  signals: { id: string; label: string; signal: SignalData }[];
}

export const AudioPlayerBar: React.FC<AudioPlayerBarProps> = ({ signals }) => {
  const [playingId, setPlayingId] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      stopSignalAudio();
    };
  }, []);

  const handleToggle = async (item: { id: string; signal: SignalData }) => {
    if (playingId === item.id) {
      stopSignalAudio();
      setPlayingId(null);
      return;
    }
    setPlayingId(item.id);
    const ok = await playSignalAudio(item.signal, 1.2, () => {
      setPlayingId((curr) => (curr === item.id ? null : curr));
    });
    if (!ok) setPlayingId(null);
  };

  return (
    <div className="flex flex-wrap items-center gap-2 bg-white border border-slate-200 rounded-lg px-3 py-2">
      <span className="text-xs font-medium text-slate-600 mr-1">Web Audio Audition:</span>
      {signals.map((item) => {
        const isPlaying = playingId === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => handleToggle(item)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
              isPlaying
                ? 'bg-sky-600 border-sky-600 text-white'
                : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            {isPlaying ? <Square className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
            {item.label}
          </button>
        );
      })}
    </div>
  );
};
