import { sound as S } from "../config/sound.ts";

/**
 * PROCEDURAL SOUND: everything synthesized with WebAudio at runtime. No audio files, no
 * network, a few KB of code. The context starts on the first user gesture (browser autoplay
 * rules), suspends while paused or muted, and all voices are short-lived nodes.
 *
 *  - footsteps: a soft metallic tap (filtered noise click + tiny pitched "tock"), varied per step;
 *  - jump: an upward "boop"; landing: a thump + rattle scaled by impact;
 *  - servo: a short filtered whirr on the jump brace;
 *  - chirps: a happy two-note beep when he waves, a wobbly descending warble when dizzy,
 *    a sleepy low hum when he dozes off and a surprised blip when he wakes;
 *  - ambient wind: looped noise through a resonant filter that swells with gusts.
 */
export interface Sound {
  step(weight: number, run: number): void;
  jump(): void;
  land(impact: number): void;
  brace(): void;
  chirp(kind: "wave" | "dizzy" | "doze" | "wake"): void;
  /** Called every frame with the wind strength (m/s) and gust 0..1. */
  ambient(windSpeed: number, gust: number): void;
  setPaused(paused: boolean): void;
  muted: boolean;
}

export function createSound(): Sound {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let noise: AudioBuffer | null = null;
  let windGain: GainNode | null = null;
  let windFilter: BiquadFilterNode | null = null;
  let muted = false;
  let paused = false;
  try {
    muted = localStorage.getItem("populace.muted") === "1";
  } catch {
    /* storage unavailable */
  }

  const start = () => {
    if (ctx) return;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : S.master;
    // Gentle bus compression keeps stacked landings from clipping.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 3;
    master.connect(comp).connect(ctx.destination);
    // 2 s of white noise, reused by every noisy voice.
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // Ambient wind loop.
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    windFilter = ctx.createBiquadFilter();
    windFilter.type = "bandpass";
    windFilter.Q.value = 0.7;
    windFilter.frequency.value = 400;
    windGain = ctx.createGain();
    windGain.gain.value = 0;
    src.connect(windFilter).connect(windGain).connect(master);
    src.start();
    if (paused) void ctx.suspend();
  };
  // Browsers only allow audio after a user gesture.
  const unlock = () => {
    start();
    if (ctx && ctx.state === "suspended" && !paused) void ctx.resume();
  };
  for (const ev of ["pointerdown", "keydown", "touchstart"]) window.addEventListener(ev, unlock, { passive: true });

  const now = () => ctx!.currentTime;
  const ready = () => !!ctx && !!master && !muted && !paused && ctx.state === "running";
  const rand = (a: number, b: number) => a + Math.random() * (b - a);

  /** Short envelope on a gain node. */
  const env = (g: GainNode, t: number, peak: number, attack: number, decay: number) => {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  };
  const noiseHit = (t: number, type: BiquadFilterType, freq: number, q: number, peak: number, decay: number) => {
    const c = ctx!;
    const src = c.createBufferSource();
    src.buffer = noise;
    src.playbackRate.value = rand(0.9, 1.1);
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = c.createGain();
    env(g, t, peak, 0.002, decay);
    src.connect(f).connect(g).connect(master!);
    src.start(t, Math.random() * 1.5);
    src.stop(t + decay + 0.05);
  };
  const tone = (t: number, type: OscillatorType, f0: number, f1: number, peak: number, dur: number, glide = dur) => {
    const c = ctx!;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(f1, 20), t + glide);
    const g = c.createGain();
    env(g, t, peak, 0.008, dur);
    o.connect(g).connect(master!);
    o.start(t);
    o.stop(t + dur + 0.05);
  };

  return {
    get muted() {
      return muted;
    },
    set muted(v: boolean) {
      muted = v;
      try {
        localStorage.setItem("populace.muted", v ? "1" : "0");
      } catch {
        /* storage unavailable */
      }
      if (master && ctx) master.gain.setTargetAtTime(v ? 0 : S.master, ctx.currentTime, 0.05);
    },
    setPaused(p: boolean) {
      paused = p;
      if (!ctx) return;
      if (p) void ctx.suspend();
      else void ctx.resume();
    },
    step(weight, run) {
      if (!ready()) return;
      const t = now();
      const v = S.steps * (0.55 + 0.45 * weight) * (1 + run * 0.6);
      // Metallic tap: bright noise click + a small hollow "tock".
      noiseHit(t, "bandpass", rand(2800, 3800), 1.6, v * 0.5, 0.045);
      tone(t, "triangle", rand(190, 240) * (1 + run * 0.15), rand(110, 140), v * 0.6, 0.07);
    },
    jump() {
      if (!ready()) return;
      const t = now();
      tone(t, "sine", 330, 720, S.chirps * 0.55, 0.16, 0.12);
      noiseHit(t, "highpass", 1800, 0.7, S.steps * 0.25, 0.08);
    },
    land(impact) {
      if (!ready()) return;
      const t = now();
      const k = Math.min(1, impact / 10);
      tone(t, "sine", 140 - 40 * k, 50, S.steps * (0.6 + 0.9 * k), 0.18 + 0.12 * k);
      noiseHit(t, "lowpass", 900 + 1200 * k, 0.8, S.steps * (0.35 + 0.5 * k), 0.12 + 0.1 * k);
      // A little metallic rattle on hard landings.
      if (k > 0.4) for (let i = 0; i < 3; i++) noiseHit(t + 0.03 + i * 0.035, "bandpass", rand(3000, 5000), 6, S.steps * 0.18 * k, 0.03);
    },
    brace() {
      if (!ready()) return;
      const t = now();
      // Servo whirr: a short filtered saw sweep.
      const c = ctx!;
      const o = c.createOscillator();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(90, t);
      o.frequency.linearRampToValueAtTime(160, t + 0.09);
      const f = c.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = 900;
      const g = c.createGain();
      env(g, t, S.servo, 0.01, 0.09);
      o.connect(f).connect(g).connect(master!);
      o.start(t);
      o.stop(t + 0.15);
    },
    chirp(kind) {
      if (!ready()) return;
      const t = now();
      const v = S.chirps;
      if (kind === "wave") {
        tone(t, "sine", 880, 1180, v * 0.4, 0.1, 0.05);
        tone(t + 0.12, "sine", 1180, 1560, v * 0.4, 0.14, 0.06);
      } else if (kind === "dizzy") {
        // Wobbly descending warble.
        const c = ctx!;
        const o = c.createOscillator();
        o.type = "sine";
        o.frequency.setValueAtTime(900, t);
        o.frequency.exponentialRampToValueAtTime(260, t + 0.9);
        const lfo = c.createOscillator();
        lfo.frequency.value = 9;
        const lg = c.createGain();
        lg.gain.value = 70;
        lfo.connect(lg).connect(o.frequency);
        const g = c.createGain();
        env(g, t, v * 0.35, 0.02, 0.95);
        o.connect(g).connect(master!);
        o.start(t);
        lfo.start(t);
        o.stop(t + 1.05);
        lfo.stop(t + 1.05);
      } else if (kind === "doze") {
        tone(t, "sine", 220, 160, v * 0.22, 0.9, 0.9);
      } else {
        tone(t, "square", 600, 1400, v * 0.18, 0.07, 0.05);
      }
    },
    ambient(windSpeed, gust) {
      if (!ctx || !windGain || !windFilter) return;
      const t = ctx.currentTime;
      const level = S.wind * Math.min(1, 0.25 + windSpeed / 6) * (0.6 + 0.6 * gust);
      windGain.gain.setTargetAtTime(level, t, 0.4);
      windFilter.frequency.setTargetAtTime(280 + windSpeed * 120 + gust * 500, t, 0.5);
    },
  };
}
