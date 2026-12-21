import type { Language } from '../i18n';

let audioCtx: AudioContext | null = null;
let cachedVoices: SpeechSynthesisVoice[] = [];
let speakTimer: ReturnType<typeof setTimeout> | null = null;

function refreshVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const next = window.speechSynthesis.getVoices();
  if (next.length > 0) cachedVoices = next;
  return cachedVoices;
}

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  refreshVoices();
  try {
    window.speechSynthesis.addEventListener?.('voiceschanged', refreshVoices);
  } catch {
    // Ignore on older browsers
  }
}

export function unlockSpeechAndAudio(): void {
  try {
    if ('speechSynthesis' in window) {
      refreshVoices();
      const utter = new SpeechSynthesisUtterance('');
      utter.volume = 0;
      window.speechSynthesis.speak(utter);
    }
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (Ctx) {
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') {
        void audioCtx.resume();
      }
    }
  } catch {
    // Ignore
  }
}

export function speakNavigation(text: string, lang: Language, enabled = true): void {
  if (!enabled || !('speechSynthesis' in window) || !text.trim()) return;
  try {
    if (speakTimer) {
      clearTimeout(speakTimer);
      speakTimer = null;
    }
    window.speechSynthesis.cancel();
    speakTimer = setTimeout(() => {
      speakTimer = null;
      try {
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = lang === 'th' ? 'th-TH' : 'en-US';
        utter.rate = 1.02;
        utter.pitch = 1.0;

        const voices = refreshVoices();
        const targetPrefix = lang === 'th' ? 'th' : 'en';
        const matched = voices.find((v) => v.lang.toLowerCase().startsWith(targetPrefix));
        if (matched) utter.voice = matched;

        window.speechSynthesis.speak(utter);
      } catch {
        // Ignore
      }
    }, 60);
  } catch {
    // Ignore
  }
}

export async function playOverspeedChime(): Promise<void> {
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume();
    }

    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, audioCtx.currentTime);
    osc.frequency.setValueAtTime(660, audioCtx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.08, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.28);

    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.3);
  } catch {
    // Ignore
  }
}
