import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Film,
  Music,
  Pause,
  Play,
  RotateCcw,
  Square,
  Upload,
  Volume2,
} from 'lucide-react';
import { BlockDiagramCard } from '../components/BlockDiagramCard';
import { SelectControl, SliderControl, ValidationBanner } from '../components/ControlDeck';
import { MeasurementsPanel } from '../components/MeasurementsPanel';
import { SignalPlot } from '../components/SignalPlot';
import { SpectrogramPlot } from '../components/SpectrogramPlot';
import {
  AUDIO_BASEBAND_RATE_HZ,
  AUDIO_CARRIER_FREQ_HZ,
  AUDIO_MAX_DURATION_SEC,
  AUDIO_RF_RATE_HZ,
  runAudioCommunicationPipeline,
  validateAndDecodeAudioFile,
  type AudioTransmissionResult,
  type DecodedAudioClip,
} from '../media/audioPipeline';
import { buildSampleVoiceBandWavFile } from '../media/audioSnippet';
import {
  DEMODULATOR_CATALOG,
  MODULATION_CATALOG,
  MODULATION_ORDER,
  getCompatibleDemodulators,
  getDefaultDemodulator,
} from '../modulation/registry';
import {
  generateSyntheticTestVideoClip,
  runVideoCommunicationPipeline,
  validateAndExtractVideoFrames,
  VIDEO_MAX_DURATION_SEC,
  type DecodedVideoClip,
  type VideoDigitalMod,
  type VideoSourceCodec,
  type VideoTransmissionResult,
} from '../media/videoPipeline';
import type { DemodulatorKind, SystemModulationType } from '../types/signal';
import { exportSignalsToCsv } from '../utils/validation';

type MediaTab = 'audio' | 'video';

export const MediaCommPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<MediaTab>('audio');

  // =========================================================================
  // AUDIO LAB STATE
  // =========================================================================
  const [audioClip, setAudioClip] = useState<DecodedAudioClip | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [audioLoading, setAudioLoading] = useState(false);
  const [audioProgress, setAudioProgress] = useState<number>(0);
  const [audioRunning, setAudioRunning] = useState(false);
  const [audioResult, setAudioResult] = useState<AudioTransmissionResult | null>(null);

  const [audioModType, setAudioModType] = useState<SystemModulationType>('am_conventional');
  const [audioDemodType, setAudioDemodType] = useState<DemodulatorKind>('envelope_analytic');
  const [audioAmIndex, setAudioAmIndex] = useState(0.8);
  const [audioVsbRatio, setAudioVsbRatio] = useState(0.3);
  const [audioFmDevHz, setAudioFmDevHz] = useState(2500);
  const [audioPmDevRad, setAudioPmDevRad] = useState(1.8);
  const [audioRcMs, setAudioRcMs] = useState(1.5);
  const [audioPhaseErrDeg, setAudioPhaseErrDeg] = useState(0);
  const [audioFreqOffsetHz, setAudioFreqOffsetHz] = useState(0);
  const [audioPllBwHz, setAudioPllBwHz] = useState(3200);
  const [audioAttenDb, setAudioAttenDb] = useState(6);
  const [audioSnrDb, setAudioSnrDb] = useState(18);
  const [audioNoiseEnabled, setAudioNoiseEnabled] = useState(true);
  const [audioAgcEnabled, setAudioAgcEnabled] = useState(true);
  const [audioSeed, setAudioSeed] = useState(42);

  const [origAudioUrl, setOrigAudioUrl] = useState<string | null>(null);
  const [recAudioUrl, setRecAudioUrl] = useState<string | null>(null);
  const origAudioRef = useRef<HTMLAudioElement>(null);
  const recAudioRef = useRef<HTMLAudioElement>(null);
  const audioAbortRef = useRef<AbortController | null>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);

  // =========================================================================
  // VIDEO LAB STATE
  // =========================================================================
  const [videoClip, setVideoClip] = useState<DecodedVideoClip | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [videoExtractPct, setVideoExtractPct] = useState<number>(0);
  const [videoExtracting, setVideoExtracting] = useState(false);
  const [videoTransmitPct, setVideoTransmitPct] = useState<number>(0);
  const [videoTransmitting, setVideoTransmitting] = useState(false);
  const [videoResult, setVideoResult] = useState<VideoTransmissionResult | null>(null);

  const [videoCodec, setVideoCodec] = useState<VideoSourceCodec>('dct_8x8');
  const [videoDctQuality, setVideoDctQuality] = useState(55);
  const [videoPcmBits, setVideoPcmBits] = useState(4);
  const [videoMod, setVideoMod] = useState<VideoDigitalMod>('qpsk');
  const [videoEbN0Db, setVideoEbN0Db] = useState(9);
  const [videoNoiseEnabled, setVideoNoiseEnabled] = useState(true);
  const [videoPacketLossPct, setVideoPacketLossPct] = useState(0);
  const [videoTargetFps, setVideoTargetFps] = useState(6);
  const [videoResMode, setVideoResMode] = useState<'96x72' | '128x96'>('96x72');
  const [videoSeed, setVideoSeed] = useState(42);

  // Reconstructed canvas player state
  const [playFrameIdx, setPlayFrameIdx] = useState(0);
  const [isPlayingFrames, setIsPlayingFrames] = useState(false);
  const origCanvasRef = useRef<HTMLCanvasElement>(null);
  const recCanvasRef = useRef<HTMLCanvasElement>(null);
  const origVideoRef = useRef<HTMLVideoElement>(null);
  const videoAbortRef = useRef<AbortController | null>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);

  // Object URL cleanup on change or unmount
  useEffect(() => {
    return () => {
      if (origAudioUrl) URL.revokeObjectURL(origAudioUrl);
    };
  }, [origAudioUrl]);

  useEffect(() => {
    return () => {
      if (recAudioUrl) URL.revokeObjectURL(recAudioUrl);
    };
  }, [recAudioUrl]);

  useEffect(() => {
    return () => {
      if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
    };
  }, [videoPreviewUrl]);

  useEffect(() => {
    return () => {
      audioAbortRef.current?.abort();
      videoAbortRef.current?.abort();
    };
  }, []);

  // =========================================================================
  // AUDIO HANDLERS
  // =========================================================================
  const runAudioLink = async (clipToUse: DecodedAudioClip) => {
    audioAbortRef.current?.abort();
    const ctrl = new AbortController();
    audioAbortRef.current = ctrl;
    setAudioRunning(true);
    setAudioProgress(0);
    setAudioError(null);

    try {
      const res = await runAudioCommunicationPipeline(
        clipToUse,
        {
          modulationType: audioModType,
          demodulatorType: audioDemodType,
          carrierAmplitude: 1.0,
          amModulationIndex: audioAmIndex,
          vsbVestigeRatio: audioVsbRatio,
          fmFrequencyDeviationHz: audioFmDevHz,
          pmPhaseDeviationRad: audioPmDevRad,
          attenuationDb: audioAttenDb,
          snrDb: audioSnrDb,
          noiseEnabled: audioNoiseEnabled,
          agcEnabled: audioAgcEnabled,
          seed: audioSeed,
          rcTimeConstantMs: audioRcMs,
          phaseErrorDeg: audioPhaseErrDeg,
          freqOffsetHz: audioFreqOffsetHz,
          pllLoopBwHz: audioPllBwHz,
        },
        (pct) => setAudioProgress(pct),
        ctrl.signal
      );
      if (ctrl.signal.aborted) return;

      setOrigAudioUrl(URL.createObjectURL(res.originalWavBlob));
      setRecAudioUrl(URL.createObjectURL(res.recoveredWavBlob));
      setAudioResult(res);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setAudioError((err as Error).message || 'Audio pipeline failed.');
      }
    } finally {
      if (audioAbortRef.current === ctrl) {
        setAudioRunning(false);
      }
    }
  };

  const handleAudioFileSelected = async (file: File | undefined) => {
    if (!file) return;
    audioAbortRef.current?.abort();
    setAudioLoading(true);
    setAudioError(null);
    setAudioResult(null);

    try {
      const decoded = await validateAndDecodeAudioFile(file);
      setAudioClip(decoded);
      setAudioLoading(false);
      await runAudioLink(decoded);
    } catch (err) {
      setAudioClip(null);
      setAudioLoading(false);
      setAudioError((err as Error).message || 'Could not decode audio file.');
    }
  };

  const handleResetAudio = () => {
    audioAbortRef.current?.abort();
    setAudioClip(null);
    setAudioResult(null);
    setAudioError(null);
    setAudioLoading(false);
    setAudioRunning(false);
    setAudioProgress(0);
    setOrigAudioUrl(null);
    setRecAudioUrl(null);
    if (audioInputRef.current) audioInputRef.current.value = '';
    setAudioModType('am_conventional');
    setAudioDemodType('envelope_analytic');
    setAudioAmIndex(0.8);
    setAudioVsbRatio(0.3);
    setAudioFmDevHz(2500);
    setAudioPmDevRad(1.8);
    setAudioRcMs(1.5);
    setAudioPhaseErrDeg(0);
    setAudioFreqOffsetHz(0);
    setAudioPllBwHz(3200);
    setAudioAttenDb(6);
    setAudioSnrDb(18);
    setAudioNoiseEnabled(true);
    setAudioAgcEnabled(true);
    setAudioSeed(42);
  };

  // =========================================================================
  // VIDEO HANDLERS
  // =========================================================================
  const runVideoLink = async (clipToUse: DecodedVideoClip) => {
    videoAbortRef.current?.abort();
    const ctrl = new AbortController();
    videoAbortRef.current = ctrl;
    setVideoTransmitting(true);
    setVideoTransmitPct(0);
    setVideoError(null);
    setIsPlayingFrames(false);

    try {
      const res = await runVideoCommunicationPipeline(
        clipToUse,
        {
          codec: videoCodec,
          dctQuality: videoDctQuality,
          pcmBitDepth: videoPcmBits,
          modulation: videoMod,
          ebN0Db: videoEbN0Db,
          noiseEnabled: videoNoiseEnabled,
          packetLossPercent: videoPacketLossPct,
          seed: videoSeed,
        },
        (pct) => setVideoTransmitPct(pct),
        ctrl.signal
      );
      if (ctrl.signal.aborted) return;
      setVideoResult(res);
      setPlayFrameIdx(0);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setVideoError((err as Error).message || 'Video transmission failed.');
      }
    } finally {
      if (videoAbortRef.current === ctrl) {
        setVideoTransmitting(false);
      }
    }
  };

  const handleVideoFileSelected = async (file: File | undefined) => {
    if (!file) return;
    videoAbortRef.current?.abort();
    const ctrl = new AbortController();
    videoAbortRef.current = ctrl;

    setVideoExtracting(true);
    setVideoExtractPct(0);
    setVideoError(null);
    setVideoResult(null);
    setIsPlayingFrames(false);

    const [tw, th] = videoResMode === '128x96' ? [128, 96] : [96, 72];
    try {
      const { clip, previewObjectUrl } = await validateAndExtractVideoFrames(file, {
        targetWidth: tw,
        targetHeight: th,
        targetFps: videoTargetFps,
        onProgress: (pct) => setVideoExtractPct(pct),
        signal: ctrl.signal,
      });
      if (ctrl.signal.aborted) {
        URL.revokeObjectURL(previewObjectUrl);
        return;
      }
      setVideoPreviewUrl(previewObjectUrl);
      setVideoClip(clip);
      setVideoExtracting(false);
      await runVideoLink(clip);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setVideoClip(null);
        setVideoPreviewUrl(null);
        setVideoError((err as Error).message || 'Could not process video file.');
      }
      setVideoExtracting(false);
    }
  };

  const handleLoadSyntheticVideo = async () => {
    videoAbortRef.current?.abort();
    setVideoError(null);
    setVideoPreviewUrl(null);
    const [tw, th] = videoResMode === '128x96' ? [128, 96] : [96, 72];
    const clip = generateSyntheticTestVideoClip(tw, th, videoTargetFps, 3.0);
    setVideoClip(clip);
    await runVideoLink(clip);
  };

  const handleResetVideo = () => {
    videoAbortRef.current?.abort();
    setIsPlayingFrames(false);
    setVideoClip(null);
    setVideoPreviewUrl(null);
    setVideoResult(null);
    setVideoError(null);
    setVideoExtracting(false);
    setVideoTransmitting(false);
    setVideoExtractPct(0);
    setVideoTransmitPct(0);
    setPlayFrameIdx(0);
    if (videoInputRef.current) videoInputRef.current.value = '';
    setVideoCodec('dct_8x8');
    setVideoDctQuality(55);
    setVideoPcmBits(4);
    setVideoMod('qpsk');
    setVideoEbN0Db(9);
    setVideoNoiseEnabled(true);
    setVideoPacketLossPct(0);
    setVideoTargetFps(6);
    setVideoResMode('96x72');
    setVideoSeed(42);
  };

  // Playback timer for extracted/reconstructed video frames
  useEffect(() => {
    if (!isPlayingFrames || !videoClip || videoClip.frames.length === 0) return;
    const intervalMs = Math.max(40, Math.round(1000 / Math.max(1, videoClip.fps)));
    const id = window.setInterval(() => {
      setPlayFrameIdx((prev) => (prev + 1) % videoClip.frames.length);
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [isPlayingFrames, videoClip]);

  // Paint active Original and Reconstructed frames onto canvases
  useEffect(() => {
    if (!videoClip || videoClip.frames.length === 0) return;
    const idx = Math.min(playFrameIdx, videoClip.frames.length - 1);
    const origFrame = videoClip.frames[idx];
    if (origCanvasRef.current) {
      const c = origCanvasRef.current;
      c.width = origFrame.width;
      c.height = origFrame.height;
      const ctx = c.getContext('2d');
      if (ctx) {
        const img = ctx.createImageData(origFrame.width, origFrame.height);
        img.data.set(origFrame.rgba);
        ctx.putImageData(img, 0, 0);
      }
    }
    if (videoResult && videoResult.reconstructedFrames[idx] && recCanvasRef.current) {
      const recFrame = videoResult.reconstructedFrames[idx];
      const c = recCanvasRef.current;
      c.width = recFrame.width;
      c.height = recFrame.height;
      const ctx = c.getContext('2d');
      if (ctx) {
        const img = ctx.createImageData(recFrame.width, recFrame.height);
        img.data.set(recFrame.rgba);
        ctx.putImageData(img, 0, 0);
      }
    }
  }, [playFrameIdx, videoClip, videoResult]);

  // Downsample long audio waveforms cleanly for responsive chart rendering (<= 4000 pts)
  const audioWaveOverlay = useMemo(() => {
    if (!audioResult) return null;
    const orig = audioResult.originalBaseband;
    const rec = audioResult.recoveredBaseband;
    const n = orig.samples.length;
    const stride = Math.max(1, Math.ceil(n / 3600));
    const t: number[] = [];
    const o: number[] = [];
    const r: number[] = [];
    for (let i = 0; i < n; i += stride) {
      t.push(orig.time[i]);
      o.push(orig.samples[i]);
      r.push(rec.samples[i]);
    }
    return { t, o, r };
  }, [audioResult]);

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg px-3 sm:px-4 py-3">
        <div className="min-w-0">
          <h1 className="text-base sm:text-lg font-bold text-slate-900">
            Multimedia Communication Lab: Real Audio & Video Transmission
          </h1>
          <p className="text-xs text-slate-500">
            Upload audio (≤ 25 MB, ≤ {AUDIO_MAX_DURATION_SEC} s) or video (≤ 50 MB, ≤ {VIDEO_MAX_DURATION_SEC} s) ·
            Real modulation, AWGN channel, demodulation, spectrogram &amp; frame reconstruction
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setActiveTab('audio')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'audio'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Music className="w-3.5 h-3.5" />
              Audio Comm Lab
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('video')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'video'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Film className="w-3.5 h-3.5" />
              Video Comm Lab
            </button>
          </div>

          <button
            type="button"
            onClick={activeTab === 'audio' ? handleResetAudio : handleResetVideo}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset {activeTab === 'audio' ? 'Audio' : 'Video'}
          </button>
        </div>
      </div>

      {/* ================================================================= */}
      {/* TAB 1: AUDIO UPLOAD & PASSBAND COMMUNICATION                      */}
      {/* ================================================================= */}
      {activeTab === 'audio' && (
        <>
          <BlockDiagramCard
            title="Audio Passband Communication Pipeline"
            subtitle="Real decoded audio resampled to RF rate, modulated onto carrier, corrupted by AWGN, demodulated, and played back"
            rightBadge={`fc = ${(AUDIO_CARRIER_FREQ_HZ / 1000).toFixed(0)} kHz · fs_RF = ${(AUDIO_RF_RATE_HZ / 1000).toFixed(0)} kHz`}
            defaultSelectedId="a_mod"
            nodes={[
              {
                id: 'a_src',
                title: 'Audio Input',
                metric: audioClip ? `${audioClip.durationSec.toFixed(1)} s` : '22.05 kHz',
                subtext: audioClip ? `${(audioClip.originalSampleRate / 1000).toFixed(1)} kHz` : 'Upload WAV/MP3',
                formula: `fs_bb = ${AUDIO_BASEBAND_RATE_HZ} Hz`,
                glyph: 'wave',
                tone: 'slate',
                arrowLabel: 'm(t)',
                arrowSubLabel: `${(AUDIO_BASEBAND_RATE_HZ / 1000).toFixed(1)} kS/s`,
                detailTitle: '1. Decoded Mono Audio Baseband',
                detailText: `Resampled to ${AUDIO_BASEBAND_RATE_HZ} Hz baseband audio (max ${AUDIO_MAX_DURATION_SEC} s) and upsampled to ${AUDIO_RF_RATE_HZ} Hz for RF modulation.`,
              },
              {
                id: 'a_mod',
                title: MODULATION_CATALOG[audioModType].shortName,
                metric: `fc = ${(AUDIO_CARRIER_FREQ_HZ / 1000).toFixed(0)} kHz`,
                subtext:
                  audioModType === 'am_conventional'
                    ? `μ = ${audioAmIndex.toFixed(2)}`
                    : audioModType === 'fm'
                    ? `Δf = ${audioFmDevHz} Hz`
                    : audioModType === 'pm'
                    ? `Δθ = ${audioPmDevRad} rad`
                    : 'Passband',
                formula: `fs_RF = ${(AUDIO_RF_RATE_HZ / 1000).toFixed(0)} kHz`,
                glyph: audioModType === 'fm' || audioModType === 'pm' ? 'vco' : 'oscillator',
                tone: 'sky',
                arrowLabel: 's(t)',
                arrowSubLabel: `${(AUDIO_CARRIER_FREQ_HZ / 1000).toFixed(0)} kHz RF`,
                detailTitle: `2. Audio Passband Modulator (${MODULATION_CATALOG[audioModType].name})`,
                detailText: `Translates real speech/music up to ${(AUDIO_CARRIER_FREQ_HZ / 1000).toFixed(0)} kHz carrier using ${MODULATION_CATALOG[audioModType].shortName}.`,
              },
              {
                id: 'a_ch',
                title: 'Loss + AWGN',
                metric: audioNoiseEnabled ? `SNR ${audioSnrDb} dB` : 'Clean',
                subtext: `Loss -${audioAttenDb} dB`,
                formula: 'r(t) = G·s(t)+n(t)',
                glyph: 'noise',
                tone: audioNoiseEnabled ? 'amber' : 'slate',
                arrowLabel: 'r(t)',
                arrowSubLabel: audioNoiseEnabled ? `SNR ${audioSnrDb}dB` : 'ideal',
                detailTitle: '3. Attenuating AWGN Channel',
                detailText: `Applies ${audioAttenDb} dB path loss and seeded Box-Muller Gaussian noise (seed #${audioSeed}) across the RF passband.`,
              },
              {
                id: 'a_rx',
                title: DEMODULATOR_CATALOG[audioDemodType].shortName,
                metric: audioAgcEnabled ? 'AGC + LPF' : 'LPF',
                subtext:
                  audioResult && audioResult.metrics.alignedOutputSnrDb !== null
                    ? `SNR_o ${audioResult.metrics.alignedOutputSnrDb.toFixed(1)} dB`
                    : 'Audio Out',
                formula: 'LPF → WAV DAC',
                glyph: audioDemodType.startsWith('envelope') ? 'diode' : 'lpf',
                tone: 'emerald',
                detailTitle: `4. Audio Receiver (${DEMODULATOR_CATALOG[audioDemodType].name})`,
                detailText: `Demodulates r(t), applies baseband audio lowpass filtering, normalizes playback gain, and writes recovered WAV audio.`,
              },
            ]}
          />

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* Left Deck */}
          <div className="xl:col-span-4 space-y-4 bg-white border border-slate-200 rounded-lg p-4">
            {/* Section 1: Input */}
            <div className="space-y-2.5">
              <h2 className="text-xs font-semibold text-slate-700 uppercase tracking-wider">
                1. Audio Input Source
              </h2>
              <label className="flex flex-col items-center justify-center gap-1.5 border border-dashed border-slate-300 rounded-lg p-4 bg-slate-50 hover:bg-slate-100/70 cursor-pointer transition-colors text-center">
                <Upload className="w-5 h-5 text-sky-600" />
                <span className="text-xs font-medium text-slate-800">
                  Choose Audio File (WAV, MP3, OGG, M4A, FLAC)
                </span>
                <span className="text-[11px] text-slate-500">
                  Max {AUDIO_MAX_DURATION_SEC} s · Max 25 MB · Resampled to {AUDIO_BASEBAND_RATE_HZ} Hz baseband
                </span>
                <input
                  ref={audioInputRef}
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={(e) => handleAudioFileSelected(e.target.files?.[0])}
                />
              </label>

              <button
                type="button"
                disabled={audioLoading || audioRunning}
                onClick={() => handleAudioFileSelected(buildSampleVoiceBandWavFile())}
                className="w-full py-1.5 px-3 text-xs font-medium border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Load Built-In 2.4 s Voice-Band Test WAV
              </button>

              {audioClip && (
                <div className="p-2.5 rounded border border-slate-200 bg-slate-50 text-xs space-y-1">
                  <div className="font-semibold text-slate-900 truncate">{audioClip.fileName}</div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-600">
                    {audioClip.durationSec.toFixed(2)} s · {audioClip.originalSampleRate} Hz ·{' '}
                    {audioClip.originalChannels === 1 ? 'Mono' : `${audioClip.originalChannels} ch → Mono`} ·{' '}
                    {(audioClip.fileSizeBytes / 1024).toFixed(1)} KB
                  </div>
                  {audioClip.isSilent && (
                    <div className="text-[11px] text-amber-800 font-medium">
                      Notice: Uploaded clip is silent (peak &lt; 10⁻⁶). Channel noise cannot scale to zero-energy audio cleanly.
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Section 2: Transmitter / Modulation */}
            <div className="pt-3 border-t border-slate-200 space-y-3">
              <h2 className="text-xs font-semibold text-slate-700 uppercase tracking-wider">
                2. Transmitter &amp; Demodulator (fc = {(AUDIO_CARRIER_FREQ_HZ / 1000).toFixed(0)} kHz)
              </h2>
              <SelectControl
                label="Modulation Scheme"
                value={audioModType}
                onChange={(nextMod) => {
                  setAudioModType(nextMod);
                  const compat = MODULATION_CATALOG[nextMod].compatibleDemodulators;
                  if (!compat.includes(audioDemodType)) {
                    setAudioDemodType(getDefaultDemodulator(nextMod));
                  }
                }}
                options={MODULATION_ORDER.map((m) => ({
                  value: m,
                  label: MODULATION_CATALOG[m].name,
                }))}
              />

              <SelectControl
                label="Demodulator Topology"
                value={audioDemodType}
                onChange={setAudioDemodType}
                options={getCompatibleDemodulators(audioModType).map((d) => ({
                  value: d.id,
                  label: d.name,
                }))}
              />

              {audioModType.startsWith('am_') && (
                <SliderControl
                  label={
                    audioModType === 'am_conventional'
                      ? 'AM Modulation Index (μ)'
                      : 'Sideband Scale (μ)'
                  }
                  value={audioAmIndex}
                  min={0.1}
                  max={1.5}
                  step={0.05}
                  unit=""
                  onChange={setAudioAmIndex}
                  hint={
                    audioModType === 'am_conventional' && audioAmIndex > 1
                      ? 'μ > 1 clips envelope detectors (coherent detector recovers cleanly).'
                      : undefined
                  }
                />
              )}
              {audioModType === 'am_vsb' && (
                <SliderControl
                  label="VSB Vestige Ratio (α_v)"
                  value={audioVsbRatio}
                  min={0.1}
                  max={0.85}
                  step={0.05}
                  unit=""
                  onChange={setAudioVsbRatio}
                />
              )}
              {audioModType === 'fm' && (
                <SliderControl
                  label="FM Peak Deviation (Δf)"
                  value={audioFmDevHz}
                  min={400}
                  max={6000}
                  step={100}
                  unit="Hz"
                  onChange={setAudioFmDevHz}
                  hint={`Carson BW ≈ ${((2 * (audioFmDevHz + 3400)) / 1000).toFixed(1)} kHz inside fs_RF = ${AUDIO_RF_RATE_HZ / 1000} kHz`}
                />
              )}
              {audioModType === 'pm' && (
                <SliderControl
                  label="PM Peak Phase Deviation (Δθ)"
                  value={audioPmDevRad}
                  min={0.3}
                  max={3.5}
                  step={0.1}
                  unit="rad"
                  onChange={setAudioPmDevRad}
                />
              )}

              {DEMODULATOR_CATALOG[audioDemodType].controls.includes('rcTimeConstantMs') && (
                <SliderControl
                  label="Diode RC Time Constant (τ)"
                  value={audioRcMs}
                  min={0.2}
                  max={6.0}
                  step={0.1}
                  unit="ms"
                  onChange={setAudioRcMs}
                />
              )}
              {DEMODULATOR_CATALOG[audioDemodType].controls.includes('phaseErrorDeg') && (
                <SliderControl
                  label="LO Phase Offset (Δθ_LO)"
                  value={audioPhaseErrDeg}
                  min={-90}
                  max={90}
                  step={5}
                  unit="deg"
                  onChange={setAudioPhaseErrDeg}
                />
              )}
              {DEMODULATOR_CATALOG[audioDemodType].controls.includes('freqOffsetHz') && (
                <SliderControl
                  label="LO Frequency Drift (Δf_LO)"
                  value={audioFreqOffsetHz}
                  min={-40}
                  max={40}
                  step={2}
                  unit="Hz"
                  onChange={setAudioFreqOffsetHz}
                />
              )}
              {DEMODULATOR_CATALOG[audioDemodType].controls.includes('pllLoopBwHz') && (
                <SliderControl
                  label="PLL / Costas Loop Bandwidth"
                  value={audioPllBwHz}
                  min={600}
                  max={6000}
                  step={200}
                  unit="Hz"
                  onChange={setAudioPllBwHz}
                />
              )}
            </div>

            {/* Section 3: Channel & Receiver */}
            <div className="pt-3 border-t border-slate-200 space-y-3">
              <h2 className="text-xs font-semibold text-slate-700 uppercase tracking-wider">
                3. Channel &amp; Receiver
              </h2>
              <SliderControl
                label="Path Attenuation (α)"
                value={audioAttenDb}
                min={0}
                max={30}
                step={1}
                unit="dB"
                onChange={setAudioAttenDb}
              />
              <SliderControl
                label="Channel AWGN SNR"
                value={audioSnrDb}
                min={-6}
                max={40}
                step={1}
                unit="dB"
                disabled={!audioNoiseEnabled}
                onChange={setAudioSnrDb}
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <label className="inline-flex items-center gap-1.5 text-slate-700">
                  <input
                    type="checkbox"
                    checked={audioNoiseEnabled}
                    onChange={(e) => setAudioNoiseEnabled(e.target.checked)}
                  />
                  AWGN Noise Enabled
                </label>
                <label className="inline-flex items-center gap-1.5 text-slate-700">
                  <input
                    type="checkbox"
                    checked={audioAgcEnabled}
                    onChange={(e) => setAudioAgcEnabled(e.target.checked)}
                  />
                  Receiver AGC
                </label>
              </div>
              <div className="flex items-center gap-2">
                <label className="text-xs text-slate-700">Noise Seed:</label>
                <input
                  type="number"
                  value={audioSeed}
                  onChange={(e) => setAudioSeed(parseInt(e.target.value, 10) || 1)}
                  className="w-20 px-2 py-1 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded"
                />
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={!audioClip || audioRunning}
                  onClick={() => audioClip && runAudioLink(audioClip)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 bg-sky-600 hover:bg-sky-700 disabled:opacity-45 text-white text-xs font-semibold rounded-md transition-colors"
                >
                  <Play className="w-3.5 h-3.5" />
                  {audioRunning ? `Processing (${audioProgress}%)` : 'Run Audio Transmission'}
                </button>
                {audioRunning && (
                  <button
                    type="button"
                    onClick={() => audioAbortRef.current?.abort()}
                    className="px-3 py-2 text-xs font-medium border border-rose-200 bg-rose-50 text-rose-700 rounded-md"
                  >
                    Cancel
                  </button>
                )}
              </div>

              {audioRunning && (
                <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-sky-600 transition-all duration-150"
                    style={{ width: `${audioProgress}%` }}
                  />
                </div>
              )}
            </div>
          </div>

          {/* Right Audio Display & Playback */}
          <div className="xl:col-span-8 space-y-4">
            {audioError && (
              <ValidationBanner
                messages={[{ severity: 'error', code: 'AUDIO_ERR', message: audioError }]}
              />
            )}

            {!audioClip && !audioLoading && (
              <div className="bg-white border border-slate-200 rounded-lg p-8 text-center space-y-2">
                <Volume2 className="w-8 h-8 text-slate-400 mx-auto" />
                <h3 className="text-sm font-semibold text-slate-800">No Audio Clip Loaded</h3>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Upload any short audio file (WAV/MP3/OGG/M4A up to 30 s) or click{' '}
                  <strong>Load Built-In 2.4 s Voice-Band Test WAV</strong> on the left to run full
                  passband modulation, AWGN channel corruption, demodulation, and playback.
                </p>
              </div>
            )}

            {audioResult && origAudioUrl && recAudioUrl && (
              <>
                {/* Separate Original & Recovered Audio Players */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-slate-900">
                        Original Audio Input m(t)
                      </h3>
                      <span className="text-[11px] font-mono text-slate-500">
                        {audioClip?.originalSampleRate} Hz
                      </span>
                    </div>
                    <audio ref={origAudioRef} controls src={origAudioUrl} className="w-full h-9" />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => origAudioRef.current?.play()}
                        className="px-2.5 py-1 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded"
                      >
                        Play
                      </button>
                      <button
                        type="button"
                        onClick={() => origAudioRef.current?.pause()}
                        className="px-2.5 py-1 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded"
                      >
                        Pause
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!origAudioRef.current) return;
                          origAudioRef.current.currentTime = 0;
                          origAudioRef.current.play();
                        }}
                        className="px-2.5 py-1 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded"
                      >
                        Replay
                      </button>
                    </div>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-slate-900">
                        Demodulated Audio Output m̂(t)
                      </h3>
                      <span className="text-[11px] font-mono text-sky-700">
                        {AUDIO_BASEBAND_RATE_HZ} Hz · {audioModType.toUpperCase()}
                      </span>
                    </div>
                    <audio ref={recAudioRef} controls src={recAudioUrl} className="w-full h-9" />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => recAudioRef.current?.play()}
                        className="px-2.5 py-1 text-xs font-medium bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 rounded"
                      >
                        Play Recovered
                      </button>
                      <button
                        type="button"
                        onClick={() => recAudioRef.current?.pause()}
                        className="px-2.5 py-1 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded"
                      >
                        Pause
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!recAudioRef.current) return;
                          recAudioRef.current.currentTime = 0;
                          recAudioRef.current.play();
                        }}
                        className="px-2.5 py-1 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded"
                      >
                        Replay
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          exportSignalsToCsv('audio_original_vs_recovered.csv', [
                            audioResult.originalBaseband,
                            audioResult.recoveredBaseband,
                          ])
                        }
                        className="ml-auto px-2.5 py-1 text-xs font-medium border border-slate-200 hover:bg-slate-50 text-slate-700 rounded"
                      >
                        Export CSV
                      </button>
                    </div>
                  </div>
                </div>

                {/* Baseband Waveform & Spectrum Comparison */}
                {audioWaveOverlay && (
                  <SignalPlot
                    title="Baseband Audio Waveform: Original m(t) vs Recovered m̂(t)"
                    subtitle={`Aligned Correlation r = ${audioResult.metrics.normalizedCorrelation.toFixed(4)} · Aligned Output SNR = ${
                      audioResult.metrics.alignedOutputSnrDb !== null
                        ? `${audioResult.metrics.alignedOutputSnrDb.toFixed(2)} dB`
                        : '—'
                    }`}
                    description="Compares the resampled 8 kHz mono input audio waveform against the true demodulated and low-pass filtered receiver output."
                    xLabel="Time (s)"
                    yLabel="Amplitude (V)"
                    height={235}
                    traces={[
                      {
                        id: 'a_orig',
                        label: 'Original Baseband m(t)',
                        x: audioWaveOverlay.t,
                        y: audioWaveOverlay.o,
                        color: '#0F172A',
                        lineWidth: 1.5,
                      },
                      {
                        id: 'a_rec',
                        label: 'Recovered Audio m̂(t)',
                        x: audioWaveOverlay.t,
                        y: audioWaveOverlay.r,
                        color: '#059669',
                        lineWidth: 1.3,
                      },
                    ]}
                  />
                )}

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <SignalPlot
                    title="Baseband Audio Spectrum (dBV)"
                    subtitle="0 – 4000 Hz message band (Hann window)"
                    description="Shows frequency-domain fidelity between the original voice/audio spectrum and the demodulated output, highlighting channel noise floor."
                    xLabel="Frequency (Hz)"
                    yLabel="Magnitude (dBV)"
                    yZeroLine={false}
                    height={220}
                    traces={[
                      {
                        id: 'as_orig',
                        label: 'Original Spectrum',
                        x: audioResult.originalSpectrum.frequencies,
                        y: audioResult.originalSpectrum.magnitudesDb,
                        color: '#0F172A',
                        lineWidth: 1.5,
                      },
                      {
                        id: 'as_rec',
                        label: 'Recovered Spectrum',
                        x: audioResult.recoveredSpectrum.frequencies,
                        y: audioResult.recoveredSpectrum.magnitudesDb,
                        color: '#0284C7',
                        lineWidth: 1.3,
                      },
                    ]}
                  />

                  <SignalPlot
                    title="Passband RF Spectrum (40 ms Active Segment)"
                    subtitle={`Carrier fc = ${AUDIO_CARRIER_FREQ_HZ / 1000} kHz · RF fs = ${AUDIO_RF_RATE_HZ / 1000} kHz`}
                    description="Displays the modulated carrier spectrum centered at 12 kHz before and after AWGN + attenuation in the channel."
                    xLabel="Frequency (Hz)"
                    yLabel="Magnitude (dBV)"
                    yZeroLine={false}
                    height={220}
                    traces={[
                      {
                        id: 'rf_tx',
                        label: 'Transmitted RF s(t)',
                        x: audioResult.transmittedSnippetSpectrum.frequencies,
                        y: audioResult.transmittedSnippetSpectrum.magnitudesDb,
                        color: '#0284C7',
                        lineWidth: 1.4,
                      },
                      {
                        id: 'rf_rx',
                        label: 'Received RF r(t)',
                        x: audioResult.receivedSnippetSpectrum.frequencies,
                        y: audioResult.receivedSnippetSpectrum.magnitudesDb,
                        color: '#D97706',
                        lineWidth: 1.2,
                      },
                    ]}
                  />
                </div>

                {/* STFT Spectrogram Waterfalls */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <SpectrogramPlot
                    title="Original Audio STFT Spectrogram"
                    subtitle="Time-frequency energy evolution (0–4 kHz)"
                    signal={audioResult.originalBaseband}
                    fftSize={256}
                    maxFreqHz={4000}
                    height={220}
                  />
                  <SpectrogramPlot
                    title="Recovered Audio STFT Spectrogram"
                    subtitle="Post-demodulation time-frequency content"
                    signal={audioResult.recoveredBaseband}
                    fftSize={256}
                    maxFreqHz={4000}
                    height={220}
                  />
                </div>

                <MeasurementsPanel
                  title="Audio Link Comparison & Distortion Metrics"
                  rows={[
                    {
                      label: 'Normalized Cross-Correlation (r)',
                      measured: audioResult.metrics.normalizedCorrelation.toFixed(4),
                    },
                    {
                      label: 'Aligned Output SNR / Aligned MSE',
                      measured: `${
                        audioResult.metrics.alignedOutputSnrDb !== null
                          ? `${audioResult.metrics.alignedOutputSnrDb.toFixed(2)} dB`
                          : 'N/A'
                      } · MSE = ${audioResult.metrics.alignedMse.toExponential(3)}`,
                    },
                    {
                      label: 'Raw Sample-by-Sample MSE / RMSE',
                      measured: `${audioResult.metrics.rawMse.toExponential(3)} / ${audioResult.metrics.rawRmse.toFixed(4)} V`,
                    },
                    {
                      label: 'Estimated Alignment Delay & Gain Ratio',
                      measured: `${audioResult.metrics.alignedLagMs.toFixed(2)} ms (${audioResult.metrics.alignedLagSamples} samples) · ${audioResult.metrics.gainRatioDb.toFixed(2)} dB`,
                    },
                    {
                      label: 'Measured Channel RF SNR',
                      measured: Number.isFinite(audioResult.measuredChannelSnrDb)
                        ? `${audioResult.measuredChannelSnrDb.toFixed(2)} dB (target ${audioSnrDb} dB)`
                        : 'Noise Off (∞ dB)',
                    },
                    {
                      label: 'Estimated RF Bandwidth & Nyquist Margin',
                      measured: `${(audioResult.estimatedRfBandwidthHz / 1000).toFixed(2)} kHz · Margin = ${(audioResult.nyquistMarginHz / 1000).toFixed(2)} kHz`,
                    },
                  ]}
                />
              </>
            )}
          </div>
          </div>
        </>
      )}

      {/* ================================================================= */}
      {/* TAB 2: VIDEO UPLOAD & SIMPLIFIED DIGITAL VIDEO TRANSMISSION       */}
      {/* ================================================================= */}
      {activeTab === 'video' && (
        <>
          <BlockDiagramCard
            title="Digital Video Frame Compression & Passband Transmission Pipeline"
            subtitle="Extracts RGB/YCbCr frames, encodes via 8×8 DCT or Pixel-PCM, modulates bits over BPSK/QPSK, and reconstructs frames"
            rightBadge={`${videoCodec === 'dct_8x8' ? `DCT Q=${videoDctQuality}` : `${videoPcmBits}-bit PCM`} · ${videoMod.toUpperCase()} @ Eb/N0=${videoEbN0Db} dB`}
            defaultSelectedId="v_codec"
            nodes={[
              {
                id: 'v_src',
                title: 'Video Frames',
                metric: videoClip ? `${videoClip.frames.length} frames` : videoResMode,
                subtext: `${videoTargetFps} fps`,
                formula: 'RGB → YCbCr 4:4:4',
                glyph: 'sampler',
                tone: 'slate',
                arrowLabel: 'YCbCr',
                arrowSubLabel: `${videoTargetFps} fps`,
                detailTitle: '1. Video Frame Extractor',
                detailText: `Samples video frames at ${videoTargetFps} fps (${videoResMode} resolution, max ${VIDEO_MAX_DURATION_SEC} s) and converts pixels to YCbCr luminance/chroma.`,
              },
              {
                id: 'v_codec',
                title: videoCodec === 'dct_8x8' ? '8×8 DCT Codec' : 'Pixel-PCM',
                metric: videoCodec === 'dct_8x8' ? `Q = ${videoDctQuality}` : `${videoPcmBits} bits/px`,
                subtext: 'Bit Encoder',
                formula: videoCodec === 'dct_8x8' ? 'F(u,v)=DCT2(8×8)' : `L = 2^${videoPcmBits} levels`,
                glyph: 'codec',
                tone: 'violet',
                arrowLabel: 'bits',
                arrowSubLabel: videoResult ? `${videoResult.channelRateKbps.toFixed(0)} kbps` : 'packets',
                detailTitle: '2. Source Compression Encoder',
                detailText:
                  videoCodec === 'dct_8x8'
                    ? `Applies 2D 8×8 block DCT, quantization (quality ${videoDctQuality}), and binary packetization.`
                    : `Uniformly quantizes pixel intensities to ${videoPcmBits} bits/sample into raw binary packets.`,
              },
              {
                id: 'v_mod',
                title: `${videoMod.toUpperCase()} Tx`,
                metric: videoMod === 'qpsk' ? '2 bits/sym' : '1 bit/sym',
                subtext: 'Passband',
                formula: videoMod === 'qpsk' ? 'I·cos − Q·sin' : '±√Eb·cos(ωct)',
                glyph: 'constellation',
                tone: 'sky',
                arrowLabel: 's(t)',
                arrowSubLabel: `${videoMod.toUpperCase()}`,
                detailTitle: `3. Digital Modulator (${videoMod.toUpperCase()})`,
                detailText: `Maps compressed video bit packets onto ${videoMod.toUpperCase()} constellation symbols.`,
              },
              {
                id: 'v_ch',
                title: 'AWGN + Loss',
                metric: videoNoiseEnabled ? `Eb/N0 ${videoEbN0Db} dB` : 'Noise-Free',
                subtext: `Pkt Loss ${videoPacketLossPct}%`,
                formula: 'P_b = Q(√(2Eb/N0))',
                glyph: 'noise',
                tone: videoNoiseEnabled || videoPacketLossPct > 0 ? 'amber' : 'slate',
                arrowLabel: 'rx bits',
                arrowSubLabel: `${videoPacketLossPct}% drops`,
                detailTitle: '4. Noisy Channel & Packet Drops',
                detailText: `Injects channel AWGN at Eb/N0 = ${videoEbN0Db} dB and drops ${videoPacketLossPct}% of packets (concealed at decoder).`,
              },
              {
                id: 'v_dec',
                title: 'Rx Decoder',
                metric: videoResult ? `PSNR ${videoResult.averagePsnrDb.toFixed(1)} dB` : 'IDCT / Canvas',
                subtext: videoResult ? `BER ${(videoResult.overallBer * 100).toFixed(2)}%` : 'Reconstruct',
                formula: videoCodec === 'dct_8x8' ? 'IDCT + Conceal' : 'PCM → YCbCr→RGB',
                glyph: 'codec',
                tone: 'emerald',
                detailTitle: '5. Demodulator & Frame Reconstruction',
                detailText: `Recovers bits, computes bit error rate, runs inverse DCT/PCM decoding, and renders side-by-side reconstructed frames.`,
              },
            ]}
          />

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* Left Video Controls */}
          <div className="xl:col-span-4 space-y-4 bg-white border border-slate-200 rounded-lg p-4">
            <div className="space-y-2.5">
              <h2 className="text-xs font-semibold text-slate-700 uppercase tracking-wider">
                1. Video Input Source
              </h2>
              <label className="flex flex-col items-center justify-center gap-1.5 border border-dashed border-slate-300 rounded-lg p-4 bg-slate-50 hover:bg-slate-100/70 cursor-pointer transition-colors text-center">
                <Upload className="w-5 h-5 text-sky-600" />
                <span className="text-xs font-medium text-slate-800">
                  Choose Video Clip (MP4, WebM, OGG, MOV)
                </span>
                <span className="text-[11px] text-slate-500">
                  Max {VIDEO_MAX_DURATION_SEC} s · Max 50 MB
                </span>
                <input
                  ref={videoInputRef}
                  type="file"
                  accept="video/*"
                  className="hidden"
                  onChange={(e) => handleVideoFileSelected(e.target.files?.[0])}
                />
              </label>

              <button
                type="button"
                disabled={videoExtracting || videoTransmitting}
                onClick={handleLoadSyntheticVideo}
                className="w-full py-1.5 px-3 text-xs font-medium border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Load Synthetic Motion Test Clip (3.0 s)
              </button>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <SelectControl
                  label="Frame Grid Size"
                  value={videoResMode}
                  onChange={setVideoResMode}
                  options={[
                    { value: '96x72', label: '96 × 72 (Fast)' },
                    { value: '128x96', label: '128 × 96 (Detailed)' },
                  ]}
                />
                <SliderControl
                  label="Target FPS"
                  value={videoTargetFps}
                  min={4}
                  max={10}
                  step={1}
                  unit="fps"
                  onChange={setVideoTargetFps}
                />
              </div>

              {videoClip && (
                <div className="p-2.5 rounded border border-slate-200 bg-slate-50 text-xs space-y-1">
                  <div className="font-semibold text-slate-900 truncate">{videoClip.fileName}</div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-600">
                    {videoClip.durationSec.toFixed(2)} s · {videoClip.frames.length} frames @{' '}
                    {videoClip.fps.toFixed(1)} fps · {videoClip.processingWidth}×
                    {videoClip.processingHeight}
                  </div>
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-200 space-y-3">
              <h2 className="text-xs font-semibold text-slate-700 uppercase tracking-wider">
                2. Source Coding &amp; Digital Link
              </h2>
              <SelectControl
                label="Source Compression Codec"
                value={videoCodec}
                onChange={setVideoCodec}
                options={[
                  { value: 'dct_8x8', label: '8×8 Block DCT + Quantization (YCbCr)' },
                  { value: 'pixel_pcm', label: 'Uncompressed RGB Pixel PCM' },
                ]}
              />

              {videoCodec === 'dct_8x8' ? (
                <SliderControl
                  label="DCT Quantization Quality"
                  value={videoDctQuality}
                  min={10}
                  max={95}
                  step={5}
                  unit="%"
                  onChange={setVideoDctQuality}
                />
              ) : (
                <SliderControl
                  label="Pixel PCM Bit Depth"
                  value={videoPcmBits}
                  min={2}
                  max={8}
                  step={1}
                  unit="bits/ch"
                  onChange={setVideoPcmBits}
                />
              )}

              <SelectControl
                label="Digital Carrier Modulation"
                value={videoMod}
                onChange={setVideoMod}
                options={[
                  { value: 'bpsk', label: 'BPSK (1 bit/symbol)' },
                  { value: 'qpsk', label: 'QPSK (2 bits/symbol)' },
                ]}
              />
            </div>

            <div className="pt-3 border-t border-slate-200 space-y-3">
              <h2 className="text-xs font-semibold text-slate-700 uppercase tracking-wider">
                3. Channel Impairments
              </h2>
              <SliderControl
                label="Channel Bit SNR (Eb/N0)"
                value={videoEbN0Db}
                min={-2}
                max={20}
                step={0.5}
                unit="dB"
                disabled={!videoNoiseEnabled}
                onChange={setVideoEbN0Db}
              />
              <SliderControl
                label="Transport Packet Loss Rate"
                value={videoPacketLossPct}
                min={0}
                max={30}
                step={1}
                unit="%"
                onChange={setVideoPacketLossPct}
              />
              <div className="flex items-center justify-between text-xs">
                <label className="inline-flex items-center gap-1.5 text-slate-700">
                  <input
                    type="checkbox"
                    checked={videoNoiseEnabled}
                    onChange={(e) => setVideoNoiseEnabled(e.target.checked)}
                  />
                  AWGN Channel Noise
                </label>
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-600">Seed:</span>
                  <input
                    type="number"
                    value={videoSeed}
                    onChange={(e) => setVideoSeed(parseInt(e.target.value, 10) || 1)}
                    className="w-16 px-1.5 py-0.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={!videoClip || videoExtracting || videoTransmitting}
                  onClick={() => videoClip && runVideoLink(videoClip)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 bg-sky-600 hover:bg-sky-700 disabled:opacity-45 text-white text-xs font-semibold rounded-md transition-colors"
                >
                  <Play className="w-3.5 h-3.5" />
                  {videoExtracting
                    ? `Extracting (${videoExtractPct}%)`
                    : videoTransmitting
                      ? `Transmitting (${videoTransmitPct}%)`
                      : 'Transmit & Reconstruct Video'}
                </button>
                {(videoExtracting || videoTransmitting) && (
                  <button
                    type="button"
                    onClick={() => videoAbortRef.current?.abort()}
                    className="px-3 py-2 text-xs font-medium border border-rose-200 bg-rose-50 text-rose-700 rounded-md"
                  >
                    Cancel
                  </button>
                )}
              </div>

              {(videoExtracting || videoTransmitting) && (
                <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-sky-600 transition-all duration-150"
                    style={{ width: `${videoExtracting ? videoExtractPct : videoTransmitPct}%` }}
                  />
                </div>
              )}
            </div>
          </div>

          {/* Right Video Display & Players */}
          <div className="xl:col-span-8 space-y-4">
            {videoError && (
              <ValidationBanner
                messages={[{ severity: 'error', code: 'VIDEO_ERR', message: videoError }]}
              />
            )}

            <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-md border border-amber-200 bg-amber-50 text-xs text-amber-900">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <strong>Audio-Track Disclosure:</strong> This simplified digital video pipeline
                encodes and transmits <strong>visual frames only</strong> (DCT / Pixel-PCM over{' '}
                {videoMod.toUpperCase()} AWGN) and plays reconstructed video silently on canvas.
                {videoClip?.hasAudioTrack === true &&
                  ' An embedded audio track was detected in the uploaded container; use the Audio Comm Lab tab to transmit audio.'}
              </div>
            </div>

            {!videoClip && !videoExtracting && (
              <div className="bg-white border border-slate-200 rounded-lg p-8 text-center space-y-2">
                <Film className="w-8 h-8 text-slate-400 mx-auto" />
                <h3 className="text-sm font-semibold text-slate-800">No Video Clip Loaded</h3>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Upload a video clip (MP4/WebM/OGG/MOV up to 30 s) or click{' '}
                  <strong>Load Synthetic Motion Test Clip</strong> to extract frames, compress with
                  8×8 DCT or Pixel-PCM, transmit over a noisy BPSK/QPSK channel, and play back the
                  reconstructed video.
                </p>
              </div>
            )}

            {videoClip && (
              <>
                {videoPreviewUrl && (
                  <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-slate-900">
                        Uploaded Original Video Player
                      </h3>
                      <span className="text-[11px] font-mono text-slate-500">
                        {videoClip.originalWidth}×{videoClip.originalHeight} ·{' '}
                        {videoClip.durationSec.toFixed(2)} s
                      </span>
                    </div>
                    <video
                      ref={origVideoRef}
                      src={videoPreviewUrl}
                      controls
                      className="w-full max-h-56 rounded bg-slate-900 object-contain"
                    />
                  </div>
                )}

                {/* Side-by-Side Frame Players */}
                <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-slate-900">
                        Synchronized Original vs Reconstructed Video Playback
                      </h3>
                      <p className="text-xs text-slate-500 font-mono tabular-nums">
                        Frame {playFrameIdx + 1} / {videoClip.frames.length} · t ={' '}
                        {videoClip.frames[playFrameIdx]?.timestampSec.toFixed(2) ?? '0.00'} s ·{' '}
                        {videoClip.fps.toFixed(1)} fps
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setIsPlayingFrames((p) => !p)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white rounded-md"
                      >
                        {isPlayingFrames ? (
                          <>
                            <Pause className="w-3.5 h-3.5" /> Pause
                          </>
                        ) : (
                          <>
                            <Play className="w-3.5 h-3.5" /> Play
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsPlayingFrames(false);
                          setPlayFrameIdx(0);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-md"
                      >
                        <Square className="w-3 h-3" /> Replay / Reset
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <div className="text-xs font-medium text-slate-700">
                        Original Extracted Frame ({videoClip.processingWidth}×
                        {videoClip.processingHeight})
                      </div>
                      <canvas
                        ref={origCanvasRef}
                        className="w-full aspect-4/3 bg-slate-900 rounded border border-slate-200 object-contain"
                        style={{ imageRendering: 'pixelated' }}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <div className="text-xs font-medium text-slate-700">
                        Reconstructed Output Frame ({videoCodec === 'dct_8x8' ? '8×8 DCT' : 'Pixel PCM'}{' '}
                        · {videoMod.toUpperCase()})
                      </div>
                      <canvas
                        ref={recCanvasRef}
                        className="w-full aspect-4/3 bg-slate-900 rounded border border-slate-200 object-contain"
                        style={{ imageRendering: 'pixelated' }}
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <input
                      type="range"
                      min={0}
                      max={Math.max(0, videoClip.frames.length - 1)}
                      step={1}
                      value={playFrameIdx}
                      onChange={(e) => {
                        setIsPlayingFrames(false);
                        setPlayFrameIdx(parseInt(e.target.value, 10));
                      }}
                      className="w-full lab-slider"
                    />
                  </div>
                </div>

                {videoResult && (
                  <>
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      <SignalPlot
                        title="Frame-by-Frame Reconstruction Quality: PSNR (dB)"
                        subtitle={`Average PSNR = ${videoResult.averagePsnrDb.toFixed(2)} dB · Average SSIM = ${videoResult.averageSsim.toFixed(4)}`}
                        description="Tracks visual Peak Signal-to-Noise Ratio across decoded video frames. Bit errors or dropped transport packets cause sharp drops in frame PSNR."
                        xLabel="Frame Index"
                        yLabel="PSNR (dB)"
                        yZeroLine={false}
                        animateWave={false}
                        height={220}
                        traces={[
                          {
                            id: 'psnr',
                            label: 'Frame PSNR (dB)',
                            x: videoResult.frameMetrics.map((m) => m.frameIndex),
                            y: videoResult.frameMetrics.map((m) => m.psnrDb),
                            color: '#0284C7',
                            showPoints: true,
                            lineWidth: 2,
                          },
                        ]}
                      />

                      <SignalPlot
                        title="Frame-by-Frame Channel BER (%) & SSIM"
                        subtitle={`Overall BER = ${(videoResult.overallBer * 100).toFixed(3)}% · Dropped Packets = ${videoResult.packetsDropped}/${videoResult.totalPackets}`}
                        description="Plots measured bit error rate per video frame alongside structural similarity (SSIM, scaled ×100 for visibility)."
                        xLabel="Frame Index"
                        yLabel="Percentage (%)"
                        animateWave={false}
                        height={220}
                        traces={[
                          {
                            id: 'ber_pct',
                            label: 'Channel BER (%)',
                            x: videoResult.frameMetrics.map((m) => m.frameIndex),
                            y: videoResult.frameMetrics.map((m) => m.ber * 100),
                            color: '#DC2626',
                            lineWidth: 1.8,
                          },
                          {
                            id: 'ssim_pct',
                            label: 'SSIM (×100 %)',
                            x: videoResult.frameMetrics.map((m) => m.frameIndex),
                            y: videoResult.frameMetrics.map((m) => m.ssim * 100),
                            color: '#059669',
                            lineWidth: 1.8,
                          },
                        ]}
                      />
                    </div>

                    <MeasurementsPanel
                      title="Digital Video Communication Performance Metrics"
                      rows={[
                        {
                          label: 'Average Frame MSE / PSNR',
                          measured: `${videoResult.averageMse.toFixed(2)} / ${videoResult.averagePsnrDb.toFixed(2)} dB`,
                        },
                        {
                          label: 'Average Luminance SSIM',
                          measured: videoResult.averageSsim.toFixed(4),
                        },
                        {
                          label: 'Overall Channel BER',
                          measured: `${videoResult.overallBer.toExponential(3)} (${videoResult.totalBitErrors} errors / ${videoResult.totalBitsTransmitted} bits)`,
                        },
                        {
                          label: 'Transport Packet Drops',
                          measured: `${videoResult.packetsDropped} / ${videoResult.totalPackets} packets (${(
                            (videoResult.packetsDropped / Math.max(1, videoResult.totalPackets)) *
                            100
                          ).toFixed(1)}%)`,
                        },
                        {
                          label: 'Raw Uncompressed Rate vs Coded Channel Rate',
                          measured: `${videoResult.sourceRateKbps.toFixed(1)} kbps → ${videoResult.channelRateKbps.toFixed(1)} kbps`,
                        },
                      ]}
                    />
                  </>
                )}
              </>
            )}
          </div>
          </div>
        </>
      )}
    </div>
  );
};
