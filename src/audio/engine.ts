import { clamp, sat } from '../core/math';
import type { FxKind } from '../show/types';
import { ARENA, type ArenaSound } from './arena';
import { along, reach, valueAt, type Channel, type Curve } from './mix';

/** Plays one recording and always knows exactly which moment is coming out of the speakers. */
export interface Player {
  readonly duration: number;
  readonly playing: boolean;
  /** Seconds from the start of the recording that are audible right now, or at another audio-clock time. */
  position(heard?: number): number;
  /** The audio-clock time at which a moment of the recording will be played, for scheduling sounds on the beat. */
  when(t: number): number;
  /** `rise` fades in over that many seconds; the sound begins at the audio-clock time `at`. */
  play(from?: number, rise?: number, at?: number): void;
  /** Seconds until the sound begins. */
  lead(heard?: number): number;
  /** `heard`: the audio-clock time that reaches the ears now, when several decks have to stop together. */
  pause(heard?: number): void;
  seek(t: number): void;
  /** Follow a path through the recording, as in a DJ mix. `x` is the audio-clock time of its zero. Only for recordings in memory. */
  ride?(path: Curve, sound: Channel, x: number): void;
  /** Fade out and let go of the recording. */
  release(fade: number): void;
  ended: (() => void) | null;
}

const CLICK = 0.012;
/** A piece of the recording on its way to the speakers. */
interface Voice {
  src: AudioBufferSourceNode;
  env: GainNode;
}

/** Whole recording in memory: sample-accurate, so the lights can trust it. */
class BufferPlayer implements Player {
  playing = false;
  ended: (() => void) | null = null;
  readonly duration: number;
  private voices: Voice[] = [];
  /** Where the recording stands, or where it began, and the audio-clock time of that. */
  private at = 0;
  private t0 = 0;
  /** What a DJ is doing with it, if anything. */
  private path: Curve = [];
  private sound: Channel | null = null;
  private x = 0;
  private stood = 0;
  private echo: (() => void) | null = null;
  private readonly bass: BiquadFilterNode;
  private readonly body: BiquadFilterNode;
  private readonly fader: GainNode;
  private readonly bus: GainNode;

  constructor(private readonly e: Engine, private buffer: AudioBuffer | null, level: number) {
    const c = e.ctx;
    const shelf = (f: number) => {
      const q = c.createBiquadFilter();
      q.type = 'lowshelf';
      q.frequency.value = f;
      return q;
    };
    this.bass = shelf(210);
    this.body = shelf(2300);
    this.fader = c.createGain();
    this.bus = c.createGain();
    this.bus.gain.value = level;
    this.bass.connect(this.body).connect(this.fader).connect(this.bus).connect(e.music);
    this.duration = buffer!.duration;
  }

  /** The place that sounds at an audio-clock time, as if the recording had no beginning and no end. */
  private place(t: number) {
    return this.path.length ? along(this.path, t - this.x) : this.at + t - this.t0;
  }
  position(heard = this.e.heard()) {
    return this.playing ? clamp(this.place(heard), this.at, this.duration) : this.at;
  }
  when(t: number) {
    return this.path.length ? this.x + reach(this.path, t) : this.t0 + (t - this.at);
  }
  lead(heard = this.e.heard()) {
    return this.playing ? Math.max(0, this.t0 - heard) : 0;
  }

  play(from?: number, rise = 0, at = this.e.soon()) {
    if (!this.buffer) return;
    this.halt();
    if (from !== undefined) {
      this.path = [];
      this.sound = null;
      this.at = from;
    } else if (this.sound) {
      // Go on in the middle of a mix, everything as much later as the break was long.
      this.x += at - this.stood;
      if (this.path.length) at = Math.max(at, this.x + this.path[0][0]);
    }
    this.begin(at, rise);
  }
  ride(path: Curve, sound: Channel, x: number) {
    this.path = path;
    this.sound = sound;
    this.x = x;
    if (this.playing) this.steer();
    else this.begin(Math.max(this.e.soon(), path.length ? x + path[0][0] : 0), 0);
  }

  /** Start the sound at an audio-clock time. */
  private begin(at: number, rise: number) {
    const t = (this.t0 = this.e.whole(at));
    // On whole samples the browser plays the recording exactly as it is; anywhere between them it gets a little dull.
    this.at = this.e.whole(clamp(this.sound ? this.place(t) : this.at, 0, Math.max(0, this.duration - 0.05)));
    this.voice(t, this.at, rise || (this.at > 0.05 ? CLICK : 0.001));
    this.playing = true;
    this.steer();
  }
  private voice(t: number, from: number, rise: number) {
    const c = this.e.ctx;
    const src = c.createBufferSource();
    const env = c.createGain();
    src.buffer = this.buffer;
    src.connect(env).connect(this.bass);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(1, t + rise);
    const v = { src, env };
    src.onended = () => {
      const i = this.voices.indexOf(v);
      if (i >= 0) this.voices.splice(i, 1);
      if (i < 0 || this.voices.length) return;
      this.playing = false;
      this.at = this.duration;
      this.ended?.();
    };
    src.start(t, from);
    this.voices.push(v);
  }

  /** Hand the speed, the faders and the echo over to the audio clock. */
  private steer() {
    const { path, sound, x } = this;
    const now = this.e.ctx.currentTime;
    const { src, env } = this.voices[0];
    for (const v of this.voices.splice(1)) {
      // An earlier plan to go back to normal is off.
      v.env.disconnect();
      v.src.stop();
      env.gain.cancelScheduledValues(now);
      env.gain.setValueAtTime(1, now);
      src.stop(now + this.duration * 2);
    }
    src.playbackRate.cancelScheduledValues(0);
    for (let i = 0; i < path.length; i++) {
      const [t, s] = path[i];
      const next = path[i + 1];
      if (!next || x + next[0] > now) src.playbackRate.setValueAtTime(next ? (next[1] - s) / (next[0] - t) : 1, Math.max(now, x + t));
    }
    // Back at its own speed, a fresh start on a whole sample gives the full treble back.
    const last = path[path.length - 1];
    const stays = sound && valueAt(sound.level, 1e9) !== 0;
    if (path.length > 2 && stays && x + last[0] > now) {
      const t = this.e.whole(x + last[0] + 0.05);
      const from = this.e.whole(this.place(t));
      if (from < this.duration - 1) {
        this.voice(t, from, 0.01);
        env.gain.setValueAtTime(1, t);
        env.gain.linearRampToValueAtTime(0, t + 0.01);
        src.stop(t + 0.02);
      }
    }
    const turn = (p: AudioParam, curve: Curve | undefined, idle: number) => {
      p.cancelScheduledValues(0);
      p.setValueAtTime(curve?.length ? valueAt(curve, now - x) : idle, now);
      for (const [t, v] of curve ?? []) if (x + t > now) p.linearRampToValueAtTime(v, x + t);
    };
    turn(this.fader.gain, sound?.level, 1);
    turn(this.bass.gain, sound?.bass, 0);
    turn(this.body.gain, sound?.body, 0);
    this.echo?.();
    this.echo = sound?.echo && x > now + sound.echo * 1.1 ? this.e.echoes(this.fader, x, sound.echo) : null;
  }

  private halt(fade = CLICK) {
    const t = this.e.ctx.currentTime;
    for (const { src, env } of this.voices) {
      env.gain.cancelScheduledValues(t);
      env.gain.setValueAtTime(env.gain.value, t);
      env.gain.linearRampToValueAtTime(0, t + fade);
      src.stop(t + fade + 0.01);
    }
    this.voices = [];
  }
  pause(heard = this.e.heard()) {
    if (!this.playing) return;
    this.at = this.position(heard);
    this.stood = heard;
    this.playing = false;
    this.halt(0.05);
  }
  seek(t: number) {
    if (this.playing) return this.play(t);
    this.path = [];
    this.sound = null;
    this.at = clamp(t, 0, this.duration);
  }
  release(fade: number) {
    this.ended = null;
    this.playing = false;
    this.halt(Math.max(CLICK, fade));
    this.buffer = null;
    const nodes = [this.bus, this.fader];
    setTimeout(() => nodes.forEach((n) => n.disconnect()), fade * 1000 + 200);
  }
}

/** Streams the recording: for DJ sets and albums too long to hold in memory. */
class StreamPlayer implements Player {
  ended: (() => void) | null = null;
  private readonly el = new Audio();
  private readonly url: string;
  private readonly bus: GainNode;
  constructor(private readonly e: Engine, blob: Blob, level: number) {
    this.url = URL.createObjectURL(blob);
    this.el.src = this.url;
    this.el.preload = 'auto';
    this.bus = e.ctx.createGain();
    this.bus.gain.value = level;
    e.ctx.createMediaElementSource(this.el).connect(this.bus).connect(e.music);
    this.el.onended = () => this.ended?.();
  }
  get duration() {
    return Number.isFinite(this.el.duration) ? this.el.duration : 0;
  }
  get playing() {
    return !this.el.paused && !this.el.ended;
  }
  position() {
    return Math.max(0, this.el.currentTime - (this.playing ? this.e.latency : 0));
  }
  when(t: number) {
    return this.e.ctx.currentTime + (t - this.el.currentTime);
  }
  lead() {
    return 0;
  }
  play(from?: number) {
    if (from !== undefined && Math.abs(from - this.el.currentTime) > 0.05) this.el.currentTime = from;
    this.el.play().catch(() => {});
  }
  pause() {
    this.el.pause();
  }
  seek(t: number) {
    this.el.currentTime = clamp(t, 0, this.duration || t);
  }
  release(fade: number) {
    this.ended = null;
    const t = this.e.ctx.currentTime;
    this.bus.gain.setValueAtTime(this.bus.gain.value, t);
    this.bus.gain.linearRampToValueAtTime(0, t + fade);
    setTimeout(() => {
      this.el.pause();
      this.el.removeAttribute('src');
      this.el.load();
      URL.revokeObjectURL(this.url);
      this.bus.disconnect();
    }, fade * 1000 + 100);
  }
}

/** How long a recording may be before it is streamed instead of learned in full. */
export const LEARN_LIMIT = 15 * 60;

export type Room = 'club' | 'hall' | 'field' | 'arena' | 'stadium';
/**
 * What each place sounds like: length of the echo in seconds, time before it starts, how fast it dies,
 * how much of it there is, how dark it is, a slap off a far wall (time, strength), and how big a crowd is.
 */
const ROOMS: Record<Room, { len: number; wait: number; tau: number; wet: number; dark: number; slap: [number, number]; crowd: number }> = {
  club: { len: 0.7, wait: 0.006, tau: 0.13, wet: 0.7, dark: 0.45, slap: [0.024, 0.5], crowd: 0.35 },
  hall: { len: 1.9, wait: 0.02, tau: 0.36, wet: 0.95, dark: 0.3, slap: [0.09, 0.3], crowd: 0.6 },
  field: { len: 0.9, wait: 0.06, tau: 0.14, wet: 0.55, dark: 0.16, slap: [0.21, 0.4], crowd: 0.85 },
  arena: { len: 2.9, wait: 0.034, tau: 0.55, wet: 1.05, dark: 0.2, slap: [0.17, 0.35], crowd: 0.92 },
  stadium: { len: 2.6, wait: 0.045, tau: 0.42, wet: 1, dark: 0.12, slap: [0.31, 0.39], crowd: 1 },
};

/** The sound system: the song, the room it plays in, the crowd and the pyro. */
export class Engine {
  readonly ctx: AudioContext;
  /** Every deck plays into this. */
  readonly music: GainNode;
  /** The live ear listens here. */
  readonly tap: AnalyserNode;
  /** Smoothed delay between the audio clock and the listener's ears. */
  latency = 0;
  /** 0..1 each. */
  private vol = 0.9;
  private mute = false;
  private crowdVol = 0.6;
  private fxVol = 0.6;
  private echo = 0.35;

  private readonly master: GainNode;
  private readonly air: BiquadFilterNode;
  private readonly dry: GainNode;
  private readonly wet: GainNode;
  private readonly people: GainNode;
  private readonly pyro: GainNode;
  private readonly end: AudioNode;
  private arena: AudioBuffer | null = null;
  private hiss: AudioBuffer | null = null;
  private murmur: GainNode | null = null;
  private roar: GainNode | null = null;
  private listener: [number, number, number] = [0, 8, 20];
  private busy = 0;
  private readonly room: ConvolverNode;
  private readonly rooms = new Map<Room, AudioBuffer>();
  private kind: Room = 'stadium';
  private stage: readonly [number, number, number] = [0, 8, -40];
  private sky: readonly [number, number, number] = [0, 105, -150];

  constructor() {
    const c = (this.ctx = new AudioContext({ latencyHint: 'interactive' }));
    const gain = (v: number) => {
      const g = c.createGain();
      g.gain.value = v;
      return g;
    };
    this.music = gain(1);
    this.tap = c.createAnalyser();
    this.tap.fftSize = 16384;
    this.tap.smoothingTimeConstant = 0;
    this.air = c.createBiquadFilter();
    this.air.type = 'lowpass';
    this.air.frequency.value = 20000;
    this.air.Q.value = 0.4;
    this.dry = gain(1);
    this.wet = gain(0);
    this.people = gain(0);
    this.pyro = gain(0);
    this.master = gain(0);
    const room = (this.room = c.createConvolver());
    room.normalize = true;
    this.rooms.set(this.kind, (room.buffer = this.makeRoom(this.kind)));
    // Keep the bass out of the echo, or the low end turns to mud.
    const low = c.createBiquadFilter();
    low.type = 'highpass';
    low.frequency.value = 180;
    const limit = c.createDynamicsCompressor();
    limit.threshold.value = -2.5;
    limit.knee.value = 2;
    limit.ratio.value = 20;
    limit.attack.value = 0.002;
    limit.release.value = 0.12;
    // The browser adds make-up gain of its own; take it back out.
    const trim = gain(0.84);

    this.music.connect(this.tap);
    this.music.connect(this.air);
    this.air.connect(this.dry).connect(limit);
    this.air.connect(low).connect(room).connect(this.wet).connect(limit);
    this.people.connect(limit);
    this.pyro.connect(limit);
    limit.connect(trim).connect(this.master).connect(c.destination);
    this.end = trim;
    this.apply();
  }

  /** The echo of a place, made of dark noise and a slap off the far wall. */
  private makeRoom(kind: Room) {
    const c = this.ctx;
    const R = ROOMS[kind];
    const n = Math.round(c.sampleRate * R.len);
    const b = c.createBuffer(2, n, c.sampleRate);
    const width = kind === 'club' ? 0.006 : 0.05;
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / c.sampleRate;
        const on = t < R.wait ? 0 : 1;
        const e = Math.exp(-t / R.tau) * 0.9 + R.slap[1] * 0.9 * Math.exp(-(((t - R.slap[0]) / width) ** 2));
        const k = R.dark + 0.4 * Math.exp(-t / 0.35);
        lp += ((Math.random() * 2 - 1) * e * on - lp) * k;
        d[i] = lp;
      }
    }
    return b;
  }
  /** Move the sound system to another venue. */
  setRoom(kind: Room, stage: readonly [number, number, number], sky: readonly [number, number, number]) {
    this.stage = stage;
    this.sky = sky;
    if (kind === this.kind && this.room.buffer) return;
    this.kind = kind;
    let b = this.rooms.get(kind);
    if (!b) this.rooms.set(kind, (b = this.makeRoom(kind)));
    this.room.buffer = b;
    this.apply();
  }

  /** Must be called from a click or key press the first time. */
  async wake() {
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    try {
      // Without this an iPhone on silent plays nothing.
      if (nav.audioSession) nav.audioSession.type = 'playback';
    } catch {
      // Not every browser lets a page choose.
    }
    if (this.ctx.state !== 'running') await this.ctx.resume();
    this.apply();
  }
  get awake() {
    return this.ctx.state === 'running';
  }

  /** The audio-clock time reaching the listener's ears now. */
  heard() {
    return this.ctx.currentTime - this.latency;
  }
  /** The next audio-clock time at which a sound can safely begin, or so many seconds later. */
  soon(wait = 0) {
    return this.ctx.currentTime + 0.025 + wait;
  }
  /** The nearest moment that falls on a whole sample. */
  whole(t: number) {
    return Math.round(t * this.ctx.sampleRate) / this.ctx.sampleRate;
  }

  /** Once per frame. */
  tick(dt: number) {
    const raw = this.ctx.outputLatency || this.ctx.baseLatency || 0;
    this.latency += (clamp(raw, 0, 0.5) - this.latency) * (this.latency ? 1 - Math.exp(-dt * 1.5) : 1);
    this.busy = Math.max(0, this.busy - dt * 5);
  }

  async decode(data: Blob) {
    return this.ctx.decodeAudioData(await data.arrayBuffer());
  }
  deck(buffer: AudioBuffer, level: number): Player {
    return new BufferPlayer(this, buffer, level);
  }
  stream(blob: Blob, level: number): Player {
    return new StreamPlayer(this, blob, level);
  }

  // ------------------------------------------------------------------ a DJ's tricks
  /** What a channel plays in the last moment before `x` goes round and round and dies away. Returns a way to stop it. */
  echoes(from: AudioNode, x: number, beat: number) {
    const c = this.ctx;
    const send = c.createGain();
    const line = c.createDelay(2);
    const back = c.createGain();
    const thin = c.createBiquadFilter();
    thin.type = 'highpass';
    thin.frequency.value = 420;
    line.delayTime.value = beat * 0.75;
    back.gain.value = 0.58;
    send.gain.value = 0;
    send.gain.setValueAtTime(0, x - beat * 1.02);
    send.gain.linearRampToValueAtTime(0.75, x - beat * 0.9);
    send.gain.setValueAtTime(0.75, x);
    send.gain.linearRampToValueAtTime(0, x + 0.02);
    from.connect(send).connect(line).connect(thin).connect(this.music);
    thin.connect(back).connect(line);
    const off = () => {
      clearTimeout(timer);
      thin.disconnect();
      send.disconnect();
      line.disconnect();
    };
    const timer = setTimeout(off, (x - c.currentTime + beat * 9) * 1000);
    return off;
  }
  /** Rushing air that climbs from one moment to another. Returns a way to stop it. */
  riser(t0: number, t1: number, level = 0.13) {
    const c = this.ctx;
    const n = c.sampleRate;
    if (!this.hiss) {
      this.hiss = c.createBuffer(2, n * 2, n);
      for (let ch = 0; ch < 2; ch++) {
        const d = this.hiss.getChannelData(ch);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
    }
    const s = c.createBufferSource();
    s.buffer = this.hiss;
    s.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.1;
    f.frequency.setValueAtTime(350, t0);
    f.frequency.exponentialRampToValueAtTime(7500, t1);
    const g = c.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(level * 0.35, t0 + (t1 - t0) * 0.5);
    g.gain.linearRampToValueAtTime(level, t1 - 0.03);
    g.gain.linearRampToValueAtTime(0, t1 + 0.02);
    s.connect(f).connect(g).connect(this.music);
    s.start(t0);
    s.stop(t1 + 0.05);
    return () => g.disconnect();
  }

  // ------------------------------------------------------------------ levels
  private glide(p: AudioParam, v: number, tau = 0.06) {
    p.setTargetAtTime(v, this.ctx.currentTime, tau);
  }
  private apply() {
    const curve = (v: number) => v * v;
    this.glide(this.master.gain, this.mute ? 0 : curve(this.vol) * 1.15);
    this.glide(this.people.gain, curve(this.crowdVol) * 1.3);
    this.glide(this.pyro.gain, curve(this.fxVol) * 1.1);
    this.glide(this.wet.gain, this.echo * 0.9 * ROOMS[this.kind].wet);
  }
  set volume(v: number) {
    this.vol = sat(v);
    this.apply();
  }
  get volume() {
    return this.vol;
  }
  set muted(v: boolean) {
    this.mute = v;
    this.apply();
  }
  get muted() {
    return this.mute;
  }
  setMix(crowd: number, fx: number, echo: number) {
    this.crowdVol = sat(crowd);
    this.fxVol = sat(fx);
    this.echo = sat(echo);
    this.apply();
  }

  /**
   * Where the listener is. `follow` makes far-away cameras sound far away: the highs go first,
   * then the level, and the echo takes over.
   */
  place(x: number, y: number, z: number, follow: boolean) {
    this.listener = [x, y, z];
    const d = Math.hypot(x - this.stage[0], y - this.stage[1], z - this.stage[2]);
    const far = follow ? sat((d - 95) / 210) : 0;
    this.glide(this.air.frequency, 20000 * (1 - far) ** 2.2 + 900, 0.25);
    this.glide(this.dry.gain, 1 - 0.55 * far, 0.25);
    this.glide(this.wet.gain, this.echo * 0.9 * ROOMS[this.kind].wet + far * 0.5, 0.25);
  }

  // ------------------------------------------------------------------ crowd and pyro
  async loadArena(url: string) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${r.status}`);
    this.arena = await this.ctx.decodeAudioData(await r.arrayBuffer());
    this.murmur = this.loop('murmur');
    this.roar = this.loop('roar');
  }

  /** The file carries one extra second after each loop, which is folded over the start so the seam cannot be heard. */
  private loop(name: 'murmur' | 'roar') {
    const c = this.ctx;
    const a = this.arena!;
    const [at, len] = ARENA[name];
    const sr = a.sampleRate;
    const n = Math.round(len * sr);
    const f = Math.round(0.9 * sr);
    const i0 = Math.round(at * sr) + Math.round(0.05 * sr);
    const b = c.createBuffer(a.numberOfChannels, n, sr);
    for (let ch = 0; ch < a.numberOfChannels; ch++) {
      const s = a.getChannelData(ch);
      const d = b.getChannelData(ch);
      for (let i = 0; i < n; i++) d[i] = s[i0 + i];
      for (let i = 0; i < f; i++) {
        const k = i / f;
        d[i] = d[i] * Math.sqrt(k) + (s[i0 + n + i] ?? 0) * Math.sqrt(1 - k);
      }
    }
    const src = c.createBufferSource();
    src.buffer = b;
    src.loop = true;
    const g = c.createGain();
    g.gain.value = 0;
    src.connect(g).connect(this.people);
    src.start();
    return g;
  }

  /** How loud the audience is, 0..1: chatting, and roaring. */
  crowd(murmur: number, roar: number) {
    if (!this.murmur || !this.roar) return;
    const n = ROOMS[this.kind].crowd;
    this.glide(this.murmur.gain, murmur * 0.5 * this.guests * (0.55 + 0.45 * n), 0.5);
    this.glide(this.roar.gain, roar * 0.62 * this.guests * (0.4 + 0.6 * n), 0.35);
  }

  /** One of the recorded sounds, once. `at` is audio-clock time. */
  play(name: ArenaSound, level = 1, at = 0, rate = 1, bus: 'people' | 'pyro' = 'pyro', pan = 0) {
    if (!this.arena || !this.awake) return;
    const c = this.ctx;
    const [from, len] = ARENA[name];
    const s = c.createBufferSource();
    s.buffer = this.arena;
    s.playbackRate.value = rate;
    const g = c.createGain();
    g.gain.value = level;
    let node: AudioNode = s.connect(g);
    if (pan && c.createStereoPanner) {
      const p = c.createStereoPanner();
      p.pan.value = clamp(pan, -1, 1);
      node = node.connect(p);
    }
    node.connect(bus === 'people' ? this.people : this.pyro);
    s.start(Math.max(c.currentTime, at), from, len);
  }
  /** How full the place is, 0..1: nobody cheers in an empty room. */
  guests = 1;
  cheer(size: number) {
    if (this.guests <= 0) return;
    // A few hundred people sound brighter and closer than fifty thousand.
    const n = ROOMS[this.kind].crowd * (0.4 + 0.6 * this.guests);
    const q = size * (0.45 + 0.55 * n);
    const pick: ArenaSound = q > 0.75 ? 'cheer1' : q > 0.4 ? 'cheer2' : 'cheer3';
    this.play(pick, 0.4 + 0.6 * q, 0, 1.1 - 0.16 * n + Math.random() * 0.1, 'people');
  }

  /** Sound for an effect that has just been fired. Sound is slow: far-off shells are seen before they are heard. */
  effect(kind: FxKind, power: number) {
    // When a dozen things go off together, one loud bang beats twelve.
    const crowded = 1 / (1 + this.busy * 0.7);
    this.busy += 1;
    const from = (p: readonly number[]) => {
      const d = Math.hypot(this.listener[0] - p[0], this.listener[1] - p[1], this.listener[2] - p[2]);
      return { late: d / 343, near: crowded * clamp(1.25 / (1 + d / 85), 0.16, 1.1) };
    };
    const s = from(this.stage);
    const now = this.ctx.currentTime;
    const at = now + s.late;
    const v = s.near * (0.55 + 0.45 * power);
    const r = () => 0.93 + Math.random() * 0.14;
    switch (kind) {
      case 'flame': return this.play('flame', v * 0.75, at, r());
      case 'fireball': return this.play('fireball', v, at, r());
      case 'co2': return this.play('co2', v * 0.6, at, r());
      case 'spark': return this.play('spark', v * 0.4, at, r());
      case 'waterfall':
        this.play('spark', v * 0.5, at, 0.8);
        return this.play('spark', v * 0.4, at + 1.9, 0.86);
      case 'confetti':
      case 'streamer': return this.play('confetti', v * 0.8, at, r());
      case 'comet': return this.play('comet', v * 0.6, at, r());
      case 'firework': {
        const k = from(this.sky);
        this.play('lift', v * 0.4, at, r());
        for (let i = 0; i < 3; i++) this.play('boom', k.near * (i ? 0.7 : 1.15), now + 1.5 + k.late + i * (0.09 + Math.random() * 0.16), 0.8 + Math.random() * 0.4, 'pyro', Math.random() * 1.4 - 0.7);
        if (Math.random() < 0.7) this.play('crackle', k.near * 0.55, now + 2.1 + k.late, r());
        return;
      }
    }
  }

  /** Everything the listener hears, for recording the show. */
  capture() {
    const d = this.ctx.createMediaStreamDestination();
    this.end.connect(d);
    return { stream: d.stream, stop: () => this.end.disconnect(d) };
  }
}
