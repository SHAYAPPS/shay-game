/** Drawers in the browser's own database: songs, their audio, what was learned, playlists and settings. */
export type Drawer = 'tracks' | 'files' | 'maps' | 'lists' | 'prefs';
const DRAWERS: Drawer[] = ['tracks', 'files', 'maps', 'lists', 'prefs'];

/** Everything is kept in this browser only. When the browser refuses, it lasts until the page closes. */
export class Store {
  private db: IDBDatabase | null = null;
  private readonly memory = new Map<Drawer, Map<string, unknown>>(DRAWERS.map((d) => [d, new Map()]));

  /** True when things survive closing the page. */
  get lasting() {
    return this.db !== null;
  }

  async open() {
    try {
      this.db = await new Promise<IDBDatabase>((done, fail) => {
        const r = indexedDB.open('headliner', 1);
        r.onupgradeneeded = () => {
          for (const d of DRAWERS) if (!r.result.objectStoreNames.contains(d)) r.result.createObjectStore(d);
        };
        r.onsuccess = () => done(r.result);
        r.onerror = () => fail(r.error);
        r.onblocked = () => fail(new Error('blocked'));
        setTimeout(() => fail(new Error('slow')), 4000);
      });
      this.db.onversionchange = () => {
        this.db?.close();
        this.db = null;
      };
    } catch {
      this.db = null;
    }
    return this;
  }

  private run<T>(d: Drawer, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    return new Promise((done, fail) => {
      const t = this.db!.transaction(d, mode);
      const r = f(t.objectStore(d));
      // Writing is only finished when the whole transaction is.
      if (mode === 'readonly') r.onsuccess = () => done(r.result);
      else t.oncomplete = () => done(r.result);
      t.onabort = t.onerror = () => fail(t.error ?? r.error ?? new Error('storage'));
    });
  }

  async get<T>(d: Drawer, key: string): Promise<T | undefined> {
    const m = this.memory.get(d)!.get(key) as T | undefined;
    if (m !== undefined || !this.db) return m;
    try {
      return await this.run<T>(d, 'readonly', (s) => s.get(key));
    } catch {
      return undefined;
    }
  }
  async all<T>(d: Drawer): Promise<T[]> {
    const mem = [...this.memory.get(d)!.values()] as T[];
    if (!this.db) return mem;
    try {
      return [...(await this.run<T[]>(d, 'readonly', (s) => s.getAll())), ...mem];
    } catch {
      return mem;
    }
  }
  /** Returns false when it could only be kept for now. */
  async put(d: Drawer, key: string, value: unknown): Promise<boolean> {
    if (this.db) {
      try {
        await this.run(d, 'readwrite', (s) => s.put(value, key));
        this.memory.get(d)!.delete(key);
        return true;
      } catch {
        // Out of room, or a private window. Fall through.
      }
    }
    this.memory.get(d)!.set(key, value);
    return false;
  }
  async drop(d: Drawer, key: string) {
    this.memory.get(d)!.delete(key);
    if (!this.db) return;
    try {
      await this.run(d, 'readwrite', (s) => s.delete(key));
    } catch {
      // It will be overwritten or ignored later.
    }
  }
}
