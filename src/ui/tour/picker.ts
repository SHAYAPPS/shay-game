import { ACCEPT, chosen, type Incoming, type Track } from '../../library/library';
import { h, icon } from '../dom';
import { starRow } from './stars';

export interface Choice {
  track: Track;
  stars: number;
  /** What the crowd hopes for. */
  wish: boolean;
  /** Already in tonight's set. */
  used: boolean;
  /** 0 when nobody has counted yet. */
  bpm: number;
  /** Songs before and after it in the set that it can run into, or out of, on the beat. */
  blends: Track[];
}
/** A sheet with every song there is. Resolves to the chosen one. */
export function pickSong(choices: () => Choice[], cover: (t: Track) => string, now: string, add: (f: Incoming[]) => Promise<void>): Promise<string | null> {
  return new Promise((done) => {
    let out: string | null = null;
    const ul = h('ul', null);
    const file = h('input', { type: 'file', accept: ACCEPT, multiple: true, hidden: true });
    const paint = () => {
      ul.replaceChildren(...choices().map((c) => {
        const r = starRow(15);
        r.set(c.stars);
        const t = c.track;
        return h('li', null, h('button', { type: 'button', class: 'pick-song', 'aria-current': t.id === now ? 'true' : null, disabled: c.used && t.id !== now, onclick: () => ((out = t.id), d.close()) },
          h('img', { src: cover(t), alt: '', width: '48', height: '48', loading: 'lazy' }),
          h('span', null, h('b', { dir: 'auto' }, t.title), h('i', { dir: 'auto' }, [t.artist, c.bpm ? `${Math.round(c.bpm)} BPM` : '', c.used && t.id !== now ? 'already in your set' : c.blends.length ? `blends with “${c.blends[0].title}”` : ''].filter(Boolean).join(', '))),
          c.wish ? h('em', null, 'They hope for this') : null,
          c.stars ? r.el : h('span', { class: 'fresh' }, 'Not played yet')));
      }));
    };
    file.addEventListener('change', () => {
      const f = chosen(file.files!);
      file.value = '';
      if (f.length) void add(f).then(paint);
    });
    const d = h(
      'dialog',
      { class: 'sheet-dialog', 'aria-label': 'Choose a song' },
      h('header', null, h('h3', null, 'Choose a song'), h('button', { type: 'button', class: 'ic', 'aria-label': 'Close', onclick: () => d.close() }, icon('close'))),
      ul,
      h('footer', null, h('button', { type: 'button', class: 'pb', id: 'tour-add', onclick: () => file.click() }, 'Add your own songs'), h('p', null, 'Any MP3 becomes a show you can play.')),
      file,
    );
    d.addEventListener('close', () => {
      d.remove();
      done(out);
    });
    d.addEventListener('click', (e) => e.target === d && d.close());
    paint();
    document.body.append(d);
    d.showModal();
    ul.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' });
  });
}
