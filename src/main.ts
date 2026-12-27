import { Show } from './app/Show';
import { Curtain } from './ui/curtain';
import { h } from './ui/dom';
import { HandRoom } from './ui/hand/HandRoom';
import { Interface } from './ui/Interface';
import { Plan } from './ui/plan/Plan';
import { Studio } from './ui/studio/Studio';
import { Tour } from './ui/tour/Tour';
import { freeRoom, freeShow } from './ui/venues';

const view = document.getElementById('view') as HTMLCanvasElement;
const bBegin = document.getElementById('begin') as HTMLButtonElement;
const bTour = document.getElementById('on-tour') as HTMLButtonElement;
const bBring = document.getElementById('bring') as HTMLButtonElement;
const soft = document.getElementById('soft') as HTMLInputElement;

let show: Show | null = null;
let ui: Interface | null = null;
let tour: Tour | null = null;
let ready = false;
/** Pressed before the stage was ready. */
let wanted: HTMLButtonElement | null = null;

const words = new Map([bBegin, bTour].map((b) => [b, b.textContent]));
const busy = (b: HTMLButtonElement, on: boolean) => {
  b.setAttribute('aria-busy', String(on));
  b.textContent = on ? 'Setting the stage…' : words.get(b)!;
};

async function press(b: HTMLButtonElement) {
  void show?.engine.wake();
  if (!ready) {
    if (wanted) busy(wanted, false);
    wanted = b;
    busy(b, true);
    return;
  }
  busy(b, false);
  if (b === bTour) return tour!.enter();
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
  view.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    stop('The graphics card stopped', 'The browser took the 3D graphics away from this page, usually because the computer was low on memory. Your songs are safe.');
  });
  const curtain = new Curtain(s.world, freeRoom('stadium'));
  ui = new Interface(s, view, curtain);
  tour = new Tour(s, ui, curtain);
  const studio = new Studio(s, ui);
  studio.furnish({ plan: new Plan(studio), hand: new HandRoom(studio) });
  Object.assign(window, { headliner: s, tour, studio });
  ui.onTour = (t) => void (t ? tour!.playOne(t) : tour!.enter());
  ui.onStudio = (room, t) => void studio.open(room, t ?? s.track);
  ui.onRender = () => studio.render();
  const slow = document.getElementById('slow');
  if (slow) slow.hidden = !s.quality.software;
  const size = () => s.quality.resize(window.innerWidth, window.innerHeight);
  window.addEventListener('resize', size);

  const fonts = ['900 80px "Sofia Sans Extra Condensed Variable"', '800 40px "Sofia Sans Extra Condensed Variable"', '600 16px "Sofia Sans Variable"'];
  await Promise.all([s.open(), Promise.race([Promise.all(fonts.map((f) => document.fonts.load(f))), new Promise((r) => setTimeout(r, 3000))])]);
  await tour.open();
  tour.onFound = () => {
    words.set(bTour, 'Continue the tour');
    if (bTour.getAttribute('aria-busy') !== 'true') bTour.textContent = 'Continue the tour';
  };
  if (tour.begun) tour.onFound();
  if (s.settings.venue !== 'stadium') await freeShow(s, curtain);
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
    tour!.tick(Math.min(0.1, ms / 1000));
    studio.tick(Math.min(0.1, ms / 1000));
    if (first) {
      first = false;
      view.classList.add('on');
    }
  };
  requestAnimationFrame(loop);
  // Browsers stop drawing a page nobody looks at, but the music should go on to the next song.
  setInterval(() => document.hidden && s.tend(), 500);

  s.engine.loadArena('sound/arena.mp3').catch((e) => console.warn('No crowd or pyro sound:', e));
  s.warmUp();
  ready = true;
  const b = wanted as HTMLButtonElement | null;
  if (b) {
    // Some browsers only allow sound straight from a click. Then the button simply comes back.
    const ok = s.engine.awake || (await Promise.race([s.engine.wake().then(() => s.engine.awake), new Promise<boolean>((r) => setTimeout(() => r(false), 500))]));
    if (ok || b === bTour) await press(b);
    else busy(b, false);
  }
}

bBegin.onclick = () => void press(bBegin);
bTour.onclick = () => void press(bTour);
bBring.onclick = () => {
  void show?.engine.wake();
  ui?.browse();
};
const early = (window as { early?: string }).early;
void boot();
if (early) void press(early === 'begin' ? bBegin : bTour);
