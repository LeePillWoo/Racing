import * as THREE from "three";
import { loadRapier, PhysicsWorld } from "../physics/PhysicsWorld";
import { TrackPath } from "../track/TrackPath";
import { DEFAULT_TRACK, TrackDef } from "../track/TrackCatalog";
import { buildRoadMesh } from "../track/RoadMesh";
import { buildEnvironment, EnvironmentHandles } from "../track/Environment";
import { buildGroundCollider } from "../track/TrackColliders";
import { Vehicle } from "../vehicle/Vehicle";
import { InputManager } from "./InputManager";
import { DEFAULT_VEHICLE_CONFIG } from "../vehicle/VehicleConfig";
import { CARS, CarModel, DEFAULT_CAR, FEATURED_CAR } from "../vehicle/CarCatalog";
import { loadCarModels } from "../vehicle/CarMesh";
import { ChaseCamera } from "../camera/ChaseCamera";
import { ViewId, loadView, nextView, saveView } from "../camera/Views";
import { buildNeonCity } from "../city/NeonCity";
import { REFLECTED } from "../city/WetRoad";
import { Quality, loadQuality } from "./Quality";
import { RaceManager, Racer } from "../race/RaceManager";
import { AIController, randomAIPersonality } from "../ai/AIController";
import { RacingLine } from "../ai/RacingLine";
import { HUD } from "../ui/HUD";
import { PostProcessing } from "./PostProcessing";
import { SkidMarks } from "../vfx/SkidMarks";
import { TireSmoke } from "../vfx/TireSmoke";
import { Debris } from "../vfx/Debris";
import { createSoftDotTexture } from "../utils/Textures";

const AI_NAMES = ["FALCON", "VIPER", "SCORPION", "MIRAGE", "COMET", "NOVA", "ATLAS", "BLAZE", "ORION", "VERTEX", "PULSE"];
const AI_COLORS = ["#e34259", "#00a893", "#fdac35", "#8b35dd", "#b0d52c", "#32bfe5", "#ff6b40", "#d63eb0", "#22ac63", "#792bd9", "#a5d829"];
const PLAYER_COLOR = "#145acb";
/** Light-line colours dealt round the rivals in the city, where they all drive the new shell. */
const RIVAL_LIGHTS = ["#ff2d95", "#19e3ff", "#ffb020", "#8b5cff", "#2bffb4", "#ff4b3e", "#e5f34b"];

export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly input = new InputManager();
  private readonly chaseCamera: ChaseCamera;
  private readonly postFX: PostProcessing;
  private readonly skidMarks = new SkidMarks();
  private readonly tireSmoke = new TireSmoke(createSoftDotTexture());
  private readonly debris = new Debris();
  /** Varies the throw of each broken part without a random source the replay cannot reproduce. */
  private debrisSeed = 0;
  /** Rationing: one puff per emitter per interval keeps the pool from being flooded by 12 cars. */
  private smokeCooldown = 0;
  private physics!: PhysicsWorld;
  private path!: TrackPath;
  private racingLine!: RacingLine;
  private environment!: EnvironmentHandles;
  private raceManager!: RaceManager;
  private hud!: HUD;
  private playerVehicle!: Vehicle;
  private playerRacer!: Racer;
  private aiEntries: { vehicle: Vehicle; racer: Racer; controller: AIController }[] = [];
  private lastFrameTime = 0;
  /** Seconds of picture shown, which stops with the pause screen. */
  private clock = 0;
  private fpsAccumTime = 0;
  private fpsAccumFrames = 0;
  private started = false;
  private paused = false;
  private countdown = 3.5;
  private raceFinishedShown = false;
  private view: ViewId = loadView();
  private readonly city: boolean;
  private readonly countdownEl = document.getElementById("countdown")!;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly uiRoot: HTMLElement,
              private readonly track: TrackDef = DEFAULT_TRACK,
              private readonly car: CarModel = DEFAULT_CAR,
              private readonly quality: Quality = loadQuality()) {
    this.city = track.scenery === "city";
    // With the post chain on only finished pictures land on the canvas, so smoothing it is wasted.
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !quality.post, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5) * quality.renderScale);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.info.autoReset = false;
    this.renderer.shadowMap.enabled = quality.shadows && !this.city;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.1, 2200);
    this.chaseCamera = new ChaseCamera(this.camera, this.view);
    this.postFX = new PostProcessing(this.renderer, this.scene, this.camera, quality, track.scenery ?? "circuit");
    window.addEventListener("resize", this.onResize);
    window.addEventListener("keydown", (e) => { if (e.code === "Escape" && !e.repeat) this.setPaused(!this.paused); });
    window.addEventListener("blur", () => this.setPaused(true));
    document.addEventListener("visibilitychange", () => { if (document.hidden) this.setPaused(true); });
    document.getElementById("resume-button")!.addEventListener("click", () => this.setPaused(false));
    document.getElementById("pause-button")!.addEventListener("click", () => this.setPaused(true));
    document.getElementById("menu-button")!.addEventListener("click", () => location.reload());
    document.getElementById("view-button")!.addEventListener("click", () => this.setView(nextView(this.view)));
    document.getElementById("reset-button")!.addEventListener("click", () => {
      if (this.started && !this.paused && !this.raceFinishedShown) this.resetPlayer();
    });
    this.onResize();
  }

  private onResize = (): void => {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.postFX.setSize(w, h);
  };

  async load(onProgress: (fraction: number, label: string) => void): Promise<void> {
    onProgress(0.05, "물리 엔진 준비 중");
    const rapier = await loadRapier();
    this.physics = new PhysicsWorld(rapier);
    onProgress(0.25, `${this.track.name} 서킷 생성 중`);
    this.path = new TrackPath(this.track);
    this.racingLine = new RacingLine(this.path);
    if (!this.city) this.scene.add(buildRoadMesh(this.path));
    this.scene.add(this.skidMarks.mesh);
    this.scene.add(this.tireSmoke.points);
    this.scene.add(this.debris.group);
    buildGroundCollider(rapier, this.physics.world, this.path);
    onProgress(0.45, this.city ? "빌딩과 네온사인 켜는 중" : "관중석과 서킷 환경 구성 중");
    this.environment = this.city
      ? await buildNeonCity(this.scene, this.path, this.renderer, this.quality)
      : await buildEnvironment(this.scene, this.path, this.renderer);
    if (this.city) this.tireSmoke.setTint("#5d6484");
    this.postFX.setGrade(this.track.theme.grade);
    onProgress(0.65, `${this.track.grid ?? 12}대의 차량 준비 중`);
    await loadCarModels();
    const OPPONENT_SHELLS = CARS.filter(model => model.id !== this.car.id);
    const field = this.track.grid ?? 12;
    const grid = this.buildStartGrid(field);
    const playerSlot = grid[field - 1];
    this.playerVehicle = new Vehicle(rapier, this.physics.world, this.scene, playerSlot.position, playerSlot.yawRad,
      this.car.paint.body, DEFAULT_VEHICLE_CONFIG, this.car);
    this.raceManager = new RaceManager(this.path, this.track.laps);
    this.playerRacer = this.raceManager.addRacer("player", "YOU", true, this.playerVehicle, PLAYER_COLOR);
    for (let i = 0; i < field - 1; i++) {
      const slot = grid[i], color = AI_COLORS[i];
      // Deal the shells round-robin, skipping the one the player took, so the grid is a mixed
      // field rather than twelve copies of the same car in different colours.
      // The city has only the new shell so far, told apart by paint and light lines.
      const shell = this.city ? { ...FEATURED_CAR, paint: { body: color, accent: RIVAL_LIGHTS[i % RIVAL_LIGHTS.length] } }
        : OPPONENT_SHELLS[i % OPPONENT_SHELLS.length];
      const vehicle = new Vehicle(rapier, this.physics.world, this.scene, slot.position, slot.yawRad,
        color, DEFAULT_VEHICLE_CONFIG, shell, !this.quality.detailedRivals);
      const racer = this.raceManager.addRacer("ai-" + i, AI_NAMES[i], false, vehicle, color);
      const controller = new AIController(this.path, this.racingLine, racer, randomAIPersonality(i + 1),
        this.raceManager.racers, r => this.raceManager.resetRacerToTrack(r));
      this.aiEntries.push({ vehicle, racer, controller });
    }
    if (this.city) for (const vehicle of this.vehicles) this.dressForNight(vehicle);
    // Settle suspension before showing the grid; no race time elapses here.
    const idle = { throttle: 0, brake: 0, steer: 0, handbrake: true, boost: false, resetRequested: false, cameraToggleRequested: false };
    for (let i = 0; i < 100; i++) this.physics.step(1 / 120, dt => {
      this.playerVehicle.physicsStep(dt, idle);
      this.aiEntries.forEach(entry => entry.vehicle.physicsStep(dt, idle));
    });
    this.playerVehicle.syncVisuals();
    this.aiEntries.forEach(entry => entry.vehicle.syncVisuals());
    this.raceManager.update(0);
    onProgress(0.9, "출발 준비");
    this.hud = new HUD(this.uiRoot, this.path);
    this.updateHUD(0);
    this.setView(this.view);
    this.environment.followSun(this.playerVehicle.position());
    onProgress(1, "READY TO RACE");
    this.lastFrameTime = performance.now();
    requestAnimationFrame(this.loop);
  }

  private get vehicles(): Vehicle[] {
    return [this.playerVehicle, ...this.aiEntries.map(entry => entry.vehicle)];
  }

  /** Lamps on, and into the wet road's reflection: the whole car, or just its lights to save time. */
  private dressForNight(vehicle: Vehicle): void {
    vehicle.setNightLights();
    vehicle.meshes.root.traverse(node => {
      const lit = node instanceof THREE.Mesh && node.material.emissiveIntensity > 0 && node.material.emissive?.getHex() > 0;
      if (this.quality.reflectCars || lit) node.layers.enable(REFLECTED);
    });
  }

  private setView(view: ViewId): void {
    this.view = view;
    saveView(view);
    this.chaseCamera.setView(view, this.playerVehicle);
    // The menu and the pause screen both show the current choice and may be changed from either.
    window.dispatchEvent(new CustomEvent("viewchange", { detail: view }));
  }

  chooseView(view: ViewId): void { this.setView(view); }

  private buildStartGrid(count: number): { position: THREE.Vector3; yawRad: number }[] {
    return Array.from({ length: count }, (_, i) => {
      const frame = this.path.frameAtDistance(-12 - Math.floor(i / 2) * 9 - (i % 2) * 2);
      const position = frame.point.clone().addScaledVector(frame.right, (i % 2 === 0 ? -1 : 1) * 3.1);
      position.y = DEFAULT_VEHICLE_CONFIG.spawnHeight;
      return { position, yawRad: Math.atan2(frame.tangent.x, frame.tangent.z) };
    });
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    document.body.classList.add("racing");
    this.input.clearAll();
    this.lastFrameTime = performance.now();
  }

  setPaused(paused: boolean): void {
    if (!this.started || this.raceFinishedShown) return;
    this.paused = paused;
    this.input.clearAll();
    document.getElementById("pause-screen")!.classList.toggle("hidden", !paused);
    this.lastFrameTime = performance.now();
  }

  private resetPlayer(): void {
    this.raceManager.resetRacerToTrack(this.playerRacer);
    this.playerVehicle.syncVisuals();
    this.chaseCamera.snapTo(this.playerVehicle);
  }

  private loop = (now: number): void => {
    const frameDt = Math.max(0, (now - this.lastFrameTime) / 1000);
    const dt = Math.min(1 / 15, frameDt);
    this.lastFrameTime = now;
    this.fpsAccumTime += frameDt; this.fpsAccumFrames++;
    if (this.fpsAccumTime >= 0.5) {
      this.hud.setFps(this.fpsAccumFrames / this.fpsAccumTime);
      this.fpsAccumTime = 0; this.fpsAccumFrames = 0;
    }
    if (this.started && !this.paused && !this.raceFinishedShown) {
      if (this.countdown > 0) {
        this.countdown = Math.max(0, this.countdown - dt);
        this.countdownEl.textContent = this.countdown > 0.5 ? String(Math.ceil(this.countdown - 0.5)) : "GO";
        this.countdownEl.classList.remove("hidden");
      } else {
        this.countdownEl.classList.add("hidden");
        this.tick(dt);
      }
    }
    if (!this.paused) this.environment.update(dt, now / 1000);
    this.renderer.info.reset();
    this.environment.beforeRender?.({ camera: this.camera, player: this.playerVehicle, cars: this.vehicles,
      dt: this.paused ? 0 : dt, elapsed: this.clock += this.paused ? 0 : dt });
    this.postFX.render(this.started && !this.paused ? this.chaseCamera.blur : 0);
    requestAnimationFrame(this.loop);
  };

  private tick(dt: number): void {
    const playerInput = this.input.sample();
    if (playerInput.resetRequested) this.resetPlayer();
    if (playerInput.cameraToggleRequested) this.setView(nextView(this.view));
    const aiInputs = this.aiEntries.map(entry => entry.controller.sample(dt));
    const simulatedDt = this.physics.step(dt, stepDt => {
      this.playerVehicle.physicsStep(stepDt, playerInput);
      this.aiEntries.forEach((entry, i) => entry.vehicle.physicsStep(stepDt, aiInputs[i]));
    });
    this.playerVehicle.syncVisuals();
    this.aiEntries.forEach(entry => entry.vehicle.syncVisuals());
    this.updateTireEffects(dt);
    this.collectDebris(dt);
    this.raceManager.update(simulatedDt * 1000);
    this.environment.followSun(this.playerVehicle.position());
    const impact = this.playerVehicle.consumeImpact();
    if (impact > 3) this.chaseCamera.triggerImpactShake(Math.min(0.55, impact * 0.03));
    this.chaseCamera.update(dt, this.playerVehicle);
    this.updateHUD(dt);
    if (this.raceManager.isRaceOver) {
      this.raceFinishedShown = true;
      document.body.classList.remove("racing");
      this.hud.showFinish([...this.raceManager.racers].sort((a, b) => a.rank - b.rank));
    }
  }

  /** Moves parts that have just come off any car onto the debris pile, and ages what is there. */
  private collectDebris(dt: number): void {
    for (const vehicle of this.vehicles) {
      for (const broken of vehicle.consumeBrokenParts()) {
        this.debris.spawn(broken.object, vehicle.linearVelocity(), ++this.debrisSeed);
      }
    }
    this.debris.update(dt);
  }

  /**
   * Lays rubber and puffs smoke wherever a tyre is sliding. Driven off the same slip angle the
   * physics uses, so what you see on the road is what the car is actually doing.
   */
  private updateTireEffects(dt: number): void {
    const SLIP_START = 9;
    const SLIP_FULL = 34;
    this.smokeCooldown -= dt;
    const puffReady = this.smokeCooldown <= 0;
    if (puffReady) this.smokeCooldown = 0.022;

    let emitter = 0;
    for (const vehicle of this.vehicles) {
      // On the wet, a rival at speed drags a plume of spray. Not the player: it would only ever
      // blow into their own camera.
      const spray = this.city && puffReady && vehicle !== this.playerVehicle && vehicle.telemetry.speedKmh > 60;
      for (const wheel of vehicle.wheelContacts) {
        const key = emitter++;
        if (spray && wheel.isRear && wheel.grounded && Math.random() < 0.45) this.tireSmoke.spawn(wheel.x, wheel.y, wheel.z, 0.25);
        if (!wheel.grounded || wheel.slipDeg < SLIP_START) { this.skidMarks.breakTrail(key); continue; }
        const strength = Math.min(1, (wheel.slipDeg - SLIP_START) / (SLIP_FULL - SLIP_START));
        this.skidMarks.emit(key, wheel.x, wheel.z, 0.22, strength);
        // Only the sliding rear tyres smoke, and only on the rationed frames.
        if (puffReady && wheel.isRear && strength > 0.15) {
          this.tireSmoke.spawn(wheel.x, wheel.y, wheel.z, strength);
        }
      }
    }
    this.skidMarks.update(dt);
    this.tireSmoke.update(dt);
  }

  private updateHUD(dt: number): void {
    const telemetry = this.playerVehicle.telemetry;
    this.hud.update({
      speedKmh: telemetry.speedKmh, gear: telemetry.gear, rpmFraction: telemetry.rpmFraction,
      isDrifting: telemetry.isDrifting, driftScore: telemetry.driftScore,
      driftChain: telemetry.driftChain, driftScoreTotal: telemetry.driftScoreTotal,
      boostRemainingSec: telemetry.boostRemainingSec, boosting: telemetry.boosting,
      maxBoostSec: DEFAULT_VEHICLE_CONFIG.drift.maxBoostSec,
      currentLapMs: this.raceManager.currentLapMs(this.playerRacer), bestLapMs: this.playerRacer.bestLapMs,
      lapNumber: this.playerRacer.highestLapFloor, totalLaps: this.track.laps,
      rank: this.playerRacer.rank, totalRacers: this.raceManager.racers.length,
      standings: [...this.raceManager.racers].sort((a, b) => a.rank - b.rank),
      damage: this.playerVehicle.damage, dt,
    });
  }
}
