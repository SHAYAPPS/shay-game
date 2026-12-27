import './style.css';
import type { Show } from '../app/Show';
import { Recorder, saveFile } from '../app/recorder';
import { KEY_NAMES } from '../audio/analysis/types';
import type { Moment } from '../audio/live';
import type { CamMode } from '../camera/Director';
import { clamp } from '../core/math';
import { dropped, type Incoming, type Playlist, type Track } from '../library/library';
import { css, inkOn, readable } from './colour';
import type { Curtain } from './curtain';
import { clockText, h, icon, plural, setIcon } from './dom';
import { openMenu, showKeys } from './menu';
import { QuickKeys } from './quick';
import { SetList } from './setlist';
import { SettingsPanel } from './settings';
import type { RoomName } from './studio/room';
import { parts, SECTION, Timeline, type Part } from './timeline';
import { freeShow } from './venues';

type PanelName = 'songs' | 'settings';
interface Action {
  label: string;
  run: () => void;
}

const STEPS = ['Listening', 'Finding the beat', 'Counting bars', 'Mapping sections', 'Marking the big moments', 'Designing the show'];
const MOMENT: Record<Moment, string> = { quiet: 'Waiting for music', calm: 'Calm', groove: 'In the groove', build: 'Building up', peak: 'Full power' };
export const CAMS: [CamMode, string, string][] = [
  ['auto', 'Director', 'Cuts between cameras on the beat'],
  ['foh', 'Mixing desk', 'Straight in front'],
  ['crowd', 'In the crowd', 'Hands in the air'],
  ['stage', 'On stage', 'Behind the DJ, facing everyone'],
  ['stands', 'Upper stands', 'The whole rig in view'],
  ['sky', 'From the air', 'Circling the stadium'],
  ['free', 'Fly yourself', 'Go anywhere'],
];
const touch = () => matchMedia('(pointer: coarse)').matches;

export class Interface {
  /** While someone else has the screen, the player controls stay away; dropped files go to them. */
  private guest: { files: (f: Incoming[]) => void } | null = null;
  private readonly root = document.getElementById('ui')!;
  private readonly start = document.getElementById('start')!;
  private readonly setlist: SetList;
  private readonly quick: QuickKeys;
  private readonly settings: SettingsPanel;
  private readonly timeline: Timeline;
  private readonly recorder = new Recorder();

  private readonly art = h('img', { alt: '', width: '60', height: '60' });
  private readonly title = h('h2', { dir: 'auto', id: 'now-title' });
  private readonly facts = h('p', { dir: 'auto', id: 'now-facts' });
  private readonly soonText = document.createTextNode('');
  private readonly soonNote = h('small', null);
  private readonly soon = h('div', { class: 'soon', id: 'countdown' }, this.soonText, this.soonNote);
  private readonly steps = h('ol', { class: 'steps', id: 'learning', 'aria-label': 'Learning the song' }, STEPS.map((s) => h('li', null, icon('check', 18), s)));
  private readonly fill = h('i', null);
  private readonly bar = h('div', { class: 'bar' }, this.fill);
  private readonly clock = h('span', { class: 'clock', id: 'clock' });
  private readonly bPlay = h('button', { type: 'button', class: 'ic play', id: 'play' }, icon('play', 30));
  private readonly bPrev = h('button', { type: 'button', class: 'ic', id: 'prev', 'aria-label': 'Previous song', title: 'Previous song (P)' }, icon('prev'));
  private readonly bNext = h('button', { type: 'button', class: 'ic', id: 'next', 'aria-label': 'Next song', title: 'Next song (N)' }, icon('next'));
  private readonly bShuffle = h('button', { type: 'button', class: 'ic toggle', id: 'shuffle', 'aria-label': 'Shuffle', title: 'Shuffle' }, icon('shuffle'));
  private readonly bRepeat = h('button', { type: 'button', class: 'ic toggle', id: 'repeat' }, icon('repeat'));
  private readonly bMute = h('button', { type: 'button', class: 'ic', id: 'mute' }, icon('volume'));
  private readonly volume = h('input', { type: 'range', class: 'vol', id: 'volume', min: '0', max: '1', step: '0.01', 'aria-label': 'Volume' });
  private readonly bRec = h('button', { type: 'button', class: 'ic wide', id: 'record' }, icon('record'), h('span', null));
  private readonly bFull = h('button', { type: 'button', class: 'ic', id: 'fullscreen' }, icon('full'));
  private readonly wSongs = this.word('Set list', 'word-songs', 'setlist', () => this.toggle('songs'));
  private readonly wCam = this.word('Camera', 'word-camera', null, () => this.cameras());
  private readonly wSet = this.word('Settings', 'word-settings', 'settings', () => this.toggle('settings'));
  private readonly wPlan = this.word('Plan', 'word-plan', null, () => this.onStudio('plan', null));
  private readonly wHand = this.word('By hand', 'word-hand', null, () => this.onStudio('hand', null));
  private readonly wPlay = this.word('Game', 'word-play', null, () => this.hands());
  private readonly dock: HTMLElement;
  private readonly toasts = h('div', { class: 'toasts', role: 'status' });
  private readonly target = h('div', { class: 'catch', hidden: true }, h('div', null, h('b', null, 'Drop it here'), h('p', null, 'Songs, whole folders or M3U playlists. Each folder becomes a playlist.')));

  private open: PanelName | null = null;
  private dirty = true;
  private before = true;
  private until = 0;
  private idle = false;
  private inDock = false;
  private settle = 0;
  private accent = '';
  private soonKey = '';
  private slow = 0;
  private phase = '';
  private parts: Part[] = [];
  private partsOf: unknown = null;

  /** Off to the tour, or one song played by hand. */
  onTour: (song: Track | null) => void = () => {};
  /** Off to a show of one's own, for the song on stage or another one. */
  onStudio: (room: RoomName, song: Track | null) => void = () => {};
  /** The show has changed while somebody else has the screen. */
  onRender: () => void = () => {};

  constructor(private readonly show: Show, private readonly view: HTMLCanvasElement, private readonly curtain: Curtain) {
    const close = () => this.toggle(null);
    this.setlist = new SetList(show, { bring: (f, into) => void this.bring(f, into), live: (k) => void this.live(k), toast: (t, a) => this.toast(t, a), plan: (t) => this.onStudio('plan', t) });
    this.quick = new QuickKeys(show);
    this.settings = new SettingsPanel(show, close, (m) => this.toast(m), () => this.guest || void freeShow(show, this.curtain));
    this.timeline = new Timeline((t) => show.seek(t));
    this.dock = h(
      'section',
      { class: 'dock', 'aria-label': 'Player' },
      h('div', { class: 'head' }, h('div', { class: 'now' }, this.art, h('div', null, this.title, this.facts)), this.soon),
      this.steps,
      this.bar,
      this.timeline.el,
      h('div', { class: 'deck' },
        h('div', { class: 'words' }, this.wSongs, this.wPlan, this.wHand, this.wCam, this.wSet, this.wPlay),
        h('div', { class: 'moves' }, this.bShuffle, this.bPrev, this.bPlay, this.bNext, this.bRepeat),
        h('div', { class: 'end' }, this.clock, this.bMute, this.volume, this.bRec, this.bFull),
      ),
    );
    for (const w of [this.wPlan, this.wHand]) w.removeAttribute('aria-haspopup');
    this.root.className = 'before';
    // Closed panels cannot be reached by keyboard.
    for (const el of [this.setlist.el, this.settings.el]) el.inert = true;
    this.root.append(this.dock, this.setlist.el, this.settings.el, this.toasts, this.target);
    new ResizeObserver(() => this.root.style.setProperty('--dockh', `${this.dock.offsetHeight}px`)).observe(this.dock);

    this.bPlay.onclick = () => void show.toggle();
    this.bPrev.onclick = () => void show.prev();
    this.bNext.onclick = () => void show.next();
    this.bShuffle.onclick = () => show.set('shuffle', !show.settings.shuffle);
    this.bRepeat.onclick = () => show.set('repeat', show.settings.repeat === 'all' ? 'one' : show.settings.repeat === 'one' ? 'off' : 'all');
    this.bMute.onclick = () => show.set('muted', !show.settings.muted);
    this.volume.oninput = () => {
      if (show.settings.muted) show.set('muted', false);
      show.set('volume', Number(this.volume.value));
    };
    this.bRec.onclick = () => void this.film();
    this.bFull.onclick = () => this.fullscreen();
    this.bFull.hidden = !document.fullscreenEnabled;
    this.bRec.hidden = !Recorder.possible;
    const host = (window as { claude?: { use?: (n: string) => Promise<unknown> } }).claude;
    if (host && Recorder.possible) {
      // Inside Claude the page may only offer files when it has been allowed to.
      this.bRec.hidden = true;
      host.use?.('downloads').then((d) => (this.bRec.hidden = !d), () => {});
    }
    document.addEventListener('fullscreenchange', () => (this.dirty = true));

    show.onChange = () => (this.dirty = true);
    show.onTrouble = (m) => this.toast(m);
    this.pointers();
    this.keyboard();
    this.drops();
    // A mouse click should not leave the keyboard stuck on a button.
    this.root.addEventListener('click', (e) => {
      const a = document.activeElement;
      if (e.detail > 0 && a instanceof HTMLButtonElement && !a.closest('.songs')) a.blur();
    });
    this.dock.addEventListener('pointerenter', () => (this.inDock = true));
    this.dock.addEventListener('pointerleave', () => (this.inDock = false));
    this.wake();
  }

  private word(text: string, id: string, controls: string | null, run: () => void) {
    return h('button', { type: 'button', class: 'word', id, 'aria-expanded': 'false', 'aria-controls': controls, 'aria-haspopup': controls ? null : 'menu', onclick: run }, text);
  }

  // ------------------------------------------------------------------ opening and closing
  /** The person pressed start: doors open. */
  begin() {
    if (!this.before) return;
    this.before = false;
    this.start.classList.add('gone');
    this.start.inert = true;
    setTimeout(() => this.start.remove(), 900);
    this.root.classList.remove('before');
    this.wake(9000);
  }
  /** Hand the screen over, or take it back with `null`. */
  lend(guest: { files: (f: Incoming[]) => void } | null) {
    this.guest = guest;
    if (this.open) this.toggle(null);
    this.root.classList.toggle('away', guest !== null);
    this.wake(6000);
  }
  /** The settings also belong to the tour. */
  openSettings() {
    this.toggle('settings');
  }
  get waiting() {
    return this.before;
  }
  browse() {
    this.setlist.browse();
  }

  toggle(p: PanelName | null) {
    this.open = this.open === p ? null : p;
    for (const [n, el, w] of [['songs', this.setlist.el, this.wSongs], ['settings', this.settings.el, this.wSet]] as const) {
      const on = this.open === n;
      if (on !== el.classList.contains('open')) {
        if (!on && el.contains(document.activeElement)) w.focus({ preventScroll: true });
        el.classList.toggle('open', on);
        el.inert = !on;
        if (on) el.focus({ preventScroll: true });
      }
      w.setAttribute('aria-expanded', String(on));
    }
    if (p === 'songs' && this.open) this.setlist.view(this.show.listId);
    this.dirty = true;
    this.wake();
  }

  private hands() {
    const t = this.show.track;
    openMenu(this.wPlay, [
      ...(t ? [{ label: `Play “${t.title}”`, note: 'Hit the notes on the beat and score', run: () => this.onTour(t) }] : []),
      { label: 'Go on tour', note: 'From a small club to the stadium', run: () => this.onTour(null) },
    ], 'Game', () => this.wake());
  }
  private cameras() {
    this.wCam.setAttribute('aria-expanded', 'true');
    const now = this.show.settings.camera;
    openMenu(this.wCam, CAMS.map(([m, label, note]) => ({ label, note, checked: m === now, run: () => this.camera(m) })), 'Camera', () => {
      this.wCam.setAttribute('aria-expanded', 'false');
      this.wake();
    });
  }
  private camera(m: CamMode) {
    this.show.setCamera(m);
    if (m === 'free') this.toast(touch() ? 'Drag to look around. Use two fingers to fly.' : 'Drag to look. W, A, S and D fly, Q and E go down and up, Shift is faster.');
  }

  wake(ms = 3500) {
    this.until = performance.now() + ms;
    if (this.idle) {
      this.idle = false;
      this.root.classList.remove('idle');
      document.body.classList.remove('idle');
    }
  }
  private hide() {
    if (this.idle) return;
    this.idle = true;
    this.root.classList.add('idle');
    document.body.classList.add('idle');
  }

  toast(text: string, action?: Action | Action[], ms = action ? 9000 : 5200) {
    const words = h('span', { dir: 'auto' }, text);
    const el = h('div', { class: [action].flat().length > 1 ? 'toast choice' : 'toast' }, words);
    const gone = () => el.remove();
    if (action) el.append(h('div', null, [action].flat().map((a) => h('button', { type: 'button', onclick: () => (gone(), a.run()) }, a.label))));
    while (this.toasts.children.length > 2) this.toasts.firstChild!.remove();
    this.toasts.append(el);
    if (ms) setTimeout(gone, ms);
    this.wake(Math.min(6000, ms || 3500));
    return { say: (t: string) => (words.textContent = t), gone };
  }

  // ------------------------------------------------------------------ music in
  async bring(files: Incoming[], into: Playlist | null) {
    const { show } = this;
    const lib = show.library;
    void show.engine.wake();
    const note = this.toast('Reading your files…', undefined, 0);
    try {
      const r = await lib.add(files, into, (d, n) => note.say(n > 1 ? `Adding song ${d} of ${n}` : 'Adding your song'));
      note.gone();
      if (r.list) {
        const first = r.tracks[0]?.id ?? r.list.tracks[0];
        const l = r.list;
        void navigator.storage?.persist?.().catch(() => {});
        const one = r.tracks.length === 1 ? r.tracks[0] : null;
        const plan = (t: Track) => ({ label: 'Plan the lights', run: () => this.onStudio('plan', t) });
        if (this.before || show.phase === 'idle') {
          this.begin();
          void show.play(first, l.id);
          // Two ways to a show of one's own, right when the song is new.
          if (one) this.toast(`The show for “${one.title}” runs by itself. Or make your own:`, [plan(one), { label: 'By hand', run: () => this.onStudio('hand', one) }], 15000);
        } else {
          const play = { label: 'Play now', run: () => void show.play(first, l.id) };
          if (one) this.toast(`“${one.title}” added to ${l.name}`, this.guest ? [plan(one)] : [play, plan(one)], 12000);
          else this.toast(r.tracks.length ? `${plural(r.tracks.length, 'song')} added to ${l.name}` : `Playlist ${l.name} added`, play);
        }
        if (this.open !== 'songs' && !this.guest) this.toggle('songs');
        this.setlist.view(l.id);
        show.studyAhead(r.tracks.slice(1));
      }
      if (r.refused.length) this.toast(r.refused.length === 1 ? `“${r.refused[0]}” is not a sound file this page can read.` : `${r.refused.length} files are not sound files this page can read.`);
      else if (!r.list) this.toast('No songs found in there.');
      if (r.fleeting) this.toast('This browser has no room to keep these songs, so they stay only until the page closes.', undefined, 9000);
    } catch {
      note.gone();
      this.toast('Those files could not be read. Try again, or choose them with Add songs.');
    }
  }

  private async live(kind: 'mic' | 'tab') {
    try {
      await this.show.goLive(kind);
      this.begin();
      if (this.open === 'songs') this.toggle(null);
      this.toast(kind === 'mic' ? 'Listening. Put some music on near the microphone.' : 'Listening to that tab. The lights need a few seconds to find the beat.');
    } catch (e) {
      const n = (e as Error).name;
      if ((e as Error).message === 'silent') this.toast('That tab shared no sound. Choose a tab, and switch on “Also share tab audio”.');
      else if (n === 'NotFoundError') this.toast('No microphone was found.');
      else if (kind === 'mic') this.toast('The microphone is not available to this page. Allow it in the browser, then try again.');
    }
  }

  private drops() {
    let depth = 0;
    const ours = (e: DragEvent) => e.dataTransfer?.types.includes('Files');
    window.addEventListener('dragenter', (e) => {
      if (!ours(e)) return;
      e.preventDefault();
      depth++;
      this.target.hidden = false;
      this.wake(60000);
    });
    window.addEventListener('dragover', (e) => {
      if (!ours(e)) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = 'copy';
    });
    window.addEventListener('dragleave', (e) => {
      if (!ours(e)) return;
      if (--depth <= 0) {
        depth = 0;
        this.target.hidden = true;
      }
    });
    window.addEventListener('drop', (e) => {
      if (!ours(e)) return;
      e.preventDefault();
      depth = 0;
      this.target.hidden = true;
      void dropped(e.dataTransfer!).then((f) => (this.guest ? this.guest.files(f) : this.bring(f, this.open === 'songs' ? this.setlist.list : null)));
    });
  }

  // ------------------------------------------------------------------ hands
  private pointers() {
    const { view, show } = this;
    const d = show.director;
    const at = new Map<number, [number, number]>();
    let far = 0;
    let since = 0;
    let gap = 0;
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse' && (e.movementX || e.movementY)) this.wake();
    });
    window.addEventListener('pointerdown', (e) => {
      if (e.target !== view) this.wake();
    });
    view.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      view.setPointerCapture(e.pointerId);
      at.set(e.pointerId, [e.clientX, e.clientY]);
      gap = 0;
      if (at.size === 1) {
        far = 0;
        since = performance.now();
      }
    });
    view.addEventListener('pointermove', (e) => {
      const p = at.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p[0];
      const dy = e.clientY - p[1];
      p[0] = e.clientX;
      p[1] = e.clientY;
      far += Math.abs(dx) + Math.abs(dy);
      clearTimeout(this.settle);
      if (at.size === 1) d.drag(dx, dy, show.world.cam.fov);
      else {
        const [a, b] = [...at.values()];
        const g = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (d.mode === 'free') d.nudge(-dy * 0.03 + (gap ? (g - gap) * 0.05 : 0), -dx * 0.03);
        else if (gap) d.pinch(gap / Math.max(20, g));
        gap = g;
      }
    });
    const up = (e: PointerEvent) => {
      if (!at.delete(e.pointerId)) return;
      gap = 0;
      if (at.size) return;
      if (this.guest && far < 9) {
        if (this.open) this.toggle(null);
      } else if (far < 9 && performance.now() - since < 400) {
        if (e.pointerType === 'mouse') this.wake();
        else if (this.idle) this.wake(5000);
        else if (this.open) this.toggle(null);
        else if (show.phase === 'playing') this.hide();
      } else this.glance();
    };
    view.addEventListener('pointerup', up);
    view.addEventListener('pointercancel', up);
    view.addEventListener('wheel', (e) => {
      e.preventDefault();
      d.pinch(Math.exp(clamp(e.deltaY, -120, 120) * 0.0012));
      this.glance();
    }, { passive: false });
    view.addEventListener('dblclick', () => this.guest || this.fullscreen());
    view.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  /** Looking away from the director's shot lasts a few seconds. */
  private glance() {
    clearTimeout(this.settle);
    if (this.show.director.mode === 'auto') this.settle = window.setTimeout(() => this.show.director.settle(), 2600);
  }

  private keyboard() {
    const { show } = this;
    const d = show.director;
    const FLY = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight']);
    window.addEventListener('keydown', (e) => {
      const t = e.target as HTMLElement;
      if (this.guest) {
        if (e.key === 'Escape' && this.open) this.toggle(null);
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || t.closest?.('dialog, .menu')) return;
      const range = t.matches?.('input[type="range"]');
      if (t.matches?.('input:not([type="range"]):not([type="checkbox"]), select, textarea')) {
        if (e.key === 'Escape') t.blur();
        return;
      }
      const digit = /^(?:Digit|Numpad)(\d)$/.exec(e.code);
      if (digit && !this.before) {
        if (!e.repeat) this.quick.press(digit[1], e.code);
        return;
      }
      if (d.mode === 'free' && FLY.has(e.code)) {
        d.keys.add(e.code);
        return;
      }
      if (this.before) return;
      const seek = (s: number) => {
        show.seek(show.position + s);
        e.preventDefault();
      };
      const loud = (s: number) => {
        show.set('volume', clamp(show.settings.volume + s, 0, 1));
        e.preventDefault();
      };
      switch (e.code) {
        case 'Space':
          if (t.matches?.('button, input')) return;
          e.preventDefault();
          if (!e.repeat) void show.toggle();
          break;
        case 'ArrowLeft': if (!range) seek(-5); break;
        case 'ArrowRight': if (!range) seek(5); break;
        case 'ArrowUp': if (!range) loud(0.05); break;
        case 'ArrowDown': if (!range) loud(-0.05); break;
        case 'Home': if (t === this.timeline.el) seek(-1e9); break;
        case 'End': if (t === this.timeline.el) seek(1e9); break;
        case 'PageUp': if (t === this.timeline.el) seek(30); break;
        case 'PageDown': if (t === this.timeline.el) seek(-30); break;
        case 'Escape': if (this.open) this.toggle(null); break;
        default:
          if (e.repeat) return;
          if (e.key === '?') return showKeys();
          switch (e.code) {
            case 'KeyP': void show.prev(); break;
            case 'KeyN': void show.next(); break;
            case 'KeyM': show.set('muted', !show.settings.muted); break;
            case 'KeyF': this.fullscreen(); return;
            case 'KeyL': this.toggle('songs'); break;
            case 'KeyE': this.onStudio('plan', null); break;
            case 'KeyK': this.onStudio('hand', null); break;
            case 'Comma': this.toggle('settings'); break;
            case 'KeyR': if (!this.bRec.hidden) void this.film(); break;
            case 'KeyT':
              if (show.ownOn()) this.toast('Your own show is running for this song.', { label: 'Play the automatic show', run: () => show.useOwn(false) });
              else if (show.map) (void show.restage(), this.toast('New take: the same song with a new show'));
              break;
            case 'KeyC': {
              const i = CAMS.findIndex((c) => c[0] === show.settings.camera);
              const [m, name] = CAMS[(i + 1) % CAMS.length];
              this.camera(m);
              if (m !== 'free') this.toast(name, undefined, 1600);
              return;
            }
          }
      }
      this.wake();
    });
    window.addEventListener('keyup', (e) => {
      d.keys.delete(e.code);
      this.quick.release(e.code);
    });
    window.addEventListener('blur', () => {
      d.keys.clear();
      this.quick.letGo();
    });
  }

  fullscreen() {
    if (this.before || !document.fullscreenEnabled) return;
    const no = () => this.toast('Full screen is not allowed here.');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(no);
  }

  private async film() {
    const r = this.recorder;
    if (!r.running) {
      try {
        r.start(this.view, this.show.engine);
        this.toast('Filming the show, without these controls in the picture.');
      } catch {
        this.toast('This browser cannot film the show.');
      }
      this.dirty = true;
      return;
    }
    const f = await r.stop();
    this.dirty = true;
    if (!f) return this.toast('Nothing was filmed.');
    const name = `Headliner ${(this.show.track?.title ?? 'show').replace(/[^\p{L}\p{N} _-]+/gu, '')}.${f.ext}`;
    const save = async () => {
      try {
        if (!(await saveFile(name, f.blob))) this.toast('This page may not save files here.');
      } catch {
        this.toast('The film was not saved.', { label: 'Save it', run: () => void save() }, 30000);
      }
    };
    await save();
  }

  // ------------------------------------------------------------------ drawing the controls
  private render() {
    const { show } = this;
    const s = show.settings;
    const live = show.source !== 'songs';
    const t = show.track;
    const learning = (show.phase === 'loading' || show.phase === 'between') && show.learning !== null;
    const playing = show.phase === 'playing';

    this.title.textContent = live ? (show.source === 'mic' ? 'Listening to the room' : 'Listening to a tab') : (t?.title ?? 'No song');
    this.art.hidden = live || !t;
    if (t && !live) {
      const src = show.library.cover(t);
      if (this.art.getAttribute('src') !== src) this.art.src = src;
    }
    const k = t?.learned;
    const bits = live ? [] : [t?.artist, show.ownOn(t) && 'Your own show', k && `${k.steady ? '' : 'about '}${Math.round(k.bpm)} BPM, ${KEY_NAMES[k.key]} ${k.minor ? 'minor' : 'major'}${k.drops ? `, ${plural(k.drops, k.style === 'electronic' ? 'drop' : 'big moment')}` : ''}`];
    this.facts.textContent = bits.filter(Boolean).join('. ');

    // Learning a song that is new to the show is worth watching; a known one takes a moment only.
    const fresh = learning && !k;
    this.steps.hidden = this.bar.hidden = !fresh;
    this.timeline.el.hidden = fresh;
    if (fresh) {
      const l = show.learning!;
      const at = STEPS.indexOf(l.step);
      [...this.steps.children].forEach((li, i) => {
        li.className = i < at || l.step === 'Ready' ? 'done' : i === at ? 'on' : '';
        (li.firstChild as SVGElement).style.display = li.className === 'done' ? '' : 'none';
      });
      this.fill.style.transform = `scaleX(${l.p.toFixed(3)})`;
    }
    this.timeline.live(show.ear !== null);
    this.timeline.set(show.map, show.plan, show.duration);

    const stop = live || playing;
    setIcon(this.bPlay, live ? 'stop' : stop ? 'pause' : 'play', 30);
    this.bPlay.setAttribute('aria-label', live ? 'Stop listening' : stop ? 'Pause' : 'Play');
    this.bPlay.title = live ? 'Stop listening' : `${stop ? 'Pause' : 'Play'} (Space)`;
    this.bPlay.disabled = !t && !live;
    this.bPrev.disabled = this.bNext.disabled = !t || live;
    this.bShuffle.setAttribute('aria-pressed', String(s.shuffle));
    this.bRepeat.setAttribute('aria-pressed', String(s.repeat !== 'off'));
    setIcon(this.bRepeat, s.repeat === 'one' ? 'repeatOne' : 'repeat');
    const rep = s.repeat === 'one' ? 'Repeat this song' : s.repeat === 'all' ? 'Repeat the list' : 'Repeat is off';
    this.bRepeat.title = rep;
    this.bRepeat.setAttribute('aria-label', rep);
    const off = s.muted || s.volume === 0;
    setIcon(this.bMute, off ? 'mute' : 'volume');
    this.bMute.setAttribute('aria-label', off ? 'Sound on' : 'Mute');
    this.bMute.title = off ? 'Sound on (M)' : 'Mute (M)';
    this.volume.value = String(off ? 0 : s.volume);
    this.volume.style.setProperty('--v', `${100 * (off ? 0 : s.volume)}%`);
    const rec = this.recorder.running;
    setIcon(this.bRec, rec ? 'stop' : 'record');
    this.bRec.classList.toggle('rec-on', rec);
    this.bRec.setAttribute('aria-label', rec ? 'Stop filming' : 'Film the show');
    this.bRec.title = rec ? 'Stop filming (R)' : 'Film the show (R)';
    if (!rec) this.bRec.lastElementChild!.textContent = '';
    const full = !!document.fullscreenElement;
    setIcon(this.bFull, full ? 'exit' : 'full');
    this.bFull.setAttribute('aria-label', full ? 'Leave full screen' : 'Full screen');
    this.bFull.title = full ? 'Leave full screen (F)' : 'Full screen (F)';

    if (this.open === 'songs' || this.before) this.setlist.render();
    if (this.open === 'settings') this.settings.render();
    this.soonKey = '';
  }

  /** "Drop in 4 bars": the show knows, so tell people. */
  private countdown() {
    const { show } = this;
    let text = '';
    let note = '';
    let hot = false;
    const { map, ear, sig } = show;
    if (ear) {
      text = MOMENT[ear.moment];
      note = ear.confidence > 0.35 ? `${Math.round(ear.bpm)} BPM` : 'Finding the beat';
      hot = ear.moment === 'peak' || ear.moment === 'build';
    } else if (map && show.phase !== 'loading') {
      const t = show.position;
      const bar = sig.spb * map.meter;
      if (this.partsOf !== map) {
        this.partsOf = map;
        this.parts = parts(map);
      }
      const big = this.parts.find((q) => q.start > t + 0.05 && (q.kind === 'drop' || q.kind === 'chorus') && q.start - t < bar * 16.5);
      const next = big ?? this.parts.find((q) => q.start > t + 0.05);
      const now = this.parts.find((q) => t >= q.start && t < q.end);
      if (next) {
        const left = next.start - t;
        const bars = Math.ceil(left / bar - 0.05);
        const beats = Math.max(1, Math.ceil(left / sig.spb - 0.05));
        text = `${SECTION[next.kind]} in ${map.steady ? (bars > 1 ? `${bars} bars` : beats) : `${Math.ceil(left)} s`}`;
        hot = !!big && bars <= 4;
        note = now ? `${SECTION[now.kind]} now` : '';
      } else if (now) {
        text = SECTION[now.kind];
        note = show.upNext && show.upNext !== show.track ? `Next: ${show.upNext.title}` : '';
      }
    } else if (show.phase === 'between' || show.phase === 'loading') {
      const known = !!(show.track?.learned || show.track?.sheet);
      text = show.phase === 'between' ? 'Up next' : known ? 'Setting the stage' : 'Learning this song';
      const p = show.learning?.p ?? 0;
      note = !known && p > 0.02 ? `${Math.round(100 * p)}%` : '';
    } else if (show.ended && show.phase === 'idle' && !this.before) text = 'That was the last song';
    const key = `${text}|${note}|${hot}`;
    if (key === this.soonKey) return;
    this.soonKey = key;
    this.soonText.data = text;
    this.soonNote.textContent = note;
    this.soon.classList.toggle('hot', hot);
  }

  /** Every frame. */
  tick(dt: number) {
    const { show } = this;
    if (this.dirty) {
      this.dirty = false;
      this.render();
      this.onRender();
    }
    const now = performance.now();
    if (!this.before && !this.idle && !this.guest) {
      if (show.ear) this.timeline.feed(show.sig.playing ? 0.08 + 0.92 * show.sig.loud * (0.4 + 0.6 * show.sig.energy) : 0, this.accent || '#fff', dt);
      else this.timeline.update(show.position, dt);
      this.countdown();
    }
    this.slow -= dt;
    if (this.slow <= 0) {
      this.slow = 0.2;
      const c = readable(show.world.runner.pal.c[0], 0.42);
      const a = css(c);
      if (a !== this.accent) {
        this.accent = a;
        const st = document.documentElement.style;
        st.setProperty('--accent', a);
        st.setProperty('--onaccent', inkOn(c));
        st.setProperty('--marker', css(readable(show.world.runner.pal.c[0], 0.5)));
      }
      if (!this.idle) {
        const dur = show.duration;
        const text = show.source !== 'songs' || !dur ? '' : `${clockText(show.position)} / ${clockText(dur)}`;
        if (this.clock.textContent !== text) this.clock.textContent = text;
        if (this.open === 'settings') this.settings.update();
      }
      if (this.recorder.running) this.bRec.lastElementChild!.textContent = clockText((now - this.recorder.since) / 1000);
    }
    if (show.phase !== this.phase) {
      this.phase = show.phase;
      // Something to see or to decide: the controls come back by themselves.
      if (show.phase === 'idle' || show.phase === 'paused' || (show.phase === 'loading' && !show.track?.learned && !show.track?.sheet)) this.wake();
    }
    const busy = this.guest || this.open || this.before || show.phase !== 'playing' || document.querySelector('.menu, dialog[open]');
    if (!busy && now > this.until + (this.inDock ? 3500 : 0)) this.hide();
  }
}
