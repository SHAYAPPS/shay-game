import type { SongMap } from '../../audio/analysis/types';
import type { Moment } from '../../audio/live';
import type { Show } from '../../app/Show';
import { h } from '../dom';
import { parts, SECTION, type Part } from '../timeline';

const HEARD: Record<Moment, string> = { quiet: 'Waiting for music', calm: 'Calm', groove: 'In the groove', build: 'Building up', peak: 'Full power' };

/** "Drop in 4 bars", and the beat in four little lamps: what a person at the desk needs most. */
export class Ahead {
  private readonly name = h('b', { dir: 'auto' });
  private readonly count = h('b', { class: 'count' });
  private readonly unit = h('span', null);
  private readonly now = h('span', { dir: 'auto' });
  private readonly beat = h('span', { class: 'beat', 'aria-hidden': 'true' });
  private readonly between = h('span', null);
  readonly el = h('div', { class: 'ahead', id: 'hand-ahead' }, h('p', { class: 'next' }, this.name, this.between, this.count, this.unit), h('p', { class: 'here' }, this.beat, this.now));
  private map: SongMap | null = null;
  private parts: Part[] = [];
  private said = '';
  private lit = -1;

  update(show: Show) {
    const { map, ear, sig } = show;
    if (ear) {
      const hot = ear.moment === 'peak' || ear.moment === 'build';
      this.say(HEARD[ear.moment], '', '', ear.confidence > 0.35 ? `${Math.round(ear.bpm)} BPM` : 'Finding the beat', hot);
    } else if (map && show.phase !== 'loading') this.song(show, map);
    else if (show.phase === 'between' || show.phase === 'loading') {
      const known = !!(show.track?.learned || show.track?.sheet);
      const p = show.learning?.p ?? 0;
      if (known || show.phase === 'between') this.say('Up next', '', '', show.track?.title ?? '', false);
      else this.say('Learning the song', '', '', p > 0.02 ? `${Math.round(100 * p)}%` : '', false);
    } else this.say(show.ended ? 'That was the last song' : 'Press play', '', '', '', false);
    // Without a beat to follow the lamps stay dark.
    const at = sig.playing && (!ear || ear.confidence > 0.35) ? ((Math.floor(sig.beat + 0.02) % sig.meter) + sig.meter) % sig.meter : -1;
    if (this.beat.childElementCount !== sig.meter) this.beat.replaceChildren(...Array.from({ length: sig.meter }, () => h('i', null)));
    if (at === this.lit) return;
    this.beat.children[this.lit]?.classList.remove('lit');
    this.beat.children[at]?.classList.add('lit');
    this.lit = at;
  }

  private song(show: Show, map: SongMap) {
    const t = show.position;
    const { spb } = show.sig;
    const bar = spb * map.meter;
    if (this.map !== map) {
      this.map = map;
      this.parts = parts(map);
    }
    const big = this.parts.find((q) => q.start > t + 0.05 && (q.kind === 'drop' || q.kind === 'chorus') && q.start - t < bar * 16.5);
    const next = big ?? this.parts.find((q) => q.start > t + 0.05);
    const now = this.parts.find((q) => t >= q.start && t < q.end);
    const here = now ? `${SECTION[now.kind]} now` : '';
    if (!next) return this.say(now ? SECTION[now.kind] : '', '', '', show.upNext && show.upNext !== show.track ? `Next: ${show.upNext.title}` : '', false);
    const left = next.start - t;
    const bars = Math.ceil(left / bar - 0.05);
    const last = map.steady && bars <= 1;
    // The last bar is counted down beat by beat.
    const n = !map.steady ? Math.ceil(left) : last ? Math.max(1, Math.ceil(left / spb - 0.05)) : bars;
    this.say(SECTION[next.kind], String(n), !map.steady ? 'seconds' : last ? '' : 'bars', here, !!big && bars <= 4, last);
  }
  private say(name: string, count: string, unit: string, now: string, hot: boolean, last = false) {
    const key = `${name}|${count}|${unit}|${now}|${hot}|${last}`;
    if (key === this.said) return;
    this.said = key;
    this.name.textContent = name;
    this.between.textContent = count ? 'in' : '';
    this.count.textContent = count;
    this.unit.textContent = unit;
    this.now.textContent = now;
    this.el.classList.toggle('hot', hot);
    this.el.classList.toggle('last', last && hot);
  }
}
