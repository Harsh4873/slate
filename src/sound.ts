// Lightweight Web Audio chimes for tactile completion rewards.
// Synthesizes soft bell/marimba tones with zero network or asset dependencies.

let audioContext: AudioContext | null = null;

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioContext) {
    try {
      audioContext = new Ctor();
    } catch {
      return null;
    }
  }
  if (audioContext.state === 'suspended') {
    void audioContext.resume().catch(() => undefined);
  }
  return audioContext;
}

function playTone(
  ctx: AudioContext,
  frequency: number,
  startOffsetSec: number,
  durationSec: number,
  gainPeak: number,
  type: OscillatorType = 'triangle',
): void {
  const now = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

// Rising pentatonic scale pitches for streak combos.
const COMBO_PITCHES = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];

export function playCheckChime(enabled: boolean, comboCount = 1): void {
  if (!enabled) return;
  const ctx = getContext();
  if (!ctx) return;
  const idx = Math.min(COMBO_PITCHES.length - 1, Math.max(0, comboCount - 1));
  const freq = COMBO_PITCHES[idx];
  playTone(ctx, freq, 0, 0.24, 0.12, 'triangle');
  playTone(ctx, freq * 1.5, 0.055, 0.22, 0.06, 'sine');
}

export function playUncheckTick(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getContext();
  if (!ctx) return;
  playTone(ctx, 329.63, 0, 0.09, 0.05, 'sine');
}

export function playSectionClear(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getContext();
  if (!ctx) return;
  playTone(ctx, 523.25, 0, 0.28, 0.11, 'triangle');
  playTone(ctx, 659.25, 0.07, 0.28, 0.1, 'triangle');
  playTone(ctx, 783.99, 0.14, 0.38, 0.11, 'triangle');
}

export function playDayComplete(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getContext();
  if (!ctx) return;
  [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
    playTone(ctx, freq, i * 0.08, 0.5, 0.12, 'triangle');
  });
  playTone(ctx, 1318.5, 0.34, 0.65, 0.07, 'sine');
}

export function playTimerDone(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getContext();
  if (!ctx) return;
  playTone(ctx, 659.25, 0, 0.4, 0.12, 'sine');
  playTone(ctx, 880.0, 0.18, 0.5, 0.12, 'sine');
}
