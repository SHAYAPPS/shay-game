/** Reads title, artist, album and cover art out of MP3, FLAC, MP4/M4A, Ogg/Opus and WAV files. */
export interface Tags {
  title?: string;
  artist?: string;
  album?: string;
  art?: Blob;
}

const latin = new TextDecoder('windows-1252');
const utf8 = new TextDecoder('utf-8');
const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
const u32 = (b: Uint8Array, i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const u24 = (b: Uint8Array, i: number) => (b[i] << 16) | (b[i + 1] << 8) | b[i + 2];
const le32 = (b: Uint8Array, i: number) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
const safe7 = (b: Uint8Array, i: number) => (b[i] << 21) | (b[i + 1] << 14) | (b[i + 2] << 7) | b[i + 3];
const read = async (f: Blob, a: number, n: number) => new Uint8Array(await f.slice(a, a + n).arrayBuffer());
const clean = (s: string) => s.replace(/\0+$/g, '').split('\0')[0].trim();

const imageType = (b: Uint8Array) =>
  b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : b[0] === 0x47 && b[1] === 0x49 ? 'image/gif' : ascii(b, 8, 4) === 'WEBP' ? 'image/webp' : '';
const picture = (b: Uint8Array) => {
  const type = imageType(b);
  return type ? new Blob([b.slice()], { type }) : undefined;
};

function id3Text(b: Uint8Array): string {
  const enc = b[0];
  const d = b.subarray(1);
  if (enc === 0) {
    // Plenty of taggers write UTF-8 and call it Latin-1.
    try {
      return clean(new TextDecoder('utf-8', { fatal: true }).decode(d));
    } catch {
      return clean(latin.decode(d));
    }
  }
  if (enc === 3) return clean(utf8.decode(d));
  const big = enc === 2 || (d[0] === 0xfe && d[1] === 0xff);
  const skip = (d[0] === 0xff && d[1] === 0xfe) || (d[0] === 0xfe && d[1] === 0xff) ? 2 : 0;
  return clean(new TextDecoder(big ? 'utf-16be' : 'utf-16le').decode(d.subarray(skip)));
}

function unsync(b: Uint8Array): Uint8Array {
  const out = new Uint8Array(b.length);
  let n = 0;
  for (let i = 0; i < b.length; i++) {
    out[n++] = b[i];
    if (b[i] === 0xff && b[i + 1] === 0) i++;
  }
  return out.subarray(0, n);
}

function id3(all: Uint8Array): Tags {
  const t: Tags = {};
  const v = all[3];
  let b = all.subarray(10);
  if (all[5] & 0x80 && v < 4) b = unsync(b);
  let i = 0;
  if (all[5] & 0x40 && v >= 3) i = v === 4 ? safe7(b, 0) : u32(b, 0) + 4;
  const old = v === 2;
  const head = old ? 6 : 10;
  let best = -1;
  while (i + head < b.length && b[i]) {
    const id = ascii(b, i, old ? 3 : 4);
    if (!/^[A-Z0-9]+$/.test(id)) break;
    const size = old ? u24(b, i + 3) : v === 4 ? safe7(b, i + 4) : u32(b, i + 4);
    if (size <= 0 || i + head + size > b.length + 4) break;
    let d = b.subarray(i + head, i + head + size);
    if (v === 4) {
      const fl = b[i + 9];
      if (fl & 1) d = d.subarray(4);
      if (fl & 2) d = unsync(d);
    }
    if (id === 'TIT2' || id === 'TT2') t.title = id3Text(d);
    else if (id === 'TPE1' || id === 'TP1') t.artist = id3Text(d);
    else if (id === 'TALB' || id === 'TAL') t.album = id3Text(d);
    else if (id === 'APIC' || id === 'PIC') {
      const wide = d[0] === 1 || d[0] === 2;
      let p = 1;
      if (old) p += 3;
      else {
        while (p < d.length && d[p]) p++;
        p++;
      }
      const kind = d[p++];
      if (wide) {
        while (p + 1 < d.length && (d[p] || d[p + 1])) p += 2;
        p += 2;
      } else {
        while (p < d.length && d[p]) p++;
        p++;
      }
      // Prefer the front cover to a photo of the band.
      const rank = kind === 3 ? 2 : 1;
      const art = rank > best ? picture(d.subarray(p)) : undefined;
      if (art) {
        t.art = art;
        best = rank;
      }
    }
    i += head + size;
  }
  return t;
}

function comments(b: Uint8Array, at: number): Tags {
  const t: Tags = {};
  let i = at + 4 + le32(b, at);
  const n = le32(b, i);
  i += 4;
  for (let k = 0; k < n && i + 4 <= b.length; k++) {
    const len = le32(b, i);
    i += 4;
    if (i + len > b.length) break;
    const eq = b.subarray(i, i + Math.min(len, 64)).indexOf(61);
    if (eq > 0) {
      const key = ascii(b, i, eq).toUpperCase();
      const val = b.subarray(i + eq + 1, i + len);
      if (key === 'TITLE') t.title ??= utf8.decode(val).trim();
      else if (key === 'ARTIST') t.artist ??= utf8.decode(val).trim();
      else if (key === 'ALBUM') t.album ??= utf8.decode(val).trim();
      else if (key === 'METADATA_BLOCK_PICTURE' && !t.art) {
        try {
          t.art = flacPicture(Uint8Array.from(atob(utf8.decode(val)), (c) => c.charCodeAt(0)));
        } catch {
          // A broken picture is no reason to lose the title.
        }
      }
    }
    i += len;
  }
  return t;
}
function flacPicture(b: Uint8Array) {
  let p = 4;
  p += 4 + u32(b, p);
  p += 4 + u32(b, p);
  p += 16;
  const n = u32(b, p);
  return picture(b.subarray(p + 4, p + 4 + n));
}

async function flac(f: Blob, start: number): Promise<Tags> {
  let t: Tags = {};
  let at = start + 4;
  for (let k = 0; k < 64; k++) {
    const h = await read(f, at, 4);
    if (h.length < 4) break;
    const type = h[0] & 127;
    const size = u24(h, 1);
    if (type === 4) t = { ...comments(await read(f, at + 4, size), 0), art: t.art };
    else if (type === 6 && !t.art) t.art = flacPicture(await read(f, at + 4, size));
    if (h[0] & 128) break;
    at += 4 + size;
  }
  return t;
}

/** Packets of the first logical stream, enough of them to reach the comment header. */
async function ogg(f: Blob): Promise<Tags> {
  const b = await read(f, 0, 6_000_000);
  let i = 0;
  let packet: Uint8Array[] = [];
  let done = 0;
  while (i + 27 < b.length && ascii(b, i, 4) === 'OggS') {
    const n = b[i + 26];
    let p = i + 27 + n;
    for (let s = 0; s < n; s++) {
      const len = b[i + 27 + s];
      packet.push(b.subarray(p, p + len));
      p += len;
      if (len === 255) continue;
      if (++done === 2) {
        const all = new Uint8Array(packet.reduce((x, q) => x + q.length, 0));
        let o = 0;
        for (const q of packet) {
          all.set(q, o);
          o += q.length;
        }
        if (ascii(all, 0, 8) === 'OpusTags') return comments(all, 8);
        if (ascii(all, 1, 6) === 'vorbis') return comments(all, 7);
        return {};
      }
      packet = [];
    }
    i = p;
  }
  return {};
}

async function mp4(f: Blob): Promise<Tags> {
  const t: Tags = {};
  const NAME: Record<string, 'title' | 'artist' | 'album'> = { '\u00a9nam': 'title', '\u00a9ART': 'artist', '\u00a9alb': 'album' };
  const walk = async (a: number, end: number, depth: number): Promise<void> => {
    while (a + 8 <= end) {
      const h = await read(f, a, 16);
      if (h.length < 8) return;
      let size = u32(h, 0);
      const type = ascii(h, 4, 4);
      let head = 8;
      if (size === 1) {
        size = u32(h, 8) * 2 ** 32 + u32(h, 12);
        head = 16;
      }
      if (size === 0) size = end - a;
      if (size < head) return;
      const inner = a + head;
      if (['moov', 'udta', 'ilst'].includes(type)) await walk(inner, a + size, depth + 1);
      else if (type === 'meta') await walk(inner + 4, a + size, depth + 1);
      else if (NAME[type] || type === 'aART' || type === 'covr') {
        const d = await read(f, inner, Math.min(size - head, 12_000_000));
        if (ascii(d, 4, 4) === 'data') {
          const v = d.subarray(16, u32(d, 0));
          if (type === 'covr') t.art ??= picture(v);
          else if (type === 'aART') t.artist ??= utf8.decode(v).trim();
          else t[NAME[type]] = utf8.decode(v).trim();
        }
      }
      a += size;
    }
  };
  await walk(0, f.size, 0);
  return t;
}

async function wav(f: Blob): Promise<Tags> {
  const t: Tags = {};
  let a = 12;
  while (a + 8 < f.size) {
    const h = await read(f, a, 12);
    const type = ascii(h, 0, 4);
    const size = le32(h, 4);
    if (type === 'LIST' && ascii(h, 8, 4) === 'INFO') {
      const d = await read(f, a + 12, size - 4);
      let i = 0;
      while (i + 8 < d.length) {
        const id = ascii(d, i, 4);
        const n = le32(d, i + 4);
        const v = id3Text(Uint8Array.from([0, ...d.subarray(i + 8, i + 8 + Math.min(n, 1000))]));
        if (id === 'INAM') t.title = v;
        else if (id === 'IART') t.artist = v;
        else if (id === 'IPRD') t.album = v;
        i += 8 + n + (n & 1);
      }
    } else if (type.toLowerCase() === 'id3 ') return { ...t, ...id3(await read(f, a + 8, size)) };
    a += 8 + size + (size & 1);
  }
  return t;
}

export async function readTags(f: Blob): Promise<Tags> {
  try {
    const h = await read(f, 0, 16);
    let t: Tags = {};
    const tag = ascii(h, 0, 3) === 'ID3';
    const start = tag ? 10 + safe7(h, 6) : 0;
    if (tag) t = id3(await read(f, 0, start));
    const k = tag ? await read(f, start, 12) : h;
    if (ascii(k, 0, 4) === 'fLaC') t = { ...t, ...strip(await flac(f, start)) };
    else if (ascii(k, 0, 4) === 'OggS') t = await ogg(f);
    else if (ascii(k, 0, 4) === 'RIFF') t = await wav(f);
    else if (ascii(k, 4, 4) === 'ftyp') t = await mp4(f);
    else if (!t.title && f.size > 128) {
      // The old way: 128 bytes at the very end.
      const e = await read(f, f.size - 128, 128);
      if (ascii(e, 0, 3) === 'TAG') {
        const s = (a: number) => clean(latin.decode(e.subarray(a, a + 30)));
        t = { ...t, title: s(3) || undefined, artist: t.artist ?? (s(33) || undefined), album: t.album ?? (s(63) || undefined) };
      }
    }
    return strip(t);
  } catch {
    return {};
  }
}
const strip = (t: Tags): Tags => Object.fromEntries(Object.entries(t).filter(([, v]) => v)) as Tags;

/** What people add to the title of a video: nothing anybody wants to see on a big screen. */
const NOISE = String.raw`official|oficial|offizielles|lyrics?|letra|audio|video|vídeo|clip|clipe|visuali[sz]er|music video|hd|hq|4k|8k|1080p|720p|full song|prod\.?|קליפ|הקליפ|מילים|רשמי`;
const IN_BRACKETS = new RegExp(String.raw`\s*[([](?:[^)\]]*[\s.])?(?:${NOISE})(?:[\s.:][^)\]]*)?[)\]]`, 'gi');
const AT_THE_END = new RegExp(String.raw`(?:[\s|,-]+(?:official|oficial|music|lyrics?|video|vídeo|audio|visuali[sz]er|clip|hd|hq|4k|with|\d{2,3} ?kbps))+$`, 'gi');
/** Words after a dash that say which version it is, not who sings it. */
const VERSION = /^(?:\d{4}\s+)?(?:(?:\S+\s+){0,3}(?:remaster(?:ed)?|remix|edit|mix|version|live|acoustic|mono|stereo|demo|instrumental|bonus track|single|intro|outro|reprise|cover)\b)/i;
const DASH = /\s+[-–—]\s+/;
const words = (s: string) => new Set(s.toLowerCase().normalize('NFKD').match(/[\p{L}\p{N}]{3,}/gu) ?? []);
const share = (a: string, b: string) => {
  const w = words(b);
  return [...words(a)].some((q) => w.has(q));
};
const plain = (s: string) => {
  const t = s.split(/\s+[|｜]\s+/)[0].replace(IN_BRACKETS, '').replace(AT_THE_END, '').replace(/\s+/g, ' ').trim();
  return t || s.trim();
};

/** "03 - Some Artist - Some Song (Official Video).mp3" → artist and title. */
export function fromName(name: string): { title: string; artist: string } {
  let s = name.replace(/\.[a-z0-9]{2,5}$/i, '');
  // Pages that turn videos into files put their address in front and the number of the video behind.
  s = s.replace(/^(?:www\.)?[\w-]+\.(?:com|net|org|cc|io|me|to|app|is)[\s_-]+/i, '');
  s = s.replace(/[\s_-]+([\w-]{11})$/, (m, id: string) => (/[a-z]/.test(id) && /[A-Z]/.test(id) && /\d|[A-Z]{3}/.test(id) ? '' : m));
  s = s.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  s = plain(s);
  s = s.replace(/^\d{1,3}(?:\s*[.\-–)]\s*|\s+(?=\D))/, (m) => (s.length - m.length > 1 ? '' : m)).trim();
  const p = s.split(DASH);
  if (p.length >= 2) return { artist: p[0].trim(), title: p.slice(1).join(' – ').trim() };
  return { title: s || name, artist: '' };
}

/** The names a song goes by, whether it comes from a record or from a video somebody has put online. */
export function names(t: Tags, file: string): { title: string; artist: string; album: string } {
  if (!t.title) {
    const guess = fromName(file);
    return { title: guess.title, artist: t.artist ?? guess.artist, album: t.album ?? '' };
  }
  const album = t.album && t.album !== t.title ? t.album : '';
  const artist = (t.artist ?? '').replace(/\s+-\s+Topic$/i, '').replace(/(?<=\S)VEVO$/, '').trim();
  const title = plain(t.title);
  const p = title.split(DASH);
  // On a record, "Song - Remastered" is a title. On a video, "Somebody - Song" is a name and a title, and the artist
  // is whoever has put it online.
  if (p.length < 2 || VERSION.test(p[p.length - 1])) return { title, artist, album };
  const rest = p.slice(1).join(' – ').trim();
  const [first, second] = [share(p[0], artist), share(rest, artist)];
  if (second && !first) return { title: p[0].trim(), artist: rest, album };
  if (first || !artist || !album) return { title: rest, artist: p[0].trim(), album };
  return { title, artist, album };
}
