let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume();
  }
  return audioCtx;
}

function playTone(
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  volume: number,
  type: OscillatorType = 'sine',
): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

export function unlockAudio(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume();
  }
}

export function playTick(): void {
  playTone(740, 0, 0.07, 0.06, 'triangle');
}

export function playPoseChange(): void {
  playTone(587.33, 0, 0.16, 0.09, 'sine'); // D5
  playTone(880.0, 0.09, 0.24, 0.1, 'sine'); // A5
}

export function playSessionComplete(): void {
  playTone(523.25, 0, 0.22, 0.09, 'sine'); // C5
  playTone(659.25, 0.1, 0.22, 0.09, 'sine'); // E5
  playTone(783.99, 0.2, 0.24, 0.09, 'sine'); // G5
  playTone(1046.5, 0.3, 0.45, 0.11, 'sine'); // C6
}
