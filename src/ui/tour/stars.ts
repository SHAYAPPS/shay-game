import { h } from '../dom';

const SHAPE = 'M12 1.8l3.05 6.5 7.1.86-5.24 4.88 1.38 7.02L12 17.6l-6.29 3.46 1.38-7.02L1.85 9.16l7.1-.86z';
const NS = 'http://www.w3.org/2000/svg';
let ids = 0;

export interface StarRow {
  el: HTMLElement;
  /** 0..5; a fraction fills part of a star. */
  set(v: number): void;
}

/** Five stars, filled as far as earned. */
export function starRow(size = 26): StarRow {
  const id = `st${++ids}`;
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 130 24');
  s.setAttribute('width', String((size * 130) / 24));
  s.setAttribute('height', String(size));
  s.setAttribute('aria-hidden', 'true');
  const clip = document.createElementNS(NS, 'clipPath');
  clip.id = id;
  const rect = document.createElementNS(NS, 'rect');
  rect.setAttribute('height', '24');
  rect.setAttribute('width', '0');
  clip.append(rect);
  s.append(clip);
  for (const lit of [false, true]) {
    const g = document.createElementNS(NS, 'g');
    if (lit) g.setAttribute('clip-path', `url(#${id})`);
    g.setAttribute('class', lit ? 'lit' : 'dim');
    for (let i = 0; i < 5; i++) {
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', SHAPE);
      p.setAttribute('transform', `translate(${i * 26.5} 0)`);
      g.append(p);
    }
    s.append(g);
  }
  const word = h('span', { class: 'sr' });
  const el = h('span', { class: 'stars' }, word);
  el.append(s);
  let last = -1;
  return {
    el,
    set(v) {
      const q = Math.round(v * 60) / 60;
      if (q === last) return;
      last = q;
      const full = Math.floor(q + 1e-6);
      // Each star is 20.3 wide and 26.5 apart; the gap between two is skipped.
      rect.setAttribute('width', String(full * 26.5 + (q - full) * 20.3 + 1.85));
      word.textContent = `${full} of 5 stars`;
    },
  };
}
