/** Developer page: stage any look at any beat and take stills. Not part of the app. */
import * as THREE from 'three';
import { World } from './World';
import { U } from './render/shared';
import { LOOKS, PRESHOW, type LookMaker } from './show/looks';
import { PALETTES } from './show/palettes';
import type { Touch } from './show/runner';
import { quietSignals, SongReader } from './show/signals';
import { designShow } from './show/designer';
import type { SongMap } from './audio/analysis/types';
import { unpack, type Sheet } from './audio/sheet';
import type { Cue, Look, ShowPlan } from './show/types';
import { Rng } from './core/math';
import { poseShot } from './camera/Director';
import { GEAR, type GearId, type SiteId } from './venue/site';
import { venue } from './venue/sites';

const canvas = document.getElementById('view') as HTMLCanvasElement;
const world = new World(canvas);
world.renderer.debug.onShaderError = (gl, prog, vs, fs) => {
  const v = gl.getShaderInfoLog(vs), f = gl.getShaderInfoLog(fs);
  console.error('SHADER', gl.getProgramInfoLog(prog), '\nVS:', v, '\nFS:', f);
  const src = gl.getShaderSource(v ? vs : fs)!.split('\n');
  const m = /ERROR: 0:(\d+)/.exec((v || f) ?? '');
  if (m) console.error(src.slice(+m[1] - 4, +m[1] + 3).map((l, i) => `${+m[1] - 3 + i}: ${l}`).join('\n'));
};

type Shot = { pos: [number, number, number]; look: [number, number, number]; fov: number };
const shots: Record<string, Shot> = {
  foh: { pos: [0, 7.6, 21.5], look: [0, 14.2, -50], fov: 62 },
  wide: { pos: [38, 34, 66], look: [0, 10, -40], fov: 58 },
  crowd: { pos: [6, 1.9, 6], look: [-1, 9, -50], fov: 62 },
  stage: { pos: [0, 8, -56], look: [0, 12, 40], fov: 66 },
  drone: { pos: [-95, 128, 150], look: [0, 0, -14], fov: 50 },
  sky: { pos: [150, 60, 250], look: [0, 30, -20], fov: 46 },
  dj: { pos: [2.2, 6.1, -42.2], look: [0, 6.0, -47.6], fov: 30 },
  dancers: { pos: [-10, 3.6, -29], look: [-13, 3.5, -41], fov: 46 },
  imag: { pos: [45, 13.5, -14], look: [51.5, 14.5, -43], fov: 42 },
  close: { pos: [14, 7, -28], look: [-4, 10, -56], fov: 50 },
};
const over = { strobe: false, blind: false, black: false, white: false, laser: false, palette: null, safe: false, play: null as Touch | null };

function stageLook(l: Look, pal: number, p0: number, kind: Cue['kind']): ShowPlan {
  const cue: Cue = { t: 0, end: 1000, beat: 0, beats: 2000, look: l, pal: PALETTES[pal], kind, section: 0, p0, p1: p0, fade: 0, energy: 0.9, visual: 0, shots: 'epic', fill: 'none' };
  return { seed: 1, style: 'electronic', cues: [cue], fx: [], palettes: [PALETTES[pal]] };
}

function frame(shot: string, w: number, h: number, opt: any) {
  const [cn, ck = '0.5', cs = '1', cr = '0.4'] = shot.startsWith('c:') ? shot.slice(2).split(',') : [];
  const q = cn ? poseShot(cn, +ck, +cs, +cr) : null;
  const v = shot.startsWith('v:') ? world.site.camera.fixed[shot.slice(2) as 'foh']() : q;
  const s: Shot = opt.pos ? { pos: opt.pos, look: opt.look, fov: opt.fov ?? 55 } : v ? { pos: [v.x, v.y, v.z], look: [v.tx, v.ty, v.tz], fov: v.fov } : shots[shot];
  world.pipe.setQuality({ samples: opt.samples ?? 4, volDiv: opt.vol ?? 2, bloomLevels: 7 });
  world.renderer.setPixelRatio(1); world.renderer.setSize(w, h, false); world.pipe.resize(w, h);
  world.cam.fov = s.fov; world.cam.aspect = w / h; world.cam.position.set(...s.pos); world.cam.up.set(0, cn === 'top' ? 0 : 1, cn === 'top' ? -1 : 0); world.cam.lookAt(...s.look); if (q?.roll) world.cam.rotateZ(q.roll); world.cam.updateProjectionMatrix();
  const T = performance.now();
  world.draw(10);
  world.renderer.getContext().finish();
  return { ms: Math.round(performance.now() - T), beams: world.beams.count };
}

(window as any).dev = {
  world, U, LOOKS, over,
  shot(name: string, w: number, h: number, opt: any = {}) {
    if (opt.site) world.enter(venue(opt.site as SiteId, { kit: new Set((opt.kit === 'all' ? GEAR : opt.kit ?? []) as GearId[]), name: opt.name ?? 'Nova', variant: opt.variant, sign: opt.sign }));
    if (opt.share !== undefined) world.crowd.admit(opt.share);
    const fam = opt.family as keyof typeof LOOKS | undefined;
    const l = fam ? (LOOKS[fam][opt.i ?? 0] as LookMaker)(new Rng(opt.seed ?? 5), opt.e ?? 0.9) : PRESHOW;
    const kind = fam === 'peak' ? 'drop' : fam === 'calm' ? 'break' : fam === 'groove' ? 'verse' : fam ?? 'intro';
    world.runner.setPlan(stageLook(l, opt.pal ?? 0, opt.p ?? 0.5, kind as Cue['kind']));
    const sig = quietSignals();
    const spb = 60 / 128;
    const beat = opt.beat ?? 16.12;
    sig.playing = true; sig.spb = spb; sig.energy = opt.e ?? 0.9;
    const steps = 50;
    for (let i = 0; i < steps; i++) {
      const b = beat - ((steps - 1 - i) / 30) / spb;
      sig.t = b * spb; sig.beat = b;
      const x = b - Math.floor(b);
      sig.kick = Math.exp((-x * spb) / 0.13); sig.low = 0.4 + 0.5 * sig.kick; sig.mid = 0.6; sig.high = 0.5; sig.loud = 0.8;
      sig.snare = Math.floor(b) % 2 ? sig.kick : 0; sig.hat = Math.exp((-((b * 2) % 1) * spb) / 0.1);
      for (let k = 0; k < 16; k++) sig.spec[k] = Math.max(0, Math.min(1, 0.85 - k * 0.035 + 0.22 * Math.sin(k * 2.1 + b * 3)));
      world.step(sig, 1 / 30, over);
    }
    if (opt.imag !== undefined) { const im = world.imag as any; im.mat.uniforms.uMode.value = opt.imag; if (opt.cam !== undefined) im.shot = opt.cam; for (let i = 0; i < 2; i++) im.render(world.renderer, world.scene, world.performers, world.time); }
    if (opt.house !== undefined) world.house = opt.house;
    world.fx.clear();
    for (const [kind, pat, power, dur, gap, age, seed] of opt.fx ?? []) world.fx.trigger(kind, pat, power, dur, gap, seed ?? 3, -age);
    return { look: l.name, ...frame(name, w, h, opt) };
  },
};

// ---- a flat view of the LED content on its own
const flat = new THREE.Scene();
const flatMat = new THREE.ShaderMaterial({
  glslVersion: THREE.GLSL3, uniforms: { t: { value: world.screens.rt.texture } }, vertexShader: 'out vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy,0.,1.); }',
  fragmentShader: 'precision highp float; in vec2 u; out vec4 o; uniform sampler2D t; void main(){ vec3 c = texture(t,u).rgb; c = c/(1.+max(c-.8,0.)); vec2 q = vec2((u.x-.5)*8.4,(u.y-.5)*2.5-.03); float m = step(abs(q.x),1.8)*step(abs(q.y),1.); float i = floor((abs(q.x)-1.875)/.39); m = max(m, step(0.,i)*step(i,5.5)*step(abs(fract((abs(q.x)-1.875)/.39)-.5),.346)); o = vec4(pow(c*mix(.35,1.,m),vec3(1./2.2)),1.); }',
});
flat.add(Object.assign(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), flatMat), { frustumCulled: false }));
(window as any).dev.visual = async (name: string, w: number, h: number, opt: any = {}) => {
  const { FAMILIES } = await import('./screens/visuals');
  (FAMILIES as any).title = [name];
  world.screens.setSize(w, h);
  const l = { ...PRESHOW, screens: 'title' as const };
  const plan = stageLook(l, opt.pal ?? 0, opt.p ?? 0.6, 'drop');
  plan.cues[0].visual = opt.v ?? 3; plan.cues[0].t = -50;
  world.runner.setPlan(plan);
  (world.screens as any).key = '';
  const sig = quietSignals(); const spb = 60 / 128; const beat = opt.beat ?? 40.12;
  sig.playing = true; sig.spb = spb; sig.energy = 0.9;
  for (let i = 0; i < 20; i++) {
    const b = beat - ((19 - i) / 30) / spb; sig.t = b * spb; sig.beat = b;
    sig.kick = Math.exp((-(b - Math.floor(b)) * spb) / 0.13); sig.low = 0.4 + 0.5 * sig.kick; sig.mid = 0.6; sig.high = 0.5;
    for (let k = 0; k < 16; k++) sig.spec[k] = Math.max(0, Math.min(1, 0.85 - k * 0.035 + 0.22 * Math.sin(k * 2.1 + b * 3)));
    world.step(sig, 1 / 30, over);
  }
  world.renderer.setPixelRatio(1); world.renderer.setSize(w, h, false);
  world.screens.render(world.renderer);
  world.renderer.setRenderTarget(null); world.renderer.autoClear = false; world.renderer.render(flat, new THREE.Camera());
  world.renderer.getContext().finish();
  return { look: name };
};
/** Any moment of a song that has been learned beforehand, with the show as the visitor would see it. */
const known = new Map<string, { map: SongMap; plan: ShowPlan }>();
(window as any).dev.song = async (id: string, t: number, view: string, w: number, h: number, opt: any = {}) => {
  let k = known.get(id);
  if (!k) {
    const sheet: Sheet = await (await fetch(`music/${id}.json`)).json();
    const map = unpack(sheet.map);
    known.set(id, (k = { map, plan: designShow(map, { seed: opt.seed ?? 1, notes: sheet.show }) }));
  }
  const { map, plan } = k;
  const sr = world.screens;
  sr.setSong(opt.title ?? id, opt.artist ?? '', null);
  world.runner.setPlan(plan, map.downbeat);
  world.fx.setPlan(plan);
  world.fx.clear();
  await sr.prepare(world.renderer, plan);
  const reader = new SongReader(map);
  const run = opt.run ?? 3;
  for (let i = 0; i <= run * 30; i++) world.step(reader.read(Math.max(0, t - run + i / 30), true), 1 / 30, over);
  await document.fonts.ready;
  world.step(reader.read(t, true), 1 / 60, over);
  const cue = plan.cues.find((c) => t >= c.t && t < c.end);
  return { look: cue?.look.name, screens: cue?.look.screens, kind: cue?.kind, pal: cue?.pal.name, ...frame(view, w, h, opt) };
};
(window as any).dev.plan = async (id: string) => {
  await (window as any).dev.song(id, 5, 'foh', 64, 36, { run: 0 });
  const { plan } = known.get(id)!;
  return { cues: plan.cues.map((c) => [+c.t.toFixed(1), c.kind, c.look.name, c.look.screens, c.fill, c.shots]), fx: plan.fx.map((f) => [+f.t.toFixed(2), f.kind, f.pat, +f.dur.toFixed(2)]) };
};
(window as any).ready = true;
