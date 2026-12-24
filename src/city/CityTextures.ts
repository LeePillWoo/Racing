import * as THREE from "three";

/** Everything here is drawn in code at load: no image files, no third-party art, no real brands. */

export function seeded(seed: number): () => number {
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return (seed >>> 0) / 4294967296; };
}

function canvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const element = document.createElement("canvas");
  element.width = width; element.height = height;
  return [element, element.getContext("2d")!];
}

function finish(element: HTMLCanvasElement, repeat: boolean): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(element);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

/** One facade tile is this many bays wide and floors tall, and covers this many metres. */
export const FACADE = { bays: 16, floors: 16, width: 50, height: 54 };
export const FACADE_STYLES = 3;

/** Lit windows on dark wall. Style 0: flats, 1: office bands, 2: tall glass with vertical fins. */
export function createFacadeTexture(style: number): THREE.CanvasTexture {
  const size = 1024, cell = size / FACADE.bays;
  const [element, ctx] = canvas(size, size);
  const rand = seeded(100 + style * 17);
  ctx.fillStyle = ["#0d0f1a", "#0a0e18", "#080c17"][style];
  ctx.fillRect(0, 0, size, size);
  const warm = ["#ffd9a0", "#ffc27a", "#fff0d0", "#ffb066"], cool = ["#a8dcff", "#7cc4ff", "#d8f1ff", "#8fe8ea"];
  for (let floor = 0; floor < FACADE.floors; floor++) {
    // Offices light up by the floor, homes one window at a time.
    const floorLit = style === 1 ? (rand() < 0.42 ? 0.88 : 0.1) : style === 2 ? 0.34 : 0.4;
    const floorCool = rand() < 0.6;
    for (let bay = 0; bay < FACADE.bays; bay++) {
      const x = bay * cell, y = floor * cell;
      const [w, h] = style === 0 ? [cell * 0.52, cell * 0.5] : style === 1 ? [cell * 0.92, cell * 0.52] : [cell * 0.72, cell * 0.86];
      const wx = x + (cell - w) / 2, wy = y + (cell - h) / 2;
      ctx.fillStyle = "#121a2b";
      ctx.fillRect(wx, wy, w, h);
      if (rand() < floorLit) {
        const palette = style === 0 ? (rand() < 0.75 ? warm : cool) : floorCool ? cool : warm;
        ctx.globalAlpha = 0.35 + rand() * 0.65;
        ctx.fillStyle = palette[Math.floor(rand() * palette.length)];
        ctx.fillRect(wx, wy, w, h);
        ctx.globalAlpha = 0.55;
        ctx.fillStyle = "#0a0c14";
        // Blinds, furniture, someone standing there: anything that stops it being a blank tile.
        if (rand() < 0.45) ctx.fillRect(wx, wy, w, h * (0.15 + rand() * 0.45));
        if (rand() < 0.5) ctx.fillRect(wx + w * rand() * 0.7, wy + h * 0.55, w * 0.22, h * 0.45);
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = "#090b13";
      if (style === 0) { ctx.fillRect(wx + w / 2 - 1.5, wy, 3, h); ctx.fillStyle = "#1b2134"; ctx.fillRect(x + 6, wy + h + 3, cell - 12, 5); }
      if (style === 2) { ctx.fillStyle = "#1a2338"; ctx.fillRect(x, y, 4, cell); }
    }
    if (style === 1) { ctx.fillStyle = "#1a2236"; ctx.fillRect(0, floor * cell, size, 5); }
  }
  return finish(element, true);
}

export const SHOP = { rows: 4, width: 32, height: 4.6 };

/** Street-level fronts. Each row is one 32 m run of shops that repeats sideways. */
export function createShopTexture(): THREE.CanvasTexture {
  const [element, ctx] = canvas(2048, 1024);
  const rand = seeded(7), rowHeight = 1024 / SHOP.rows;
  const lights = ["#ffcf8a", "#ff9ad5", "#9be9ff", "#fff1d6", "#ffb35c", "#b6a4ff", "#8dffd9"];
  for (let row = 0; row < SHOP.rows; row++) {
    const top = row * rowHeight;
    ctx.fillStyle = "#0b0d16"; ctx.fillRect(0, top, 2048, rowHeight);
    for (let x = 0; x < 2048;) {
      const width = Math.min(2048 - x, 170 + Math.floor(rand() * 200)), light = lights[Math.floor(rand() * lights.length)];
      if (rand() < 0.16) {
        // Shuttered for the night.
        for (let y = 60; y < rowHeight - 8; y += 9) { ctx.fillStyle = y % 18 ? "#171b2a" : "#0f1220"; ctx.fillRect(x + 10, top + y, width - 20, 7); }
        x += width; continue;
      }
      const glow = ctx.createLinearGradient(0, top + 60, 0, top + rowHeight);
      glow.addColorStop(0, light); glow.addColorStop(1, "#3a2440");
      ctx.fillStyle = glow; ctx.fillRect(x + 9, top + 62, width - 18, rowHeight - 74);
      // Shelves, goods and customers in silhouette.
      ctx.fillStyle = "#120d1ccc";
      for (let y = top + 105; y < top + rowHeight - 30; y += 36) {
        ctx.fillRect(x + 14, y, width - 28, 4);
        for (let i = x + 18; i < x + width - 24; i += 9 + rand() * 12) ctx.fillRect(i, y - 6 - rand() * 18, 5 + rand() * 7, 24);
      }
      for (let i = 0; i < width / 110; i++) {
        const px = x + 30 + rand() * (width - 60);
        ctx.fillStyle = "#07060d";
        ctx.beginPath(); ctx.arc(px, top + 128, 11, 0, 7); ctx.fill();
        ctx.fillRect(px - 15, top + 138, 30, rowHeight - 146);
      }
      ctx.fillStyle = "#0a0b13";
      for (let i = x + 9; i < x + width; i += width / 3) ctx.fillRect(i - 2, top + 60, 5, rowHeight - 60);
      // Sign box over the door.
      ctx.fillStyle = light; ctx.fillRect(x + 6, top + 8, width - 12, 40);
      ctx.fillStyle = "#1a0f22"; ctx.font = "900 30px 'Malgun Gothic',sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      const names = ["심야식당", "분식", "노래방", "24시 편의점", "야시장", "커피", "만화방", "전자상가", "약국", "세탁소", "국수", "타이어"];
      ctx.fillText(names[Math.floor(rand() * names.length)], x + width / 2, top + 29, width - 30);
      x += width;
    }
  }
  const texture = finish(element, true);
  texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}

/** A sign's place in the atlas, as [u0, v0, u1, v1]. */
export type Cell = [number, number, number, number];
export interface SignAtlas { texture: THREE.CanvasTexture; blades: Cell[]; boards: Cell[]; screens: Cell[] }

/** Neon tubing: a wide coloured halo, a tighter one, then the near-white tube itself. */
function neonText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color: string, maxWidth: number): void {
  ctx.font = `900 ${size}px 'Malgun Gothic','Segoe UI',sans-serif`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.shadowColor = color; ctx.fillStyle = color;
  for (const blur of [size * 0.5, size * 0.2]) { ctx.shadowBlur = blur; ctx.fillText(text, x, y, maxWidth); }
  ctx.shadowBlur = 0; ctx.globalAlpha = 0.72; ctx.fillStyle = "#ffffff"; ctx.fillText(text, x, y, maxWidth); ctx.globalAlpha = 1;
}

export function createSignAtlas(): SignAtlas {
  const size = 2048;
  const [element, ctx] = canvas(size, size);
  const rand = seeded(31);
  ctx.fillStyle = "#05060c"; ctx.fillRect(0, 0, size, size);
  const cell = (x: number, y: number, w: number, h: number): Cell => [x / size, 1 - (y + h) / size, (x + w) / size, 1 - y / size];
  const neon = ["#ff2d95", "#19e3ff", "#ffb020", "#8b5cff", "#2bffb4", "#ff4b3e"];

  // Blade signs, 128 x 512, hung out from the wall so they face the traffic.
  const blades = ["심야식당", "노래방", "네온약국", "전자상가", "만화방", "라멘24", "호텔88", "당구장", "분식천국", "신시장", "야간정비", "커피", "국밥", "오락실", "사우나", "열쇠"].map((text, i) => {
    const x = (i % 16) * 128, y = 0, color = neon[i % neon.length];
    const solid = i % 3 === 1;
    ctx.fillStyle = solid ? color : "#0c0a18"; ctx.fillRect(x + 6, y + 6, 116, 500);
    ctx.strokeStyle = solid ? "#ffffff" : color; ctx.lineWidth = 6; ctx.shadowColor = color; ctx.shadowBlur = 18; ctx.strokeRect(x + 13, y + 13, 102, 486); ctx.shadowBlur = 0;
    const letters = [...text], step = 460 / letters.length;
    letters.forEach((letter, k) => {
      const cy = y + 26 + step * (k + 0.5), glyph = Math.min(86, step * 0.86);
      if (solid) { ctx.fillStyle = "#120a1e"; ctx.font = `900 ${glyph}px 'Malgun Gothic',sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(letter, x + 64, cy, 92); }
      else neonText(ctx, letter, x + 64, cy, glyph, color, 92);
    });
    return cell(x + 2, y + 2, 124, 508);
  });

  // Boards, 512 x 128.
  const boards = ["밤의 도심", "야간 경주 구역", "비 오는 거리", "네온 시티", "빗길 감속", "3번가 시장", "라디오 심야방송", "남쪽 순환로", "지하상가 입구", "옥상 정원", "수리 · 세차", "출발"].map((text, i) => {
    const x = (i % 4) * 512, y = 512 + Math.floor(i / 4) * 128, color = neon[(i * 5 + 1) % neon.length];
    ctx.fillStyle = "#0a0916"; ctx.fillRect(x + 4, y + 4, 504, 120);
    ctx.strokeStyle = color; ctx.lineWidth = 5; ctx.shadowColor = color; ctx.shadowBlur = 16; ctx.strokeRect(x + 12, y + 12, 488, 104); ctx.shadowBlur = 0;
    neonText(ctx, text, x + 256, y + 66, 66, color, 450);
    return cell(x + 2, y + 2, 508, 124);
  });

  // LED screens, 512 x 320: abstract moving-picture stills.
  const screens = Array.from({ length: 8 }, (_, i) => {
    const x = (i % 4) * 512, y = 896 + Math.floor(i / 4) * 320, a = neon[i % 6], b = neon[(i + 2) % 6];
    ctx.save(); ctx.beginPath(); ctx.rect(x + 4, y + 4, 504, 312); ctx.clip();
    const wash = ctx.createLinearGradient(x, y, x + 512, y + 320); wash.addColorStop(0, a); wash.addColorStop(1, "#130726");
    ctx.fillStyle = wash; ctx.fillRect(x, y, 512, 320);
    if (i % 4 === 0) {
      // Sun over a sea of bars.
      ctx.fillStyle = "#ffe9b0"; ctx.beginPath(); ctx.arc(x + 256, y + 150, 92, 0, 7); ctx.fill();
      for (let k = 0; k < 9; k++) { ctx.fillStyle = "#1a0933"; ctx.fillRect(x, y + 128 + k * 22, 512, 4 + k * 1.6); }
    } else if (i % 4 === 1) {
      // Koi.
      for (const [fx, fy, turn, tone] of [[180, 120, 0.5, "#fff4ea"], [340, 205, -2.4, b]] as const) {
        ctx.save(); ctx.translate(x + fx, y + fy); ctx.rotate(turn); ctx.fillStyle = tone;
        ctx.beginPath(); ctx.ellipse(0, 0, 96, 30, 0, 0, 7); ctx.fill();
        ctx.beginPath(); ctx.moveTo(-80, 0); ctx.quadraticCurveTo(-140, -50, -165, -36); ctx.quadraticCurveTo(-128, 0, -165, 40); ctx.quadraticCurveTo(-130, 40, -80, 0); ctx.fill();
        ctx.fillStyle = "#ff5a36"; ctx.beginPath(); ctx.ellipse(20, -8, 32, 16, 0.3, 0, 7); ctx.fill(); ctx.restore();
      }
    } else if (i % 4 === 2) {
      for (let k = 0; k < 13; k++) { ctx.fillStyle = k % 2 ? "#ffffffcc" : b; const h = 40 + rand() * 210; ctx.fillRect(x + 22 + k * 37, y + 290 - h, 24, h); }
    } else {
      ctx.lineWidth = 15;
      for (let k = 7; k > 0; k--) { ctx.strokeStyle = k % 2 ? "#fff6" : b; ctx.beginPath(); ctx.arc(x + 256, y + 160, k * 32, 0, 7); ctx.stroke(); }
    }
    // Pixel grid, so up close it reads as a wall of diodes.
    ctx.fillStyle = "#0000002e";
    for (let k = 0; k < 512; k += 4) ctx.fillRect(x + k, y, 1, 320);
    for (let k = 0; k < 320; k += 4) ctx.fillRect(x, y + k, 512, 1);
    ctx.restore();
    return cell(x + 5, y + 5, 502, 310);
  });
  return { texture: finish(element, false), blades, boards, screens };
}

/**
 * Tiling noise for the wet road. R, G: slope of the asphalt grain; B: slow blotches that become
 * puddles; A: the grain itself.
 */
export function createWetNoise(size = 256): THREE.DataTexture {
  const field = (cells: number, seed: number): Float32Array => {
    const rand = seeded(seed), grid = Float32Array.from({ length: cells * cells }, () => rand()), out = new Float32Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const gx = x / size * cells, gy = y / size * cells, ix = Math.floor(gx), iy = Math.floor(gy);
      const fx = gx - ix, fy = gy - iy, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      const at = (i: number, j: number): number => grid[(j % cells) * cells + (i % cells)];
      out[y * size + x] = (at(ix, iy) * (1 - sx) + at(ix + 1, iy) * sx) * (1 - sy) + (at(ix, iy + 1) * (1 - sx) + at(ix + 1, iy + 1) * sx) * sy;
    }
    return out;
  };
  const fine = field(128, 3), mid = field(48, 5), blotch = field(7, 11), blotch2 = field(17, 13);
  const grain = fine.map((v, i) => v * 0.6 + mid[i] * 0.4), data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, right = y * size + (x + 1) % size, down = ((y + 1) % size) * size + x;
    data[i * 4] = 128 + (grain[right] - grain[i]) * 190;
    data[i * 4 + 1] = 128 + (grain[down] - grain[i]) * 190;
    data[i * 4 + 2] = (blotch[i] * 0.65 + blotch2[i] * 0.35) * 255;
    data[i * 4 + 3] = grain[i] * 255;
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter; texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true; texture.anisotropy = 4; texture.needsUpdate = true;
  return texture;
}
