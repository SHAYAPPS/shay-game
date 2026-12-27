import './studio.css';
import type { Show } from '../../app/Show';
import type { CamMode } from '../../camera/Director';
import type { Track } from '../../library/library';
import { clockText, h, icon, setIcon } from '../dom';
import { CAMS, type Interface } from '../Interface';
import { openMenu } from '../menu';
import type { Frame, Room, RoomName } from './room';

const NAMES: Record<RoomName, string> = { plan: 'Plan', hand: 'By hand' };

/** The place for shows of one's own: planned on a timeline, or played by hand. The stage goes on above it. */
export class Studio implements Frame {
  readonly el = h('section', { id: 'studio', hidden: true, 'aria-label': 'Studio' });
  private readonly title = h('h2', { dir: 'auto' });
  private readonly sub = h('p', null);
  private readonly bPlay = h('button', { type: 'button', class: 'ic play', id: 'studio-play', onclick: () => void this.show.toggle() }, icon('play', 26));
  private readonly bStart = h('button', { type: 'button', class: 'ic', id: 'studio-start', 'aria-label': 'To the beginning', title: 'To the beginning (Home)', onclick: () => this.show.seek(0) }, icon('prev'));
  private readonly clock = h('span', { class: 'clock' });
  private readonly bCam = h('button', { type: 'button', class: 'soft', id: 'studio-camera', 'aria-haspopup': 'menu', onclick: () => this.cameras() }, 'Camera');
  private readonly tools = h('div', { class: 'studio-tools' });
  private readonly body = h('div', { class: 'studio-body' });
  private readonly bar = h('i', null);
  private readonly learn = h('div', { class: 'studio-learn' }, h('p', { role: 'status' }), h('div', { class: 'bar' }, this.bar));
  private rooms!: Record<RoomName, Room>;
  private room: Room | null = null;
  private cam: CamMode = 'foh';
  /** The song the room was entered with. */
  private song: Track | null = null;
  private wantsRoom: RoomName | null = null;
  /** The song somebody wants to work on is still on its way to the stage. */
  private coming = false;
  private turn = 0;

  constructor(readonly show: Show, readonly ui: Interface) {
    this.el.append(
      h('header', { class: 'studio-head' },
        h('div', { class: 'studio-song' }, h('button', { type: 'button', class: 'ic', id: 'studio-out', 'aria-label': 'Back to the show', title: 'Back to the show (Esc)', onclick: () => this.go(null) }, icon('back', 26)), h('div', null, this.title, this.sub)),
        h('div', { class: 'studio-moves' }, this.bStart, this.bPlay, this.clock),
        this.tools),
      this.body,
    );
    document.getElementById('ui')!.before(this.el);
    // A mouse click up here should not leave the space bar stuck on a button.
    this.el.querySelector('header')!.addEventListener('click', (e) => e.detail > 0 && document.activeElement instanceof HTMLButtonElement && document.activeElement.blur());
    window.addEventListener('keydown', (e) => this.key(e, true));
    window.addEventListener('keyup', (e) => this.key(e, false));
    window.addEventListener('blur', () => this.room?.letGo());
    new ResizeObserver(() => this.fit()).observe(this.el);
    window.addEventListener('resize', () => this.fit());
  }
  /** The rooms need the studio, and the studio the rooms. */
  furnish(rooms: Record<RoomName, Room>) {
    this.rooms = rooms;
  }
  get on() {
    return !this.el.hidden;
  }
  /** The room that is open. */
  get name(): RoomName | null {
    return this.on ? (this.room?.name ?? this.wantsRoom) : null;
  }

  // ------------------------------------------------------------------ coming and going
  /** Open a room with the song that is on stage, or with another one. */
  async open(name: RoomName, track: Track | null = this.show.track) {
    const { show, ui } = this;
    const live = show.source !== 'songs';
    if (live && name === 'plan') return void ui.toast('Live sound cannot be planned. Choose a song from the set list first.');
    if (!track && !live) return void ui.toast('Choose a song from the set list first.');
    void show.engine.wake();
    if (!this.on) {
      ui.begin();
      ui.lend({ files: (f) => void ui.bring(f, null) });
      this.el.hidden = false;
      document.body.classList.add('in-studio');
      show.rehearse = true;
      this.cam = name === 'plan' ? 'foh' : 'auto';
      show.director.setMode(this.cam, show.world.cam);
    }
    this.shut();
    this.wantsRoom = name;
    // Whoever presses something has to see it: calm pictures of the whole stage, none of the crowd.
    show.director.facing = true;
    show.director.playing = name === 'hand';
    show.stay(name === 'plan');
    show.handsOn(true, false);
    // What already plays goes on playing; anything else is put on stage and waits.
    const turn = ++this.turn;
    const here = live || (track!.id === show.track?.id && ['playing', 'paused', 'loading'].includes(show.phase));
    this.coming = !here;
    this.render();
    if (!here) await show.stand(track!.id);
    if (turn !== this.turn) return;
    this.coming = false;
    this.settle();
  }
  go(to: RoomName | null) {
    if (to) return void this.open(to);
    if (!this.on) return;
    const { show, ui } = this;
    this.turn++;
    this.coming = false;
    this.shut();
    this.wantsRoom = null;
    this.el.hidden = true;
    document.body.classList.remove('in-studio');
    show.stay(false);
    show.handsOn(false);
    show.rehearse = false;
    show.stage(null);
    show.director.facing = show.director.playing = false;
    show.director.lift = 0;
    show.director.wide = 1;
    show.restore();
    ui.lend(null);
  }
  private shut() {
    this.room?.letGo();
    this.room?.leave();
    this.room = null;
    this.song = null;
    this.body.replaceChildren();
    this.tools.replaceChildren();
  }
  /** Go into the room as soon as the song is on stage. */
  private settle() {
    const { show } = this;
    const name = this.wantsRoom;
    if (!name || !this.on) return;
    const busy = show.phase === 'loading' || show.phase === 'between';
    // Between two songs a desk that is being played stays where it is, and says itself what comes next.
    if (busy || this.coming) return this.room?.name === 'hand' && !this.coming ? undefined : this.wait();
    if (name === 'plan' && !show.map) {
      this.ui.toast(show.track && show.duration > 15 * 60 ? 'Only songs of up to fifteen minutes can be planned.' : 'This song is not on stage yet. Try again in a moment.');
      return this.go(null);
    }
    if (this.room?.name === name && this.song === show.track) return;
    const first = this.room?.name !== name;
    this.room = this.rooms[name];
    this.song = show.track;
    if (first || !this.body.contains(this.room.body)) {
      this.body.replaceChildren(this.room.body);
      this.tools.replaceChildren(this.room.tools, this.bCam);
    }
    this.room.enter();
    this.room.render();
    this.fit();
  }
  /** The song is being learned. */
  private wait() {
    const l = this.show.learning;
    if (!this.body.contains(this.learn)) this.body.replaceChildren(this.learn);
    this.learn.querySelector('p')!.textContent = l && l.p < 0.97 && !l.track.learned ? `Learning the song first: ${Math.round(100 * l.p)}%` : 'Setting the stage…';
    this.bar.style.transform = `scaleX(${(l?.p ?? 0).toFixed(3)})`;
  }

  /** The stage belongs into the middle of what the desk leaves free. */
  fit() {
    if (!this.on) return;
    const tall = this.el.offsetHeight;
    document.documentElement.style.setProperty('--studio', `${tall}px`);
    const share = tall / Math.max(1, innerHeight);
    this.show.director.lift = Math.min(0.72, share);
    this.show.director.wide = 1 + 0.75 * Math.min(0.7, share);
  }
  private cameras() {
    const m = this.show.director.mode;
    openMenu(this.bCam, CAMS.filter((c) => c[0] !== 'free').map(([mode, label, note]) => ({ label, note, checked: mode === m, run: () => this.show.director.setMode((this.cam = mode), this.show.world.cam) })), 'Camera');
  }

  // ------------------------------------------------------------------ keys
  private key(e: KeyboardEvent, down: boolean) {
    if (!this.on) return;
    const t = e.target as HTMLElement;
    if (t.closest?.('dialog, .menu') || document.querySelector('dialog[open]')) return;
    if (t.matches?.('input:not([type="range"]):not([type="checkbox"]):not([type="color"]), select, textarea')) {
      if (down && e.key === 'Escape') t.blur();
      return;
    }
    if (this.room?.key(e, down)) return void e.preventDefault();
    if (!down || e.ctrlKey || e.metaKey || e.altKey) return;
    const { show } = this;
    const bar = show.map ? (60 / show.map.bpm) * show.map.meter : 2;
    switch (e.code) {
      case 'Space':
        if (t.matches?.('button, input')) return;
        if (!e.repeat) void show.toggle();
        break;
      case 'ArrowLeft': show.seek(show.position - bar); break;
      case 'ArrowRight': show.seek(show.position + bar); break;
      case 'Home': show.seek(0); break;
      case 'KeyM': show.set('muted', !show.settings.muted); break;
      case 'Escape': this.go(null); break;
      default: return;
    }
    e.preventDefault();
  }

  // ------------------------------------------------------------------ drawing
  /** Something about the show has changed. */
  render() {
    if (!this.on) return;
    const { show } = this;
    const live = show.source !== 'songs';
    this.title.textContent = live ? 'Live sound' : (show.track?.title ?? '');
    const k = show.track?.learned;
    this.sub.textContent = [this.wantsRoom ? NAMES[this.wantsRoom] : '', !live && k ? `${Math.round(k.bpm)} BPM` : ''].filter(Boolean).join(', ');
    const playing = show.phase === 'playing';
    setIcon(this.bPlay, live ? 'stop' : playing ? 'pause' : 'play', 26);
    this.bPlay.setAttribute('aria-label', live ? 'Stop listening' : playing ? 'Pause' : 'Play');
    this.bPlay.title = `${playing ? 'Pause' : 'Play'} (Space)`;
    this.bStart.disabled = live;
    if (live && this.wantsRoom === 'plan') return this.go(null);
    this.settle();
    if (this.room && this.song === show.track) this.room.render();
  }
  tick(dt: number) {
    if (!this.on) return;
    const { show } = this;
    const text = show.source === 'songs' && show.duration ? `${clockText(show.position)} / ${clockText(show.duration)}` : '';
    if (this.clock.textContent !== text) this.clock.textContent = text;
    if (this.body.contains(this.learn)) this.wait();
    this.room?.tick(dt);
  }
}
