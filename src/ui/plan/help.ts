import { h } from '../dom';

/** The key for shortcuts, as it is called on this machine. */
export const MOD = /Mac|iP(hone|ad|od)/.test(navigator.platform) ? '⌘' : 'Ctrl ';
export const coarse = () => matchMedia('(pointer: coarse)').matches;

const KEYS: [string, string][] = [
  ['Space', 'Play or pause'],
  ['← →', 'Back or forward one bar. A selected piece moves by a beat, with Shift by a bar'],
  ['↑ ↓', 'To the piece above or below'],
  ['Enter', 'Settings of a piece, or put a card in'],
  ['Shift click', 'Select several pieces. Or draw a frame around them'],
  [`${MOD}C, V, D`, 'Copy, paste at the playhead, duplicate'],
  ['Del', 'Take a piece off'],
  [`${MOD}Z, Y`, 'Undo, redo'],
  ['Alt', 'Held while dragging: put it anywhere, not only on the beat'],
  ['+ −', `Zoom, also with ${MOD.trim()} and the wheel`],
  ['Esc', 'Call off a drag, let go of a piece, back to the show'],
];
const TOUCH: [string, string][] = [
  ['Tap a card', 'Puts it at the playhead'],
  ['Pull a card', 'Up to the song, or hold it for a moment first'],
  ['Tap a piece', 'Shows its settings. After that you can drag it, or pull its ends'],
  ['Hold a piece', 'Takes it along at once'],
  ['One finger', 'Moves the song. On the bar numbers it moves the playhead'],
  ['Two fingers', 'Make the song larger or smaller'],
];

/** What keys and fingers can do in here. */
export function showHelp() {
  const touch = coarse();
  const d = h('dialog', { 'aria-label': touch ? 'Fingers' : 'Keys' },
    h('h3', null, touch ? 'Fingers' : 'Keys'),
    h('dl', null, (touch ? TOUCH : KEYS).map(([k, v]) => [h('dt', null, k), h('dd', null, v)])),
    h('div', { class: 'pair' }, h('button', { type: 'button', class: 'btn main', autofocus: true, onclick: () => d.close() }, 'Close')));
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', (e) => e.target === d && d.close());
  document.body.append(d);
  d.showModal();
}
