"use client";

import { prefersReducedMotion } from "./utils";

export const BYTE_SOUND_MUTED_STORAGE_KEY = "byte-companion:muted";

export type ByteTapSoundKind =
  | "normal"
  | "batman"
  | "grapple_hang"
  | "hoverboard"
  | "glide";

export type BytePropSoundType =
  | "sprout"
  | "duck"
  | "ramen_cup"
  | "coffee"
  | "ai_core";

export function isByteSoundMuted(
  storageKey: string = BYTE_SOUND_MUTED_STORAGE_KEY
): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(storageKey) === "1";
  } catch {
    return false;
  }
}

export function persistByteSoundMuted(
  muted: boolean,
  storageKey: string = BYTE_SOUND_MUTED_STORAGE_KEY
): void {
  if (typeof window === "undefined") return;
  try {
    if (muted) {
      window.localStorage.setItem(storageKey, "1");
    } else {
      window.localStorage.removeItem(storageKey);
    }
  } catch {
    // Ignore restricted storage contexts
  }
}

const MAX_ACTIVE_VOICES = 6;

export class ByteSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private noiseSampleRate = 0;
  private muted = false;
  private activeVoices = 0;
  private lastPlayed = new Map<string, number>();
  private mutedStorageKey = BYTE_SOUND_MUTED_STORAGE_KEY;

  configure(opts: { mutedStorageKey?: string }) {
    if (opts.mutedStorageKey) {
      this.mutedStorageKey = opts.mutedStorageKey;
    }
  }

  getMutedStorageKey(): string {
    return this.mutedStorageKey;
  }

  setMuted(muted: boolean) {
    this.muted = muted;
  }

  getMuted(): boolean {
    return this.muted;
  }

  private canPlay(key: string, cooldownMs: number): boolean {
    if (this.muted) return false;
    if (typeof window === "undefined" || typeof document === "undefined") {
      return false;
    }
    if (document.hidden || prefersReducedMotion()) return false;
    if (this.activeVoices >= MAX_ACTIVE_VOICES) return false;

    const now = performance.now();
    const prev = this.lastPlayed.get(key) ?? 0;
    if (now - prev < cooldownMs) return false;
    this.lastPlayed.set(key, now);
    return true;
  }

  private ensureGraph(): { ctx: AudioContext; out: GainNode } | null {
    if (typeof window === "undefined") return null;
    try {
      if (!this.ctx || this.ctx.state === "closed") {
        const AudioContextClass =
          window.AudioContext ||
          (
            window as typeof window & {
              webkitAudioContext?: typeof AudioContext;
            }
          ).webkitAudioContext;
        if (!AudioContextClass) return null;

        const ctx = new AudioContextClass();
        const master = ctx.createGain();
        // Matched in perceived loudness to the marquee mechanical clicker (0.88 at 2.75kHz)
        master.gain.setValueAtTime(0.62, ctx.currentTime);

        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.setValueAtTime(-6, ctx.currentTime);
        compressor.knee.setValueAtTime(6, ctx.currentTime);
        compressor.ratio.setValueAtTime(12, ctx.currentTime);
        compressor.attack.setValueAtTime(0.002, ctx.currentTime);
        compressor.release.setValueAtTime(0.07, ctx.currentTime);

        master.connect(compressor);
        compressor.connect(ctx.destination);

        this.ctx = ctx;
        this.masterGain = master;
        this.noiseBuffer = null;
        this.noiseSampleRate = 0;
      }

      if (this.ctx.state === "suspended") {
        void this.ctx.resume().catch(() => {
          // Ignore autoplay restriction errors until next user gesture
        });
      }

      if (!this.masterGain) return null;
      return { ctx: this.ctx, out: this.masterGain };
    } catch {
      return null;
    }
  }

  // Call synchronously inside pointerdown/click handlers so iOS/Android Safari unlocks Web Audio cleanly
  unlock() {
    if (this.muted || prefersReducedMotion()) return;
    this.ensureGraph();
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseSampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const len = Math.max(1, Math.floor(ctx.sampleRate * 0.25));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let peak = 0;
    for (let i = 0; i < len; i++) {
      const sample = Math.random() * 2 - 1;
      data[i] = sample;
      const abs = Math.abs(sample);
      if (abs > peak) peak = abs;
    }
    const norm = peak > 0.001 ? 1 / peak : 1;
    for (let i = 0; i < len; i++) {
      data[i] *= norm;
    }
    this.noiseBuffer = buf;
    this.noiseSampleRate = ctx.sampleRate;
    return buf;
  }

  private playTone(
    ctx: AudioContext,
    out: AudioNode,
    opts: {
      type: OscillatorType;
      startFreq: number;
      midFreq?: number;
      midAt?: number;
      endFreq: number;
      duration: number;
      gain: number;
      delay?: number;
      attack?: number;
      filterFreq?: number;
    }
  ) {
    const startTime = ctx.currentTime + (opts.delay ?? 0);
    const endTime = startTime + opts.duration;
    const attack = Math.min(opts.attack ?? 0.004, opts.duration * 0.35);

    const osc = ctx.createOscillator();
    osc.type = opts.type;
    osc.frequency.setValueAtTime(Math.max(40, opts.startFreq), startTime);
    if (opts.midFreq !== undefined && opts.midAt !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(40, opts.midFreq),
        startTime + opts.duration * opts.midAt
      );
    }
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(40, opts.endFreq),
      endTime
    );

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0008, startTime);
    env.gain.linearRampToValueAtTime(Math.max(0.002, opts.gain), startTime + attack);
    env.gain.exponentialRampToValueAtTime(0.0008, endTime);

    let filter: BiquadFilterNode | null = null;
    if (opts.filterFreq) {
      filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(opts.filterFreq, startTime);
      osc.connect(filter);
      filter.connect(env);
    } else {
      osc.connect(env);
    }
    env.connect(out);

    this.activeVoices += 1;
    osc.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
      osc.disconnect();
      filter?.disconnect();
      env.disconnect();
    };

    osc.start(startTime);
    osc.stop(endTime + 0.01);
  }

  private playFilteredNoise(
    ctx: AudioContext,
    out: AudioNode,
    opts: {
      filterType: BiquadFilterType;
      startFreq: number;
      endFreq: number;
      q?: number;
      duration: number;
      gain: number;
      delay?: number;
      attack?: number;
    }
  ) {
    const startTime = ctx.currentTime + (opts.delay ?? 0);
    const endTime = startTime + opts.duration;
    const attack = Math.min(opts.attack ?? 0.006, opts.duration * 0.4);

    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = opts.filterType;
    filter.frequency.setValueAtTime(Math.max(80, opts.startFreq), startTime);
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(80, opts.endFreq),
      endTime
    );
    if (opts.q !== undefined) {
      filter.Q.setValueAtTime(opts.q, startTime);
    }

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0008, startTime);
    env.gain.linearRampToValueAtTime(Math.max(0.002, opts.gain), startTime + attack);
    env.gain.exponentialRampToValueAtTime(0.0008, endTime);

    src.connect(filter);
    filter.connect(env);
    env.connect(out);

    this.activeVoices += 1;
    src.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
      src.disconnect();
      filter.disconnect();
      env.disconnect();
    };

    src.start(startTime, 0, Math.min(0.24, opts.duration + 0.01));
    src.stop(endTime + 0.01);
  }

  // Tactile vinyl-toy upward pop when picking Byte up
  playGrab() {
    if (!this.canPlay("grab", 90)) return;
    const g = this.ensureGraph();
    if (!g) return;
    this.playTone(g.ctx, g.out, {
      type: "sine",
      startFreq: 265,
      endFreq: 580,
      duration: 0.065,
      gain: 0.68,
    });
    this.playTone(g.ctx, g.out, {
      type: "triangle",
      startFreq: 540,
      endFreq: 1140,
      duration: 0.05,
      gain: 0.28,
      filterFreq: 2600,
    });
  }

  // Velocity-scaled air whoosh on fast flings / double-click summons
  playFling(speedPxPerSec: number) {
    if (speedPxPerSec < 220) return;
    if (!this.canPlay("fling", 110)) return;
    const g = this.ensureGraph();
    if (!g) return;
    const norm = Math.max(0.22, Math.min(1, (speedPxPerSec - 180) / 760));
    this.playFilteredNoise(g.ctx, g.out, {
      filterType: "bandpass",
      startFreq: 520 + norm * 240,
      endFreq: 1550 + norm * 750,
      q: 1.9,
      duration: 0.095 + norm * 0.045,
      gain: 0.38 + norm * 0.44,
      attack: 0.016,
    });
  }

  // Rubbery velocity-scaled bounce off left/right viewport walls with upper-mid presence for small speakers
  playWallBounce(impactSpeed: number, bounceIndex: number) {
    if (impactSpeed < 55) return;
    if (!this.canPlay("wall", 58)) return;
    const g = this.ensureGraph();
    if (!g) return;
    const norm = Math.max(0.2, Math.min(1, (impactSpeed - 45) / 620));
    const comboStep = Math.min(bounceIndex, 5) * 38;
    const base = 225 + comboStep + norm * 35;

    this.playTone(g.ctx, g.out, {
      type: "sine",
      startFreq: base,
      midFreq: base * 0.78,
      midAt: 0.22,
      endFreq: base * 1.48,
      duration: 0.084,
      gain: 0.42 + norm * 0.46,
    });
    this.playFilteredNoise(g.ctx, g.out, {
      filterType: "bandpass",
      startFreq: 1900,
      endFreq: 1050,
      q: 2.8,
      duration: 0.022,
      gain: 0.24 + norm * 0.34,
      attack: 0.002,
    });
  }

  // Crisper rubber bonk off the top navbar/ceiling edge
  playCeilingBounce(impactSpeed: number, bounceIndex: number) {
    if (impactSpeed < 55) return;
    if (!this.canPlay("ceiling", 58)) return;
    const g = this.ensureGraph();
    if (!g) return;
    const norm = Math.max(0.2, Math.min(1, (impactSpeed - 45) / 560));
    const comboStep = Math.min(bounceIndex, 5) * 34;
    const base = 290 + comboStep;

    this.playTone(g.ctx, g.out, {
      type: "triangle",
      startFreq: base * 1.12,
      midFreq: base * 0.72,
      midAt: 0.3,
      endFreq: base * 1.25,
      duration: 0.072,
      gain: 0.36 + norm * 0.44,
      filterFreq: 2400,
    });
    this.playFilteredNoise(g.ctx, g.out, {
      filterType: "bandpass",
      startFreq: 2100,
      endFreq: 1200,
      q: 3.0,
      duration: 0.018,
      gain: 0.18 + norm * 0.24,
      attack: 0.002,
    });
  }

  // Warmer solid thump-boing with upper-mid knock when bouncing on top of a real card surface
  playSurfaceBounce(impactVy: number, bounceIndex: number, onBelt = false) {
    if (impactVy < 60) return;
    if (!this.canPlay("surface", 62)) return;
    const g = this.ensureGraph();
    if (!g) return;
    const norm = Math.max(0.2, Math.min(1, (impactVy - 55) / 680));
    const comboStep = Math.min(bounceIndex, 5) * 26;
    const bodyStart = (onBelt ? 210 : 180) + comboStep;

    this.playTone(g.ctx, g.out, {
      type: "sine",
      startFreq: bodyStart,
      midFreq: bodyStart * 0.64,
      midAt: 0.26,
      endFreq: bodyStart * 1.34,
      duration: 0.086,
      gain: 0.46 + norm * 0.46,
    });
    this.playTone(g.ctx, g.out, {
      type: "triangle",
      startFreq: bodyStart * 2.1,
      endFreq: bodyStart * 2.8,
      duration: 0.052,
      gain: 0.2 + norm * 0.22,
      filterFreq: 2200,
    });
    this.playFilteredNoise(g.ctx, g.out, {
      filterType: "bandpass",
      startFreq: 1150,
      endFreq: 460,
      q: 1.6,
      duration: 0.03,
      gain: 0.28 + norm * 0.32,
      attack: 0.002,
    });
  }

  // Plush touchdown pat with clear laptop/phone presence when settling onto a card after a throw/wipeout
  playLand(impactVy: number) {
    if (!this.canPlay("land", 80)) return;
    const g = this.ensureGraph();
    if (!g) return;
    const norm = Math.max(0.2, Math.min(1, impactVy / 620));
    this.playTone(g.ctx, g.out, {
      type: "sine",
      startFreq: 162 + norm * 28,
      endFreq: 80,
      duration: 0.052,
      gain: 0.36 + norm * 0.42,
    });
    this.playFilteredNoise(g.ctx, g.out, {
      filterType: "bandpass",
      startFreq: 1150,
      endFreq: 420,
      q: 1.4,
      duration: 0.028,
      gain: 0.22 + norm * 0.28,
      attack: 0.002,
    });
  }

  // Rubbery brake / wipeout chirp on conveyor belt yank
  playSkid() {
    if (!this.canPlay("skid", 150)) return;
    const g = this.ensureGraph();
    if (!g) return;
    this.playTone(g.ctx, g.out, {
      type: "triangle",
      startFreq: 540,
      midFreq: 890,
      midAt: 0.42,
      endFreq: 410,
      duration: 0.082,
      gain: 0.42,
      filterFreq: 2400,
    });
    this.playFilteredNoise(g.ctx, g.out, {
      filterType: "bandpass",
      startFreq: 2050,
      endFreq: 1150,
      q: 3.2,
      duration: 0.062,
      gain: 0.34,
      attack: 0.004,
    });
  }

  // Tactile reaction sound on Byte tap / trick / airborne interaction
  playTapTrick(kind: ByteTapSoundKind) {
    if (!this.canPlay(`tap:${kind}`, 80)) return;
    const g = this.ensureGraph();
    if (!g) return;

    if (kind === "batman") {
      // Crisp metallic Bat-gadget latch/zing + dark low shimmer
      this.playTone(g.ctx, g.out, {
        type: "triangle",
        startFreq: 1560,
        endFreq: 1120,
        duration: 0.05,
        gain: 0.34,
        filterFreq: 3200,
      });
      this.playTone(g.ctx, g.out, {
        type: "sine",
        startFreq: 230,
        endFreq: 142,
        duration: 0.105,
        gain: 0.56,
        delay: 0.012,
      });
      return;
    }

    if (kind === "grapple_hang") {
      // Taut Bat-line pluck twang + subtle metallic hook clink
      this.playTone(g.ctx, g.out, {
        type: "triangle",
        startFreq: 200,
        midFreq: 262,
        midAt: 0.35,
        endFreq: 185,
        duration: 0.125,
        gain: 0.56,
        filterFreq: 1800,
      });
      this.playTone(g.ctx, g.out, {
        type: "sine",
        startFreq: 2150,
        endFreq: 1720,
        duration: 0.03,
        gain: 0.24,
      });
      return;
    }

    if (kind === "hoverboard") {
      // Smooth anti-grav hoverboard pulse chirp
      this.playTone(g.ctx, g.out, {
        type: "sine",
        startFreq: 390,
        endFreq: 700,
        duration: 0.095,
        gain: 0.52,
      });
      this.playTone(g.ctx, g.out, {
        type: "sine",
        startFreq: 780,
        endFreq: 1060,
        duration: 0.065,
        gain: 0.22,
        delay: 0.018,
      });
      return;
    }

    if (kind === "glide") {
      // Airy parachute canopy puff
      this.playFilteredNoise(g.ctx, g.out, {
        filterType: "bandpass",
        startFreq: 720,
        endFreq: 1480,
        q: 1.8,
        duration: 0.075,
        gain: 0.42,
      });
      this.playTone(g.ctx, g.out, {
        type: "sine",
        startFreq: 340,
        endFreq: 510,
        duration: 0.068,
        gain: 0.4,
      });
      return;
    }

    // Normal playful tap: cheerful two-note wooden/marimba chime (C5 -> G5)
    this.playTone(g.ctx, g.out, {
      type: "sine",
      startFreq: 523.25,
      endFreq: 540,
      duration: 0.06,
      gain: 0.48,
    });
    this.playTone(g.ctx, g.out, {
      type: "sine",
      startFreq: 783.99,
      endFreq: 798,
      duration: 0.08,
      gain: 0.42,
      delay: 0.042,
    });
  }

  // Material-specific micro-foley when kicking Byte's dropped props
  playPropKick(propType: BytePropSoundType) {
    if (!this.canPlay("propKick", 60)) return;
    const g = this.ensureGraph();
    if (!g) return;

    if (propType === "duck") {
      // Soft rubber-duck squeak
      this.playTone(g.ctx, g.out, {
        type: "triangle",
        startFreq: 680,
        midFreq: 1080,
        midAt: 0.45,
        endFreq: 760,
        duration: 0.085,
        gain: 0.44,
        filterFreq: 2400,
      });
      return;
    }

    if (propType === "coffee" || propType === "ramen_cup") {
      // Ceramic / cup clink
      this.playTone(g.ctx, g.out, {
        type: "sine",
        startFreq: 1180,
        endFreq: 1090,
        duration: 0.052,
        gain: 0.38,
      });
      this.playTone(g.ctx, g.out, {
        type: "sine",
        startFreq: 1840,
        endFreq: 1710,
        duration: 0.036,
        gain: 0.24,
      });
      return;
    }

    if (propType === "ai_core") {
      // Sleek crystalline tech blip
      this.playTone(g.ctx, g.out, {
        type: "sine",
        startFreq: 660,
        endFreq: 990,
        duration: 0.068,
        gain: 0.42,
      });
      return;
    }

    // Sprout terracotta pot pop
    this.playTone(g.ctx, g.out, {
      type: "sine",
      startFreq: 350,
      endFreq: 540,
      duration: 0.054,
      gain: 0.48,
    });
  }

  // Quiet miniature bounce when a user-kicked prop ricochets off a wall or card
  playPropBounce(propType: BytePropSoundType, impactSpeed: number) {
    if (!this.canPlay("propBounce", 65)) return;
    const g = this.ensureGraph();
    if (!g) return;
    const norm = Math.max(0.22, Math.min(1, impactSpeed / 420));

    if (propType === "duck") {
      this.playTone(g.ctx, g.out, {
        type: "triangle",
        startFreq: 760,
        endFreq: 940,
        duration: 0.052,
        gain: 0.2 + norm * 0.2,
        filterFreq: 2200,
      });
      return;
    }

    const base =
      propType === "coffee" || propType === "ramen_cup"
        ? 1120
        : propType === "ai_core"
          ? 840
          : 420;
    this.playTone(g.ctx, g.out, {
      type: "sine",
      startFreq: base,
      endFreq: base * 0.86,
      duration: 0.042,
      gain: 0.18 + norm * 0.22,
    });
  }

  // Friendly confirmation chime when explicitly unmuting SFX
  playUnmuteConfirm() {
    if (this.muted || prefersReducedMotion()) return;
    const g = this.ensureGraph();
    if (!g) return;
    this.playTone(g.ctx, g.out, {
      type: "sine",
      startFreq: 587.33,
      endFreq: 600,
      duration: 0.048,
      gain: 0.38,
    });
    this.playTone(g.ctx, g.out, {
      type: "sine",
      startFreq: 880,
      endFreq: 895,
      duration: 0.062,
      gain: 0.34,
      delay: 0.036,
    });
  }
}

export function createByteSoundEngine(opts?: {
  mutedStorageKey?: string;
}): ByteSoundEngine {
  const engine = new ByteSoundEngine();
  if (opts?.mutedStorageKey) {
    engine.configure({ mutedStorageKey: opts.mutedStorageKey });
  }
  return engine;
}

export const byteSound = createByteSoundEngine();
