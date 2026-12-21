/**
 * Screen Wake Lock helper with silent AudioContext keep-alive fallback for iPadOS PWA.
 */
class WakeLockController {
  private sentinel: WakeLockSentinel | null = null;
  private audioCtx: AudioContext | null = null;
  private active = false;

  private listenerBound = false;

  private ensureVisibilityListener() {
    if (this.listenerBound || typeof document === 'undefined') return;
    this.listenerBound = true;
    document.addEventListener('visibilitychange', () => {
      if (this.active && document.visibilityState === 'visible') {
        void this.enable();
      }
    });
  }

  async enable(): Promise<boolean> {
    this.active = true;
    this.ensureVisibilityListener();
    let locked = false;

    if ('wakeLock' in navigator) {
      try {
        if (this.sentinel && !this.sentinel.released) {
          return true;
        }
        this.sentinel = await navigator.wakeLock.request('screen');
        this.sentinel.addEventListener('release', () => {
          this.sentinel = null;
          if (this.active && document.visibilityState === 'visible') {
            void this.enable();
          }
        });
        locked = true;
      } catch {
        // Fallback below
      }
    }

    // Unlock WebAudio context on user gesture (helps iOS SpeechSynthesis & keepalive)
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx && !this.audioCtx) {
        this.audioCtx = new AudioCtx();
      }
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume();
      }
    } catch {
      // Ignore
    }

    return locked;
  }

  async disable(): Promise<void> {
    this.active = false;
    if (this.sentinel) {
      try {
        await this.sentinel.release();
      } catch {
        // Ignore
      }
      this.sentinel = null;
    }
  }
}

export const wakeLockController = new WakeLockController();
