import { clamp } from '../../core/math';
import { h } from '../dom';

/** A fader like on a real desk. It lies down where there is no height for it. */
export class Fader {
  private readonly cap = h('i', { class: 'cap' });
  private readonly slot = h('span', { class: 'slot' }, this.cap);
  readonly el: HTMLElement;
  private v = 1;
  private grab: { id: number; off: number } | null = null;

  constructor(name: string, private readonly set: (v: number) => void) {
    this.el = h('div', { class: 'fader', role: 'slider', tabindex: '0', 'aria-label': name, 'aria-valuemin': '0', 'aria-valuemax': '100', title: `${name}. Double-click for full` }, this.slot);
    this.el.addEventListener('pointerdown', (e) => {
      if (e.button || this.grab) return;
      e.preventDefault();
      this.el.setPointerCapture(e.pointerId);
      const at = this.at(e);
      // Taken by its cap the fader does not jump; anywhere else it comes to the finger.
      const near = Math.abs(at - this.v) * this.length < 26;
      this.grab = { id: e.pointerId, off: near ? this.v - at : 0 };
      if (!near) this.move(at);
    });
    this.el.addEventListener('pointermove', (e) => {
      if (this.grab?.id === e.pointerId) this.move(this.at(e) + this.grab.off);
    });
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) this.el.addEventListener(n, (e) => this.grab?.id === e.pointerId && (this.grab = null));
    this.el.addEventListener('dblclick', () => this.move(1));
    this.el.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.move(this.v - Math.sign(e.deltaY) * 0.05);
    }, { passive: false });
    this.show();
  }
  /** The keyboard, while the fader has the focus. */
  key(code: string): boolean {
    const to: Record<string, number> = { ArrowUp: this.v + 0.05, ArrowRight: this.v + 0.05, ArrowDown: this.v - 0.05, ArrowLeft: this.v - 0.05, PageUp: this.v + 0.2, PageDown: this.v - 0.2, Home: 0, End: 1 };
    if (!(code in to)) return false;
    this.move(to[code]);
    return true;
  }
  get value() {
    return this.v;
  }
  set value(v: number) {
    this.v = clamp(v, 0, 1);
    this.show();
  }
  private get length() {
    const r = this.slot.getBoundingClientRect();
    return Math.max(1, r.width, r.height);
  }
  private at(e: PointerEvent) {
    const r = this.slot.getBoundingClientRect();
    return r.height > r.width ? 1 - (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
  }
  private move(v: number) {
    const to = Math.round(clamp(v, 0, 1) * 100) / 100;
    if (to === this.v) return;
    this.value = to;
    this.set(to);
  }
  private show() {
    this.el.style.setProperty('--v', this.v.toFixed(3));
    this.el.setAttribute('aria-valuenow', String(Math.round(this.v * 100)));
    this.el.setAttribute('aria-valuetext', `${Math.round(this.v * 100)}%`);
  }
}
