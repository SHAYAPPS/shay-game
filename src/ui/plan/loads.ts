import { ITEMS, itemOf, WORDS, type Item } from '../../show/catalogue';
import type { Pick } from '../../show/direct';
import { lay, room, type Moment } from '../../show/moments';
import { make, nextId, put, type Clip } from '../../show/own';
import { h } from '../dom';
import { picture, tintPaint } from '../studio/pics';
import type { Book } from './book';
import type { Laid, Load } from './carry';
import { sign } from './glyphs';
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
    face: () => scene(inside(m, book, t)),
    lay: putIn,
    show: () => tryout.scene(inside(m, book, t), 120),
    ...(best && { best: { t, lay: (clips: Clip[]) => putIn(clips, t) } }),
  };
}
/** A picture of several things at once: the lights, a strip of the colours, and the signs of all the rest. */
function scene(list: Omit<Clip, 'id'>[]): HTMLElement {
  const look = list.find((c) => c.row === 'look') ?? list.find((c) => c.row === 'wall' && c.what !== WORDS);
  const tint = list.find((c) => c.row === 'tint');
  const signs = [...new Set(list.filter((c) => c.row === 'flash' || c.row === 'fx').map((c) => c.what))];
  return h('span', { class: 'scene' },
    look ? picture(look.row, look.what) : tint ? picture('tint', tint.what, tint.c) : null,
    tint ? h('i', { class: 'strip', style: { background: tintPaint(tint.what, tint.c) } }) : null,
    signs.length ? h('span', { class: 'signs' }, signs.slice(0, 5).map((w) => sign(w))) : null,
  );
}

export const shelfOf = (test: (i: Item) => boolean) => ITEMS.filter(test);
