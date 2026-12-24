import * as THREE from "three";
import type { Quality } from "../core/Quality";
import type { DistrictKind } from "../track/TrackCatalog";
import { TrackPath } from "../track/TrackPath";
import type { EnvironmentHandles, ViewContext } from "../track/Environment";
import { createSoftDotTexture } from "../utils/Textures";
import { Batch, CHUNK, Kind, Site, glow, wall } from "./Batch";
import { CityUniforms, cityMaterials } from "./CityMaterials";
import { ShopAtlas, SignAtlas, createShopAtlas, createSignAtlas, seeded } from "./CityTextures";
import { CityDetail, Districts, cityDetail } from "./Districts";
import { Rain } from "./Rain";
import { CityPlanner, Halo, buildSkyline, buildStreets } from "./Streets";
import { RAIL_HEIGHT, buildStructures, reserve } from "./Structures";
import { REFLECTED, WetRoad } from "./WetRoad";

/** Lays out the whole city as numbers, before anything reaches the graphics card. */
export function planCity(path: TrackPath, shops: ShopAtlas, signs: SignAtlas): CityPlanner & { lamps: THREE.Vector3[] } {
  const city: CityPlanner = { path, districts: new Districts(path), batch: new Batch(), shops, signs, rand: seeded(2077), plots: [], halos: [], cables: [] };
  reserve(city);
  // Structures first: their lamps and signs light the walls that the streets then put up.
  const lamps = buildStructures(city);
  buildStreets(city);
  buildSkyline(city);
  return { ...city, lamps };
}

/** Low cloud lit from below by the city, over a band of far-off windows. */
function buildSky(fog: THREE.Color): THREE.Mesh {
  const sky = new THREE.Mesh(new THREE.SphereGeometry(500, 24, 12), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { haze: { value: fog } },
    vertexShader: "varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }",
    fragmentShader: /* glsl */ `
      varying vec3 d;
      uniform vec3 haze;
      void main() {
        vec3 n = normalize(d);
        float h = clamp(n.y, 0.0, 1.0);
        vec3 color = mix(haze, vec3(0.010, 0.012, 0.030), smoothstep(0.02, 0.60, h));
        float billow = sin(n.x * 9.0 + n.y * 14.0) * sin(n.z * 11.0 - n.y * 8.0) + 0.5 * sin(n.x * 23.0 - n.z * 19.0);
        color += vec3(0.030, 0.010, 0.040) * smoothstep(-0.4, 1.3, billow) * (1.0 - h);
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  sky.name = "night-sky";
  sky.renderOrder = 8;
  sky.frustumCulled = false;
  sky.layers.enable(REFLECTED);
  return sky;
}

/** Soft additive balls of light round lamps and signs: wet air catching the glow. */
function buildHalos(halos: Halo[], fog: THREE.FogExp2): THREE.Points {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(halos.flatMap(h => h.at.toArray()), 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(halos.flatMap(h => h.color.toArray()), 3));
  geometry.setAttribute("size", new THREE.Float32BufferAttribute(halos.map(h => h.size), 1));
  const points = new THREE.Points(geometry, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { dot: { value: createSoftDotTexture() }, density: { value: fog.density }, viewHeight: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec3 color; attribute float size;
      uniform float density, viewHeight; varying vec3 vColor;
      void main() {
        vec4 eye = viewMatrix * vec4(position, 1.0);
        float range = length(eye.xyz), haze = range * density;
        // Fades out up close as well, where a sprite would fill the screen and cost the most.
        vColor = color * exp(-haze * haze * 0.6) * smoothstep(size * 0.45, size * 1.6, range);
        gl_Position = projectionMatrix * eye;
        gl_PointSize = min(size * projectionMatrix[1][1] * viewHeight * 0.5 / max(0.1, -eye.z), viewHeight * 0.45);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D dot; varying vec3 vColor;
      void main() {
        gl_FragColor = vec4(vColor * texture2D(dot, gl_PointCoord).a, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  points.frustumCulled = false;
  points.renderOrder = 15;
  return points;
}

/** Light thinning out across the road. No edge anywhere, or it reads as a disc painted on the ground. */
function createSpillTexture(): THREE.DataTexture {
  const size = 64, data = new Uint8Array(size * size * 4).fill(255);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const r = Math.min(1, Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2));
    data[(y * size + x) * 4 + 3] = 255 * (1 - r) ** 2 * (1 - r * r);
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** What a car does to the road under it: a dark contact shadow, its underglow, and its tail lights. */
class CarPools {
  readonly group = new THREE.Group();
  private readonly pools: THREE.Group[] = [];
  private readonly dot = createSoftDotTexture();
  private readonly spill = createSpillTexture();

  private build(accent: THREE.ColorRepresentation): THREE.Group {
    const pool = new THREE.Group();
    const decal = (color: THREE.ColorRepresentation, opacity: number, w: number, l: number, z: number, additive: boolean, order: number): void => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
        map: additive ? this.spill : this.dot, color, opacity, transparent: true, depthWrite: false, fog: !additive,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      }));
      mesh.position.set(0, 0.03, z); mesh.renderOrder = order; pool.add(mesh);
    };
    decal("#000000", 0.95, 3.5, 6.6, 0, false, 10);
    decal(accent, 0.42, 5.2, 8, 0, true, 11);
    decal("#ff1030", 0.13, 4.4, 9, -4, true, 11);
    this.group.add(pool);
    return pool;
  }

  update(cars: ViewContext["cars"]): void {
    cars.forEach((car, i) => {
      const pool = this.pools[i] ?? (this.pools[i] = this.build(car.glow)), p = car.position(), f = car.forwardVector();
      pool.position.set(p.x, 0, p.z); pool.rotation.y = Math.atan2(f.x, f.z);
    });
  }
}

/** Overhead wires, three to a bundle, each sagging under its own weight. */
function buildCables(cables: CityPlanner["cables"]): THREE.LineSegments {
  const points: number[] = [], steps = 10;
  for (const { from, to, sag } of cables) for (let i = 0; i < steps; i++) for (const t of [i / steps, (i + 1) / steps]) {
    const p = from.clone().lerp(to, t); points.push(p.x, p.y - sag * 4 * t * (1 - t), p.z);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  const lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: "#07070c" }));
  lines.name = "cables";
  return lines;
}

/** Five lit carriages that cross over the streets every so often. */
class Train {
  readonly group = new THREE.Group();
  private readonly from: THREE.Vector3;
  private readonly to: THREE.Vector3;

  constructor([a, b]: [[number, number], [number, number]], materials: ReturnType<typeof cityMaterials>) {
    this.from = new THREE.Vector3(a[0], 0, a[1]); this.to = new THREE.Vector3(b[0], 0, b[1]);
    const batch = new Batch(); batch.ambient.set("#6a5a80");
    const s = new Site(batch, 0, new THREE.Vector3(), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1), 1);
    for (let car = -2; car <= 2; car++) {
      const x = car * 18.6;
      s.box("solid", x, 0, RAIL_HEIGHT + 0.7, [18, 3.1, 2.9], wall("#9aa0b8"), true);
      for (const side of [-1, 1]) {
        for (let k = 0; k < 6; k++) s.box("solid", x - 7.4 + k * 2.96, side * 1.47, RAIL_HEIGHT + 1.9, [2.1, 1.1, 0.04], glow(k % 3 === 1 ? "#ffe2b4" : "#eaf4ff", 1.5));
        s.box("solid", x, side * 1.48, RAIL_HEIGHT + 1.35, [18, 0.16, 0.04], glow("#ff3fb0", 2.6));
      }
    }
    for (const [end, tone] of [[-1, "#ff2a3a"], [1, "#fff4d8"]] as const) for (const c of [-0.9, 0.9]) s.box("solid", end * 46.3, c, RAIL_HEIGHT + 1.2, [0.1, 0.3, 0.4], glow(tone, 6));
    this.group.add(...batch.build(materials, true));
    this.group.rotation.y = -Math.atan2(this.to.z - this.from.z, this.to.x - this.from.x);
    this.group.name = "train";
  }

  update(elapsed: number): void {
    // One end to the other in 24 s, then a gap of ten before the next one.
    const t = (elapsed % 34) / 24;
    this.group.visible = t < 1;
    this.group.position.lerpVectors(this.from, this.to, Math.min(1, t));
  }
}

/** Aircraft lights crossing between the towers. Moved on the GPU. */
function buildSkyTraffic(uniforms: CityUniforms, viewHeight: { value: number }, centre: THREE.Vector3): THREE.Points {
  const rand = seeded(5), count = 90, position: number[] = [], motion: number[] = [], color: number[] = [];
  for (let i = 0; i < count; i++) {
    // Lanes: a handful of heights and headings, so they read as routes and not as sparks.
    const lane = i % 6, angle = lane * 1.047, speed = 16 + lane * 3;
    position.push(centre.x + (rand() - 0.5) * 900, 62 + lane * 17 + rand() * 4, centre.z + (rand() - 0.5) * 900);
    motion.push(Math.cos(angle) * speed, 0, Math.sin(angle) * speed);
    color.push(...(i % 3 ? [2.4, 2.6, 3] : [3, 0.35, 0.4]));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("motion", new THREE.Float32BufferAttribute(motion, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  const points = new THREE.Points(geometry, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { ...uniforms, viewHeight, centre: { value: centre } },
    vertexShader: `attribute vec3 motion, color; uniform float time, fogDensity, viewHeight; uniform vec3 centre; varying vec3 vColor;
      void main() {
        vec3 p = position + motion * time;
        p.xz = centre.xz + mod(p.xz - centre.xz + 450.0, 900.0) - 450.0;
        vec4 eye = viewMatrix * vec4(p, 1.0);
        float haze = length(eye.xyz) * fogDensity * 0.45;
        vColor = color * exp(-haze * haze);
        gl_Position = projectionMatrix * eye;
        gl_PointSize = clamp(viewHeight * 0.9 / max(1.0, -eye.z), 1.5, 6.0);
      }`,
    fragmentShader: `varying vec3 vColor;
      void main() {
        gl_FragColor = vec4(vColor * smoothstep(0.5, 0.1, length(gl_PointCoord - 0.5)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  points.name = "sky-traffic"; points.frustumCulled = false; points.renderOrder = 14;
  return points;
}

/** Leaves out what cannot be seen from here: small things far off, streets lost in the haze, and the city from inside a tunnel. */
function cull(meshes: readonly THREE.Mesh[], detail: CityDetail, eye: THREE.Vector3, u: number, buried: boolean, chunks: number): void {
  const here = Math.floor(u / CHUNK);
  for (const mesh of meshes) {
    const { kind, chunk } = mesh.userData as { kind: Kind; chunk: number }, far = kind.startsWith("far");
    const away = mesh.position.distanceTo(eye) - mesh.geometry.boundingSphere!.radius;
    let gap = Math.abs(chunk - here); gap = Math.min(gap, chunks - gap);
    mesh.visible = buried ? chunk < 900 && gap <= 2 && !(kind === "trim" && away > detail.range)
      : far || away < (kind === "trim" ? detail.range : 340);
    if (kind !== "trim" && !far) { if (away < detail.mirrorRange) mesh.layers.enable(REFLECTED); else mesh.layers.disable(REFLECTED); }
  }
}

export async function buildNeonCity(scene: THREE.Scene, path: TrackPath, renderer: THREE.WebGLRenderer, quality: Quality): Promise<EnvironmentHandles> {
  const theme = path.def.theme, detail = cityDetail(quality);
  renderer.toneMappingExposure = theme.exposure;
  const fog = new THREE.FogExp2(theme.fog.color, 0.0056);
  scene.fog = fog;
  scene.background = null;
  renderer.setClearColor(theme.fog.color, 1);

  const shops = createShopAtlas(), signs = createSignAtlas(), city = planCity(path, shops, signs), { districts, lamps } = city;
  const uniforms: CityUniforms = { time: { value: 0 }, fogColor: { value: fog.color }, fogDensity: { value: fog.density } };
  const materials = cityMaterials(uniforms, shops.texture, signs.texture, detail.interiors), meshes = city.batch.build(materials, detail.mirrored);
  const blocks = new THREE.Group(); blocks.name = "city-blocks"; blocks.add(...meshes);
  const sky = buildSky(fog.color), haloPoints = buildHalos(city.halos, fog), cables = buildCables(city.cables);
  scene.add(blocks, sky, haloPoints, cables);
  const viewHeight = (haloPoints.material as THREE.ShaderMaterial).uniforms.viewHeight as { value: number };
  const railway = path.def.city?.railway, train = railway && new Train(railway, materials);
  if (train) scene.add(train.group);
  if (detail.skyTraffic) scene.add(buildSkyTraffic(uniforms, viewHeight, new THREE.Box3().setFromPoints([...path.getSamplePoints()]).getCenter(new THREE.Vector3())));

  // Bake what the street looks like from car height into reflection probes, so the lacquer carries
  // real shop windows and signs rather than a grey gradient. One for each kind of district.
  const pmrem = new THREE.PMREMGenerator(renderer), probes = new Map<DistrictKind, THREE.Texture>();
  for (const span of districts.spans) {
    if (probes.has(span.kind) || (probes.size && !detail.probes)) continue;
    const at = path.frameAtDistance(span.from + (span.from ? (span.to - span.from) * 0.5 : path.totalLength * 0.03)).point;
    sky.position.copy(at); sky.updateMatrixWorld();
    probes.set(span.kind, pmrem.fromScene(scene, 0, 0.3, 700, { position: at.clone().setY(2.2) }).texture);
  }
  pmrem.dispose();
  scene.environment = [...probes.values()][0];
  scene.environmentIntensity = 1.5;

  // Only the cars are lit by real lights. Two follow the nearest street lamps, which sends a
  // highlight sliding over the bodywork each time you pass one.
  const fill = new THREE.HemisphereLight("#5a68b8", "#46204a", 0.35), rim = new THREE.DirectionalLight("#8fb4ff", 0.45);
  rim.position.set(-0.5, 1, -0.7);
  const passing = [0, 1].map(() => new THREE.PointLight("#cfe4ff", 0, 40, 1.6));
  for (const light of [fill, rim, ...passing]) { light.layers.enable(REFLECTED); scene.add(light); }

  const road = new WetRoad(path, quality, fog, districts), rain = new Rain(quality.raindrops), pools = new CarPools();
  scene.add(road.group, rain.lines, pools.group);

  const mouths = districts.of("tunnel").flatMap(span => ([[span.from, -1], [span.to, 1]] as const).map(([u, out]) => {
    const f = path.frameAtDistance(u); return { at: f.point, out: f.tangent.multiplyScalar(out) };
  }));
  const chunks = Math.ceil(path.totalLength / CHUNK), size = new THREE.Vector2();
  let hint = -1;
  return {
    update() { /* Everything here moves with the view; see beforeRender. */ },
    followSun() { /* No sun. */ },
    beforeRender({ camera, player, cars, dt, elapsed }) {
      const at = player.position(), here = path.projectPoint(camera.position, hint), span = districts.span(here.u);
      hint = here.index;
      const buried = span.kind === "tunnel" && here.u > span.from + 6 && here.u < span.to - 6;
      uniforms.time.value = elapsed % 1000;
      viewHeight.value = renderer.getDrawingBufferSize(size).y;
      sky.position.set(camera.position.x, 0, camera.position.z);
      cull(meshes, detail, camera.position, here.u, buried, chunks);
      haloPoints.visible = cables.visible = !buried;
      train?.update(elapsed);
      if (train && buried) train.group.visible = false;
      scene.environment = probes.get(districts.kind(path.projectPoint(at, hint).u)) ?? scene.environment;

      const near = [...lamps].sort((a, b) => a.distanceToSquared(at) - b.distanceToSquared(at));
      passing.forEach((light, i) => {
        light.position.copy(near[i]);
        light.intensity = 170 * (1 - THREE.MathUtils.smoothstep(near[i].distanceTo(at), 14, 38));
      });
      pools.update(cars);
      road.setCar(at, player.forwardVector());
      rain.update(dt, elapsed, camera);
      rain.shelter(span.kind === "tunnel", mouths, camera.position);
      road.renderMirror(renderer, scene, camera, elapsed);
    },
  };
}
