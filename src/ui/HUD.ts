import { TrackPath } from "../track/TrackPath";
import type { Racer } from "../race/RaceManager";
import { Speedometer } from "./Speedometer";
import { MiniMap } from "./MiniMap";
import { msToClock } from "../utils/MathUtils";
import { DamageModel, WHEEL_PARTS } from "../vehicle/Damage";

export interface HUDUpdateData {
  speedKmh: number;
  gear: string;
  rpmFraction: number;
  isDrifting: boolean;
  driftScore: number;
  driftChain: number;
  driftScoreTotal: number;
  boostRemainingSec: number;
  maxBoostSec: number;
  boosting: boolean;
  currentLapMs: number;
  bestLapMs: number | null;
  lapNumber: number;
  totalLaps: number;
  rank: number;
  totalRacers: number;
  standings: Racer[];
  /** Read live rather than copied, so the panel costs nothing per physics step. */
  damage: DamageModel;
  dt: number;
}

/**
 * How many standings rows the screen can spare. A landscape phone is barely 390 px tall and a full
 * twelve-row board would run off the bottom and through the speedometer.
 */
function standingsCapacity(): number {
  const height = window.innerHeight;
  if (height < 520) return 4;
  // A touch device gives up the bottom half of the screen to the thumb band, and the speedometer
  // stack sits above that again, so the board has far less room than the window height suggests.
  const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
  const band = coarse ? Math.min(height * 0.48, 250) + 10 : 0;
  const usable = height - 78 - band - 250;
  return Math.max(3, Math.min(12, Math.floor((usable - 44) / 24)));
}

/**
 * The leaders, and your own row wherever it sits, with a marker for the cars skipped between.
 * Losing sight of your own position is the one thing a shortened board must not do.
 */
function visibleStandings(standings: Racer[], capacity: number): (Racer | null)[] {
  if (standings.length <= capacity) return standings;
  const playerIndex = standings.findIndex(r => r.isPlayer);
  if (playerIndex < capacity) return standings.slice(0, capacity);
  return [...standings.slice(0, capacity - 2), null, standings[playerIndex]];
}

export class HUD {
  private readonly root: HTMLElement;
  private readonly speedo = new Speedometer();
  private readonly minimap: MiniMap;
  private readonly speedValueEl: HTMLElement;
  private readonly gearEl: HTMLElement;
  private readonly lapTimeEl: HTMLElement;
  private readonly bestLapEl: HTMLElement;
  private readonly lapCountEl: HTMLElement;
  private readonly positionEl: HTMLElement;
  private readonly standingsEl: HTMLElement;
  private readonly driftEl: HTMLElement;
  private readonly driftChainEl: HTMLElement;
  private readonly driftScoreEl: HTMLElement;
  private readonly driftTotalEl: HTMLElement;
  private readonly boostEl: HTMLElement;
  private readonly boostFillEl: HTMLElement;
  private readonly tachEl: HTMLElement;
  private readonly tachFillEl: HTMLElement;
  private readonly fpsEl: HTMLElement;
  private readonly damageEl: HTMLElement;
  private readonly damagePctEl: HTMLElement;
  private readonly damagePips: HTMLElement[];
  private readonly damageWings: HTMLElement[];
  private standingsSignature = "";
  private finishOverlay: HTMLElement | null = null;

  constructor(container: HTMLElement, path: TrackPath) {
    this.minimap = new MiniMap(path);
    this.root = document.createElement("div");
    this.root.className = "hud-layer";
    this.root.innerHTML = `
      <div class="hud-col hud-left">
        <div class="hud-panel hud-laptime">
          <span class="label">LAP TIME</span>
          <span data-el="laptime">0:00.000</span>
          <div class="hud-sublap" data-el="bestlap">BEST --:--.---</div>
        </div>
        <div class="hud-panel hud-position" data-el="position">1<span style="font-size:0.9rem;opacity:0.6"> / 6</span></div>
        <div class="hud-panel hud-damage" data-el="damage">
        <span class="label">DAMAGE <b data-el="damagepct">0%</b></span>
        <div class="damage-car">
          <div class="damage-wing" data-el="dmg-front"></div>
          <div class="damage-shell">
            <i data-el="dmg-1"></i><i data-el="dmg-0"></i>
            <i data-el="dmg-3"></i><i data-el="dmg-2"></i>
          </div>
          <div class="damage-wing" data-el="dmg-rear"></div>
        </div>
        </div>
      </div>
      <div class="hud-panel hud-lapcount" data-el="lapcount">LAP 1 / 3</div>
      <div class="hud-col hud-right">
        <div class="hud-panel hud-standings">
          <span class="label">STANDINGS</span>
          <div data-el="standings"></div>
        </div>
      </div>
      <div class="hud-bottom">
        <div class="minimap-wrap" data-el="minimap-slot"></div>
        <div class="hud-bottom-stack">
        <div class="drift-stack">
        <div class="drift-indicator" data-el="drift">
          <div class="drift-headline">DRIFT <span data-el="driftchain">x1</span></div>
          <div class="drift-score" data-el="driftscore">0</div>
        </div>
        <div class="drift-total" data-el="drifttotal">TOTAL 0</div>
        <div class="boost-label">SHIFT / BOOST</div>
        <div class="boost-bar" data-el="boost"><div class="boost-fill" data-el="boostfill"></div></div>
      </div>
        <div class="speedo-stack">
          <div class="tach" data-el="tach"><div class="tach-fill" data-el="tachfill"></div></div>
          <div class="speedo" data-el="speedo-slot">
            <div class="speedo-readout">
              <div class="speedo-value" data-el="speedval">0</div>
              <div class="speedo-unit">KM/H</div>
              <div class="speedo-gear" data-el="gear">N</div>
            </div>
          </div>
        </div>
        </div>
      </div>
      <div class="fps-counter" data-el="fps">60 FPS</div>
    `;
    container.appendChild(this.root);

    this.root.querySelector('[data-el="minimap-slot"]')!.appendChild(this.minimap.element);
    const speedoSlot = this.root.querySelector('[data-el="speedo-slot"]')!;
    speedoSlot.insertBefore(this.speedo.element, speedoSlot.firstChild);

    this.speedValueEl = this.root.querySelector('[data-el="speedval"]')!;
    this.gearEl = this.root.querySelector('[data-el="gear"]')!;
    this.lapTimeEl = this.root.querySelector('[data-el="laptime"]')!;
    this.bestLapEl = this.root.querySelector('[data-el="bestlap"]')!;
    this.lapCountEl = this.root.querySelector('[data-el="lapcount"]')!;
    this.positionEl = this.root.querySelector('[data-el="position"]')!;
    this.standingsEl = this.root.querySelector('[data-el="standings"]')!;
    this.driftEl = this.root.querySelector('[data-el="drift"]')!;
    this.driftChainEl = this.root.querySelector('[data-el="driftchain"]')!;
    this.driftScoreEl = this.root.querySelector('[data-el="driftscore"]')!;
    this.driftTotalEl = this.root.querySelector('[data-el="drifttotal"]')!;
    this.boostEl = this.root.querySelector('[data-el="boost"]')!;
    this.boostFillEl = this.root.querySelector('[data-el="boostfill"]')!;
    this.tachEl = this.root.querySelector('[data-el="tach"]')!;
    this.tachFillEl = this.root.querySelector('[data-el="tachfill"]')!;
    this.fpsEl = this.root.querySelector('[data-el="fps"]')!;
    this.damageEl = this.root.querySelector('[data-el="damage"]')!;
    this.damagePctEl = this.root.querySelector('[data-el="damagepct"]')!;
    // Bird's eye, nose up: the car's +X side is the driver's left, so it draws on the left.
    this.damagePips = [0, 1, 2, 3].map(i => this.root.querySelector(`[data-el="dmg-${i}"]`)!);
    this.damageWings = ["front", "rear"].map(side => this.root.querySelector(`[data-el="dmg-${side}"]`)!);
  }

  private shownRank = 0;

  update(data: HUDUpdateData): void {
    this.speedo.render(data.speedKmh, data.dt);
    this.speedValueEl.textContent = Math.round(this.speedo.value).toString();
    this.gearEl.textContent = data.gear;

    this.tachFillEl.style.width = `${Math.round(data.rpmFraction * 100)}%`;
    this.tachEl.classList.toggle("redline", data.rpmFraction > 0.92);

    this.lapTimeEl.textContent = msToClock(data.currentLapMs);
    this.bestLapEl.textContent = data.bestLapMs !== null ? `BEST ${msToClock(data.bestLapMs)}` : "BEST --:--.---";
    this.lapCountEl.textContent = `LAP ${Math.min(data.lapNumber + 1, data.totalLaps)} / ${data.totalLaps}`;

    if (data.rank !== this.shownRank) {
      this.shownRank = data.rank;
      this.positionEl.innerHTML = `${data.rank}<span style="font-size:0.9rem;opacity:0.6"> / ${data.totalRacers}</span>`;
    }

    this.driftEl.classList.toggle("active", data.isDrifting);
    if (data.isDrifting) {
      this.driftChainEl.textContent = `x${data.driftChain}`;
      this.driftScoreEl.textContent = Math.round(data.driftScore).toString();
    }
    this.driftTotalEl.textContent = `TOTAL ${Math.round(data.driftScoreTotal)}`;
    this.driftTotalEl.classList.toggle("visible", data.driftScoreTotal > 0);

    const boostFraction = data.maxBoostSec > 0 ? data.boostRemainingSec / data.maxBoostSec : 0;
    this.boostEl.classList.toggle("active", data.boosting);
    this.boostFillEl.style.width = `${Math.round(Math.min(1, boostFraction) * 100)}%`;

    const rows = visibleStandings(data.standings, standingsCapacity());
    const signature = rows.map(r => (r ? r.id + ":" + r.rank : "gap")).join("|");
    if (signature !== this.standingsSignature) {
      this.standingsSignature = signature;
      this.standingsEl.innerHTML = rows
        .map(r => r === null
          ? `<div class="standing-gap">···</div>`
          : `<div class="standing-row ${r.isPlayer ? "is-player" : ""}">
            <span class="standing-rank">${r.rank}</span>
            <span class="standing-name">${r.name}</span>
          </div>`)
        .join("");
    }

    this.renderDamage(data.damage);
    this.minimap.render(data.standings);
  }

  /** Corner pips and two wing bars, so a glance says what is bent and what has gone entirely. */
  private renderDamage(model: DamageModel): void {
    let worst = 0;
    for (let i = 0; i < 4; i++) {
      const value = model.cornerFraction(i);
      worst = Math.max(worst, value);
      const pip = this.damagePips[i];
      pip.style.opacity = String(0.25 + value * 0.75);
      pip.classList.toggle("hurt", value > 0.15);
      pip.classList.toggle("loose", model.isLoose(WHEEL_PARTS[i]));
      pip.classList.toggle("gone", model.has(WHEEL_PARTS[i]));
    }
    for (const [index, part] of ([[0, "front-wing"], [1, "rear-wing"]] as const)) {
      this.damageWings[index].classList.toggle("loose", model.isLoose(part));
      this.damageWings[index].classList.toggle("gone", model.has(part));
    }
    const percent = Math.round(worst * 100);
    if (percent !== this.lastDamagePercent) {
      this.lastDamagePercent = percent;
      this.damagePctEl.textContent = percent + "%";
      this.damageEl.classList.toggle("critical", percent >= 70);
      this.damageEl.classList.toggle("scratched", percent > 0);
    }
  }

  private lastDamagePercent = -1;

  setFps(fps: number): void {
    this.fpsEl.textContent = `${Math.round(fps)} FPS`;
  }

  showFinish(results: Racer[]): void {
    if (this.finishOverlay) return;
    const overlay = document.createElement("div");
    overlay.className = "finish-overlay";
    overlay.innerHTML = `
      <div class="finish-card">
        <h2>레이스 종료</h2>
        <p>최종 순위</p>
        <div>${results
          .map(
            (r, i) =>
              `<div class="standing-row ${r.isPlayer ? "is-player" : ""}" style="justify-content:center;font-size:1.05rem;">
                <span class="standing-rank">${i + 1}</span><span class="standing-name" style="flex:none;margin-left:8px;">${r.name}</span>
              </div>`
          )
          .join("")}</div>
        <button id="finish-restart">다시 시작</button>
      </div>
    `;
    this.root.appendChild(overlay);
    this.finishOverlay = overlay;
    overlay.querySelector("#finish-restart")!.addEventListener("click", () => location.reload());
  }
}
