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
 *    a sleepy hum when he dozes off and a surprised blip when he wakes.
 * Cute and soft: rounded tones, gentle clicks, and every hit varies a little in pitch,
 * length and loudness so nothing sounds machine-gunned.
 */
export interface Sound {
  step(weight: number, run: number): void;
  jump(): void;
  land(impact: number): void;
  brace(): void;
  chirp(kind: "wave" | "dizzy" | "doze" | "wake"): void;
  setPaused(paused: boolean): void;
  muted: boolean;
}

export function createSound(): Sound {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let noise: AudioBuffer | null = null;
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
  /** Natural variation: pitch, length and loudness multipliers per hit. */
  const vp = () => 1 + (Math.random() * 2 - 1) * S.pitchVariation;
  const vl = () => 1 + (Math.random() * 2 - 1) * S.lengthVariation;
  const vv = () => 1 - Math.random() * S.volumeVariation;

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
      const v = S.steps * (0.6 + 0.4 * weight) * (1 + run * 0.35) * vv();
      const p = vp() * (1 + run * 0.12);
      const l = vl();
      // Cute little "pip": a short rounded tone that drops a touch, plus a whisper of tick.
      tone(t, "sine", 620 * p, 470 * p, v * 0.55, 0.055 * l, 0.05 * l);
      noiseHit(t, "bandpass", 4200 * p, 2.2, v * 0.12, 0.018 * l);
    },
    jump() {
      if (!ready()) return;
      const t = now();
      const p = vp();
      const l = vl();
      // "Bwip!": a quick upward slide.
      tone(t, "sine", 520 * p, 1150 * p, S.chirps * 0.32 * vv(), 0.13 * l, 0.1 * l);
      tone(t + 0.01, "triangle", 1040 * p, 2100 * p, S.chirps * 0.06 * vv(), 0.09 * l, 0.07 * l);
    },
    land(impact) {
      if (!ready()) return;
      const t = now();
      const k = Math.min(1, impact / 10);
      const p = vp();
      const l = vl();
      // Soft "bmp": a rounded low-mid boop, a bit deeper and longer for hard landings.
      tone(t, "sine", (330 - 90 * k) * p, (190 - 50 * k) * p, S.steps * (0.5 + 0.6 * k) * vv(), (0.12 + 0.08 * k) * l);
      noiseHit(t, "lowpass", 1400 * p, 0.7, S.steps * (0.08 + 0.12 * k) * vv(), (0.05 + 0.05 * k) * l);
      // Two tiny bouncy "pips" on hard landings instead of a rattle.
      if (k > 0.45) {
        tone(t + 0.09 * l, "sine", 760 * p, 600 * p, S.steps * 0.18 * k * vv(), 0.05);
        tone(t + 0.15 * l, "sine", 880 * p, 700 * p, S.steps * 0.1 * k * vv(), 0.04);
      }
    },
    brace() {
      if (!ready()) return;
      const t = now();
      const p = vp();
      const l = vl();
      // Tiny servo "wheee": a soft rising triangle.
      tone(t, "triangle", 300 * p, 520 * p, S.servo * vv(), 0.08 * l, 0.08 * l);
    },
    chirp(kind) {
      if (!ready()) return;
      const t = now();
      const v = S.chirps * vv();
      const p = vp();
      if (kind === "wave") {
        tone(t, "sine", 880 * p, 1180 * p, v * 0.3, 0.1 * vl(), 0.05);
        tone(t + 0.12, "sine", 1180 * p, 1560 * p, v * 0.3, 0.14 * vl(), 0.06);
      } else if (kind === "dizzy") {
        // Wobbly descending warble.
        const c = ctx!;
        const o = c.createOscillator();
        o.type = "sine";
        o.frequency.setValueAtTime(900 * p, t);
        o.frequency.exponentialRampToValueAtTime(320 * p, t + 0.9);
        const lfo = c.createOscillator();
        lfo.frequency.value = 9;
        const lg = c.createGain();
        lg.gain.value = 70;
        lfo.connect(lg).connect(o.frequency);
        const g = c.createGain();
        env(g, t, v * 0.26, 0.02, 0.95);
        o.connect(g).connect(master!);
        o.start(t);
        lfo.start(t);
        o.stop(t + 1.05);
        lfo.stop(t + 1.05);
      } else if (kind === "doze") {
        tone(t, "sine", 330 * p, 250 * p, v * 0.16, 0.8 * vl(), 0.8);
      } else {
        tone(t, "sine", 700 * p, 1500 * p, v * 0.25, 0.07 * vl(), 0.05);
      }
    },
  };
}
