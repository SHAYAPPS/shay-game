// Developer helper: open the dev scene in headless Chromium and save stills.
import { createRequire } from 'node:module';
const require = createRequire('/opt/node22/lib/node_modules/');
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = createRequire(import.meta.url)('playwright')); }
const [, , url, out, w = '1280', h = '720', ...jobs] = process.argv;
const b = await chromium.launch({ args: ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: +w, height: +h } });
p.on('console', (m) => console.log('[page]', m.text().slice(0, 1800)));
p.on('pageerror', (e) => console.log('[error]', e.message, e.stack?.slice(0, 600)));
await p.goto(url);
await p.waitForFunction('window.ready', null, { timeout: 120000 });
for (const j of jobs) {
  const [name, shot, opt = '{}'] = j.split('::');
  const r = await p.evaluate(([s, W, H, o]) => window.dev.shot(s, W, H, JSON.parse(o)), [shot, +w, +h, opt]);
  await p.screenshot({ path: `${out}/${name}.png` });
  console.log(name, JSON.stringify(r));
}
await b.close();
