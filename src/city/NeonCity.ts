import * as THREE from "three";
import type { Quality } from "../core/Quality";
import { TrackPath } from "../track/TrackPath";
import { barrierOffset, barrierSegments } from "../track/RoadMesh";
import type { EnvironmentHandles, ViewContext } from "../track/Environment";
import { createSoftDotTexture } from "../utils/Textures";
import { Cell, FACADE, FACADE_STYLES, SHOP, createFacadeTexture, createShopTexture, createSignAtlas, seeded } from "./CityTextures";
import { Rain } from "./Rain";
import { LAMP_SPACING, REFLECTED, WetRoad } from "./WetRoad";

/** Geometry is batched into runs of the lap this long, so whatever is behind you is not drawn. */
const CHUNK = 110;
const SIDEWALK = 4;
const NEON = ["#ff2d95", "#19e3ff", "#8b5cff", "#ff8a2b", "#2bffb4"];

type Kind = "facade0" | "facade1" | "facade2" | "shop" | "sign" | "solid";
type V3 = [number, number, number];

/** Collects quads per material and per stretch of road, then turns each pile into one mesh. */
class Batch {
  private readonly piles = new Map<string, { kind: Kind; position: number[]; uv: number[]; color: number[]; index: number[] }>();

  quad(kind: Kind, chunk: number, corners: [V3, V3, V3, V3], uv: Cell, low: THREE.Color, high = low): void {
    const key = kind + ":" + chunk;
    let pile = this.piles.get(key);
    if (!pile) this.piles.set(key, pile = { kind, position: [], uv: [], color: [], index: [] });
    const v = pile.position.length / 3;
    for (const corner of corners) pile.position.push(...corner);
    pile.uv.push(uv[0], uv[1], uv[2], uv[1], uv[2], uv[3], uv[0], uv[3]);
    for (const c of [low, low, high, high]) pile.color.push(c.r, c.g, c.b);
    pile.index.push(v, v + 1, v + 2, v, v + 2, v + 3);
  }

  /** The four walls of an upright box, and its underside when it hangs over the road. */
  box(chunk: number, centre: THREE.Vector3, along: THREE.Vector3, across: THREE.Vector3, size: V3, y0: number, color: THREE.Color, high = color, lid = false): void {
    const corner = (a: number, c: number, y: number): V3 => {
      const p = centre.clone().addScaledVector(along, a * size[0] / 2).addScaledVector(across, c * size[2] / 2);
      return [p.x, y, p.z];
    };
    const y1 = y0 + size[1], ring: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    ring.forEach(([a, c], i) => {
      const [b, d] = ring[(i + 1) % 4];
      this.quad("solid", chunk, [corner(a, c, y0), corner(b, d, y0), corner(b, d, y1), corner(a, c, y1)], [0, 0, 1, 1], color, high);
    });
    if (lid) for (const y of [y0, y1]) this.quad("solid", chunk, [corner(-1, -1, y), corner(1, -1, y), corner(1, 1, y), corner(-1, 1, y)], [0, 0, 1, 1], color);
  }

  build(materials: Record<Kind, THREE.Material>): THREE.Group {
    const group = new THREE.Group();
    group.name = "city-blocks";
    for (const pile of this.piles.values()) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(pile.position, 3));
      geometry.setAttribute("uv", new THREE.Float32BufferAttribute(pile.uv, 2));
      geometry.setAttribute("color", new THREE.Float32BufferAttribute(pile.color, 3));
      geometry.setIndex(pile.index);
      const mesh = new THREE.Mesh(geometry, materials[pile.kind]);
      mesh.layers.enable(REFLECTED);
      group.add(mesh);
    }
    return group;
  }
}

/** Footprint of a building on the ground, for keeping them off the road and off each other. */
interface Plot { centre: THREE.Vector3; along: THREE.Vector3; across: THREE.Vector3; w: number; d: number }

function overlap(a: Plot, b: Plot): boolean {
  const gap = b.centre.clone().sub(a.centre);
  for (const axis of [a.along, a.across, b.along, b.across]) {
    const reach = (p: Plot): number => Math.abs(p.along.dot(axis)) * p.w / 2 + Math.abs(p.across.dot(axis)) * p.d / 2;
    if (Math.abs(gap.dot(axis)) > reach(a) + reach(b)) return false;
  }
  return true;
}

const lit = (hex: string, strength: number): THREE.Color => new THREE.Color(hex).multiplyScalar(strength);

function buildBlocks(path: TrackPath): { group: THREE.Group; lamps: THREE.Vector3[]; halos: { at: THREE.Vector3; color: THREE.Color; size: number }[] } {
  const batch = new Batch(), rand = seeded(2077), signs = createSignAtlas(), wall = barrierOffset(path), length = path.totalLength;
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)];
  const halos: { at: THREE.Vector3; color: THREE.Color; size: number }[] = [];
  const plots: Plot[] = [];
  const UP = new THREE.Vector3(0, 1, 0);

  const clear = (plot: Plot, margin: number): boolean => {
    for (let i = -2; i <= 2; i++) for (let j = -1; j <= 1; j++) {
      const p = plot.centre.clone().addScaledVector(plot.along, i * plot.w / 4).addScaledVector(plot.across, j * plot.d / 2);
      if (path.projectPoint(p).distance < wall + margin) return false;
    }
    return !plots.some(other => overlap(plot, other));
  };

  /** A vertical panel in front of a wall. `face` is the way it looks. */
  const panel = (kind: Kind, chunk: number, at: THREE.Vector3, side: THREE.Vector3, w: number, h: number, uv: Cell, low: THREE.Color, high = low): void => {
    const a = at.clone().addScaledVector(side, -w / 2), b = at.clone().addScaledVector(side, w / 2);
    batch.quad(kind, chunk, [[a.x, at.y - h / 2, a.z], [b.x, at.y - h / 2, b.z], [b.x, at.y + h / 2, b.z], [a.x, at.y + h / 2, a.z]], uv, low, high);
  };

  const tower = (chunk: number, plot: Plot, y0: number, y1: number, style: number, tint: THREE.Color, front: boolean): void => {
    const kind = ("facade" + style) as Kind;
    const u0 = Math.floor(rand() * FACADE.bays) / FACADE.bays, v0 = Math.floor(rand() * FACADE.floors) / FACADE.floors;
    const at = (a: number, c: number, y: number): V3 => {
      const p = plot.centre.clone().addScaledVector(plot.along, a * plot.w / 2).addScaledVector(plot.across, c * plot.d / 2);
      return [p.x, y, p.z];
    };
    // Street glow climbs the lower floors, then the tower fades into the murk.
    const levels = [y0, Math.min(y1, y0 + 14), y1], shade = front ? [1.05, 0.75, 0.6] : [0.7, 0.7, 0.55];
    const ring: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    ring.forEach(([a, c], i) => {
      const [b, d] = ring[(i + 1) % 4], span = i % 2 ? plot.d : plot.w;
      for (let k = 0; k < 2; k++) {
        if (levels[k + 1] <= levels[k]) continue;
        batch.quad(kind, chunk, [at(a, c, levels[k]), at(b, d, levels[k]), at(b, d, levels[k + 1]), at(a, c, levels[k + 1])],
          [u0, v0 + levels[k] / FACADE.height, u0 + Math.max(1, Math.round(span / FACADE.width * FACADE.bays)) / FACADE.bays, v0 + levels[k + 1] / FACADE.height],
          tint.clone().multiplyScalar(shade[k]), tint.clone().multiplyScalar(shade[k + 1]));
      }
    });
  };

  const TINTS = ["#ffffff", "#cfd8ff", "#ffd9ec", "#c9f3ff", "#e9d8ff"];
  for (const side of [1, -1]) {
    // --- front row: shops at the bottom, flats and offices above, signs hung over the pavement ---
    for (let u = 4; u < length - 4;) {
      const w = 15 + rand() * 13, d = 13 + rand() * 7, mid = u + w / 2, f = path.frameAtDistance(mid), chunk = Math.floor(mid / CHUNK);
      const across = f.right.clone().multiplyScalar(side);
      // Which way is "to the right" for someone in the street looking at this wall; lettering runs that way.
      const reading = f.tangent.clone().multiplyScalar(side);
      const plot: Plot = { centre: f.point.clone().addScaledVector(across, wall + SIDEWALK + d / 2), along: f.tangent, across, w, d };
      if (!clear(plot, 2.4)) { u += 6; continue; }
      plots.push(plot);
      const height = 16 + rand() ** 1.6 * 46, style = Math.floor(rand() * FACADE_STYLES), tint = new THREE.Color(pick(TINTS));
      tower(chunk, plot, 0, height, style, tint, true);
      if (height > 34 && rand() < 0.7) tower(chunk, { ...plot, w: w * 0.68, d: d * 0.68 }, height, height + 10 + rand() * 26, style, tint, false);

      const face = plot.centre.clone().addScaledVector(across, -d / 2);
      const front = (along: number, out: number, y: number): THREE.Vector3 => face.clone().addScaledVector(f.tangent, along).addScaledVector(across, -out).setY(y);
      // Shops, standing half a metre proud of the wall, with a lit soffit line above them.
      const row = Math.floor(rand() * SHOP.rows), s0 = rand();
      panel("shop", chunk, front(0, 0.5, SHOP.height / 2), reading, w, SHOP.height,
        [s0, 1 - (row + 1) / SHOP.rows + 0.004, s0 + w / SHOP.width, 1 - row / SHOP.rows - 0.004], lit("#ffffff", 0.92));
      const accent = pick(NEON);
      batch.box(chunk, front(0, 0.4, 0), f.tangent, across, [w, 0.14, 0.5], SHOP.height + 0.05, lit(accent, 3.2));
      if (rand() < 0.5) halos.push({ at: front(0, 1.2, 3), color: lit(accent, 0.05), size: 13 });

      // Blade signs stick out over the pavement, square to the traffic.
      const blades = 1 + Math.floor(rand() * 3);
      for (let i = 0; i < blades; i++) {
        const h = 4.4 + rand() * 4.6, bw = h * 0.25, y = SHOP.height + 1.4 + h / 2 + rand() * Math.max(0, Math.min(height, 26) - h - 7);
        const at = front((i + 0.5) / blades * w - w / 2 + (rand() - 0.5) * 2, 0.55 + bw / 2, y);
        const uv = pick(signs.blades), power = lit("#ffffff", 1.15 + rand() * 0.7);
        panel("sign", chunk, at.clone().addScaledVector(f.tangent, -0.16), across.clone().multiplyScalar(-side), bw, h, uv, power);
        panel("sign", chunk, at.clone().addScaledVector(f.tangent, 0.16), across.clone().multiplyScalar(side), bw, h, uv, power);
        batch.box(chunk, at, f.tangent, across, [0.3, h, bw], y - h / 2, lit("#0b0c16", 1));
      }
      const extra = rand();
      if (height > 24 && extra < 0.34) {
        // LED screen across the front.
        const sw = Math.min(w * 0.82, 15), sh = sw * 0.62, y = 11 + sh / 2 + rand() * Math.max(0, height - sh - 14);
        panel("sign", chunk, front(0, 0.7, y), reading, sw, sh, pick(signs.screens), lit("#ffffff", 1.05));
        batch.box(chunk, front(0, 0.35, y), f.tangent, across, [sw + 0.5, sh + 0.5, 0.5], y - sh / 2 - 0.25, lit("#10121f", 1));
        halos.push({ at: front(0, 3, y), color: lit(pick(NEON), 0.045), size: 26 });
      } else if (extra < 0.62) {
        const bw = Math.min(w * 0.8, 11);
        panel("sign", chunk, front(0, 0.62, SHOP.height + 1.9), reading, bw, bw / 4, pick(signs.boards), lit("#ffffff", 1.4));
      }
      if (rand() < 0.55) {
        // Light tubes up the corners and along the parapet: the outline is what reads at 200 km/h.
        const tube = lit(pick(NEON), 2.6);
        for (const a of [-1, 1]) batch.box(chunk, front(a * (w / 2 - 0.1), 0.12, 0), f.tangent, across, [0.16, height - SHOP.height, 0.16], SHOP.height, tube);
        batch.box(chunk, front(0, 0.12, 0), f.tangent, across, [w, 0.18, 0.18], height, tube);
      }
      u += w + (rand() < 0.2 ? 3.5 : 0.5);
    }
    // --- back row: tall silhouettes that close the sky over the street ---
    for (let u = 0; u < length; u += 34) {
      const f = path.frameAtDistance(u + 17), across = f.right.clone().multiplyScalar(side), w = 20 + rand() * 12, d = 18 + rand() * 8;
      const plot: Plot = { centre: f.point.clone().addScaledVector(across, wall + 27 + rand() * 16 + d / 2), along: f.tangent, across, w, d };
      if (!clear(plot, 6)) continue;
      plots.push(plot);
      const height = 58 + rand() ** 1.4 * 95, style = 1 + Math.floor(rand() * 2), tint = new THREE.Color(pick(TINTS)), chunk = Math.floor((u + 17) / CHUNK) % Math.ceil(length / CHUNK);
      tower(chunk, plot, 0, height * 0.72, style, tint, false);
      tower(chunk, { ...plot, w: w * 0.72, d: d * 0.72 }, height * 0.72, height, style, tint, false);
      if (rand() < 0.6) batch.box(chunk, plot.centre, plot.along, across, [w + 0.3, 0.9, d + 0.3], height * 0.72, lit(pick(NEON), 1.6));
      batch.box(chunk, plot.centre, plot.along, across, [0.5, 12, 0.5], height, lit("#151826", 1), lit("#ff2a3a", 2.4));
    }
  }

  // --- crash barrier: dark concrete with a broken light line that ticks past at speed ---
  const concreteLow = lit("#1b1d2b", 1), concreteHigh = lit("#3a3d55", 1);
  for (const { a, b } of barrierSegments(path)) {
    const along = b.clone().sub(a), span = along.length(); along.normalize();
    const across = new THREE.Vector3().crossVectors(UP, along), centre = a.clone().lerp(b, 0.5);
    const u = path.projectPoint(centre).u, chunk = Math.floor(u / CHUNK);
    batch.box(chunk, centre, along, across, [span + 0.1, 1.04, 0.42], 0, concreteLow, concreteHigh, true);
    const tone = lit(Math.floor(u / 260) % 2 ? "#19c8ff" : "#ff2d95", 3);
    for (const k of [0.25, 0.75]) batch.box(chunk, a.clone().lerp(b, k), along, across, [span * 0.3, 0.09, 0.48], 0.8, tone);
  }

  // --- street lamps ---
  const lamps: THREE.Vector3[] = [], steel = lit("#1d2030", 1);
  for (let i = 0; (i + 0.5) * LAMP_SPACING < length - 6; i++) {
    const u = (i + 0.5) * LAMP_SPACING, f = path.frameAtDistance(u), side = i % 2 ? -1 : 1, chunk = Math.floor(u / CHUNK);
    const across = f.right.clone().multiplyScalar(side), foot = f.point.clone().addScaledVector(across, wall + 0.8), head = f.point.clone().addScaledVector(across, path.halfWidth + 1.4);
    batch.box(chunk, foot, f.tangent, across, [0.2, 8.4, 0.2], 0, lit("#3a3f58", 1), steel);
    batch.box(chunk, foot.clone().lerp(head, 0.5), f.tangent, across, [0.14, 0.14, foot.distanceTo(head)], 8.3, steel, steel, true);
    // Must match the colour the road shader gives this lamp's pool.
    const s = Math.sin(i * 91.73) * 43758.5453, warm = s - Math.floor(s) >= 0.5, color = warm ? "#ffc27d" : "#a6dcff";
    batch.box(chunk, head, f.tangent, across, [1.5, 0.1, 0.42], 8.2, lit(color, 5), lit(color, 5), true);
    head.y = 8; lamps.push(head);
    halos.push({ at: head, color: lit(color, 0.30), size: 5 });
  }

  // --- things overhead: sign gantries, a footbridge, strings of lanterns ---
  const reach = wall + 1.2;
  const span = (u: number, build: (f: ReturnType<TrackPath["frameAtDistance"]>, chunk: number) => void): void => build(path.frameAtDistance(u), Math.floor(((u % length + length) % length) / CHUNK));
  [6, length * 0.24, length * 0.47, length * 0.71].forEach((u, i) => span(u, (f, chunk) => {
    for (const s of [-1, 1]) batch.box(chunk, f.point.clone().addScaledVector(f.right, s * reach), f.tangent, f.right, [0.5, 8.6, 0.5], 0, steel, concreteHigh);
    batch.box(chunk, f.point, f.tangent, f.right, [0.7, 0.5, reach * 2], 8.4, steel, steel, true);
    const toDriver = f.right.clone().multiplyScalar(-1);
    // The start line says so; the others name the district.
    const names = i === 0 ? [signs.boards[11]] : [signs.boards[4], signs.boards[i], signs.boards[7]];
    names.forEach((uv, k) => panel("sign", chunk, f.point.clone().addScaledVector(f.right, (k - (names.length - 1) / 2) * -8.2).addScaledVector(f.tangent, -0.45).setY(7.1),
      toDriver, i === 0 ? 11 : 7.6, i === 0 ? 2.75 : 1.9, uv, lit("#ffffff", 2.1)));
    batch.box(chunk, f.point.clone().addScaledVector(f.tangent, -0.4), f.tangent, f.right, [0.1, 0.12, reach * 2], 8.3, lit(NEON[i % NEON.length], 3.4), undefined, true);
  }));
  for (const share of [0.12, 0.56, 0.86]) span(length * share, (f, chunk) => {
    const plot: Plot = { centre: f.point.clone(), along: f.tangent, across: f.right, w: 5, d: reach * 2 + 8 };
    batch.box(chunk, f.point, f.tangent, f.right, [5.4, 0.6, plot.d], 11.2, steel, steel, true);
    tower(chunk, plot, 11.8, 16, 1, new THREE.Color("#ffe6c4"), true);
    batch.box(chunk, f.point, f.tangent, f.right, [5.6, 0.16, plot.d], 11.5, lit("#ff2d95", 3), undefined, true);
  });
  for (const share of [0.045, 0.06, 0.075, 0.33, 0.345, 0.36, 0.78, 0.795]) span(length * share, (f, chunk) => {
    for (let k = -9; k <= 9; k++) {
      const t = k / 9, at = f.point.clone().addScaledVector(f.right, t * reach);
      batch.box(chunk, at, f.tangent, f.right, [0.42, 0.5, 0.42], 6.6 + t * t * 1.5, lit(k % 2 ? "#ff5a36" : "#ffb347", 2.4));
    }
  });

  const flat = (map?: THREE.Texture): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ map, vertexColors: true, side: THREE.DoubleSide });
  const group = batch.build({
    facade0: flat(createFacadeTexture(0)), facade1: flat(createFacadeTexture(1)), facade2: flat(createFacadeTexture(2)),
    shop: flat(createShopTexture()), sign: flat(signs.texture), solid: flat(),
  });
  return { group, lamps, halos };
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
function buildHalos(halos: { at: THREE.Vector3; color: THREE.Color; size: number }[], fog: THREE.FogExp2): THREE.Points {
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

export async function buildNeonCity(scene: THREE.Scene, path: TrackPath, renderer: THREE.WebGLRenderer, quality: Quality): Promise<EnvironmentHandles> {
  const theme = path.def.theme;
  renderer.toneMappingExposure = theme.exposure;
  const fog = new THREE.FogExp2(theme.fog.color, 0.0056);
  scene.fog = fog;
  scene.background = null;
  renderer.setClearColor(theme.fog.color, 1);

  const { group: blocks, lamps, halos } = buildBlocks(path);
  const sky = buildSky(fog.color), glow = buildHalos(halos, fog);
  scene.add(blocks, sky, glow);

  // Bake what the street looks like from car height into the reflection probe, so the lacquer
  // carries real shop windows and signs rather than a grey gradient.
  const start = path.frameAtDistance(path.totalLength * 0.03).point;
  sky.position.copy(start); sky.updateMatrixWorld();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(scene, 0, 0.3, 700, { position: start.clone().setY(2.2) }).texture;
  scene.environmentIntensity = 1.5;
  pmrem.dispose();

  // Only the cars are lit by real lights. Two follow the nearest street lamps, which sends a
  // highlight sliding over the bodywork each time you pass one.
  const fill = new THREE.HemisphereLight("#5a68b8", "#46204a", 0.35), rim = new THREE.DirectionalLight("#8fb4ff", 0.45);
  rim.position.set(-0.5, 1, -0.7);
  const passing = [0, 1].map(() => new THREE.PointLight("#cfe4ff", 0, 40, 1.6));
  for (const light of [fill, rim, ...passing]) { light.layers.enable(REFLECTED); scene.add(light); }

  const road = new WetRoad(path, quality, fog), rain = new Rain(quality.raindrops), pools = new CarPools();
  scene.add(road.group, rain.lines, pools.group);

  const size = new THREE.Vector2();
  return {
    update() { /* Everything here moves with the view; see beforeRender. */ },
    followSun() { /* No sun. */ },
    beforeRender({ camera, player, cars, dt, elapsed }) {
      const at = player.position();
      sky.position.set(camera.position.x, 0, camera.position.z);
      (glow.material as THREE.ShaderMaterial).uniforms.viewHeight.value = renderer.getDrawingBufferSize(size).y;
      const near = [...lamps].sort((a, b) => a.distanceToSquared(at) - b.distanceToSquared(at));
      passing.forEach((light, i) => {
        light.position.copy(near[i]);
        light.intensity = 170 * (1 - THREE.MathUtils.smoothstep(near[i].distanceTo(at), 14, 38));
      });
      pools.update(cars);
      road.setCar(at, player.forwardVector());
      rain.update(dt, elapsed, camera);
      road.renderMirror(renderer, scene, camera, elapsed);
    },
  };
}
