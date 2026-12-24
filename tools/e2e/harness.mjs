// Drives the real page in headless Chromium. Run a suite with: node tools/e2e/<name>.mjs [address]
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

let chromium;
for (const from of [import.meta.url, '/opt/node22/lib/node_modules/']) {
  try {
    ({ chromium } = createRequire(from)('playwright'));
    break;
  } catch {
    // Try the next place.
  }
}
const url = process.argv[2] ?? 'http://127.0.0.1:5199/';
export const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const tmp = mkdtempSync(join(tmpdir(), 'headliner-e2e-'));

let bad = 0;
export function ok(what, pass, extra = '') {
  console.log(`${pass ? '  ok ' : 'FAIL '} ${what}${extra !== '' ? ` (${typeof extra === 'string' ? extra : JSON.stringify(extra)})` : ''}`);
  if (!pass) bad++;
}
export const same = (what, got, want) => ok(what, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got) === JSON.stringify(want) ? '' : `got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);

/** Open the page. The picture is frozen after the first frame unless `draw` is set: only the logic is being tested. */
export async function open({ w = 1280, h = 800, touch = false, draw = false, args = [], context = {}, before = async () => {} } = {}) {
  const browser = await chromium.launch({ args: ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=user-gesture-required', ...args] });
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, acceptDownloads: true, ...context });
  await before(ctx);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));
  const ready = async () => {
    await page.waitForFunction(() => document.getElementById('view')?.classList.contains('on'), null, { timeout: 90000 });
    await page.evaluate((on) => {
      const w = window.headliner.world;
      const draw = w.draw.bind(w);
      window.drawing = (yes) => void (w.draw = yes ? draw : () => {});
      window.drawing(on);
    }, draw);
  };
  await page.goto(url);
  await ready();
  const app = (f, arg) => page.evaluate(f, arg);
  /** Wait until a check inside the page is true. */
  const until = async (what, f, arg, timeout = 30000) => {
    try {
      await page.waitForFunction(f, arg, { timeout, polling: 100 });
      ok(what, true);
      return true;
    } catch {
      ok(what, false, 'timed out');
      return false;
    }
  };
  const start = async () => {
    await page.click('#begin');
    await page.waitForFunction(() => window.headliner.phase === 'playing', null, { timeout: 60000 });
  };
  /** Click like a person: moving the mouse first brings hidden controls back. */
  let jig = 0;
  const click = async (sel) => {
    await page.mouse.move(300 + (jig = (jig + 7) % 40), 120);
    await page.waitForFunction(() => !document.getElementById('ui').classList.contains('idle'));
    await page.click(sel);
  };
  const finish = async (allowed = []) => {
    const left = errors.filter((e) => !allowed.some((a) => a.test(e)));
    ok('no errors in the console', left.length === 0, left.length ? left.slice(0, 4) : '');
    await browser.close();
    console.log(bad ? `${bad} failed` : 'all passed');
    process.exit(bad ? 1 : 0);
  };
  return { browser, ctx, page, app, until, start, ready, finish, click, errors };
}

const ff = (...a) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...a]);
const music = join(root, 'public', 'music');
/** Short, tagged recordings in every format, cut from the bundled songs. Needs ffmpeg. */
export const fixture = {
  cover() {
    const f = join(tmp, 'cover.jpg');
    if (!existsSync(f)) ff('-f', 'lavfi', '-i', 'color=c=0xF07814:s=700x700:d=1', '-frames:v', '1', f);
    return f;
  },
  song(name, { from = 'afterglow', at = 60, len = 30, codec = [], tags = {}, art = false } = {}) {
    const f = join(tmp, name);
    mkdirSync(dirname(f), { recursive: true });
    const meta = Object.entries(tags).flatMap(([k, v]) => ['-metadata', `${k}=${v}`]);
    ff('-ss', String(at), '-t', String(len), '-i', join(music, `${from}.mp3`), ...(art ? ['-i', fixture.cover(), '-map', '0:a', '-map', '1:v', '-c:v', 'copy', '-disposition:v', 'attached_pic'] : ['-vn']), '-map_metadata', '-1', ...codec, ...meta, f);
    return f;
  },
  text(name, s) {
    const f = join(tmp, name);
    writeFileSync(f, s);
    return f;
  },
  noise(name, n = 40000) {
    const f = join(tmp, name);
    writeFileSync(f, randomBytes(n));
    return f;
  },
};

/** Helpers for playing the tour. */
export function onTour({ app, until }) {
  const view = (v, what = `on to ${v}`) => until(what, (q) => window.tour.view === q && !document.querySelector('.veil.down'), v);
  const state = () => app(() => {
    const { fans, money, gear, gigs, songs, artist, home, done } = window.tour.s;
    return { fans, money, gear, artist, home, done, shows: Object.keys(gigs), songs: Object.keys(songs) };
  });
  /** The show has begun and notes are rolling. */
  const plays = (what) => until(what, () => window.tour.view === 'play' && window.headliner.phase === 'playing', null, 60000);
  /** Somebody with good hands: key presses at the moment each note is heard. `keys` says which one plays which lane. */
  const hands = (keys = ['KeyF', 'KeyJ', 'KeyK', 'KeyD']) => app((keys) => {
    const seen = new WeakSet();
    const send = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, key: code === 'Space' ? ' ' : code.slice(3).toLowerCase(), bubbles: true, cancelable: true }));
    window.idle = false;
    setInterval(() => {
      const p = window.tour.perf;
      if (!p || window.idle || window.headliner.phase !== 'playing') return;
      const now = p.at(performance.now());
      for (const n of p.chart.notes) {
        if (n.t > now + 0.004) break;
        if (n.t < now - 0.1 || seen.has(n)) continue;
        seen.add(n);
        const code = n.lane === 4 ? 'Space' : keys[n.lane];
        send('keydown', code);
        setTimeout(() => send('keyup', code), Math.max(40, (n.end - n.t) * 1000 + 15));
      }
    }, 3);
  }, keys);
  /** On to a later place in the song. What lies before it does not count as missed. */
  const jump = (left) => app((left) => {
    const s = window.headliner;
    const { judge, end } = window.tour.perf;
    const to = (end ?? s.end) - left;
    judge.notes.forEach((n, i) => n.t < to + 0.3 && judge.state[i] === 0 && (judge.state[i] = 2));
    s.deck.play(to);
  }, left);
  return { view, state, plays, hands, jump };
}
