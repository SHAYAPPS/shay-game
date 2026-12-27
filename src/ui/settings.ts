import type { Show } from '../app/Show';
import type { Settings } from '../app/settings';
import { h, icon } from './dom';
import { PALETTES } from '../show/palettes';
import type { SiteId } from '../venue/site';
import { showKeys } from './menu';
import { VENUES } from './venues';

type Num = { [K in keyof Settings]: Settings[K] extends number ? K : never }[keyof Settings];
type Flag = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

const NOTE = { auto: 'Changes by itself to stay smooth', low: 'For old computers', medium: '', high: '', ultra: 'For strong graphics cards' };

export class SettingsPanel {
  readonly el: HTMLElement;
  private readonly sync: (() => void)[] = [];
  private readonly picture = h('small', null);
  private readonly wallNote = h('small', null);

  constructor(private readonly show: Show, close: () => void, toast: (m: string) => void, move: () => void) {
    const s = show.settings;
    let n = 0;
    const row = (label: string, note: string | HTMLElement | null, control: HTMLElement) => {
      const id = control.id || (control.id = `set-${++n}`);
      return h('div', { class: 'row' }, h('span', null, h('label', { for: id }, label), typeof note === 'string' && note ? h('small', null, note) : note), control);
    };
    const slide = (k: Num, min: number, max: number, step: number) => {
      const i = h('input', { type: 'range', id: `set-${k}`, min: String(min), max: String(max), step: String(step) });
      const paint = () => {
        i.value = String(show.settings[k]);
        i.style.setProperty('--v', `${(100 * (show.settings[k] - min)) / (max - min)}%`);
      };
      i.addEventListener('input', () => {
        show.set(k, Number(i.value));
        paint();
      });
      this.sync.push(paint);
      return i;
    };
    const flag = (k: Flag) => {
      const i = h('input', { type: 'checkbox', class: 'switch', id: `set-${k}`, role: 'switch' });
      i.addEventListener('change', () => show.set(k, i.checked));
      this.sync.push(() => (i.checked = show.settings[k]));
      return i;
    };
    const choose = <K extends 'quality' | 'gap'>(k: K, options: [Settings[K], string][]) => {
      const i = h('select', { id: `set-${k}` }, options.map(([v, l]) => h('option', { value: String(v) }, l)));
      i.addEventListener('change', () => show.set(k, i.value as Settings[K]));
      this.sync.push(() => (i.value = String(show.settings[k])));
      return i;
    };
    const venues = h('select', { id: 'set-venue' }, VENUES.map(([v, l]) => h('option', { value: v }, l)));
    venues.addEventListener('change', () => {
      show.set('venue', venues.value as SiteId);
      move();
    });
    this.sync.push(() => (venues.value = show.settings.venue));
    const colours = h('select', { id: 'set-colours' }, h('option', { value: 'auto' }, 'From each song'), PALETTES.map((p) => h('option', { value: p.name }, p.name)));
    colours.addEventListener('change', () => show.set('colours', colours.value));
    this.sync.push(() => (colours.value = show.settings.colours));
    const name = h('input', { type: 'text', id: 'set-name', maxlength: '28', placeholder: 'Headliner', autocomplete: 'off' });
    name.value = s.name;
    name.addEventListener('input', () => show.set('name', name.value));

    const file = h('input', { type: 'file', id: 'wall-file', accept: 'image/*,video/*', hidden: true });
    const off = h('button', { type: 'button', class: 'soft', onclick: () => void show.setWall(null) }, 'Take down');
    const on = h('button', { type: 'button', class: 'soft', id: 'wall-choose', onclick: () => file.click() }, 'Choose');
    file.addEventListener('change', () => {
      const f = file.files?.[0];
      file.value = '';
      if (f) show.setWall(f).catch(() => toast('This browser cannot open that picture or video.'));
    });
    this.sync.push(() => {
      off.hidden = !show.wall;
      this.wallNote.textContent = show.wall ? show.wall.name : 'A picture or video for the main screen';
    });

    this.el = h(
      'aside',
      { class: 'pane pop', id: 'settings', 'aria-label': 'Settings', tabindex: '-1' },
      h('header', null, h('h3', null, 'Settings'), h('button', { type: 'button', class: 'ic', 'aria-label': 'Close settings', onclick: close }, icon('close'))),
      row('Reduce flashing', 'No strobes or sudden white', flag('safe')),
      row('Steady camera', 'Slower and fewer cuts', flag('calm')),
      h('h4', null, 'Show'),
      row('Venue', 'For the show that runs by itself', venues),
      row('Colours', 'Of every automatic show', colours),
      row('Pyro', 'Flames, sparks and fireworks', flag('pyro')),
      row('Haze', null, slide('haze', 0.35, 1.8, 0.05)),
      row('Between songs', null, choose('gap', [['cheer', 'Crowd cheers'], ['none', 'Straight on'], ['mix', 'Blend together']])),
      row('Name on the screens', null, name),
      h('div', { class: 'row' }, h('span', null, 'Your own screen', this.wallNote), h('div', { class: 'pair' }, off, on)),
      row('Whole songs on tour', 'Otherwise long songs end after four minutes', flag('whole')),
      h('h4', null, 'Sound'),
      row('Crowd', null, slide('crowd', 0, 1, 0.01)),
      row('Pyro and effects', null, slide('effects', 0, 1, 0.01)),
      row('Echo', null, slide('echo', 0, 1, 0.01)),
      row('Distance', 'Far cameras sound far away', flag('follow')),
      row('Light timing', 'Move the lights earlier or later, for wireless speakers', slide('timing', -200, 200, 10)),
      h('h4', null, 'Picture'),
      row('Quality', this.picture, choose('quality', [['auto', 'Automatic'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']])),
      h('div', { class: 'pair', style: { 'margin-top': '14px' } }, h('button', { type: 'button', class: 'soft', id: 'show-keys', onclick: showKeys }, 'Keyboard shortcuts')),
      file,
    );
  }

  render() {
    this.sync.forEach((f) => f());
  }
  update() {
    const q = this.show.quality;
    const c = this.show.world.renderer.domElement;
    const t = `${NOTE[this.show.settings.quality] ? `${NOTE[this.show.settings.quality]}. ` : ''}Now ${q.tier}, ${c.width} × ${c.height}, ${Math.round(q.fps)} pictures a second`;
    if (this.picture.textContent !== t) this.picture.textContent = t;
  }
}
