import { Show } from './app/Show';
import { h } from './ui/dom';
import { Interface } from './ui/Interface';

const view = document.getElementById('view') as HTMLCanvasElement;
const bBegin = document.getElementById('begin') as HTMLButtonElement;
const bBring = document.getElementById('bring') as HTMLButtonElement;
const soft = document.getElementById('soft') as HTMLInputElement;

let show: Show | null = null;
let ui: Interface | null = null;
let ready = false;
/** Pressed before the stage was ready. */
let wanted = false;

const busy = (on: boolean) => {
  bBegin.setAttribute('aria-busy', String(on));
  bBegin.textContent = on ? 'Setting the stage…' : 'Start the show';
};

async function begin() {
  void show?.engine.wake();
  if (!ready) {
    wanted = true;
    busy(true);
    return;
  }
  busy(false);
  ui!.begin();
  const t = show!.track;
  if (t) await show!.play(t.id, show!.listId);
}

function stop(title: string, text: string) {
  document.getElementById('start')?.remove();
  document.body.append(
    h('div', { class: 'hard', role: 'alert' }, h('h2', null, title), h('p', null, text), h('p', { style: { 'margin-top': '20px' } }, h('button', { type: 'button', class: 'big', onclick: () => location.reload() }, 'Try again'))),
  );
}

async function boot() {
  // Let the first words appear before the heavy work starts.
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  try {
    show = new Show(view);
  } catch (e) {
    console.error(e);
    stop('The stage needs 3D graphics', 'This browser could not start WebGL 2. Turn on hardware acceleration in the browser settings, or open the page in an up-to-date Chrome, Edge, Firefox or Safari.');
    return;
  }
  const s = show;
  Object.assign(window, { headliner: s });
  view.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    stop('The graphics card stopped', 'The browser took the 3D graphics away from this page, usually because the computer was low on memory. Your songs are safe.');
  });
  ui = new Interface(s, view);
  const slow = document.getElementById('slow');
  if (slow) slow.hidden = !s.quality.software;
  const size = () => s.quality.resize(window.innerWidth, window.innerHeight);
  window.addEventListener('resize', size);

  const fonts = ['900 80px "Sofia Sans Extra Condensed Variable"', '800 40px "Sofia Sans Extra Condensed Variable"', '600 16px "Sofia Sans Variable"'];
  await Promise.all([s.open(), Promise.race([Promise.all(fonts.map((f) => document.fonts.load(f))), new Promise((r) => setTimeout(r, 3000))])]);
  soft.checked = s.settings.safe;
  soft.onchange = () => s.set('safe', soft.checked);
  s.world.screens.redrawText();
  size();
  await s.world.warm();

  let last = performance.now();
  let first = true;
  const loop = (now: number) => {
    requestAnimationFrame(loop);
    const ms = Math.max(1, now - last);
    last = now;
    s.frame(ms);
    ui!.tick(Math.min(0.1, ms / 1000));
    if (first) {
      first = false;
      view.classList.add('on');
    }
  };
  requestAnimationFrame(loop);

  s.engine.loadArena('sound/arena.mp3').catch((e) => console.warn('No crowd or pyro sound:', e));
  s.warmUp();
  ready = true;
  if (wanted) {
    // Some browsers only allow sound straight from a click. Then the button simply comes back.
    const ok = s.engine.awake || (await Promise.race([s.engine.wake().then(() => s.engine.awake), new Promise<boolean>((r) => setTimeout(() => r(false), 500))]));
    if (ok) await begin();
    else busy(false);
  }
}

bBegin.onclick = () => void begin();
bBring.onclick = () => {
  void show?.engine.wake();
  ui?.browse();
};
const early = (window as { early?: string }).early;
void boot();
if (early === 'begin') void begin();
