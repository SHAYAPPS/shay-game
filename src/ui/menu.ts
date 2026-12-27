import { clamp } from '../core/math';
import { h } from './dom';

export interface Item {
  label: string;
  note?: string;
  checked?: boolean;
  run: () => void;
}

/** A small list of choices next to the button that opened it. Closes on Escape, a click elsewhere, or a choice. */
export function openMenu(anchor: HTMLElement, items: (Item | null)[], name: string, closed?: () => void) {
  const pickOne = items.some((i) => i?.checked !== undefined);
  const el = h('div', { class: 'menu', popover: 'auto', role: 'menu', 'aria-label': name });
  for (const i of items) {
    if (!i) {
      el.append(h('hr', null));
      continue;
    }
    const b = h('button', { type: 'button', role: pickOne ? 'menuitemradio' : 'menuitem', tabindex: '-1' }, i.label, i.note ? h('small', null, i.note) : null);
    if (pickOne) b.setAttribute('aria-checked', String(!!i.checked));
    b.addEventListener('click', () => {
      el.hidePopover();
      i.run();
    });
    el.append(b);
  }
  el.addEventListener('keydown', (e) => {
    const all = [...el.querySelectorAll('button')];
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[e.key];
    if (e.key === 'Tab') el.hidePopover();
    if (to === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    all[(to + all.length) % all.length].focus();
  });
  el.addEventListener('toggle', (e) => {
    if ((e as ToggleEvent).newState !== 'closed') return;
    el.remove();
    closed?.();
  });
  document.body.append(el);
  el.showPopover();
  const a = anchor.getBoundingClientRect();
  const m = el.getBoundingClientRect();
  const above = a.top > innerHeight - a.bottom;
  el.style.left = `${clamp(a.left + a.width / 2 > innerWidth / 2 ? a.right - m.width : a.left, 12, Math.max(12, innerWidth - m.width - 12))}px`;
  el.style.top = `${clamp(above ? a.top - m.height - 8 : a.bottom + 8, 12, Math.max(12, innerHeight - m.height - 12))}px`;
  (el.querySelector<HTMLElement>('[aria-checked="true"]') ?? el.querySelector('button'))?.focus({ preventScroll: true });
  return el;
}

/** Ask for one line of text. Resolves to null when the person changes their mind. */
export function askText(title: string, value: string, ok: string): Promise<string | null> {
  return new Promise((done) => {
    const input = h('input', { type: 'text', value, maxlength: '80', 'aria-label': title, autocomplete: 'off' });
    let out: string | null = null;
    const d = h(
      'dialog',
      { 'aria-label': title },
      h('form', {
        method: 'dialog',
        onsubmit: (e: Event) => {
          e.preventDefault();
          out = input.value.trim() || null;
          d.close();
        },
      },
        h('h3', null, title),
        input,
        h('div', { class: 'pair' }, h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Cancel'), h('button', { type: 'submit', class: 'btn main' }, ok)),
      ),
    );
    d.addEventListener('close', () => {
      d.remove();
      done(out);
    });
    document.body.append(d);
    d.showModal();
    input.select();
  });
}

export function showKeys() {
  const rows: [string, string][] = [
    ['Space', 'Play or pause'],
    ['← →', 'Back or forward 5 seconds'],
    ['P, N', 'Previous or next song'],
    ['↑ ↓', 'Volume'],
    ['M', 'Mute'],
    ['1 to 0', 'Lights and effects on top of the show'],
    ['C', 'Next camera'],
    ['E, K', 'Plan the lights, play them by hand'],
    ['L, comma', 'Set list, settings'],
    ['F', 'Full screen'],
    ['R', 'Film the show'],
    ['T', 'New take of this show'],
    ['W A S D, Q E', 'Fly, when the camera is yours'],
    ['Esc', 'Close what is open'],
  ];
  const d = h('dialog', { 'aria-label': 'Keyboard' }, h('h3', null, 'Keyboard'), h('dl', null, rows.map(([k, v]) => [h('dt', null, k), h('dd', null, v)])), h('div', { class: 'pair' }, h('button', { type: 'button', class: 'btn main', autofocus: true, onclick: () => d.close() }, 'Close')));
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', (e) => e.target === d && d.close());
  document.body.append(d);
  d.showModal();
}
