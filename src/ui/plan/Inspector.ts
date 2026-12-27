import { linToCss } from '../../core/math';
import { itemOf, ITEMS, OWN_TINT, WORDS, type Item } from '../../show/catalogue';
import { tintNamed } from '../../show/direct';
import type { Clip, Grid } from '../../show/own';
import { h, icon } from '../dom';
import { picture } from '../studio/pics';
import type { Book } from './book';
import { tool } from './glyphs';
import { hasPlaces, hasPower, PLACES, spanText, startOf, STARTS } from './words';

export interface Edits {
  /** Other settings for the clip with this number. `done` is false while a slider or a word is still changing. */
  change(id: number, what: Partial<Clip>, done: boolean): void;
  /** Something else in its place. */
  replace(item: Item): void;
  duplicate(): void;
  remove(): void;
  close(): void;
  /** Try out what could take its place; `null` takes it away again. */
  try(item: Item | null): void;
}

/** The three colours of a tint as #rrggbb. */
export function hexes(what: string, c?: Clip['c']): [string, string, string] {
  if (c) return c;
  const one = (q: readonly number[]) => `#${linToCss([q[0], q[1], q[2]]).match(/\d+/g)!.map((v) => Number(v).toString(16).padStart(2, '0')).join('')}`;
  const p = tintNamed(what).c;
  return [one(p[0]), one(p[1]), one(p[2])];
}

/** The settings of the selected clip, in one slim line. */
export class Inspector {
  readonly el: HTMLElement;
  private readonly name = document.createTextNode('');
  private readonly where = document.createTextNode('');
  private readonly fields = h('div', { class: 'fields' });
  private readonly bSwap: HTMLButtonElement;
  private clip: Clip | null = null;
  private sort = '';
  /** A field is still being changed: this keeps what it says. Not every browser tells when somebody has finished. */
  private open: (() => void) | null = null;
  /** Brings the fields up to date when the clip has changed somewhere else. */
  private fresh: ((c: Clip) => void)[] = [];

  constructor(private readonly edit: Edits) {
    const act = (name: string, hint: string, pic: Parameters<typeof tool>[0], run: () => void) => h('button', { type: 'button', class: 'soft', 'aria-label': name, title: hint, onclick: run }, tool(pic, 20), h('span', null, name));
    this.bSwap = act('Replace', 'Put something else in its place', 'swap', () => this.others());
    this.el = h('section', { class: 'plan-clip', 'aria-label': 'Selected piece', hidden: true },
      h('div', { class: 'who' }, h('button', { type: 'button', class: 'ic', 'aria-label': 'Done with this piece', title: 'Done with this piece (Esc)', onclick: () => edit.close() }, icon('close', 20)), h('div', null, h('b', { dir: 'auto' }, this.name), h('span', null, this.where))),
      this.fields,
      h('div', { class: 'doing' }, this.bSwap, act('Duplicate', 'Another one right after it', 'copy', () => edit.duplicate()), act('Delete', 'Take it off (Del)', 'bin', () => edit.remove())),
    );
    // Arrow keys belong to the slider or the list that has the keyboard.
    this.el.addEventListener('keydown', (e) => {
      const t = e.target as HTMLElement;
      if (/^(Arrow|Home|End|Page)/.test(e.key) && t.matches('input, select, [role="radio"]')) e.stopPropagation();
      if (e.key === 'Enter' && t.matches('input[type="text"]')) t.blur();
    });
  }

  /** Show these clips; none hides it. */
  show(list: Clip[], book: Book) {
    const { grid } = book;
    if (this.el.hidden === list.length > 0) this.el.hidden = !list.length;
    if (!list.length) {
      this.clip = null;
      this.sort = '';
      return;
    }
    const one = list.length === 1 ? list[0] : null;
    const put = (node: Text, text: string) => node.data !== text && (node.data = text);
    put(this.name, one ? book.name(one) : `${list.length} pieces`);
    put(this.where, spanText(grid, { t: Math.min(...list.map((c) => c.t)), end: Math.max(...list.map((c) => c.end)) }));
    if (this.bSwap.hidden === !!one) this.bSwap.hidden = !one;
    const was = this.clip;
    this.clip = one;
    // The fields stay the same ones for as long as the same kind of thing is selected.
    const sort = one ? `${one.id} ${one.row} ${one.what === WORDS} ${hasPlaces(one)} ${hasPower(one)} ${this.repeats(one, grid)}` : '-';
    if (sort !== this.sort) {
      this.sort = sort;
      this.fresh = [];
      this.fields.replaceChildren(...(one ? this.make(one, grid) : []));
    }
    if (one && one !== was) for (const f of this.fresh) f(one);
  }
  /** Go to the first field, for somebody with a keyboard. */
  focus(select = false) {
    const el = this.fields.querySelector<HTMLElement>('input, select, button') ?? this.el.querySelector<HTMLElement>('.doing button:not([hidden])');
    el?.focus({ preventScroll: true });
    if (select && el instanceof HTMLInputElement) el.select();
  }

  /** What is still being typed or pulled counts from now on. */
  settle() {
    this.open?.();
  }
  /** The same, and the keyboard goes away. */
  finish() {
    const a = document.activeElement;
    if (a instanceof HTMLInputElement && this.el.contains(a)) a.blur();
    this.settle();
  }

  private repeats(c: Clip, grid: Grid) {
    const shot = c.row === 'fx' ? itemOf('fx', c.what)?.shot : undefined;
    return !!shot && c.end - c.t >= Math.max(shot.seconds, grid.beatLen) * 1.25;
  }
  private make(c: Clip, grid: Grid): HTMLElement[] {
    const out: HTMLElement[] = [];
    // Every field belongs to the clip it was made for, whatever may be selected by the time it speaks.
    const change = (what: Partial<Clip>, done: boolean) => {
      this.open = done ? null : () => change(what, true);
      this.edit.change(c.id, what, done);
    };
    if (c.what === WORDS) {
      const input = h('input', { type: 'text', id: 'plan-words', maxlength: '60', dir: 'auto', autocomplete: 'off', placeholder: 'What should the screens say?', 'aria-label': 'What the screens say' });
      input.addEventListener('input', () => change({ text: input.value }, false));
      // Typed and taken back again is no change for the browser, but it has been shown.
      for (const e of ['change', 'blur']) input.addEventListener(e, () => change({ text: input.value.trim() }, true));
      this.fresh.push((q) => document.activeElement !== input && (input.value = q.text ?? ''));
      out.push(h('div', { class: 'field text' }, input));
    }
    if (c.row === 'tint') {
      const names = ['First', 'Second', 'Third'];
      const all = names.map((n) => h('input', { type: 'color', 'aria-label': `${n} colour`, title: `${n} colour` }));
      const now = () => all.map((i) => i.value) as [string, string, string];
      for (const i of all) {
        i.addEventListener('input', () => change({ what: OWN_TINT, c: now() }, false));
        i.addEventListener('change', () => change({ what: OWN_TINT, c: now() }, true));
      }
      this.fresh.push((q) => hexes(q.what, q.c).forEach((v, i) => all[i].value !== v && (all[i].value = v)));
      out.push(h('div', { class: 'field mix', role: 'group', 'aria-label': 'Mix your own' }, h('span', null, 'Mix your own'), all));
    }
    if (hasPlaces(c)) {
      const pick = h('select', { 'aria-label': 'Where it comes from', onchange: () => change({ pat: pick.value as Clip['pat'] }, true) }, PLACES.map(([p, name]) => h('option', { value: p }, name)));
      this.fresh.push((q) => (pick.value = q.pat ?? 'all'));
      out.push(h('label', { class: 'field' }, h('span', null, 'Where'), pick));
    }
    if (this.repeats(c, grid)) out.push(this.choice('Repeats', [['beat', 'Every beat'], ['bar', 'Every bar']], (q) => q.every ?? itemOf(q.row, q.what)!.shot!.every, (v) => change({ every: v as Clip['every'] }, true)));
    if (hasPower(c)) {
      const range = h('input', { type: 'range', min: '0.2', max: '1', step: '0.05', 'aria-label': c.row === 'look' ? 'How much of it' : 'How strong' });
      const said = h('output', null);
      const paint = () => {
        const v = Number(range.value);
        said.textContent = `${Math.round(v * 100)}%`;
        range.style.setProperty('--v', `${((v - 0.2) / 0.8) * 100}%`);
        range.setAttribute('aria-valuetext', said.textContent);
      };
      range.addEventListener('input', () => (paint(), change({ power: Number(range.value) }, false)));
      range.addEventListener('change', () => change({ power: Number(range.value) }, true));
      this.fresh.push((q) => {
        const v = String(q.power ?? 1);
        if (said.textContent && range.value === v) return;
        range.value = v;
        paint();
      });
      out.push(h('label', { class: 'field' }, h('span', null, c.row === 'look' ? 'How much' : 'How strong'), range, said));
    }
    if (c.row === 'look') out.push(this.choice('Starts', STARTS.map(([v, name]) => [String(v), name]), (q) => String(startOf(q)), (v) => change({ fade: Number(v) }, true)));
    return out;
  }
  private choice(name: string, list: [string, string][], now: (c: Clip) => string, run: (v: string) => void) {
    const all = list.map(([v, text]) => h('button', { type: 'button', role: 'radio', 'data-v': v, onclick: () => run(v) }, text));
    const box = h('div', { class: 'pairs', role: 'radiogroup', 'aria-label': name }, all);
    box.addEventListener('keydown', (e) => {
      const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      const i = all.indexOf(e.target as HTMLButtonElement);
      if (!step || i < 0) return;
      e.preventDefault();
      const to = all[(i + step + all.length) % all.length];
      to.focus();
      to.click();
    });
    let last = '';
    this.fresh.push((c) => {
      const v = now(c);
      if (v === last) return;
      last = v;
      for (const b of all) {
        b.setAttribute('aria-checked', String(b.dataset.v === v));
        b.tabIndex = b.dataset.v === v ? 0 : -1;
      }
    });
    return h('div', { class: 'field' }, h('span', null, name), box);
  }

  /** Everything else that could lie in its place. */
  private others() {
    const c = this.clip;
    if (!c) return;
    const now = itemOf(c.row, c.what);
    const list = ITEMS.filter((i) => i.row === c.row && (c.row !== 'flash' || i.shelf === now?.shelf || !now) && i.what !== c.what);
    const el = h('div', { class: 'menu plan-swap', popover: 'auto', role: 'dialog', 'aria-label': 'Put something else in its place' },
      list.map((i) => h('button', { type: 'button', class: 'card', 'data-what': i.what, title: i.note, style: { '--led': i.led } }, h('span', { class: 'shot' }, picture(i.row, i.what)), h('b', null, i.name))));
    const at = (e: Event) => {
      const b = (e.target as Element).closest<HTMLElement>('.card');
      return (b && list.find((i) => i.what === b.dataset.what)) ?? null;
    };
    let last: Item | null = null;
    const point = (i: Item | null) => i !== last && this.edit.try((last = i));
    el.addEventListener('pointerover', (e) => e.pointerType === 'mouse' && point(at(e)));
    el.addEventListener('pointerleave', () => point(null));
    el.addEventListener('focusin', (e) => (e.target as Element).matches(':focus-visible') && point(at(e)));
    el.addEventListener('click', (e) => {
      const i = at(e);
      if (!i) return;
      el.hidePopover();
      this.edit.replace(i);
    });
    el.addEventListener('toggle', (e) => {
      if ((e as ToggleEvent).newState !== 'closed') return;
      point(null);
      el.remove();
    });
    document.body.append(el);
    el.showPopover();
    const a = this.bSwap.getBoundingClientRect();
    const m = el.getBoundingClientRect();
    // At the side, so that the middle of the stage can be seen.
    el.style.left = `${Math.max(12, innerWidth - m.width - 12)}px`;
    el.style.top = `${Math.max(12, a.top - m.height - 8)}px`;
    el.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  }
}
