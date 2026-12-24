import * as THREE from 'three';
import { Pipeline } from './render/Pipeline';
import { makeNoise3D, SRC, U } from './render/shared';
import { enterSite, type Built, type Site } from './venue/site';
import { stadium } from './venue/sites/stadium';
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
import { damp } from './core/math';

interface Place {
  site: Site;
  built: Built;
  rig: Rig;
}

/** The whole venue and everything that glows in it, advanced one frame at a time. */
export class World {
  readonly renderer: THREE.WebGLRenderer;
  readonly pipe: Pipeline;
  readonly scene = new THREE.Scene();
  /** Beams, haze, smoke and fire: drawn at reduced resolution. */
  readonly vol = new THREE.Scene();
  readonly glints = new THREE.Scene();
  readonly cam = new THREE.PerspectiveCamera(50, 1, 0.12, 3000);
  /** The venue we are in, its lamps and its audience. */
  place!: Place;
  crowd!: Crowd;
  readonly performers = new Performers();
  readonly runner = new Runner();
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
  /** House lights: up before the show, down while it plays. */
  house = 1;
  /** Keep them down between two songs. */
  dark = false;
  /** The curtain is down: do not draw. */
  hold = false;
  time = 0;
  private readonly places = new Map<string, Place>();
  private readonly crowds = new Map<string, Crowd>();
  private people = [1, 1] as [number, number];

  constructor(canvas: HTMLCanvasElement, home: Site = stadium) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.info.autoReset = false;
    U.uNoise3.value = makeNoise3D();
    const gobo = makeGoboAtlas();
    this.pipe = new Pipeline(this.renderer);
    this.gobos = new Beams(80, gobo);
    this.map = new LightMap(gobo);
    this.scene.add(this.performers.group, this.fx.confetti.group, this.fx.ball.mesh);
    this.vol.add(this.pipe.airlight, this.beams.mesh, this.gobos.mesh, this.fx.fire.group, this.fx.lasers.mesh);
    this.glints.add(this.rays.mesh, this.flares.mesh, this.fx.sparks.mesh, this.fx.drones.mesh);
    this.performers.group.traverse((o) => o.layers.enable(FEED_LAYER));
    this.enter(home);
  }

  get site() {
    return this.place.site;
  }
  get rig() {
    return this.place.rig;
  }

  /** Move the whole show to another venue. Buildings that were used before are kept, one of each kind. */
  enter(site: Site) {
    const was = this.place as Place | undefined;
    if (was?.site === site) return;
    enterSite(site);
    let q = this.places.get(site.id);
    if (q?.site.key !== site.key) {
      if (q) discard(q.built.group);
      const built = site.build();
      for (const g of built.feed) g.traverse((o) => o.layers.enable(FEED_LAYER));
      q = { site, built, rig: new Rig(site.hang, built.halos) };
    } else if (q.site !== site) {
      this.dropRig(q.rig);
      q = { site, built: q.built, rig: new Rig(site.hang, q.built.halos) };
    }
    this.places.set(site.id, q);
    let c = this.crowds.get(site.id);
    if (!c) {
      c = new Crowd(site.crowd);
      this.crowds.set(site.id, c);
    }
    if (was) this.scene.remove(was.built.group, this.crowd.group, this.crowd.lights, was.rig.bodies, was.rig.panels);
    this.scene.add(q.built.group, c.group, c.lights, q.rig.bodies, q.rig.panels);
    this.place = q;
    this.crowd = c;
    c.enter();
    c.setQuality(...this.people);
    this.map.fit();
    this.flares.gain = site.gain.flare;
    this.performers.enter();
    this.runner.use(q.rig, q.built.halos, q.built.updateHalos);
    this.fx.clear();
  }

  private dropRig(r: Rig) {
    this.scene.remove(r.bodies, r.panels);
    discard(r.bodies);
    discard(r.panels);
  }

  /** @param density share of the crowd to draw, @param lod bigger keeps detail further away. */
  setPeople(density: number, lod: number) {
    this.people = [density, lod];
    this.crowd.setQuality(density, lod);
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
    const down = sig.playing || this.dark;
    this.house = damp(this.house, down ? 0 : 1, down ? 1.6 : 0.8, dt);
    this.place.built.tick?.(this.time, dt);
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
    if (this.hold) return;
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
    this.place.built.light?.(map, this.house, this.time);
    const e = this.rig.emit(beams, gobos, map, flares);
    this.fx.emit(this.time, cam, pipe.h, this.runner, this.spb, rays, map, flares);
    beams.end();
    rays.end();
    gobos.end();
    flares.end();
    const { gain, ambient, day } = this.site;
    U.uSrcCol.value[SRC.rig].set(e.rig[0], e.rig[1], e.rig[2]).multiplyScalar(0.016 * gain.rig);
    U.uSrcCol.value[SRC.flash].set(e.flash[0], e.flash[1], e.flash[2]).multiplyScalar(0.05 * gain.flash);
    // Light that has bounced around in the haze reaches everything a little.
    const h = 0.00026 * U.uHaze.value * gain.bounce;
    const w = 0.003 * gain.bounce;
    U.uAmbient.value.set(ambient[0] + e.rig[0] * h + e.flash[0] * w, ambient[1] + e.rig[1] * h + e.flash[1] * w, ambient[2] + e.rig[2] * h + e.flash[2] * w);
    if (day) for (let i = 0; i < 3; i++) U.uAmbient.value.setComponent(i, U.uAmbient.value.getComponent(i) + day[i] * this.house);
    this.crowd.update(cam.position);
    this.renderer.info.reset();
    this.screens.render(this.renderer);
    map.render(this.renderer);
    this.imag.render(this.renderer, this.scene, this.performers, this.time);
    pipe.render(this.scene, this.vol, this.glints, cam, dt);
  }
}

/** Give back the memory of something that will not be shown again. Shared textures stay. */
function discard(o: THREE.Object3D) {
  o.traverse((q) => {
    const m = q as THREE.Mesh;
    if (!m.isMesh && !(q as THREE.Points).isPoints) return;
    m.geometry.dispose();
    for (const k of Array.isArray(m.material) ? m.material : [m.material]) k.dispose();
  });
}
