import type { CarModel } from "./CarCatalog";
import type { CarStyle } from "./CarMesh";

type Points = [forward: number, height: number][];
interface Sketch {
  /** Upper outline from tail to nose, in the model's own metres; the underside is closed for it. */
  body: Points;
  /** Side windows and screen in one dark shape. */
  glass: Points;
  /** Bottom edge of the body, higher on an off-roader. */
  sill?: number;
  tyre?: number;
  /** Everything else that tells the car apart. */
  details: [color: "accent" | "dark" | "lamp" | "light" | "metal" | "body", points: Points][];
}

const box = (rear: number, front: number, low: number, high: number): Points => [[rear, low], [rear, high], [front, high], [front, low]];

const SKETCHES: Record<CarStyle, Sketch> = {
  nalgae: {
    body: [[-2.1, -0.55], [-2.05, -0.1], [-1.45, 0.24], [-0.4, 0.42], [-0.3, 0.12], [0.3, 0.04], [0.9, -0.03], [1.6, -0.2], [2.34, -0.5]],
    glass: [], tyre: 0.46,
    details: [["accent", [[-0.32, 0.06], [-0.3, 0.26], [-0.12, 0.31], [0, 0.22], [0, 0.06]]], ["accent", box(-2.5, -2.0, 0.14, 0.5)], ["accent", [[2.1, -0.9], [2.1, -0.66], [2.4, -0.68], [2.72, -0.82], [2.72, -0.9]]],
      ["dark", box(-1.8, 0.8, -0.92, -0.86)], ["lamp", box(-2.55, -2.48, 0.16, 0.46)]],
  },
  thorne: {
    body: [[-2.62, 0.16], [-2.1, 0.2], [-1.6, 0.35], [-1, 0.47], [-0.5, 0.51], [-0.1, 0.49], [0.3, 0.33], [0.72, 0.1], [1.55, 0.12], [2.5, 0.05], [2.56, -0.02]],
    glass: [[-1.25, 0.14], [-1.02, 0.38], [-0.5, 0.43], [-0.05, 0.4], [0.5, 0.12]],
    details: [["dark", [[0.95, 0.1], [1.05, 0.18], [1.65, 0.2], [1.65, 0.1]]], ["body", [[-2.72, 0.32], [-2.72, 0.26], [-2.2, 0.17], [-2.2, 0.21]]], ["metal", box(2.2, 2.62, -0.47, -0.39)], ["metal", box(-2.68, -2.2, -0.34, -0.25)],
      ["lamp", box(-2.64, -2.54, -0.14, 0.04)], ["light", box(2.48, 2.6, -0.28, -0.12)]],
  },
  kkoma: {
    body: [[-2.12, 0.18], [-1.95, 0.41], [-1.82, 0.6], [-1.4, 0.67], [-0.5, 0.7], [0.05, 0.67], [0.45, 0.53], [1.12, 0.2], [1.6, 0.14], [2.1, 0.02], [2.32, -0.1]],
    glass: [[-1.5, 0.2], [-1.34, 0.53], [-0.5, 0.58], [0.12, 0.53], [0.85, 0.2]],
    details: [["accent", [[-2.2, 0.72], [-2.2, 0.64], [-1.6, 0.62], [-1.6, 0.69]]], ["accent", box(-0.9, 0.95, -0.68, -0.58)], ["lamp", box(-2.16, -1.98, -0.2, 0.08)], ["light", box(2.22, 2.4, -0.4, -0.13)]],
  },
  naru: {
    body: [[-2.5, 0.09], [-1.84, 0.13], [-1.45, 0.26], [-1, 0.4], [-0.55, 0.46], [-0.15, 0.45], [0.25, 0.36], [1.02, 0.07], [1.5, 0.03], [2, -0.05], [2.3, -0.15], [2.52, -0.26]],
    glass: [[-1.35, 0.12], [-1, 0.33], [-0.55, 0.38], [-0.12, 0.37], [0.7, 0.04]],
    details: [["body", [[1.78, -0.05], [2.1, 0.09], [2.18, 0.08], [2.18, -0.12]]], ["light", box(2.14, 2.22, -0.06, 0.06)], ["body", [[-2.45, 0.44], [-2.4, 0.05], [-2.1, 0.05], [-2.2, 0.36], [-2.05, 0.41]]],
      ["accent", [[-0.9, -0.62], [-0.9, -0.38], [1, -0.55], [1, -0.65]]], ["lamp", box(-2.54, -2.44, -0.2, -0.02)]],
  },
  cassian: {
    body: [[-2.78, 0.2], [-2.28, 0.23], [-1.9, 0.35], [-1.45, 0.49], [-0.9, 0.58], [-0.35, 0.59], [0.1, 0.55], [0.5, 0.38], [1, 0.18], [1.55, 0.17], [2.2, 0.12], [2.66, 0]],
    glass: [[-1.7, 0.24], [-1.4, 0.41], [-0.9, 0.49], [-0.35, 0.5], [0.08, 0.46], [0.78, 0.18]],
    details: [["body", box(-0.5, -0.4, 0.15, 0.52)], ["body", box(-1.26, -1.17, 0.15, 0.44)], ["accent", box(-2.05, 2.05, -0.01, 0.02)], ["metal", box(-0.85, 0.95, -0.72, -0.68)],
      ["lamp", box(-2.82, -2.45, 0.02, 0.07)], ["light", box(2.4, 2.7, -0.13, -0.07)], ["metal", box(2.58, 2.7, -0.5, -0.18)]],
  },
  harbor: {
    body: [[-2.66, 0.18], [-2.44, 0.41], [-2.24, 0.58], [-1.7, 0.64], [-0.6, 0.66], [0, 0.63], [0.42, 0.5], [1.06, 0.19], [1.55, 0.17], [2.2, 0.12], [2.54, 0]],
    glass: [[-2.36, 0.2], [-2.15, 0.48], [-0.6, 0.54], [0.05, 0.5], [0.8, 0.2]],
    details: [["body", box(-0.46, -0.36, 0.15, 0.54)], ["body", box(-1.33, -1.22, 0.15, 0.54)], ["metal", [[-2.1, 0.63], [-1.98, 0.73], [-0.1, 0.75], [0.04, 0.66], [-0.12, 0.72], [-1.96, 0.7]]],
      ["accent", [[-0.9, -0.58], [-0.9, -0.28], [1, -0.43], [1, -0.58]]], ["dark", box(-2.72, -2.2, -0.48, -0.32)], ["dark", box(2.1, 2.62, -0.52, -0.38)], ["light", box(2.5, 2.68, -0.44, -0.22)], ["lamp", box(-2.7, -2.48, -0.18, 0.12)]],
  },
  dolmen: {
    body: [[-2.16, 0.31], [-2.08, 0.74], [-1.99, 1], [-1.7, 1.03], [0.05, 1.03], [0.3, 0.97], [0.8, 0.33], [1.8, 0.33], [2.26, 0.26]],
    glass: [[-1.94, 0.4], [-1.9, 0.86], [0.1, 0.86], [0.55, 0.4]], sill: -0.54, tyre: 0.46,
    details: [["body", box(-0.54, -0.42, 0.38, 0.88)], ["body", box(-1.36, -1.24, 0.38, 0.88)], ["dark", box(-1.95, 0.1, 1.12, 1.17)], ["dark", box(-1.65, -0.55, 1.15, 1.32)], ["accent", box(-1.42, -1.34, 1.15, 1.33)], ["accent", box(-0.84, -0.76, 1.15, 1.33)],
      ["dark", box(-2.42, -2.18, -0.18, 0.6)], ["dark", box(-2.32, -2, -0.46, -0.26)], ["dark", box(2.1, 2.46, -0.46, -0.24)], ["metal", box(2.4, 2.46, -0.3, 0.13)], ["light", box(2.2, 2.32, -0.08, 0.12)], ["lamp", box(-2.2, -2.12, -0.16, 0.14)]],
  },
  facet: {
    body: [[-2.38, 0.18], [-2.1, 0.21], [-0.9, 0.52], [0.3, 0.48], [1.7, 0.12], [2.4, -0.17]],
    glass: [[-1.55, 0.18], [-0.92, 0.42], [0.3, 0.4], [1.2, 0.12]],
    details: [["body", box(-0.4, -0.24, 0.1, 0.44)], ["dark", [[-2.46, 0.3], [-2.46, 0.25], [-2, 0.18], [-2, 0.22]]], ["accent", [[-0.72, -0.12], [-0.62, -0.26], [0.1, -0.2], [0.1, -0.17]]], ["accent", box(-0.85, 0.95, -0.35, -0.32)],
      ["lamp", box(-2.42, -2.2, -0.02, 0.06)], ["light", box(2.12, 2.42, -0.36, -0.3)]],
  },
  noctis: {
    body: [[-2.4, 0.12], [-1.98, 0.17], [-1.3, 0.31], [-0.8, 0.41], [-0.35, 0.45], [0.05, 0.42], [0.5, 0.28], [1.18, 0.04], [1.45, 0.04], [1.85, -0.06], [2.2, -0.22], [2.46, -0.4]],
    glass: [[-0.95, 0.16], [-0.68, 0.32], [-0.35, 0.36], [0.1, 0.32], [0.75, 0.06]],
    details: [["dark", box(-2.4, -1.9, 0.42, 0.47)], ["dark", box(-2, -1.9, 0.1, 0.45)], ["lamp", box(-2.44, -2.2, -0.05, 0.02)], ["light", box(2.25, 2.48, -0.46, -0.41)], ["accent", box(-0.92, 0.95, -0.91, -0.87)]],
  },
};

/** Fixed colours of a sketch; the rest come from the car's paint. */
const COLORS = { dark: "#0b1018", lamp: "#ff2440", light: "#f2fbff", metal: "#9aa6b3" };

/**
 * A side view of each shell, drawn flat in 2D from the measurements of the model itself. A real 3D
 * preview would mean a second renderer on a screen that has to appear instantly.
 */
export function drawCarThumb(canvas: HTMLCanvasElement, model: CarModel): void {
  canvas.width = 132; canvas.height = 63;
  const ctx = canvas.getContext("2d")!;
  const { body, glass, details, sill = -0.86, tyre = 0.44 } = SKETCHES[model.style];
  const colors: Record<string, string> = { ...COLORS, body: String(model.paint.body), accent: String(model.paint.accent) };
  const scale = 22, x = (forward: number) => 65.9 + forward * scale, y = (height: number) => 38.7 - height * scale;
  const fill = (color: string, points: Points): void => {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const [forward, height] of points) ctx.lineTo(x(forward), y(height));
    ctx.closePath(); ctx.fill();
  };
  const disc = (color: string, forward: number, radius: number): void => {
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(x(forward), y(-0.56), radius * scale, 0, Math.PI * 2); ctx.fill();
  };
  fill(colors.body, [[body[0][0] + 0.12, sill], ...body, [body[body.length - 1][0] - 0.1, sill]]);
  if (glass.length > 0) fill(COLORS.dark, glass);
  for (const [color, points] of details) fill(colors[color], points);
  for (const axle of [1.55, -1.45]) {
    if (model.style !== "nalgae") disc(COLORS.dark, axle, tyre + 0.07);
    disc("#15202c", axle, tyre);
    disc(COLORS.metal, axle, tyre * 0.62);
    disc(colors.accent, axle, tyre * 0.22);
  }
}
