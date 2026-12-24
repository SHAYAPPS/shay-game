import * as THREE from 'three';
import { Engine, LEARN_LIMIT, type Player } from '../audio/engine';
import { canStudyAhead, learn, study } from '../audio/learn';
import { LiveEar } from '../audio/live';
import { read } from '../audio/sheet';
import type { SongMap } from '../audio/analysis/types';
import { Director, type CamMode } from '../camera/Director';
import { clamp, Rng } from '../core/math';
import { FIRST_LIST, Library, type Playlist, type Track } from '../library/library';
import { designShow } from '../show/designer';
import { LiveShow } from '../show/live';
import { PALETTES } from '../show/palettes';
import type { Overrides, Touch } from '../show/runner';
import { quietSignals, SongReader, type Signals } from '../show/signals';
import type { FxKind, ShowNotes, ShowPlan } from '../show/types';
import type { Site } from '../venue/site';
import { World } from '../World';
import { Audience } from './audience';
import { Quality } from './quality';
import { DEFAULTS, type Settings } from './settings';

export type Phase = 'idle' | 'loading' | 'playing' | 'paused' | 'between';
export type Source = 'songs' | 'mic' | 'tab';

/** A song that is ready to go on stage. */
export interface Ready {
  track: Track;
  buffer: AudioBuffer | null;
  /** Kept instead of the buffer for very long recordings. */
  blob: Blob | null;
  map: SongMap | null;
  plan: ShowPlan | null;
  /** Wishes for the show that came with the song. */
  notes: ShowNotes | null;
  art: THREE.Texture | null;
}
/** Somebody plays this song by hand, instead of the show running by itself. */
export interface Solo {
  /** What the hands do; `null` lets the show run by itself. */
  touch: Touch | null;
  /** Stop the song here, on a big moment, instead of at its real end. */
  end?: number | null;
  /** Before every frame, with the moment of the song people hear. */
  frame(sig: Signals, dt: number): void;
  /** The song is over. */
  done(): void;
}
export interface Learning {
  track: Track;
  /** 0..1 */
  p: number;
  step: string;
}

/** The last moment of a song anybody can hear. */
function lastSound(m: SongMap): number {
  let i = m.loud.length - 1;
  while (i > 0 && m.loud[i] < 7) i--;
  return Math.min(m.duration, i / m.fps + 0.35);
}
/** Play every song about equally loud. */
const evenOut = (m: SongMap) => clamp(10 ** ((-11 - m.level) / 20), 0.45, 1.8);
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Runs the evening: learns songs, plays them, moves on to the next, and keeps lights, cameras and crowd in step. */
export class Show {
  readonly engine = new Engine();
  readonly world: World;
  readonly director = new Director();
  readonly library = new Library();
  readonly quality: Quality;
  readonly audience: Audience;
  readonly over: Overrides = { strobe: false, blind: false, black: false, white: false, laser: false, palette: null, safe: false, play: null };
  settings: Settings = { ...DEFAULTS };

  phase: Phase = 'idle';
  source: Source = 'songs';
  track: Track | null = null;
  map: SongMap | null = null;
  plan: ShowPlan | null = null;
  learning: Learning | null = null;
  /** The list the current song is playing from. */
  listId = FIRST_LIST;
  /** The latest frame's view of the music, for the interface. */
  sig: Signals = quietSignals();
  ear: LiveEar | null = null;
  /** The song that follows, if there is one. */
  upNext: Track | null = null;
  /** New songs being learned in the background: how many are left. */
  studying = 0;
  /** Set while a song is played by hand. */
  solo: Solo | null = null;
  /** `performance.now()` at the moment `sig` describes. */
  heardAt = 0;
  /** Seconds until the song that is about to start can be heard. */
  lead = 0;
  /** What the person put on the main screen. */
  wall: { name: string; stop: () => void } | null = null;

  /** Something the interface shows has changed. */
  onChange: () => void = () => {};
  onTrouble: (message: string) => void = () => {};

  private order: string[] = [];
  private at = 0;
  private deck: Player | null = null;
  private reader: SongReader | null = null;
  private busk: LiveShow | null = null;
  private input: { stop: () => void } | null = null;
  private readonly ready = new Map<string, Promise<Ready>>();
  private readonly steps = new Map<string, Learning>();
  private readonly homework: string[] = [];
  private homeworkRuns = false;
  private turn = 0;
  private clock = 0;
  private end = 0;
  private fails = 0;
  private saveSoon = 0;
  private started = false;
  /** The last song of the list has just been played. */
  ended = false;
  private readonly still = quietSignals();

  constructor(canvas: HTMLCanvasElement) {
    this.world = new World(canvas);
    this.quality = new Quality(this.world);
    this.audience = new Audience(this.engine);
    this.world.fx.sound = (kind, power) => this.engine.effect(kind, power);
    this.library.onChange(() => {
      this.follow();
      this.onChange();
    });
  }

  async open() {
    await this.library.open();
    const kept = await this.library.store.get<Partial<Settings>>('prefs', 'settings');
    if (kept) this.settings = { ...DEFAULTS, ...kept };
    if (!this.library.list(this.settings.list)) this.settings.list = FIRST_LIST;
    this.listId = this.settings.list;
    for (const k of Object.keys(this.settings) as (keyof Settings)[]) this.apply(k);
    const list = this.library.list(this.listId)!;
    this.track = this.library.tracks.get(list.tracks.includes(this.settings.track) ? this.settings.track : list.tracks[0]) ?? null;
    this.line(this.track?.id);
    this.onChange();
  }

  // ------------------------------------------------------------------ settings
  set<K extends keyof Settings>(k: K, v: Settings[K]) {
    if (this.settings[k] === v) return;
    this.settings[k] = v;
    this.apply(k);
    this.keep();
    this.onChange();
  }
  private keep() {
    clearTimeout(this.saveSoon);
    this.saveSoon = window.setTimeout(() => void this.library.store.put('prefs', 'settings', { ...this.settings }), 400);
  }
  private apply(k: keyof Settings) {
    const s = this.settings;
    const { world: w, engine: e } = this;
    switch (k) {
      case 'volume': e.volume = s.volume; break;
      case 'muted': e.muted = s.muted; break;
      case 'pyro': w.fx.pyro = s.pyro; break;
      case 'safe': this.over.safe = s.safe; break;
      case 'calm': this.director.calm = s.calm; break;
      case 'haze': w.haze = s.haze; break;
      case 'colours': this.over.palette = PALETTES.find((p) => p.name === s.colours) ?? null; break;
      case 'crowd':
      case 'effects':
      case 'echo': e.setMix(s.crowd, s.effects, s.echo); break;
      case 'name': w.screens.setBrand(s.name || 'Headliner'); break;
      case 'quality': this.quality.set(s.quality); break;
      case 'camera': this.director.setMode(s.camera, w.cam); break;
      case 'shuffle': this.line(this.track?.id); break;
      case 'repeat': this.look(); break;
    }
  }
  /** Back to what the person chose for the show that runs by itself. */
  restore() {
    for (const k of ['colours', 'name'] as const) this.apply(k);
    this.director.setMode(this.settings.camera, this.world.cam);
  }
  setCamera(m: CamMode) {
    if (m === this.settings.camera) this.director.setMode(m, this.world.cam);
    else this.set('camera', m);
  }

  // ------------------------------------------------------------------ the running order
  private line(first?: string) {
    const list = this.library.list(this.listId);
    const ids = [...(list?.tracks ?? [])];
    if (this.settings.shuffle) {
      const r = new Rng(Math.floor(Math.random() * 1e9));
      for (let i = ids.length - 1; i > 0; i--) {
        const j = r.int(0, i);
        [ids[i], ids[j]] = [ids[j], ids[i]];
      }
      const k = first ? ids.indexOf(first) : -1;
      if (k > 0) [ids[0], ids[k]] = [ids[k], ids[0]];
    }
    this.order = ids;
    this.at = Math.max(0, first ? ids.indexOf(first) : 0);
    this.look();
  }
  /** The playlist was edited while it was playing. */
  private follow() {
    const list = this.library.list(this.listId);
    if (!list) {
      this.listId = FIRST_LIST;
      this.line(this.track?.id);
      return;
    }
    const now = this.order[this.at];
    if (this.settings.shuffle) {
      const had = new Set(this.order);
      this.order = [...this.order.filter((id) => list.tracks.includes(id)), ...list.tracks.filter((id) => !had.has(id))];
    } else this.order = [...list.tracks];
    const i = this.order.indexOf(now);
    this.at = i >= 0 ? i : Math.min(this.at, Math.max(0, this.order.length - 1));
    this.look();
  }
  private peek(step: number): Track | null {
    const n = this.order.length;
    if (!n) return null;
    let i = this.at + step;
    if (i < 0 || i >= n) {
      if (this.settings.repeat === 'off' && step > 0) return null;
      i = ((i % n) + n) % n;
    }
    return this.library.tracks.get(this.order[i]) ?? null;
  }
  private look() {
    this.upNext = this.settings.repeat === 'one' ? this.track : this.peek(1);
  }

  // ------------------------------------------------------------------ getting a song ready
  /** Fetch, decode, learn and design, once per song. */
  prepare(t: Track): Promise<Ready> {
    let p = this.ready.get(t.id);
    if (!p) {
      p = this.make(t);
      this.ready.set(t.id, p);
      p.catch(() => this.ready.delete(t.id));
    }
    return p;
  }
  private async make(t: Track): Promise<Ready> {
    const say = (p: number, step: string) => {
      const l = { track: t, p, step };
      this.steps.set(t.id, l);
      if (this.learning?.track.id === t.id) {
        this.learning = l;
        this.onChange();
      }
    };
    say(0.01, 'Listening');
    const [blob, sheet, art] = await Promise.all([this.library.audio(t, (s) => say(0.01 + s * 0.1, 'Listening')), this.library.sheet(t), this.artOf(t)]);
    const notes = sheet?.show ?? null;
    if (t.duration > LEARN_LIMIT || blob.size > 260e6) return { track: t, buffer: null, blob, map: null, plan: null, notes, art };
    const buffer = await this.engine.decode(blob);
    if (buffer.duration > LEARN_LIMIT) return { track: t, buffer: null, blob, map: null, plan: null, notes, art };
    let map = sheet && read(sheet, { left: buffer.getChannelData(0), right: buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null, sampleRate: buffer.sampleRate });
    if (map) {
      if (t.learned?.version !== map.version) await this.library.know(t, map);
    } else {
      map = await this.library.map(t);
      if (!map) {
        map = await learn(buffer, (p, step) => say(0.12 + p * 0.83, step));
        await this.library.keepMap(t, map);
      }
    }
    say(0.97, 'Designing the show');
    const plan = designShow(map, { seed: t.seed, art: t.colours ?? null, notes });
    return { track: t, buffer, blob: null, map, plan, notes, art };
  }
  /** The cover, for the big screens. */
  private async artOf(t: Track): Promise<THREE.Texture | null> {
    try {
      const pic = await this.library.picture(t);
      if (!pic) return null;
      const url = URL.createObjectURL(pic);
      const art = await new THREE.TextureLoader().loadAsync(url).finally(() => URL.revokeObjectURL(url));
      art.colorSpace = THREE.SRGBColorSpace;
      return art;
    } catch {
      // The show goes on without the cover.
      return null;
    }
  }

  /** Move everything to another venue, with a share of its places taken. */
  visit(site: Site, share = 1) {
    this.world.enter(site);
    const { room, stage, sky } = site.sound;
    this.engine.setRoom(room, stage, sky);
    this.admit(share);
  }
  /** @param quick while people are still coming in */
  admit(share: number, quick = false) {
    this.world.crowd.admit(share, quick);
    this.engine.guests = share > 0 ? Math.max(0.15, Math.sqrt(share)) : 0;
  }

  /** Recordings take a lot of memory: let go of all but these. */
  keepOnly(ids: string[]) {
    for (const id of [...this.ready.keys()]) if (!ids.includes(id)) this.ready.delete(id);
  }

  /** Learn newly added songs one by one while the show goes on, so each is ready when its turn comes. */
  studyAhead(tracks: Track[]) {
    if (this.quality.software || (navigator.hardwareConcurrency || 2) < 4) return;
    for (const t of tracks) if (!t.learned && !this.homework.includes(t.id)) this.homework.push(t.id);
    void this.doHomework();
  }
  private async doHomework() {
    if (this.homeworkRuns || !this.homework.length || !canStudyAhead()) return;
    this.homeworkRuns = true;
    while (this.homework.length) {
      this.studying = this.homework.length;
      this.onChange();
      const t = this.library.tracks.get(this.homework.shift()!);
      if (!t || t.learned || t.sheet || this.ready.has(t.id) || t.duration > LEARN_LIMIT) continue;
      try {
        const b = await this.engine.decode(await this.library.audio(t));
        if (b.duration < LEARN_LIMIT) await this.library.keepMap(t, await learn(b, () => {}, true));
      } catch {
        // If the song really cannot be opened, that is said when it is played.
      }
      await wait(400);
    }
    this.studying = 0;
    this.homeworkRuns = false;
    this.onChange();
  }

  /** Put a picture or a video on the main screen for the whole show, or take it down again. */
  async setWall(file: File | null) {
    this.wall?.stop();
    this.wall = null;
    const s = this.world.screens;
    s.setMedia(null, 1, 1, true);
    if (file) {
      const url = URL.createObjectURL(file);
      if (file.type.startsWith('video/')) {
        const v = document.createElement('video');
        v.src = url;
        v.muted = v.loop = v.playsInline = true;
        await v.play();
        const tex = new THREE.VideoTexture(v);
        tex.colorSpace = THREE.NoColorSpace;
        s.setMedia(tex, v.videoWidth, v.videoHeight, true);
        this.wall = { name: file.name, stop: () => (v.pause(), v.removeAttribute('src'), tex.dispose(), URL.revokeObjectURL(url)) };
      } else {
        const pic = await createImageBitmap(file, { imageOrientation: 'flipY' }).finally(() => URL.revokeObjectURL(url));
        const tex = new THREE.Texture(pic);
        tex.flipY = false;
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.needsUpdate = true;
        s.setMedia(tex, pic.width, pic.height, true);
        this.wall = { name: file.name, stop: () => (tex.dispose(), pic.close()) };
      }
    }
    this.onChange();
  }

  /** Learn the first song before anyone presses play, so the show can start at once. */
  warmUp() {
    if (this.track) this.prepare(this.track).catch(() => {});
  }

  // ------------------------------------------------------------------ transport
  /** Put a song on stage. */
  async play(id: string, listId = this.listId) {
    const t = this.library.tracks.get(id);
    if (!t) return;
    this.listId = listId;
    this.set('list', listId);
    this.line(id);
    this.fails = 0;
    await this.begin(t, 0.35);
  }

  private async begin(t: Track, fade: number, gap = 0) {
    const turn = ++this.turn;
    await this.engine.wake();
    this.hush();
    const { runner, fx, screens, renderer } = this.world;
    const from = performance.now();
    if (gap) this.phase = 'between';
    else {
      this.retire(fade);
      this.phase = 'loading';
    }
    this.track = t;
    this.map = null;
    this.plan = null;
    this.look();
    this.learning = this.steps.get(t.id) ?? { track: t, p: 0, step: 'Listening' };
    screens.setSong(t.title, t.artist, null);
    runner.setPlan(null);
    fx.setPlan(null);
    this.onChange();

    let r: Ready;
    try {
      r = await this.prepare(t);
      if (turn !== this.turn) return;
      screens.setSong(t.title, t.artist, r.art);
      await Promise.race([screens.prepare(renderer, r.plan), wait(1200)]);
    } catch (e) {
      if (turn !== this.turn) return;
      this.learning = null;
      this.trouble(t, e as Error);
      return;
    }
    const left = gap * 1000 - (performance.now() - from);
    if (left > 0) await wait(left);
    if (turn !== this.turn) return;
    this.go(r, turn, 0);
  }

  // ------------------------------------------------------------------ playing by hand
  /** Where a song has got to while it is being learned. */
  progress(id: string): Learning | null {
    return this.steps.get(id) ?? null;
  }
  /** Play one song by hand. The playlist waits until `leave`. */
  async perform(r: Ready, solo: Solo, wait = 0) {
    const turn = ++this.turn;
    await this.engine.wake();
    if (turn !== this.turn) return;
    this.hush();
    this.retire(0.2);
    this.solo = solo;
    this.over.play = solo.touch;
    this.world.fx.auto = !solo.touch;
    this.go(r, turn, 0, wait);
  }
  /** Take the hands off the desk; the song stops, if it is still running. */
  leave(fade = 0.5) {
    this.turn++;
    this.retire(fade);
    this.solo = null;
    this.over.play = null;
    this.world.fx.auto = true;
    this.audience.hype = null;
    this.phase = 'idle';
    this.map = null;
    this.plan = null;
    this.learning = null;
    this.world.runner.setPlan(null);
    this.world.fx.setPlan(null);
    this.director.setPlan(null);
    this.onChange();
  }

  /** Lights up: hand the plan to everyone and start the song. */
  private go(r: Ready, turn: number, rise: number, wait = 0) {
    const { runner, fx, screens } = this.world;
    this.fails = 0;
    this.ended = false;
    this.learning = null;
    this.track = r.track;
    this.map = r.map;
    this.plan = r.plan;
    this.source = 'songs';
    screens.setSong(r.track.title, r.track.artist, r.art);
    const level = r.map ? evenOut(r.map) : 1;
    const deck = r.buffer ? this.engine.deck(r.buffer, level) : this.engine.stream(r.blob!, level);
    deck.ended = () => turn === this.turn && this.over_();
    this.deck = deck;
    this.clock = 0;
    this.end = this.solo?.end ?? (r.map ? lastSound(r.map) : 0);
    if (r.map) {
      this.reader = new SongReader(r.map);
      this.ear = this.busk = null;
      runner.setPlan(r.plan, r.map.downbeat);
      fx.setPlan(r.plan);
      this.director.setPlan(r.plan);
    } else {
      this.reader = null;
      this.listen(r.track.seed);
    }
    deck.play(0, rise, wait);
    this.phase = 'playing';
    if (!this.started) this.audience.cheer(0.7);
    this.started = true;
    if (this.solo) {
      this.media();
      this.onChange();
      return;
    }
    this.set('track', r.track.id);
    this.look();
    // Keep only what is on stage and what comes next.
    for (const id of [...this.ready.keys()]) if (id !== r.track.id && id !== this.upNext?.id) this.ready.delete(id);
    setTimeout(() => {
      if (turn === this.turn && this.upNext) this.prepare(this.upNext).catch(() => {});
    }, 5000);
    this.media();
    this.onChange();
  }

  /** The song has finished. */
  private over_() {
    this.deck?.release(0);
    this.deck = null;
    this.reader = null;
    this.ear = this.busk = null;
    if (this.solo) {
      const { solo } = this;
      this.leave(0);
      return solo.done();
    }
    if (this.settings.repeat === 'one' && this.track) return void this.begin(this.track, 0, 2.2);
    const next = this.peek(1);
    const cheer = this.settings.gap === 'cheer';
    if (cheer || !next) this.audience.cheer(1);
    if (!next) {
      this.turn++;
      this.ended = true;
      this.phase = 'idle';
      this.map = null;
      this.plan = null;
      this.world.runner.setPlan(null);
      this.world.fx.setPlan(null);
      this.director.setPlan(null);
      this.onChange();
      return;
    }
    this.at = (this.at + 1) % this.order.length;
    void this.begin(next, 0, cheer ? 4.2 : 0.01);
  }

  private trouble(t: Track, e: Error) {
    const offline = /download|fetch|network|load failed/i.test(e.message);
    const msg = offline
      ? `“${t.title}” could not be fetched. Check the connection and try again.`
      : e.message === 'missing'
        ? `“${t.title}” is no longer stored in this browser. Add the file again.`
        : `This browser cannot open “${t.title}”. Try it as an MP3 or WAV.`;
    this.onTrouble(msg);
    const next = this.peek(1);
    if (++this.fails < Math.min(4, this.order.length) && next && next !== t) {
      this.at = (this.at + 1) % this.order.length;
      void this.begin(next, 0.2);
    } else {
      this.phase = 'idle';
      this.onChange();
    }
  }

  private retire(fade: number) {
    this.deck?.release(fade);
    this.deck = null;
    this.reader = null;
    this.ear = this.busk = null;
  }

  /** @param wait seconds before the sound comes back */
  async toggle(wait = 0) {
    if (this.source !== 'songs') return this.hush(true);
    if (this.phase === 'playing') {
      this.deck?.pause();
      this.phase = 'paused';
    } else if (this.phase === 'paused' && this.deck) {
      await this.engine.wake();
      this.deck.play(undefined, 0, wait);
      this.phase = 'playing';
    } else if (this.phase === 'idle' && this.track) return this.play(this.track.id);
    else return;
    this.media();
    this.onChange();
  }
  async next() {
    if (this.solo) return;
    const t = this.settings.repeat === 'off' ? this.peek(1) : (this.library.tracks.get(this.order[(this.at + 1) % Math.max(1, this.order.length)]) ?? null);
    if (!t) return;
    this.at = (this.at + 1) % this.order.length;
    await this.begin(t, 0.6);
  }
  async prev() {
    if (this.solo) return;
    if (this.position > 4 && this.deck) return this.seek(0);
    const n = this.order.length;
    const t = n ? this.library.tracks.get(this.order[(this.at - 1 + n) % n]) : null;
    if (!t) return;
    this.at = (this.at - 1 + n) % n;
    await this.begin(t, 0.4);
  }
  get position() {
    return this.deck ? this.clock : 0;
  }
  get duration() {
    return this.deck?.duration || this.track?.duration || 0;
  }
  seek(t: number) {
    if (!this.deck || this.solo) return;
    const to = clamp(t, 0, Math.max(0, this.duration - 0.2));
    if (Math.abs(to - this.clock) > 1.5) this.world.fx.clear();
    this.deck.seek(to);
    this.clock = to;
    this.onChange();
  }

  /** The same song again with a newly designed show. */
  async restage(t: Track = this.track!) {
    if (!t) return;
    t.seed = (t.seed * 7 + 101) % 99991;
    await this.library.saveTrack(t);
    if (t.id === this.track?.id && this.map) {
      const old = await this.ready.get(t.id)?.catch(() => null);
      if (!this.map) return;
      this.plan = designShow(this.map, { seed: t.seed, art: t.colours ?? null, notes: old?.notes });
      const { runner, fx, screens, renderer } = this.world;
      if (old) old.plan = this.plan;
      void screens.prepare(renderer, this.plan);
      runner.setPlan(this.plan, this.map.downbeat);
      fx.setPlan(this.plan);
      this.director.setPlan(this.plan);
      this.onChange();
    } else this.ready.delete(t.id);
  }

  // ------------------------------------------------------------------ live sound
  private listen(seed: number) {
    const e = this.engine;
    this.ear = new LiveEar(e.tap, e.ctx.sampleRate);
    this.ear.study = study;
    this.busk = new LiveShow(seed);
    this.world.runner.setPlan(this.busk.plan);
    this.world.fx.setPlan(null);
    this.director.setPlan(this.busk.plan);
  }

  /** Follow a microphone, or another browser tab. */
  async goLive(kind: 'mic' | 'tab') {
    const md = navigator.mediaDevices;
    await this.engine.wake();
    const plain = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
    const stream =
      kind === 'mic'
        ? await md.getUserMedia({ audio: plain })
        : await md.getDisplayMedia({ video: true, audio: { ...plain, suppressLocalAudioPlayback: false }, systemAudio: 'include', selfBrowserSurface: 'exclude' } as DisplayMediaStreamOptions);
    if (!stream.getAudioTracks().length) {
      stream.getTracks().forEach((t) => t.stop());
      throw new Error('silent');
    }
    stream.getVideoTracks().forEach((t) => t.stop());
    this.turn++;
    this.hush();
    this.retire(0.5);
    const src = this.engine.ctx.createMediaStreamSource(stream);
    src.connect(this.engine.tap);
    stream.getAudioTracks()[0].onended = () => this.hush(true);
    this.input = {
      stop: () => {
        src.disconnect();
        stream.getTracks().forEach((t) => t.stop());
      },
    };
    this.source = kind;
    this.phase = 'playing';
    this.learning = null;
    this.map = this.plan = null;
    this.listen(Math.floor(Math.random() * 1e6));
    this.ear!.lead = kind === 'mic' ? 0.045 : 0.03;
    this.world.screens.setSong(this.settings.name || 'Headliner', '', null);
    this.onChange();
  }
  /** Stop following live sound. */
  hush(tell = false) {
    if (!this.input) return;
    this.input.stop();
    this.input = null;
    this.source = 'songs';
    if (tell) {
      this.ear = this.busk = null;
      this.phase = 'idle';
      this.world.runner.setPlan(null);
      this.director.setPlan(null);
      if (this.track) this.world.screens.setSong(this.track.title, this.track.artist, null);
      this.onChange();
    }
  }

  // ------------------------------------------------------------------ hands on
  fire(kind: FxKind) {
    const fx = this.world.fx;
    const spb = this.sig.spb;
    switch (kind) {
      case 'spark': return fx.trigger(kind, 'all', 1, Math.max(1.6, spb * 6));
      case 'co2': return fx.trigger(kind, 'all', 1, 1);
      case 'confetti': return fx.trigger(kind, 'all', 1, 3);
      case 'flame': return fx.trigger(kind, 'all', 1, 0.6);
      default: return fx.trigger(kind, 'all', 1, 0.3);
    }
  }

  // ------------------------------------------------------------------ every frame
  frame(ms: number) {
    const dt = Math.min(0.1, ms / 1000);
    const { world: w, engine: e, director: d } = this;
    e.tick(dt);
    this.quality.tick(ms);
    let sig = this.still;
    let ahead: { beat: number; at: (b: number) => number } | null = null;
    const deck = this.deck;
    if (this.ear && this.busk && (this.input || deck)) {
      if (deck) {
        // The ear hears the deck before the room does.
        this.ear.lead = -e.latency + this.settings.timing / 1000;
        this.clock = deck.position();
      }
      sig = this.ear.update(e.ctx.currentTime, dt);
      if (deck && !deck.playing) sig.playing = false;
      this.busk.update(this.ear, sig, w.fx);
      ahead = { beat: sig.beat, at: () => 0 };
    } else if (deck && this.reader) {
      const raw = deck.position();
      this.lead = deck.lead();
      if (!deck.playing || this.lead > 0) this.clock = raw;
      else {
        // The audio clock moves in little jumps; the show should glide.
        this.clock += ms / 1000;
        const off = raw - this.clock;
        this.clock = Math.abs(off) > 0.07 ? raw : this.clock + off * (1 - Math.exp(-dt * 5));
      }
      const m = this.reader.map;
      const soon = this.reader.beatAt(this.clock + e.latency + 0.13);
      ahead = {
        beat: soon,
        at: (b) => {
          const i = b + m.downbeat;
          const t = i >= 0 && i < m.beats.length ? m.beats[i] : this.clock + e.latency + 0.1;
          return deck.when(t);
        },
      };
      sig = this.reader.read(Math.max(0, this.clock + this.settings.timing / 1000), deck.playing && this.lead <= 0);
      if (deck.playing) this.mix(deck);
    }
    this.sig = sig;
    this.heardAt = performance.now();
    if (this.solo && this.reader) this.solo.frame(sig, dt);
    w.step(sig, dt, this.over);
    d.update(w.cam, w.runner, sig, dt, w.time);
    w.draw(dt);
    const p = w.cam.position;
    e.place(p.x, p.y, p.z, this.settings.follow && (d.mode === 'free' || d.mode === 'sky'));
    this.audience.update(dt, sig, w.runner, this.phase === 'between' || this.phase === 'loading', ahead);
  }

  /** Close to the end: overlap with the next song, if that is what the person likes. */
  private mix(deck: Player) {
    if (this.solo) {
      const early = this.solo.end ?? null;
      if (early !== null && this.clock > early + 0.05) {
        // The last chord rings out in the room.
        this.deck = null;
        deck.release(1.6);
        this.over_();
      } else if (this.end && this.clock > this.end + 0.9 && this.end < deck.duration - 1) this.over_();
      return;
    }
    const gap = this.settings.gap;
    if (gap === 'cheer' || !this.end) {
      // Skip the silence that many recordings end with.
      if (this.end && this.clock > this.end + 1.5 && this.end < deck.duration - 2) this.over_();
      return;
    }
    const over = gap === 'mix' ? 6 : 0.06;
    if (this.clock < this.end - over || this.settings.repeat === 'one') return;
    const next = this.peek(1);
    if (!next || next.id === this.track?.id) return;
    const turn = this.turn;
    this.end = 0;
    void this.prepare(next).then((r) => {
      if (turn !== this.turn || this.deck !== deck) return;
      this.at = (this.at + 1) % this.order.length;
      this.deck = null;
      deck.release(gap === 'mix' ? 6 : 0.1);
      this.go(r, ++this.turn, gap === 'mix' ? 2.5 : 0);
    }, () => {});
  }

  /** Keyboard media keys, headphones and lock screens. */
  private media() {
    const ms = navigator.mediaSession;
    if (!ms || !this.track) return;
    try {
      ms.metadata = new MediaMetadata({ title: this.track.title, artist: this.track.artist, album: this.track.album });
      ms.playbackState = this.phase === 'playing' ? 'playing' : 'paused';
      ms.setActionHandler('play', () => void this.toggle());
      ms.setActionHandler('pause', () => void this.toggle());
      ms.setActionHandler('nexttrack', () => void this.next());
      ms.setActionHandler('previoustrack', () => void this.prev());
    } catch {
      // A nicety only.
    }
  }

  get list(): Playlist | null {
    return this.library.list(this.listId);
  }
}
