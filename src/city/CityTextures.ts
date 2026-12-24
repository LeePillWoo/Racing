import * as THREE from "three";

/** Everything here is drawn in code at load: no image files, no third-party art, no real brands. */

export function seeded(seed: number): () => number {
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return (seed >>> 0) / 4294967296; };
}

function canvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const element = document.createElement("canvas");
  element.width = width; element.height = height;
  // Kept in main memory. A canvas this size otherwise lives on the graphics card, and one short of
  // memory may drop it before it has been read back: a whole atlas then comes out black.
  return [element, element.getContext("2d", { willReadFrequently: true })!];
}

function finish(element: HTMLCanvasElement): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(element);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  // The graphics card has its own copy once this has been drawn with; sixteen megabytes of canvas need not stay.
  texture.onUpdate = () => { element.width = element.height = 1; };
  return texture;
}

/** One facade tile is this many bays wide and floors tall. */
export const FACADE = { bays: 16, floors: 32 };
/**
 * Metres per bay and per floor. 0: flats over shops, 1: office floors with ribbon windows,
 * 2: curtain wall, 3: very large buildings a long way off, six windows to a cell.
 */
export const FACADE_CELLS = [{ bay: 2.4, floor: 3 }, { bay: 3, floor: 3.7 }, { bay: 2.9, floor: 3.9 }, { bay: 4.6, floor: 6.6 }];

/**
 * Two drawings laid over each other: what shines (rgb), and how much light the bare wall sends
 * back (alpha). The wall part is what neon from the street shows up on. Windows have none, which
 * is also how the shader tells glass from wall.
 */
export function createFacadeTexture(style: number): THREE.DataTexture {
  const cell = 64, width = FACADE.bays * cell, height = FACADE.floors * cell;
  const [shineCanvas, shine] = canvas(width, height), [wallCanvas, wall] = canvas(width, height);
  const rand = seeded(100 + style * 17), pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)];
  const grey = (v: number): string => "rgb(" + [v, v, v].join() + ")";
  shine.fillStyle = "#000"; shine.fillRect(0, 0, width, height);
  wall.fillStyle = grey([120, 82, 64, 70][style]); wall.fillRect(0, 0, width, height);
  // Rain stains and patched render, so a lit wall is not a flat card.
  for (let i = 0; i < 260; i++) {
    wall.globalAlpha = 0.10 + rand() * 0.14; wall.fillStyle = grey(rand() < 0.65 ? 25 : 190);
    wall.fillRect(rand() * width, rand() * height, 3 + rand() * 40, 20 + rand() * 170);
  }
  wall.globalAlpha = 1;
  const warm = ["#ffd9a0", "#ffc27a", "#ffe9c8", "#ff9f56"], cool = ["#a8dcff", "#cfeaff", "#8fd0ff", "#b9f2ee"], odd = ["#ff6fb8", "#8b7bff", "#54ffd0"];

  /** One pane: brightest under the ceiling, with whatever is in the room cutting into it. */
  const pane = (x: number, y: number, w: number, h: number, tone: string | null, power: number): void => {
    wall.fillStyle = "#000"; wall.fillRect(x, y, w, h);
    if (!tone) {
      // Dark glass still holds a little of the sky and of the signs across the street.
      const sheen = shine.createLinearGradient(x, y, x + w * 0.6, y + h);
      sheen.addColorStop(0, "#101a30"); sheen.addColorStop(0.55, "#070b16"); sheen.addColorStop(1, rand() < 0.2 ? "#2a1230" : "#0a1020");
      shine.fillStyle = sheen; shine.fillRect(x, y, w, h); return;
    }
    shine.globalAlpha = power;
    const room = shine.createLinearGradient(0, y, 0, y + h);
    room.addColorStop(0, tone); room.addColorStop(0.35, tone); room.addColorStop(1, "#1d1418");
    shine.fillStyle = room; shine.fillRect(x, y, w, h);
    shine.globalAlpha = 1;
  };

  for (let floor = 0; floor < FACADE.floors; floor++) {
    const busy = rand(), floorCool = rand() < 0.65;
    let run = 0, runTone: string | null = null;
    for (let bay = 0; bay < FACADE.bays; bay++) {
      const x = bay * cell, y = floor * cell;
      if (style === 0) {
        const loggia = bay % 5 === 3, w = loggia ? 48 : 30, h = loggia ? 40 : 30, wx = x + (cell - w) / 2, wy = y + (loggia ? 10 : 14);
        const on = rand() < 0.5, tone = on ? (rand() < 0.76 ? pick(warm) : rand() < 0.7 ? pick(cool) : pick(odd)) : null;
        wall.fillStyle = grey(175); wall.fillRect(wx - 3, wy - 3, w + 6, h + 7);
        pane(wx, wy, w, h, tone, 0.45 + rand() * 0.55);
        if (on) {
          shine.fillStyle = "#0d0a10e0";
          const kind = rand();
          if (kind < 0.35) { shine.fillRect(wx, wy, w * 0.2, h); shine.fillRect(wx + w * 0.8, wy, w * 0.2, h); }
          else if (kind < 0.6) for (let k = 0; k < h * (0.3 + rand() * 0.6); k += 4) shine.fillRect(wx, wy + k, w, 2);
          else if (kind < 0.75) { shine.beginPath(); shine.arc(wx + w * 0.4, wy + h * 0.55, 4, 0, 7); shine.fill(); shine.fillRect(wx + w * 0.4 - 6, wy + h * 0.68, 12, h * 0.32); }
        }
        // Frame, then a balcony rail or a sill with its shadow.
        shine.fillStyle = "#000"; shine.fillRect(wx + w / 2 - 1, wy, 2, h); shine.fillRect(wx, wy + h * 0.32, w, 1.5);
        wall.fillStyle = grey(60); wall.fillRect(wx + w / 2 - 1, wy, 2, h);
        if (loggia) { shine.fillStyle = "#000"; for (let k = 0; k < w; k += 5) shine.fillRect(wx + k, wy + h * 0.6, 2, h * 0.4); wall.fillStyle = grey(150); wall.fillRect(wx - 4, wy + h * 0.56, w + 8, 3); }
        else if (rand() < 0.3) { wall.fillStyle = grey(205); wall.fillRect(wx + 4, wy + h + 4, 18, 11); wall.fillStyle = grey(70); wall.fillRect(wx + 7, wy + h + 6, 8, 7); }
        wall.fillStyle = grey(38); wall.fillRect(x, y + cell - 2, cell, 2);
      } else if (style === 1) {
        // Whole floors work late together. Ceiling lights show as a row of dashes.
        const on = rand() < (busy < 0.42 ? 0.9 : busy < 0.7 ? 0.4 : 0.08), tone = on ? (floorCool ? cool[1 + Math.floor(rand() * 3)] : warm[Math.floor(rand() * 3)]) : null;
        pane(x + 1, y + 16, cell - 2, 34, tone, 0.4 + rand() * 0.35);
        if (on) {
          shine.fillStyle = "#ffffff"; for (let k = 0; k < 3; k++) shine.fillRect(x + 5 + k * 21, y + 19, 12, 2.5);
          shine.fillStyle = "#0a0a10d0";
          for (let k = 0; k < 4; k++) if (rand() < 0.6) shine.fillRect(x + 3 + k * 15, y + 39 + rand() * 4, 11, 12);
          if (rand() < 0.3) shine.fillRect(x + 1, y + 16, cell - 2, 5 + rand() * 18);
        }
        shine.fillStyle = "#000"; for (const k of [0, 21, 42]) shine.fillRect(x + k, y + 16, 1.6, 34);
        wall.fillStyle = grey(120); wall.fillRect(x, y + 12, cell, 3); wall.fillStyle = grey(30); wall.fillRect(x, y + 51, cell, 3);
      } else if (style === 2) {
        if (run <= 0) { run = 1 + Math.floor(rand() * 6); runTone = rand() < 0.36 ? (floorCool ? pick(cool) : pick(warm)) : null; }
        run--;
        for (const k of [0, 1]) pane(x + k * 32 + 1, y + 3, 30, 54, runTone, 0.32 + rand() * 0.4);
        if (runTone) {
          shine.fillStyle = "#ffffffd0"; shine.fillRect(x + 6, y + 6, 20, 2); shine.fillRect(x + 38, y + 6, 20, 2);
          shine.fillStyle = "#0a0a12c0"; if (rand() < 0.5) shine.fillRect(x + 4 + rand() * 30, y + 38, 22, 19);
        }
        wall.fillStyle = grey(110); wall.fillRect(x, y, 1.5, cell);
      } else {
        // Service floors, and light wells running the full height.
        if (floor % 11 === 6) { wall.fillStyle = grey(34); wall.fillRect(x, y + 6, cell, cell - 12); for (let k = 0; k < cell; k += 6) { wall.fillStyle = grey(86); wall.fillRect(x + k, y + 8, 2, cell - 16); } continue; }
        for (let r = 0; r < 2; r++) for (let k = 0; k < 4; k++) {
          const on = rand() < (bay % 8 === 5 ? 0.85 : 0.10 + busy * 0.34);
          pane(x + 4 + k * 15, y + 5 + r * 32, 10, 18, on ? (rand() < 0.55 ? pick(cool) : rand() < 0.93 ? pick(warm) : pick(odd)) : null, 0.35 + rand() * 0.65);
        }
        wall.fillStyle = grey(30); wall.fillRect(x, y, 1.5, cell);
      }
    }
  }
  const light = shine.getImageData(0, 0, width, height).data, bare = wall.getImageData(0, 0, width, height).data;
  const data = new Uint8Array(width * height * 4), rowBytes = width * 4;
  for (let y = 0; y < height; y++) {
    const from = (height - 1 - y) * rowBytes;
    for (let i = 0; i < rowBytes; i += 4) {
      const o = y * rowBytes + i, p = from + i;
      data[o] = light[p]; data[o + 1] = light[p + 1]; data[o + 2] = light[p + 2]; data[o + 3] = bare[p];
    }
  }
  shineCanvas.width = wallCanvas.width = 0;
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter; texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true; texture.anisotropy = 4; texture.needsUpdate = true;
  texture.onUpdate = () => { (texture.image as { data: Uint8Array | null }).data = null; };
  return texture;
}

/** One shop: its window and, separately, the sign box over it. */
export interface Shop { window: Cell; sign: Cell; width: number; light: string; open: boolean }
export const SHOP_HEIGHT = 4.6, SHOP_SIGN = 0.95;
export interface ShopAtlas { texture: THREE.CanvasTexture; shops: Shop[]; lobbies: Cell[]; works: Cell[] }

/** Street-level fronts, each one different, for buildings to pick from. */
export function createShopAtlas(): ShopAtlas {
  const size = 2048, row = 256;
  const [element, ctx] = canvas(size, size);
  const rand = seeded(7), pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)];
  const cell = (x: number, y: number, w: number, h: number): Cell => [(x + 1.5) / size, 1 - (y + h - 1.5) / size, (x + w - 1.5) / size, 1 - (y + 1.5) / size];
  ctx.fillStyle = "#07080e"; ctx.fillRect(0, 0, size, size);
  const person = (x: number, floor: number, h: number, tone = "#07060d"): void => {
    ctx.fillStyle = tone; ctx.beginPath(); ctx.arc(x, floor - h + 9, 8.5, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.moveTo(x - 6, floor - h + 18); ctx.lineTo(x + 6, floor - h + 18); ctx.lineTo(x + 14, floor - h + 30); ctx.lineTo(x + 11, floor); ctx.lineTo(x - 11, floor); ctx.lineTo(x - 14, floor - h + 30); ctx.fill();
  };
  const goods = ["#ff5a4e", "#ffd23a", "#4ec7ff", "#7dff9e", "#ff8ad0", "#ffffff", "#ff9a3c", "#8b7bff"];
  const kinds: { names: string[]; light: string; wall: string; draw: (x: number, y: number, w: number) => void }[] = [
    { names: ["국수", "심야식당", "국밥", "라멘24", "분식"], light: "#ffc27a", wall: "#6b3212", draw: (x, y, w) => {
      // Counter with stools, paper lamps, menu strips, steam.
      for (let i = 0; i < w / 26; i++) { ctx.fillStyle = "#f6e2b8"; ctx.fillRect(x + 12 + i * 26, y + 74, 12, 34); ctx.fillStyle = "#7a2a18"; ctx.fillRect(x + 17 + i * 26, y + 78, 2, 24); }
      ctx.fillStyle = "#24110a"; ctx.fillRect(x, y + 178, w, 44); ctx.fillStyle = "#c97a3a"; ctx.fillRect(x, y + 174, w, 5);
      for (let i = 0; i < w / 60; i++) person(x + 34 + i * 58 + rand() * 14, y + 236, 86 + rand() * 12);
      for (let i = 0; i < w / 80; i++) { ctx.fillStyle = i % 2 ? "#ff4a2e" : "#ffe0a0"; ctx.beginPath(); ctx.ellipse(x + 40 + i * 78, y + 78, 13, 17, 0, 0, 7); ctx.fill(); }
      ctx.fillStyle = "#8a1c24"; for (let i = 0; i < 4; i++) ctx.fillRect(x + w - 104 + i * 24, y + 60, 22, 42);
    } },
    { names: ["24시 편의점", "야시장", "슈퍼"], light: "#e6f6ff", wall: "#7f98a8", draw: (x, y, w) => {
      for (let k = 0; k < 4; k++) {
        ctx.fillStyle = "#2a3440"; ctx.fillRect(x + 4, y + 104 + k * 32, w - 8, 4);
        for (let i = x + 8; i < x + w - 12;) { const g = 4 + rand() * 8; ctx.fillStyle = pick(goods); ctx.fillRect(i, y + 84 + k * 32 + rand() * 6, g, 20); i += g + 1.5; }
      }
      ctx.fillStyle = "#ffffff"; for (let i = 0; i < w / 60; i++) ctx.fillRect(x + 12 + i * 60, y + 62, 40, 4);
      person(x + w * (0.2 + rand() * 0.5), y + 240, 104);
    } },
    { names: ["오락실", "노래방"], light: "#ff62c4", wall: "#3a0f52", draw: (x, y, w) => {
      for (let i = 0; i < w / 48 - 0.5; i++) {
        const mx = x + 10 + i * 48; ctx.fillStyle = "#120a22"; ctx.fillRect(mx, y + 100, 38, 142);
        ctx.fillStyle = pick(goods); ctx.fillRect(mx + 4, y + 118, 30, 30); ctx.fillStyle = "#0008"; ctx.fillRect(mx + 8, y + 128, 14, 12);
        ctx.fillStyle = pick(goods); ctx.fillRect(mx + 2, y + 102, 34, 9);
      }
      person(x + w * 0.35, y + 244, 100); person(x + w * 0.72, y + 244, 108);
      ctx.strokeStyle = "#35e0ff"; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(x, y + 66); for (let i = 0; i <= w; i += 24) ctx.lineTo(x + i, y + 66 + (i / 24 % 2) * 16); ctx.stroke();
    } },
    { names: ["약국", "네온약국", "안경"], light: "#a8ffd8", wall: "#4f8f7a", draw: (x, y, w) => {
      for (let k = 0; k < 5; k++) for (let i = x + 8; i < x + w - 14; i += 13) { ctx.fillStyle = rand() < 0.6 ? "#eafff6" : pick(goods); ctx.fillRect(i, y + 72 + k * 25, 10, 15); }
      ctx.fillStyle = "#dffff0"; ctx.fillRect(x + 8, y + 200, w - 16, 40); ctx.fillStyle = "#19b06a"; ctx.fillRect(x + w / 2 - 7, y + 206, 14, 28); ctx.fillRect(x + w / 2 - 14, y + 213, 28, 14);
      person(x + w * 0.25, y + 206, 70, "#e8f4f0");
    } },
    { names: ["세탁소", "빨래방"], light: "#9be0ff", wall: "#3f6f92", draw: (x, y, w) => {
      for (let r = 0; r < 2; r++) for (let i = 0; i < w / 58 - 0.4; i++) {
        const cx = x + 36 + i * 58, cy = y + 116 + r * 72; ctx.fillStyle = "#dfeaf2"; ctx.fillRect(cx - 26, cy - 32, 52, 66);
        ctx.fillStyle = "#24384a"; ctx.beginPath(); ctx.arc(cx, cy + 4, 20, 0, 7); ctx.fill(); ctx.fillStyle = pick(goods); ctx.beginPath(); ctx.arc(cx + rand() * 6 - 3, cy + 10, 11, 0, 7); ctx.fill();
      }
      person(x + w * 0.6, y + 244, 96);
    } },
    { names: ["전자상가", "수리점", "중고폰"], light: "#79c8ff", wall: "#16264a", draw: (x, y, w) => {
      for (let r = 0; r < 3; r++) for (let i = 0; i < w / 44 - 0.4; i++) {
        const sx = x + 10 + i * 44, sy = y + 72 + r * 50; ctx.fillStyle = "#05070c"; ctx.fillRect(sx, sy, 38, 42);
        const g = ctx.createLinearGradient(sx, sy, sx + 38, sy + 30); g.addColorStop(0, pick(goods)); g.addColorStop(1, "#1a1040"); ctx.fillStyle = g; ctx.fillRect(sx + 3, sy + 3, 32, 24);
      }
      person(x + w * 0.5, y + 246, 106);
    } },
    { names: ["만화방", "책방", "커피"], light: "#ffdba6", wall: "#5b3a20", draw: (x, y, w) => {
      for (let k = 0; k < 4; k++) { for (let i = x + 6; i < x + w * 0.62;) { const g = 3 + rand() * 5; ctx.fillStyle = pick(["#c23b3b", "#2f5fa8", "#e0c060", "#3f8f5a", "#ddd0c0", "#704080"]); ctx.fillRect(i, y + 72 + k * 40 + rand() * 7, g, 30); i += g + 0.8; } ctx.fillStyle = "#24140a"; ctx.fillRect(x, y + 103 + k * 40, w * 0.64, 5); }
      ctx.fillStyle = "#ffe9b8"; ctx.beginPath(); ctx.arc(x + w * 0.8, y + 96, 15, 0, 7); ctx.fill(); ctx.fillStyle = "#24140a"; ctx.fillRect(x + w * 0.8 - 1, y + 50, 2, 34);
      person(x + w * 0.76, y + 238, 78); ctx.fillStyle = "#24140a"; ctx.fillRect(x + w * 0.66, y + 196, w * 0.32, 5);
    } },
  ];

  const shops: Shop[] = [];
  let serial = 0;
  for (let r = 0; r < 6; r++) {
    let x = 0;
    for (const w of r % 2 ? [384, 256, 384, 256, 384, 384] : [256, 384, 256, 384, 256, 256, 256]) {
      const y = r * row, kind = kinds[serial % kinds.length], shut = serial % 9 === 5, light = shut ? "#55607c" : kind.light, inner = w - 20;
      ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, row); ctx.clip();
      ctx.fillStyle = "#0c0d15"; ctx.fillRect(x, y, w, row);
      if (shut) {
        for (let k = 54; k < row; k += 8) { ctx.fillStyle = k % 16 === 6 ? "#1c2030" : "#141724"; ctx.fillRect(x + 8, y + k, w - 16, 7); }
        // Spray paint: a fish skeleton. Kept well away from arches, ticks and stripes, which read as somebody's logo.
        ctx.lineWidth = 6; ctx.lineCap = "round"; ctx.strokeStyle = pick(["#ff8ad088", "#4ec7ff88", "#7dff9e88", "#c0a8ff88"]);
        const mx = x + w / 2, my = y + 155; ctx.beginPath(); ctx.moveTo(mx - 70, my); ctx.lineTo(mx + 46, my);
        for (let i = 0; i < 5; i++) { const reach = 30 - i * 4; ctx.moveTo(mx + 24 - i * 19, my - reach); ctx.lineTo(mx + 12 - i * 19, my + reach); }
        ctx.moveTo(mx + 46, my - 24); ctx.lineTo(mx + 84, my); ctx.lineTo(mx + 46, my + 24); ctx.closePath();
        ctx.moveTo(mx - 70, my); ctx.lineTo(mx - 92, my - 22); ctx.moveTo(mx - 70, my); ctx.lineTo(mx - 92, my + 22); ctx.stroke();
      } else {
        // Back wall lit from the ceiling, the stock, then the glass front with its frame and posters.
        const g = ctx.createLinearGradient(0, y + 50, 0, y + row); g.addColorStop(0, light); g.addColorStop(0.22, kind.wall); g.addColorStop(1, "#120b12");
        ctx.fillStyle = g; ctx.fillRect(x + 10, y + 50, inner, row - 50);
        ctx.save(); ctx.beginPath(); ctx.rect(x + 10, y + 50, inner, row - 58); ctx.clip(); kind.draw(x + 10, y, inner); ctx.restore();
        ctx.fillStyle = "#0b0c14"; const door = x + 10 + inner * (rand() < 0.5 ? 0.04 : 0.62);
        for (const p of [x + 6, x + w - 14, door, door + inner * 0.3]) ctx.fillRect(p, y + 48, 6, row);
        ctx.fillRect(x, y + 84, w, 3); ctx.fillRect(x, y + row - 12, w, 12);
        for (let i = 0; i < 2; i++) { ctx.fillStyle = pick(goods) + "cc"; ctx.fillRect(x + 18 + rand() * (w - 60), y + 150 + rand() * 40, 20, 28); }
      }
      // Sign box.
      const name = kind.names[Math.floor(serial / kinds.length) % kind.names.length], solid = serial % 3 !== 1, tone = pick(["#ff3f8f", "#ffb020", "#25d0ff", "#7a5cff", "#22d890", "#ff5040"]);
      ctx.fillStyle = shut ? "#1a1e2c" : solid ? tone : "#0a0814"; ctx.fillRect(x + 2, y + 2, w - 4, 46);
      ctx.font = "900 34px 'Malgun Gothic',sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      if (!shut && !solid) { ctx.shadowColor = tone; ctx.shadowBlur = 12; }
      ctx.fillStyle = shut ? "#3a4058" : solid ? (serial % 2 ? "#ffffff" : "#140a1c") : tone;
      ctx.fillText(name, x + w / 2 + (serial % 4 === 0 ? 14 : 0), y + 26, w - 60); ctx.shadowBlur = 0;
      if (!shut && serial % 4 === 0) { ctx.beginPath(); ctx.arc(x + 30, y + 25, 13, 0, 7); ctx.fill(); }
      ctx.restore();
      shops.push({ window: cell(x, y + 48, w, row - 48), sign: cell(x, y, w, 48), width: w / row * SHOP_HEIGHT, light, open: !shut });
      serial++; x += w;
    }
  }
  // Office lobbies: two storeys of glass, a reception desk, a piece of art.
  const lobbies = Array.from({ length: 4 }, (_, i) => {
    const x = i * 512, y = 6 * row, tone = ["#cfe9ff", "#ffe6bf", "#b8c6ff", "#c9fff2"][i];
    const g = ctx.createLinearGradient(0, y, 0, y + row); g.addColorStop(0, tone); g.addColorStop(0.5, "#46566e"); g.addColorStop(1, "#1a2233");
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, 512, row); ctx.clip(); ctx.fillStyle = g; ctx.fillRect(x, y, 512, row);
    ctx.fillStyle = "#ffffff"; for (let k = 0; k < 9; k++) ctx.fillRect(x + 20 + k * 56, y + 12, 36, 4);
    ctx.fillStyle = ["#2b6fd0", "#c0562a", "#7a3fd0", "#1f9f8a"][i]; for (let k = 0; k < 7; k++) ctx.fillRect(x + 150 + k * 30, y + 60 + Math.abs(k - 3) * 12, 20, 90 - Math.abs(k - 3) * 16);
    ctx.fillStyle = "#0d1420"; ctx.fillRect(x + 170, y + 196, 170, 46); ctx.fillStyle = tone; ctx.fillRect(x + 170, y + 194, 170, 4);
    for (let k = 0; k < 5; k++) person(x + 30 + rand() * 450, y + 246, 62 + rand() * 8);
    ctx.fillStyle = "#0a0f1a"; for (let k = 0; k <= 8; k++) ctx.fillRect(x + k * 64 - 2, y, 4, row); ctx.fillRect(x, y + 124, 512, 4); ctx.fillRect(x, y + 246, 512, 10);
    ctx.restore(); return cell(x, y, 512, row);
  });
  // Workshops under the road deck: roller doors, some up.
  const works = Array.from({ length: 5 }, (_, i) => {
    const x = i * 400, y = 7 * row, up = i % 2 === 0;
    ctx.fillStyle = "#15131a"; ctx.fillRect(x, y, 400, row);
    if (up) {
      const g = ctx.createLinearGradient(0, y + 50, 0, y + row); g.addColorStop(0, "#ffe2b0"); g.addColorStop(0.3, "#8a4a1c"); g.addColorStop(1, "#1c100a"); ctx.fillStyle = g; ctx.fillRect(x + 24, y + 50, 352, row - 50);
      ctx.fillStyle = "#1a0f0c"; ctx.fillRect(x + 60, y + 176, 170, 40); ctx.fillRect(x + 90, y + 150, 100, 30); for (const k of [90, 196]) { ctx.beginPath(); ctx.arc(x + k, y + 220, 17, 0, 7); ctx.fill(); }
      person(x + 290, y + 246, 104); for (let k = 0; k < 7; k++) { ctx.fillStyle = pick(goods); ctx.fillRect(x + 250 + k * 16, y + 84 + (k % 2) * 12, 9, 30); }
      ctx.fillStyle = "#fff6e0"; ctx.fillRect(x + 80, y + 58, 90, 5); ctx.fillRect(x + 230, y + 58, 90, 5);
    } else for (let k = 50; k < row; k += 9) { ctx.fillStyle = k % 18 === 5 ? "#2c2832" : "#1d1a22"; ctx.fillRect(x + 24, y + k, 352, 8); }
    ctx.fillStyle = i % 2 ? "#ff8a2b" : "#ffd23a"; ctx.fillRect(x + 24, y + 10, 352, 32); ctx.fillStyle = "#1a0f0a"; ctx.font = "900 26px 'Malgun Gothic',sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(["야간정비", "타이어", "용접 · 판금", "부품 창고", "세차장"][i], x + 200, y + 27, 330);
    return cell(x, y, 400, row);
  });
  return { texture: finish(element), shops, lobbies, works };
}

/** A sign's place in the atlas, as [u0, v0, u1, v1]. */
export type Cell = [number, number, number, number];
export interface SignAtlas { texture: THREE.CanvasTexture; blades: Cell[]; boards: Cell[]; screens: Cell[]; tall: Cell[] }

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
  const boards = ["3번가 상점가", "중앙 업무지구", "순환 지하차도", "고가 아래 공업로", "항만대교", "비 오는 거리", "라디오 심야방송", "빗길 감속", "지하상가 입구", "옥상 정원", "네온 시티", "출발"].map((text, i) => {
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

  // Portrait screens, 256 x 512, for the sides of towers.
  const tall = Array.from({ length: 8 }, (_, i) => {
    const x = i * 256, y = 1536, a = neon[(i + 1) % 6], b = neon[(i + 4) % 6];
    ctx.save(); ctx.beginPath(); ctx.rect(x + 3, y + 3, 250, 506); ctx.clip();
    const wash = ctx.createLinearGradient(x, y, x + 120, y + 512); wash.addColorStop(0, a); wash.addColorStop(0.6, "#1a0838"); wash.addColorStop(1, b);
    ctx.fillStyle = wash; ctx.fillRect(x, y, 256, 512);
    if (i % 4 === 0) {
      // Umbrella in the rain.
      ctx.fillStyle = "#fff4e6"; ctx.beginPath(); ctx.arc(x + 128, y + 250, 92, Math.PI, 0); ctx.fill();
      ctx.fillStyle = b; for (const k of [-1, 0, 1]) { ctx.beginPath(); ctx.arc(x + 128 + k * 61, y + 250, 31, Math.PI, 0); ctx.fill(); }
      ctx.fillStyle = "#fff4e6"; ctx.fillRect(x + 125, y + 160, 6, 210); ctx.lineWidth = 6; ctx.strokeStyle = "#fff4e6"; ctx.beginPath(); ctx.arc(x + 114, y + 370, 14, 0, Math.PI); ctx.stroke();
      ctx.fillStyle = "#bfe8ff"; for (let k = 0; k < 60; k++) ctx.fillRect(x + rand() * 256, y + rand() * 512, 2, 18);
    } else if (i % 4 === 1) {
      ["네", "온", "시", "티"].forEach((letter, k) => neonText(ctx, letter, x + 128, y + 78 + k * 118, 104, k % 2 ? "#19e3ff" : "#ff2d95", 200));
    } else if (i % 4 === 2) {
      // Moon over stacked waves.
      ctx.fillStyle = "#ffe9b0"; ctx.beginPath(); ctx.arc(x + 128, y + 140, 74, 0, 7); ctx.fill();
      for (let k = 0; k < 8; k++) { ctx.fillStyle = k % 2 ? a : "#120a30"; ctx.beginPath(); ctx.moveTo(x, y + 512); for (let t = 0; t <= 256; t += 8) ctx.lineTo(x + t, y + 200 + k * 38 + Math.sin(t / 30 + k * 1.7) * 14); ctx.lineTo(x + 256, y + 512); ctx.fill(); }
    } else {
      // A runner of light, straight up.
      for (let k = 0; k < 9; k++) { ctx.fillStyle = k % 3 ? "#ffffffb0" : b; ctx.beginPath(); ctx.moveTo(x + 40, y + 60 + k * 54); ctx.lineTo(x + 128, y + 20 + k * 54); ctx.lineTo(x + 216, y + 60 + k * 54); ctx.lineTo(x + 216, y + 82 + k * 54); ctx.lineTo(x + 128, y + 42 + k * 54); ctx.lineTo(x + 40, y + 82 + k * 54); ctx.fill(); }
    }
    ctx.fillStyle = "#00000030"; for (let k = 0; k < 512; k += 4) { ctx.fillRect(x, y + k, 256, 1); if (k < 256) ctx.fillRect(x + k, y, 1, 512); }
    ctx.restore();
    return cell(x + 5, y + 5, 246, 502);
  });
  return { texture: finish(element), blades, boards, screens, tall };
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
