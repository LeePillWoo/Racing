import * as THREE from "three";
import type { CarPaint } from "../vehicle/CarMesh";
import { CARS, CarModel, FEATURED_CAR } from "../vehicle/CarCatalog";

/** The colours a car is sold in, its usual one first. */
export function paintsOf(car: CarModel): CarPaint[] { return [car.paint, ...car.paints ?? []]; }
/** Colours are remembered by their own value, so reordering the catalogue cannot swap them. */
export function paintId(paint: CarPaint): string { return "#" + new THREE.Color(paint.body).getHexString(); }

/** A plain word for a body colour, for labels. */
export function paintName(paint: CarPaint): string {
  const { h, s, l } = new THREE.Color(paint.body).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace), hue = h * 360;
  if (l < 0.13) return "검정";
  if (s < 0.2 || l > 0.88) return l > 0.85 ? "흰색" : l > 0.4 ? "은색" : "짙은 회색";
  const [, name] = ([[12, "빨강"], [38, "주황"], [62, "노랑"], [95, "올리브"], [165, "초록"], [200, "청록"], [255, "파랑"], [320, "보라"], [361, "빨강"]] as const).find(([limit]) => hue < limit)!;
  return l < 0.3 ? "짙은 " + name : l > 0.65 ? "밝은 " + name : name;
}

/** The car last chosen, and the colour each car was last left in. */
export interface GarageChoice { car: string; paints: Record<string, string> }
const KEY = "apex.garage";

/** Cars and colours come and go between versions, so anything unknown falls back to the default. */
export function loadGarage(): GarageChoice {
  let saved: Partial<GarageChoice> = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {}; } catch { /* Blocked or garbled: start afresh. */ }
  const paints = Object.fromEntries(Object.entries(saved.paints ?? {}).filter(([id, paint]) =>
    CARS.some(car => car.id === id && paintsOf(car).some(entry => paintId(entry) === paint))));
  return { car: CARS.some(car => car.id === saved.car) ? saved.car! : FEATURED_CAR.id, paints };
}
export function saveGarage(choice: GarageChoice): void {
  try { localStorage.setItem(KEY, JSON.stringify(choice)); } catch { /* Not remembered, still applied. */ }
}

/** The catalogue entry as the player has it, colour and all. */
export function painted(choice: GarageChoice, car: CarModel): CarModel {
  return { ...car, paint: paintsOf(car).find(entry => paintId(entry) === choice.paints[car.id]) ?? car.paint };
}
export function chosenCar(choice: GarageChoice): CarModel {
  return painted(choice, CARS.find(car => car.id === choice.car) ?? FEATURED_CAR);
}
