import type { Show } from '../app/Show';
import { KEY_NAMES } from '../audio/analysis/types';
import { chosen, ACCEPT, FIRST_LIST, type Incoming, type Playlist, type Track } from '../library/library';
import { clockText, h, icon, plural, spoken } from './dom';
import { askText, openMenu, type Item } from './menu';

export interface Desk {
  bring(files: Incoming[], into: Playlist | null): void;
  live(kind: 'mic' | 'tab'): void;
  toast(text: string, action?: { label: string; run: () => void }): void;
  /** Make a show of one's own for this song. */
  plan(t: Track): void;
}

const NEW = '+new';
const touch = () => matchMedia('(pointer: coarse)').matches;

/** The running order, printed out and taped to the stage. */
export class SetList {
  readonly el: HTMLElement;
  /** The list being looked at; not always the one that is playing. */
  viewing = FIRST_LIST;
  private readonly pick = h('select', { id: 'which-list', 'aria-label': 'Playlist' });
  private readonly sum = h('p', { class: 'sum' });
  private readonly rows = h('ol', { class: 'songs', id: 'songs' });
  private readonly none = h('p', { class: 'void' });
  private readonly search = h('input', { type: 'search', id: 'find-song', placeholder: 'Find a song', 'aria-label': 'Find a song in this list', autocomplete: 'off' });
  private readonly finder = h('div', { class: 'find', hidden: true }, icon('search', 22), this.search);
  private readonly files = h('input', { type: 'file', id: 'song-files', accept: ACCEPT, multiple: true, hidden: true });
  private readonly folder = h('input', { type: 'file', id: 'song-folder', multiple: true, hidden: true });
  private last = '';
  private dragging = false;

  constructor(private readonly show: Show, private readonly desk: Desk) {
    this.folder.setAttribute('webkitdirectory', '');
    const take = (i: HTMLInputElement) => () => {
      if (i.files?.length) desk.bring(chosen(i.files), this.list);
      i.value = '';
    };
    this.files.addEventListener('change', take(this.files));
    this.folder.addEventListener('change', take(this.folder));
    this.pick.addEventListener('change', () => void this.choose());
    this.search.addEventListener('input', () => this.render(true));
    const folders = 'webkitdirectory' in HTMLInputElement.prototype && !touch();
    const tabs = 'getDisplayMedia' in (navigator.mediaDevices ?? {}) && !('claude' in window) && !touch();
    this.el = h(
      'aside',
      { class: 'paper pop', id: 'setlist', 'aria-label': 'Set list', tabindex: '-1' },
      h('div', { class: 'sheet' },
        h('header', null,
          h('div', { class: 'pick' }, this.pick, icon('repeat', 1)),
          h('button', { type: 'button', class: 'ic', id: 'list-more', 'aria-label': 'Playlist options', onclick: (e: Event) => this.listMenu(e.currentTarget as HTMLElement) }, icon('more')),
        ),
        this.sum,
        h('div', { class: 'adds' },
          h('button', { type: 'button', class: 'pb', id: 'add-songs', onclick: () => this.browse() }, 'Add songs'),
          folders ? h('button', { type: 'button', class: 'pb line', id: 'add-folder', onclick: () => this.folder.click() }, 'Add a folder') : null,
        ),
        this.finder,
      ),
      this.none,
      this.rows,
      h('div', { class: 'live' },
        h('p', null, 'Or play along to live sound'),
        h('button', { type: 'button', id: 'live-mic', onclick: () => desk.live('mic') }, icon('mic', 20), 'Microphone'),
        tabs ? h('button', { type: 'button', id: 'live-tab', onclick: () => desk.live('tab') }, icon('tab', 20), 'Browser tab') : null,
      ),
      this.files,
      this.folder,
    );
    this.el.querySelector('.pick svg')!.replaceWith(chevron());
    this.reorder();
  }

  get list(): Playlist | null {
    return this.show.library.list(this.viewing);
  }
  browse() {
    this.files.click();
  }
  view(id: string) {
    if (this.viewing !== id) this.search.value = '';
    this.viewing = id;
    this.render(true);
  }

  private async choose() {
    const v = this.pick.value;
    if (v !== NEW) return this.view(v);
    this.pick.value = this.viewing;
    await this.create();
  }
  private async create(ids: string[] = []) {
    const name = await askText('New playlist', '', 'Create');
    if (!name) return;
    const l = this.show.library.newList(name);
    if (ids.length) this.show.library.addTo(l, ids);
    this.view(l.id);
  }

  private listMenu(at: HTMLElement) {
    const l = this.list;
    const lib = this.show.library;
    if (!l) return;
    const items: (Item | null)[] = [{ label: 'New playlist', run: () => void this.create() }, { label: 'Copy to a new playlist', run: () => void this.create([...l.tracks]) }];
    if (!l.fixed) {
      items.push(
        { label: 'Rename', run: () => void askText('Rename playlist', l.name, 'Rename').then((n) => n && lib.rename(l, n)) },
        null,
        {
          label: 'Delete playlist',
          note: 'Songs that are in no other playlist go too',
          run: () => {
            const i = lib.lists.indexOf(l);
            void lib.removeList(l);
            this.view(lib.lists[Math.max(0, i - 1)].id);
            this.desk.toast(`Deleted “${l.name}”`, { label: 'Undo', run: () => (lib.restoreList(l, i), this.view(l.id)) });
          },
        },
      );
    }
    openMenu(at, items, 'Playlist options');
  }

  private songMenu(at: HTMLElement, t: Track) {
    const l = this.list;
    const lib = this.show.library;
    if (!l) return;
    const others = lib.lists.filter((q) => !q.fixed && q !== l);
    const own = this.show.shows.get(t.id);
    const items: (Item | null)[] = [
      { label: 'Play', run: () => void this.show.play(t.id, l.id) },
      { label: 'Plan the lights', note: own ? 'Go on with your own show' : 'Make your own show for this song', run: () => this.desk.plan(t) },
      ...(own ? [own.on ? { label: 'Play the automatic show', note: 'Your own one is kept', run: () => this.show.useOwn(false, t) } : { label: 'Play my own show', run: () => this.show.useOwn(true, t) }] : []),
      { label: 'New take', note: 'Design a different show for this song', run: () => (void this.show.restage(t), this.desk.toast(`New show for “${t.title}”`)) },
      null,
      ...others.slice(0, 8).map((q) => ({ label: `Add to ${q.name}`, run: () => this.desk.toast(lib.addTo(q, [t.id]) ? `Added to ${q.name}` : `Already in ${q.name}`) })),
      { label: 'Add to a new playlist', run: () => void this.create([t.id]) },
    ];
    if (!l.fixed) {
      items.push(null, {
        label: 'Remove',
        run: () => {
          const i = l.tracks.indexOf(t.id);
          void lib.removeFrom(l, t.id);
          this.desk.toast(`Removed “${t.title}”`, { label: 'Undo', run: () => lib.putBack(l, t.id, i) });
        },
      });
    }
    openMenu(at, items, t.title);
  }

  render(force = false) {
    if (this.dragging) return;
    const { show } = this;
    const lib = show.library;
    if (!this.list) this.viewing = show.listId;
    const l = this.list;
    if (!l) return;
    const songs = l.tracks.map((id) => lib.tracks.get(id)).filter((t): t is Track => !!t);
    const here = show.listId === l.id && show.source === 'songs' ? show.track?.id : '';
    const sign = JSON.stringify([l.id, lib.lists.map((q) => [q.id, q.name]), here, show.studying, songs.map((t) => [t.id, t.title, t.artist, t.duration | 0, t.learned?.bpm, show.ownOn(t)])]);
    if (sign === this.last && !force) return;
    this.last = sign;

    this.pick.replaceChildren(...lib.lists.map((q) => h('option', { value: q.id }, q.name)), h('option', { value: NEW }, 'New playlist…'));
    this.pick.value = l.id;
    const total = songs.reduce((s, t) => s + t.duration, 0);
    this.sum.textContent = songs.length ? `${plural(songs.length, 'song')}, ${spoken(total)}${show.studying ? `. Learning ${show.studying} more` : ''}` : 'Empty';
    this.finder.hidden = songs.length < 11;
    const q = this.finder.hidden ? '' : this.search.value.trim().toLowerCase();
    const seen = q ? songs.filter((t) => `${t.title} ${t.artist} ${t.album}`.toLowerCase().includes(q)) : songs;
    this.none.hidden = seen.length > 0;
    this.none.textContent = q ? 'No song in this list matches.' : 'Drop songs or whole folders anywhere on the page, or choose files above. They stay in this browser and are never uploaded.';
    this.rows.hidden = !seen.length;
    const keep = this.rows.scrollTop;
    const focused = (document.activeElement as HTMLElement | null)?.id;
    this.rows.replaceChildren(...seen.map((t) => this.row(t, l, t.id === here, !q && !l.fixed && songs.length > 1)));
    this.rows.scrollTop = keep;
    if (focused && this.el.contains(document.getElementById(focused))) document.getElementById(focused)!.focus({ preventScroll: true });
  }

  private row(t: Track, l: Playlist, on: boolean, movable: boolean) {
    const k = t.learned;
    const li = h('li', { 'data-id': t.id, class: on ? 'on' : undefined });
    if (movable) {
      li.append(h('button', { type: 'button', class: 'ic grip', id: `grip-${t.id}`, 'aria-label': `Move ${t.title}. Use the up and down arrow keys.`, title: 'Drag to move' }, icon('grip', 20)));
    }
    li.append(
      h('button', { type: 'button', class: 'song', id: `song-${t.id}`, 'aria-current': on ? 'true' : undefined, onclick: () => void this.show.play(t.id, l.id) },
        h('b', { dir: 'auto' }, t.title),
        t.artist || this.show.ownOn(t) ? h('i', null, h('bdi', null, t.artist), this.show.ownOn(t) ? h('span', null, t.artist ? ', your own show' : 'Your own show') : null) : null,
        h('em', null, k ? `${Math.round(k.bpm)}, ${KEY_NAMES[k.key]}${k.minor ? 'm' : ''}` : '', k ? h('br', null) : null, t.duration ? clockText(t.duration) : ''),
      ),
      h('button', { type: 'button', class: 'ic', id: `more-${t.id}`, 'aria-label': `Options for ${t.title}`, onclick: (e: Event) => this.songMenu(e.currentTarget as HTMLElement, t) }, icon('more', 22)),
    );
    return li;
  }

  /** Drag songs up and down by their grip, or move them with the arrow keys. */
  private reorder() {
    this.rows.addEventListener('keydown', (e) => {
      const g = (e.target as HTMLElement).closest<HTMLElement>('.grip');
      const step = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
      if (!g || !step || !this.list) return;
      e.preventDefault();
      e.stopPropagation();
      const id = g.closest('li')!.dataset.id!;
      const i = this.list.tracks.indexOf(id);
      this.show.library.move(this.list, i, i + step);
      this.render(true);
      document.getElementById(`grip-${id}`)?.focus();
    });
    this.rows.addEventListener('pointerdown', (e) => {
      const g = (e.target as HTMLElement).closest<HTMLElement>('.grip');
      const l = this.list;
      if (!g || !l || e.button) return;
      const li = g.closest('li')!;
      const all = [...this.rows.children] as HTMLElement[];
      const from = all.indexOf(li);
      const tall = li.offsetHeight;
      const mids = all.map((q) => q.offsetTop + q.offsetHeight / 2);
      const y0 = e.clientY + this.rows.scrollTop;
      let y = e.clientY;
      let to = from;
      let raf = 0;
      this.dragging = true;
      li.classList.add('drag');
      g.setPointerCapture(e.pointerId);
      const place = () => {
        const box = this.rows.getBoundingClientRect();
        // Near the edges the list scrolls along.
        const push = y < box.top + 36 ? -7 : y > box.bottom - 36 ? 7 : 0;
        if (push) this.rows.scrollTop += push;
        const d = y + this.rows.scrollTop - y0;
        const mid = mids[from] + d;
        to = mids.reduce((n, m, i) => n + (i !== from && (i < from ? mid > m : mid >= m) ? 1 : 0), 0);
        all.forEach((q, i) => {
          if (i === from) q.style.transform = `translateY(${d}px)`;
          else q.style.transform = i > from && i <= to ? `translateY(${-tall}px)` : i < from && i >= to ? `translateY(${tall}px)` : '';
        });
        raf = requestAnimationFrame(place);
      };
      raf = requestAnimationFrame(place);
      const move = (m: PointerEvent) => (y = m.clientY);
      const up = (m: PointerEvent) => {
        cancelAnimationFrame(raf);
        g.removeEventListener('pointermove', move);
        g.removeEventListener('pointerup', up);
        g.removeEventListener('pointercancel', up);
        this.dragging = false;
        if (m.type === 'pointerup') this.show.library.move(l, from, to);
        this.render(true);
      };
      g.addEventListener('pointermove', move);
      g.addEventListener('pointerup', up);
      g.addEventListener('pointercancel', up);
    });
  }
}

function chevron() {
  const s = icon('more', 20);
  s.querySelector('path')!.setAttribute('d', 'M6 9l6 6 6-6');
  s.querySelector('path')!.setAttribute('stroke-width', '2.4');
  return s;
}
