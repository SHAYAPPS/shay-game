import type { SongMap } from '../../audio/analysis/types';
import { itemOf, ITEMS, type Item } from '../../show/catalogue';
import { recommend } from '../../show/direct';
import type { ShowPlan } from '../../show/types';

/** Ten looks at a time, one for each key from Q to P. */
export const TEN = 10;
export interface Bank {
  id: string;
  name: string;
  /** The same in more words. */
  note: string;
  looks: Item[];
}
const from = (...shelves: string[]) => shelves.flatMap((s) => ITEMS.filter((i) => i.row === 'look' && i.shelf === s));
/** Eleven big moments do not fit on ten keys. This one dances to the bass, so it sits well with the grooves. */
const MOVED = 'Equaliser';
/** Every look there is, always in the same places. */
export const BANKS: Bank[] = [
  { id: 'big', name: 'Big', note: 'Big moments', looks: from('Big moments').filter((i) => i.what !== MOVED) },
  { id: 'groove', name: 'Grooves', note: 'Grooves, and looks that build up', looks: [...from('Grooves'), itemOf('look', MOVED)!, ...from('Building up')] },
  { id: 'calm', name: 'Calm', note: 'Calm looks, for starts and ends too', looks: from('Calm', 'Start and end') },
];

/** How many of a kind belong on the first bank, from quiet on the left to loud on the right. */
const MIX: [shelves: string[], many: number][] = [[['Calm', 'Start and end'], 3], [['Grooves'], 3], [['Building up'], 1], [['Big moments'], 3]];
const place = (i: Item) => MIX.findIndex(([s]) => s.includes(i.shelf));

/** A good mix for this very song: what the crew would use for it, the looks with the most time on stage first. */
export function songBank(map: SongMap | null, auto: ShowPlan | null): Bank {
  const time = new Map<string, number>();
  if (map && auto) for (const c of recommend(map, auto)) if (c.row === 'look') time.set(c.what, (time.get(c.what) ?? 0) + c.end - c.t);
  const asked = [...time].sort((a, b) => b[1] - a[1]).map(([what]) => itemOf('look', what)).filter((i): i is Item => !!i);
  const any = ITEMS.filter((i) => i.row === 'look' && i.what !== 'Only screens' && !asked.includes(i));
  const out: Item[] = [];
  const add = (list: Item[], many: number) => {
    for (const i of list) if (many > 0 && out.length < TEN && !out.includes(i)) (out.push(i), many--);
    return many;
  };
  // First what was asked for, then others of the same kind; what is still free goes to whatever the song uses most.
  MIX.forEach(([shelves, many]) => add(any.filter((i) => shelves.includes(i.shelf)), add(asked.filter((i) => shelves.includes(i.shelf)), many)));
  add(asked, TEN);
  add(any, TEN);
  return { id: 'song', name: map ? 'This song' : 'A mix', note: map ? 'A good mix for this song' : 'A good mix for any music', looks: out.sort((a, b) => place(a) - place(b)) };
}
