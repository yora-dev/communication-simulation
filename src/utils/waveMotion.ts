import { useEffect, useState } from 'react';

type Listener = () => void;

class WaveMotionController {
  private playing = true;
  private speedMultiplier = 1.0;
  private listeners = new Set<Listener>();

  isPlaying(): boolean {
    return this.playing;
  }

  getSpeed(): number {
    return this.speedMultiplier;
  }

  setPlaying(next: boolean): void {
    if (this.playing === next) return;
    this.playing = next;
    this.notify();
  }

  toggle(): void {
    this.setPlaying(!this.playing);
  }

  setSpeed(mult: number): void {
    this.speedMultiplier = mult;
    this.notify();
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private notify(): void {
    for (const fn of this.listeners) {
      fn();
    }
  }
}

export const waveMotionController = new WaveMotionController();

export function useGlobalWaveMotion() {
  const [globalPlaying, setGlobalPlaying] = useState(() => waveMotionController.isPlaying());
  const [speed, setSpeed] = useState(() => waveMotionController.getSpeed());

  useEffect(() => {
    return waveMotionController.subscribe(() => {
      setGlobalPlaying(waveMotionController.isPlaying());
      setSpeed(waveMotionController.getSpeed());
    });
  }, []);

  return {
    globalPlaying,
    speed,
    toggleGlobal: () => waveMotionController.toggle(),
    setGlobalPlaying: (v: boolean) => waveMotionController.setPlaying(v),
    setSpeed: (s: number) => waveMotionController.setSpeed(s),
  };
}
