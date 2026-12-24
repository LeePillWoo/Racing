import * as THREE from "three";
import { BARRIER_GAP, barrierOffset, barrierSegments } from "../track/RoadMesh";
import type { TrackFrame } from "../track/TrackPath";
import { CHUNK, Site, V3, glow, lit, wall } from "./Batch";
import { LOOKS, Span } from "./Districts";
import { CONCRETE, CityPlanner, DARK, Halo, PALE, STEEL, chunkOf } from "./Streets";
import { LAMP_SPACING } from "./WetRoad";

/** Nothing over the road hangs lower than this: the high camera flies at about five metres. */
export const HEADROOM = 6.4;

/** Builders for what stands on, over and along the road itself. Returns where the street lamps are. */
export function buildStructures(city: CityPlanner): THREE.Vector3[] {
  const { path, districts, batch, halos } = city, length = path.totalLength;
  const site = (u: number, side = 1): Site => { batch.ambient.set(LOOKS[districts.kind(u)].ambient); return Site.on(batch, path.frameAtDistance(u), side, chunkOf(path, u)); };
  const kerb = barrierOffset(path), UP = new THREE.Vector3(0, 1, 0);

  // --- crash barrier: dark concrete with a broken light line that ticks past at speed ---
  for (const { a, b } of barrierSegments(path)) {
    const along = b.clone().sub(a), span = along.length(); along.normalize();
    const across = new THREE.Vector3().crossVectors(UP, along), centre = a.clone().lerp(b, 0.5), u = path.projectPoint(centre).u, look = LOOKS[districts.kind(u)];
    batch.ambient.set(look.ambient);
    const s = new Site(batch, chunkOf(path, u), centre, along, across, 1);
    s.box("solid", 0, 0, 0, [span + 0.1, 1.04, 0.42], CONCRETE, true);
    for (const k of [-0.25, 0.25]) { s.box("solid", k * span, 0, 0.8, [span * 0.3, 0.09, 0.48], glow(look.barrier, 2.8)); }
    s.light(0, 0, 1.6, look.barrier, 0.35);
  }

  // --- street lamps ---
  const lamps: THREE.Vector3[] = [];
  for (let i = 0; (i + 0.5) * LAMP_SPACING < length - 6; i++) {
    const u = (i + 0.5) * LAMP_SPACING, kind = districts.kind(u); if (LOOKS[kind].lamps < 0.5) continue;
    const s = site(u, i % 2 ? -1 : 1), foot = kerb + 0.8, head = path.halfWidth + 1.4;
    // Must match the colour the road shader gives this lamp's pool.
    const n = Math.sin(i * 91.73) * 43758.5453, color = n - Math.floor(n) >= 0.5 ? "#ffc27d" : "#a6dcff";
    s.box("solid", 0, foot, 0, [0.2, 8.4, 0.2], STEEL);
    s.box("solid", 0, (foot + head) / 2, 8.3, [0.14, 0.14, foot - head], STEEL, true);
    s.box("solid", 0, head, 8.2, [1.5, 0.1, 0.42], glow(color, 5), true);
    if (kind === "downtown") s.box("solid", 0, foot, 2.6, [0.26, 3.4, 0.26], glow("#19c8ff", 1.8));
    s.light(0, head + 1, 7.5, color, 3);
    const at = s.at(0, head, 8); lamps.push(at); halos.push({ at, color: lit(color, 0.30), size: 5 });
  }

  const gantry = (u: number, boards: number[], tone: string): void => {
    const s = site(u), reach = kerb + 1.2;
    for (const k of [-1, 1]) s.box("solid", 0, k * reach, 0, [0.5, 8.9, 0.5], STEEL);
    for (const y of [8.4, 9.6]) s.box("solid", 0, 0, y, [0.4, 0.3, reach * 2], STEEL, true);
    for (let k = -6; k <= 6; k++) s.box("trim", 0, k * reach / 6.5, 8.4, [0.14, 1.4, 0.14], STEEL);
    const w = boards.length === 1 ? 11 : 7.6;
    boards.forEach((board, k) => s.panel("sign", -0.45, (k - (boards.length - 1) / 2) * -8.2, 7.15, w, w / 4, city.signs.boards[board], 1.9, "ahead"));
    s.box("solid", -0.4, 0, 8.3, [0.1, 0.12, reach * 2], glow(tone, 3.2), true);
  };
  gantry(6, [11], "#ffb020");
  for (const span of districts.spans) {
    if (span.kind === "downtown") gantry(span.from + 14, [1, 5, 7], "#19c8ff");
    if (span.kind === "harbour") gantry(span.from + 12, [4], "#2bffd0");
    if (span.kind === "market" && span.from > 0) gantry(span.from + 16, [7, 0, 8], "#ff2d95");
    if (span.kind === "tunnel") tunnel(city, span, site);
    if (span.kind === "viaduct") viaduct(span, site, kerb, halos);
    if (span.kind === "harbour") harbour(span, site, kerb, halos);
    if (span.kind === "market") {
      // Strings of lanterns, in threes.
      for (let u = span.from + 58; u < span.to - 30; u += 84) for (const step of [0, 16, 32]) {
        const s = site(u + step), reach = kerb + 1.2;
        for (let k = -9; k <= 9; k++) { const t = k / 9, tone = k % 2 ? "#ff5a36" : "#ffb347"; s.box("solid", 0, t * reach, 6.6 + t * t * 1.5, [0.42, 0.5, 0.42], glow(tone, 2.2)); if (k % 4 === 0) s.light(0, t * reach, 6.6, tone, 0.8); }
      }
    }
    if (span.kind === "downtown") for (const share of [0.36, 0.66]) {
      // Glazed bridges between the towers, well above everything.
      const s = site(span.from + (span.to - span.from) * share), reach = kerb + 9;
      s.box("solid", 0, 0, 17, [5.4, 0.7, reach * 2], CONCRETE, true); s.box("solid", 0, 0, 21.6, [5.4, 0.7, reach * 2], CONCRETE, true);
      for (const [a, face] of [[-2.5, "ahead"], [2.5, "behind"]] as const) for (const k of [-1, 0, 1]) s.panel("shop", a, k * reach * 0.66, 19.6, reach * 0.66, 3.9, city.shops.lobbies[k + 1], 0.9, face);
      s.box("solid", 0, 0, 16.86, [5.6, 0.16, reach * 2], glow("#19c8ff", 3), true); s.light(0, 0, 15, "#19c8ff", 3);
    }
  }
  if (path.def.city?.railway) railway(city, path.def.city.railway);
  return lamps;
}

/** Cross-section of the tunnel's right half, from the foot of the wall to the crown: (out, up). */
const BORE = (kerb: number): [number, number][] => [[kerb + 0.5, 0], [kerb + 0.6, 2.4], [kerb + 0.3, 4.6], [kerb - 2.2, 7.4], [kerb - 5.6, 8.5], [0, 8.8]];

function tunnel(city: CityPlanner, span: Span, site: (u: number, side?: number) => Site): void {
  const { path, batch } = city, kerb = barrierOffset(path), bore = BORE(kerb), count = Math.ceil((span.to - span.from) / 4);
  const tones = ["#ffb45a", "#43e0ff", "#ff3f9c"], total = span.to - span.from;
  // Colour of the light changes twice on the way through.
  const tone = (u: number): string => tones[Math.min(2, Math.floor((u - span.from) / total * 3))];
  const lining = [wall("#2a2c38"), wall("#8d92a4"), wall("#7a7f92"), wall("#3c3e4c"), wall("#2c2e3a")];
  for (const side of [1, -1]) for (let i = 0; i < count; i++) {
    const a = site(span.from + i * total / count, side), b = site(span.from + (i + 1) * total / count, side);
    for (let k = 0; k < bore.length - 1; k++) {
      const [c0, y0] = bore[k], [c1, y1] = bore[k + 1], normal = a.across.clone().multiplyScalar(-(y1 - y0)).addScaledVector(new THREE.Vector3(0, 1, 0), c1 - c0).normalize();
      batch.quad("solid", a.chunk, [a.at(0, c0, y0).toArray(), b.at(0, c0, y0).toArray(), b.at(0, c1, y1).toArray(), a.at(0, c1, y1).toArray()], normal, [0, 0, 1, 1], lining[k]);
    }
  }
  for (let u = span.from + 3, i = 0; u < span.to - 1; u += 6, i++) for (const side of [1, -1]) {
    const s = site(u, side), color = tone(u);
    // Two rows of lamps overhead: the strobing that makes a tunnel feel fast.
    s.box("solid", 0, 4.6, 8.35, [3.4, 0.12, 0.5], glow(color, 4.6), true); s.light(0, 5, 6.6, color, 2.6);
    s.box("solid", 0, kerb + 0.42, 3.1, [5.9, 0.12, 0.1], glow(color, 1.7));
    // Joints between the lining panels, and a deeper rib every other bay.
    for (const [a, w, paint] of [[-1.5, 0.07, "#14151c"], [1.5, 0.07, "#14151c"], [3, 0.5, "#383b4a"]] as const) for (let k = 1; k < 4; k++) {
      const [c0, y0] = bore[k], [c1, y1] = bore[k + 1], out = w > 0.1 ? 0.16 : 0.04, p = (x: number, c: number, y: number): V3 => s.at(a + x * w / 2, c - out, y - out * 0.6).toArray();
      batch.quad(w > 0.1 ? "solid" : "trim", s.chunk, [p(-1, c0, y0), p(1, c0, y0), p(1, c1, y1), p(-1, c1, y1)], s.across.clone().negate(), [0, 0, 1, 1], wall(paint));
    }
    if (i % 8 === 5) { s.panel("screen", 0, kerb + 0.1, 5.1, 5.2, 2.0, city.signs.screens[(i + (side > 0 ? 0 : 3)) % 8], 0.9, "road"); s.light(0, kerb - 2.5, 4.6, color, 1); }
    if (i % 4 === 0) {
      // A full hoop of light every 24 m.
      for (let k = 1; k < bore.length - 1; k++) {
        const [c0, y0] = bore[k], [c1, y1] = bore[k + 1], p = (a: number, c: number, y: number): V3 => s.at(a, c - 0.12, y - 0.1).toArray();
        batch.quad("solid", s.chunk, [p(-0.14, c0, y0), p(0.14, c0, y0), p(0.14, c1, y1), p(-0.14, c1, y1)], s.across, [0, 0, 1, 1], glow(color, 3.4));
      }
    }
    if (i % 4 === 2) { s.box("solid", 0, kerb + 0.35, 0, [1.8, 2.3, 0.3], { glow: lit("#1fd07a", 0.08), wall: new THREE.Color("#3a5a4c") }); s.box("solid", 0, kerb + 0.3, 2.45, [1.6, 0.42, 0.3], glow("#2bff9a", 2.4)); s.light(0, kerb - 1, 2, "#2bff9a", 1); }
    if (i % 5 === 3 && side > 0) for (const c of [-1.6, 1.6]) { s.box("trim", 0, c, 7.1, [3.6, 1.1, 1.1], STEEL, true); s.box("trim", 0, c, 8.1, [0.2, 0.7, 0.2], STEEL); }
  }
  // Mouths: a wall right across the street with a building's worth of concrete over it.
  for (const [u, faces] of [[span.from, "ahead"], [span.to, "behind"]] as const) {
    const s = site(u), out = faces === "ahead" ? -1 : 1, color = tone(faces === "ahead" ? span.from : span.to - 1), wide = 34;
    for (const side of [1, -1]) {
      const p = (c: number, y: number): V3 => s.at(0, side * c, y).toArray(), normal = s.along.clone().multiplyScalar(out);
      for (let k = 0; k < bore.length - 1; k++) {
        const [c0, y0] = bore[k], [c1, y1] = bore[k + 1];
        batch.quad("solid", s.chunk, [p(c0, y0), p(k ? c0 : wide, k ? 13 : y0), p(k ? c1 : wide, 13), p(c1, y1)], normal, [0, 0, 1, 1], CONCRETE);
        const q = (c: number, y: number, a: number): V3 => s.at(a, side * c, y).toArray();
        batch.quad("solid", s.chunk, [q(c0 - 0.1, y0, out * 0.1), q(c1 - 0.1, y1, out * 0.1), q(c1 - 0.1, y1, out * 0.7), q(c0 - 0.1, y0, out * 0.7)], s.across, [0, 0, 1, 1], glow(color, 3.6));
      }
      for (let k = 0; k < 4; k++) s.box("solid", out * 0.5, side * (15.5 + k * 5.6), 0, [1.4, 13.4, 1.1], CONCRETE);
      s.light(out * 5, side * 9, 9, color, 7); s.light(out * 4, side * 20, 5, color, 4);
    }
    s.box("solid", 0, 0, 13, [2.4, 1, wide * 2], CONCRETE, true); s.box("solid", out * 1.25, 0, 13.3, [0.12, 0.2, wide * 2], glow(color, 3));
    if (faces === "ahead") { s.panel("sign", -1.3, 0, 11, 13, 3.25, city.signs.boards[2], 1.8, "ahead"); for (const c of [-13, 13]) s.panel("sign", -1.3, c, 11, 8, 2, city.signs.boards[7], 1.4, "ahead"); }
    // Plant rooms on the roof, so it is a building and not a stage flat.
    for (const c of [-24, -9, 11, 25]) s.box("solid", -out * 7, c, 13.5, [9, 4 + Math.abs(c) * 0.2, 9], CONCRETE);
  }
}

/** A road deck over half the street, on portal frames, lit from underneath in sodium. */
function viaduct(span: Span, site: (u: number, side?: number) => Site, kerb: number, halos: Halo[]): void {
  const from = span.from + 10, to = span.to - 14, count = Math.ceil((to - from) / 5), inner = -3.5, outer = kerb + 3.4;
  for (let i = 0; i < count; i++) {
    const a = site(from + i * (to - from) / count), b = site(from + (i + 1) * (to - from) / count);
    const skin = (c0: number, y0: number, c1: number, y1: number, normal: V3, paint = CONCRETE): void => {
      const n = a.across.clone().multiplyScalar(normal[0]).setY(normal[1]);
      a.batch.quad("solid", a.chunk, [a.at(0, c0, y0).toArray(), b.at(0, c0, y0).toArray(), b.at(0, c1, y1).toArray(), a.at(0, c1, y1).toArray()], n, [0, 0, 1, 1], paint);
    };
    // Underside in three strips so the lamps leave pools on it; then the parapet each side.
    for (let k = 0; k < 4; k++) skin(inner + (outer - inner) * k / 4, 9, inner + (outer - inner) * (k + 1) / 4, 9, [0, -1, 0]);
    skin(inner, 9, inner, 11.6, [-1, 0, 0]); skin(outer, 9, outer, 11.6, [1, 0, 0]);
    skin(inner - 0.05, 9.05, inner - 0.05, 9.25, [-1, 0, 0], glow("#ff8a2b", 2.6));
    for (const c of [0.5, 5, 9.5, 13.6]) skin(c, 8.3, c, 9, [-1, 0, 0]);
  }
  for (let u = from + 4, i = 0; u < to; u += 11, i++) {
    const s = site(u);
    for (const c of [-1, 11.5]) { s.box("solid", 0, c, 8.62, [1.8, 0.12, 0.5], glow("#ffab52", 5), true); s.light(0, c, 7, "#ff9a3a", 3.4); halos.push({ at: s.at(0, c, 8.4), color: lit("#ff9a3a", 0.14), size: 6 }); }
    if (i % 2) continue;
    // Frame: a pier outside the barrier, a crossbeam, and a slim leg on the open side.
    s.box("solid", 0, kerb + 1.5, 0, [2.2, 8.3, 1.9], CONCRETE); s.box("solid", 0, -kerb - 1.2, 0, [1.4, 8.3, 1.2], CONCRETE);
    s.box("solid", 0, 0.6, 7.7, [1.5, 1.1, kerb * 2 + 4.8], CONCRETE, true);
    for (let k = 0; k < 4; k++) s.box("solid", 0, kerb + 1.5, 0.3 + k * 0.7, [2.26, 0.34, 1.96], wall(k % 2 ? "#15151a" : "#e0a020"));
    s.box("solid", -0.78, 0.6, 7.9, [0.06, 0.12, kerb * 2 + 2], glow("#ff4b3e", 2.4));
  }
}

/** The road over the water: two pylons, fans of cables, and nothing else between you and the skyline. */
function harbour(span: Span, site: (u: number, side?: number) => Site, kerb: number, halos: Halo[]): void {
  const pylons = [0.3, 0.72].map(share => span.from + (span.to - span.from) * share), height = 52, deck = kerb + 1.6;
  for (const u of pylons) {
    const s = site(u);
    for (const k of [-1, 1]) {
      s.box("solid", 0, k * deck, 0, [2.4, height, 1.7], PALE);
      s.box("solid", 0, k * (deck - 0.95), 1, [0.24, height - 1, 0.12], glow("#2bffd0", 2.2)); s.box("solid", 0, k * deck, height, [0.8, 3, 0.8], glow("#ff2a3a", 2.4));
      for (const y of [6, 16, 28]) s.light(-3, k * (deck - 3), y, "#8fffe6", 1.3);
      halos.push({ at: s.at(0, k * deck, height + 1.5), color: lit("#ff2a3a", 0.3), size: 7 });
    }
    for (const y of [12, 26, height - 5]) { s.box("solid", 0, 0, y, [1.8, 1.8, deck * 2], PALE, true); s.box("solid", 0, 0, y - 0.1, [2, 0.14, deck * 2], glow("#2bffd0", 2.4), true); }
    // Cables, from the pylon top down to the deck edge on both sides of it.
    for (const side of [-1, 1]) for (let i = 1; i <= 8; i++) for (const way of [-1, 1]) {
      const foot = site(u + way * i * 9, side), top = site(u, side), a = foot.at(0, deck, 1), b = top.at(0, deck, height - 4 - i * 2.6), n = foot.across, w = 0.05;
      const quad = (dx: THREE.Vector3): void => foot.batch.quad("solid", chunkBetween(foot, top), [a.clone().sub(dx).toArray(), a.clone().add(dx).toArray(), b.clone().add(dx).toArray(), b.clone().sub(dx).toArray()], n, [0, 0, 1, 1], { glow: lit("#5fd8ff", 0.9), glowTop: lit("#bff6ff", 0.25) });
      quad(foot.along.clone().multiplyScalar(w)); quad(foot.across.clone().multiplyScalar(w));
    }
  }
  for (let u = span.from; u < span.to - 4; u += 8) for (const side of [-1, 1]) {
    // Footway edge and railing outside the barrier.
    const s = site(u + 4, side); s.box("solid", 0, kerb + 2.2, 0, [8.3, 0.3, 3], CONCRETE, true);
    for (const y of [1.0, 1.5]) s.box("solid", 0, kerb + 3.5, y, [8.3, 0.06, 0.06], y > 1.2 ? glow("#2bffd0", 1.3) : STEEL);
    for (const a of [-2, 2]) s.box("trim", a, kerb + 3.5, 0.3, [0.1, 1.3, 0.1], STEEL);
  }
}
const chunkBetween = (a: Site, b: Site): number => Math.max(a.chunk, b.chunk);

/** Where the elevated line runs, so buildings keep clear of it and the train can follow it. */
export const RAIL_HEIGHT = 11.2;
function railway(city: CityPlanner, [from, to]: [[number, number], [number, number]]): void {
  const { path, batch, districts } = city, a = new THREE.Vector3(from[0], 0, from[1]), b = new THREE.Vector3(to[0], 0, to[1]);
  const along = b.clone().sub(a).normalize(), across = new THREE.Vector3(-along.z, 0, along.x), total = a.distanceTo(b), step = 14, kerb = barrierOffset(path);
  for (let d = step / 2; d < total; d += step) {
    const p = a.clone().addScaledVector(along, d), near = path.projectPoint(p);
    if (near.distance > 250) continue;
    batch.ambient.set(LOOKS[districts.kind(near.u)].ambient);
    const s = new Site(batch, near.distance < 60 ? chunkOf(path, near.u) : 900 + Math.floor(d / CHUNK), p, along, across, 1);
    s.box("solid", 0, 0, RAIL_HEIGHT - 1.4, [step, 1.3, 7.4], CONCRETE, true);
    for (const k of [-1, 1]) { s.box("solid", 0, k * 3.7, RAIL_HEIGHT, [step, 1.1, 0.2], CONCRETE); s.box("solid", 0, k * 3.82, RAIL_HEIGHT - 0.4, [step, 0.14, 0.06], glow("#ff3fb0", 2.4)); s.light(0, k * 5, RAIL_HEIGHT - 2, "#ff3fb0", 0.8); }
    s.box("trim", 0, 3.4, RAIL_HEIGHT, [0.2, 5.6, 0.2], STEEL); s.box("trim", 0, 0.8, RAIL_HEIGHT + 5.3, [0.14, 0.14, 5.4], STEEL);
    if (near.distance > kerb + 3) { s.box("solid", 0, 0, 0, [1.8, RAIL_HEIGHT - 2.6, 2.4], CONCRETE); s.box("solid", 0, 0, RAIL_HEIGHT - 2.7, [2, 1.3, 6.4], CONCRETE, true); }
  }
}

/** Keeps the ground under the railway and the tunnel's portals free of buildings. */
export function reserve(city: CityPlanner): void {
  const { path, plots, districts } = city, line = path.def.city?.railway;
  if (line) {
    const a = new THREE.Vector3(line[0][0], 0, line[0][1]), b = new THREE.Vector3(line[1][0], 0, line[1][1]), along = b.clone().sub(a).normalize();
    plots.push({ centre: a.clone().lerp(b, 0.5), along, across: new THREE.Vector3(-along.z, 0, along.x), w: a.distanceTo(b), d: 11 });
  }
  for (const span of districts.of("tunnel")) for (const [u, inward] of [[span.from, 1], [span.to, -1]] as const) {
    const f = path.frameAtDistance(u);
    for (const side of [-1, 1]) plots.push({ centre: f.point.clone().addScaledVector(f.right, side * (path.halfWidth + BARRIER_GAP + 11)).addScaledVector(f.tangent, inward * 5), along: f.tangent, across: f.right, w: 14, d: 21 });
  }
}
