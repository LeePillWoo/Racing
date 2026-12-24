import { CARS, CarModel, FEATURED_CAR } from "../vehicle/CarCatalog";
import { SPEC_LABELS, specFor } from "../vehicle/CarSpecs";
import { PAINTS, GarageChoice, chosenCar, loadGarage, paintOf, painted, saveGarage } from "../core/Garage";
import { loadMotion } from "../core/Settings";
import { GarageStage } from "./GarageStage";

type DrawThumb = (canvas: HTMLCanvasElement, car: CarModel) => void;
const byId = (id: string): HTMLElement => document.getElementById(id)!;

/**
 * Where the car is chosen: turn it round, try its colours, and set its figures beside the car
 * looked at before it. Everything is built from the catalogue, so a new car needs nothing here.
 */
export class GarageScreen {
  private readonly choice: GarageChoice = loadGarage();
  private readonly cards = new Map<string, HTMLButtonElement>();
  private readonly swatches = new Map<string, HTMLButtonElement>();
  private readonly rows = SPEC_LABELS.map(([key, label]) => {
    const row = document.createElement("div"), name = document.createElement("span"), bar = document.createElement("div");
    const fill = document.createElement("i"), mark = document.createElement("b"), value = document.createElement("span"), change = document.createElement("span");
    row.className = "spec"; bar.className = "spec-bar"; value.className = "spec-value"; change.className = "spec-change";
    name.textContent = label; bar.append(fill, mark); row.append(name, bar, value, change);
    return { key, row, fill, mark, value, change };
  });
  /** The car looked at before this one, which the figures are set against. */
  private previous?: CarModel;
  private stage?: GarageStage;

  constructor(private readonly drawThumb: DrawThumb, private readonly onChange: (car: CarModel) => void) {
    byId("car-specs").append(...this.rows.map(entry => entry.row));
    // Newest first, as everywhere else.
    for (const car of [FEATURED_CAR, ...CARS.filter(entry => entry !== FEATURED_CAR)]) {
      const card = document.createElement("button"), thumb = document.createElement("canvas"), name = document.createElement("span"), sub = document.createElement("span");
      card.type = "button"; card.className = "car-card"; card.dataset.car = car.id; card.setAttribute("role", "radio");
      thumb.className = "car-thumb"; name.className = "car-name"; sub.className = "car-sub";
      name.textContent = car.name; sub.textContent = car.blurb;
      card.append(thumb, name, sub);
      card.addEventListener("click", () => this.selectCar(car));
      this.cards.set(car.id, card); byId("car-select").append(card);
      drawThumb(thumb, painted(this.choice, car));
    }
    for (const paint of PAINTS) {
      const button = document.createElement("button");
      button.type = "button"; button.className = "swatch"; button.dataset.paint = paint.id; button.title = paint.label;
      button.setAttribute("role", "radio"); button.setAttribute("aria-label", paint.label);
      button.addEventListener("click", () => this.selectPaint(paint.id));
      this.swatches.set(paint.id, button); byId("paint-select").append(button);
    }
    byId("garage-button").addEventListener("click", () => this.open());
    byId("garage-back").addEventListener("click", () => this.close());
    window.addEventListener("keydown", event => { if (event.key === "Escape" && this.isOpen) this.close(); });
    this.refresh();
  }

  get car(): CarModel { return chosenCar(this.choice); }
  private get isOpen(): boolean { return !byId("garage-screen").classList.contains("hidden"); }

  private selectCar(car: CarModel): void {
    if (car.id === this.choice.car) return;
    this.previous = this.car;
    this.choice.car = car.id;
    this.refresh();
    void this.present();
  }
  private selectPaint(id: string): void {
    this.choice.paints[this.choice.car] = id;
    this.drawThumb(this.cards.get(this.choice.car)!.querySelector("canvas")!, this.car);
    this.refresh();
    void this.present();
  }

  private refresh(): void {
    const car = this.car, paint = paintOf(this.choice, car);
    saveGarage(this.choice);
    for (const [group, current] of [[this.cards, car.id], [this.swatches, paint.id]] as const) {
      group.forEach((button, id) => {
        button.classList.toggle("selected", id === current);
        button.setAttribute("aria-checked", String(id === current));
      });
    }
    const factory = CARS.find(entry => entry.id === car.id)!.paint;
    for (const entry of PAINTS) {
      const { body, accent } = entry.paint ?? factory, style = this.swatches.get(entry.id)!.style;
      style.setProperty("--body", String(body)); style.setProperty("--accent", String(accent));
    }
    byId("garage-car-name").textContent = car.name;
    byId("garage-car-blurb").textContent = car.blurb;
    byId("paint-name").textContent = paint.label;
    const spec = specFor(car), other = this.previous && specFor(this.previous);
    for (const { key, row, fill, mark, value, change } of this.rows) {
      const difference = other ? spec[key] - other[key] : 0;
      fill.style.transform = `scaleX(${spec[key] / 10})`;
      mark.hidden = !other;
      if (other) mark.style.left = `${other[key] * 10}%`;
      value.textContent = String(spec[key]);
      change.textContent = difference ? (difference > 0 ? "+" : "−") + Math.abs(difference) : "";
      row.classList.toggle("better", difference > 0);
    }
    byId("compare-note").textContent = this.previous ? `세로선은 ${this.previous.name}` : "다른 차를 고르면 지금 차와 비교합니다";
    this.onChange(car);
  }

  private open(): void {
    byId("start-screen").classList.add("hidden");
    byId("garage-screen").classList.remove("hidden");
    this.cards.get(this.choice.car)!.scrollIntoView({ block: "nearest", inline: "center" });
    // A canvas whose picture has been given up cannot start another, so each visit gets a new one.
    const canvas = document.createElement("canvas");
    byId("garage-canvas").replaceChildren(canvas);
    try { this.stage = new GarageStage(canvas, byId("garage-view"), loadMotion() === "calm"); } catch (error) { this.fail(error); }
    void this.present();
    byId("garage-back").focus({ preventScroll: true });
  }
  close(): void {
    if (!this.isOpen) return;
    this.stage?.dispose(); this.stage = undefined;
    byId("garage-screen").classList.add("hidden");
    byId("start-screen").classList.remove("hidden");
    byId("garage-button").focus({ preventScroll: true });
  }

  private async present(): Promise<void> {
    if (!this.stage) return;
    const status = byId("garage-status");
    try {
      await this.stage.show(this.car);
      status.textContent = "";
    } catch (error) { this.fail(error); }
  }
  private fail(error: unknown): void {
    console.error(error);
    byId("garage-status").textContent = "차를 그리지 못했습니다. 차고를 닫았다가 다시 열어 주세요";
  }
}
