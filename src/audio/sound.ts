import { sound as S } from "../config/sound.ts";

/**
 * PROCEDURAL SOUND: organic, tappy and cute, synthesized with WebAudio from shaped noise
 * (no tones, no audio files, no network). The context starts on the first user gesture,
 * suspends while paused or muted, and every voice is a few short-lived nodes.
 *
 *  - footsteps: a tiny "tik" (bright filtered noise) + a soft body knock (low filtered noise),
 *    like small rubber-soled feet on a hard floor; walking is softer and more muffled;
 *  - jump: a breathy "fft" (rising band of air) + a push-off tap;
 *  - landing: a padded thud, with two little bounce taps on hard landings;
 *  - brace: a quick shuffle;
 *  - chirps: breathy resonant sweeps ("hmm?", "wheee", a sleepy sigh, a surprised "hup").
 * Every hit varies a little in pitch, length and loudness.
 */
export interface Sound {
  step(weight: number, run: number): void;
  jump(): void;
  doubleJump(): void;
  land(impact: number): void;
  brace(): void;
  chirp(kind: "wave" | "dizzy" | "doze" | "wake"): void;
  grindLatch(): void;
  trick(): void;
  morph(toBoard: boolean): void;
  setGrind(active: boolean, speed: number): void;
  setPaused(paused: boolean): void;
  dispose(): void;
  muted: boolean;
}

export function createSound(): Sound {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let noise: AudioBuffer | null = null;
  let grindGain: GainNode | null = null;
  let grindFilter: BiquadFilterNode | null = null;
  let sparkTickTimer = 0;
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
    // Continuous metallic grind loop (silenced at gain 0 until grinding).
    const gSrc = ctx.createBufferSource();
    gSrc.buffer = noise;
    gSrc.loop = true;
    grindFilter = ctx.createBiquadFilter();
    grindFilter.type = "bandpass";
    grindFilter.frequency.value = 3200;
    grindFilter.Q.value = 3.2;
    grindGain = ctx.createGain();
    grindGain.gain.value = 0;
    gSrc.connect(grindFilter).connect(grindGain).connect(master);
    gSrc.start();
    if (paused) void ctx.suspend();
  };
  // Browsers only allow audio after a user gesture. Remove listeners once unlocked.
  const unlockEvents = ["pointerdown", "keydown", "touchstart"] as const;
  const removeUnlock = () => {
    for (const ev of unlockEvents) window.removeEventListener(ev, unlock);
  };
  const unlock = () => {
    start();
    if (ctx && ctx.state === "suspended" && !paused) void ctx.resume().then(() => { if (ctx?.state === "running") removeUnlock(); });
    else if (ctx?.state === "running") removeUnlock();
  };
  for (const ev of unlockEvents) window.addEventListener(ev, unlock, { passive: true });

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
    src.loop = true;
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
  /** Noise through a resonant band-pass whose centre glides f0 -> f1: breathy, organic voices. */
  const sweep = (t: number, f0: number, f1: number, q: number, peak: number, dur: number, attack = 0.01) => {
    const c = ctx!;
    const src = c.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = "bandpass";
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(f1, 30), t + dur);
    const g = c.createGain();
    env(g, t, peak, attack, dur);
    src.connect(f).connect(g).connect(master!);
    src.start(t, Math.random() * 1.5);
    src.stop(t + attack + dur + 0.05);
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
    dispose() {
      removeUnlock();
      if (ctx) {
        void ctx.close();
        ctx = null;
        master = null;
        noise = null;
        grindGain = null;
        grindFilter = null;
      }
    },
    step(weight, run) {
      if (!ready()) return;
      const t = now();
      const l = vl();
      const p = vp();
      const walk = 1 - Math.min(1, run * 1.6);
      const v = S.steps * (0.6 + 0.4 * weight) * vv() * (walk * S.walkSteps + (1 - walk) * (1 + run * 0.3));
      // Tiny "tik": the sole's edge touching down (crisper when running).
      noiseHit(t, "bandpass", (2600 + 1800 * (1 - walk)) * p, 1.4, v * (0.35 + 0.35 * (1 - walk)), 0.014 * l);
      // Soft body "tup": the foot's weight, a little later and lower.
      noiseHit(t + 0.006, "lowpass", (520 + 380 * (1 - walk)) * p, 1.1, v * 0.9, (0.05 + 0.02 * walk) * l);
    },
    jump() {
      if (!ready()) return;
      const t = now();
      const p = vp();
      const l = vl();
      // Push-off tap + a breathy "fft" rising with the body.
      noiseHit(t, "lowpass", 700 * p, 1, S.steps * 0.6 * vv(), 0.04 * l);
      sweep(t + 0.01, 900 * p, 2600 * p, 1.6, S.chirps * 0.35 * vv(), 0.16 * l, 0.02);
    },
    doubleJump() {
      if (!ready()) return;
      const t = now();
      const p = vp();
      const l = vl();
      // Crisp air-pop + higher pitched twin upward sweep.
      noiseHit(t, "bandpass", 1800 * p, 1.8, S.steps * 0.5 * vv(), 0.03 * l);
      sweep(t + 0.008, 1400 * p, 3600 * p, 3.5, S.chirps * 0.45 * vv(), 0.15 * l, 0.012);
    },
    land(impact) {
      if (!ready()) return;
      const t = now();
      const k = Math.min(1, impact / 10);
      const p = vp();
      const l = vl();
      // Padded thud: low noise with a quick muffled body, deeper and longer when hard.
      noiseHit(t, "lowpass", (420 - 140 * k) * p, 1.2, S.steps * (0.8 + 1.0 * k) * vv(), (0.09 + 0.07 * k) * l);
      noiseHit(t, "bandpass", 1800 * p, 1.2, S.steps * (0.15 + 0.2 * k) * vv(), 0.02 * l);
      // Two little bounce taps after a hard landing.
      if (k > 0.45) {
        noiseHit(t + 0.11 * l, "bandpass", 2400 * p, 1.6, S.steps * 0.28 * k * vv(), 0.012);
        noiseHit(t + 0.17 * l, "bandpass", 2800 * p, 1.6, S.steps * 0.16 * k * vv(), 0.01);
      }
    },
    brace() {
      if (!ready()) return;
      const t = now();
      const p = vp();
      // Quick shuffle: two soft scuffs.
      noiseHit(t, "bandpass", 1500 * p, 0.9, S.servo * vv(), 0.035 * vl());
      noiseHit(t + 0.035, "bandpass", 1900 * p, 0.9, S.servo * 0.7 * vv(), 0.03 * vl());
    },
    chirp(kind) {
      if (!ready()) return;
      const t = now();
      const v = S.chirps * vv();
      const p = vp();
      if (kind === "wave") {
        // "hm-hm!": two breathy upward chirps.
        sweep(t, 1200 * p, 1900 * p, 9, v * 0.5, 0.09 * vl(), 0.015);
        sweep(t + 0.13, 1500 * p, 2400 * p, 9, v * 0.5, 0.11 * vl(), 0.015);
      } else if (kind === "dizzy") {
        // Woozy "whoooa": a resonant sweep sliding down with a wobble.
        for (let i = 0; i < 4; i++) sweep(t + i * 0.17, (1700 - i * 260) * p, (1350 - i * 240) * p, 10, v * 0.38 * (1 - i * 0.15), 0.16, 0.02);
      } else if (kind === "doze") {
        // Sleepy sigh: a long soft breath falling away.
        sweep(t, 900 * p, 380 * p, 2.5, v * 0.3, 0.9 * vl(), 0.15);
      } else {
        // Surprised "hup!": a quick bright upward chirp.
        sweep(t, 1100 * p, 2600 * p, 7, v * 0.55, 0.08 * vl(), 0.008);
      }
    },
    grindLatch() {
      if (!ready()) return;
      const t = now();
      const p = vp();
      // Crisp metallic clank + spark hiss burst.
      noiseHit(t, "bandpass", 2400 * p, 6, S.grind * 0.9 * vv(), 0.06 * vl());
      noiseHit(t, "highpass", 4200 * p, 1.2, S.grind * 0.55 * vv(), 0.09 * vl());
    },
    trick() {
      if (!ready()) return;
      const t = now();
      const p = vp();
      // Energetic upward whoosh + playful double chirp.
      sweep(t, 1200 * p, 3400 * p, 5, S.chirps * 0.55 * vv(), 0.18 * vl(), 0.015);
      sweep(t + 0.07, 1800 * p, 3800 * p, 7, S.chirps * 0.4 * vv(), 0.14 * vl(), 0.012);
    },
    morph(toBoard) {
      if (!ready()) return;
      const t = now();
      const p = vp();
      // Smooth mechanical fold chirp: rising zip into skateboard, soft unfolding click back to robot.
      if (toBoard) {
        sweep(t, 950 * p, 2700 * p, 6, S.chirps * 0.42 * vv(), 0.14 * vl(), 0.01);
        noiseHit(t + 0.05, "bandpass", 2800 * p, 4, S.servo * 0.9 * vv(), 0.03);
      } else {
        sweep(t, 2400 * p, 950 * p, 5, S.chirps * 0.36 * vv(), 0.14 * vl(), 0.01);
        noiseHit(t + 0.06, "bandpass", 1600 * p, 3, S.servo * 0.8 * vv(), 0.03);
      }
    },
    setGrind(active, speed) {
      if (!ctx || !grindGain || !grindFilter) return;
      const t = ctx.currentTime;
      const target = active && ready() ? S.grind * (0.45 + Math.min(0.65, speed / 14)) : 0;
      grindGain.gain.setTargetAtTime(target, t, active ? 0.03 : 0.05);
      if (active && ready()) {
        grindFilter.frequency.setTargetAtTime(2400 + Math.min(2600, speed * 220), t, 0.04);
        // High-frequency spark crackle pops while grinding.
        sparkTickTimer--;
        if (sparkTickTimer <= 0) {
          sparkTickTimer = 2 + Math.floor(Math.random() * 4);
          noiseHit(t, "highpass", 5200 * vp(), 1.8, S.grind * 0.35 * vv(), 0.016);
        }
      }
    },
  };
}
