import type { Show } from '../../app/Show';
import { clamp, hash1, lerp, sat, smooth } from '../../core/math';
import { BIG, DESK, type Lane, type Level } from '../../game/chart';
import { multiplier, STARS, STEPS, type Grade, type Happening } from '../../game/judge';
import type { Performance } from '../../game/performance';
import { h, icon } from '../dom';
import { parts, SECTION, type Part } from '../timeline';
import { starRow, type StarRow } from './stars';

export interface Button {
  name: string;
  led: string;
  key: string;
  codes: string[];
}
/** Index is the lane. */
export const BUTTONS: Record<Lane, Button> = {
  0: { name: 'Beams', led: '#49c7ff', key: 'F', codes: ['KeyF', 'ArrowDown'] },
  1: { name: 'Strobes', led: '#f6f4ef', key: 'J', codes: ['KeyJ', 'ArrowUp'] },
  2: { name: 'Lasers', led: '#46ff7a', key: 'K', codes: ['KeyK', 'ArrowRight'] },
  3: { name: 'Pyro', led: '#ff7a2e', key: 'D', codes: ['KeyD', 'ArrowLeft'] },
};
export const laneOf = (code: string): Lane | -1 => {
  for (const l of DESK) if (BUTTONS[l].codes.includes(code)) return l;
  return -1;
};
const YELLOW = '#ffe14a';
/** Seconds between a note appearing at the far end and reaching the desk. */
const LEAD: Record<Level, number> = { easy: 2.5, normal: 2.05, hard: 1.65 };
const WORD: Record<Grade, string> = { perfect: 'Perfect', great: 'Great', good: 'Good' };
const DISPLAY = '"Sofia Sans Extra Condensed Variable","Arial Narrow",Impact,sans-serif';
const TEXT = '"Sofia Sans Variable",system-ui,sans-serif';
/** How much narrower the road is at the far end. */
const FAR = 0.3;

interface Burst {
  lane: number;
  at: number;
  grade: Grade;
  seed: number;
  big: boolean;
}

/** The desk during a song: notes rolling in, the crowd, the score. */
export class Hud {
  readonly el: HTMLElement;
  /** The person wants a break. */
  onPause: () => void = () => {};
  /** What the person has already done right once; the rest comes with a few words. */
  learnt = new Set<string>();
  onLearnt: (lesson: string) => void = () => {};
  private perf: Performance | null = null;
  /** The next song of the set: its notes already roll in behind the last ones of this song. */
  private heir: Performance | null = null;
  private heirTitle = '';
  /** Points of the songs before. */
  private base = 0;
  private readonly canvas = h('canvas', { 'aria-hidden': 'true' });
  private readonly g = this.canvas.getContext('2d')!;
  private readonly title = h('h2', { dir: 'auto' });
  private readonly place = h('p', { dir: 'auto' });
  private where = '';
  private readonly soon = h('p', { class: 'next' });
  private readonly label = h('div', { class: 'song-now' }, this.title, this.place, this.soon);
  private readonly score = h('output', { class: 'score', 'aria-live': 'off' }, '0');
  private readonly stars: StarRow = starRow();
  /** How the song before went, while the next one is already playing. */
  private readonly banked = h('p', { class: 'banked', role: 'status', hidden: true });
  private bankEnd = 0;
  private readonly line = h('i', null);
  private readonly coach = h('p', { class: 'coach', role: 'status', hidden: true });
  private readonly opening = h('div', { class: 'opening', 'aria-hidden': 'true', hidden: true });
  private lesson = '';
  private lessonEnd = 0;
  private readonly bShow = h('button', { type: 'button', class: 'showtime', hidden: true }, 'Showtime', h('kbd', null, 'Space'));

  private lanes: Lane[] = [];
  private W = 0;
  private H = 0;
  private dpr = 1;
  private laneW = 100;
  /** Centre of the road, hit line, far end, vanishing point. */
  private cx = 0;
  private y0 = 0;
  private y1 = 0;
  private yv = 0;
  private tall = false;
  private touch = false;
  private lead = 2;
  private notes: HTMLCanvasElement[] = [];
  private tape: HTMLCanvasElement | null = null;
  private bursts: Burst[] = [];
  private word = { text: '', note: '', color: '', at: -9 };
  private shown = 0;
  private now = 0;
  private lampUntil = [0, 0, 0, 0];
  private missAt = -9;
  private streakAt = -9;
  private parts: Part[] = [];
  private readonly fingers = new Map<number, Lane | -1>();
  private soonText = '';

  constructor(private readonly show: Show) {
    const pause = h('button', { type: 'button', class: 'ic', id: 'pause', 'aria-label': 'Pause', title: 'Pause (Esc)', onclick: () => this.onPause() }, icon('pause', 22));
    this.el = h(
      'section',
      { class: 'hud', 'aria-label': 'The desk', hidden: true },
      this.canvas,
      h('div', { class: 'progress' }, this.line),
      h('header', null, this.label, h('div', { class: 'tally' }, h('div', null, this.score, this.stars.el, this.banked), pause)),
      this.opening,
      this.coach,
      this.bShow,
    );
    this.bShow.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.perf?.space(e.timeStamp);
    });
    this.canvas.addEventListener('pointerdown', (e) => this.finger(e, true));
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) this.canvas.addEventListener(n, (e) => this.finger(e, false));
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('resize', () => this.perf && this.layout());
  }

  get playing() {
    return this.perf !== null;
  }

  /** @param base points of the songs before */
  start(p: Performance, title: string, artist: string, place: string, base = 0) {
    this.lanes = DESK.filter((l) => p.chart.lanes.includes(l));
    this.lead = LEAD[p.chart.level];
    this.touch = matchMedia('(pointer: coarse)').matches;
    this.where = place;
    this.lesson = '';
    this.coach.hidden = true;
    this.shown = this.base = base;
    this.banked.hidden = true;
    this.bursts.length = 0;
    this.word.at = this.missAt = this.streakAt = -9;
    this.take(p, title);
    this.place.textContent = place;
    this.label.classList.remove('taking');
    this.opening.replaceChildren(h('b', { dir: 'auto' }, title), h('span', { dir: 'auto' }, artist));
    this.opening.classList.remove('gone');
    this.opening.hidden = false;
    this.el.hidden = false;
    this.layout();
    this.show.director.playing = true;
  }
  private take(p: Performance, title: string) {
    if (this.perf) this.perf.onEvent = () => {};
    this.perf = p;
    this.heir = null;
    p.onEvent = (e) => this.happen(e);
    this.title.textContent = title;
    this.stars.set(0);
    this.parts = parts(p.map);
    this.soonText = '-';
  }
  /** The next song of the set is on its way. */
  coming(p: Performance, title: string) {
    this.heir = p;
    this.heirTitle = title;
  }
  /** It has taken over. The last song's stars stay up for a moment. */
  next(p: Performance, title: string, artist: string, last: { title: string; stars: number; score: number; best: boolean }) {
    this.base += last.score;
    this.take(p, title);
    // Its name goes up on the big screen just now; here it only lights up in its corner.
    this.place.textContent = artist || this.where;
    this.label.classList.remove('taking');
    void this.label.offsetWidth;
    this.label.classList.add('taking');
    this.opening.hidden = true;
    const r = starRow(18);
    r.set(last.stars);
    this.banked.replaceChildren(h('b', { dir: 'auto' }, last.title), r.el, last.best ? h('i', null, 'Your best yet') : '');
    this.banked.hidden = false;
    this.banked.classList.remove('gone');
    this.bankEnd = this.now + 8;
  }
  stop() {
    if (this.perf) this.perf.onEvent = () => {};
    this.perf = this.heir = null;
    this.fingers.clear();
    this.coach.hidden = this.opening.hidden = true;
    this.el.hidden = true;
    this.show.director.playing = false;
    this.show.director.lift = 0;
  }

  // ------------------------------------------------------------------ hands
  /** Returns true when the key belongs to the desk. */
  key(e: KeyboardEvent, down: boolean): boolean {
    const p = this.perf;
    if (!p) return false;
    if (e.code === 'Space') {
      if (down && !e.repeat) p.space(e.timeStamp);
      return true;
    }
    const l = laneOf(e.code);
    if (l < 0) return false;
    if (!this.lanes.includes(l as Lane)) return true;
    if (down && !e.repeat) p.press(l as Lane, e.timeStamp);
    else if (!down) p.release(l as Lane, e.timeStamp);
    return true;
  }
  letGo() {
    const p = this.perf;
    if (p) for (const l of this.lanes) p.release(l, performance.now());
    this.fingers.clear();
  }
  private finger(e: PointerEvent, down: boolean) {
    const p = this.perf;
    if (!p) return;
    if (!down) {
      const l = this.fingers.get(e.pointerId);
      this.fingers.delete(e.pointerId);
      if (l !== undefined && l !== -1) p.release(l, e.timeStamp);
      return;
    }
    if (e.button) return;
    e.preventDefault();
    if (e.pointerType === 'touch') navigator.vibrate?.(8);
    // Anywhere above or below a button counts, so thumbs need not aim.
    const x = (e.clientX - this.cx) / this.laneW + this.lanes.length / 2;
    if (e.clientY < this.y1 || (e.pointerType !== 'touch' && (x < -0.6 || x > this.lanes.length + 0.6))) return;
    const l = this.lanes[clamp(Math.floor(x), 0, this.lanes.length - 1)];
    this.canvas.setPointerCapture(e.pointerId);
    this.fingers.set(e.pointerId, l);
    p.press(l, e.timeStamp, true);
  }

  private happen(e: Happening) {
    const now = this.now;
    switch (e.kind) {
      case 'hit':
        this.bursts.push({ lane: e.note.lane, at: now, grade: e.grade, seed: Math.floor(e.note.t * 97), big: e.note.lane === BIG });
        if (this.bursts.length > 12) this.bursts.shift();
        this.did(e.note.lane === BIG ? 'big' : `lane${e.note.lane}`);
        this.word = { text: e.note.lane === BIG && e.grade === 'perfect' ? 'Right on it' : WORD[e.grade], note: e.grade === 'good' ? (e.off < 0 ? 'a bit early' : 'a bit late') : '', color: e.grade === 'perfect' ? '#ffffff' : e.grade === 'great' ? '#d8f3ff' : '#cfc9bd', at: now };
        break;
      case 'miss':
        this.word = { text: 'Missed', note: '', color: '#ff7b6b', at: now };
        this.missAt = now;
        break;
      case 'held':
        this.did('hold');
        break;
      case 'streak':
        this.streakAt = now;
        break;
      case 'showtime':
        if (e.on) this.did('showtime');
        break;
    }
  }

  // ------------------------------------------------------------------ geometry
  private layout() {
    const W = (this.W = window.innerWidth);
    const H = (this.H = window.innerHeight);
    const n = this.lanes.length;
    this.tall = W < 640 || W / H < 0.82;
    this.el.classList.toggle('tall', this.tall);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(W * this.dpr);
    this.canvas.height = Math.round(H * this.dpr);
    this.cx = W / 2;
    // Two thumbs hold a phone at its sides, so there the rows reach out to them.
    this.laneW = this.tall ? Math.min(150, (W - 12) / Math.max(n, 2.6)) : this.touch ? Math.min(170, (W * 0.92) / (n + (n < 3 ? 2 : 1))) : clamp(H * 0.145, 72, 136) * (n < 3 ? 1.2 : n < 4 ? 1.08 : 1);
    this.y0 = H - (this.tall ? Math.max(118, H * 0.16) : clamp(H * 0.15, 78, 140));
    this.y1 = this.tall ? H * 0.43 : H * 0.4;
    // Lines that meet at the vanishing point: a true flat road.
    this.yv = (this.y1 - FAR * this.y0) / (1 - FAR);
    this.show.director.lift = this.tall ? 0.42 : 0.34;
    this.notes = [0, 1, 2, 3].map((l) => this.brick(BUTTONS[l as Lane].led));
    this.tape = this.strip();
  }
  /** Size at a distance, 1 at the desk. `d` is 0 at the desk and 1 at the far end; negative is behind it. */
  private size(d: number) {
    return 1 / (1 + d * (1 / FAR - 1));
  }
  private yAt(s: number) {
    return this.yv + (this.y0 - this.yv) * s;
  }

  /** One note, drawn once and then only scaled. */
  private brick(led: string): HTMLCanvasElement {
    const k = this.dpr;
    const w = this.laneW * 0.9;
    const t = Math.max(18, this.laneW * 0.27);
    const m = 14;
    const c = document.createElement('canvas');
    c.width = Math.ceil((w + m * 2) * k);
    c.height = Math.ceil((t + m * 2) * k);
    const g = c.getContext('2d')!;
    g.scale(k, k);
    g.translate(m, m);
    g.shadowColor = led;
    g.shadowBlur = 11 * k;
    g.fillStyle = led;
    g.beginPath();
    g.roundRect(1, 1, w - 2, t - 2, 5);
    g.fill();
    g.shadowBlur = 0;
    const f = g.createLinearGradient(0, 0, 0, t);
    f.addColorStop(0, 'rgb(255 255 255 / 0.55)');
    f.addColorStop(0.35, 'rgb(255 255 255 / 0.05)');
    f.addColorStop(1, 'rgb(0 0 0 / 0.42)');
    g.fillStyle = f;
    g.fill();
    // The lens: a bright line that is easy to aim with.
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.roundRect(w * 0.2, t * 0.5 - 2.5, w * 0.6, 5, 2.5);
    g.fill();
    g.strokeStyle = 'rgb(8 8 8 / 0.55)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.roundRect(1, 1, w - 2, t - 2, 5);
    g.stroke();
    return c;
  }
  /** A strip of yellow tape right across the desk, for the big moments. */
  private strip(): HTMLCanvasElement {
    const k = this.dpr;
    const w = this.laneW * this.lanes.length;
    const t = Math.max(26, this.laneW * 0.36);
    const m = 16;
    const c = document.createElement('canvas');
    c.width = Math.ceil((w + m * 2) * k);
    c.height = Math.ceil((t + m * 2) * k);
    const g = c.getContext('2d')!;
    g.scale(k, k);
    g.translate(m, m);
    g.shadowColor = YELLOW;
    g.shadowBlur = 15 * k;
    g.fillStyle = YELLOW;
    g.beginPath();
    g.roundRect(0, 0, w, t, 3);
    g.fill();
    g.shadowBlur = 0;
    g.save();
    g.clip();
    g.fillStyle = '#17150c';
    for (const side of [0, 1]) for (let i = -1; i < 3; i++) {
      const x = side ? w - 12 - i * 22 : 12 + i * 22;
      const q = side ? -1 : 1;
      g.beginPath();
      g.moveTo(x - 6 * q, t);
      g.lineTo(x + 5 * q, t);
      g.lineTo(x + 5 * q + t * 0.5 * q, 0);
      g.lineTo(x - 6 * q + t * 0.5 * q, 0);
      g.fill();
    }
    const f = g.createLinearGradient(0, 0, 0, t);
    f.addColorStop(0, 'rgb(255 255 255 / 0.5)');
    f.addColorStop(0.4, 'rgb(255 255 255 / 0)');
    f.addColorStop(1, 'rgb(120 80 0 / 0.35)');
    g.fillStyle = f;
    g.fillRect(0, 0, w, t);
    g.restore();
    const text = this.touch ? 'Tap' : 'Space';
    g.font = `900 ${t * 0.98}px ${DISPLAY}`;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    const tw = g.measureText(text).width + 22;
    g.fillStyle = YELLOW;
    g.fillRect((w - tw) / 2, 1, tw, t - 2);
    g.fillStyle = '#17150c';
    g.fillText(text, w / 2, t * 0.82);
    return c;
  }

  // ------------------------------------------------------------------ every frame
  tick(dt: number) {
    const p = this.perf;
    if (!p) return;
    this.now += dt;
    const J = p.judge;
    // Points roll up like on a counter.
    const total = this.base + J.score;
    this.shown += (total - this.shown) * (1 - Math.exp(-dt * 11));
    const s = Math.round(total - this.shown < 1 ? total : this.shown).toLocaleString('en-US');
    if (this.score.textContent !== s) this.score.textContent = s;
    this.stars.set(progress(J.share));
    this.line.style.transform = `scaleX(${sat((p.t - p.begin) / ((p.end ?? p.map.duration) - p.begin)).toFixed(4)})`;
    const offer = J.full && !J.showing;
    if (this.bShow.hidden === offer) this.bShow.hidden = !offer;
    this.ahead(p);
    this.teach(p);
    // The title makes way for the first notes and for the words that explain them.
    if (!this.opening.classList.contains('gone') && (p.t > -0.6 || this.lesson)) this.opening.classList.add('gone');
    if (!this.banked.hidden && this.now > this.bankEnd) {
      this.banked.classList.add('gone');
      this.place.textContent = this.where;
      if (this.now > this.bankEnd + 0.7) this.banked.hidden = true;
    }
    this.draw(p);
  }

  // ------------------------------------------------------------------ first steps
  private did(lesson: string) {
    if (this.learnt.has(lesson)) return;
    this.learnt.add(lesson);
    this.onLearnt(lesson);
    // Leave the words up for a moment, or they vanish while being read.
    if (this.lesson === lesson) this.lessonEnd = Math.min(this.lessonEnd, this.now + 0.7);
  }
  /** The first note of every kind comes with a few words. */
  private teach(p: Performance) {
    if (this.lesson && this.now > this.lessonEnd) {
      this.lesson = '';
      this.coach.hidden = true;
    }
    if (this.lesson) return;
    const J = p.judge;
    const say = (id: string, until: number, led: string, ...words: (Node | string)[]) => {
      this.lesson = id;
      this.lessonEnd = this.now + until;
      this.coach.replaceChildren(...words);
      this.coach.style.setProperty('--led', led);
      this.coach.hidden = false;
    };
    const key = (k: string) => h('kbd', null, k);
    if (J.full && !this.learnt.has('showtime')) {
      say('showtime', 7, YELLOW, 'The crowd is boiling. ', ...(this.touch ? ['Tap “Showtime”'] : ['Press ', key('Space')]), ' for double points.');
      return;
    }
    for (let i = lowerNote(J.notes, p.t); i < J.notes.length; i++) {
      const n = J.notes[i];
      const ahead = n.t - p.t;
      if (ahead > this.lead) break;
      if (ahead < 0.5 || J.state[i]) continue;
      const until = ahead + 0.5;
      if (n.lane === BIG) {
        if (this.learnt.has('big')) continue;
        return this.touch ? say('big', until, YELLOW, 'Yellow tape: tap any button when it lands.') : say('big', until, YELLOW, 'Yellow tape: press ', key('Space'), ' when it lands.');
      }
      const b = BUTTONS[n.lane];
      if (!this.learnt.has(`lane${n.lane}`))
        return this.touch ? say(`lane${n.lane}`, until, b.led, `Tap “${b.name}” when the note lands on it.`) : say(`lane${n.lane}`, until, b.led, 'Press ', key(b.key), ` for ${b.name.toLowerCase()} when the note lands.`);
      if (n.end > n.t && !this.learnt.has('hold'))
        return say('hold', until + n.end - n.t, b.led, 'A long one: ', ...(this.touch ? ['keep your finger down'] : ['hold ', key(b.key)]), ' until the end.');
    }
  }

  /** What the song does next. */
  private ahead({ t, map: m, end }: Performance) {
    const bar = (60 / m.bpm) * m.meter;
    const next = this.parts.find((q) => q.start > t + 0.05 && (q.kind === 'drop' || q.kind === 'chorus') && q.start - t < bar * 8.5 && !(end && q.start > end - 1));
    const count = (at: number) => {
      const bars = Math.ceil((at - t) / bar - 0.05);
      return bars > 1 ? `in ${bars} bars` : 'in one bar';
    };
    let text = '';
    if (next) text = `${SECTION[next.kind]} ${count(next.start)}`;
    else if (this.heir && end && end - t < bar * 8.5) text = `${this.heirTitle} ${count(end)}`;
    else {
      const now = this.parts.find((q) => t >= q.start && t < q.end);
      if (now) text = SECTION[now.kind];
    }
    if (text === this.soonText) return;
    this.soonText = text;
    this.soon.textContent = text;
    this.soon.classList.toggle('hot', / in /.test(text));
  }

  private draw(p: Performance) {
    const { g, W, H, dpr, cx, y0, y1, laneW } = this;
    const n = this.lanes.length;
    const J = p.judge;
    const safe = this.show.settings.safe;
    const half = (laneW * n) / 2;
    const foot = Math.min(H, y0 + (this.tall ? H - y0 : 92));
    const showing = J.showing;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);

    const X = (u: number, s: number) => cx + (u - n / 2) * laneW * s;
    const sFoot = (foot - this.yv) / (y0 - this.yv);
    const quad = (u0: number, u1: number, sa: number, sb: number) => {
      const a = this.yAt(sa);
      const b = this.yAt(sb);
      g.beginPath();
      g.moveTo(X(u0, sa), a);
      g.lineTo(X(u1, sa), a);
      g.lineTo(X(u1, sb), b);
      g.lineTo(X(u0, sb), b);
      g.closePath();
    };

    // ---------------------------------------------------------- the road
    let f = g.createLinearGradient(0, y1, 0, foot);
    f.addColorStop(0, 'rgb(9 9 10 / 0)');
    f.addColorStop(0.16, 'rgb(9 9 10 / 0.5)');
    f.addColorStop(0.55, 'rgb(9 9 10 / 0.8)');
    f.addColorStop(1, 'rgb(9 9 10 / 0.9)');
    quad(0, n, FAR, sFoot);
    g.fillStyle = f;
    g.fill();
    if (showing) {
      const w = 0.12 + (safe ? 0 : 0.08 * Math.max(0, 1 - ((this.show.sig.beat % 1) + 1) % 1));
      f = g.createLinearGradient(0, y1, 0, foot);
      f.addColorStop(0, 'rgb(255 225 74 / 0)');
      f.addColorStop((y0 - y1) / (foot - y1), `rgb(255 225 74 / ${w * 1.6})`);
      f.addColorStop(1, `rgb(255 225 74 / ${w * 0.5})`);
      g.fillStyle = f;
      g.fill();
    }
    // A finger on a button lights its lane.
    this.lanes.forEach((l, i) => {
      if (p.isDown(l)) this.lampUntil[l] = this.now + 0.09;
      const a = sat((this.lampUntil[l] - this.now) / 0.09);
      if (a <= 0) return;
      const G = g.createLinearGradient(0, lerp(y0, y1, 0.75), 0, y0);
      G.addColorStop(0, tint(BUTTONS[l].led, 0));
      G.addColorStop(1, tint(BUTTONS[l].led, 0.42 * a));
      quad(i, i + 1, lerp(1, FAR, 0.75), 1);
      g.fillStyle = G;
      g.fill();
    });
    // Beats and bars roll towards you. In a set the beats of the next song follow right behind.
    const heir = this.heir && this.heir.t > this.heir.begin - this.lead ? this.heir : null;
    const lines = ({ t, map }: Performance, from: number, to: number) => {
      const beats = map.beats;
      for (let i = lower(beats, Math.max(from - 0.02, t - 0.3)); i < beats.length && beats[i] < to; i++) {
        const d = (beats[i] - t) / this.lead;
        if (d > 1) break;
        const s = this.size(d);
        const y = this.yAt(s);
        if (y > foot) continue;
        const bar = (i - map.downbeat) % map.meter === 0;
        g.strokeStyle = `rgb(246 244 239 / ${(bar ? 0.34 : 0.12) * smooth(1, 0.7, d)})`;
        g.lineWidth = (bar ? 2.2 : 1.2) * s;
        g.beginPath();
        g.moveTo(X(0, s), y);
        g.lineTo(X(n, s), y);
        g.stroke();
      }
    };
    lines(p, p.begin, heir ? p.end! - 0.05 : 1e9);
    if (heir) lines(heir, heir.begin, 1e9);
    f = g.createLinearGradient(0, y1, 0, y0);
    f.addColorStop(0, 'rgb(246 244 239 / 0)');
    f.addColorStop(1, 'rgb(246 244 239 / 0.24)');
    g.strokeStyle = f;
    g.lineWidth = 1.2;
    for (let q = 1; q < n; q++) line(g, X(q, FAR), y1, X(q, 1), y0);
    // The edges carry the colours of the rig and burn brighter as the crowd warms up.
    const pal = this.show.world.runner.pal.c;
    const mood = J.crowd;
    const hurt = sat(1 - (this.now - this.missAt) / 0.3);
    const edge = hurt > 0.3 ? '#ff5a4e' : showing ? YELLOW : rgb(pal[0], 0.35);
    for (const [u, k] of [[0, -1], [n, 1]] as const) {
      f = g.createLinearGradient(0, y1, 0, foot);
      f.addColorStop(0, tint(edge, 0));
      f.addColorStop(1, tint(edge, 0.55 + 0.45 * mood));
      g.strokeStyle = f;
      g.lineWidth = 3 + 2 * mood;
      line(g, X(u, FAR) + k, y1, X(u, sFoot) + k * 2, foot);
    }

    // ---------------------------------------------------------- notes, far ones first
    if (heir) this.roll(heir, showing);
    this.roll(p, showing);

    // ---------------------------------------------------------- the desk
    this.lanes.forEach((l, u) => this.pad(u, l, p));
    this.flares(p);
    this.meters(p, half, foot);
    this.words(p);
  }

  /** All notes of one song that are in view. */
  private roll({ judge: J, t }: Performance, showing: boolean) {
    const N = J.notes;
    let last = N.length - 1;
    const horizon = t + this.lead;
    let a0 = 0;
    // Everything in view, including long notes that began a while ago.
    {
      let lo = 0;
      let hi = N.length;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (N[m].t < t - 9) lo = m + 1;
        else hi = m;
      }
      a0 = lo;
    }
    while (last >= 0 && N[last].t > horizon) last--;
    for (let q = last; q >= a0; q--) {
      const o = N[q];
      const st = J.state[q];
      if (o.lane === BIG) {
        if (st >= 2 && st !== 3) continue;
        this.bigNote(o.t - t, st === 3);
        continue;
      }
      const u = this.lanes.indexOf(o.lane);
      if (u < 0) continue;
      if (o.end > o.t) {
        if (o.end < t - 0.05 || st === 2) continue;
        this.ribbon(u, BUTTONS[o.lane].led, st === 1 ? 0 : o.t - t, o.end - t, st, showing);
        if (st !== 0) continue;
      }
      if (st === 1 || st === 2) continue;
      this.tapNote(u, o.lane, o.t - t, st === 3);
    }
  }

  private tapNote(u: number, lane: Lane, ahead: number, gone: boolean) {
    const { g, cx, laneW } = this;
    const d = ahead / this.lead;
    const s = this.size(Math.max(d, -0.16));
    const y = this.yAt(s);
    const img = this.notes[lane];
    const w = (img.width / this.dpr) * s;
    const ht = (img.height / this.dpr) * s ** 1.15;
    const x = cx + (u + 0.5 - this.lanes.length / 2) * laneW * s;
    g.globalAlpha = gone ? 0.22 * sat(1 + ahead / 0.4) : smooth(1, 0.84, d);
    if (g.globalAlpha > 0.01) g.drawImage(img, x - w / 2, y - ht / 2, w, ht);
    g.globalAlpha = 1;
  }
  private bigNote(ahead: number, gone: boolean) {
    const { g, cx } = this;
    const d = ahead / this.lead;
    if (d > 1 || ahead < -0.5) return;
    const s = this.size(Math.max(d, -0.16));
    const img = this.tape!;
    const w = (img.width / this.dpr) * s;
    const ht = (img.height / this.dpr) * s ** 1.1;
    g.globalAlpha = gone ? 0.2 * sat(1 + ahead / 0.4) : smooth(1, 0.84, d);
    g.drawImage(img, cx - w / 2, this.yAt(s) - ht / 2, w, ht);
    g.globalAlpha = 1;
  }
  private ribbon(u: number, led: string, from: number, to: number, state: number, showing: boolean) {
    const { g, cx, laneW } = this;
    const n = this.lanes.length;
    const sa = this.size(clamp(from / this.lead, -0.16, 1));
    const sb = this.size(clamp(to / this.lead, -0.16, 1));
    if (sa <= sb) return;
    const X = (v: number, s: number) => cx + (v - n / 2) * laneW * s;
    const ya = this.yAt(sa);
    const yb = this.yAt(sb);
    const on = state === 1;
    const col = showing && on ? YELLOW : led;
    const wob = on ? 0.03 * Math.sin(this.now * 26) : 0;
    const strip = (m: number) => {
      g.beginPath();
      g.moveTo(X(u + m, sa), ya);
      g.lineTo(X(u + 1 - m, sa), ya);
      g.lineTo(X(u + 1 - m, sb), yb);
      g.lineTo(X(u + m, sb), yb);
      g.closePath();
    };
    const a = state === 3 ? 0.1 : on ? 0.72 : 0.42;
    const f = g.createLinearGradient(0, yb, 0, ya);
    f.addColorStop(0, tint(col, a * (to > this.lead ? 0 : 0.75)));
    f.addColorStop(0.35, tint(col, a * 0.8));
    f.addColorStop(1, tint(col, a));
    strip(0.2 - wob);
    g.fillStyle = f;
    g.fill();
    if (state !== 3) {
      strip(0.43);
      g.fillStyle = `rgb(255 255 255 / ${on ? 0.9 : 0.4})`;
      g.fill();
    }
    if (to < this.lead) {
      // Where to let go.
      g.fillStyle = tint(col, state === 3 ? 0.15 : 0.95);
      const w = laneW * sb * 0.7;
      g.beginPath();
      g.roundRect(X(u + 0.5, sb) - w / 2, yb - 2.5 * sb, w, 5 * sb, 2);
      g.fill();
    }
  }

  /** A key like the ones on the lighting desk. */
  private pad(u: number, l: Lane, p: Performance) {
    const { g, cx, y0, laneW } = this;
    const n = this.lanes.length;
    const b = BUTTONS[l];
    const down = p.isDown(l);
    const held = p.judge.held(l) >= 0;
    const w = laneW * 0.93;
    const ht = this.tall ? Math.min(92, laneW * 0.86) : laneW * 0.52;
    const x = cx + (u + 0.5 - n / 2) * laneW - w / 2;
    const y = y0 - ht * 0.3 + (down ? 3 : 0);
    // Aim here.
    g.fillStyle = '#131211';
    g.beginPath();
    g.roundRect(x, y0 - ht * 0.3 + 4, w, ht, 7);
    g.fill();
    const f = g.createLinearGradient(0, y, 0, y + ht);
    f.addColorStop(0, down ? '#5b5753' : '#403d3a');
    f.addColorStop(1, down ? '#474340' : '#2b2927');
    g.fillStyle = f;
    g.beginPath();
    g.roundRect(x, y, w, ht, 7);
    g.fill();
    g.strokeStyle = down ? 'rgb(255 255 255 / 0.4)' : 'rgb(255 255 255 / 0.14)';
    g.lineWidth = 1;
    g.stroke();
    const lit = down || held;
    g.save();
    if (lit) {
      g.shadowColor = b.led;
      g.shadowBlur = 18 * this.dpr;
    }
    g.fillStyle = b.led;
    g.globalAlpha = lit ? 1 : 0.62;
    g.beginPath();
    g.roundRect(x + w * 0.13, y0 - 3 + (down ? 3 : 0), w * 0.74, 6, 3);
    g.fill();
    g.restore();
    g.globalAlpha = 1;
    g.textAlign = 'center';
    g.fillStyle = '#f6f4ef';
    const mid = x + w / 2;
    if (this.touch) {
      g.font = `650 ${clamp(laneW * 0.16, 13, 18)}px ${TEXT}`;
      g.textBaseline = 'middle';
      g.fillText(b.name, mid, y + ht * 0.68);
    } else {
      const k = clamp(laneW * 0.25, 18, 32);
      g.font = `800 ${k}px ${DISPLAY}`;
      g.textBaseline = 'middle';
      g.fillText(b.key, mid, y + ht * 0.62);
      g.font = `600 ${clamp(laneW * 0.125, 12, 16)}px ${TEXT}`;
      g.fillStyle = 'rgb(246 244 239 / 0.78)';
      g.fillText(b.name, mid, y0 - ht * 0.3 + ht + 17);
    }
  }

  private flares(p: Performance) {
    const { g, cx, y0, laneW } = this;
    const n = this.lanes.length;
    const safe = this.show.settings.safe;
    g.save();
    g.globalCompositeOperation = 'lighter';
    this.bursts = this.bursts.filter((b) => this.now - b.at < 0.55);
    for (const b of this.bursts) {
      const q = this.now - b.at;
      const good = b.grade === 'good';
      const us = b.big ? this.lanes.map((_, i) => i) : [this.lanes.indexOf(b.lane as Lane)];
      for (const u of us) {
        const led = b.big ? YELLOW : BUTTONS[b.lane as Lane].led;
        const x = cx + (u + 0.5 - n / 2) * laneW;
        const e = 1 - q / 0.32;
        if (e > 0) {
          // A column of light over the button.
          const up = laneW * (good ? 0.9 : 1.7);
          const f = g.createLinearGradient(0, y0 - up, 0, y0);
          f.addColorStop(0, tint(led, 0));
          f.addColorStop(1, tint(led, (good ? 0.35 : 0.62) * e * e));
          g.fillStyle = f;
          g.fillRect(x - laneW * 0.42, y0 - up, laneW * 0.84, up);
          // A ring running outwards on the road.
          const r = laneW * (0.34 + 0.5 * (1 - e * e));
          g.strokeStyle = tint(good ? led : '#ffffff', 0.9 * e);
          g.lineWidth = 3.5 * e + 0.5;
          g.beginPath();
          g.ellipse(x, y0, r, r * 0.42, 0, 0, Math.PI * 2);
          g.stroke();
          if (b.grade === 'perfect' && !safe) {
            g.fillStyle = `rgb(255 255 255 / ${0.75 * e * e})`;
            g.beginPath();
            g.ellipse(x, y0, laneW * 0.4 * e, laneW * 0.15 * e, 0, 0, Math.PI * 2);
            g.fill();
          }
        }
        // Sparks jump off the button.
        if (!good) {
          const k = b.grade === 'perfect' ? 11 : 6;
          for (let i = 0; i < k; i++) {
            const r1 = hash1(b.seed * 1.7 + i * 3.1 + u);
            const r2 = hash1(b.seed * 0.9 + i * 7.7 + u * 5);
            const vx = (r1 - 0.5) * laneW * 3.2;
            const vy = -laneW * (1.7 + 2.6 * r2);
            const px = x + vx * q;
            const py = y0 + vy * q + laneW * 6.5 * q * q;
            const a = sat(1 - q / (0.3 + 0.25 * r2));
            g.fillStyle = tint(i & 1 ? '#ffffff' : led, a);
            const sz = 1.5 + 2.4 * r1;
            g.fillRect(px, py, sz, sz);
          }
        }
      }
    }
    // A held note throws sparks as long as it is held.
    this.lanes.forEach((l, u) => {
      if (p.judge.held(l) < 0) return;
      const x = cx + (u + 0.5 - n / 2) * laneW;
      for (let i = 0; i < 9; i++) {
        const c = this.now * 2.6 + i / 9;
        const q = c - Math.floor(c);
        const r1 = hash1(Math.floor(c) * 3.3 + i * 9.1);
        const r2 = hash1(Math.floor(c) * 5.9 + i * 2.3);
        g.fillStyle = tint(i & 1 ? '#ffffff' : BUTTONS[l].led, 1 - q);
        g.fillRect(x + (r1 - 0.5) * laneW * (0.4 + 1.3 * q), y0 - laneW * (0.4 + 0.9 * r2) * q + laneW * 0.8 * q * q, 2.6, 2.6);
      }
    });
    g.restore();
  }

  /** The crowd as a column of lamps, and what the streak is worth. */
  private meters(p: Performance, half: number, foot: number) {
    const { g, cx, y0 } = this;
    const J = p.judge;
    const v = p.touch.crowd > J.crowd ? J.crowd : lerp(J.crowd, p.touch.crowd, 0.4);
    const full = J.full || J.showing;
    const pulse = full && !this.show.settings.safe ? 0.72 + 0.28 * Math.cos(this.show.sig.beat * Math.PI * 2) : 1;
    const seg = (i: number, n: number) => (full ? YELLOW : i / n < 0.25 ? '#ff5a4e' : i / n < 0.55 ? '#ffb347' : '#8cf26b');
    if (this.tall) {
      const n = 28;
      const x0 = 14;
      const w = (this.W - 28) / n;
      const y = this.y1 - 26;
      for (let i = 0; i < n; i++) {
        const on = i < Math.round(v * n) || J.showing;
        g.fillStyle = on ? tint(seg(i, n), 0.95 * pulse) : 'rgb(9 9 10 / 0.6)';
        g.beginPath();
        g.roundRect(x0 + i * w, y, w - 3, 9, 2);
        g.fill();
      }
      g.textAlign = 'left';
      g.textBaseline = 'alphabetic';
      g.font = `650 15px ${TEXT}`;
      this.shade(() => {
        g.fillStyle = '#f6f4ef';
        g.fillText('Crowd', x0, y - 8);
        const m = J.times;
        g.textAlign = 'right';
        g.font = `900 30px ${DISPLAY}`;
        g.fillStyle = J.showing ? YELLOW : '#f6f4ef';
        g.fillText(m > 1 ? `×${m}` : '', this.W - 14, y - 7);
        if (J.streak > 4) {
          g.font = `650 15px ${TEXT}`;
          g.fillStyle = '#f6f4ef';
          g.fillText(`${J.streak} in a row`, this.W - (m > 1 ? 54 : 14), y - 8);
        }
      });
      return;
    }
    const n = 17;
    const hh = clamp(this.H * 0.0155, 10, 15);
    const wide = clamp(this.H * 0.045, 30, 44);
    const s = 0.87;
    const x0 = cx - half - clamp(this.W * 0.03, 26, 46) - wide;
    const base = y0 + 14;
    for (let i = 0; i < n; i++) {
      const on = i < Math.round(v * n) || J.showing;
      const y = base - (i + 1) * hh;
      g.fillStyle = on ? tint(seg(i, n), 0.95 * pulse) : 'rgb(9 9 10 / 0.62)';
      g.beginPath();
      g.roundRect(x0, y, wide, hh - 3.5, 2);
      g.fill();
      if (!on) {
        g.strokeStyle = 'rgb(246 244 239 / 0.16)';
        g.lineWidth = 1;
        g.stroke();
      }
    }
    void s;
    void foot;
    this.shade(() => {
      g.textAlign = 'center';
      g.textBaseline = 'alphabetic';
      g.font = `650 16px ${TEXT}`;
      g.fillStyle = '#f6f4ef';
      g.fillText('Crowd', x0 + wide / 2, base + 20);
      // Streak and multiplier on the other side.
      const x = cx + half + clamp(this.W * 0.03, 26, 46);
      const m = J.times;
      const pop = 1 + 0.35 * sat(1 - (this.now - this.streakAt) / 0.3);
      g.textAlign = 'left';
      if (m > 1) {
        g.save();
        g.translate(x, base - 24);
        g.scale(pop, pop);
        g.font = `900 ${clamp(this.H * 0.085, 54, 86)}px ${DISPLAY}`;
        g.fillStyle = J.showing ? YELLOW : '#f6f4ef';
        g.fillText(`×${m}`, 0, 0);
        g.restore();
      }
      if (J.streak > 4) {
        g.font = `650 16px ${TEXT}`;
        g.fillStyle = '#f6f4ef';
        g.fillText(`${J.streak} in a row`, x, base);
        const next = STEPS.find((q) => q > J.streak);
        if (next) {
          const prev = STEPS[multiplier(J.streak) - 2] ?? 0;
          g.fillStyle = 'rgb(246 244 239 / 0.28)';
          g.fillRect(x, base + 9, 92, 4);
          g.fillStyle = '#f6f4ef';
          g.fillRect(x, base + 9, (92 * (J.streak - prev)) / (next - prev), 4);
        }
      }
    });
  }
  /** Words over a bright stage need a shadow. */
  private shade(f: () => void) {
    const g = this.g;
    g.save();
    g.shadowColor = 'rgb(0 0 0 / 0.85)';
    g.shadowBlur = 8 * this.dpr;
    f();
    g.restore();
  }

  private words(p: Performance) {
    const { g, cx, y0, laneW } = this;
    const q = this.now - this.word.at;
    if (q > 0.6 || !this.word.text) return;
    const pop = 1 + 0.25 * sat(1 - q / 0.1);
    const a = sat((0.6 - q) / 0.3);
    const y = y0 - laneW * (this.word.note ? 0.62 : 0.5);
    g.save();
    g.globalAlpha = a;
    g.shadowColor = 'rgb(0 0 0 / 0.9)';
    g.shadowBlur = 10 * this.dpr;
    g.translate(cx, y);
    g.scale(pop, pop);
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.font = `800 ${clamp(this.H * 0.045, 27, 38)}px ${DISPLAY}`;
    g.fillStyle = this.word.color;
    g.fillText(this.word.text, 0, 0);
    if (this.word.note) {
      g.font = `600 15px ${TEXT}`;
      g.fillText(this.word.note, 0, 19);
    }
    g.restore();
    void p;
  }
}

/** Stars as a running number: 2.4 is two stars and a bit of the third. */
export function progress(share: number): number {
  let prev = 0;
  for (let i = 0; i < STARS.length; i++) {
    if (share < STARS[i]) return i + (share - prev) / (STARS[i] - prev);
    prev = STARS[i];
  }
  return 5;
}

const memo = new Map<string, string>();
/** A hex colour with some transparency. */
function tint(hex: string, a: number): string {
  let c = memo.get(hex);
  if (!c) {
    const m = /^#(..)(..)(..)$/.exec(hex);
    c = m ? `${parseInt(m[1], 16)} ${parseInt(m[2], 16)} ${parseInt(m[3], 16)}` : hex;
    memo.set(hex, c);
  }
  return `rgb(${c} / ${a.toFixed(3)})`;
}
/** A lamp colour (linear light) as something a page can show, never darker than `least`. */
function rgb(c: readonly number[], least: number): string {
  const m = Math.max(c[0], c[1], c[2], 1e-3);
  const q = c.map((v) => Math.round(255 * Math.max(least * 0.5, (v / m) ** (1 / 2.2))));
  return `${q[0]} ${q[1]} ${q[2]}`;
}
function line(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number) {
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1, y1);
  g.stroke();
}
/** First index whose value is at least `t`. */
function lowerNote(a: { t: number }[], t: number) {
  let lo = 0;
  let hi = a.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (a[m].t < t) lo = m + 1;
    else hi = m;
  }
  return lo;
}
function lower(a: Float32Array, t: number) {
  let lo = 0;
  let hi = a.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (a[m] < t) lo = m + 1;
    else hi = m;
  }
  return lo;
}
