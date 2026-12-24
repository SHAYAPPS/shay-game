import { MAP_VERSION, type SongMap } from '../audio/analysis/types';
import type { Sheet } from '../audio/sheet';
import { hashString } from '../core/math';
import { tint } from '../show/palettes';
import type { Palette, Tint } from '../show/types';
import { coverColours, drawCover, shrink } from './art';
import { Store } from './store';
import { fromName, readTags } from './tags';

export interface Learned {
  version: number;
  bpm: number;
  key: number;
  minor: boolean;
  style: string;
  drops: number;
  steady: boolean;
}
export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  /** Seconds; 0 until known. */
  duration: number;
  /** Songs that come with the page: the recording, what was learned from it beforehand, and a picture. */
  url?: string;
  sheet?: string;
  cover?: string;
  /** Original file name, to match playlists against. */
  file?: string;
  art?: Blob;
  colours?: Palette | null;
  learned?: Learned;
  /** What is known about songs that come with the page before they are learned. */
  hint?: Pick<Learned, 'bpm' | 'drops' | 'style'>;
  /** A crowd sings along to this one, whatever its style. */
  sing?: boolean;
  /** Which version of the show it gets. */
  seed: number;
}
export interface Playlist {
  id: string;
  name: string;
  tracks: string[];
  /** Comes with the page: cannot be changed. */
  fixed?: boolean;
}
/** A file to import, with the folders it was dropped in. */
export interface Incoming {
  file: File;
  path: string;
}
export interface Imported {
  tracks: Track[];
  /** The list the songs went into, so the interface can show it. */
  list: Playlist | null;
  refused: string[];
  /** Songs that will be gone when the page closes, because there was no room. */
  fleeting: number;
}

const demo = (id: string, title: string, duration: number, seed: number, bpm: number, drops: number, style: string): Track => ({
  id: `demo-${id}`, title, artist: 'The House Band', album: 'Headliner', duration, url: `music/${id}.mp3`, sheet: `music/${id}.json`, seed, hint: { bpm, drops, style },
});
export const DEMOS: Track[] = [
  demo('afterglow', 'Afterglow', 213.8, 220, 128, 2, 'electronic'),
  demo('neon-avenue', 'Neon Avenue', 188.2, 407, 104, 3, 'electronic'),
  demo('hold-the-light', 'Hold the Light', 187.1, 786, 74, 2, 'ballad'),
  demo('breaker', 'Breaker', 175.3, 883, 174, 2, 'electronic'),
];
/** Songs built into a private copy of the page; see tools/private-songs.mjs. */
declare const __PACK__: (Track & { tint?: Tint })[];
const PACK: Track[] = __PACK__.map(({ tint: c, ...t }) => ({ ...t, ...(c && !t.cover && { colours: tint(c, 'Made for this song') }) }));
const BUILT_IN = [...PACK, ...DEMOS];
const HOUSE: Playlist = { id: 'house', name: 'House band', tracks: DEMOS.map((t) => t.id), fixed: true };
/** Lists that come with the page. */
const FIXED: Playlist[] = [...(PACK.length ? [{ id: 'pack', name: 'Your songs', tracks: PACK.map((t) => t.id), fixed: true }] : []), HOUSE];
export const FIRST_LIST = FIXED[0].id;
const isBuiltIn = (id: string) => /^(demo|pack)-/.test(id);
export const MY_SONGS = 'mine';

const AUDIO = /\.(mp3|m4a|m4b|aac|mp4|flac|wav|wave|ogg|oga|opus|weba|webm|aif|aiff|caf|mov)$/i;
const LIST = /\.m3u8?$/i;
export const isAudio = (f: File) => f.type.startsWith('audio/') || AUDIO.test(f.name) || f.type.startsWith('video/');
export const ACCEPT = 'audio/*,video/mp4,.mp3,.m4a,.aac,.flac,.wav,.ogg,.oga,.opus,.webm,.aif,.aiff,.m3u,.m3u8';

async function fingerprint(f: Blob): Promise<string> {
  const N = 65536;
  const parts = [0, Math.max(0, Math.floor(f.size / 2)), Math.max(0, f.size - N)];
  let a = 2166136261;
  let b = 0x9e3779b9;
  for (const p of parts) {
    const d = new Uint8Array(await f.slice(p, p + N).arrayBuffer());
    for (let i = 0; i < d.length; i++) {
      a = Math.imul(a ^ d[i], 16777619);
      b = Math.imul(b ^ d[i], 0x5bd1e995) ^ (b >>> 15);
    }
  }
  return `s${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}${f.size.toString(36)}`;
}

/** How long a file runs, without decoding all of it. */
const measure = (f: Blob) =>
  new Promise<number>((done) => {
    const url = URL.createObjectURL(f);
    const el = new Audio();
    const end = (v: number) => {
      clearTimeout(late);
      el.onloadedmetadata = el.onerror = null;
      el.removeAttribute('src');
      URL.revokeObjectURL(url);
      done(v);
    };
    const late = setTimeout(() => end(0), 5000);
    el.preload = 'metadata';
    el.onloadedmetadata = () => end(Number.isFinite(el.duration) ? el.duration : 0);
    el.onerror = () => end(0);
    el.src = url;
  });

const baseName = (p: string) => p.split(/[\\/]/).pop()!.toLowerCase();

/** The person's songs and playlists. */
export class Library {
  readonly tracks = new Map<string, Track>();
  lists: Playlist[] = [...FIXED];
  readonly store = new Store();
  private readonly covers = new Map<string, string>();
  private readonly listeners = new Set<() => void>();

  onChange(f: () => void) {
    this.listeners.add(f);
  }
  private changed() {
    for (const f of this.listeners) f();
  }

  async open() {
    for (const t of BUILT_IN) this.tracks.set(t.id, { ...t });
    await this.store.open();
    for (const t of await this.store.all<Track>('tracks')) {
      const own = this.tracks.get(t.id);
      // Songs that come with the page keep their built-in details, plus what was learned.
      if (own) Object.assign(own, { learned: t.learned ?? own.learned, seed: t.seed });
      else if (!isBuiltIn(t.id)) this.tracks.set(t.id, t);
    }
    const lists = await this.store.get<Playlist[]>('lists', 'all');
    if (lists) this.lists = [...FIXED, ...lists.map((l) => ({ ...l, tracks: l.tracks.filter((id) => this.tracks.has(id)) }))];
    // Anything removed just before the page was closed.
    await this.sweep([...this.tracks.keys()]);
    this.changed();
  }

  private saveLists() {
    this.changed();
    return this.store.put('lists', 'all', this.lists.filter((l) => !l.fixed));
  }
  saveTrack(t: Track) {
    this.changed();
    return this.store.put('tracks', t.id, t);
  }

  list(id: string) {
    return this.lists.find((l) => l.id === id) ?? null;
  }
  newList(name: string): Playlist {
    const l: Playlist = { id: `l${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`, name: this.unused(name.trim() || 'New playlist'), tracks: [] };
    this.lists.push(l);
    void this.saveLists();
    return l;
  }
  private unused(name: string) {
    let n = name;
    for (let i = 2; this.lists.some((l) => l.name.toLowerCase() === n.toLowerCase()); i++) n = `${name} ${i}`;
    return n;
  }
  rename(l: Playlist, name: string) {
    if (l.fixed || !name.trim() || name.trim() === l.name) return;
    l.name = name.trim().slice(0, 80);
    void this.saveLists();
  }
  async removeList(l: Playlist) {
    if (l.fixed) return;
    this.lists = this.lists.filter((q) => q !== l);
    await this.saveLists();
    this.later(l.tracks);
  }
  /** Leave time to change one's mind before the audio is really deleted. */
  private later(ids: string[]) {
    setTimeout(() => void this.sweep(ids), 12_000);
  }
  /** Put a removed list back, for undo. */
  restoreList(l: Playlist, at: number) {
    this.lists.splice(at, 0, l);
    void this.saveLists();
  }
  addTo(l: Playlist, ids: string[]) {
    if (l.fixed) return 0;
    const fresh = ids.filter((id) => !l.tracks.includes(id));
    l.tracks.push(...fresh);
    void this.saveLists();
    return fresh.length;
  }
  move(l: Playlist, from: number, to: number) {
    if (l.fixed || from === to || from < 0 || to < 0 || from >= l.tracks.length || to >= l.tracks.length) return;
    l.tracks.splice(to, 0, ...l.tracks.splice(from, 1));
    void this.saveLists();
  }
  async removeFrom(l: Playlist, id: string) {
    if (l.fixed) return;
    l.tracks = l.tracks.filter((q) => q !== id);
    await this.saveLists();
    this.later([id]);
  }
  /** Put a removed song back where it was, for undo. */
  putBack(l: Playlist, id: string, at: number) {
    if (l.tracks.includes(id)) return;
    l.tracks.splice(at, 0, id);
    void this.saveLists();
  }
  /** Songs that are in no list any more give their space back. */
  private async sweep(ids: string[]) {
    for (const id of ids) {
      if (isBuiltIn(id) || this.lists.some((l) => l.tracks.includes(id))) continue;
      this.tracks.delete(id);
      const url = this.covers.get(id);
      if (url?.startsWith('blob:')) URL.revokeObjectURL(url);
      this.covers.delete(id);
      await Promise.all([this.store.drop('tracks', id), this.store.drop('files', id), this.store.drop('maps', id)]);
    }
  }

  /**
   * Bring in files. Loose songs go into `into` (or "My songs"); each dropped folder and each M3U
   * file becomes a playlist of its own.
   */
  async add(all: Incoming[], into: Playlist | null, progress: (done: number, total: number) => void): Promise<Imported> {
    const songs = all.filter((i) => isAudio(i.file) && !LIST.test(i.file.name));
    const sheets = all.filter((i) => LIST.test(i.file.name));
    const refused = all.filter((i) => !isAudio(i.file) && !LIST.test(i.file.name) && !/^\.|\.(jpe?g|png|gif|webp|txt|nfo|cue|log|ini|db|pdf|lrc)$/i.test(i.file.name)).map((i) => i.file.name);
    songs.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: 'base' }));
    // A folder often keeps its cover as a picture beside the songs.
    const folderArt = new Map<string, File>();
    for (const i of all) {
      const m = /^(.*[\\/])?(cover|folder|front|album)\.(jpe?g|png|webp)$/i.exec(i.path);
      if (m) folderArt.set(m[1] ?? '', i.file);
    }
    const got: (Track | null)[] = new Array(songs.length).fill(null);
    let fleeting = 0;
    let done = 0;
    let next = 0;
    const one = async () => {
      while (next < songs.length) {
        const i = next++;
        const { file, path } = songs[i];
        try {
          const id = await fingerprint(file);
          let t = this.tracks.get(id);
          if (!t) {
            const [tags, seconds] = await Promise.all([readTags(file), measure(file)]);
            const guess = fromName(file.name);
            t = { id, title: tags.title ?? guess.title, artist: tags.artist ?? (tags.title ? '' : guess.artist), album: tags.album ?? '', duration: seconds, file: file.name, seed: hashString(id) % 1000 };
            const art = tags.art ?? folderArt.get(path.slice(0, path.length - file.name.length));
            if (art) {
              try {
                t.art = await shrink(art);
                t.colours = await coverColours(t.art);
              } catch {
                // A cover this browser cannot open is simply left out.
              }
            }
            this.tracks.set(id, t);
            const kept = await this.store.put('files', id, file);
            if (!kept) fleeting++;
            await this.store.put('tracks', id, t);
          }
          got[i] = t;
        } catch {
          refused.push(file.name);
        }
        progress(++done, songs.length);
      }
    };
    await Promise.all([one(), one(), one()]);

    const ok = songs.map((s, i) => ({ path: s.path, t: got[i] })).filter((s): s is { path: string; t: Track } => s.t !== null);
    let shown: Playlist | null = null;
    const loose: string[] = [];
    const folders = new Map<string, string[]>();
    for (const { path, t } of ok) {
      const dir = path.split(/[\\/]/).filter(Boolean).slice(0, -1);
      if (dir.length) (folders.get(dir[0]) ?? folders.set(dir[0], []).get(dir[0])!).push(t.id);
      else loose.push(t.id);
    }
    if (loose.length) {
      let l = into && !into.fixed ? into : this.list(MY_SONGS);
      if (!l) {
        l = { id: MY_SONGS, name: 'My songs', tracks: [] };
        this.lists.push(l);
      }
      this.addTo(l, loose);
      shown = l;
    }
    for (const [name, ids] of folders) {
      const l = this.lists.find((q) => !q.fixed && q.name === name) ?? this.newList(name);
      this.addTo(l, ids);
      shown ??= l;
    }
    for (const s of sheets) {
      const lines = (await s.file.text()).split(/\r?\n/).map((x) => x.trim()).filter((x) => x && !x.startsWith('#'));
      const byFile = new Map([...this.tracks.values()].filter((t) => t.file).map((t) => [t.file!.toLowerCase(), t.id]));
      const ids = lines.map((x) => {
        let n = baseName(x);
        try {
          n = decodeURIComponent(n);
        } catch {
          // Not every % is an escape.
        }
        return byFile.get(n);
      }).filter((x): x is string => !!x);
      if (!ids.length) {
        refused.push(s.file.name);
        continue;
      }
      const l = this.newList(s.file.name.replace(LIST, ''));
      this.addTo(l, ids);
      shown = l;
    }
    await this.saveLists();
    return { tracks: ok.map((o) => o.t), list: shown, refused, fleeting };
  }

  /** The recording itself. */
  async audio(t: Track, progress?: (share: number) => void): Promise<Blob> {
    if (!t.url) {
      const b = await this.store.get<Blob>('files', t.id);
      if (!b) throw new Error('missing');
      return b;
    }
    const r = await fetch(t.url);
    if (!r.ok || !r.body) throw new Error(`download ${r.status}`);
    const size = Number(r.headers.get('content-length')) || t.duration * 24000;
    const parts: Uint8Array<ArrayBuffer>[] = [];
    let n = 0;
    const rd = r.body.getReader();
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      parts.push(value);
      n += value.length;
      progress?.(Math.min(1, n / size));
    }
    return new Blob(parts, { type: 'audio/mpeg' });
  }

  /** What was learned beforehand, for songs that bring it along. */
  async sheet(t: Track): Promise<Sheet | null> {
    if (!t.sheet) return null;
    try {
      const r = await fetch(t.sheet);
      return r.ok ? ((await r.json()) as Sheet) : null;
    } catch {
      return null;
    }
  }
  /** The cover as a file, if the song has one. */
  async picture(t: Track): Promise<Blob | null> {
    if (t.art || !t.cover) return t.art ?? null;
    const r = await fetch(t.cover);
    return r.ok ? r.blob() : null;
  }

  async map(t: Track): Promise<SongMap | null> {
    const m = await this.store.get<SongMap>('maps', t.id);
    return m && m.version === MAP_VERSION ? m : null;
  }
  async keepMap(t: Track, m: SongMap) {
    await this.store.put('maps', t.id, m);
    await this.know(t, m);
  }
  /** Remember the main facts about a song. */
  async know(t: Track, m: SongMap) {
    t.learned = { version: m.version, bpm: m.bpm, key: m.key, minor: m.minor, style: m.style, drops: m.drops.length, steady: m.steady };
    t.duration = m.duration;
    await this.saveTrack(t);
  }

  /** An address for the cover, drawn on the spot if the song has none. */
  cover(t: Track): string {
    let u = this.covers.get(t.id);
    if (!u) {
      if (t.art) u = URL.createObjectURL(t.art);
      else if (t.cover) u = t.cover;
      else {
        const c = document.createElement('canvas');
        c.width = c.height = 160;
        drawCover(c, t.id, t.colours);
        u = c.toDataURL('image/jpeg', 0.86);
      }
      this.covers.set(t.id, u);
    }
    return u;
  }
}

/** Everything inside a drop, folders included. */
export async function dropped(d: DataTransfer): Promise<Incoming[]> {
  const out: Incoming[] = [];
  const roots = [...d.items].filter((i) => i.kind === 'file').map((i) => ({ e: i.webkitGetAsEntry?.() ?? null, f: i.getAsFile() }));
  const walk = async (e: FileSystemEntry, at: string): Promise<void> => {
    if (e.isFile) {
      const file = await new Promise<File | null>((r) => (e as FileSystemFileEntry).file(r, () => r(null)));
      if (file) out.push({ file, path: at + file.name });
      return;
    }
    const rd = (e as FileSystemDirectoryEntry).createReader();
    for (;;) {
      // Browsers hand folders over a hundred files at a time.
      const some = await new Promise<FileSystemEntry[]>((r) => rd.readEntries(r, () => r([])));
      if (!some.length) break;
      for (const q of some) await walk(q, `${at}${e.name}/`);
    }
  };
  for (const { e, f } of roots) {
    if (e) await walk(e, '');
    else if (f) out.push({ file: f, path: f.name });
  }
  return out;
}
export const chosen = (l: FileList): Incoming[] => [...l].map((file) => ({ file, path: file.webkitRelativePath || file.name }));
