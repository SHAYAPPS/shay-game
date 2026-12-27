/**
 * Which key plays what. The rows of the desk are the rows of the keyboard, so after a while the hands find everything by
 * themselves. Keys go by their place and not by their letter, so this works with every keyboard.
 */
const row = (letters: string) => [...letters].map((l) => `Key${l}`);
export const LOOK_KEYS = row('QWERTYUIOP');
export const LASER_KEYS = row('ASDFGHJK');
export const TINT_KEYS = row('ZXCVBNM');
/** On for as long as they are held. The same numbers as always. */
export const FLASH_KEYS: [code: string, what: string][] = [['Digit1', 'strobe'], ['Digit2', 'blind'], ['Digit3', 'fan'], ['Digit4', 'white'], ['Digit5', 'black']];
export const FIRE_KEYS: [code: string, what: string][] = [
  ['Digit6', 'flame'], ['Digit7', 'co2'], ['Digit8', 'spark'], ['Digit9', 'confetti'], ['Digit0', 'firework'], ['Minus', 'fireball'], ['Equal', 'comet'], ['KeyL', 'waterfall'], ['Semicolon', 'streamer'],
];
export const BANK_UP = ['ArrowUp', 'BracketLeft'];
export const BANK_DOWN = ['ArrowDown', 'BracketRight'];
export const ALL_OFF = 'Backspace';
export const SCREENS_AUTO = 'Comma';
export const SCREENS_WORDS = 'Period';
export const SCREENS_PICTURES = 'Slash';

/** The number block does the same as the numbers above the letters. */
export const plain = (code: string) => code.replace(/^Numpad(?=\d$)/, 'Digit');

const SIGNS: Record<string, string> = { Minus: '−', Equal: '=', Semicolon: ';', Comma: ',', Period: '.', Slash: '/', Backspace: '⌫' };
const printed = new Map<string, string>();
/** What is written on a key. */
export const cap = (code: string) => printed.get(code) ?? SIGNS[code] ?? code.replace(/^(Key|Digit)/, '');

/** On a French or German keyboard other letters are printed on some of these keys. Where the browser knows, `then` is called. */
export async function readKeyboard(then: () => void) {
  const board = (navigator as { keyboard?: { getLayoutMap?(): Promise<Map<string, string>> } }).keyboard;
  try {
    const map = await board?.getLayoutMap?.();
    if (!map) return;
    for (const code of [...LOOK_KEYS, ...LASER_KEYS, ...TINT_KEYS, 'KeyL', 'Semicolon', 'Minus', 'Equal', 'Comma', 'Period', 'Slash']) {
      const c = map.get(code);
      if (c && c !== '-' && /^[\x21-\u024f]$/.test(c)) printed.set(code, c === 'ß' ? c : c.toUpperCase());
    }
    then();
  } catch {
    // The usual letters will do.
  }
}
