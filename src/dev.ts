import * as THREE from 'three';
import { Pipeline } from './render/Pipeline';
import { makeNoise3D, SRC, U } from './render/shared';
import { Stage } from './venue/Stage';
import { Stadium } from './venue/Stadium';
import { Crowd, crowdUniforms } from './venue/Crowd';
import { Rig } from './venue/Rig';
import { Beams, makeGoboAtlas } from './fx/Beams';
import { LightMap } from './fx/LightMap';
import { Flares } from './fx/Flares';
import { stripUniforms } from './venue/Strips';

const canvas = document.getElementById('view') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.debug.onShaderError = (gl, prog, vs, fs) => {
  const v = gl.getShaderInfoLog(vs), f = gl.getShaderInfoLog(fs);
  console.error('SHADER', gl.getProgramInfoLog(prog), '\nVS:', v, '\nFS:', f);
  const src = gl.getShaderSource(v ? vs : fs)!.split('\n');
  const m = /ERROR: 0:(\d+)/.exec((v || f) ?? '');
  if (m) console.error(src.slice(+m[1] - 4, +m[1] + 3).map((l, i) => `${+m[1] - 3 + i}: ${l}`).join('\n'));
};
const t0 = performance.now();
U.uNoise3.value = makeNoise3D();
const gobo = makeGoboAtlas();
const pipe = new Pipeline(renderer);
const scene = new THREE.Scene(), vol = new THREE.Scene(), fl = new THREE.Scene();
const stage = new Stage(), stadium = new Stadium(), crowd = new Crowd(), rig = new Rig(stage);
console.log('build ms', performance.now() - t0, 'crowd', crowd.total, crowd.floorCount, 'fixtures', rig.all.length, rig.strobes.length, rig.blinders.length);
scene.add(stadium.group, stage.group, crowd.group, crowd.lights, rig.bodies, rig.panels);
const beams = new Beams(1600), gobos = new Beams(80, gobo), map = new LightMap(gobo), flares = new Flares();
vol.add(pipe.airlight, beams.mesh, gobos.mesh);
fl.add(flares.mesh);
const cam = new THREE.PerspectiveCamera(50, 1, 0.12, 3000);

// Placeholder screen content.
const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 304;
const g = cv.getContext('2d')!;
const gr = g.createLinearGradient(0, 0, 1024, 304); gr.addColorStop(0, '#1a2cff'); gr.addColorStop(0.5, '#ff2a6a'); gr.addColorStop(1, '#ffb52a');
g.fillStyle = gr; g.fillRect(0, 0, 1024, 304);
g.fillStyle = '#000'; for (let i = 0; i < 40; i++) g.fillRect(i * 26, 0, 13, 304);
g.fillStyle = '#fff'; g.font = '900 150px sans-serif'; g.textAlign = 'center'; g.fillText('LIVE', 512, 205);
const tx = new THREE.CanvasTexture(cv); tx.generateMipmaps = true; tx.minFilter = THREE.LinearMipmapLinearFilter; tx.colorSpace = THREE.SRGBColorSpace;
U.uContent.value = tx; U.uImag.value = tx;
const avg = new THREE.DataTexture(new Float32Array([0.35, 0.12, 0.25, 1, 0.05, 0.08, 0.5, 1, 0.5, 0.25, 0.1, 1, 0.3, 0.15, 0.25, 1]), 4, 1, THREE.RGBAFormat, THREE.FloatType); avg.needsUpdate = true;
U.uScreenAvg.value = avg;

const P = U.uSrcPos.value, C = U.uSrcCol.value;
P[SRC.main].set(0, 15, -58, 11); P[SRC.wingL].set(-30, 11, -54, 8); P[SRC.wingR].set(30, 11, -54, 8);
P[SRC.imagL].set(-51, 14, -42, 6); P[SRC.imagR].set(51, 14, -42, 6); P[SRC.rig].set(0, 26, -46, 14);
P[SRC.pyro].set(0, 7, -36, 8); P[SRC.flash].set(0, 18, -44, 16); P[SRC.sky].set(0, 90, -90, 60);

type Shot = { pos: [number, number, number]; look: [number, number, number]; fov: number };
const shots: Record<string, Shot> = {
  foh: { pos: [0, 9.5, 36], look: [0, 14.5, -50], fov: 54 },
  wide: { pos: [38, 34, 66], look: [0, 10, -40], fov: 58 },
  crowd: { pos: [6, 1.9, 6], look: [-1, 9, -50], fov: 62 },
  stage: { pos: [0, 8, -56], look: [0, 12, 40], fov: 66 },
  drone: { pos: [-95, 128, 150], look: [0, 0, -14], fov: 50 },
  sky: { pos: [150, 60, 250], look: [0, 30, -20], fov: 46 },
  close: { pos: [14, 7, -28], look: [-4, 10, -56], fov: 50 },
};
(window as any).dev = {
  crowd, rig, stage, U, pipe, crowdUniforms, stripUniforms,
  shot(name: string, w: number, h: number, opt: any = {}) {
    const s = shots[name];
    pipe.setQuality({ samples: opt.samples ?? 4, volDiv: opt.vol ?? 2, bloomLevels: 7 });
    renderer.setPixelRatio(1); renderer.setSize(w, h, false); pipe.resize(w, h);
    cam.fov = s.fov; cam.aspect = w / h; cam.position.set(...s.pos); cam.lookAt(...s.look); cam.updateProjectionMatrix();
    const time = opt.time ?? 10; U.uTime.value = time; U.uBeat.value = opt.beat ?? 4.0; U.uWind.value.set(time * 0.004, time * 0.001, time * 0.003);
    C[0].setScalar(opt.scr ?? 3); C[1].setScalar(2); C[2].setScalar(2); C[3].setScalar(2); C[4].setScalar(2);
    const beat = U.uBeat.value;
    for (const f of rig.all) {
      f.level = 0; f.prism = 0; f.gobo = -1; f.zoom = 1;
      const A = [0.02, 0.12, 1], B = [1, 0.02, 0.22];
      const c = (f.col % 2 ? A : B); [f.r, f.g, f.b] = c;
      switch (f.group) {
        case 'halo0': case 'halo1': case 'halo2': f.level = 0.8; { const k = 0.55 + f.row * 0.5; f.aim(Math.cos(f.a) * k, -0.8, Math.sin(f.a) * k + 0.5); [f.r, f.g, f.b] = f.row === 1 ? [1, 0.9, 0.75] : A; } break;
        case 'roof': f.level = 0.7; f.aim(f.u * 0.8, -0.6, 1); break;
        case 'spot': f.level = 0.8; f.gobo = 0 + f.col % 9; f.aim(f.u * 1.2, -0.55, 1); [f.r, f.g, f.b] = [1, 0.55, 0.2]; break;
        case 'wash': f.level = 0.7; f.aim(f.u * 0.4, -1, 0.6); break;
        case 'ladder': f.level = 1; f.aim(f.u * 0.9, 0.12 + (f.v - 0.4) * 0.7, 1); break;
        case 'floor': f.level = 0.9; f.aim(f.u * 0.7, 1, 0.25); [f.r, f.g, f.b] = [0.1, 0.8, 1]; break;
        case 'riser': f.level = 0.9; f.aim(f.u * 0.9, 1, 0.1); break;
        case 'arch': f.level = 0.9; f.aim(-f.u * 0.4, 0.05 - f.v * 0.3, 1); break;
        case 'sky': f.level = 0.9; f.aim(f.u * 0.45, 1, f.row ? 0 : -0.1); [f.r, f.g, f.b] = [0.75, 0.88, 1]; break;
        case 'rim': f.level = opt.rim ?? 0.7; f.aim(-Math.cos(f.a) * 0.9, -0.8, -Math.sin(f.a) * 0.9 - 0.2); break;
        case 'delay': f.level = 0.7; f.aim(f.u * 0.3 + (f.col % 3 - 1) * 0.35, f.row ? 1 : -0.6, 0.6); break;
        case 'runway': f.level = 0.8; f.aim(f.row ? Math.cos(f.a) * 0.5 : f.u * 1.2, 1, f.row ? Math.sin(f.a) * 0.5 : 0); [f.r, f.g, f.b] = [1, 0.85, 0.6]; break;
        case 'tower': f.level = 0.8; f.aim(-f.u * 0.5 + (f.col - 1.5) * 0.25, 0.7, 0.8); break;
        case 'follow': f.level = 1; [f.r, f.g, f.b] = [1, 0.95, 0.85]; f.aimAt(0, 6, -48); break;
      }
      if (opt.only && !opt.only.includes(f.group)) f.level = 0;
    }
    stage.halos.forEach((h, i) => { h.tilt = 0.45 + i * 0.08; h.y = (1 - i) * 1.3; });
    stage.updateHalos(); rig.update(0); rig.snap(); rig.update(0);
    for (const p of rig.strobes) { p.level = opt.strobe ?? 0; p.r = p.g = p.b = 1; }
    for (const p of rig.blinders) p.level = opt.blind ?? 0;
    for (let i = 0; i < 7; i++) { stripUniforms.uStrip.value[i].set(opt.strip ?? 1, 0.5, 1, opt.sl ?? 0.8); stripUniforms.uStripA.value[i].set(0.05, 0.2, 1); stripUniforms.uStripB.value[i].set(1, 0.02, 0.25); }
    crowdUniforms.uMoodA.value.set(0.6, 0.6, opt.jump ?? 0.5, opt.hands ?? 0.6); crowdUniforms.uMoodB.value.set(0, opt.wave ?? 0, opt.phone ?? 0.12, 0.7);
    crowdUniforms.uWrist.value.set(opt.wrist ?? 2, 0.5, 1, opt.wl ?? 1.0); crowdUniforms.uWristA.value.set(0.1, 0.4, 1); crowdUniforms.uWristB.value.set(1, 0.1, 0.3);
    crowdUniforms.uTorch.value.set(opt.torch ?? 0, 1);
    beams.begin(); gobos.begin(); map.begin(); flares.begin();
    const px = pipe.volPixel(cam); beams.setPixelSize(px); gobos.setPixelSize(px);
    const e = rig.emit(beams, gobos, map, flares);
    beams.end(); gobos.end(); flares.end();
    C[SRC.rig].set(...e.rig).multiplyScalar(0.004); C[SRC.flash].set(...e.flash).multiplyScalar(0.05);
    crowd.update(cam.position); pipe.syncCamera(cam);
    const T = performance.now();
    map.render(renderer);
    pipe.render(scene, vol, fl, cam, 10);
    renderer.getContext().finish();
    void beat;
    return { ms: performance.now() - T, beams: beams.count, tris: renderer.info.render.triangles };
  },
};
(window as any).ready = true;
