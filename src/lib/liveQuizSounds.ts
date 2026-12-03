export type LiveQuizSoundEffect =
  | 'join'
  | 'start'
  | 'tick'
  | 'tick_urgent'
  | 'reveal'
  | 'correct'
  | 'wrong'
  | 'podium';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  try {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

function scheduleTone(
  ctx: AudioContext,
  opts: {
    freq: number;
    endFreq?: number;
    startOffset: number;
    duration: number;
    gain: number;
    type?: OscillatorType;
  },
) {
  const startTime = ctx.currentTime + opts.startOffset;
  const endTime = startTime + opts.duration;
  const osc = ctx.createOscillator();
  const gainNode = ctx.createGain();

  osc.type = opts.type ?? 'sine';
  osc.frequency.setValueAtTime(opts.freq, startTime);
  if (opts.endFreq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, opts.endFreq), endTime);
  }

  gainNode.gain.setValueAtTime(0.0001, startTime);
  gainNode.gain.linearRampToValueAtTime(opts.gain, startTime + 0.015);
  gainNode.gain.exponentialRampToValueAtTime(0.0001, endTime);

  osc.connect(gainNode);
  gainNode.connect(ctx.destination);
  osc.start(startTime);
  osc.stop(endTime + 0.02);
}

/** Synthesizes crisp, non-intrusive Web Audio game feedback sounds without external audio files. */
export function playLiveQuizSound(effect: LiveQuizSoundEffect, enabled: boolean): void {
  if (!enabled) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    switch (effect) {
      case 'join':
        scheduleTone(ctx, { freq: 523.25, startOffset: 0, duration: 0.11, gain: 0.07 });
        scheduleTone(ctx, { freq: 783.99, startOffset: 0.08, duration: 0.14, gain: 0.07 });
        break;
      case 'start':
        scheduleTone(ctx, { freq: 523.25, startOffset: 0, duration: 0.11, gain: 0.07, type: 'triangle' });
        scheduleTone(ctx, { freq: 659.25, startOffset: 0.09, duration: 0.11, gain: 0.07, type: 'triangle' });
        scheduleTone(ctx, { freq: 783.99, startOffset: 0.18, duration: 0.18, gain: 0.08, type: 'triangle' });
        break;
      case 'tick':
        scheduleTone(ctx, { freq: 880, startOffset: 0, duration: 0.05, gain: 0.035, type: 'triangle' });
        break;
      case 'tick_urgent':
        scheduleTone(ctx, { freq: 1174.66, startOffset: 0, duration: 0.07, gain: 0.055, type: 'triangle' });
        break;
      case 'reveal':
        scheduleTone(ctx, { freq: 392.0, startOffset: 0, duration: 0.22, gain: 0.06 });
        scheduleTone(ctx, { freq: 493.88, startOffset: 0.04, duration: 0.22, gain: 0.05 });
        scheduleTone(ctx, { freq: 587.33, startOffset: 0.08, duration: 0.24, gain: 0.06 });
        break;
      case 'correct':
        scheduleTone(ctx, { freq: 659.25, startOffset: 0, duration: 0.1, gain: 0.08 });
        scheduleTone(ctx, { freq: 783.99, startOffset: 0.08, duration: 0.1, gain: 0.08 });
        scheduleTone(ctx, { freq: 1046.5, startOffset: 0.16, duration: 0.24, gain: 0.09 });
        break;
      case 'wrong':
        scheduleTone(ctx, { freq: 329.63, endFreq: 293.66, startOffset: 0, duration: 0.14, gain: 0.06 });
        scheduleTone(ctx, { freq: 261.63, endFreq: 220, startOffset: 0.12, duration: 0.2, gain: 0.05 });
        break;
      case 'podium':
        scheduleTone(ctx, { freq: 523.25, startOffset: 0, duration: 0.13, gain: 0.07, type: 'triangle' });
        scheduleTone(ctx, { freq: 659.25, startOffset: 0.11, duration: 0.13, gain: 0.07, type: 'triangle' });
        scheduleTone(ctx, { freq: 783.99, startOffset: 0.22, duration: 0.14, gain: 0.08, type: 'triangle' });
        scheduleTone(ctx, { freq: 1046.5, startOffset: 0.34, duration: 0.38, gain: 0.095 });
        scheduleTone(ctx, { freq: 1318.51, startOffset: 0.38, duration: 0.36, gain: 0.055 });
        break;
    }
  } catch {
    // Ignore audio synthesis errors in restricted environments
  }
}
