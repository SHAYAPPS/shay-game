import type { Show } from '../../app/Show';
import { itemOf, ITEMS, nameOf, WORDS } from '../../show/catalogue';
import { clamp } from '../../core/math';
import { h, icon } from '../dom';
import { picture } from '../studio/pics';
import { face } from './pads';
import { cap, SCREENS_AUTO, SCREENS_PICTURES, SCREENS_WORDS } from './keys';
import type { Play } from './play';

const PICTURES = ITEMS.filter((i) => i.row === 'wall' && i.what !== WORDS);

/** The big screens: they run by themselves, show one picture, or say what somebody has just typed. */
export class Walls {
  private readonly bAuto = this.key('screens-auto', 'Automatic', 'The screens choose their pictures by themselves', SCREENS_AUTO, () => this.play.screen(null));
  private readonly bWords = this.key('screens-words', 'Words', 'Write your own words on the big screens', SCREENS_WORDS, () => this.words());
  private readonly pic = h('span', { class: 'cover' });
  private readonly title = h('b', null, 'Pictures');
  private readonly bPics = h('button', { type: 'button', class: 'hk picture', id: 'screens-pictures', style: { '--led': '#8ad4ff' }, 'aria-haspopup': 'dialog', onclick: () => this.open(this.gallery, this.bPics) }, h('span', { class: 'face' }, this.pic), h('u', { 'aria-hidden': 'true' }), this.title, h('kbd', { 'aria-hidden': 'true' }));
  readonly el = h('div', { class: 'walls', role: 'group', 'aria-label': 'Big screens' }, this.bAuto, this.bPics, this.bWords);

  private readonly grid = h('div', { class: 'tiles' });
  private readonly gallery = h('div', { class: 'hand-pop gallery', popover: 'auto', role: 'dialog', 'aria-label': 'Pictures for the big screens' }, h('header', null, h('h3', null, 'Pictures for the big screens'), h('button', { type: 'button', class: 'ic', 'aria-label': 'Close the pictures', onclick: () => this.close() }, icon('close'))), this.grid);
  private readonly input = h('input', { type: 'text', maxlength: '40', autocomplete: 'off', dir: 'auto', 'aria-label': 'Your own words', placeholder: 'Your own words' });
  private readonly writer = h('form', {
    class: 'hand-pop writer', popover: 'auto', 'aria-label': 'Words for the big screens', onsubmit: (e: Event) => {
      e.preventDefault();
      this.say(this.input.value);
    },
  }, this.input, h('button', { type: 'submit', class: 'btn main' }, 'Show it'));
  private shown = '-';

  constructor(private readonly show: Show, private readonly play: Play) {
    this.print();
  }
  private key(id: string, name: string, note: string, code: string, run: () => void) {
    const b = h('button', { type: 'button', class: 'hk plain', id, style: { '--led': '#8ad4ff' }, 'data-code': code, 'data-note': note, 'aria-pressed': 'false', onclick: run }, h('u', { 'aria-hidden': 'true' }), h('b', null, name), h('kbd', { 'aria-hidden': 'true' }));
    return b;
  }
  print() {
    for (const b of [this.bAuto, this.bWords]) {
      const k = cap(b.dataset.code!);
      b.querySelector('kbd')!.textContent = k;
      b.title = `${b.dataset.note} (${k})`;
    }
    this.bPics.querySelector('kbd')!.textContent = cap(SCREENS_PICTURES);
    this.bPics.title = `Choose a picture for the big screens (${cap(SCREENS_PICTURES)})`;
  }

  /** Words that are on come down; otherwise there is a line to write them. */
  words() {
    if (this.play.wall?.what === WORDS) return this.play.screen(null);
    this.open(this.writer, this.bWords);
    this.input.select();
  }
  pictures() {
    this.open(this.gallery, this.bPics);
  }
  private say(text: string) {
    const t = text.trim();
    this.close();
    if (t) this.play.screen(WORDS, t);
  }
  /** @returns whether something was open */
  close(): boolean {
    const open = [this.gallery, this.writer].filter((p) => p.matches(':popover-open'));
    for (const p of open) {
      // The next key is for the desk again, even if it comes at once.
      if (p.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
      p.hidePopover();
    }
    return open.length > 0;
  }
  private open(p: HTMLElement, by: HTMLElement) {
    if (p.matches(':popover-open')) return p.hidePopover();
    if (p === this.gallery && !this.grid.childElementCount) this.fill();
    if (!p.isConnected) document.body.append(p);
    p.showPopover();
    const a = by.getBoundingClientRect();
    const m = p.getBoundingClientRect();
    p.style.left = `${clamp(a.left + a.width / 2 - m.width / 2, 10, Math.max(10, innerWidth - m.width - 10))}px`;
    // Where one types on the screen itself, its keyboard covers the lower half.
    const high = p === this.writer && matchMedia('(pointer: coarse)').matches;
    p.style.top = high ? 'calc(10px + env(safe-area-inset-top))' : `${clamp(a.top - m.height - 10, 10, Math.max(10, innerHeight - m.height - 10))}px`;
    (p === this.writer ? this.input : (this.grid.querySelector<HTMLElement>('.on') ?? this.grid.querySelector('button')))?.focus({ preventScroll: true });
  }
  /** Forty pictures are only drawn when somebody wants to see them. */
  private fill() {
    for (const i of PICTURES) {
      this.grid.append(h('button', {
        type: 'button', class: 'tile', 'data-what': i.what, title: i.note, onclick: () => {
          this.play.screen(this.play.wall?.what === i.what ? null : i.what);
          this.close();
        },
      }, face(picture('wall', i.what)), h('span', null, i.name)));
    }
    this.mark();
  }
  private mark() {
    for (const b of this.grid.children) {
      const on = this.play.wall?.what === (b as HTMLElement).dataset.what;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    }
  }

  render() {
    const w = this.play.wall;
    const what = w?.what ?? '';
    const pic = w && what !== WORDS ? what : '';
    for (const [b, on] of [[this.bAuto, !w], [this.bPics, !!pic], [this.bWords, what === WORDS]] as const) {
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    }
    this.mark();
    this.picture(pic || this.show.world.screens.current);
  }
  /** What the screens are showing right now, whoever has chosen it. */
  tick() {
    if (!this.play.wall) this.picture(this.show.world.screens.current);
  }
  private picture(what: string) {
    if (what === this.shown) return;
    this.shown = what;
    const known = itemOf('wall', what);
    this.pic.replaceChildren(...(known ? [picture('wall', what)] : []));
    this.title.textContent = known ? nameOf('wall', what) : 'Pictures';
    this.bPics.setAttribute('aria-label', known ? `Pictures. Now: ${known.name}` : 'Pictures');
  }
  leave() {
    this.close();
    this.gallery.remove();
    this.writer.remove();
  }
}
