/**
 * Lightweight HTML5 Canvas confetti burst styled in table-harmonious inks.
 */

const PALETTE = [
  '#f8f1e2', // warm ivory
  '#dfae4f', // antique brass
  '#d24c34', // burnished vermilion
  '#5e9e82', // baize sage
  '#2d5478', // heritage navy
  '#ecc874', // light gold
];

export class ConfettiBurst {
  constructor(canvas, enabled = true) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.enabled = Boolean(enabled);
    this.particles = [];
    this.rafId = null;
    this.width = 0;
    this.height = 0;
    this.dpr = 1;

    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize, { passive: true });
    this.resize();
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (!this.enabled) {
      this.clear();
    }
  }

  resize() {
    if (!this.canvas || !this.ctx) return;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  launch(count = 85) {
    if (!this.enabled || !this.ctx) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    this.resize();
    const originX = this.width * (window.innerWidth > 960 ? 0.36 : 0.5);
    const originY = this.height * 0.42;

    for (let i = 0; i < count; i += 1) {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.9;
      const speed = 5 + Math.random() * 11;
      const isRibbon = Math.random() > 0.45;
      this.particles.push({
        x: originX + (Math.random() - 0.5) * 110,
        y: originY + (Math.random() - 0.5) * 40,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 2.2,
        w: isRibbon ? 11 + Math.random() * 6 : 6 + Math.random() * 4,
        h: isRibbon ? 4 + Math.random() * 3 : 6 + Math.random() * 4,
        color: PALETTE[i % PALETTE.length],
        rotation: Math.random() * Math.PI * 2,
        rotationSpeed: (Math.random() - 0.5) * 0.24,
        tilt: Math.random() * Math.PI * 2,
        tiltSpeed: 0.08 + Math.random() * 0.12,
        alpha: 1,
        life: 0,
        maxLife: 95 + Math.random() * 55,
      });
    }

    if (this.rafId === null) {
      this._tick();
    }
  }

  _tick() {
    if (!this.ctx) {
      this.rafId = null;
      return;
    }

    this.ctx.clearRect(0, 0, this.width, this.height);

    const alive = [];
    for (let i = 0; i < this.particles.length; i += 1) {
      const p = this.particles[i];
      p.life += 1;
      p.vy += 0.26; // gravity
      p.vx *= 0.985; // drag
      p.vy *= 0.99;
      p.x += p.vx + Math.sin(p.tilt) * 0.65;
      p.y += p.vy;
      p.rotation += p.rotationSpeed;
      p.tilt += p.tiltSpeed;

      const progress = p.life / p.maxLife;
      if (progress > 0.68) {
        p.alpha = Math.max(0, 1 - (progress - 0.68) / 0.32);
      }

      if (p.life < p.maxLife && p.y < this.height + 40 && p.alpha > 0.02) {
        alive.push(p);
        this.ctx.save();
        this.ctx.translate(p.x, p.y);
        this.ctx.rotate(p.rotation);
        this.ctx.scale(1, Math.max(0.22, Math.abs(Math.cos(p.tilt))));
        this.ctx.globalAlpha = p.alpha;
        this.ctx.fillStyle = p.color;
        this.ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        this.ctx.restore();
      }
    }

    this.particles = alive;
    if (this.particles.length > 0) {
      this.rafId = requestAnimationFrame(() => this._tick());
    } else {
      this.ctx.clearRect(0, 0, this.width, this.height);
      this.rafId = null;
    }
  }

  clear() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.particles = [];
    if (this.ctx) {
      this.ctx.clearRect(0, 0, this.width, this.height);
    }
  }
}
