/**
 * Accessible Web Audio API reminder tone generator and Vibration API helper.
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
    { freq: 523.25, start: 0, duration: 0.22, gain: 0.22 }, // C5
    { freq: 659.25, start: 0.24, duration: 0.28, gain: 0.22 }, // E5
    { freq: 783.99, start: 0.52, duration: 0.4, gain: 0.19 }, // G5
  ],
  clear_bell: [
    { freq: 880, start: 0, duration: 0.25, gain: 0.24 }, // A5
    { freq: 880, start: 0.35, duration: 0.3, gain: 0.24 }, // A5
  ],
  soft_pulse: [
    { freq: 440, start: 0, duration: 0.2, gain: 0.18 },
    { freq: 554.37, start: 0.26, duration: 0.24, gain: 0.18 },
  ],
};

/**
 * Plays a reminder tone with optional volume scaling (0.0 to 1.0).
 * Note: Web browsers cannot override hardware device mute or system volume limits.
 */
export async function playAlarmTone(tone = 'gentle_chime', options = {}) {
  if (tone === 'silent') return false;
  const rawVolume = typeof options?.volume === 'number' ? options.volume : 0.8;
  const volumeScale = Math.max(0, Math.min(1, rawVolume));
  if (volumeScale <= 0) return false;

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

      const peakGain = Math.max(0.001, note.gain * volumeScale);
      gainNode.gain.setValueAtTime(0.0001, baseTime + note.start);
      gainNode.gain.exponentialRampToValueAtTime(peakGain, baseTime + note.start + 0.03);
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

export function isVibrationSupported() {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}

/**
 * Triggers short device vibration when supported by the browser/device.
 */
export function triggerVibration(pattern = [220, 110, 220]) {
  if (!isVibrationSupported()) return false;
  try {
    return Boolean(navigator.vibrate(pattern));
  } catch {
    return false;
  }
}
