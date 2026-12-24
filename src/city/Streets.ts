import * as THREE from "three";
import type { DistrictKind } from "../track/TrackCatalog";
import { barrierOffset } from "../track/RoadMesh";
import { TrackPath } from "../track/TrackPath";
import { Batch, CHUNK, Kind, Paint, Site, V3, glow, lit, wall } from "./Batch";
import { FACADE, FACADE_CELLS, SHOP_HEIGHT, SHOP_SIGN, ShopAtlas, SignAtlas, seeded } from "./CityTextures";
import { Districts, LOOKS } from "./Districts";

/** Width of the pavement between the crash barrier and the shopfronts. */
export const SIDEWALK = 4;
/** Skyline geometry is grouped by compass sector instead of by stretch of road, numbered from here. */
const FAR_CHUNK = 1000;

export interface Halo { at: THREE.Vector3; color: THREE.Color; size: number }
export interface Cable { from: THREE.Vector3; to: THREE.Vector3; sag: number }

/** Everything the builders share. No textures or GPU objects, so the tests can run all of it. */
export interface CityPlanner {
  path: TrackPath; districts: Districts; batch: Batch; shops: ShopAtlas; signs: SignAtlas; rand: () => number;
  plots: Plot[]; halos: Halo[]; cables: Cable[];
}

/** Footprint of a building on the ground, for keeping them off the road and off each other. */
export interface Plot { centre: THREE.Vector3; along: THREE.Vector3; across: THREE.Vector3; w: number; d: number }

function overlap(a: Plot, b: Plot): boolean {
  const gap = b.centre.clone().sub(a.centre);
  for (const axis of [a.along, a.across, b.along, b.across]) {
    const reach = (p: Plot): number => Math.abs(p.along.dot(axis)) * p.w / 2 + Math.abs(p.across.dot(axis)) * p.d / 2;
    if (Math.abs(gap.dot(axis)) > reach(a) + reach(b)) return false;
  }
  return true;
}

export const CONCRETE = wall("#6a6d80"), STEEL = wall("#4a5068"), DARK = wall("#2a2d3a"), PALE = wall("#a6a8b8");
const TINTS = ["#ffffff", "#d6dcff", "#ffe3ee", "#d6f4ff", "#ffeeda"];
const BEACON = glow("#ff2a3a", 3);

export function chunkOf(path: TrackPath, u: number): number {
  const l = path.totalLength; return Math.floor((((u % l) + l) % l) / CHUNK);
}

function wet(path: TrackPath, p: THREE.Vector3, margin: number): boolean {
  const water = path.def.city?.water;
  return !!water && p.x * water.nx + p.z * water.nz > water.reach - margin;
}

/**
 * Four walls of windows. `s` is centred on the building. The street side is cut into a grid so the
 * light of each sign falls off across it; the rest gets by with a few rows.
 */
function block(s: Site, kind: Kind, style: number, plot: Plot, y0: number, y1: number, tint: string, power: number, u0: number, v0: number, fine: boolean): void {
  const cell = FACADE_CELLS[style], ring: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const levels = [y0, ...(fine ? [y0 + 4, y0 + 9, y0 + 15, y0 + 23, y0 + 36] : [y0 + 12, y0 + 34]).filter(y => y < y1 - 2), y1];
  ring.forEach(([a, c], i) => {
    const [b, d] = ring[(i + 1) % 4], span = i % 2 ? plot.d : plot.w, cols = Math.max(1, Math.round(span / cell.bay));
    const cuts = fine && i !== 2 ? Math.max(1, Math.round(span / (i ? 6 : 4))) : 1;
    const normal = s.along.clone().multiplyScalar((a + b) / 2).addScaledVector(s.across, (c + d) / 2);
    const start = u0 + i * 3 / FACADE.bays;
    for (let k = 0; k < levels.length - 1; k++) for (let j = 0; j < cuts; j++) {
      const p = (t: number, y: number): V3 => s.at((a + (b - a) * t) * plot.w / 2, (c + (d - c) * t) * plot.d / 2, y).toArray();
      const v = (y: number): number => v0 + y / cell.floor / FACADE.floors, u = (t: number): number => start + t * cols / FACADE.bays;
      const t0 = j / cuts, t1 = (j + 1) / cuts;
      s.batch.quad(kind, s.chunk, [p(t0, levels[k]), p(t1, levels[k]), p(t1, levels[k + 1]), p(t0, levels[k + 1])], normal,
        [u(t0), v(levels[k]), u(t1), v(levels[k + 1])], { glow: lit(tint, power) });
    }
  });
}

/** Water tanks, plant, masts: whatever stands on the roof and breaks the straight top edge. */
function rooftop(s: Site, rand: () => number, plot: Plot, y: number, tall: boolean): void {
  const spot = (): [number, number] => [(rand() - 0.5) * plot.w * 0.6, (rand() - 0.7) * plot.d * 0.5];
  s.box("solid", 0, 0, y, [plot.w + 0.5, 0.9, plot.d + 0.5], CONCRETE);
  for (let i = 0; i < (tall ? 3 : 2); i++) { const [a, c] = spot(); s.box("solid", a, c, y, [2 + rand() * 4, 1.6 + rand() * 3, 2 + rand() * 3], CONCRETE); }
  if (!tall && rand() < 0.75) {
    // Tank on legs.
    const [a, c] = spot(); for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) s.box("trim", a + i * 1.1, c + j * 1.1, y, [0.18, 3, 0.18], STEEL);
    s.box("solid", a, c, y + 2.8, [2.9, 2.6, 2.9], PALE); s.box("solid", a, c, y + 5.4, [1.8, 0.7, 1.8], DARK);
  }
  if (tall || rand() < 0.4) {
    const [a, c] = spot(), h = tall ? 9 + rand() * 14 : 5 + rand() * 4;
    s.box("solid", a, c, y, [0.3, h, 0.3], STEEL); s.box("solid", a, c, y + h, [0.55, 0.5, 0.55], BEACON);
    s.box("trim", a, c, y + h * 0.7, [2.4, 0.12, 0.12], STEEL);
  }
}

function person(s: Site, rand: () => number, a: number, c: number): void {
  const h = 1.5 + rand() * 0.3, coats = ["#7a4a5a", "#4a5a7a", "#8a8070", "#3a6a68", "#83503a"];
  s.box("trim", a, c, 0.75, [0.42, h - 1.0, 0.3], wall(coats[Math.floor(rand() * coats.length)]));
  s.box("trim", a, c, 0, [0.3, 0.75, 0.22], DARK);
  s.box("trim", a, c, h - 0.22, [0.2, 0.24, 0.2], wall("#b08a78"));
  if (rand() < 0.3) return;
  // Umbrella: six slopes, some of them the clear glowing kind.
  const tone = ["#ff3f9c", "#30d8ff", "#ffe08a", "#c8d4ff", "#ff5a4a", "#7dffc8"][Math.floor(rand() * 6)], shine = rand() < 0.35 ? 0.9 : 0.12, top = s.at(a, c, h + 0.62);
  for (let i = 0; i < 6; i++) {
    const p = (k: number): V3 => s.at(a + Math.cos(k * Math.PI / 3) * 0.62, c + Math.sin(k * Math.PI / 3) * 0.62, h + 0.3).toArray();
    s.batch.quad("trim", s.chunk, [p(i), p(i + 1), top.toArray(), top.toArray()], new THREE.Vector3(0, 0.6, 0), [0, 0, 1, 1], { glow: lit(tone, shine), wall: new THREE.Color(tone).multiplyScalar(0.7) });
  }
}

export function buildStreets(city: CityPlanner): void {
  const { path, districts, batch, shops, signs, rand, plots, halos, cables } = city;
  const kerb = barrierOffset(path), length = path.totalLength;
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)];

  // Every eighth sample of the centreline, a few metres apart: enough to rule most ground out cheaply.
  const spine = path.getSamplePoints().filter((_, i) => i % 8 === 0), slack = length / spine.length;
  const offRoad = (p: THREE.Vector3, reach: number): boolean => {
    const far = (reach + slack) ** 2;
    return spine.every(q => (q.x - p.x) ** 2 + (q.z - p.z) ** 2 > far) || path.projectPoint(p).distance >= reach;
  };

  const clear = (plot: Plot, margin: number): boolean => {
    for (let i = -2; i <= 2; i++) for (let j = -1; j <= 1; j++) {
      const p = plot.centre.clone().addScaledVector(plot.along, i * plot.w / 4).addScaledVector(plot.across, j * plot.d / 2);
      if (wet(path, p, 3) || !offRoad(p, kerb + margin)) return false;
    }
    return !plots.some(other => overlap(plot, other));
  };

  /** Finds room for a building beside the road and claims it. The returned site is centred on it. */
  const claim = (u: number, side: number, w: number, d: number, back: number, margin: number): { s: Site; plot: Plot } | null => {
    const f = path.frameAtDistance(u), across = f.right.clone().multiplyScalar(side);
    const plot: Plot = { centre: f.point.clone().addScaledVector(across, kerb + back + d / 2), along: f.tangent, across, w, d };
    if (!clear(plot, margin)) return null;
    plots.push(plot);
    batch.ambient.set(LOOKS[districts.kind(u)].ambient);
    return { s: new Site(batch, chunkOf(path, u), plot.centre, f.tangent, f.right, side), plot };
  };

  const screen = (s: Site, a: number, c: number, y: number, w: number, h: number, uv: typeof signs.screens[number], power: number, tone: string): void => {
    s.panel("screen", a, c - 0.5, y, w, h, uv, power, "road");
    s.box("solid", a, c - 0.1, y - h / 2 - 0.3, [w + 0.7, h + 0.6, 0.7], DARK);
    for (const k of [-0.3, 0.3]) s.light(a + k * w, c - 4, y - h * 0.3, tone, 1.6);
    halos.push({ at: s.at(a, c - 3, y), color: lit(tone, 0.05), size: Math.max(w, h) * 1.7 });
  };

  const blade = (s: Site, a: number, face: number, y: number, h: number, power: number): void => {
    const bw = h * 0.25, c = face - 0.55 - bw / 2, uv = pick(signs.blades);
    s.panel("sign", a - 0.16, c, y, bw, h, uv, power, "ahead");
    s.panel("sign", a + 0.16, c, y, bw, h, uv, power, "behind");
    s.box("solid", a, c, y - h / 2, [0.3, h, bw], DARK);
    for (const k of [-0.32, 0.32]) s.box("trim", a, face - 0.3, y + k * h, [0.1, 0.1, 0.7], STEEL);
    // The atlas deals its six colours out in order; see createSignAtlas.
    const tone = ["#ff2d95", "#19e3ff", "#ffb020", "#8b5cff", "#2bffb4", "#ff4b3e"][signs.blades.indexOf(uv) % 6];
    s.light(a - 1, c, y, tone, 2.4); s.light(a + 1, c, y - h * 0.3, tone, 1.6);
  };

  /** Three to six storeys of flats over two or three shops, hung with everything that will hang. */
  const market = (u: number, side: number): number => {
    const units = [pick(shops.shops), pick(shops.shops)]; if (rand() < 0.4) units.push(pick(shops.shops));
    const w = units.reduce((sum, shop) => sum + shop.width + 0.4, 0.4), d = 12 + rand() * 6;
    const got = claim(u + w / 2, side, w, d, SIDEWALK, 2.4);
    if (!got) return 5;
    const { s, plot } = got, face = -d / 2, height = 12 + rand() ** 1.5 * 30, style = rand() < 0.72 ? 0 : 1, tint = pick(TINTS), neon = LOOKS.market.neon;
    block(s, ("facade" + style) as Kind, style, plot, SHOP_HEIGHT, height, tint, 2.1, Math.floor(rand() * 16) / 16, Math.floor(rand() * 32) / 32, true);
    rooftop(s, rand, plot, height, false);
    if (height > 26 && rand() < 0.6) {
      const upper = { ...plot, w: w * 0.62, d: d * 0.62 }; block(s, ("facade" + style) as Kind, style, upper, height, height + 9 + rand() * 14, tint, 0.8, 0, 0, false);
    }

    // Ground floor: piers standing proud, shop windows set back between them, sign boxes and awnings over.
    let a = -w / 2 + 0.4;
    s.box("solid", -w / 2 + 0.2, face + 0.2, 0, [0.4, SHOP_HEIGHT, 0.9], CONCRETE);
    for (const shop of units) {
      const middle = a + shop.width / 2, tall = SHOP_HEIGHT - SHOP_SIGN;
      s.panel("shop", middle, face + 0.35, tall / 2, shop.width, tall, shop.window, shop.open ? 1.1 : 0.8, "road");
      s.panel("shop", middle, face - 0.42, tall + SHOP_SIGN / 2, shop.width, SHOP_SIGN, shop.sign, shop.open ? 1.25 : 0.5, "road");
      s.box("solid", middle, face, tall, [shop.width, SHOP_SIGN, 0.8], DARK, true);
      s.box("solid", a + shop.width + 0.2, face + 0.2, 0, [0.4, SHOP_HEIGHT, 0.9], CONCRETE);
      if (shop.open) {
        s.light(middle, face - 1.2, 2.2, shop.light, 1.5);
        if (rand() < 0.45) {
          // Awning, sloping out over the pavement and lit from inside the shop.
          const cloth = pick(["#c2324a", "#2a8a86", "#d08a2a", "#5a4ab0"]), out = 1.5, half = shop.width / 2 - 0.15;
          const p = (i: number, c: number, y: number): V3 => s.at(middle + i * half, c, y).toArray();
          batch.quad("solid", s.chunk, [p(-1, face - 0.45 - out, tall - 0.75), p(1, face - 0.45 - out, tall - 0.75), p(1, face - 0.4, tall), p(-1, face - 0.4, tall)], new THREE.Vector3(0, -0.6, 0), [0, 0, 1, 1], { wall: new THREE.Color(cloth), glow: lit(cloth, 0.22) });
          s.box("solid", middle, face - 0.45 - out, tall - 1.05, [shop.width - 0.3, 0.3, 0.05], { glow: lit(cloth, 0.35), wall: new THREE.Color(cloth) });
        }
        if (rand() < 0.35) { const tone = pick(["#30c8ff", "#ff5a6a", "#f4f0ff"]); s.box("solid", middle + shop.width * 0.35, face - 0.55, 0, [0.95, 1.95, 0.7], { glow: lit(tone, 0.14), glowTop: lit(tone, 0.5) }); s.panel("sign", middle + shop.width * 0.35, face - 0.92, 1.05, 0.8, 1.6, pick(signs.tall), 1.2, "road"); s.light(middle + shop.width * 0.35, face - 1.8, 1.2, tone, 1); }
      }
      a += shop.width + 0.4;
    }
    const accent = pick(neon);
    if (rand() < 0.6) s.box("solid", 0, face - 0.5, SHOP_HEIGHT + 0.04, [w, 0.12, 0.12], glow(accent, 3));
    if (rand() < 0.5) halos.push({ at: s.at(0, face - 1.4, 3), color: lit(accent, 0.05), size: 13 });

    // Balconies up one or two bays, with washing, lights and somebody's plants.
    const bays = Math.floor(w / 2.6), floors = Math.floor((height - SHOP_HEIGHT - 1) / 3);
    for (let k = 0; k < 1 + Math.floor(rand() * 2); k++) {
      const ba = -w / 2 + (Math.floor(rand() * bays) + 0.5) * w / bays;
      for (let floor = 0; floor < Math.min(floors, 9); floor++) {
        const y = SHOP_HEIGHT + 0.9 + floor * 3;
        s.box("trim", ba, face - 0.55, y, [2.3, 0.14, 1.1], CONCRETE, true);
        s.box("trim", ba, face - 1.08, y + 0.14, [2.3, 0.75, 0.06], rand() < 0.5 ? STEEL : PALE);
        if (rand() < 0.35) { const tone = pick(["#ffb870", "#ff9ad0", "#9ae0ff"]); s.box("trim", ba, face - 0.3, y + 2.1, [1.6, 0.08, 0.08], glow(tone, 2)); s.light(ba, face - 1, y + 1.8, tone, 0.5); }
        else if (rand() < 0.4) for (let i = 0; i < 4; i++) s.box("trim", ba - 0.8 + i * 0.5, face - 0.95, y + 1.1, [0.36, 0.6 + rand() * 0.3, 0.03], wall(pick(["#d8d0c8", "#b04050", "#4a70a8", "#d0b060"])));
      }
    }
    for (let i = 0; i < 7; i++) {
      // Air conditioners on the wall, and on the end wall drivers see first.
      const y = SHOP_HEIGHT + 1.2 + Math.floor(rand() * Math.min(floors, 7)) * 3;
      if (i % 2) s.box("trim", (rand() - 0.5) * (w - 2), face - 0.28, y, [0.95, 0.7, 0.45], PALE, true);
      else s.box("trim", -w / 2 - 0.25, face + 1 + rand() * 5, y, [0.45, 0.7, 0.95], PALE, true);
    }
    for (let i = 0; i < 2; i++) s.box("trim", (i ? 1 : -1) * (w / 2 - 0.35 - rand()), face - 0.12, SHOP_HEIGHT, [0.16, height - SHOP_HEIGHT, 0.16], STEEL);

    for (let i = 0, count = 2 + Math.floor(rand() * 3); i < count; i++) {
      const h = 3 + rand() * 4.4, y = SHOP_HEIGHT + 0.9 + h / 2 + rand() * Math.max(0, Math.min(height, 24) - h - SHOP_HEIGHT - 1);
      blade(s, (i + 0.5) / count * w - w / 2 + (rand() - 0.5) * 1.5, face, y, h, 1.1 + rand() * 0.6);
    }
    const extra = rand();
    if (extra < 0.45) {
      const bw = Math.min(w * 0.75, 9); s.panel("sign", 0, face - 0.62, SHOP_HEIGHT + 1.7, bw, bw / 4, pick(signs.boards.slice(5, 11)), 1.3, "road");
      s.box("solid", 0, face - 0.3, SHOP_HEIGHT + 1.7 - bw / 8, [bw, bw / 4, 0.55], DARK); s.light(0, face - 2.4, SHOP_HEIGHT + 1.7, accent, 1.8);
    } else if (extra < 0.6 && height > 17) screen(s, 0, face, 11.5, Math.min(w * 0.7, 9), Math.min(w * 0.7, 9) * 0.62, pick(signs.screens), 0.95, pick(neon));
    if (rand() < 0.34) {
      // Roof billboard on a frame, turned to the traffic.
      const bh = 3.4, bw = 5.5; s.panel("screen", -1, face + bw / 2 + 0.4, height + 1.5 + bh / 2, bw, bh, pick(signs.screens), 1.05, "ahead");
      s.box("solid", -0.7, face + bw / 2 + 0.4, height + 1.4, [0.4, bh + 0.2, bw + 0.2], DARK);
      for (const k of [-2, 2]) s.box("trim", -0.7, face + bw / 2 + 0.4 + k, height, [0.2, 1.5, 0.2], STEEL);
    }
    if (rand() < 0.26) {
      const tube = glow(pick(neon), 2.4);
      for (const k of [-1, 1]) s.box("solid", k * (w / 2 - 0.1), face - 0.12, SHOP_HEIGHT, [0.14, height - SHOP_HEIGHT, 0.14], tube);
      s.box("solid", 0, face - 0.3, height, [w, 0.16, 0.16], tube);
    }
    for (let i = 0; i < 2; i++) if (rand() < 0.8) person(s, rand, (rand() - 0.5) * w, face - 1.4 - rand() * 1.4);
    if (rand() < 0.75) {
      // A bundle of wires straight across the street.
      const y = Math.min(height - 1, 9.5 + rand() * 5), from = s.at((rand() - 0.5) * w, face, y);
      for (let i = 0; i < 3; i++) cables.push({ from: from.clone().setY(y + i * 0.35), to: from.clone().addScaledVector(s.across, -2 * (kerb + SIDEWALK) - rand() * 2).addScaledVector(s.along, (rand() - 0.5) * 16).setY(y + rand() * 3), sag: 0.8 + rand() * 1.2 });
    }
    return w + (rand() < 0.22 ? 2.6 : 0.3);
  };

  /** Glass and steel set back behind a tall lobby, with screens the size of the building next door. */
  const downtown = (u: number, side: number): number => {
    const w = 24 + rand() * 13, d = 20 + rand() * 8, back = SIDEWALK + 1.5 + rand() * 2;
    const got = claim(u + w / 2, side, w, d, back, 2.4);
    if (!got) return 6;
    const { s, plot } = got, face = -d / 2, height = 62 + rand() * 78, style = pick([1, 2, 2, 3]), kind = ("facade" + style) as Kind, tint = pick(["#ffffff", "#cfe2ff", "#dcd2ff"]);
    const lobby = 9, tone = pick(LOOKS.downtown.neon), u0 = Math.floor(rand() * 16) / 16, v0 = Math.floor(rand() * 32) / 32;
    // Lobby: glass set back behind columns, under a slab with a lit edge.
    const bays = Math.max(1, Math.round(w / 17));
    for (let i = 0; i < bays; i++) { s.panel("shop", ((i + 0.5) / bays - 0.5) * w, face + 1.6, lobby / 2, w / bays, lobby, pick(shops.lobbies), 0.62, "road"); s.light(((i + 0.5) / bays - 0.5) * w, face - 1, 4, "#bcd8ff", 1.8); }
    for (let i = 0; i <= bays * 2; i++) s.box("solid", (i / (bays * 2) - 0.5) * (w - 1), face + 0.2, 0, [0.9, lobby, 0.9], PALE);
    s.box("solid", 0, face + d / 2 - 0.4, lobby, [w + 1.2, 1.1, d + 1.8], CONCRETE, true);
    s.box("solid", 0, face - 0.95, lobby + 0.25, [w + 1.2, 0.3, 0.12], glow(tone, 2.6));
    const step = height * (0.5 + rand() * 0.2);
    block(s, kind, style, plot, lobby + 1, step, tint, 2.1, u0, v0, true);
    const upper = { ...plot, w: w * 0.78, d: d * 0.78 }; block(s, kind, style, upper, step, height, tint, 1.9, u0, v0, false);
    s.box("solid", 0, 0, step, [w + 0.4, 1, d + 0.4], CONCRETE); rooftop(s, rand, upper, height, true);
    // Ribs up the front give the glass an edge to catch the light, and some of them are the light.
    const ribs = Math.round(w / 5.8), glowing = rand() < 0.5;
    for (let i = 0; i <= ribs; i++) s.box("solid", (i / ribs - 0.5) * w, face - 0.3, lobby + 1, [0.35, step - lobby - 1, 0.7], CONCRETE);
    if (glowing) for (const i of [0, ribs]) s.box("solid", (i / ribs - 0.5) * w, face - 0.72, lobby + 1, [0.16, step - lobby, 0.12], glow(tone, 2.2));
    else for (let y = lobby + 1 + 3.7 * 2; y < Math.min(step, 50); y += 3.7 * 2) s.box("trim", 0, face - 0.35, y, [w, 0.3, 0.8], CONCRETE, true);
    if (rand() < 0.7) s.box("solid", 0, 0, height + 0.9, [upper.w + 0.7, 0.4, upper.d + 0.7], glow(tone, 2.2));

    const what = rand();
    if (what < 0.42) { const sw = Math.min(w * 0.82, 24); screen(s, 0, face - 0.6, lobby + 3 + sw * 0.3, sw, sw * 0.6, pick(signs.screens), 1.05, tone); }
    else if (what < 0.8) { const sh = 20 + rand() * 9; for (const k of rand() < 0.4 ? [-0.28, 0.28] : [side > 0 ? -0.28 : 0.28]) screen(s, k * w, face - 0.6, lobby + 3 + sh / 2, sh / 2, sh, pick(signs.tall), 1.05, tone); }
    else { s.panel("sign", 0, face - 1.1, lobby + 3.4, 14, 3.5, pick([signs.boards[1], signs.boards[10], signs.boards[9]]), 1.4, "road"); s.light(0, face - 4, lobby + 3, tone, 3); }
    if (rand() < 0.6) {
      // Tall screen on the end wall, square to the traffic coming at it.
      const sh = 15 + rand() * 9; s.panel("screen", -w / 2 - 0.5, face + sh * 0.27, lobby + 4 + sh / 2, sh / 2, sh, pick(signs.tall), 1.0, "ahead"); s.light(-w / 2 - 5, face + 2, lobby + 9, tone, 3);
    }
    for (let i = 0; i < 3; i++) if (rand() < 0.6) person(s, rand, (rand() - 0.5) * w, face - 1.8 - rand() * 2.4);
    for (let i = 0; i < 3; i++) { const a = (i - 1) * w * 0.33; s.box("solid", a, face - 2.2, 0, [1.5, 0.7, 1.5], CONCRETE); s.box("solid", a, face - 2.2, 0.55, [1.54, 0.08, 1.54], glow(tone, 1.2)); s.box("trim", a, face - 2.2, 0.7, [1.2, 1.1, 1.2], wall("#3f7a52"), true); }
    return w + 3 + rand() * 4;
  };

  /** Low sheds and garages in the shadow of the deck. */
  const viaduct = (u: number, side: number): number => {
    const w = 14.4, d = 14, got = claim(u + w / 2, side, w, d, SIDEWALK + 1, 2.4);
    if (!got) return 5;
    const { s, plot } = got, face = -d / 2, height = 9 + rand() * 9, tone = pick(LOOKS.viaduct.neon);
    for (const k of [-0.25, 0.25]) { s.panel("shop", k * w, face + 0.2, 2.6, w / 2 - 0.4, 5.2, pick(shops.works), 0.95, "road"); s.light(k * w, face - 1.5, 2.6, "#ffa850", 1.6); }
    for (const k of [-0.5, 0, 0.5]) s.box("solid", k * w, face + 0.1, 0, [0.6, height, 0.9], CONCRETE);
    block(s, "facade0", 0, plot, 5.2, height, "#ffe0c0", 1.5, rand(), 0, true);
    rooftop(s, rand, plot, height, false);
    s.box("solid", 0, face - 0.2, 5.2, [w, 0.4, 0.8], STEEL, true);
    if (rand() < 0.6) { s.panel("sign", 0, face + 1, height + 2.2, 11, 2.75, pick([signs.boards[3], signs.boards[7], signs.boards[8]]), 1.4, "road"); s.light(0, face - 1, height + 2, tone, 2); }
    for (let i = 0; i < 5; i++) { const h = 0.6 + rand() * 1.2; s.box("trim", (rand() - 0.5) * w, face - 1 - rand(), 0, [1 + rand(), h, 0.9], wall(pick(["#8a5a30", "#4a6a7a", "#7a3a34", "#6a6a60"])), true); }
    s.box("trim", (rand() - 0.5) * w, face - 0.5, 5.6, [0.7, height - 5, 0.7], STEEL);
    return w + 0.6;
  };

  const FRONTS: Partial<Record<DistrictKind, (u: number, side: number) => number>> = { market, downtown, viaduct };
  for (const side of [1, -1]) for (let u = 2; u < length - 2;) {
    const front = FRONTS[districts.kind(u)];
    u += front ? front(u, side) : 6;
  }

  // --- back row: closes the sky over the street ---
  for (const side of [1, -1]) for (let u = 0; u < length; u += 27) {
    const kind = districts.kind(u + 13); if (kind === "harbour") continue;
    const tall = kind === "downtown", w = 20 + rand() * 13, d = 18 + rand() * 9, got = claim(u + 13, side, w, d, (kind === "tunnel" ? 14 : 25) + rand() * 15 + (tall ? 8 : 0), 6);
    if (!got) continue;
    const { s, plot } = got, height = (tall ? 95 : 44) + rand() ** 1.4 * 95, style = pick([1, 2, 3, 3]), tint = pick(TINTS), look = LOOKS[kind], u0 = Math.floor(rand() * 16) / 16;
    const facade = ("facade" + style) as Kind, waist = height * (0.6 + rand() * 0.18), upper = { ...plot, w: w * 0.7, d: d * 0.7 };
    block(s, facade, style, plot, 0, waist, tint, 1.6, u0, 0, false); block(s, facade, style, upper, waist, height, tint, 1.5, u0, 0, false);
    s.box("solid", 0, 0, waist, [w + 0.5, 1.2, d + 0.5], rand() < 0.6 ? glow(pick(look.neon), 1.5) : CONCRETE);
    for (const k of [-1, 1]) s.box("solid", k * w / 2, -d / 2, 0, [1.1, waist, 1.1], CONCRETE);
    rooftop(s, rand, upper, height, true);
    if (rand() < 0.35) screen(s, 0, -d / 2 - 0.3, 26 + rand() * 12, 11, 22, pick(signs.tall), 0.95, pick(look.neon));
  }
}

/** Very tall buildings standing off from the course, and the landmarks the straights point at. */
export function buildSkyline(city: CityPlanner): void {
  const { path, batch, signs, rand, plots, halos } = city, plan = path.def.city;
  const box = new THREE.Box3().setFromPoints([...path.getSamplePoints()]), centre = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  batch.ambient.set("#3a3058");
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)];

  const tower = (x: number, z: number, w: number, height: number, landmark: boolean): void => {
    const turn = landmark ? 0 : rand() * Math.PI, along = new THREE.Vector3(Math.cos(turn), 0, Math.sin(turn)), across = new THREE.Vector3(along.z, 0, -along.x);
    const plot: Plot = { centre: new THREE.Vector3(x, 0, z), along, across, w, d: w };
    // Landmarks go exactly where the catalogue says; the rest only where there is room.
    if (!landmark && plots.some(other => overlap(plot, other))) return;
    plots.push(plot);
    const sector = Math.floor((Math.atan2(z - centre.z, x - centre.x) / Math.PI + 1) * 2.5), s = new Site(batch, FAR_CHUNK + sector, plot.centre, along, across, 1);
    const tiers = landmark ? [1, 0.82, 0.62, 0.4] : rand() < 0.5 ? [1, 0.7] : [1], tone = pick(["#19c8ff", "#ff2d95", "#8b5cff", "#ff8a2b", "#d6ecff"]), u0 = Math.floor(rand() * 16) / 16, v0 = Math.floor(rand() * 32) / 32;
    let y = 0;
    tiers.forEach((share, i) => {
      const top = height * (landmark ? [0.36, 0.64, 0.86, 1][i] : (i + 1) / tiers.length), tier = { ...plot, w: w * share, d: w * share };
      block(s, "farFacade", 3, tier, y, top, "#ffffff", landmark ? 1.5 : 1.15, u0, v0, false);
      if (landmark || rand() < 0.4) s.box("farSolid", 0, 0, top - 1, [tier.w + 1, landmark ? 1.6 : 1, tier.d + 1], glow(tone, landmark ? 3 : 1.6));
      if (landmark) for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) s.box("farSolid", a * tier.w / 2, c * tier.d / 2, y, [0.9, top - y, 0.9], glow(tone, 1.5));
      y = top;
    });
    if (landmark) {
      const uv = pick(signs.tall), h = height * 0.24, off = w / 2 + 0.8, mid = height * 0.22;
      s.panel("farSign", 0, -off, mid, h / 2, h, uv, 1.3, "road"); s.panel("farSign", -off, 0, mid, h / 2, h, uv, 1.3, "ahead"); s.panel("farSign", off, 0, mid, h / 2, h, uv, 1.3, "behind");
      const other = new Site(batch, s.chunk, plot.centre, along, across, -1); other.panel("farSign", 0, -off, mid, h / 2, h, uv, 1.3, "road");
      s.box("farSolid", 0, 0, height, [1.6, height * 0.16, 1.6], glow("#d6ecff", 0.5));
      halos.push({ at: s.at(0, 0, height * 1.16), color: lit("#ff2a3a", 0.8), size: 12 });
    }
    s.box("farSolid", 0, 0, landmark ? height * 1.16 : height, [1, landmark ? 2 : 6, 1], glow("#ff2a3a", 3));
  };

  for (const [x, z, height] of plan?.landmarks ?? []) tower(x, z, 30 + height * 0.05, height, true);
  // Scattered evenly by the golden angle, thinning out with distance.
  const reach = Math.max(size.x, size.z) / 2 + 270;
  for (let i = 0; i < 260; i++) {
    const r = Math.sqrt((i + 0.5) / 260) * reach, angle = i * 2.39996, x = centre.x + Math.cos(angle) * r, z = centre.z + Math.sin(angle) * r;
    const p = new THREE.Vector3(x, 0, z), distance = path.projectPoint(p).distance, w = 22 + rand() * 18, height = 80 + rand() ** 1.5 * 170;
    // On the water side they stand on the far shore, with the harbour open in front of them.
    if (distance < (wet(path, p, -10) ? 175 : 72) || distance > 320) continue;
    tower(x, z, w, height, false);
  }
}
