/**
 * Procedural Web Audio API sound effects for RollingCards.
 * Zero external audio assets required; initializes lazily on user gesture.
 */

export class SoundEngine {
  constructor(enabled = true) {
    this.enabled = Boolean(enabled);
    this.ctx = null;
    this.noiseBuffer = null;
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
  }

  unlock() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      if (!this.noiseBuffer && this.ctx) {
        const sampleCount = Math.floor(this.ctx.sampleRate * 0.12);
        const buffer = this.ctx.createBuffer(1, sampleCount, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < sampleCount; i += 1) {
          data[i] = Math.random() * 2 - 1;
        }
        this.noiseBuffer = buffer;
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  _ready() {
    if (!this.enabled) return null;
    const ctx = this.ctx || this.unlock();
    if (!ctx || ctx.state !== 'running') return null;
    return ctx;
  }

  /**
   * Short filtered white-noise snap mimicking a playing card edge flick.
   */
  playCardFlick(pitchJitter = 0) {
    const ctx = this._ready();
    if (!ctx || !this.noiseBuffer) return;
    try {
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(
        Math.max(1200, Math.min(4200, 2400 + pitchJitter * 700)),
        now,
      );
      filter.Q.setValueAtTime(2.6, now);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.09, now + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      src.start(now);
      src.stop(now + 0.038);
    } catch {
      // Ignore transient Web Audio errors
    }
  }

  /**
   * Crisp soft wooden click for Rolling Ribbon cards crossing the pointer.
   */
  playTick(speedRatio = 1) {
    const ctx = this._ready();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      const clamped = Math.max(0.2, Math.min(1.4, speedRatio));
      osc.frequency.setValueAtTime(520 + clamped * 260, now);
      osc.frequency.exponentialRampToValueAtTime(190, now + 0.028);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.065, now + 0.002);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.036);
    } catch {
      // Ignore transient Web Audio errors
    }
  }

  /**
   * Soft air swoosh + light snap for a 3D card flip reveal.
   */
  playCardFlip() {
    const ctx = this._ready();
    if (!ctx || !this.noiseBuffer) return;
    try {
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(700, now);
      filter.frequency.exponentialRampToValueAtTime(2600, now + 0.085);
      filter.Q.setValueAtTime(1.4, now);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.11, now + 0.024);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.115);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      src.start(now);
      src.stop(now + 0.12);
    } catch {
      // Ignore transient Web Audio errors
    }
  }

  /**
   * Soft felt-brushing swoosh for Table Wash shuffle swirls.
   */
  playWashBrush(intensity = 0.5) {
    const ctx = this._ready();
    if (!ctx || !this.noiseBuffer) return;
    try {
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(520 + intensity * 380, now);
      filter.frequency.linearRampToValueAtTime(980 + intensity * 340, now + 0.09);
      filter.Q.setValueAtTime(0.9, now);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.055, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.115);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      src.start(now);
      src.stop(now + 0.12);
    } catch {
      // Ignore transient Web Audio errors
    }
  }

  /**
   * Warm major-9th arpeggio chime on winner reveal.
   */
  playWinnerChime() {
    const ctx = this._ready();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const notes = [523.25, 659.25, 783.99, 987.77, 1174.66]; // C5 E5 G5 B5 D6
      notes.forEach((freq, i) => {
        const start = now + i * 0.055;
        const osc = ctx.createOscillator();
        osc.type = i % 2 === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, start);

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(0.068 - i * 0.008, start + 0.018);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.68);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.72);
      });
    } catch {
      // Ignore transient Web Audio errors
    }
  }
}
