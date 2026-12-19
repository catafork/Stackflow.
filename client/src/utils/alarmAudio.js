/**
 * Accessible Voice Alarm & Web Audio API reminder tone helper.
 * Supports custom WAV voice alarms served from `/voices/` (default: Nepali-Female.wav),
 * preview playback with instant stop, gentle alarm repeat looping, Web Audio chime fallback,
 * and Vibration API support.
 */

export const DEFAULT_ALARM_VOICE_ID = 'nepali_female';

export const ALARM_VOICE_OPTIONS = [
  {
    id: 'nepali_female',
    fileName: 'Nepali-Female.wav',
    url: '/voices/Nepali-Female.wav',
    label: 'Nepali Female',
    nativeLabel: 'नेपाली महिला',
    languageLabel: 'Nepali',
    nativeLanguageLabel: 'नेपाली',
    isDefault: true,
  },
  {
    id: 'nepali_male',
    fileName: 'Nepali-Male.wav',
    url: '/voices/Nepali-Male.wav',
    label: 'Nepali Male',
    nativeLabel: 'नेपाली पुरुष',
    languageLabel: 'Nepali',
    nativeLanguageLabel: 'नेपाली',
    isDefault: false,
  },
  {
    id: 'english_female',
    fileName: 'English-Female.wav',
    url: '/voices/English-Female.wav',
    label: 'English Female',
    nativeLabel: 'अङ्ग्रेजी महिला',
    languageLabel: 'English',
    nativeLanguageLabel: 'अङ्ग्रेजी',
    isDefault: false,
  },
  {
    id: 'english_male',
    fileName: 'English-Male.wav',
    url: '/voices/English-Male.wav',
    label: 'English Male',
    nativeLabel: 'अङ्ग्रेजी पुरुष',
    languageLabel: 'English',
    nativeLanguageLabel: 'अङ्ग्रेजी',
    isDefault: false,
  },
];

export const VALID_ALARM_VOICE_IDS = ALARM_VOICE_OPTIONS.map((v) => v.id);

export function resolveAlarmVoice(voiceId) {
  return (
    ALARM_VOICE_OPTIONS.find((v) => v.id === voiceId) ||
    ALARM_VOICE_OPTIONS.find((v) => v.id === DEFAULT_ALARM_VOICE_ID) ||
    ALARM_VOICE_OPTIONS[0]
  );
}

let sharedAudioContext = null;
let activeVoiceAudio = null;
let activeRingTimer = null;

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
 * Stops any currently playing voice preview or alarm voice cleanly.
 */
export function stopAlarmVoice() {
  if (activeVoiceAudio) {
    try {
      activeVoiceAudio.onended = null;
      activeVoiceAudio.onerror = null;
      activeVoiceAudio.pause();
      activeVoiceAudio.currentTime = 0;
    } catch {
      // Ignore cleanup errors in headless/test environments
    }
    activeVoiceAudio = null;
  }
}

/**
 * Stops any repeating medicine voice alarm loop AND stops current playback.
 */
export function stopAlarmVoiceRing() {
  if (activeRingTimer !== null) {
    clearTimeout(activeRingTimer);
    activeRingTimer = null;
  }
  stopAlarmVoice();
}

/**
 * Plays a selected voice WAV file once (used for voice preview & single alarm announcement).
 * Returns `{ ok: boolean, blocked?: boolean, voice }`.
 */
export async function playAlarmVoice(voiceId = DEFAULT_ALARM_VOICE_ID, options = {}) {
  const voice = resolveAlarmVoice(voiceId);
  const rawVolume = typeof options?.volume === 'number' ? options.volume : 0.9;
  const volumeScale = Math.max(0, Math.min(1, rawVolume));
  if (volumeScale <= 0) {
    return { ok: false, blocked: false, voice };
  }

  stopAlarmVoice();

  if (typeof window === 'undefined' || typeof window.Audio !== 'function') {
    return { ok: false, blocked: false, voice };
  }

  try {
    const audio = new window.Audio(voice.url);
    audio.preload = 'auto';
    audio.volume = volumeScale;
    activeVoiceAudio = audio;

    audio.onended = () => {
      if (activeVoiceAudio === audio) {
        activeVoiceAudio = null;
      }
      options?.onEnded?.();
    };

    audio.onerror = () => {
      if (activeVoiceAudio === audio) {
        activeVoiceAudio = null;
      }
      options?.onError?.();
    };

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      await playPromise;
    }
    return { ok: true, blocked: false, voice };
  } catch (err) {
    if (activeVoiceAudio) {
      activeVoiceAudio = null;
    }
    const isBlocked = err?.name === 'NotAllowedError';
    options?.onError?.(err);
    return { ok: false, blocked: isBlocked, voice };
  }
}

/**
 * Plays the selected voice alarm immediately and gently repeats every `pauseBetweenMs`
 * after each playback finishes until `stopAlarmVoiceRing()` is called (when the user
 * clicks Taken, Skipped, Snooze, Mute, or closes the alarm popup).
 */
export async function startAlarmVoiceRing(voiceId = DEFAULT_ALARM_VOICE_ID, options = {}) {
  stopAlarmVoiceRing();
  const pauseBetweenMs = Number.isFinite(options?.pauseBetweenMs)
    ? Math.max(1500, options.pauseBetweenMs)
    : 4500;
  const maxRepeats = Number.isFinite(options?.maxRepeats) ? options.maxRepeats : 6;
  let playCount = 0;
  let stopped = false;

  const scheduleNext = () => {
    if (stopped || playCount >= maxRepeats) return;
    activeRingTimer = setTimeout(async () => {
      activeRingTimer = null;
      if (stopped) return;
      playCount += 1;
      const res = await playAlarmVoice(voiceId, {
        volume: options?.volume ?? 0.9,
        onEnded: scheduleNext,
      });
      if (!res.ok) {
        stopped = true;
      }
    }, pauseBetweenMs);
  };

  playCount = 1;
  const firstRes = await playAlarmVoice(voiceId, {
    volume: options?.volume ?? 0.9,
    onEnded: scheduleNext,
  });

  if (!firstRes.ok) {
    stopped = true;
    // Fallback to gentle Web Audio chime if audio file failed (unless autoplay blocked)
    if (!firstRes.blocked && options?.fallbackTone && options.fallbackTone !== 'silent') {
      await playAlarmTone(options.fallbackTone, { volume: options?.volume ?? 0.8 });
    }
  }

  return firstRes;
}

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
