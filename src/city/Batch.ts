import * as THREE from "three";
import type { TrackFrame } from "../track/TrackPath";
import type { Cell } from "./CityTextures";
import { REFLECTED } from "./WetRoad";

/** Geometry is batched into runs of the lap this long, so whatever is behind you is not drawn. */
export const CHUNK = 110;

/**
 * What a pile of quads is drawn with. `solid` has no texture. The `far` ones thin out more slowly
 * in the haze, for the skyline. `trim` is small stuff that is only drawn close by.
 */
export type Kind = "solid" | "trim" | "shop" | "sign" | "screen" | "facade0" | "facade1" | "facade2" | "facade3" | "farSolid" | "farFacade" | "farSign";
export type V3 = [number, number, number];

/** `glow` is light given off, from bottom to top; `wall` is how much of the light falling on it comes back. */
export interface Paint { glow?: THREE.Color; glowTop?: THREE.Color; wall?: THREE.Color }

export const lit = (hex: string, strength: number): THREE.Color => new THREE.Color(hex).multiplyScalar(strength);
export const glow = (hex: string, strength: number): Paint => ({ glow: lit(hex, strength) });
export const wall = (hex: string): Paint => ({ wall: new THREE.Color(hex) });

interface Pile {
  kind: Kind; chunk: number;
  position: number[]; uv: number[]; color: number[]; index: number[];
  /** For the light baking: which way each vertex faces, and its albedo. */
  normal: number[]; albedo: number[];
}

const BLACK = new THREE.Color(0, 0, 0), WHITE = new THREE.Color(1, 1, 1);
const LIGHT_REACH = 20, LIGHT_GAIN = 0.34;

/**
 * Collects quads per material and per stretch of road, then turns each pile into one mesh. Every
 * sign, lamp and shop window also registers itself as a light; `build` adds what those throw on
 * the walls round them into the vertex colours, so it costs nothing while driving.
 */
export class Batch {
  readonly piles = new Map<string, Pile>();
  private readonly lights = new Map<string, { at: THREE.Vector3; color: THREE.Color }[]>();
  /** Sourceless light on whatever is added next. The district sets it. */
  ambient = new THREE.Color("#33304a");

  quad(kind: Kind, chunk: number, corners: [V3, V3, V3, V3], normal: THREE.Vector3, uv: Cell, paint: Paint): void {
    const key = kind + ":" + chunk;
    let pile = this.piles.get(key);
    if (!pile) this.piles.set(key, pile = { kind, chunk, position: [], uv: [], color: [], index: [], normal: [], albedo: [] });
    const v = pile.position.length / 3, low = paint.glow ?? BLACK, high = paint.glowTop ?? low, albedo = paint.wall ?? BLACK;
    corners.forEach((corner, i) => {
      const own = i < 2 ? low : high;
      pile.position.push(...corner);
      pile.normal.push(normal.x, normal.y, normal.z);
      pile.albedo.push(albedo.r, albedo.g, albedo.b);
      // Street light wells up from below and dies out up the wall; undersides catch the most.
      const wash = Math.exp(-Math.max(0, corner[1]) / 15) * (0.55 - normal.y * 0.35) + 0.07 + Math.max(0, normal.y) * 0.05;
      const facade = kind.startsWith("facade") || kind === "farFacade";
      // Facades keep the light on the wall apart from the light in the windows; see CityMaterials.
      if (facade) pile.color.push(own.r, own.g, own.b);
      else pile.color.push(own.r + albedo.r * this.ambient.r * wash, own.g + albedo.g * this.ambient.g * wash, own.b + albedo.b * this.ambient.b * wash);
      if (facade) {
        const n = pile.albedo.length;
        pile.albedo[n - 3] = this.ambient.r * wash; pile.albedo[n - 2] = this.ambient.g * wash; pile.albedo[n - 1] = this.ambient.b * wash;
      }
    });
    pile.uv.push(uv[0], uv[1], uv[2], uv[1], uv[2], uv[3], uv[0], uv[3]);
    pile.index.push(v, v + 1, v + 2, v, v + 2, v + 3);
  }

  light(at: THREE.Vector3, color: THREE.Color): void {
    const key = Math.floor(at.x / LIGHT_REACH) + "," + Math.floor(at.z / LIGHT_REACH), cell = this.lights.get(key);
    if (cell) cell.push({ at, color }); else this.lights.set(key, [{ at, color }]);
  }

  private readonly around = new Map<number, { at: THREE.Vector3; color: THREE.Color }[]>();
  /** The lights in a cell and the eight round it, put together once: walls ask for the same ones over and over. */
  private nearby(cx: number, cz: number): { at: THREE.Vector3; color: THREE.Color }[] {
    const key = cx * 4096 + cz;
    let list = this.around.get(key);
    if (!list) {
      list = [];
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) list.push(...this.lights.get((cx + i) + "," + (cz + j)) ?? []);
      this.around.set(key, list);
    }
    return list;
  }

  /** Light arriving at a point from every registered source within reach. */
  private gather(x: number, y: number, z: number, nx: number, ny: number, nz: number, out: THREE.Color): THREE.Color {
    out.setRGB(0, 0, 0);
    for (const { at, color } of this.nearby(Math.floor(x / LIGHT_REACH), Math.floor(z / LIGHT_REACH))) {
      const dx = at.x - x, dy = at.y - y, dz = at.z - z, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > LIGHT_REACH * LIGHT_REACH) continue;
      const d = Math.sqrt(d2) + 0.01, facing = Math.max(0, (dx * nx + dy * ny + dz * nz) / d * 0.75 + 0.25);
      const power = facing * (1 - d / LIGHT_REACH) / (1 + d2 * 0.09) * LIGHT_GAIN;
      out.r += color.r * power; out.g += color.g * power; out.b += color.b * power;
    }
    return out;
  }

  get triangles(): number { let n = 0; for (const pile of this.piles.values()) n += pile.index.length / 3; return n; }

  build(materials: Record<Kind, THREE.Material>, mirrorTrim: boolean): THREE.Mesh[] {
    const meshes: THREE.Mesh[] = [], sum = new THREE.Color();
    for (const pile of this.piles.values()) {
      const geometry = new THREE.BufferGeometry(), facade = pile.kind.startsWith("facade") || pile.kind === "farFacade";
      const { position, normal, albedo, color } = pile, target = facade ? albedo : color;
      if (!pile.kind.startsWith("far")) for (let i = 0; i < position.length; i += 3) {
        if (!facade && albedo[i] + albedo[i + 1] + albedo[i + 2] === 0) continue;
        this.gather(position[i], position[i + 1], position[i + 2], normal[i], normal[i + 1], normal[i + 2], sum);
        const a = facade ? WHITE : { r: albedo[i], g: albedo[i + 1], b: albedo[i + 2] };
        target[i] += sum.r * a.r; target[i + 1] += sum.g * a.g; target[i + 2] += sum.b * a.b;
      }
      // Vertices are kept relative to the pile's own middle, so three can sort piles front to back
      // and the ones behind fail the depth test instead of being painted over.
      const box = new THREE.Box3().setFromArray(position), middle = box.getCenter(new THREE.Vector3());
      for (let i = 0; i < position.length; i += 3) { position[i] -= middle.x; position[i + 1] -= middle.y; position[i + 2] -= middle.z; }
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
      geometry.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
      if (pile.kind !== "solid" && pile.kind !== "trim" && pile.kind !== "farSolid") geometry.setAttribute("uv", new THREE.Float32BufferAttribute(pile.uv, 2));
      if (facade) geometry.setAttribute("wash", new THREE.Float32BufferAttribute(albedo, 3));
      geometry.setIndex(pile.index);
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, materials[pile.kind]);
      mesh.position.copy(middle);
      mesh.name = pile.kind + ":" + pile.chunk;
      mesh.userData.kind = pile.kind; mesh.userData.chunk = pile.chunk;
      mesh.matrixAutoUpdate = false; mesh.updateMatrix(); mesh.updateMatrixWorld();
      if (pile.kind !== "trim" || mirrorTrim) mesh.layers.enable(REFLECTED);
      meshes.push(mesh);
    }
    return meshes;
  }
}

/**
 * A spot beside the road to build from. Positions are (a, c, y): along the road, outwards from it,
 * and up. `side` is 1 or -1; from the centreline use 1, and c runs to the driver's left.
 */
export class Site {
  readonly across: THREE.Vector3;
  constructor(readonly batch: Batch, readonly chunk: number, readonly origin: THREE.Vector3, readonly along: THREE.Vector3, right: THREE.Vector3, readonly side: number) {
    this.across = right.clone().multiplyScalar(side);
  }
  static on(batch: Batch, frame: TrackFrame, side: number, chunk: number): Site {
    return new Site(batch, chunk, frame.point.clone(), frame.tangent, frame.right, side);
  }

  at(a: number, c: number, y: number): THREE.Vector3 {
    return this.origin.clone().addScaledVector(this.along, a).addScaledVector(this.across, c).setY(y);
  }

  /** An upright box centred on (a, c) and standing at y. Top and bottom only when asked for. */
  box(kind: Kind, a: number, c: number, y: number, size: V3, paint: Paint, lids = false): void {
    const [la, h, lc] = size, ring: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    // Tall lit walls are cut into storeys, or the baked light has nowhere to land.
    const rows = paint.wall && h > 9 ? Math.min(6, Math.ceil(h / 7)) : 1;
    ring.forEach(([i, j], k) => {
      const [m, n] = ring[(k + 1) % 4];
      const normal = this.along.clone().multiplyScalar((i + m) / 2).addScaledVector(this.across, (j + n) / 2);
      for (let r = 0; r < rows; r++) {
        const p = (x: number, z: number, t: number): V3 => this.at(a + x * la / 2, c + z * lc / 2, y + h * t).toArray();
        this.batch.quad(kind, this.chunk, [p(i, j, r / rows), p(m, n, r / rows), p(m, n, (r + 1) / rows), p(i, j, (r + 1) / rows)], normal, [0, 0, 1, 1], paint);
      }
    });
    if (lids) for (const up of [-1, 1]) {
      const p = (x: number, z: number): V3 => this.at(a + x * la / 2, c + z * lc / 2, y + (up > 0 ? h : 0)).toArray();
      this.batch.quad(kind, this.chunk, [p(-1, -1), p(1, -1), p(1, 1), p(-1, 1)], new THREE.Vector3(0, up, 0), [0, 0, 1, 1], paint);
    }
  }

  /**
   * An upright picture. `faces` is who can read it: people on the road beside it, drivers coming up
   * to it, or drivers going the other way. Lettering always runs to the reader's right.
   */
  panel(kind: Kind, a: number, c: number, y: number, w: number, h: number, uv: Cell, power: number | THREE.Color, faces: "road" | "ahead" | "behind"): void {
    const centre = this.at(a, c, y);
    // Seen from the driver's seat, the frame's own right-hand vector points left.
    const reading = faces === "road" ? this.along.clone().multiplyScalar(this.side)
      : this.across.clone().multiplyScalar(faces === "ahead" ? -this.side : this.side);
    const normal = faces === "road" ? this.across.clone().negate() : this.along.clone().multiplyScalar(faces === "ahead" ? -1 : 1);
    const l = centre.clone().addScaledVector(reading, -w / 2), r = centre.clone().addScaledVector(reading, w / 2);
    const color = typeof power === "number" ? new THREE.Color(power, power, power) : power;
    this.batch.quad(kind, this.chunk, [[l.x, y - h / 2, l.z], [r.x, y - h / 2, r.z], [r.x, y + h / 2, r.z], [l.x, y + h / 2, l.z]], normal, uv, { glow: color });
  }

  light(a: number, c: number, y: number, hex: string | THREE.Color, power: number): void {
    this.batch.light(this.at(a, c, y), new THREE.Color(hex).multiplyScalar(power));
  }
}
