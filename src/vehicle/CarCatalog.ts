import type { CarPaint, CarStyle } from "./CarMesh";

/** How a car drives, 1 to 10 each and 24 in all, so that every strength is paid for somewhere else. */
export interface CarSpec {
  speed: number;
  accel: number;
  grip: number;
  boost: number;
}

/** The cars on the grid: nine kinds of car, each with a shell, a cockpit and a character of its own. */
export interface CarModel {
  id: string;
  name: string;
  /** One line for the picker card. */
  blurb: string;
  style: CarStyle;
  paint: CarPaint;
  /** Other factory colours, `paint` being the first choice. */
  paints?: CarPaint[];
  /** The model has its tailpipe on one side only; otherwise an off-centre pipe is one of a pair. */
  singlePipe?: boolean;
  /** Left out, a car counts as 6 across the board. */
  spec?: CarSpec;
}

export const CARS: CarModel[] = [
  {
    id: "nalgae-01", name: "NALGAE 01", blurb: "바퀴를 드러낸 오픈휠", style: "nalgae", spec: { speed: 8, accel: 6, grip: 8, boost: 2 },
    paint: { body: "#d81f34", accent: "#f2f4f7" },
    paints: [{ body: "#145acb", accent: "#ffdb19" }, { body: "#c7ced6", accent: "#e0273f" }, { body: "#15191f", accent: "#35f2b4" }],
  },
  {
    id: "thorne-v8", name: "THORNE V8", blurb: "긴 보닛의 머슬카", style: "thorne", spec: { speed: 7, accel: 8, grip: 3, boost: 6 },
    paint: { body: "#ef7c1f", accent: "#1b1d22" },
    paints: [{ body: "#1f2329", accent: "#e0273f" }, { body: "#f1ede2", accent: "#1d4fa8" }, { body: "#5fb52a", accent: "#1b1d22" }],
  },
  {
    id: "kkoma-r", name: "KKOMA R", blurb: "작고 민첩한 해치백", style: "kkoma", spec: { speed: 4, accel: 7, grip: 8, boost: 5 },
    paint: { body: "#ffcf1f", accent: "#15181d" },
    paints: [{ body: "#e8452f", accent: "#f4efe2" }, { body: "#7fd6c8", accent: "#20303a" }, { body: "#f3f5f7", accent: "#d81f34" }],
  },
  {
    id: "naru-97", name: "NARU 97", blurb: "90년대풍 쿠페", style: "naru", singlePipe: true, spec: { speed: 5, accel: 5, grip: 8, boost: 6 },
    paint: { body: "#e9edf2", accent: "#d6263c" },
    paints: [{ body: "#c3182b", accent: "#15181d" }, { body: "#173a8f", accent: "#f0c14a" }, { body: "#6f2c91", accent: "#35d0f2" }],
  },
  {
    id: "cassian-gt", name: "CASSIAN GT", blurb: "묵직한 대형 GT 세단", style: "cassian", spec: { speed: 9, accel: 5, grip: 6, boost: 4 },
    paint: { body: "#123c33", accent: "#d8a24a" },
    paints: [{ body: "#14171d", accent: "#c9ced6" }, { body: "#5b1220", accent: "#e2c58a" }, { body: "#a9b4c0", accent: "#24435f" }],
  },
  {
    id: "harbor", name: "HARBOR", blurb: "보조등을 단 랠리 왜건", style: "harbor", spec: { speed: 5, accel: 6, grip: 7, boost: 6 },
    paint: { body: "#2f6fb5", accent: "#f4efe2" },
    paints: [{ body: "#f1ede2", accent: "#d8462a" }, { body: "#2d6a45", accent: "#ffcf1f" }, { body: "#7a3b1d", accent: "#f0c98a" }],
  },
  {
    id: "dolmen", name: "DOLMEN", blurb: "정통 오프로더", style: "dolmen", singlePipe: true, spec: { speed: 4, accel: 5, grip: 7, boost: 8 },
    paint: { body: "#7d8a4e", accent: "#f08a24" },
    paints: [{ body: "#c9b48a", accent: "#2b2f35" }, { body: "#e9ebe6", accent: "#c3182b" }, { body: "#3a4a5c", accent: "#ffcf1f" }],
  },
  {
    id: "facet-e", name: "FACET-E", blurb: "평면으로 접은 전기차", style: "facet", spec: { speed: 6, accel: 10, grip: 5, boost: 3 },
    paint: { body: "#aeb9c4", accent: "#35f2b4" },
    paints: [{ body: "#1a1f29", accent: "#ff4fa3" }, { body: "#e8eef2", accent: "#2f8bff" }, { body: "#b4532a", accent: "#ffd34d" }],
  },
  {
    id: "noctis", name: "NOCTIS", blurb: "심야의 미드십", style: "noctis", spec: { speed: 7, accel: 6, grip: 6, boost: 5 },
    paint: { body: "#5a1fa8", accent: "#19e3ff" },
    paints: [{ body: "#101319", accent: "#ff2d95" }, { body: "#0f5f6b", accent: "#e5f34b" }, { body: "#b9bfca", accent: "#8b5cff" }],
  },
];

export const DEFAULT_CAR = CARS[0];
/** The car the start screen opens on. */
export const FEATURED_CAR = CARS.find(car => car.id === "noctis")!;

export function findCar(id: string): CarModel {
  return CARS.find(car => car.id === id) ?? DEFAULT_CAR;
}
