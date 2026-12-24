import * as THREE from "three";
import type { Quality } from "../core/Quality";
import type { DistrictKind } from "../track/TrackCatalog";
import { TrackPath } from "../track/TrackPath";

/** How one stretch of the lap is lit. What stands along it is in Streets.ts and Structures.ts. */
export interface DistrictLook {
  /** Colours spilling onto the road, drifting from one to the other as you go. */
  spill: [string, string];
  /** How strong the pools under the street lamps are; 0 also means there are no lamps to stand under. */
  lamps: number;
  /** Tubes, soffits and barrier lights. */
  neon: string[];
  /** Broken light line along the crash barrier. */
  barrier: string;
  /** Light with no particular source, on walls near the ground. */
  ambient: string;
}

export const LOOKS: Record<DistrictKind, DistrictLook> = {
  // Crowded and warm: every colour at once.
  market: { spill: ["#f0559f", "#ff9a3c"], lamps: 1, neon: ["#ff2d95", "#ff8a2b", "#19e3ff", "#ffcf3a", "#2bffb4"], barrier: "#ff2d95", ambient: "#5a3350" },
  // Cold white, cyan and violet, from very large screens.
  downtown: { spill: ["#3fa9ff", "#a05cff"], lamps: 0.8, neon: ["#19c8ff", "#d6ecff", "#7a6bff", "#ff3fb0"], barrier: "#19c8ff", ambient: "#2c3f6e" },
  tunnel: { spill: ["#ffb264", "#7fe6ff"], lamps: 0, neon: ["#ffb45a", "#43e0ff", "#ff3f9c"], barrier: "#ffd08a", ambient: "#3a3036" },
  // Sodium light under a road deck.
  viaduct: { spill: ["#ff8b2e", "#c8501e"], lamps: 0.35, neon: ["#ff8a2b", "#ff4b3e", "#ffd23a"], barrier: "#ff8a2b", ambient: "#5a3518" },
  // Dark and open: the light is across the water.
  harbour: { spill: ["#1f6fb0", "#2bd8c8"], lamps: 0.75, neon: ["#2bffd0", "#19c8ff", "#f2f7ff"], barrier: "#2bffd0", ambient: "#1b3350" },
};

export interface Span { kind: DistrictKind; from: number; to: number }

/** Which district any point of the lap is in. */
export class Districts {
  readonly spans: Span[];

  constructor(private readonly path: TrackPath) {
    const plan = path.def.city?.districts ?? [{ from: 0, kind: "market" as const }], length = path.totalLength;
    this.spans = plan.map((d, i) => ({ kind: d.kind, from: d.from * length, to: (plan[i + 1]?.from ?? 1) * length }));
  }

  private wrap(u: number): number { const l = this.path.totalLength; return ((u % l) + l) % l; }
  span(u: number): Span { const at = this.wrap(u); return this.spans.find(s => at < s.to) ?? this.spans[this.spans.length - 1]; }
  kind(u: number): DistrictKind { return this.span(u).kind; }
  of(kind: DistrictKind): Span[] { return this.spans.filter(s => s.kind === kind); }

  /** One texel per few metres of lap: rgb is the light spilling onto the road, a the street lamps. */
  lightMap(): THREE.DataTexture {
    const size = 512, data = new Uint8Array(size * 4), color = new THREE.Color(), other = new THREE.Color();
    for (let i = 0; i < size; i++) {
      const u = (i + 0.5) / size * this.path.totalLength, sum = [0, 0, 0, 0];
      // Averaged over a car length or three, so one district's light runs into the next.
      for (let k = -4; k <= 4; k++) {
        const at = u + k * 3, look = LOOKS[this.kind(at)], drift = 0.5 + 0.5 * Math.sin(at * 0.055 + Math.sin(at * 0.021) * 2);
        color.set(look.spill[0]).lerp(other.set(look.spill[1]), drift);
        [color.r, color.g, color.b, look.lamps].forEach((v, c) => { sum[c] += v / 9; });
      }
      sum.forEach((v, c) => { data[i * 4 + c] = Math.round(v * 255); });
    }
    const texture = new THREE.DataTexture(data, size, 1);
    texture.wrapS = THREE.RepeatWrapping;
    texture.magFilter = texture.minFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
  }
}

/** What the city spends on each picture setting. The streets are built the same; this is what gets drawn. */
export interface CityDetail {
  /** Metres within which balconies, air conditioners, cables and people are drawn. */
  range: number;
  /** Whether those small things show in the wet road too. */
  mirrored: boolean;
  /** Metres within which buildings show in the wet road. Beyond it the haze has most of them anyway. */
  mirrorRange: number;
  /** Windows with rooms behind them rather than on the surface. */
  interiors: boolean;
  /** A reflection probe for each district, rather than one for the lap. */
  probes: boolean;
  /** Lights of air traffic and searchlights over the roofs. */
  skyTraffic: boolean;
}

// ponytail: read off existing columns of the Quality table because that file belongs to someone else
// right now. These six belong in src/core/Quality.ts as columns of their own.
export function cityDetail(quality: Quality): CityDetail {
  if (quality.detailedRivals) return { range: 300, mirrored: true, mirrorRange: 340, interiors: true, probes: true, skyTraffic: true };
  if (quality.post) return { range: 150, mirrored: false, mirrorRange: 210, interiors: false, probes: true, skyTraffic: true };
  return { range: 85, mirrored: false, mirrorRange: 150, interiors: false, probes: false, skyTraffic: false };
}
