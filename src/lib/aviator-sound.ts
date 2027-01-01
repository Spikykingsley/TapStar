// Lucky Pilot sound: every game has its own looping tune, plus game sounds
// (take-off, engine, cash out, crash, steps, wins). Everything is made live with
// the Web Audio API, so there are no music files to load.
// Players choose All sound / Sounds only / Off; the choice is saved on their phone.
import { useEffect, useState } from "react";

export type SoundMode = "all" | "sfx" | "off";
export type Sfx = "tap" | "bet" | "takeoff" | "cashout" | "crash" | "win" | "lose" | "step" | "pump" | "pick" | "drop" | "tick";

type Theme = {
  bpm: number;
  root: number; // MIDI note of the key
  scale: number[];
  chords: number[]; // scale degrees, one chord per bar
  lead: OscillatorType;
  pad: OscillatorType;
  density: number; // 0..1 how busy the melody is
  drums: "none" | "soft" | "drive" | "shuffle";
  seed: number;
};

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];
const DORIAN = [0, 2, 3, 5, 7, 9, 10];
const MIXO = [0, 2, 4, 5, 7, 9, 10];
const PENTA = [0, 2, 4, 7, 9, 12, 14];

/** One tune per game. Keys: plane1..plane4 for the flights, then the bet games. */
const THEMES: Record<string, Theme> = {
  plane1: { bpm: 112, root: 57, scale: MINOR, chords: [0, 5, 2, 6], lead: "triangle", pad: "sawtooth", density: 0.55, drums: "drive", seed: 11 }, // Lucky Pilot
  plane2: { bpm: 128, root: 52, scale: DORIAN, chords: [0, 3, 0, 4], lead: "square", pad: "sawtooth", density: 0.7, drums: "drive", seed: 23 }, // Jet Rush
  plane3: { bpm: 100, root: 50, scale: MINOR, chords: [0, 6, 5, 4], lead: "sawtooth", pad: "triangle", density: 0.45, drums: "soft", seed: 37 }, // Rocket X
  plane4: { bpm: 92, root: 55, scale: MIXO, chords: [0, 6, 3, 0], lead: "triangle", pad: "sine", density: 0.4, drums: "soft", seed: 41 }, // Sky Hawk
  balloon: { bpm: 118, root: 60, scale: MAJOR, chords: [0, 4, 5, 3], lead: "square", pad: "triangle", density: 0.6, drums: "shuffle", seed: 53 },
  tower: { bpm: 96, root: 53, scale: MINOR, chords: [0, 5, 6, 4], lead: "triangle", pad: "sawtooth", density: 0.4, drums: "soft", seed: 67 },
  mines: { bpm: 84, root: 48, scale: MINOR, chords: [0, 1, 0, 6], lead: "sine", pad: "sawtooth", density: 0.3, drums: "soft", seed: 71 },
  plinko: { bpm: 124, root: 62, scale: PENTA, chords: [0, 3, 4, 3], lead: "triangle", pad: "sine", density: 0.75, drums: "shuffle", seed: 83 },
  chicken: { bpm: 136, root: 58, scale: MAJOR, chords: [0, 3, 4, 0], lead: "square", pad: "triangle", density: 0.65, drums: "shuffle", seed: 97 },
  limbo: { bpm: 104, root: 51, scale: DORIAN, chords: [0, 4, 3, 6], lead: "sawtooth", pad: "sine", density: 0.5, drums: "drive", seed: 101 },
  keno: { bpm: 116, root: 54, scale: MIXO, chords: [0, 4, 5, 3], lead: "triangle", pad: "sine", density: 0.6, drums: "shuffle", seed: 127 },
  tictactoe: { bpm: 108, root: 56, scale: PENTA, chords: [0, 5, 3, 4], lead: "triangle", pad: "sine", density: 0.5, drums: "soft", seed: 113 },
};

const KEY = "lp-sound";
const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/** A fixed 4-bar melody (16 steps a bar) for a theme, so each game always sounds the same. */
function melody(t: Theme): Array<number | null> {
  const r = rng(t.seed);
  const out: Array<number | null> = [];
  let deg = 4;
  for (let bar = 0; bar < 4; bar++) {
    for (let s = 0; s < 16; s++) {
      const strong = s % 4 === 0;
      if (r() < (strong ? 0.35 + t.density * 0.5 : t.density * 0.45)) {
        deg = Math.max(0, Math.min(11, deg + Math.round((r() - 0.5) * 4)));
        if (strong && r() < 0.5) deg = t.chords[bar]! + [0, 2, 4][Math.floor(r() * 3)]!;
        out.push(deg);
      } else out.push(null);
    }
  }
  return out;
}

class Engine {
  ctx: AudioContext | null = null;
  master!: GainNode;
  musicBus!: GainNode;
  sfxBus!: GainNode;
  noise!: AudioBuffer;
  mode: SoundMode = "all";
  theme: string | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private step = 0;
  private nextAt = 0;
  private mel: Array<number | null> = [];
  private hum: { osc: OscillatorNode; osc2: OscillatorNode; gain: GainNode } | null = null;
  private listeners = new Set<() => void>();

  constructor() {
    if (typeof window === "undefined") return;
    try {
      const m = localStorage.getItem(KEY);
      if (m === "all" || m === "sfx" || m === "off") this.mode = m;
    } catch {}
    const unlock = () => this.ensure();
    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("keydown", unlock);
    document.addEventListener("visibilitychange", () => {
      if (!this.ctx) return;
      if (document.hidden) void this.ctx.suspend();
      else void this.ctx.resume();
    });
  }

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  private ensure() {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      if (!AC) return null;
      const ctx: AudioContext = new AC();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = 0.9;
      const comp = ctx.createDynamicsCompressor();
      this.master.connect(comp).connect(ctx.destination);
      this.musicBus = ctx.createGain();
      this.musicBus.gain.value = this.mode === "all" ? 0.16 : 0;
      this.musicBus.connect(this.master);
      this.sfxBus = ctx.createGain();
      this.sfxBus.gain.value = this.mode === "off" ? 0 : 0.5;
      this.sfxBus.connect(this.master);
      const len = ctx.sampleRate;
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      if (this.theme) this.start();
    }
    if (this.ctx.state === "suspended" && !document.hidden) void this.ctx.resume();
    return this.ctx;
  }

  setMode(m: SoundMode) {
    this.mode = m;
    try {
      localStorage.setItem(KEY, m);
    } catch {}
    if (this.ctx) {
      const t = this.ctx.currentTime;
      this.musicBus.gain.setTargetAtTime(m === "all" ? 0.16 : 0, t, 0.08);
      this.sfxBus.gain.setTargetAtTime(m === "off" ? 0 : 0.5, t, 0.05);
    }
    this.listeners.forEach((f) => f());
  }

  setTheme(key: string | null) {
    if (key === this.theme) return;
    this.theme = key && THEMES[key] ? key : null;
    this.stop();
    if (this.theme && this.ctx) this.start();
  }

  private start() {
    const ctx = this.ctx!;
    this.mel = melody(THEMES[this.theme!]!);
    this.step = 0;
    this.nextAt = ctx.currentTime + 0.1;
    this.timer = setInterval(() => this.schedule(), 50);
  }

  private stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private schedule() {
    const ctx = this.ctx;
    const t = this.theme ? THEMES[this.theme] : null;
    if (!ctx || !t) return;
    const sixteenth = 60 / t.bpm / 4;
    while (this.nextAt < ctx.currentTime + 0.2) {
      this.playStep(t, this.step, this.nextAt, sixteenth);
      this.step = (this.step + 1) % 64;
      this.nextAt += sixteenth;
    }
  }

  private note(freq: number, at: number, dur: number, type: OscillatorType, vol: number, bus: AudioNode, attack = 0.01, cutoff = 0) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    let node: AudioNode = o;
    if (cutoff) {
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = cutoff;
      o.connect(f);
      node = f;
    }
    node.connect(g).connect(bus);
    o.start(at);
    o.stop(at + dur + 0.05);
  }

  private hit(at: number, dur: number, vol: number, freq: number, type: BiquadFilterType, bus: AudioNode) {
    const ctx = this.ctx!;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    s.connect(f).connect(g).connect(bus);
    s.start(at, Math.random() * 0.5);
    s.stop(at + dur + 0.02);
  }

  private kick(at: number, vol: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.setValueAtTime(140, at);
    o.frequency.exponentialRampToValueAtTime(42, at + 0.14);
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.22);
    o.connect(g).connect(this.musicBus);
    o.start(at);
    o.stop(at + 0.25);
  }

  private playStep(t: Theme, step: number, at: number, len: number) {
    const bar = Math.floor(step / 16);
    const s = step % 16;
    const deg = t.chords[bar]!;
    const pitch = (d: number, oct = 0) => {
      const sc = t.scale;
      const o = Math.floor(d / sc.length);
      return t.root + sc[((d % sc.length) + sc.length) % sc.length]! + 12 * (o + oct);
    };
    const bus = this.musicBus;
    // Pad chord at the start of each bar.
    if (s === 0) for (const k of [0, 2, 4]) this.note(hz(pitch(deg + k)), at, len * 16, t.pad, 0.05, bus, 0.25, 1400);
    // Bass on the beat (and the off-beat for driving tunes).
    if (s % 4 === 0 || (t.drums === "drive" && s % 4 === 2)) this.note(hz(pitch(deg, -2)), at, len * 1.8, "triangle", 0.22, bus, 0.005, 900);
    // Melody.
    const m = this.mel[step];
    if (m !== null && m !== undefined) this.note(hz(pitch(m, 1)), at, len * 1.9, t.lead, 0.07, bus, 0.01, 3200);
    // Drums.
    if (t.drums === "none") return;
    if (s === 0 || s === 8 || (t.drums === "drive" && (s === 4 || s === 12))) this.kick(at, t.drums === "soft" ? 0.35 : 0.55);
    if ((s === 4 || s === 12) && t.drums !== "soft") this.hit(at, 0.16, 0.25, 1800, "bandpass", bus);
    const hat = t.drums === "shuffle" ? [0, 3, 4, 7, 8, 11, 12, 15].includes(s) : s % 2 === 0;
    if (hat) this.hit(at, 0.04, s % 4 === 0 ? 0.1 : 0.06, 8000, "highpass", bus);
  }

  /** Engine hum for the flights: pass the multiplier while flying, null to stop. */
  engine(mult: number | null) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    if (mult === null) {
      if (this.hum) {
        const h = this.hum;
        h.gain.gain.setTargetAtTime(0.0001, t, 0.08);
        h.osc.stop(t + 0.4);
        h.osc2.stop(t + 0.4);
        this.hum = null;
      }
      return;
    }
    if (!this.hum) {
      const osc = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const f = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = "sawtooth";
      osc2.type = "square";
      f.type = "lowpass";
      f.frequency.value = 700;
      gain.gain.value = 0.0001;
      gain.gain.setTargetAtTime(0.06, t, 0.2);
      osc.connect(f);
      osc2.connect(f);
      f.connect(gain).connect(this.sfxBus);
      osc.start();
      osc2.start();
      this.hum = { osc, osc2, gain };
    }
    const f = 70 + Math.min(1, Math.log(Math.max(1, mult)) / Math.log(50)) * 140;
    this.hum.osc.frequency.setTargetAtTime(f, t, 0.1);
    this.hum.osc2.frequency.setTargetAtTime(f * 1.503, t, 0.1);
  }

  sfx(name: Sfx, level = 0) {
    const ctx = this.ensure();
    if (!ctx || this.mode === "off") return;
    const at = ctx.currentTime + 0.01;
    const bus = this.sfxBus;
    const arp = (notes: number[], gap: number, type: OscillatorType, vol: number, dur: number) =>
      notes.forEach((n, i) => this.note(hz(n), at + i * gap, dur, type, vol, bus, 0.005));
    switch (name) {
      case "tap":
        this.note(1200, at, 0.05, "sine", 0.12, bus, 0.002);
        break;
      case "bet":
        arp([76, 83], 0.06, "triangle", 0.22, 0.14);
        break;
      case "takeoff": {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = "sawtooth";
        o.frequency.setValueAtTime(120, at);
        o.frequency.exponentialRampToValueAtTime(520, at + 0.7);
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(0.12, at + 0.15);
        g.gain.exponentialRampToValueAtTime(0.0001, at + 0.8);
        const f = ctx.createBiquadFilter();
        f.type = "lowpass";
        f.frequency.value = 1500;
        o.connect(f).connect(g).connect(bus);
        o.start(at);
        o.stop(at + 0.85);
        this.hit(at, 0.7, 0.18, 900, "bandpass", bus);
        break;
      }
      case "cashout":
        arp([72, 76, 79, 84, 88], 0.055, "square", 0.12, 0.2);
        arp([84, 91], 0.2, "triangle", 0.15, 0.5);
        break;
      case "crash":
        this.hit(at, 0.9, 0.6, 500, "lowpass", bus);
        this.note(110, at, 0.6, "sawtooth", 0.2, bus, 0.005, 400);
        this.note(55, at + 0.05, 0.8, "sine", 0.35, bus, 0.005);
        break;
      case "win":
        arp([67, 72, 76, 79, 84], 0.08, "triangle", 0.2, 0.3);
        this.note(hz(88), at + 0.42, 0.7, "square", 0.08, bus, 0.01);
        break;
      case "lose":
        arp([64, 60, 55], 0.14, "triangle", 0.18, 0.3);
        break;
      case "step":
        this.note(hz(72 + Math.min(level, 15)), at, 0.12, "square", 0.1, bus, 0.003);
        this.hit(at, 0.05, 0.12, 3000, "highpass", bus);
        break;
      case "pump":
        this.hit(at, 0.22, 0.3, 700 + level * 80, "bandpass", bus);
        this.note(hz(60 + level), at, 0.18, "sine", 0.12, bus, 0.01);
        break;
      case "pick":
        this.note(hz(79 + (level % 8)), at, 0.18, "sine", 0.18, bus, 0.003);
        this.note(hz(91 + (level % 8)), at + 0.03, 0.15, "sine", 0.08, bus, 0.003);
        break;
      case "drop":
        arp([88, 84, 81, 79, 76, 74, 72], 0.07, "sine", 0.1, 0.09);
        break;
      case "tick":
        this.note(1800, at, 0.03, "square", 0.05, bus, 0.001);
        break;
    }
  }
}

let engine: Engine | null = null;
export const lpSound = (): Engine => (engine ??= new Engine());

/** Plays a game's tune while the component is on screen. */
export function useGameTune(key: string | null) {
  useEffect(() => {
    const e = lpSound();
    e.setTheme(key);
    return () => {
      if (e.theme === key) e.setTheme(null);
      e.engine(null);
    };
  }, [key]);
}

export function useSoundMode(): [SoundMode, (m: SoundMode) => void] {
  const [mode, setMode] = useState<SoundMode>("all");
  useEffect(() => {
    const e = lpSound();
    setMode(e.mode);
    return e.subscribe(() => setMode(e.mode));
  }, []);
  return [mode, (m) => lpSound().setMode(m)];
}
