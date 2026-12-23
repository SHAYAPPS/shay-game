// Developer helper: contact sheet of many dev shots. node tools/sheet.mjs URL OUT.png W H COLS 'label::shot::{json}' ...
import { createRequire } from 'node:module';
const require = createRequire('/opt/node22/lib/node_modules/');
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = createRequire(import.meta.url)('playwright')); }
const [, , url, out, w, h, cols, ...jobs] = process.argv;
const b = await chromium.launch({ args: ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: +w, height: +h } });
p.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/GPU stall/.test(m.text()) && console.log('[page]', m.text().slice(0, 1500)));
p.on('pageerror', (e) => console.log('[error]', e.message, e.stack?.slice(0, 600)));
await p.goto(url);
await p.waitForFunction('window.ready', null, { timeout: 120000 });
const shots = [];
for (const j of jobs) {
  const [label, shot, opt = '{}'] = j.split('::');
  const r = await p.evaluate(([s, W, H, o]) => (s.startsWith('v:') ? window.dev.visual(s.slice(2), W, H, JSON.parse(o)) : window.dev.shot(s, W, H, JSON.parse(o))), [shot, +w, +h, opt]);
  shots.push([`${label} ${r.look ?? ''}`, (await p.screenshot({ type: 'jpeg', quality: 90 })).toString('base64')]);
}
const rows = Math.ceil(shots.length / +cols);
const q = await b.newPage({ viewport: { width: +w * +cols, height: +h * rows } });
await q.setContent(`<body style="margin:0;background:#000;display:grid;grid-template-columns:repeat(${cols},${w}px)">${shots.map(([l, s]) => `<div style="position:relative;height:${h}px"><img src="data:image/jpeg;base64,${s}" width=${w} height=${h}><b style="position:absolute;left:6px;top:4px;font:600 13px sans-serif;color:#fff;text-shadow:0 0 4px #000">${l}</b></div>`).join('')}</body>`);
await q.screenshot({ path: out });
await b.close();
