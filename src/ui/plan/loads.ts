import { alone, ITEMS, itemOf, WORDS, type Item } from '../../show/catalogue';
import type { Pick } from '../../show/direct';
import { lay, room, type Moment } from '../../show/moments';
import { LEAST, make, nextId, put, type Clip } from '../../show/own';
import { h } from '../dom';
import { momentPicture, picture } from '../studio/pics';
import type { Book } from './book';
import type { Laid, Load } from './carry';
import { sign } from './glyphs';
import { isBang } from './hands';
import type { Tryout } from './tryout';

/** One bang on top of the very same bang is still one bang. */
const twin = (clips: Clip[], c: Clip) => itemOf(c.row, c.what)?.shot && clips.some((q) => q.row === c.row && q.what === c.what && Math.abs(q.t - c.t) < 0.03);
const add = (clips: Clip[], c: Clip): Laid => (twin(clips, c) ? { clips, fresh: [] } : { clips: put(clips, c), fresh: [c.id] });

/** Something ready-made. `more` are the settings it comes with. */
export function itemLoad(item: Item, book: Book, tryout: Tryout, more: Partial<Clip> = {}): Load {
  // Fireworks for everybody who passes by would be too much of a good thing.
  const wait = item.row === 'fx' ? 160 : item.row === 'flash' ? 90 : 45;
  return {
    name: item.name,
    note: item.note,
    led: item.led,
    rows: [item.row],
    face: () => picture(item.row, item.what, more.c),
    lay: (clips, t) => add(clips, make(book.grid, clips, item, t, more)),
    show: () => tryout.one({ row: item.row, what: item.what, t: 0, end: 1, ...(item.what === WORDS && { text: 'Your words' }), ...more }, wait),
  };
}
/** Something the crew has thought of for this part of the song. It knows its place. */
export function pickLoad(p: Pick, book: Book, tryout: Tryout): Load {
  const { row, what, t, end, ...more } = p.clip;
  return { ...itemLoad(p.item, book, tryout, more), best: { t, lay: (clips) => add(clips, { ...p.clip, id: nextId(clips) }) } };
}

/** Everything the crew would do between two moments of the song, as one thing. It can go into another part as well. */
export function crewLoad(book: Book, tryout: Tryout, start: number, end: number): Load {
  const { grid } = book;
  const list = book.recommended.filter((c) => c.t < end - 0.05 && c.end > start + 0.05 && (alone(c.row) || c.t > start - 0.05)).map((c) => ({ ...c, t: Math.max(start, c.t), end: alone(c.row) ? Math.min(end, c.end) : c.end }));
  // A song may begin before its first beat. What starts there starts with the scene; everything else keeps its beat.
  const from = Math.ceil(grid.beat(start) - 0.05);
  const putIn = (clips: Clip[], at: number): Laid => {
    const by = at === start ? 0 : grid.beat(at) - from;
    const fresh: number[] = [];
    let next = clips;
    for (const c of list) {
      const t = Math.max(at, grid.time(grid.beat(c.t) + by));
      const to = Math.min(grid.map.duration, isBang(grid, c) ? t + c.end - c.t : grid.time(grid.beat(c.end) + by));
      const one = { ...c, id: nextId(next), t, end: to };
      if (to - t < LEAST || twin(next, one)) continue;
      next = put(next, one);
      fresh.push(one.id);
    }
    return { clips: next, fresh };
  };
  const look = list.find((c) => c.row === 'look');
  return {
    name: 'All of our picks',
    note: 'Everything we would do in this part',
    led: '#ffe14a',
    rows: [...new Set(list.map((c) => c.row))],
    face: () => h('span', { class: 'scene' }, look ? picture('look', look.what) : null, signs(list)),
    lay: putIn,
    show: () => tryout.scene(list, 120),
    best: { t: start, lay: (clips) => putIn(clips, start) },
  };
}

/** What a moment is made of, if it is put here. */
const inside = (m: Moment, book: Book, t: number) => m.make({ grid: book.grid, t, end: room(book.grid, m, t) }).filter((c) => c.end - c.t > 0.02);
/** Several things at once. `t` is where the crew would put it. */
export function momentLoad(m: Moment, book: Book, tryout: Tryout, t: number, best: boolean): Load {
  const putIn = (clips: Clip[], at: number): Laid => {
    const next = lay(book.grid, clips, m, at);
    const old = new Set(clips.map((c) => c.id));
    const list = inside(m, book, at);
    return { clips: next, fresh: next.filter((c) => !old.has(c.id) && list.some((q) => q.row === c.row && q.what === c.what && Math.abs(q.t - c.t) < 0.001)).map((c) => c.id) };
  };
  return {
    name: m.name,
    note: m.note,
    led: m.led,
    rows: [...new Set(inside(m, book, t).map((c) => c.row))],
    face: () => h('span', { class: 'scene' }, momentPicture(m.id), signs(inside(m, book, t))),
    lay: putIn,
    show: () => tryout.scene(inside(m, book, t), 120),
    ...(best && { best: { t, lay: (clips: Clip[]) => putIn(clips, t) } }),
  };
}
/** The signs of everything that goes off in a scene. */
function signs(list: Omit<Clip, 'id'>[]) {
  const all = [...new Set(list.filter((c) => c.row === 'flash' || c.row === 'fx').map((c) => c.what))];
  return all.length ? h('span', { class: 'signs' }, all.slice(0, 5).map((w) => sign(w))) : null;
}

export const shelfOf = (test: (i: Item) => boolean) => ITEMS.filter(test);
