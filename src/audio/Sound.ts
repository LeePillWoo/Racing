import { recall, remember } from "../core/Settings";

export type Volume = "off" | "low" | "mid" | "high";
export const VOLUMES: { id: Volume; label: string }[] = [
  { id: "off", label: "끔" }, { id: "low", label: "작게" }, { id: "mid", label: "보통" }, { id: "high", label: "크게" },
];
const LEVEL: Record<Volume, number> = { off: 0, low: 0.2, mid: 0.45, high: 0.85 };
const KEY = "apex.volume";
export function loadVolume(): Volume { return recall(KEY, ["off", "low", "mid", "high"], "mid"); }
export function saveVolume(volume: Volume): void { remember(KEY, volume); }

/** What the car is doing this frame, as far as the ears are concerned. */
export interface SoundState {
  /** Revs, 0 to 1 of the redline. */
  revs: number;
  throttle: number;
  speedKmh: number;
  /** How hard the tyres slide, 0 to 1. */
  slide: number;
  boosting: boolean;
  wet: boolean;
  /** From the driver's seat the engine is muffled and closer. */
  inside: boolean;
  /** The nearest rival: revs, and how loud, 0 to 1. */
  rival: { revs: number; near: number };
}

/** Looped noise with a filter and a level of its own. */
interface Hiss { filter: BiquadFilterNode; level: GainNode }
interface Engine { voices: { osc: OscillatorNode; ratio: number }[]; tone: BiquadFilterNode; level: GainNode }

/**
 * Every sound in the game, made here out of oscillators and noise: engine, rain, wind, tyres, boost
 * and knocks. There are no audio files.
 */
export class Sound {
  private readonly master: GainNode;
  private readonly noise: AudioBuffer;
  private readonly engine: Engine;
  private readonly rival: Engine;
  private readonly rain: Hiss;
  private readonly wind: Hiss;
  private readonly tyres: Hiss;
  private readonly skid: Hiss;
  private readonly jet: Hiss;
  private readonly rumble: Hiss;
  private volume: Volume;
  private paused = false;
  private boosting = false;

  constructor(private readonly context: AudioContext | OfflineAudioContext, volume: Volume = loadVolume()) {
    this.volume = volume;
    this.master = context.createGain();
    this.master.gain.value = 0;
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -14; limiter.ratio.value = 6;
    this.master.connect(limiter).connect(context.destination);

    this.noise = context.createBuffer(1, context.sampleRate * 3, context.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

    this.engine = this.buildEngine(0);
    this.rival = this.buildEngine(17);
    this.rain = this.hiss("highpass", 2600, 0.4);
    this.wind = this.hiss("bandpass", 420, 0.5);
    this.tyres = this.hiss("bandpass", 1700, 0.6);
    this.skid = this.hiss("bandpass", 980, 5);
    this.jet = this.hiss("bandpass", 900, 0.9);
    this.rumble = this.hiss("lowpass", 130, 1.2);
    this.setPaused(false);
  }

  private buildEngine(detune: number): Engine {
    const context = this.context, tone = context.createBiquadFilter(), level = context.createGain(), drive = context.createWaveShaper();
    // Soft clipping knits the separate notes into one growl.
    drive.curve = Float32Array.from({ length: 257 }, (_, i) => Math.tanh((i / 128 - 1) * 2.6));
    tone.type = "lowpass"; tone.Q.value = 1.1; level.gain.value = 0;
    const voices = ([["sawtooth", 1, 0.42], ["sawtooth", 0.5, 0.5], ["square", 0.25, 0.22], ["triangle", 1.503, 0.16]] as const).map(([type, ratio, loud], i) => {
      const osc = context.createOscillator(), gain = context.createGain();
      osc.type = type; osc.detune.value = detune + (i % 2 ? 7 : -6); gain.gain.value = loud;
      osc.connect(gain).connect(drive); osc.start();
      return { osc, ratio };
    });
    drive.connect(tone).connect(level).connect(this.master);
    return { voices, tone, level };
  }

  private hiss(type: BiquadFilterType, frequency: number, q: number): Hiss {
    const source = this.context.createBufferSource(), filter = this.context.createBiquadFilter(), level = this.context.createGain();
    source.buffer = this.noise; source.loop = true;
    filter.type = type; filter.frequency.value = frequency; filter.Q.value = q; level.gain.value = 0;
    source.connect(filter).connect(level).connect(this.master);
    // Each starts somewhere else in the loop, or they would all hiss in step.
    source.start(0, Math.random() * 3);
    return { filter, level };
  }

  private glide(param: AudioParam, value: number, seconds = 0.05): void { param.setTargetAtTime(value, this.context.currentTime, seconds); }

  setVolume(volume: Volume): void { this.volume = volume; this.applyLevel(); }
  setPaused(paused: boolean): void { this.paused = paused; this.applyLevel(); }
  private applyLevel(): void {
    const level = this.paused ? 0 : LEVEL[this.volume], context = this.context;
    this.glide(this.master.gain, level, 0.08);
    if (!("close" in context)) return;
    // Silence costs nothing: once the fade is over the whole graph stops running.
    clearTimeout(this.rest);
    if (level) void context.resume(); else this.rest = setTimeout(() => void context.suspend(), 400);
  }
  private rest?: ReturnType<typeof setTimeout>;

  update(s: SoundState): void {
    const pace = Math.min(1.2, s.speedKmh / 190);
    this.rev(this.engine, s.revs, s.throttle, (0.13 + s.throttle * 0.13 + s.revs * 0.06) * (s.inside ? 0.85 : 1), s.inside ? 0.6 : 1);
    this.rev(this.rival, s.rival.revs, 0.7, s.rival.near * s.rival.near * 0.13, 0.7);
    this.glide(this.rain.level.gain, s.wet ? (s.inside ? 0.055 : 0.09) : 0, 0.3);
    this.glide(this.wind.level.gain, pace * pace * 0.16, 0.1);
    this.glide(this.wind.filter.frequency, 260 + pace * 520, 0.1);
    this.glide(this.tyres.level.gain, pace * (s.wet ? 0.16 : 0.05), 0.1);
    // On the wet a slide is a rush of water; on dry tarmac it is the squeal.
    this.glide(this.skid.level.gain, s.slide * (s.wet ? 0.42 : 1.0), 0.04);
    this.skid.filter.Q.value = s.wet ? 1.1 : 7;
    this.glide(this.skid.filter.frequency, (s.wet ? 1500 : 820) + s.slide * 260, 0.06);
    if (s.boosting && !this.boosting) this.ignite();
    this.boosting = s.boosting;
    this.glide(this.jet.level.gain, s.boosting ? 0.55 : 0, s.boosting ? 0.03 : 0.12);
    this.glide(this.jet.filter.frequency, s.boosting ? 1500 : 500, s.boosting ? 0.35 : 0.1);
    this.glide(this.rumble.level.gain, s.boosting ? 1.1 : 0, s.boosting ? 0.03 : 0.15);
  }

  private rev(engine: Engine, revs: number, throttle: number, loud: number, open: number): void {
    // Four firings a turn: a rough idle near 60 Hz, singing at about 500.
    const note = 44 + revs * 440;
    for (const { osc, ratio } of engine.voices) this.glide(osc.frequency, note * ratio, 0.03);
    this.glide(engine.tone.frequency, (260 + revs * 1500 + throttle * 1500) * open, 0.05);
    this.glide(engine.level.gain, loud, 0.05);
  }

  private ignite(): void { this.thump(150, 46, 0.42, 0.28); this.burst(2600, 0.22, 0.24); }

  /** A knock. `force` runs 0 to 1. */
  hit(force: number): void {
    this.thump(120, 38, 0.3 + force * 0.6, 0.2 + force * 0.15);
    this.burst(900 + force * 2600, 0.18 + force * 0.5, 0.10 + force * 0.22);
  }

  private thump(from: number, to: number, loud: number, seconds: number): void {
    const now = this.context.currentTime, osc = this.context.createOscillator(), gain = this.context.createGain();
    osc.frequency.setValueAtTime(from, now); osc.frequency.exponentialRampToValueAtTime(to, now + seconds);
    gain.gain.setValueAtTime(loud, now); gain.gain.exponentialRampToValueAtTime(0.001, now + seconds);
    osc.connect(gain).connect(this.master); osc.start(now); osc.stop(now + seconds);
  }
  private burst(cutoff: number, loud: number, seconds: number): void {
    const now = this.context.currentTime, source = this.context.createBufferSource(), filter = this.context.createBiquadFilter(), gain = this.context.createGain();
    source.buffer = this.noise; filter.type = "lowpass"; filter.frequency.value = cutoff;
    gain.gain.setValueAtTime(loud, now); gain.gain.exponentialRampToValueAtTime(0.001, now + seconds);
    source.connect(filter).connect(gain).connect(this.master); source.start(now, Math.random() * 2, seconds);
  }
}
