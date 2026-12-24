import * as THREE from "three";
import { loadRapier, PhysicsWorld } from "../physics/PhysicsWorld";
import { TrackPath } from "../track/TrackPath";
import { DEFAULT_TRACK, TrackDef } from "../track/TrackCatalog";
import { buildRoadMesh, cameraBounds } from "../track/RoadMesh";
import { buildEnvironment, EnvironmentHandles } from "../track/Environment";
import { buildGroundCollider } from "../track/TrackColliders";
import { Vehicle } from "../vehicle/Vehicle";
import { InputManager } from "./InputManager";
import { DEFAULT_VEHICLE_CONFIG } from "../vehicle/VehicleConfig";
import { CARS, CarModel, DEFAULT_CAR } from "../vehicle/CarCatalog";
import { configFor, lineFor } from "../vehicle/CarSpecs";
import { Sound, Volume } from "../audio/Sound";
import { carModelsReady } from "../vehicle/CarModels";
import { paintsOf } from "./Garage";
import { ChaseCamera } from "../camera/ChaseCamera";
import { ViewId, loadView, nextView, saveView } from "../camera/Views";
import { buildNeonCity } from "../city/NeonCity";
import { REFLECTED } from "../city/WetRoad";
import { Quality, loadQuality } from "./Quality";
import { RaceManager, Racer } from "../race/RaceManager";
import { AIController, randomAIPersonality } from "../ai/AIController";
import { RacingLine } from "../ai/RacingLine";
import { HUD } from "../ui/HUD";
import { PostProcessing, buffered } from "./PostProcessing";
import { SkidMarks } from "../vfx/SkidMarks";
import { TireSmoke } from "../vfx/TireSmoke";
import { Debris } from "../vfx/Debris";
import { Streaks } from "../vfx/Streaks";
import { Motion, loadMotion } from "./Settings";
import { createSoftDotTexture } from "../utils/Textures";

const AI_NAMES = ["FALCON", "VIPER", "SCORPION", "MIRAGE", "COMET", "NOVA", "ATLAS", "BLAZE", "ORION", "VERTEX", "PULSE"];
const AI_COLORS = ["#e34259", "#00a893", "#fdac35", "#8b35dd", "#b0d52c", "#32bfe5", "#ff6b40", "#d63eb0", "#22ac63", "#792bd9", "#a5d829"];
const PLAYER_COLOR = "#145acb";

/**
 * Every other car in the catalogue, shuffled so the front row differs from race to race. A grid
 * longer than the catalogue goes round again in each car's next colour.
 */
function dealRivals(count: number, playerCar: string): CarModel[] {
  const cars = CARS.filter(car => car.id !== playerCar);
  for (let i = cars.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [cars[i], cars[j]] = [cars[j], cars[i]]; }
  return Array.from({ length: count }, (_, i) => {
    const car = cars[i % cars.length], paints = paintsOf(car);
    return { ...car, paint: paints[Math.floor(i / cars.length) % paints.length] };
  });
}

const DROPLET = new THREE.Color(0.34, 0.42, 0.56);

export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly input = new InputManager();
  private readonly chaseCamera: ChaseCamera;
  private readonly postFX: PostProcessing;
  private readonly skidMarks: SkidMarks;
  private readonly tireSmoke = new TireSmoke(createSoftDotTexture());
  /** Trail each of the player's rear tyres clears through standing water. */
  private readonly wake = new SkidMarks(220, 0.9, { shade: [0.42, 0.5, 0.62], thin: 0.015, thick: 0.055 });
  private readonly streaks = new Streaks();
  private readonly debris = new Debris();
  private readonly sound?: Sound;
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
  private readonly pipe = new THREE.Vector3();
  private raceFinishedShown = false;
  private throttle = 0;
  private view: ViewId = loadView();
  private readonly city: boolean;
  private readonly countdownEl = document.getElementById("countdown")!;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly uiRoot: HTMLElement,
              private readonly track: TrackDef = DEFAULT_TRACK,
              private readonly car: CarModel = DEFAULT_CAR,
              private readonly quality: Quality = loadQuality()) {
    this.city = track.scenery === "city";
    // On a wet street a sliding tyre leaves no rubber: it wipes a dark, dull track that water soon closes over.
    this.skidMarks = this.city ? new SkidMarks(900, 4.5, { shade: [0.002, 0.003, 0.007], thin: 0.12, thick: 0.6 }) : new SkidMarks();
    if (typeof AudioContext !== "undefined") {
      const context = new AudioContext();
      this.sound = new Sound(context);
      this.sound.setPaused(true);
    }
    // Where the picture is drawn to a buffer first, only the finished one lands on the canvas, and smoothing that is wasted.
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !buffered(quality, track.scenery), powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5) * quality.renderScale);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.info.autoReset = false;
    this.renderer.shadowMap.enabled = quality.shadows && !this.city;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.1, 2200);
    this.chaseCamera = new ChaseCamera(this.camera, this.view);
    this.chaseCamera.setMotion(loadMotion());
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
    this.tireSmoke.setViewHeight(this.renderer.domElement.height);
  };

  async load(onProgress: (fraction: number, label: string) => void): Promise<void> {
    onProgress(0.05, "물리 엔진 준비 중");
    const rapier = await loadRapier();
    this.physics = new PhysicsWorld(rapier);
    onProgress(0.25, `${this.track.name} 서킷 생성 중`);
    this.path = new TrackPath(this.track);
    this.racingLine = new RacingLine(this.path);
    this.chaseCamera.keepInside = cameraBounds(this.path);
    if (!this.city) this.scene.add(buildRoadMesh(this.path));
    this.scene.add(this.skidMarks.mesh);
    this.scene.add(this.tireSmoke.points, this.streaks.lines);
    if (this.city) { this.scene.add(this.wake.mesh); this.streaks.lines.layers.enable(REFLECTED); }
    this.scene.add(this.debris.group);
    buildGroundCollider(rapier, this.physics.world, this.path);
    onProgress(0.45, this.city ? "빌딩과 네온사인 켜는 중" : "관중석과 서킷 환경 구성 중");
    this.environment = this.city
      ? await buildNeonCity(this.scene, this.path, this.renderer, this.quality)
      : await buildEnvironment(this.scene, this.path, this.renderer);
    if (this.city) this.tireSmoke.setTint("#5d6484");
    this.postFX.setGrade(this.track.theme.grade);
    onProgress(0.65, `${this.track.grid ?? 12}대의 차량 준비 중`);
    const field = this.track.grid ?? 12;
    const rivals = dealRivals(field - 1, this.car.id);
    await carModelsReady([this.car, ...rivals].map(car => car.style));
    const grid = this.buildStartGrid(field);
    const playerSlot = grid[field - 1];
    this.playerVehicle = new Vehicle(rapier, this.physics.world, this.scene, playerSlot.position, playerSlot.yawRad,
      this.car.paint.body, configFor(this.car), this.car);
    this.raceManager = new RaceManager(this.path, this.track.laps);
    this.playerRacer = this.raceManager.addRacer("player", "YOU", true, this.playerVehicle, PLAYER_COLOR);
    for (let i = 0; i < field - 1; i++) {
      const slot = grid[i], color = AI_COLORS[i];
      const shell = rivals[i];
      const vehicle = new Vehicle(rapier, this.physics.world, this.scene, slot.position, slot.yawRad,
        shell.paint.body, configFor(shell), shell, !this.quality.detailedRivals);
      const racer = this.raceManager.addRacer("ai-" + i, AI_NAMES[i], false, vehicle, color);
      const controller = new AIController(this.path, lineFor(this.racingLine, vehicle.config), racer, randomAIPersonality(i + 1),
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
    onProgress(0.9, "그래픽 준비 중");
    await this.postFX.prepare();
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
    // The boost burns bright enough to show in the road on every setting; its own light on the
    // ground lies on the road, so that part stays out.
    vehicle.meshes.root.getObjectByName("exhaust-flame")!.traverse(node => node.layers.enable(REFLECTED));
    vehicle.meshes.root.getObjectByName("spill")!.layers.disable(REFLECTED);
  }

  private setView(view: ViewId): void {
    this.view = view;
    saveView(view);
    this.chaseCamera.setView(view, this.playerVehicle);
    // The menu and the pause screen both show the current choice and may be changed from either.
    window.dispatchEvent(new CustomEvent("viewchange", { detail: view }));
  }

  chooseView(view: ViewId): void { this.setView(view); }
  setMotion(motion: Motion): void { this.chaseCamera.setMotion(motion); }
  setVolume(volume: Volume): void { this.sound?.setVolume(volume); }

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
    this.sound?.setPaused(this.paused);
    this.input.clearAll();
    this.lastFrameTime = performance.now();
  }

  setPaused(paused: boolean): void {
    if (!this.started || this.raceFinishedShown) return;
    this.paused = paused;
    this.sound?.setPaused(paused);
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
      this.listen();
    }
    if (!this.paused) this.environment.update(dt, now / 1000);
    this.renderer.info.reset();
    this.environment.beforeRender?.({ camera: this.camera, player: this.playerVehicle, cars: this.vehicles,
      dt: this.paused ? 0 : dt, elapsed: this.clock += this.paused ? 0 : dt });
    this.postFX.setHeat(this.pipe, this.playerVehicle.exhaustHeat(this.pipe), this.clock);
    this.postFX.render(this.started && !this.paused ? this.chaseCamera.blur : 0);
    requestAnimationFrame(this.loop);
  };

  private tick(dt: number): void {
    const playerInput = this.input.sample();
    this.throttle = Math.max(0, playerInput.throttle);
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
    this.showContact(dt);
    this.chaseCamera.update(dt, this.playerVehicle);
    this.updateHUD(dt);
    if (this.raceManager.isRaceOver) {
      this.raceFinishedShown = true;
      this.sound?.setPaused(true);
      document.body.classList.remove("racing");
      this.hud.showFinish([...this.raceManager.racers].sort((a, b) => a.rank - b.rank));
    }
  }

  /** Tells the sound what the car is doing. Runs through the countdown too, so the grid idles. */
  private listen(): void {
    if (!this.sound) return;
    const t = this.playerVehicle.telemetry, here = this.playerVehicle.position();
    let near = 0, revs = 0;
    for (const { vehicle } of this.aiEntries) {
      const close = Math.max(0, 1 - vehicle.position().distanceTo(here) / 45);
      if (close > near) { near = close; revs = vehicle.telemetry.rpmFraction; }
    }
    this.sound.update({
      revs: t.rpmFraction, throttle: this.throttle, speedKmh: t.speedKmh, boosting: t.boosting, wet: this.city,
      slide: Math.min(1, Math.max(0, t.maxSlipDeg - 9) / 25) * Math.min(1, t.speedKmh / 40),
      inside: this.view === "driver", rival: { revs, near },
    });
  }

  /** Sparks where bodywork meets concrete, and a knock to the camera when it was the player's. */
  private showContact(dt: number): void {
    const spark = new THREE.Color(), at = new THREE.Vector3(), fly = new THREE.Vector3();
    for (const vehicle of this.vehicles) {
      const hit = vehicle.consumeHit(), rub = vehicle.scrape, speed = vehicle.telemetry.speedKmh / 3.6;
      const throwSparks = (x: number, z: number, normalX: number, normalZ: number, count: number, burst: number): void => {
        const v = vehicle.linearVelocity();
        for (let i = 0; i < count; i++) {
          at.set(x + (Math.random() - 0.5) * 0.5, vehicle.position().y - 0.35 + Math.random() * 0.5, z + (Math.random() - 0.5) * 0.5);
          fly.set(v.x * 0.55 + normalX * burst * Math.random() + (Math.random() - 0.5) * 5, 1 + Math.random() * 4.5, v.z * 0.55 + normalZ * burst * Math.random() + (Math.random() - 0.5) * 5);
          this.streaks.spawn(at, fly, spark.setRGB(3.2, 1.3 + Math.random(), 0.35), 0.25 + Math.random() * 0.45);
        }
      };
      if (hit && hit.speed > 2.5) {
        throwSparks(hit.x, hit.z, hit.normalX, hit.normalZ, Math.min(34, Math.round(hit.speed * 2.2)), 7);
        if (vehicle === this.playerVehicle) {
          const f = vehicle.forwardVector();
          this.sound?.hit(Math.min(1, hit.speed / 16));
          this.chaseCamera.knock(hit.speed, hit.normalX * f.x + hit.normalZ * f.z, hit.normalX * f.z - hit.normalZ * f.x);
        }
      }
      if (rub && speed > 6 && Math.random() < dt * 45) throwSparks(rub.x, rub.z, rub.normalX, rub.normalZ, 2, 2.5);
    }
    this.streaks.update(dt);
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
      const player = vehicle === this.playerVehicle, speedKmh = vehicle.telemetry.speedKmh;
      const wet = this.city && speedKmh > 45;
      for (const wheel of vehicle.wheelContacts) {
        const key = emitter++;
        if (wet && wheel.grounded && wheel.isRear) {
          const slip = Math.min(1, wheel.slipDeg / SLIP_FULL);
          if (puffReady) this.throwWater(vehicle, wheel, slip, player);
          if (player) this.wake.emit(key, wheel.x, wheel.z, 0.11, Math.min(1, speedKmh / 160));
        }
        if (!wheel.grounded || wheel.slipDeg < SLIP_START) { this.skidMarks.breakTrail(key); continue; }
        const strength = Math.min(1, (wheel.slipDeg - SLIP_START) / (SLIP_FULL - SLIP_START));
        this.skidMarks.emit(key, wheel.x, wheel.z, this.city ? 0.15 : 0.22, strength);
        // Only the sliding rear tyres smoke, and only on the rationed frames.
        // On a wet street what comes off them is water, thrown above.
        if (puffReady && !this.city && wheel.isRear && strength > 0.15) {
          this.tireSmoke.spawn(wheel.x, wheel.y, wheel.z, strength);
        }
      }
    }
    this.skidMarks.update(dt);
    if (this.city) this.wake.update(dt);
    this.tireSmoke.update(dt);
  }

  /**
   * Water off one rear tyre. Rolling, it is a low mist drawn along behind; sliding, a sheet goes out
   * to the side the car is travelling; and now and then a wheel drops into a puddle and it bursts.
   */
  private throwWater(vehicle: Vehicle, wheel: { x: number; y: number; z: number }, slip: number, player: boolean): void {
    const v = vehicle.linearVelocity(), pace = Math.min(1, v.length() / 45), share = this.quality.spray;
    const f = vehicle.forwardVector(), left = new THREE.Vector3(f.z, 0, -f.x), centre = vehicle.position();
    const outward = Math.sign((wheel.x - centre.x) * left.x + (wheel.z - centre.z) * left.z) || 1;
    // Puddles are patches about eight metres across, in the same place every lap.
    const puddle = Math.sin(wheel.x * 0.37 + Math.sin(wheel.z * 0.23) * 2) * Math.sin(wheel.z * 0.41 + 1.7) > 0.55;
    const at = new THREE.Vector3(wheel.x, wheel.y + 0.05, wheel.z).addScaledVector(f, -0.35), fly = new THREE.Vector3();
    const way = slip > 0.3 ? Math.sign(vehicle.slide()) || outward : outward;
    // The player's own mist stays thin and low: it is between the camera and the car.
    if (Math.random() < share * (0.35 + pace * 0.5 + slip * 0.6)) {
      fly.copy(v).multiplyScalar(0.42).addScaledVector(left, way * (0.8 + slip * 5) * (0.6 + Math.random())); fly.y = 0.9 + pace + slip * 1.6;
      this.tireSmoke.spawnSpray(at, fly, (player ? 0.10 : 0.18) + slip * 0.3, 0.35 + slip * 0.55 + (player ? 0 : 0.35));
    }
    const drops = puddle || slip > 0.3 ? 1 + slip * 2 + (puddle ? 2 : 0) : 0;
    for (let i = 0; i < drops; i++) {
      if (Math.random() > share * pace) continue;
      fly.copy(v).multiplyScalar(0.5 + Math.random() * 0.2).addScaledVector(left, way * (1.5 + Math.random() * 3.5 + slip * 3));
      fly.y = 1.4 + Math.random() * (puddle ? 3.4 : 2.2);
      this.streaks.spawn(at, fly, DROPLET, 0.28 + Math.random() * 0.3);
    }
  }

  private updateHUD(dt: number): void {
    const telemetry = this.playerVehicle.telemetry;
    this.hud.update({
      speedKmh: telemetry.speedKmh, gear: telemetry.gear, rpmFraction: telemetry.rpmFraction,
      isDrifting: telemetry.isDrifting, driftScore: telemetry.driftScore,
      driftChain: telemetry.driftChain, driftScoreTotal: telemetry.driftScoreTotal,
      boostRemainingSec: telemetry.boostRemainingSec, boosting: telemetry.boosting,
      maxBoostSec: this.playerVehicle.config.drift.maxBoostSec,
      currentLapMs: this.raceManager.currentLapMs(this.playerRacer), bestLapMs: this.playerRacer.bestLapMs,
      lapNumber: this.playerRacer.highestLapFloor, totalLaps: this.track.laps,
      rank: this.playerRacer.rank, totalRacers: this.raceManager.racers.length,
      standings: [...this.raceManager.racers].sort((a, b) => a.rank - b.rank),
      damage: this.playerVehicle.damage, dt,
    });
  }
}
