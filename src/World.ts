import * as THREE from 'three';
import { Pipeline } from './render/Pipeline';
import { makeNoise3D, SRC, U } from './render/shared';
import { Stage } from './venue/Stage';
import { Stadium } from './venue/Stadium';
import { Crowd } from './venue/Crowd';
import { Performers } from './venue/Performers';
import { Rig } from './venue/Rig';
import { Beams, makeGoboAtlas } from './fx/Beams';
import { LightMap } from './fx/LightMap';
import { Flares } from './fx/Flares';
import { Effects } from './fx/Effects';
import { Screens } from './screens/Screens';
import { FEED_LAYER, Imag } from './screens/Imag';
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
  readonly performers = new Performers();
  readonly rig: Rig;
  readonly runner: Runner;
  readonly beams = new Beams(1700);
  /** Lasers, sharp enough to need every pixel. */
  readonly rays = new Beams(420, null, 6, true);
  readonly gobos: Beams;
  readonly map: LightMap;
  readonly flares = new Flares();
  readonly screens = new Screens();
  readonly imag = new Imag();
  readonly fx = new Effects();
  /** Haze the person asked for; pyro smoke comes on top. */
  haze = 1;
  private spb = 0.5;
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
    this.scene.add(this.stadium.group, this.stage.group, this.crowd.group, this.crowd.lights, this.performers.group, this.rig.bodies, this.rig.panels, this.fx.confetti.group, this.fx.ball.mesh);
    this.vol.add(this.pipe.airlight, this.beams.mesh, this.gobos.mesh, this.fx.fire.group, this.fx.lasers.mesh);
    this.glints.add(this.rays.mesh, this.flares.mesh, this.fx.sparks.mesh, this.fx.drones.mesh);

    for (const g of [this.stage.group, this.performers.group]) g.traverse((o) => o.layers.enable(FEED_LAYER));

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

  /** Have the graphics card prepare everything without freezing the page, where the browser can. */
  async warm() {
    const jobs = [this.scene, this.vol, this.glints].map((s) => this.renderer.compileAsync(s, this.cam));
    try {
      await Promise.race([Promise.all(jobs), new Promise((r) => setTimeout(r, 12_000))]);
    } catch {
      // Whatever is missing is prepared when it is first drawn.
    }
  }

  /** Move the show on by dt seconds without drawing. */
  step(sig: Signals, dt: number, o: Overrides) {
    this.time += dt;
    U.uTime.value = this.time;
    U.uWind.value.set(this.time * 0.004, this.time * 0.001, this.time * 0.003);
    this.runner.update(sig, dt, o);
    U.uBeat.value = this.runner.beat;
    this.rig.update(dt);
    this.spb = sig.playing ? sig.spb : 0.6;
    this.fx.step(sig, dt, this.time, this.runner);
    U.uHaze.value = this.haze * (1 + 0.4 * this.fx.smoke);
    let kr = 0;
    let kg = 0;
    let kb = 0;
    for (const f of this.rig.groups.follow) {
      kr += f.r * f.level;
      kg += f.g * f.level;
      kb += f.b * f.level;
    }
    this.performers.key.value.set(kr, kg, kb).multiplyScalar(0.8);
    this.performers.update(sig, this.runner, dt, this.time);
    this.screens.update(this.runner, sig, dt, this.time, o.safe);
    this.imag.update(this.runner, sig, this.time, o.safe, this.screens.words);
  }

  draw(dt: number) {
    const { cam, pipe, beams, rays, gobos, map, flares } = this;
    pipe.syncCamera(cam);
    beams.begin();
    rays.begin();
    gobos.begin();
    map.begin();
    flares.begin();
    const px = pipe.volPixel(cam);
    beams.setPixelSize(px);
    rays.setPixelSize(pipe.pixel(cam));
    gobos.setPixelSize(px);
    const e = this.rig.emit(beams, gobos, map, flares);
    this.fx.emit(this.time, cam, pipe.h, this.runner, this.spb, rays, map, flares);
    beams.end();
    rays.end();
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
    this.imag.render(this.renderer, this.scene, this.performers, this.time);
    pipe.render(this.scene, this.vol, this.glints, cam, dt);
  }
}
