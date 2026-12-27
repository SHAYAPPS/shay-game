import type { SongMap } from '../../audio/analysis/types';
import type { Show } from '../../app/Show';
import { itemOf } from '../../show/catalogue';
import type { ShowPlan } from '../../show/types';
import { css, readable } from '../colour';
import { h } from '../dom';
import { Timeline } from '../timeline';
import { Ahead } from './ahead';
import { Takes, type Reel } from './takes';

/** The display of the desk: what comes next, where the song is, and what has been played on it so far. */
export class Strip {
  private readonly ahead = new Ahead();
  private readonly timeline = new Timeline((t) => this.show.seek(t));
  private readonly tape = h('canvas', { class: 'played', 'aria-hidden': 'true' });
  private readonly bKeep = h('button', { type: 'button', class: 'keep', id: 'hand-keep', title: 'Make a show for this song out of what you have played', onclick: () => this.takes.now && this.keep(this.takes.now) }, h('i', null), h('b', null, 'Keep as my show'));
  private readonly hint = h('p', { class: 'hint' });
  readonly el = h('div', { class: 'strip' }, this.ahead.el, h('div', { class: 'road' }, this.timeline.el, this.tape), h('div', { class: 'keeping' }, this.hint, this.bKeep));
  /** Plans without fire, for when nothing runs by itself: a dot on the timeline would be a false promise. */
  private readonly bare = new WeakMap<ShowPlan, ShowPlan>();
  private map: SongMap | null = null;
  private drawn = '';
  private soon = 0;
  private offered = true;

  constructor(private readonly show: Show, private readonly takes: Takes, private readonly keep: (r: Reel) => void) {
    // The player has one of these as well.
    this.timeline.el.id = 'hand-timeline';
    this.offer(false);
  }

  set(alone: boolean) {
    const { show } = this;
    let plan = show.plan;
    if (alone && plan) {
      if (!this.bare.has(plan)) this.bare.set(plan, { ...plan, fx: [] });
      plan = this.bare.get(plan)!;
    }
    const live = show.ear !== null;
    this.timeline.live(live);
    if (!live) this.timeline.set(show.map, plan, show.duration);
    this.map = show.map;
    this.el.classList.toggle('is-live', !this.takes.now);
  }
  tick(dt: number) {
    const { show } = this;
    // The last song has gone and the next one is on its way.
    if (!show.map && this.map) this.timeline.set((this.map = null), null, 0);
    this.ahead.update(show);
    if (show.ear) {
      const { sig } = show;
      this.timeline.feed(sig.playing ? 0.08 + 0.92 * sig.loud * (0.4 + 0.6 * sig.energy) : 0, css(readable(show.world.runner.pal.c[0], 0.42)), dt);
    } else this.timeline.update(show.position, dt);
    this.soon -= dt;
    if (this.soon > 0) return;
    this.soon = 0.25;
    // First how it works, then what happens with it.
    const hint = this.takes.now?.touched ? 'What you play is written down' : 'Tap and it stays on, hold and it goes with your finger';
    if (this.hint.textContent !== hint) this.hint.textContent = hint;
    this.offer(Takes.worth(this.takes.now));
    this.draw();
  }
  private offer(yes: boolean) {
    if (yes === this.offered) return;
    this.offered = yes;
    this.bKeep.classList.toggle('ready', yes);
    this.bKeep.disabled = !yes;
    this.hint.classList.toggle('gone', yes);
  }

  /** What has been played, as thin strips under the song: lights below, everything else above. */
  private draw() {
    const { tape } = this;
    const r = this.takes.now;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(tape.clientWidth * dpr);
    const hgt = Math.round(tape.clientHeight * dpr);
    const key = r ? `${r.track.id} ${r.n} ${w} ${this.show.hand.empty ? '' : Math.round(r.at * 4)}` : `- ${w}`;
    if (key === this.drawn || !w) return;
    this.drawn = key;
    tape.width = w;
    tape.height = hgt;
    if (!r) return;
    const g = tape.getContext('2d')!;
    const D = r.grid.map.duration;
    const half = Math.round(hgt / 2);
    for (const c of Takes.clips(r)) {
      if (c.row === 'tint') continue;
      const x = (c.t / D) * w;
      const low = c.row === 'look';
      g.fillStyle = itemOf(c.row, c.what)?.led ?? '#fff';
      g.fillRect(x, low ? half : 0, Math.max(1.5 * dpr, ((c.end - c.t) / D) * w - (low ? dpr : 0)), low ? hgt - half : half - dpr);
    }
  }
}

/** Ask somebody to choose between a few ways to go on. Resolves to null when they change their mind. */
export function choose<K extends string>(title: string, text: string, ways: [K, string, string][]): Promise<K | null> {
  return new Promise((done) => {
    let out: K | null = null;
    const d = h('dialog', { class: 'hand-ask', 'aria-label': title }, h('h3', { dir: 'auto' }, title), h('p', null, text), h('div', { class: 'ways' }, ways.map(([k, name, note], i) => h('button', { type: 'button', autofocus: i === 0, 'data-way': k, onclick: () => ((out = k), d.close()) }, h('b', null, name), h('small', null, note)))), h('div', { class: 'pair' }, h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Cancel')));
    d.addEventListener('close', () => {
      d.remove();
      done(out);
    });
    d.addEventListener('click', (e) => e.target === d && d.close());
    document.body.append(d);
    d.showModal();
  });
}
/** Titles in Hebrew must not turn the sentence around them. */
export const quoted = (title: string) => `“\u2068${title}\u2069”`;
