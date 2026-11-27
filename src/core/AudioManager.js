const clamp = (value) => Math.max(0, Math.min(1, Number(value) || 0));

function readStorage(key, fallback) {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch (_) {
    return fallback;
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, String(value));
  } catch (_) {
    // Audio still works if storage is unavailable.
  }
}

export class AudioManager {
  constructor(assetManager, { poolSize = 12, fadeDuration = 800 } = {}) {
    this.assets = assetManager;
    this.poolSize = Math.max(1, poolSize);
    this.fadeDuration = fadeDuration;
    this.musicEnabled = readStorage("inu_music_enabled", "true") !== "false";
    this.soundEnabled = readStorage("inu_sound_enabled", "true") !== "false";

    let savedVolume = {};
    try {
      const parsed = JSON.parse(readStorage("inu_volume", "{}"));
      savedVolume = typeof parsed === "number" ? { music: parsed, sound: parsed } : parsed;
    } catch (_) {
      // Use defaults for invalid stored data.
    }
    this.musicVolume = clamp(savedVolume?.music ?? 1);
    this.soundVolume = clamp(savedVolume?.sound ?? 1);

    this.bgm = null;
    this.bgmPath = null;
    this.pool = [];
    this.fadeTimers = new Map();
    this.requestId = 0;
    this.destroyed = false;
    this.unlocked = false;
    this._unlock = this._unlock.bind(this);

    for (const event of ["pointerdown", "touchstart", "keydown"]) {
      window.addEventListener(event, this._unlock, { passive: true });
    }
  }

  _saveVolume() {
    writeStorage(
      "inu_volume",
      JSON.stringify({ music: this.musicVolume, sound: this.soundVolume }),
    );
  }

  _unlock() {
    this.unlocked = true;
    for (const event of ["pointerdown", "touchstart", "keydown"]) {
      window.removeEventListener(event, this._unlock);
    }
    if (this.musicEnabled && this.bgm) {
      this.bgm.play().catch(() => {
        // A later explicit playBGM call can retry if the browser still blocks it.
      });
    }
  }

  _cancelFade(audio) {
    const timer = this.fadeTimers.get(audio);
    if (timer !== undefined) cancelAnimationFrame(timer);
    this.fadeTimers.delete(audio);
  }

  _fade(audio, target, duration, onDone = () => {}) {
    this._cancelFade(audio);
    const from = audio.volume;
    const start = performance.now();

    if (duration <= 0) {
      audio.volume = clamp(target);
      onDone();
      return;
    }

    const tick = (now) => {
      const progress = Math.min(1, (now - start) / duration);
      audio.volume = clamp(from + (target - from) * progress);
      if (progress < 1) {
        this.fadeTimers.set(audio, requestAnimationFrame(tick));
      } else {
        this.fadeTimers.delete(audio);
        onDone();
      }
    };
    this.fadeTimers.set(audio, requestAnimationFrame(tick));
  }

  async playBGM(path, { fadeDuration = this.fadeDuration } = {}) {
    if (this.destroyed) return;
    if (this.bgmPath === path && this.bgm) {
      if (this.musicEnabled) {
        this._fade(this.bgm, this.musicVolume, fadeDuration);
        try {
          await this.bgm.play();
        } catch (_) {
          // The first user gesture retries playback.
        }
      }
      return;
    }

    const requestId = ++this.requestId;
    const old = this.bgm;
    const audio = new Audio(this.assets.resolveUrl(path));
    audio.loop = true;
    audio.volume = 0;
    audio.preload = "auto";
    this.bgm = audio;
    this.bgmPath = path;

    if (old) {
      this._fade(old, 0, fadeDuration, () => {
        old.pause();
        old.removeAttribute("src");
        old.load();
      });
    }

    if (!this.musicEnabled) return;
    try {
      await audio.play();
    } catch (_) {
      // Playback is retried on the first user gesture.
    }
    if (requestId === this.requestId && this.musicEnabled && !this.destroyed) {
      this._fade(audio, this.musicVolume, fadeDuration);
    }
  }

  stopBGM(fadeDuration = this.fadeDuration) {
    this.requestId += 1;
    const audio = this.bgm;
    this.bgm = null;
    this.bgmPath = null;
    if (!audio) return;
    this._fade(audio, 0, fadeDuration, () => {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    });
  }

  playSFX(path) {
    if (!this.soundEnabled || this.destroyed) return null;

    let audio = this.pool.find((item) => item.paused || item.ended);
    if (!audio && this.pool.length < this.poolSize) {
      audio = new Audio();
      this.pool.push(audio);
    }
    if (!audio) {
      // Reuse the oldest active voice when the pool is full.
      audio = this.pool.shift();
      audio.pause();
      this.pool.push(audio);
    }

    audio.src = this.assets.resolveUrl(path);
    audio.loop = false;
    audio.volume = this.soundVolume;
    audio.currentTime = 0;
    audio.play().catch(() => {
      // SFX are not queued across user gestures.
    });
    return audio;
  }

  setMusicEnabled(enabled) {
    this.musicEnabled = Boolean(enabled);
    writeStorage("inu_music_enabled", this.musicEnabled);
    if (!this.bgm) return;

    if (this.musicEnabled) {
      this.bgm.play().catch(() => {});
      this._fade(this.bgm, this.musicVolume, this.fadeDuration);
    } else {
      const audio = this.bgm;
      this._fade(audio, 0, this.fadeDuration, () => audio.pause());
    }
  }

  setSoundEnabled(enabled) {
    this.soundEnabled = Boolean(enabled);
    writeStorage("inu_sound_enabled", this.soundEnabled);
    if (!this.soundEnabled) {
      for (const audio of this.pool) audio.pause();
    }
  }

  setMusicVolume(volume) {
    this.musicVolume = clamp(volume);
    this._saveVolume();
    if (this.bgm && this.musicEnabled) {
      this._fade(this.bgm, this.musicVolume, this.fadeDuration);
    }
  }

  setSoundVolume(volume) {
    this.soundVolume = clamp(volume);
    this._saveVolume();
    for (const audio of this.pool) audio.volume = this.soundVolume;
  }

  destroy() {
    this.destroyed = true;
    this.requestId += 1;
    for (const event of ["pointerdown", "touchstart", "keydown"]) {
      window.removeEventListener(event, this._unlock);
    }
    for (const [audio] of this.fadeTimers) {
      this._cancelFade(audio);
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
    for (const audio of [this.bgm, ...this.pool]) {
      if (!audio) continue;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
    this.bgm = null;
    this.pool = [];
  }
}

export default AudioManager;
