import { readShow, type Clip, type OwnShow } from '../show/own';
import { Shelf } from './kept';
import type { Store } from './store';

/** The shows somebody has planned, one for each song. */
export class Shows {
  private readonly all = new Map<string, OwnShow>();
  private readonly shelf = new Shelf('shows', (x, first) => this.found(x, first));
  private readonly store: Store;
  private soon = 0;
  private readonly changed = new Set<string>();
  /** A show has changed, here or on another device. */
  onChange: (id: string, elsewhere: boolean) => void = () => {};

  constructor(store: Store) {
    this.store = store;
  }
  async open() {
    for (const x of (await this.store.get<unknown[]>('prefs', 'shows')) ?? []) {
      const s = readShow(x);
      if (s) this.all.set(s.id, s);
    }
    // What was planned in the last moment before the page closes must not be lost.
    window.addEventListener('pagehide', () => this.write());
    document.addEventListener('visibilitychange', () => document.hidden && this.write());
    void this.shelf.open();
  }
  /** The show for a song, or null when nobody has planned one. */
  get(id: string): OwnShow | null {
    const s = this.all.get(id);
    return s?.clips.length ? s : null;
  }
  /** Keep a plan. No clips means that there is none any more. */
  set(id: string, clips: Clip[], on = true) {
    this.put({ v: 1, id, clips, on, saved: Date.now() });
  }
  /** Play it when the song comes up, or let the automatic show run. */
  turn(id: string, on: boolean) {
    const s = this.all.get(id);
    if (s && s.on !== on) this.put({ ...s, on, saved: Date.now() });
  }
  private put(s: OwnShow) {
    this.all.set(s.id, s);
    this.changed.add(s.id);
    clearTimeout(this.soon);
    this.soon = window.setTimeout(() => this.write(), 700);
    this.onChange(s.id, false);
  }
  private write() {
    clearTimeout(this.soon);
    if (!this.changed.size) return;
    void this.store.put('prefs', 'shows', [...this.all.values()]);
    for (const id of this.changed) this.shelf.keep(id, this.all.get(id)!);
    this.changed.clear();
  }
  private found(things: Map<string, unknown>, first: boolean) {
    let news = false;
    for (const x of things.values()) {
      const s = readShow(x);
      const own = s && this.all.get(s.id);
      if (!s || (own && own.saved >= s.saved)) continue;
      this.all.set(s.id, s);
      this.changed.delete(s.id);
      news = true;
      this.onChange(s.id, true);
    }
    if (news) void this.store.put('prefs', 'shows', [...this.all.values()]);
    if (first) for (const s of this.all.values()) if ((readShow(things.get(s.id))?.saved ?? 0) < s.saved) this.shelf.keep(s.id, s);
  }
}
