/**
 * The three picture settings. Everything that trades looks for frame rate reads from here, so a
 * new effect gets a row in this table rather than a check of its own somewhere in the renderer.
 * Measured frame rates for each are in docs/PERFORMANCE.md.
 */
export type QualityId = "low" | "medium" | "high";

export interface Quality {
  id: QualityId;
  label: string;
  /** Rendered pixels per CSS pixel, before the browser stretches the picture to the window. */
  renderScale: number;
  /** Post chain: bloom, heat haze and speed blur. */
  post: boolean;
  /** Samples per pixel along edges. With 0 the last pass softens the finished picture instead, at a tenth of the cost. */
  samples: number;
  /** Bloom resolution as a share of the rendered picture. */
  bloomScale: number;
  /** Mirror image of the street for the wet road, as a share of the rendered picture. */
  reflectionScale: number;
  /** Whether whole cars show in the road, or only their lamps and light lines. */
  reflectCars: boolean;
  /** Reflection samples per road pixel, 1 or more; they draw the long vertical smears. */
  streakTaps: number;
  ripples: boolean;
  raindrops: number;
  /** Share of the water a wheel throws up that is actually drawn. */
  spray: number;
  /** Real-time sun shadows on the daylight circuits. The city has none to cast. */
  shadows: boolean;
  /** Opponents use the full car model rather than the light one. */
  detailedRivals: boolean;
  /** What the city spends. The streets are built the same on every setting; this is what gets drawn. */
  city: CityDetail;
}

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

export const QUALITIES: Record<QualityId, Quality> = {
  low: {
    id: "low", label: "낮음", renderScale: 0.6, post: false, samples: 0, bloomScale: 0, reflectionScale: 0.4,
    reflectCars: false, streakTaps: 2, ripples: false, raindrops: 700, spray: 0.4, shadows: false, detailedRivals: false,
    city: { range: 85, mirrored: false, mirrorRange: 150, interiors: false, probes: false, skyTraffic: false },
  },
  medium: {
    id: "medium", label: "보통", renderScale: 0.7, post: true, samples: 0, bloomScale: 0.25, reflectionScale: 0.45,
    reflectCars: true, streakTaps: 3, ripples: false, raindrops: 1600, spray: 0.7, shadows: true, detailedRivals: false,
    city: { range: 150, mirrored: false, mirrorRange: 210, interiors: false, probes: true, skyTraffic: true },
  },
  high: {
    id: "high", label: "높음", renderScale: 1, post: true, samples: 4, bloomScale: 0.5, reflectionScale: 0.5,
    reflectCars: true, streakTaps: 5, ripples: true, raindrops: 3600, spray: 1, shadows: true, detailedRivals: true,
    city: { range: 300, mirrored: true, mirrorRange: 340, interiors: true, probes: true, skyTraffic: true },
  },
};

const STORAGE_KEY = "apex.quality";

export function loadQuality(): Quality {
  try {
    const saved = localStorage.getItem(STORAGE_KEY) as QualityId | null;
    if (saved && QUALITIES[saved]) return QUALITIES[saved];
  } catch { /* Storage can be blocked; the default is fine. */ }
  return QUALITIES.medium;
}

export function saveQuality(id: QualityId): void {
  try { localStorage.setItem(STORAGE_KEY, id); } catch { /* Not remembered, still applied. */ }
}
