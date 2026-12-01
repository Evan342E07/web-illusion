// 纯 Web Audio API 程序化音效合成引擎：含电影级 Sub-Bass Drop 撞网重低音、拨丝、断丝、吐丝、水滴与三大场景自然氛围

import type { Version } from "../scene/versions";

const STORE_KEY = "web-illusion-sound";

class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private shaperCurve: Float32Array<ArrayBuffer> | null = null;
  private listeners = new Set<() => void>();

  // 持续氛围音轨与录屏分流节点
  private windGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private recordDest: MediaStreamAudioDestinationNode | null = null;
  private ambienceVersion: Version = "amazon";
  private eventTimer = 2.0;

  muted = false;

  constructor() {
    if (typeof window === "undefined") return;
    try {
      this.muted = window.localStorage.getItem(STORE_KEY) === "off";
    } catch {
      this.muted = false;
    }
    const wake = () => this.wake();
    for (const ev of ["pointerdown", "pointerup", "touchend", "keydown"]) {
      window.addEventListener(ev, wake, { capture: true, passive: true });
    }
    document.addEventListener("visibilitychange", () => {
      if (!this.ctx) return;
      if (document.hidden) void this.ctx.suspend().catch(() => {});
      else if (!this.muted) void this.ctx.resume().catch(() => {});
    });
  }

  private ensureContext() {
    if (typeof window === "undefined") return null;
    if (this.ctx) return this.ctx;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx();
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.72;
    master.connect(ctx.destination);

    // 预生成 2 秒粉红/白混合噪声缓冲
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.18) * 0.65;
    }

    // 软削波曲线（用于 Bass Drop 增加温暖低频泛音）
    const curve = new Float32Array(new ArrayBuffer(256 * 4));
    for (let i = 0; i < 256; i++) {
      const x = (i / 255) * 2 - 1;
      curve[i] = Math.tanh(x * 2.2);
    }

    this.ctx = ctx;
    this.master = master;
    this.noiseBuf = buf;
    this.shaperCurve = curve;

    this.initAmbienceNodes();
    this.applyAmbienceLevels();
    return ctx;
  }

  private initAmbienceNodes() {
    if (!this.ctx || !this.master || !this.noiseBuf) return;

    // 轻风低通噪声床
    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = this.noiseBuf;
    windSrc.loop = true;
    const windFilter = this.ctx.createBiquadFilter();
    windFilter.type = "bandpass";
    windFilter.frequency.value = 340;
    windFilter.Q.value = 0.7;
    const windGain = this.ctx.createGain();
    windGain.gain.value = 0;
    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(this.master);
    windSrc.start();
    this.windGain = windGain;

    // 细雨高频沙沙声床
    const rainSrc = this.ctx.createBufferSource();
    rainSrc.buffer = this.noiseBuf;
    rainSrc.loop = true;
    const rainFilter = this.ctx.createBiquadFilter();
    rainFilter.type = "highpass";
    rainFilter.frequency.value = 1800;
    const rainGain = this.ctx.createGain();
    rainGain.gain.value = 0;
    rainSrc.connect(rainFilter);
    rainFilter.connect(rainGain);
    rainGain.connect(this.master);
    rainSrc.start();
    this.rainGain = rainGain;
  }

  private applyAmbienceLevels() {
    if (!this.ctx || !this.windGain || !this.rainGain) return;
    const t = this.ctx.currentTime;
    const windTarget = { amazon: 0.06, neon: 0.14 }[this.ambienceVersion];
    const rainTarget = this.ambienceVersion === "neon" ? 0.16 : 0;
    this.windGain.gain.setTargetAtTime(windTarget, t, 0.45);
    this.rainGain.gain.setTargetAtTime(rainTarget, t, 0.45);
  }

  wake() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === "suspended" && !this.muted) {
      void ctx.resume().catch(() => {});
    }
  }

  // 获取用于画布同步录屏的纯原声 MediaStream（复用同一分流总线避免重复创建或中断）
  getRecordStream(): MediaStream | null {
    const ctx = this.ensureContext();
    this.wake();
    if (!ctx || !this.master || typeof ctx.createMediaStreamDestination !== "function") return null;
    if (!this.recordDest) {
      this.recordDest = ctx.createMediaStreamDestination();
      this.master.connect(this.recordDest);
    }
    return this.recordDest.stream;
  }

  toggle() {
    this.muted = !this.muted;
    try {
      window.localStorage.setItem(STORE_KEY, this.muted ? "off" : "on");
    } catch {}
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.72, this.ctx.currentTime, 0.05);
      if (!this.muted && this.ctx.state === "suspended") void this.ctx.resume().catch(() => {});
    }
    this.listeners.forEach((cb) => cb());
  }

  subscribe = (cb: () => void) => {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  };

  setAmbience(version: Version) {
    if (this.ambienceVersion === version) return;
    this.ambienceVersion = version;
    this.applyAmbienceLevels();
  }

  // 每帧推动场景偶发自然声效
  tick(delta: number) {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
    this.eventTimer -= delta;
    if (this.eventTimer > 0) return;
    const pan = Math.random() * 1.4 - 0.7;
    if (this.ambienceVersion === "amazon") {
      this.eventTimer = 2.2 + Math.random() * 3.8;
      if (Math.random() < 0.6) this.playBird(0.12 + Math.random() * 0.08, 0.8 + Math.random() * 0.5, pan);
      else this.playDrip(0.08, 0.8 + Math.random() * 0.5, pan);
    } else {
      this.eventTimer = 5 + Math.random() * 8;
      this.playDrip(0.07, 0.9 + Math.random() * 0.4, pan);
    }
  }

  private panner(pan: number) {
    if (!this.ctx || !this.master) return null;
    const p = this.ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    p.connect(this.master);
    return p;
  }

  private ready() {
    if (this.muted) return false;
    const ctx = this.ctx;
    return !!ctx && ctx.state === "running";
  }

  // 电影级低频 Sub-Bass Drop 音效（猎物撞网瞬间触发）
  playBassDrop(pan = 0) {
    if (!this.ready() || !this.ctx || !this.noiseBuf) return;
    const t = this.ctx.currentTime;
    const dest = this.panner(pan);
    if (!dest) return;

    // 1. 下潜 Sub-Bass 正弦波 (118Hz -> 32Hz)
    const osc = this.ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(118, t);
    osc.frequency.exponentialRampToValueAtTime(32, t + 0.42);
    osc.frequency.exponentialRampToValueAtTime(24, t + 0.88);

    const shaper = this.ctx.createWaveShaper();
    if (this.shaperCurve) shaper.curve = this.shaperCurve;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.55, t + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.92);

    osc.connect(shaper);
    shaper.connect(gain);
    gain.connect(dest);
    osc.start(t);
    osc.stop(t + 0.95);

    // 2. 低通空气冲压瞬态
    const nSrc = this.ctx.createBufferSource();
    nSrc.buffer = this.noiseBuf;
    const lp = this.ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(680, t);
    lp.frequency.exponentialRampToValueAtTime(90, t + 0.35);

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.24, t);
    nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.38);

    nSrc.connect(lp);
    lp.connect(nGain);
    nGain.connect(dest);
    nSrc.start(t);
    nSrc.stop(t + 0.4);
  }

  // 蛛丝拨弦声
  playPluck(gain = 0.3, pitch = 1, pan = 0) {
    if (!this.ready() || !this.ctx) return;
    const t = this.ctx.currentTime;
    const dest = this.panner(pan);
    if (!dest) return;

    const osc = this.ctx.createOscillator();
    osc.type = "triangle";
    const freq = Math.max(90, Math.min(900, 185 * pitch));
    osc.frequency.setValueAtTime(freq * 1.15, t);
    osc.frequency.exponentialRampToValueAtTime(freq, t + 0.08);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(gain * 0.45, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);

    osc.connect(g);
    g.connect(dest);
    osc.start(t);
    osc.stop(t + 0.45);
  }

  // 断丝爆裂声
  playSnap(gain = 0.45, pitch = 1, pan = 0) {
    if (!this.ready() || !this.ctx || !this.noiseBuf) return;
    const t = this.ctx.currentTime;
    const dest = this.panner(pan);
    if (!dest) return;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(2200 * pitch, t);
    bp.frequency.exponentialRampToValueAtTime(600, t + 0.09);
    bp.Q.value = 1.6;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain * 0.7, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);

    src.connect(bp);
    bp.connect(g);
    g.connect(dest);
    src.start(t);
    src.stop(t + 0.12);
  }

  // 吐丝裹茧沙沙声
  playSilk(gain = 0.14, pitch = 1, pan = 0) {
    if (!this.ready() || !this.ctx || !this.noiseBuf) return;
    const t = this.ctx.currentTime;
    const dest = this.panner(pan);
    if (!dest) return;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 3400 * pitch;
    bp.Q.value = 2.8;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);

    src.connect(bp);
    bp.connect(g);
    g.connect(dest);
    src.start(t, Math.random() * 1.2);
    src.stop(t + 0.2);
  }

  // 露珠滴落气泡音
  playDrip(gain = 0.1, pitch = 1, pan = 0) {
    if (!this.ready() || !this.ctx) return;
    const t = this.ctx.currentTime;
    const dest = this.panner(pan);
    if (!dest) return;

    const osc = this.ctx.createOscillator();
    osc.type = "sine";
    const f = Math.max(280, Math.min(1800, 620 * pitch));
    osc.frequency.setValueAtTime(f, t);
    osc.frequency.exponentialRampToValueAtTime(f * 2.1, t + 0.065);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(gain * 0.35, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.085);

    osc.connect(g);
    g.connect(dest);
    osc.start(t);
    osc.stop(t + 0.1);
  }

  // 修网 / 挂茧完成泛音
  playChime(gain = 0.2, pitch = 1, pan = 0) {
    if (!this.ready() || !this.ctx) return;
    const t = this.ctx.currentTime;
    const dest = this.panner(pan);
    if (!dest) return;

    for (const ratio of [1, 1.5]) {
      const osc = this.ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(520 * pitch * ratio, t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(gain * 0.22 / ratio, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
      osc.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + 0.6);
    }
  }

  // 远雷低鸣
  playThunder() {
    if (!this.ready() || !this.ctx || !this.noiseBuf) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const lp = this.ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(220, t);
    lp.frequency.exponentialRampToValueAtTime(65, t + 1.4);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.32, t + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.6);

    src.connect(lp);
    lp.connect(g);
    g.connect(this.master!);
    src.start(t);
    src.stop(t + 1.65);
  }

  // 亚马逊林鸟啁啾
  playBird(gain = 0.12, pitch = 1, pan = 0) {
    if (!this.ready() || !this.ctx) return;
    const t = this.ctx.currentTime;
    const dest = this.panner(pan);
    if (!dest) return;

    const osc = this.ctx.createOscillator();
    osc.type = "sine";
    const f = 1450 * pitch;
    osc.frequency.setValueAtTime(f, t);
    osc.frequency.exponentialRampToValueAtTime(f * 1.35, t + 0.06);
    osc.frequency.exponentialRampToValueAtTime(f * 0.92, t + 0.14);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(gain * 0.25, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);

    osc.connect(g);
    g.connect(dest);
    osc.start(t);
    osc.stop(t + 0.18);
  }

  // 月夜林间枭鸣
  playHoot(gain = 0.16, pitch = 1, pan = 0) {
    if (!this.ready() || !this.ctx) return;
    const t = this.ctx.currentTime;
    const dest = this.panner(pan);
    if (!dest) return;

    const osc = this.ctx.createOscillator();
    osc.type = "sine";
    const f = 380 * pitch;
    osc.frequency.setValueAtTime(f, t);
    osc.frequency.linearRampToValueAtTime(f * 0.88, t + 0.45);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(gain * 0.28, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);

    osc.connect(g);
    g.connect(dest);
    osc.start(t);
    osc.stop(t + 0.55);
  }
}

export const sound = new SoundEngine();
