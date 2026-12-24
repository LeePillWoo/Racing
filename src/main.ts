import "./style.css";
import { Game } from "./core/Game";
import { FEATURED_TRACK, TRACKS, TrackDef } from "./track/TrackCatalog";
import { TrackPath } from "./track/TrackPath";
import { drawCarThumb } from "./vehicle/CarThumb";
import { QUALITIES, QualityId, loadQuality, saveQuality } from "./core/Quality";
import { VIEWS, ViewId, loadView, saveView } from "./camera/Views";
import { MOTIONS, Motion, loadMotion, saveMotion } from "./core/Settings";
import { VOLUMES, Volume, loadVolume, saveVolume } from "./audio/Sound";
import { CARS } from "./vehicle/CarCatalog";
import { preloadCarModels } from "./vehicle/CarModels";
import { GarageScreen } from "./ui/GarageScreen";

/** Draws a circuit's outline into a card-sized canvas, so the picker shows the actual layout. */
function drawThumb(canvas: HTMLCanvasElement, path: TrackPath): void {
  const size = 132;
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const points = path.getSamplePoints();
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
  }
  const pad = 11;
  const scale = Math.min((size - pad * 2) / (maxX - minX), (size - pad * 2) / (maxZ - minZ));
  const offX = (size - (maxX - minX) * scale) / 2, offY = (size - (maxZ - minZ) * scale) / 2;
  ctx.lineJoin = ctx.lineCap = "round";
  ctx.beginPath();
  points.forEach((p, i) => {
    const x = offX + (p.x - minX) * scale, y = offY + (p.z - minZ) * scale;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.strokeStyle = "#e9f1f8"; ctx.lineWidth = 7; ctx.stroke();
  ctx.strokeStyle = "#1d2c3d"; ctx.lineWidth = 4.2; ctx.stroke();
  const start = points[0];
  ctx.fillStyle = "#e5f34b";
  ctx.fillRect(offX + (start.x - minX) * scale - 3, offY + (start.z - minZ) * scale - 3, 6, 6);
}

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById("viewport") as HTMLCanvasElement;
  const uiRoot = document.getElementById("ui-root") as HTMLElement;
  const loadingScreen = document.getElementById("loading-screen")!;
  const loadingBarFill = document.getElementById("loading-bar-fill")!;
  const loadingLabel = document.getElementById("loading-label")!;
  const startScreen = document.getElementById("start-screen")!;
  const startButton = document.getElementById("start-button") as HTMLButtonElement;
  const trackSelect = document.getElementById("track-select")!;
  const raceSpecs = document.getElementById("race-specs")!;
  const blurb = document.getElementById("track-blurb")!;
  const brandTrack = document.getElementById("brand-track")!;

  let selected: TrackDef = FEATURED_TRACK;
  let game: Game | undefined;
  const cards = new Map<string, HTMLButtonElement>();

  function select(track: TrackDef, lengthKm: string): void {
    selected = track;
    cards.forEach((card, id) => {
      const on = id === track.id;
      card.classList.toggle("selected", on);
      card.setAttribute("aria-checked", String(on));
    });
    blurb.textContent = track.blurb;
    brandTrack.textContent = track.subtitle;
    raceSpecs.innerHTML =
      `<div><b>${track.grid ?? 12}</b><span>대 출전</span></div>` +
      `<div><b>${track.laps}</b><span>바퀴</span></div>` +
      `<div><b>${lengthKm}</b><span>km 한 바퀴</span></div>`;
  }

  /** A row of exclusive choices. Every group with the same name stays in step with the others. */
  function segmented<T extends string>(group: string, options: { id: T; label: string }[], current: T, choose: (id: T) => void): (id: T) => void {
    const buttons: { id: T; button: HTMLButtonElement }[] = [];
    const mark = (id: T): void => buttons.forEach(entry => entry.button.setAttribute("aria-checked", String(entry.id === id)));
    document.querySelectorAll<HTMLElement>(`[data-group="${group}"]`).forEach(root => {
      for (const { id, label } of options) {
        const button = document.createElement("button");
        button.type = "button"; button.textContent = label; button.dataset.value = id;
        button.setAttribute("role", "radio");
        button.addEventListener("click", () => { mark(id); choose(id); });
        buttons.push({ id, button }); root.append(button);
      }
    });
    mark(current);
    return mark;
  }
  segmented<QualityId>("quality", Object.values(QUALITIES), loadQuality().id, saveQuality);
  segmented<Motion>("motion", MOTIONS, loadMotion(), id => { saveMotion(id); game?.setMotion(id); });
  segmented<Volume>("volume", VOLUMES, loadVolume(), id => { saveVolume(id); game?.setVolume(id); });
  const markView = segmented<ViewId>("view", VIEWS, loadView(), id => { if (game) game.chooseView(id); else saveView(id); });
  const viewName = document.getElementById("view-name")!;
  const showView = (id: ViewId): void => { markView(id); viewName.textContent = VIEWS.find(view => view.id === id)!.label; };
  showView(loadView());
  window.addEventListener("viewchange", event => showView((event as CustomEvent<ViewId>).detail));

  const garage = new GarageScreen(drawCarThumb, car => {
    drawCarThumb(document.getElementById("my-car-thumb") as HTMLCanvasElement, car);
    document.getElementById("my-car-name")!.textContent = car.name;
    document.getElementById("my-car-blurb")!.textContent = car.blurb;
  });

  void preloadCarModels([garage.car.style, ...CARS.map(car => car.style)]);

  // Newest first: the featured circuit leads the row.
  const lengths = new Map<string, string>();
  for (const track of [FEATURED_TRACK, ...TRACKS.filter(entry => entry !== FEATURED_TRACK)]) {
    // A coarse sampling is plenty for a 132 px thumbnail and keeps the picker instant.
    const path = new TrackPath(track, 600);
    lengths.set(track.id, (path.totalLength / 1000).toFixed(2));
    const card = document.createElement("button");
    card.type = "button";
    card.className = "track-card";
    card.dataset.track = track.id;
    card.setAttribute("role", "radio");
    const thumb = document.createElement("canvas");
    thumb.className = "track-thumb";
    drawThumb(thumb, path);
    card.append(thumb);
    const name = document.createElement("span");
    name.className = "track-name";
    name.textContent = track.name;
    const sub = document.createElement("span");
    sub.className = "track-sub";
    sub.textContent = track.subtitle;
    card.append(name, sub);
    card.addEventListener("click", () => select(track, lengths.get(track.id)!));
    cards.set(track.id, card);
    trackSelect.append(card);
  }
  select(selected, lengths.get(selected.id)!);

  async function race(): Promise<void> {
    if (game) return;
    garage.close();
    startButton.disabled = true;
    startScreen.classList.add("hidden");
    loadingScreen.classList.remove("hidden");
    game = new Game(canvas, uiRoot, selected, garage.car);
    // The city's pictures are handed to the graphics card and let go, so they cannot be sent again.
    canvas.addEventListener("webglcontextlost", () => {
      game!.setPaused(true);
      loadingLabel.textContent = "그래픽 장치가 멈췄습니다. 새로고침하면 메인 화면에서 다시 시작합니다.";
      loadingScreen.classList.remove("hidden");
    });
    if (import.meta.env.DEV) Object.assign(window, { __racing: game });
    try {
      await game.load((fraction, label) => {
        loadingBarFill.style.width = `${Math.round(fraction * 100)}%`;
        loadingLabel.textContent = label;
      });
    } catch (err) {
      console.error(err);
      loadingLabel.textContent = `오류가 발생했습니다: ${(err as Error).message}`;
      return;
    }
    loadingScreen.classList.add("hidden");
    canvas.focus();
    game.start();
  }
  startButton.addEventListener("click", race);
  document.getElementById("garage-start")!.addEventListener("click", race);
}

bootstrap().catch((err) => {
  console.error(err);
  const label = document.getElementById("loading-label");
  if (label) label.textContent = `오류가 발생했습니다: ${(err as Error).message}`;
});
