import * as THREE from 'three';
import { Pipeline } from './render/Pipeline';
import { makeNoise3D, SRC, U } from './render/shared';
import { Stage } from './venue/Stage';
import { Stadium } from './venue/Stadium';
import { Crowd } from './venue/Crowd';
import { Rig } from './venue/Rig';
import { Beams, makeGoboAtlas } from './fx/Beams';
import { LightMap } from './fx/LightMap';
import { Flares } from './fx/Flares';
import { Screens } from './screens/Screens';
import { Runner, type Overrides } from './show/runner';
import type { Signals } from './show/signals';

/** The whole venue and everything that glows in it, advanced one frame at a time. */
export class World {
  readonly renderer: THREE.WebGLRenderer;
  readonly pipe: Pipeline;
  readonly scene = new THREE.Scene();
  /** Beams, haze, smoke and fire: drawn at reduced resolution. */
  readonly vol = new THREE.Scene();
  readonly glints = new THREE.Scene();
  readonly cam = new THREE.PerspectiveCamera(50, 1, 0.12, 3000);
  readonly stage = new Stage();
  readonly stadium = new Stadium();
  readonly crowd = new Crowd();
  readonly rig: Rig;
  readonly runner: Runner;
  readonly beams = new Beams(1900);
  readonly gobos: Beams;
  readonly map: LightMap;
  readonly flares = new Flares();
  readonly screens = new Screens();
  time = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.info.autoReset = false;
    U.uNoise3.value = makeNoise3D();
    const gobo = makeGoboAtlas();
    this.pipe = new Pipeline(this.renderer);
    this.gobos = new Beams(80, gobo);
    this.map = new LightMap(gobo);
    this.rig = new Rig(this.stage);
    this.runner = new Runner(this.rig, this.stage);
    U.uImag.value = this.screens.rt.texture;
    this.scene.add(this.stadium.group, this.stage.group, this.crowd.group, this.crowd.lights, this.rig.bodies, this.rig.panels);
    this.vol.add(this.pipe.airlight, this.beams.mesh, this.gobos.mesh);
    this.glints.add(this.flares.mesh);

    const P = U.uSrcPos.value;
    P[SRC.main].set(0, 15, -58, 11);
    P[SRC.wingL].set(-30, 11, -54, 8);
    P[SRC.wingR].set(30, 11, -54, 8);
    P[SRC.imagL].set(-51, 14, -42, 6);
    P[SRC.imagR].set(51, 14, -42, 6);
    P[SRC.rig].set(0, 26, -46, 14);
    P[SRC.pyro].set(0, 7, -36, 8);
    P[SRC.flash].set(0, 18, -44, 16);
    P[SRC.sky].set(0, 90, -90, 60);
    const C = U.uSrcCol.value;
    C[SRC.main].setScalar(3);
    for (const i of [SRC.wingL, SRC.wingR, SRC.imagL, SRC.imagR]) C[i].setScalar(2);
  }

  /** Move the show on by dt seconds without drawing. */
  step(sig: Signals, dt: number, o: Overrides) {
    this.time += dt;
    U.uTime.value = this.time;
    U.uWind.value.set(this.time * 0.004, this.time * 0.001, this.time * 0.003);
    this.runner.update(sig, dt, o);
    U.uBeat.value = this.runner.beat;
    this.rig.update(dt);
    this.screens.update(this.runner, sig, dt, this.time, o.safe);
  }

  draw(dt: number) {
    const { cam, pipe, beams, gobos, map, flares } = this;
    pipe.syncCamera(cam);
    beams.begin();
    gobos.begin();
    map.begin();
    flares.begin();
    const px = pipe.volPixel(cam);
    beams.setPixelSize(px);
    gobos.setPixelSize(px);
    const e = this.rig.emit(beams, gobos, map, flares);
    beams.end();
    gobos.end();
    flares.end();
    U.uSrcCol.value[SRC.rig].set(e.rig[0], e.rig[1], e.rig[2]).multiplyScalar(0.016);
    U.uSrcCol.value[SRC.flash].set(e.flash[0], e.flash[1], e.flash[2]).multiplyScalar(0.05);
    // Light that has bounced around in the haze reaches everything a little.
    const h = 0.00026 * U.uHaze.value;
    U.uAmbient.value.set(0.006 + e.rig[0] * h + e.flash[0] * 0.003, 0.007 + e.rig[1] * h + e.flash[1] * 0.003, 0.011 + e.rig[2] * h + e.flash[2] * 0.003);
    this.crowd.update(cam.position);
    this.renderer.info.reset();
    this.screens.render(this.renderer);
    map.render(this.renderer);
    pipe.render(this.scene, this.vol, this.glints, cam, dt);
  }
}
