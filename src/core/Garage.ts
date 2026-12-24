import type { CarPaint } from "../vehicle/CarMesh";
import { CARS, CarModel, FEATURED_CAR } from "../vehicle/CarCatalog";

/** A colour to have the car sprayed in. "own" is whatever the catalogue gave it. */
export interface Paint { id: string; label: string; paint?: CarPaint }

export const PAINTS: Paint[] = [
  { id: "own", label: "출고 색" },
  { id: "ink", label: "먹색", paint: { body: "#161a22", accent: "#ff3b52" } },
  { id: "pearl", label: "진주색", paint: { body: "#d9dee6", accent: "#2f7bff" } },
  { id: "red", label: "빨강", paint: { body: "#b3122a", accent: "#ffd9a0" } },
  { id: "amber", label: "주황", paint: { body: "#e0701a", accent: "#fff0d0" } },
  { id: "leaf", label: "초록", paint: { body: "#0f7a4d", accent: "#d8ff5c" } },
  { id: "teal", label: "청록", paint: { body: "#0b8fa8", accent: "#ff5fb0" } },
  { id: "navy", label: "남색", paint: { body: "#17329a", accent: "#4fe0ff" } },
];

/** The car last chosen, and the colour each car was last left in. */
export interface GarageChoice { car: string; paints: Record<string, string> }
const KEY = "apex.garage";

/** Cars and colours come and go between versions, so anything unknown falls back to the default. */
export function loadGarage(): GarageChoice {
  let saved: Partial<GarageChoice> = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {}; } catch { /* Blocked or garbled: start afresh. */ }
  const paints = Object.fromEntries(Object.entries(saved.paints ?? {}).filter(([car, paint]) =>
    CARS.some(entry => entry.id === car) && PAINTS.some(entry => entry.id === paint)));
  return { car: CARS.some(entry => entry.id === saved.car) ? saved.car! : FEATURED_CAR.id, paints };
}
export function saveGarage(choice: GarageChoice): void {
  try { localStorage.setItem(KEY, JSON.stringify(choice)); } catch { /* Not remembered, still applied. */ }
}

export function paintOf(choice: GarageChoice, car: CarModel): Paint {
  return PAINTS.find(entry => entry.id === choice.paints[car.id]) ?? PAINTS[0];
}
/** The catalogue entry as the player has it, colour and all. */
export function painted(choice: GarageChoice, car: CarModel): CarModel {
  return { ...car, paint: paintOf(choice, car).paint ?? car.paint };
}
export function chosenCar(choice: GarageChoice): CarModel {
  return painted(choice, CARS.find(entry => entry.id === choice.car) ?? FEATURED_CAR);
}
