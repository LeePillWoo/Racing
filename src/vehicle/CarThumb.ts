import type { CarModel } from "./CarCatalog";
import type { CarStyle } from "./CarMesh";

/**
 * A side-profile silhouette of each shell, drawn flat in 2D. A real 3D preview would mean a second
 * renderer and a second scene on a screen that has to appear instantly; a 60-line sketch says
 * "open-wheel" or "muscle car" just as clearly.
 */
export function drawCarThumb(canvas: HTMLCanvasElement, model: CarModel): void {
  const w = 132, h = 63;
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  const body = String(model.paint.body), accent = String(model.paint.accent);
  const ground = 50, wheelR = 9;
  const plate = (x: number, y: number, width: number, height: number, color: string, radius = 3) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, radius);
    ctx.fill();
  };
  const shells: Record<CarStyle, () => void> = {
    formula: () => {
      plate(24, 34, 84, 9, body, 4);
      plate(96, 30, 26, 6, body, 3);          // nose
      plate(112, 38, 16, 4, accent, 2);       // front wing
      plate(4, 20, 6, 18, body, 2);           // rear wing pylon
      plate(2, 17, 24, 5, accent, 2);
      ctx.fillStyle = accent;
      ctx.beginPath(); ctx.arc(66, 30, 6, 0, Math.PI * 2); ctx.fill();
    },
    gt: () => {
      plate(12, 28, 112, 16, body, 5);
      plate(40, 14, 54, 15, body, 6);
      plate(46, 17, 42, 9, "#22303d", 3);     // glasshouse
      plate(6, 12, 22, 5, accent, 2);         // rear wing
      plate(8, 17, 5, 11, body, 2);
      plate(116, 42, 14, 4, accent, 2);       // splitter
    },
    hyper: () => {
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.moveTo(14, 44); ctx.lineTo(24, 30); ctx.lineTo(74, 22);
      ctx.lineTo(112, 30); ctx.lineTo(128, 42); ctx.lineTo(128, 46); ctx.lineTo(14, 46);
      ctx.closePath(); ctx.fill();
      plate(52, 19, 40, 8, "#22303d", 4);     // canopy
      plate(4, 10, 26, 5, accent, 2);         // swan wing
      plate(10, 15, 5, 13, body, 2);
      plate(118, 44, 12, 4, accent, 2);
    },
    noctis: () => {
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.moveTo(6, 44); ctx.lineTo(5, 29); ctx.quadraticCurveTo(24, 25, 34, 26); ctx.quadraticCurveTo(52, 13, 66, 13);
      ctx.quadraticCurveTo(80, 14, 92, 26); ctx.quadraticCurveTo(114, 26, 127, 39); ctx.lineTo(126, 46); ctx.lineTo(8, 46);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#0b1018";
      ctx.beginPath(); ctx.moveTo(46, 25); ctx.quadraticCurveTo(56, 17, 66, 16.5); ctx.quadraticCurveTo(77, 17, 87, 26); ctx.closePath(); ctx.fill();
      plate(3, 15, 22, 3, "#0b1018", 1); plate(12, 17, 3, 9, "#0b1018", 1);   // wing on its necks
      plate(4, 30, 7, 3, "#ff2440", 1); plate(116, 36, 9, 2, "#f2fbff", 1);   // lamps
      plate(42, 42, 48, 1.6, accent, 1);                                       // light line
    },
    muscle: () => {
      plate(10, 26, 116, 19, body, 4);
      plate(36, 10, 56, 18, body, 5);
      plate(42, 13, 44, 11, "#22303d", 3);
      plate(96, 14, 20, 12, "#2c3038", 2);    // blower
      plate(100, 9, 12, 6, accent, 2);
      plate(6, 20, 26, 5, accent, 2);         // duckbill
    },
  };
  shells[model.style]();
  ctx.fillStyle = "#15202c";
  for (const x of [34, 100]) { ctx.beginPath(); ctx.arc(x, ground, wheelR, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = accent;
  for (const x of [34, 100]) { ctx.beginPath(); ctx.arc(x, ground, wheelR * 0.42, 0, Math.PI * 2); ctx.fill(); }
}
