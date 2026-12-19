/**
 * Accessible Web Audio API reminder tone generator.
 * Works completely offline without external audio assets and respects browser autoplay policies.
 */
let sharedAudioContext = null;

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioContext) {
    sharedAudioContext = new AudioCtx();
  }
  return sharedAudioContext;
}

const TONE_PATTERNS = {
  gentle_chime: [
    { freq: 523.25, start: 0, duration: 0.22, gain: 0.16 }, // C5
    { freq: 659.25, start: 0.24, duration: 0.28, gain: 0.16 }, // E5
    { freq: 783.99, start: 0.52, duration: 0.4, gain: 0.14 }, // G5
  ],
  clear_bell: [
    { freq: 880, start: 0, duration: 0.25, gain: 0.18 }, // A5
    { freq: 880, start: 0.35, duration: 0.3, gain: 0.18 }, // A5
  ],
  soft_pulse: [
    { freq: 440, start: 0, duration: 0.2, gain: 0.12 },
    { freq: 554.37, start: 0.26, duration: 0.24, gain: 0.12 },
  ],
};

export async function playAlarmTone(tone = 'gentle_chime') {
  if (tone === 'silent') return false;
  const pattern = TONE_PATTERNS[tone] || TONE_PATTERNS.gentle_chime;

  try {
    const ctx = getAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const baseTime = ctx.currentTime + 0.02;
    for (const note of pattern) {
      const osc = ctx.createOscillator();
      const gainNode = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, baseTime + note.start);

      gainNode.gain.setValueAtTime(0.0001, baseTime + note.start);
      gainNode.gain.exponentialRampToValueAtTime(note.gain, baseTime + note.start + 0.03);
      gainNode.gain.exponentialRampToValueAtTime(
        0.0001,
        baseTime + note.start + note.duration
      );

      osc.connect(gainNode);
      gainNode.connect(ctx.destination);
      osc.start(baseTime + note.start);
      osc.stop(baseTime + note.start + note.duration + 0.02);
    }
    return true;
  } catch {
    // Browser blocked autoplay before user interaction — visual alarm still displays cleanly
    return false;
  }
}
