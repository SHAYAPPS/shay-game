import type { Show } from '../app/Show';
import { PALETTES } from '../show/palettes';
import type { Overrides } from '../show/runner';
import type { FxKind } from '../show/types';
import { css, readable } from './colour';
import { h, icon } from './dom';
import { SECTION } from './timeline';

type Light = 'strobe' | 'blind' | 'laser' | 'white' | 'black';
interface Pad {
  name: string;
  led: string;
  key?: string;
  hold?: Light;
  fire?: FxKind;
}
const PADS: Pad[] = [
  { name: 'Strobe', led: '#ffffff', key: '1', hold: 'strobe' },
  { name: 'Blinders', led: '#ffcf8a', key: '2', hold: 'blind' },
  { name: 'Lasers', led: '#56ff7a', key: '3', hold: 'laser' },
  { name: 'All white', led: '#ffffff', key: '4', hold: 'white' },
  { name: 'Blackout', led: '#ff4d40', key: '5', hold: 'black' },
  { name: 'Flames', led: '#ff9a3d', key: '6', fire: 'flame' },
  { name: 'CO₂', led: '#dff1ff', key: '7', fire: 'co2' },
  { name: 'Sparks', led: '#ffd27a', key: '8', fire: 'spark' },
  { name: 'Confetti', led: '#ff8fc7', key: '9', fire: 'confetti' },
  { name: 'Fireworks', led: '#ffe28a', key: '0', fire: 'firework' },
  { name: 'Fireballs', led: '#ff9a3d', fire: 'fireball' },
  { name: 'Comets', led: '#ffe28a', fire: 'comet' },
  { name: 'Waterfall', led: '#ffd27a', fire: 'waterfall' },
  { name: 'Streamers', led: '#ff8fc7', fire: 'streamer' },
];
const EXTRA = PADS.slice(10);

/** Hands on the show: hold a light, press an effect, change the colours. */
export class DeskPanel {
  readonly el: HTMLElement;
  private readonly keys = new Map<Pad, HTMLButtonElement>();
  private readonly held = new Map<string, Pad>();
  private readonly facts = { now: h('dd', null), colours: h('dd', null), lights: h('dd', null), screens: h('dd', null) };
  private readonly inks = h('div', { class: 'inks', role: 'radiogroup', 'aria-label': 'Colours' });
  private readonly take = h('button', { type: 'button', class: 'soft', id: 'new-take', title: 'Design a different show for this song (T)', onclick: () => void this.show.restage() }, icon('again', 20), 'New take');
  private said = '';

  constructor(private readonly show: Show, close: () => void) {
    const key = (p: Pad) => {
      const b = h('button', { type: 'button', class: 'key', style: { '--led': p.led }, 'aria-keyshortcuts': p.key }, p.name, p.key ? h('kbd', null, p.key) : null);
      b.addEventListener('pointerdown', (e) => {
        if (e.button) return;
        b.setPointerCapture(e.pointerId);
        this.press(p, `p${e.pointerId}`);
      });
      for (const n of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) b.addEventListener(n, (e) => this.release(`p${e.pointerId}`));
      // Enter and Space from the keyboard; pointers were dealt with above.
      b.addEventListener('keydown', (e) => {
        if (e.repeat || (e.code !== 'Enter' && e.code !== 'Space')) return;
        e.preventDefault();
        e.stopPropagation();
        this.press(p, e.code);
      });
      b.addEventListener('keyup', (e) => this.release(e.code));
      b.addEventListener('blur', () => this.letGo());
      this.keys.set(p, b);
      return b;
    };
    const f = this.facts;
    this.el = h(
      'aside',
      { class: 'pane pop', id: 'desk', 'aria-label': 'Lighting desk', tabindex: '-1' },
      h('header', null, h('h3', null, 'Lighting desk'), this.take, h('button', { type: 'button', class: 'ic', 'aria-label': 'Close the desk', onclick: close }, icon('close'))),
      h('dl', { class: 'facts' },
        h('div', null, h('dt', null, 'Now'), f.now),
        h('div', null, h('dt', null, 'Colours'), f.colours),
        h('div', null, h('dt', null, 'Lights'), f.lights),
        h('div', null, h('dt', null, 'Screens'), f.screens),
      ),
      h('h4', null, 'Hold for lights'),
      h('div', { class: 'keys' }, PADS.filter((p) => p.hold).map(key)),
      h('h4', null, 'Press for effects'),
      h('div', { class: 'keys' }, PADS.filter((p) => p.fire && p.key).map(key), EXTRA.map(key)),
      h('h4', null, 'Colours'),
      this.inks,
    );
    const dot = (name: string, el: HTMLElement) => {
      el.setAttribute('role', 'radio');
      el.dataset.ink = name;
      el.addEventListener('click', () => show.set('colours', name));
      return el;
    };
    this.inks.append(dot('auto', h('button', { type: 'button', class: 'auto' }, 'Automatic')));
    for (const p of PALETTES) {
      const [a, b, c] = p.c.map((q) => css(readable(q, 0.12)));
      this.inks.append(dot(p.name, h('button', { type: 'button', class: 'ink', title: p.name, 'aria-label': p.name }, h('span', { style: { background: `conic-gradient(from 210deg, ${a} 0 40%, ${b} 0 72%, ${c} 0)` } }))));
    }
  }

  /** Number keys work whether or not the desk is open. */
  byKey(k: string): Pad | undefined {
    return PADS.find((p) => p.key === k);
  }
  press(p: Pad, by: string) {
    if (this.held.has(by)) return;
    this.held.set(by, p);
    if (p.hold) this.lights();
    else if (p.fire) this.show.fire(p.fire);
    this.keys.get(p)?.classList.add('down');
  }
  release(by: string) {
    const p = this.held.get(by);
    if (!p) return;
    this.held.delete(by);
    this.lights();
    if (![...this.held.values()].includes(p)) this.keys.get(p)?.classList.remove('down');
  }
  /** The window lost the keyboard: nothing may stay stuck on. */
  letGo() {
    for (const by of [...this.held.keys()]) this.release(by);
  }
  private lights() {
    const on = new Set([...this.held.values()].map((p) => p.hold));
    const o: Overrides = this.show.over;
    o.strobe = on.has('strobe');
    o.blind = on.has('blind');
    o.laser = on.has('laser');
    o.white = on.has('white');
    o.black = on.has('black');
  }

  render() {
    const s = this.show.settings;
    for (const b of this.inks.children) b.setAttribute('aria-checked', String((b as HTMLElement).dataset.ink === s.colours));
    this.take.disabled = !this.show.map;
    for (const [p, b] of this.keys) b.disabled = !!p.fire && !['confetti', 'streamer', 'co2'].includes(p.fire) && !s.pyro;
  }
  /** What the automatic operator is doing at this moment. */
  update() {
    const r = this.show.world.runner;
    const c = r.cue;
    const t = [c ? SECTION[c.kind] : 'Doors open', r.pal.name, c ? c.look.name : 'House look', this.show.world.screens.current || 'Logo'];
    const sign = t.join('|');
    if (sign === this.said) return;
    this.said = sign;
    const f = this.facts;
    [f.now, f.colours, f.lights, f.screens].forEach((el, i) => (el.textContent = t[i][0].toUpperCase() + t[i].slice(1)));
  }
}
