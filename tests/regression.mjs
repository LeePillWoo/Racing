import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";
import ts from "typescript";

// Load project TypeScript directly without emitting test builds into src.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith(".") && context.parentURL) {
      const path = resolve(dirname(fileURLToPath(context.parentURL)), specifier);
      if (existsSync(path + ".ts")) return { url: pathToFileURL(path + ".ts").href, shortCircuit: true };
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.endsWith(".ts")) return { format: "module", shortCircuit: true, source: ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }
    }).outputText };
    return next(url, context);
  }
});
const THREE = await import("three");
const { TrackPath } = await import("../src/track/TrackPath.ts");
const { RaceManager } = await import("../src/race/RaceManager.ts");
const { loadRapier, PhysicsWorld } = await import("../src/physics/PhysicsWorld.ts");
const { Vehicle } = await import("../src/vehicle/Vehicle.ts");
// Every Vehicle builds its shell from the car models, so they have to be in before the first one.
const { CARS } = await import("../src/vehicle/CarCatalog.ts");
const { buildCarMesh, loadCarModels, modelFile } = await import("../src/vehicle/CarMesh.ts");
const CAR_STYLES = [...new Set(CARS.map(car => car.style))];
await loadCarModels(CAR_STYLES.map(style => {
  const file = readFileSync(new URL("../public/" + modelFile(style), import.meta.url));
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
}));
const { engineTorqueNm, Drivetrain, DEFAULT_DRIVETRAIN } = await import("../src/vehicle/Drivetrain.ts");
const TOP_GEAR = DEFAULT_DRIVETRAIN.forwardRatios.length;
const path = new TrackPath();
const checks = [];
function check(name, run) { run(); checks.push(name); console.log("PASS " + name); }

check("track frame and continuous projection across the start line", () => {
  assert.ok(path.frameAtDistance(0).point.distanceTo(path.frameAtDistance(path.totalLength).point) < 1e-6);
  for (const u of [-0.15, 0.15, 93.27, path.totalLength - 0.05]) {
    const frame = path.frameAtDistance(u);
    const projection = path.projectPoint(frame.point.clone().addScaledVector(frame.right, 2));
    let diff = Math.abs(projection.u - frame.u); diff = Math.min(diff, path.totalLength - diff);
    assert.ok(diff < 0.15, "projection must not quantize to a sample");
    assert.ok(frame.right.dot(new THREE.Vector3(0,1,0).cross(frame.tangent)) > 0.999);
  }
});
function fakeVehicle(u) {
  let position = path.frameAtDistance(u).point;
  return { position: () => position.clone(), setU: u => { position = path.frameAtDistance(u).point; },
    resetTo: p => { position = p.clone(); } };
}
check("grid ranking uses actual starting position", () => {
  const race = new RaceManager(path, 3);
  const back = race.addRacer("back", "Back", true, fakeVehicle(-60), "#fff");
  const front = race.addRacer("front", "Front", false, fakeVehicle(-12), "#fff");
  race.update(0);
  assert.equal(front.rank, 1); assert.equal(back.rank, 2);
});
check("laps cross the shared finish line, reverse crossings do not add laps, finish freezes time", () => {
  const race = new RaceManager(path, 3), vehicle = fakeVehicle(-12);
  const racer = race.addRacer("p", "P", true, vehicle, "#fff");
  for (let u = -10; u < path.totalLength - 2; u += 5) { vehicle.setU(u); race.update(100); }
  assert.equal(racer.highestLapFloor, 0);
  vehicle.setU(path.totalLength + 1); race.update(100);
  assert.equal(racer.highestLapFloor, 1);
  vehicle.setU(path.totalLength - 2); race.update(100);
  vehicle.setU(path.totalLength + 2); race.update(100);
  assert.equal(racer.highestLapFloor, 1);
  for (let u = path.totalLength + 7; u < path.totalLength * 3 + 6; u += 5) { vehicle.setU(u); race.update(100); }
  assert.equal(racer.finished, true); assert.equal(racer.lapTimesMs.length, 3);
  const frozen = race.currentLapMs(racer); race.update(5000);
  assert.equal(race.currentLapMs(racer), frozen);
});
check("off-track teleport does not award race progress", () => {
  const race = new RaceManager(path, 3), vehicle = fakeVehicle(-12);
  const racer = race.addRacer("p", "P", true, vehicle, "#fff");
  vehicle.setU(300); race.update(16);
  assert.ok(Math.abs(racer.distanceTraveled + 12) < 0.1);
});
check("same-frame finish uses crossing time instead of registration order", () => {
  const race = new RaceManager(path, 1);
  const late = race.addRacer("late", "Late", false, fakeVehicle(-2), "#fff");
  const early = race.addRacer("early", "Early", false, fakeVehicle(-1), "#fff");
  late.distanceTraveled = path.totalLength - 2; early.distanceTraveled = path.totalLength - 1;
  late.vehicle.setU(1); early.vehicle.setU(2); race.update(100);
  assert.equal(early.finishOrder, 1); assert.equal(late.finishOrder, 2);
});

const rapier = await loadRapier();
const physics = new PhysicsWorld(rapier);
physics.world.createCollider(rapier.ColliderDesc.cuboid(1000, 0.5, 1000).setTranslation(0, -0.5, 0));
const car = new Vehicle(rapier, physics.world, new THREE.Scene(), new THREE.Vector3(0, 1.15, 0), 0, "#145acb");
const idle = { throttle: 0, brake: 0, steer: 0, handbrake: false, resetRequested: false, cameraToggleRequested: false };
function simulate(seconds, input = idle) {
  for (let i = 0; i < seconds * 120; i++) physics.step(1/120, dt => car.physicsStep(dt, input));
}
simulate(1);
check("suspension settles above ground with wheel contact", () => {
  assert.ok(car.position().y > 0.6 && car.position().y < 1.4);
  assert.ok(car.controller.wheelIsInContact(0));
});
simulate(3, { ...idle, throttle: 1 });
check("throttle accelerates forward", () => { assert.ok(car.telemetry.forwardSpeedMs > 10); });
const gearAfter3s = car.telemetry.gear;
simulate(12, { ...idle, throttle: 1 });
console.log(JSON.stringify({ topSpeedMs: car.telemetry.forwardSpeedMs, gear: car.telemetry.gear, rpm: Math.round(car.telemetry.rpm) }));
check("gearbox reaches top gear and drag caps it short of the limiter", () => {
  assert.ok(Number(gearAfter3s) >= 2, "gear after 3s: " + gearAfter3s);
  // Every ratio must be usable: if the car cannot pull top gear against drag it is a dead gear.
  assert.equal(car.telemetry.gear, String(TOP_GEAR), "must reach top gear at full throttle");
  assert.ok(car.telemetry.forwardSpeedMs > 40, "top speed: " + car.telemetry.forwardSpeedMs);
  assert.ok(car.telemetry.rpmFraction < 0.95, "top speed should be set by drag, not by the limiter");
});
car.resetTo(new THREE.Vector3(0, 0, 0), 0); simulate(1);
check("reset returns the gearbox to first", () => { assert.equal(car.telemetry.gear, "1"); });
simulate(3, { ...idle, throttle: 1 });
simulate(1, { ...idle, throttle: 1, steer: 0.45 });
check("right steering turns toward the car's right (negative X)", () => { assert.ok(car.forwardVector().x < -0.05); });
car.resetTo(new THREE.Vector3(0,0,0), 0); simulate(1);
simulate(3, { ...idle, brake: 1 });
check("reverse continues beyond the former 0.6 m/s cutoff", () => {
  assert.ok(car.telemetry.forwardSpeedMs < -2, "reverse speed: " + car.telemetry.forwardSpeedMs);
});
simulate(2, { ...idle, throttle: 1 });
check("throttle brakes reverse before moving forward", () => { assert.ok(car.telemetry.forwardSpeedMs > 0); });
car.body.addTorque({ x: 0, y: 1000, z: 0 }, true);
car.resetTo(new THREE.Vector3(0,0,0), 0); simulate(1);
check("reset clears accumulated torque, velocity and steering", () => {
  assert.ok(Math.abs(car.body.angvel().y) < 0.01);
  assert.ok(Math.abs(car.controller.wheelSteering(0)) < 0.001);
});
check("physics cannot accumulate an unbounded catch-up backlog", () => {
  assert.ok(physics.step(5, () => {}) <= 8 / 120 + 1e-8);
  assert.equal(physics.step(0, () => {}), 0);
});
physics.world.free();

check("torque curve peaks mid-range and the limiter cuts drive at the redline", () => {
  const peak = engineTorqueNm(DEFAULT_DRIVETRAIN.redlineRpm * 0.55, DEFAULT_DRIVETRAIN);
  assert.ok(Math.abs(peak - DEFAULT_DRIVETRAIN.peakTorqueNm) < 1e-6);
  assert.ok(engineTorqueNm(DEFAULT_DRIVETRAIN.idleRpm, DEFAULT_DRIVETRAIN) < peak);
  assert.ok(engineTorqueNm(DEFAULT_DRIVETRAIN.redlineRpm * 0.9, DEFAULT_DRIVETRAIN) < peak);
  assert.equal(engineTorqueNm(DEFAULT_DRIVETRAIN.redlineRpm, DEFAULT_DRIVETRAIN), 0);
});
check("each gear delivers less force than the one below, and shifting cuts torque briefly", () => {
  const forceInGear = [];
  for (let gear = 1; gear <= TOP_GEAR; gear++) {
    const box = new Drivetrain(DEFAULT_DRIVETRAIN, 0.46);
    // Walk the speed up until the box settles in the gear we want to measure.
    let speed = 1, force = 0;
    for (let i = 0; i < 40000 && box.gearIndex < gear; i++) { force = box.update(1 / 120, speed, 1, false); speed += 0.02; }
    for (let i = 0; i < 60; i++) force = box.update(1 / 120, speed, 1, false);
    assert.equal(box.gearIndex, gear, "expected to reach gear " + gear);
    forceInGear.push(force);
  }
  for (let i = 1; i < forceInGear.length; i++) {
    assert.ok(forceInGear[i] < forceInGear[i - 1], "gear " + (i + 1) + " must pull less than gear " + i);
  }
  const shifting = new Drivetrain(DEFAULT_DRIVETRAIN, 0.46);
  shifting.update(1 / 120, 3, 1, false);
  assert.ok(shifting.update(1 / 120, 3, 1, true) === 0 && shifting.isShifting, "clutch must open on a gear change");
});

const { DriftSystem, DEFAULT_DRIFT } = await import("../src/vehicle/DriftSystem.ts");
const deg = d => (d * Math.PI) / 180;
check("a held slide banks a score and pays out boost, a spin forfeits it", () => {
  const drift = new DriftSystem(DEFAULT_DRIFT);
  for (let i = 0; i < 210; i++) drift.update(1 / 60, 0, 30, true, true);
  for (let i = 0; i < 180; i++) drift.update(1 / 60, deg(30), 30, true);
  assert.ok(drift.state.active && drift.state.score > 0);
  assert.ok(drift.state.chain > 1, "a sustained drift must build a chain multiplier");
  for (let i = 0; i < 60; i++) drift.update(1 / 60, deg(1), 30, true);
  assert.ok(!drift.state.active && drift.state.bankedScore > 0, "chain should bank on exit");
  assert.ok(drift.state.boostRemainingSec > 0 && !drift.state.boosting, "banking must store boost until requested");
  drift.update(1 / 60, 0, 30, true, true);
  assert.ok(drift.state.boosting && drift.state.boostMultiplier > 1);

  const spun = new DriftSystem(DEFAULT_DRIFT);
  for (let i = 0; i < 120; i++) spun.update(1 / 60, deg(30), 30, true);
  spun.update(1 / 60, deg(120), 30, true);
  assert.equal(spun.state.bankedScore, 0, "spinning out must forfeit the chain");
  assert.ok(!spun.state.boosting);
});
check("a brief grip recovery does not break the chain", () => {
  const drift = new DriftSystem(DEFAULT_DRIFT);
  for (let i = 0; i < 120; i++) drift.update(1 / 60, deg(30), 30, true);
  const chain = drift.state.chain;
  for (let i = 0; i < 12; i++) drift.update(1 / 60, deg(2), 30, true); // 0.2s, inside the grace window
  assert.ok(drift.state.active, "the chain must survive a dip shorter than breakGraceSec");
  assert.equal(drift.state.chain, chain);
});

// The DriftSystem unit tests above only prove the scorer reacts to slip angles. This one proves
// the car can actually produce them: with unlimited tyre friction it carved impossible arcs and
// the rear never stepped out, so drifting was unreachable no matter what the scorer did.
const driftPhysics = new PhysicsWorld(rapier);
driftPhysics.world.createCollider(rapier.ColliderDesc.cuboid(3000, 0.5, 3000).setTranslation(0, -0.5, 0));
const driftCar = new Vehicle(rapier, driftPhysics.world, new THREE.Scene(), new THREE.Vector3(0, 1.15, 0), 0, "#fff");
const driveFor = (seconds, input, onStep) => {
  const merged = { ...idle, ...input };
  for (let i = 0; i < seconds * 120; i++) {
    driftPhysics.step(1 / 120, dt => driftCar.physicsStep(dt, merged));
    onStep?.(merged);
  }
};
/** Signed body slip: positive means the nose points left of travel, so the rear is out to the right. */
const bodySlipDeg = () => {
  const v = driftCar.linearVelocity();
  if (v.length() < 1) return 0;
  const fwd = driftCar.forwardVector();
  const rightW = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
  return (Math.atan2(v.dot(rightW), v.dot(fwd)) * 180) / Math.PI;
};

driveFor(4.5, { throttle: 1 });
let gripSlipPeak = 0, gripDriftFrames = 0;
driveFor(3, { throttle: 0.55, steer: 0.5 }, () => {
  gripSlipPeak = Math.max(gripSlipPeak, driftCar.telemetry.maxSlipDeg);
  if (driftCar.telemetry.isDrifting) gripDriftFrames++;
});
const gripCornerSpeed = driftCar.telemetry.speedKmh;
check("cornering on the limit grips instead of sliding", () => {
  assert.ok(gripDriftFrames === 0, "steady cornering must not register as a drift");
  assert.ok(gripSlipPeak < 6, "rear slip while gripping: " + gripSlipPeak.toFixed(1) + " deg");
  assert.ok(gripCornerSpeed > 80, "a grip corner should hold speed, got " + gripCornerSpeed.toFixed(0) + " km/h");
});

driftCar.resetTo(new THREE.Vector3(0, 0, 0), 0);
driveFor(4.5, { throttle: 1 });
driveFor(0.5, { throttle: 0.5, steer: 0.8, handbrake: true });
let driftFrames = 0, peakSlip = 0;
// Boost is granted the moment the chain banks and then burns down, so watch the peak across the
// whole run rather than whatever happens to be left at the end.
let peakBoost = 0;
const watchBoost = () => { peakBoost = Math.max(peakBoost, driftCar.telemetry.boostRemainingSec); };
// A driver catching the slide: counter-steer in proportion to how far the car has rotated.
driveFor(2.5, { throttle: 0.8 }, merged => {
  merged.steer = Math.max(-1, Math.min(1, bodySlipDeg() / 22));
  peakSlip = Math.max(peakSlip, Math.abs(bodySlipDeg()));
  if (driftCar.telemetry.isDrifting) driftFrames++;
  watchBoost();
});
const midDriftSpeed = driftCar.telemetry.speedKmh;
driveFor(1.5, { throttle: 0.8 }, watchBoost);
const driftTelemetry = driftCar.telemetry;
console.log(JSON.stringify({ peakSlip: +peakSlip.toFixed(1), driftFrames,
  banked: Math.round(driftTelemetry.driftScoreTotal), peakBoost: +peakBoost.toFixed(2),
  midDriftSpeed: Math.round(midDriftSpeed) }));
check("the handbrake produces a scoring slide that can be caught and pays out boost", () => {
  assert.ok(driftFrames > 60, "the car barely drifted: " + driftFrames + " frames");
  assert.ok(peakSlip > 15, "peak slide angle only " + peakSlip.toFixed(1) + " deg");
  assert.ok(driftTelemetry.driftScoreTotal > 0, "a caught drift must bank a score");
  assert.ok(peakBoost > 0.5, "a banked drift should be worth a real push, got " + peakBoost.toFixed(2) + "s");
  // A slide that scrubs the car to a standstill is a spin, not a drift worth chaining.
  assert.ok(midDriftSpeed > 45, "drift scrubbed too much speed: " + midDriftSpeed.toFixed(0) + " km/h");
});
driftPhysics.world.free();

const { RacingLine, DEFAULT_RACING_LINE_OPTIONS } = await import("../src/ai/RacingLine.ts");
const { ROAD_HALF_WIDTH } = await import("../src/track/TrackPath.ts");
const racingLine = new RacingLine(path);
check("the racing line stays on the road and its speed profile brakes for corners", () => {
  let maxOffCenter = 0;
  for (const point of racingLine.getPoints()) {
    maxOffCenter = Math.max(maxOffCenter, path.projectPoint(point).distance);
  }
  assert.ok(maxOffCenter <= DEFAULT_RACING_LINE_OPTIONS.maxOffset + 0.5, "line strays off the road: " + maxOffCenter);
  assert.ok(maxOffCenter < ROAD_HALF_WIDTH);
  assert.ok(maxOffCenter > 2, "a line that never leaves the centerline is not a racing line");

  const speeds = [];
  for (let u = 0; u < path.totalLength; u += 5) speeds.push(racingLine.speedLimitAt(u));
  const slowest = Math.min(...speeds), fastest = Math.max(...speeds);
  assert.ok(slowest < fastest * 0.75, "profile must slow well below top speed somewhere");
  assert.ok(slowest >= DEFAULT_RACING_LINE_OPTIONS.minSpeedMs - 1e-6);

  // The profile must be physically reachable: no step between samples may exceed braking limits.
  const spacing = path.totalLength / DEFAULT_RACING_LINE_OPTIONS.sampleCount;
  for (let u = 0; u < path.totalLength; u += spacing) {
    const here = racingLine.speedLimitAt(u), next = racingLine.speedLimitAt(u + spacing);
    const reachable = Math.sqrt(next * next + 2 * DEFAULT_RACING_LINE_OPTIONS.brakeDecelMs2 * spacing);
    assert.ok(here <= reachable + 0.2, "unbrakeable step at u=" + u);
  }
});

const { SkidMarks } = await import("../src/vfx/SkidMarks.ts");
const { TireSmoke } = await import("../src/vfx/TireSmoke.ts");
check("skid marks lay a trail, break when the wheel grips, and fade away", () => {
  const marks = new SkidMarks(64, 2);
  const liveVertices = () => {
    const c = marks.mesh.geometry.attributes.color.array;
    let n = 0;
    for (let i = 3; i < c.length; i += 4) if (c[i] > 0.01) n++;
    return n;
  };
  assert.equal(liveVertices(), 0);
  for (let i = 0; i < 10; i++) marks.emit(0, i * 0.5, 0, 0.2, 1);
  const laid = liveVertices();
  assert.ok(laid > 0, "a sliding wheel must leave a mark");

  // A gap in emission must break the ribbon rather than bridging it with one long quad.
  marks.update(0.3);
  const beforeJump = marks.mesh.geometry.attributes.position.array.slice();
  marks.emit(0, 400, 400, 0.2, 1);
  assert.deepEqual([...marks.mesh.geometry.attributes.position.array], [...beforeJump],
    "restarting after a break must not draw a quad across the gap");

  // Alpha is recomputed from the laid-down value, so fading must not compound frame to frame.
  const fresh = new SkidMarks(64, 2);
  for (let i = 0; i < 6; i++) fresh.emit(0, i * 0.5, 0, 0.2, 1);
  const alphaAt = () => fresh.mesh.geometry.attributes.color.array[3];
  fresh.update(0.5);
  const halfway = alphaAt();
  assert.ok(halfway > 0.4, "a mark should still be dark a quarter of the way through its life");
  for (let i = 0; i < 40; i++) fresh.update(0.05);
  assert.ok(alphaAt() < halfway, "marks must fade with age");
  for (let i = 0; i < 40; i++) fresh.update(0.05);
  assert.ok(alphaAt() <= 0.01, "marks must eventually clear: " + alphaAt());
});
check("tyre smoke spawns, thins out, and recycles its pool", () => {
  const smoke = new TireSmoke(new THREE.Texture(), 8);
  const alphas = smoke.points.geometry.attributes.alpha.array;
  const live = () => [...alphas].filter(a => a > 0.01).length;
  for (let i = 0; i < 4; i++) smoke.spawn(i, 0.2, 0, 1);
  smoke.update(1 / 60);
  assert.equal(live(), 4);
  const firstAlpha = alphas[0];
  const firstY = smoke.points.geometry.attributes.position.array[1];
  smoke.update(0.4);
  assert.ok(smoke.points.geometry.attributes.position.array[1] > firstY, "puffs should rise");
  assert.ok(alphas[0] < firstAlpha, "puffs should thin out as they age");
  for (let i = 0; i < 60; i++) smoke.update(0.05);
  assert.equal(live(), 0, "expired puffs must free their slots");
  // Overfilling must wrap rather than grow the pool.
  for (let i = 0; i < 20; i++) smoke.spawn(i, 0.2, 0, 1);
  assert.equal(alphas.length, 8);
});

const { AIController, randomAIPersonality } = await import("../src/ai/AIController.ts");
const { buildGroundCollider } = await import("../src/track/TrackColliders.ts");
const circuitPhysics = new PhysicsWorld(rapier);
buildGroundCollider(rapier, circuitPhysics.world, path);
const spawn = path.frameAtDistance(-12);
spawn.point.y = 1.15;
const aiCar = new Vehicle(rapier, circuitPhysics.world, new THREE.Scene(), spawn.point,
  Math.atan2(spawn.tangent.x, spawn.tangent.z), "#b0d52c");
const race = new RaceManager(path, 3);
const aiRacer = race.addRacer("ai", "AI", false, aiCar, "#b0d52c");
let recoveries = 0;
const ai = new AIController(path, racingLine, aiRacer, randomAIPersonality(1), race.racers,
  r => { recoveries++; race.resetRacerToTrack(r); });
let lapFrames = 0;
for (let i = 0; i < 120 * 60 && aiRacer.highestLapFloor < 1; i++) {
  const input = ai.sample(1 / 60);
  circuitPhysics.step(1 / 60, dt => aiCar.physicsStep(dt, input));
  race.update(1000 / 60);
  lapFrames++;
}
const lapSeconds = lapFrames / 60;
console.log(JSON.stringify({ aiLaps: aiRacer.highestLapFloor, recoveries, lapSeconds: Number(lapSeconds.toFixed(2)),
  avgSpeedKmh: Number(((path.totalLength / lapSeconds) * 3.6).toFixed(1)), speed: aiCar.telemetry.speedKmh }));
check("AI completes a circuit with track barriers", () => { assert.ok(aiRacer.highestLapFloor >= 1); assert.ok(recoveries < 5); });
check("AI laps at a competitive pace on the racing line", () => {
  assert.ok(recoveries === 0, "a clean lap should need no recovery, got " + recoveries);
  const avgSpeedMs = path.totalLength / lapSeconds;
  assert.ok(avgSpeedMs > 24, "average lap speed too slow: " + avgSpeedMs.toFixed(1) + " m/s");
});
// A full grid, because every AI bug that mattered only showed up in traffic: cars aiming past
// the kerb, and cars wedging together and shuffling round the lap at walking pace.
const { DEFAULT_VEHICLE_CONFIG } = await import("../src/vehicle/VehicleConfig.ts");
const packPhysics = new PhysicsWorld(rapier);
buildGroundCollider(rapier, packPhysics.world, path);
const packScene = new THREE.Scene();
const packRace = new RaceManager(path, 1);
const pack = [];
let packRecoveries = 0;
for (let i = 0; i < 8; i++) {
  const frame = path.frameAtDistance(-12 - Math.floor(i / 2) * 9 - (i % 2) * 2);
  const position = frame.point.clone().addScaledVector(frame.right, (i % 2 === 0 ? -1 : 1) * 3.1);
  position.y = DEFAULT_VEHICLE_CONFIG.spawnHeight;
  const vehicle = new Vehicle(rapier, packPhysics.world, packScene, position,
    Math.atan2(frame.tangent.x, frame.tangent.z), "#fff");
  pack.push({ vehicle, racer: packRace.addRacer("p" + i, "P" + i, false, vehicle, "#fff") });
}
pack.forEach((entry, i) => {
  entry.personality = randomAIPersonality(i + 1);
  entry.driftFrames = 0;
  entry.handbrakeFrames = 0;
  entry.controller = new AIController(path, racingLine, entry.racer, entry.personality,
    packRace.racers, r => { packRecoveries++; packRace.resetRacerToTrack(r); });
});
const held = { ...idle, handbrake: true };
for (let i = 0; i < 100; i++) packPhysics.step(1 / 120, dt => pack.forEach(e => e.vehicle.physicsStep(dt, held)));
let packFrames = 0;
for (; packFrames < 60 * 100 && packRace.racers.some(r => r.highestLapFloor < 1); packFrames++) {
  const inputs = pack.map(e => e.controller.sample(1 / 60));
  packPhysics.step(1 / 60, dt => pack.forEach((e, i) => e.vehicle.physicsStep(dt, inputs[i])));
  packRace.update(1000 / 60);
  pack.forEach((e, i) => {
    if (inputs[i].handbrake) e.handbrakeFrames++;
    if (e.vehicle.telemetry.isDrifting) e.driftFrames++;
  });
}
const packLaps = packRace.racers.map(r => (r.lapTimesMs[0] ?? Infinity) / 1000);
console.log(JSON.stringify({ packFinished: packLaps.filter(Number.isFinite).length, packRecoveries,
  packFastest: Math.min(...packLaps).toFixed(2), packSlowest: Math.max(...packLaps).toFixed(2) }));
check("a full grid races a lap without wedging into a crawling pile-up", () => {
  assert.equal(packLaps.filter(Number.isFinite).length, pack.length, "every car must complete the lap");
  // Cars that lock together still roll along at a few m/s, so a lap time far off the pace is the
  // symptom to guard against, not a car sitting at zero.
  assert.ok(Math.max(...packLaps) < 75, "slowest lap in traffic: " + Math.max(...packLaps).toFixed(1) + "s");
  assert.ok(packRecoveries <= 8, "too many recoveries needed: " + packRecoveries);
});

// The field used to run identical lines at identical speeds. Guard the thing that fixed it:
// distinct styles that actually reach the controls, not just distinct numbers in a struct.
const styles = pack.map(e => e.personality.archetype);
const slidersOnGrid = pack.filter(e => e.handbrakeFrames > 0);
console.log(JSON.stringify({ styles: [...new Set(styles)].sort(),
  handbrakeUsers: slidersOnGrid.length,
  driftSeconds: pack.map(e => +(e.driftFrames / 60).toFixed(1)) }));
check("the grid fields visibly different driving styles", () => {
  assert.ok(new Set(styles).size >= 4, "only " + new Set(styles).size + " styles across " + pack.length + " cars");
  assert.ok(slidersOnGrid.length >= 1, "no driver ever reached for the handbrake");
  assert.ok(slidersOnGrid.length < pack.length, "every driver drifting is as uniform as none doing it");
  assert.ok(slidersOnGrid.every(e => e.driftFrames > 0), "a handbrake stab should actually break traction");
});
packPhysics.world.free();

const barrierFrame = path.frameAtDistance(40);
aiCar.resetTo(barrierFrame.point.clone().addScaledVector(barrierFrame.right, 10), Math.PI / 2);
for (let i = 0; i < 240; i++) circuitPhysics.step(1 / 120, dt => aiCar.physicsStep(dt, { ...idle, throttle: 1 }));
check("trackside barrier stops a car instead of allowing passage", () => { assert.ok(path.projectPoint(aiCar.position()).distance < 13.6); });
circuitPhysics.world.free();

// A brush should preserve the race, while a square hit should make room to steer again
// without launching the car back across the road.
function crashIntoBarrier(angleDeg) {
  const world = new PhysicsWorld(rapier);
  buildGroundCollider(rapier, world.world, path);
  const frame = path.frameAtDistance(60);
  const spawn = frame.point.clone();
  spawn.y = DEFAULT_VEHICLE_CONFIG.spawnHeight;
  const car = new Vehicle(rapier, world.world, new THREE.Scene(), spawn,
    Math.atan2(frame.tangent.x, frame.tangent.z) + (angleDeg * Math.PI) / 180, "#fff");
  let approach = 0, rebound = 0, hit = false, since = 0, minOffAfter = Infinity, contactOffset = 0;
  for (let i = 0; i < 12 * 120; i++) {
    // Release the throttle on contact, so this measures the bounce and not the engine pushing
    // the car back into the wall.
    world.step(1 / 120, dt => car.physicsStep(dt, hit ? idle : { ...idle, throttle: 1 }));
    const speed = car.linearVelocity().length();
    const off = path.projectPoint(car.position()).distance;
    if (!hit) {
      const impact = car.consumeImpact();
      if (impact > 0) { hit = true; approach = Math.max(speed, impact); contactOffset = off; }
    } else if (++since > 30) {
      rebound = Math.max(rebound, speed);
      minOffAfter = Math.min(minOffAfter, off);
      if (since > 2.5 * 120) break;
    }
  }
  world.world.free();
  assert.ok(hit, "car must actually contact the barrier");
  return { approach, rebound, minOffAfter, escape: contactOffset - minOffAfter, kept: rebound / Math.max(approach, 0.01) };
}
const graze = crashIntoBarrier(15);
const square = crashIntoBarrier(90);
console.log(JSON.stringify({
  graze: { approach: +graze.approach.toFixed(1), kept: +graze.kept.toFixed(2) },
  square: { approach: +square.approach.toFixed(1), kept: +square.kept.toFixed(2), minOffAfter: +square.minOffAfter.toFixed(1) },
}));
check("barrier contact deflects the car instead of stopping the run", () => {
  assert.ok(graze.kept > 0.85, "a glancing hit scrubbed too much speed, kept " + (graze.kept * 100).toFixed(0) + "%");
  assert.ok(square.kept > 0.03 && square.kept < 0.45, "a square hit needs a short rebound, kept " + (square.kept * 100).toFixed(0) + "%");
  assert.ok(square.escape > 0.4 && square.escape < 3.5, "a square hit must clear the barrier without crossing the road: " + square.escape.toFixed(1) + "m");
});

// Use real solver contacts and prescribed entry speeds so these bounds still cover a
// boost-speed crash if acceleration, track geometry, or the camera changes later.
function measureFlatWallCrash(entrySpeed, driveOut = false, boost = false) {
  const physics = new PhysicsWorld(rapier);
  physics.world.createCollider(rapier.ColliderDesc.cuboid(500, 0.5, 500).setTranslation(0, -0.5, 0));
  const wall = physics.world.createCollider(rapier.ColliderDesc.cuboid(100, 1, 0.25)
    .setTranslation(0, 1, 10).setFriction(0.04)
    .setFrictionCombineRule(rapier.CoefficientCombineRule.Min)
    .setRestitution(0.1).setRestitutionCombineRule(rapier.CoefficientCombineRule.Min));
  const yaw = driveOut ? Math.PI / 4 : 0;
  const car = new Vehicle(rapier, physics.world, new THREE.Scene(), new THREE.Vector3(0, 1.15, 0), yaw, "#fff");
  for (let i = 0; i < 100; i++) physics.step(1 / 120, dt => car.physicsStep(dt, idle));
  car.body.setLinvel({ x: Math.sin(yaw) * entrySpeed, y: 0, z: Math.cos(yaw) * entrySpeed }, true);
  let contactPosition = null, framesAfterHit = 0, peakRebound = 0, maxEscape = 0, peakYawRate = 0, recoveryYawRate = 0;
  for (let i = 0; i < 6 * 120; i++) {
    const input = driveOut ? { ...idle, throttle: 1, boost, steer: contactPosition ? -1 : 0 } : idle;
    physics.step(1 / 120, dt => car.physicsStep(dt, input));
    if (!contactPosition) {
      physics.world.contactPair(car.body.collider(0), wall, manifold => {
        if (manifold.numSolverContacts() > 0) contactPosition = car.position();
      });
    }
    if (contactPosition) {
      peakRebound = Math.max(peakRebound, -car.linearVelocity().z);
      maxEscape = Math.max(maxEscape, contactPosition.z - car.position().z);
      peakYawRate = Math.max(peakYawRate, Math.abs(car.yawRate()));
      if (framesAfterHit >= 12) recoveryYawRate = Math.max(recoveryYawRate, Math.abs(car.yawRate()));
      if (++framesAfterHit >= (driveOut ? 3 : 2) * 120) break;
    }
  }
  assert.ok(contactPosition, "car never reached the wall at " + entrySpeed + " m/s");
  const result = { entrySpeed, peakRebound, maxEscape, peakYawRate, recoveryYawRate,
    alongWall: car.position().x - contactPosition.x, finalSpeed: car.linearVelocity().length() };
  physics.world.free();
  return result;
}
const flatWallHits = [3, 15, 35, 55].map(speed => measureFlatWallCrash(speed));
console.log(JSON.stringify({ flatWallHits }));
check("wall rebounds stay short at ordinary and boost speeds", () => {
  for (const hit of flatWallHits) {
    assert.ok(hit.peakRebound > 0.7, "impact must create separation: " + JSON.stringify(hit));
    assert.ok(hit.peakRebound < 7, "impact launched the car too quickly: " + JSON.stringify(hit));
    assert.ok(hit.maxEscape > 0.4 && hit.maxEscape < 3.5, "rebound must clear the wall without crossing the road: " + JSON.stringify(hit));
    assert.ok(hit.peakYawRate < 0.5, "a square hit should not spin the car: " + JSON.stringify(hit));
  }
});
const poweredWallHits = [false, true].map(boost => ({ boost, ...measureFlatWallCrash(35, true, boost) }));
console.log(JSON.stringify({ poweredWallHits }));
check("holding throttle or boost after a wall hit still permits steering away", () => {
  for (const hit of poweredWallHits) {
    assert.ok(hit.maxEscape > 0.4, "powered contact pinned the car: " + JSON.stringify(hit));
    assert.ok(hit.alongWall > 4 && hit.finalSpeed > 4, "steering must resume useful travel after contact: " + JSON.stringify(hit));
    assert.ok(hit.recoveryYawRate < 2.5, "powered contact should remain controllable after the initial knock: " + JSON.stringify(hit));
  }
});


check("manual boost accelerates, depletes, recharges and respects braking", () => {
  const measure = boost => {
    const physics = new PhysicsWorld(rapier);
    physics.world.createCollider(rapier.ColliderDesc.cuboid(500, 0.5, 500).setTranslation(0, -0.5, 0));
    const car = new Vehicle(rapier, physics.world, new THREE.Scene(), new THREE.Vector3(0, 1.15, 0), 0, "#fff");
    for (let i = 0; i < 100; i++) physics.step(1 / 120, dt => car.physicsStep(dt, idle));
    for (let i = 0; i < 240; i++) physics.step(1 / 120, dt => car.physicsStep(dt, { ...idle, throttle: 1, boost }));
    const speed = car.telemetry.forwardSpeedMs;
    physics.step(1 / 60, dt => car.physicsStep(dt, { ...idle, brake: 1, boost: true }));
    assert.equal(car.telemetry.boosting, false);
    physics.world.free();
    return speed;
  };
  const normal = measure(false), boosted = measure(true);
  assert.ok(boosted > normal * 1.25, "boost should provide a clear acceleration advantage: " + boosted + " vs " + normal);
  const tank = new DriftSystem();
  for (let i = 0; i < 240; i++) tank.update(1 / 60, 0, 20, true, true);
  assert.equal(tank.state.boostRemainingSec, 0);
  assert.equal(tank.state.boosting, false);
  for (let i = 0; i < 180; i++) tank.update(1 / 60, 0, 20, true, false);
  assert.ok(tank.state.boostRemainingSec > 0.5);
  assert.equal(tank.state.boosting, false);
});
check("head-on cars rebound and can drive again", () => {
  const physics = new PhysicsWorld(rapier);
  physics.world.createCollider(rapier.ColliderDesc.cuboid(500, 0.5, 500).setTranslation(0, -0.5, 0));
  const cars = [0, 1].map(i => new Vehicle(rapier, physics.world, new THREE.Scene(), new THREE.Vector3(0, 1.15, i * 20), i * Math.PI, "#fff"));
  for (let i = 0; i < 100; i++) physics.step(1 / 120, dt => cars.forEach(c => c.physicsStep(dt, idle)));
  cars[0].body.setLinvel({ x: 0, y: 0, z: 18 }, true);
  cars[1].body.setLinvel({ x: 0, y: 0, z: -18 }, true);
  let bounced = false, peakRebound = 0;
  for (let i = 0; i < 120; i++) {
    physics.step(1 / 120, dt => cars.forEach(c => c.physicsStep(dt, idle)));
    if (cars[0].linearVelocity().z < -2 && cars[1].linearVelocity().z > 2) bounced = true;
    peakRebound = Math.max(peakRebound, -cars[0].linearVelocity().z, cars[1].linearVelocity().z);
  }
  assert.ok(bounced, "both cars must separate after the impact");
  assert.ok(peakRebound < 7, "car-to-car impact should not throw both cars down the road: " + peakRebound.toFixed(1) + " m/s");
  // Let the throttle brake the backward rebound, then build forward speed again.
  for (let i = 0; i < 240; i++) physics.step(1 / 120, dt => cars.forEach((car, index) =>
    car.physicsStep(dt, index === 0 ? { ...idle, throttle: 1, steer: 1 } : idle)));
  const finalSpeed = cars[0].telemetry.forwardSpeedMs;
  console.log(JSON.stringify({ carCollision: { peakRebound, finalSpeed } }));
  assert.ok(finalSpeed > 2, "car should accelerate and steer after contact: " + finalSpeed.toFixed(1) + " m/s");
  physics.world.free();
});

check("handbrake locks rear wheel visuals and rapidly slows even against throttle", () => {
  const physics = new PhysicsWorld(rapier);
  physics.world.createCollider(rapier.ColliderDesc.cuboid(500, 0.5, 500).setTranslation(0, -0.5, 0));
  const car = new Vehicle(rapier, physics.world, new THREE.Scene(), new THREE.Vector3(0, 1.15, 0), 0, "#fff");
  const step = (count, input) => { for (let i = 0; i < count; i++) physics.step(1 / 120, dt => car.physicsStep(dt, { ...idle, ...input })); car.syncVisuals(); };
  step(100, {}); step(480, { throttle: 1 });
  const before = car.linearVelocity().length();
  const rear = car.meshes.wheels[2].quaternion.clone();
  const front = car.meshes.wheels[0].quaternion.clone();
  step(120, { throttle: 1, handbrake: true, boost: true });
  const after = car.linearVelocity().length();
  assert.ok(before - after > 10, "handbrake must shed over 36 km/h in one second: " + before + " -> " + after);
  assert.ok(rear.angleTo(car.meshes.wheels[2].quaternion) < 1e-6, "rear wheels must stay locked");
  assert.ok(front.angleTo(car.meshes.wheels[0].quaternion) > 0.01, "front wheels must keep rolling");
  assert.equal(car.telemetry.boosting, false);
  assert.ok(car.wheelContacts[2].grounded && car.wheelContacts[2].slipDeg > 9, "locked tyres must emit marks and smoke even while braking straight");
  step(20, { throttle: 1 });
  assert.ok(rear.angleTo(car.meshes.wheels[2].quaternion) > 0.01, "rear wheels must resume rolling on release");
  step(600, { handbrake: true, throttle: 1 });
  assert.ok(car.linearVelocity().length() < 0.3, "holding the handbrake must stop and hold the car");
  physics.world.free();
});
check("stronger boost lifts the nose while rear tyres remain planted and settles on release", () => {
  const physics = new PhysicsWorld(rapier);
  physics.world.createCollider(rapier.ColliderDesc.cuboid(500, 0.5, 500).setTranslation(0, -0.5, 0));
  const car = new Vehicle(rapier, physics.world, new THREE.Scene(), new THREE.Vector3(0, 1.15, 0), 0, "#fff");
  const step = (count, boost) => { for (let i = 0; i < count; i++) physics.step(1 / 120, dt => car.physicsStep(dt, { ...idle, boost })); car.syncVisuals(); car.meshes.root.updateMatrixWorld(true); };
  step(100, false); step(120, true);
  assert.ok(car.telemetry.forwardSpeedMs > 20, "boost from rest must reach over 72 km/h within one second");
  const front = car.meshes.wheels[0].getWorldPosition(new THREE.Vector3());
  const rear = car.meshes.wheels[2].getWorldPosition(new THREE.Vector3());
  assert.ok(front.y - rear.y > 0.15 && front.y - rear.y < 0.3, "nose should rise slightly: " + (front.y - rear.y));
  assert.ok(Math.abs(rear.y - car.config.wheelRadius) < 0.08, "rear tyres should stay on the road");
  assert.ok(car.forwardVector().y === 0, "visual tilt must not destabilize physics");
  step(120, false);
  assert.ok(Math.abs(car.meshes.wheels[0].getWorldPosition(new THREE.Vector3()).y - car.meshes.wheels[2].getWorldPosition(new THREE.Vector3()).y) < 0.02);
  physics.world.free();
});
// Every circuit in the catalogue has to be geometry a car can actually get round: no corner
// tighter than the car can turn, and no barrier standing on somebody else's asphalt. The
// figure-eight only works because the crossover suppresses the walls that would seal it shut.
const { TRACKS } = await import("../src/track/TrackCatalog.ts");
const { barrierSegments, BARRIER_STEP } = await import("../src/track/RoadMesh.ts");
const layouts = TRACKS.map(def => {
  const trackPath = new TrackPath(def);
  const samples = trackPath.getSamplePoints();
  const spacing = trackPath.totalLength / samples.length;
  const step = Math.max(1, Math.round(6 / spacing));
  let minRadius = Infinity;
  for (let i = 0; i < samples.length; i++) {
    const a = samples[(i - step + samples.length) % samples.length];
    const b = samples[i];
    const c = samples[(i + step) % samples.length];
    const ab = a.distanceTo(b), bc = b.distanceTo(c), ac = a.distanceTo(c);
    const cross = (b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x);
    if (Math.abs(cross) > 1e-9) minRadius = Math.min(minRadius, (ab * bc * ac) / (2 * Math.abs(cross)));
  }
  const walls = barrierSegments(trackPath);
  const full = 2 * Math.ceil(trackPath.totalLength / BARRIER_STEP);
  let onRoad = 0;
  for (const { a, b } of walls) {
    if (trackPath.projectPoint(a).distance < def.halfWidth || trackPath.projectPoint(b).distance < def.halfWidth) onRoad++;
  }
  return { def, path: trackPath, minRadius, walls: walls.length, full, onRoad };
});
console.log(JSON.stringify(layouts.map(l => ({ id: l.def.id, length: Math.round(l.path.totalLength),
  minRadius: +l.minRadius.toFixed(1), walls: l.walls, full: l.full }))));
check("every catalogued circuit is drivable and never walls itself shut", () => {
  for (const layout of layouts) {
    assert.ok(layout.minRadius > 20, layout.def.id + " has a " + layout.minRadius.toFixed(1) + "m corner");
    assert.equal(layout.onRoad, 0, layout.def.id + " puts " + layout.onRoad + " barrier segments on its own road");
    if (layout.def.crossover) {
      assert.ok(layout.walls < layout.full, layout.def.id + " must open its barrier at the crossover");
    } else {
      assert.equal(layout.walls, layout.full, layout.def.id + " dropped barriers it should have kept");
    }
  }
});
// The decisive check: an AI car actually completes a lap of each new layout with the walls in place.
for (const layout of layouts.filter(l => l.def.id !== TRACKS[0].id)) {
  const trackPhysics = new PhysicsWorld(rapier);
  buildGroundCollider(rapier, trackPhysics.world, layout.path);
  const line = new RacingLine(layout.path);
  const gridFrame = layout.path.frameAtDistance(-12);
  gridFrame.point.y = DEFAULT_VEHICLE_CONFIG.spawnHeight;
  const trackCar = new Vehicle(rapier, trackPhysics.world, new THREE.Scene(), gridFrame.point,
    Math.atan2(gridFrame.tangent.x, gridFrame.tangent.z), "#fff");
  const trackRace = new RaceManager(layout.path, 1);
  const trackRacer = trackRace.addRacer("ai", "AI", false, trackCar, "#fff");
  let resets = 0;
  const driver = new AIController(layout.path, line, trackRacer, randomAIPersonality(2), trackRace.racers,
    r => { resets++; trackRace.resetRacerToTrack(r); });
  let frames = 0;
  for (; frames < 60 * 240 && trackRacer.highestLapFloor < 1; frames++) {
    const input = driver.sample(1 / 60);
    trackPhysics.step(1 / 60, dt => trackCar.physicsStep(dt, input));
    trackRace.update(1000 / 60);
  }
  const seconds = frames / 60;
  console.log(JSON.stringify({ id: layout.def.id, lap: trackRacer.highestLapFloor, resets,
    seconds: +seconds.toFixed(1), avgKmh: +((layout.path.totalLength / seconds) * 3.6).toFixed(1) }));
  check("AI laps " + layout.def.id + " cleanly", () => {
    assert.equal(trackRacer.highestLapFloor, 1, "never completed a lap");
    assert.ok(resets <= 2, "needed " + resets + " recoveries");
    assert.ok(layout.path.totalLength / seconds > 18, "crawled round at " + (layout.path.totalLength / seconds).toFixed(1) + " m/s");
  });
  trackPhysics.world.free();
}

// --- crash damage -----------------------------------------------------------------------
const { DamageModel, DEFAULT_DAMAGE } = await import("../src/vehicle/Damage.ts");
const FORWARD = new THREE.Vector3(0, 0, 1);
const RIGHT = new THREE.Vector3(1, 0, 0);
// A blow arriving from direction d throws the car along -d, which is the deltaV the model reads.
const hitFrom = (model, dirX, dirZ, speedLost, boosting = false) =>
  model.register(-dirX * speedLost, -dirZ * speedLost, speedLost, FORWARD, RIGHT, boosting);

check("small knocks and being shoved along do no damage at all", () => {
  const model = new DamageModel();
  assert.deepEqual(hitFrom(model, 0, 1, DEFAULT_DAMAGE.minImpactMs - 0.5), []);
  assert.equal(model.worstCorner, 0);
  // Gaining speed is an engine or a boost, never a crash, however large the velocity change.
  assert.deepEqual(model.register(0, 40, -40, FORWARD, RIGHT, false), []);
  assert.equal(model.worstCorner, 0);
});
// The rule the whole model hangs on: however hard a single impact is, it can only ever work a
// part loose. Anything else and one unlucky touch of a barrier ends the race.
check("no single impact, however violent, can detach a part", () => {
  for (const speedLost of [DEFAULT_DAMAGE.fullImpactMs, 40, 200]) {
    for (const boosting of [false, true]) {
      for (const [dx, dz] of [[0, 1], [-Math.SQRT1_2, Math.SQRT1_2], [1, 0], [0, -1]]) {
        const model = new DamageModel();
        const broken = hitFrom(model, dx, dz, speedLost, boosting);
        assert.deepEqual(broken, [], `one ${speedLost} m/s hit from (${dx},${dz}) boost=${boosting} detached ${broken}`);
        assert.equal(model.broken.size, 0);
      }
    }
  }
  assert.ok(DEFAULT_DAMAGE.maxSeverity < DEFAULT_DAMAGE.wheelBreak, "the ceiling must sit under the break point");
  assert.ok(DEFAULT_DAMAGE.maxSeverity < DEFAULT_DAMAGE.wingBreak);
});
check("a square hit works the front loose across both corners, sparing the rear", () => {
  const model = new DamageModel();
  hitFrom(model, 0, 1, DEFAULT_DAMAGE.fullImpactMs);
  assert.ok(Math.abs(model.corners[0] - model.corners[1]) < 1e-9, "both front corners must share it");
  assert.ok(model.corners[2] === 0 && model.corners[3] === 0, "the rear must be untouched");
  assert.equal(model.isLoose("front-wing"), true, "a big nose-on hit should bend the wing");
  assert.equal(model.isLoose("rear-wing"), false);
  assert.equal(model.has("front-wing"), false, "but not tear it off");
});
check("a second hit on the same corner is what finally tears the wheel off", () => {
  const model = new DamageModel();
  // Front-left in chassis terms: wheel 0 sits at -X, +Z.
  const corner = [-Math.SQRT1_2, Math.SQRT1_2];
  assert.deepEqual(hitFrom(model, corner[0], corner[1], DEFAULT_DAMAGE.fullImpactMs), []);
  assert.equal(model.isLoose("wheel-0"), true, "the first hit has to leave a visible warning");
  let broken = [];
  for (let hit = 0; hit < 4 && !model.has("wheel-0"); hit++) {
    broken = hitFrom(model, corner[0], corner[1], DEFAULT_DAMAGE.fullImpactMs);
  }
  assert.ok(model.has("wheel-0"), "repeated hits on one corner must eventually take the wheel");
  assert.ok(broken.includes("wheel-0"));
  assert.equal(model.isLoose("wheel-0"), false, "a wheel that has gone is not merely loose");
  assert.equal(model.corners[1], 0, "the far corner must still be untouched");
  assert.ok(!model.has("wheel-3"));
});
check("boost makes the same shunt hurt more", () => {
  const speedLost = DEFAULT_DAMAGE.minImpactMs +
    (DEFAULT_DAMAGE.fullImpactMs - DEFAULT_DAMAGE.minImpactMs) * 0.5;
  const lifted = new DamageModel();
  hitFrom(lifted, -Math.SQRT1_2, Math.SQRT1_2, speedLost);
  const boosted = new DamageModel();
  hitFrom(boosted, -Math.SQRT1_2, Math.SQRT1_2, speedLost, true);
  assert.ok(boosted.corners[0] > lifted.corners[0] * 1.5,
    "boost should multiply the damage: " + boosted.corners[0] + " vs " + lifted.corners[0]);
  assert.equal(lifted.isLoose("wheel-0"), false, "a half-speed shunt off boost should not even bend it");
  assert.equal(boosted.isLoose("wheel-0"), true, "the same shunt on boost should");
});
check("damage and its loose parts clear on repair", () => {
  const model = new DamageModel();
  for (let i = 0; i < 4; i++) hitFrom(model, 0, 1, 40);
  assert.ok(model.broken.size > 0);
  assert.ok(model.isLoose("wheel-0") || model.has("wheel-0"));
  model.reset();
  assert.equal(model.broken.size, 0);
  assert.equal(model.isLoose("wheel-0"), false);
  assert.equal(model.isLoose("front-wing"), false);
  assert.equal(model.worstCorner, 0);
});

// The unit tests above only prove the bookkeeping. This one proves a real car driven into a real
// barrier actually sheds parts, and that ordinary racing never does.
function crashIntoWall(entrySpeed, yawDeg) {
  const world = new PhysicsWorld(rapier);
  world.world.createCollider(rapier.ColliderDesc.cuboid(500, 0.5, 500).setTranslation(0, -0.5, 0));
  world.world.createCollider(rapier.ColliderDesc.cuboid(100, 1, 0.25).setTranslation(0, 1, 26)
    .setFriction(0.04).setFrictionCombineRule(rapier.CoefficientCombineRule.Min)
    .setRestitution(0.1).setRestitutionCombineRule(rapier.CoefficientCombineRule.Min));
  const yaw = (yawDeg * Math.PI) / 180;
  const car = new Vehicle(rapier, world.world, new THREE.Scene(), new THREE.Vector3(0, 1.15, 0), yaw, "#fff");
  for (let i = 0; i < 100; i++) world.step(1 / 120, dt => car.physicsStep(dt, idle));
  // Prescribe the entry speed rather than driving up to it, so the test states the crash it means.
  car.body.setLinvel({ x: Math.sin(yaw) * entrySpeed, y: 0, z: Math.cos(yaw) * entrySpeed }, true);
  let released = 0;
  for (let i = 0; i < 4 * 120; i++) {
    world.step(1 / 120, dt => car.physicsStep(dt, idle));
    car.syncVisuals();
    released += car.consumeBrokenParts().length;
  }
  const parts = ["wheel-0", "wheel-1", "wheel-2", "wheel-3", "front-wing", "rear-wing"];
  const result = { released, broken: [...car.damage.broken].sort(),
    loose: parts.filter(p => car.damage.isLoose(p)), worst: +car.damage.worstCorner.toFixed(2) };
  world.world.free();
  return result;
}
const bigCrash = crashIntoWall(38, 0);
const nudge = crashIntoWall(10, 0);
/** The same crash against the real circuit barrier, aimed so one front corner arrives first. */
function crashIntoBarrierAt(entrySpeed, yawOffsetDeg, runs = 1) {
  const world = new PhysicsWorld(rapier);
  buildGroundCollider(rapier, world.world, path);
  const frame = path.frameAtDistance(200);
  const spawn = frame.point.clone();
  spawn.y = DEFAULT_VEHICLE_CONFIG.spawnHeight;
  const yaw = Math.atan2(frame.tangent.x, frame.tangent.z) + (yawOffsetDeg * Math.PI) / 180;
  const car = new Vehicle(rapier, world.world, new THREE.Scene(), spawn, yaw, "#fff");
  let released = 0;
  for (let run = 0; run < runs; run++) {
    // Put the car back on the spot and send it in again, without repairing what is already bent.
    car.body.setTranslation({ x: spawn.x, y: spawn.y, z: spawn.z }, true);
    car.body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
    car.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    car.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    for (let i = 0; i < 120; i++) world.step(1 / 120, dt => car.physicsStep(dt, idle));
    car.body.setLinvel({ x: Math.sin(yaw) * entrySpeed, y: 0, z: Math.cos(yaw) * entrySpeed }, true);
    for (let i = 0; i < 3 * 120; i++) {
      world.step(1 / 120, dt => car.physicsStep(dt, idle));
      car.syncVisuals();
      released += car.consumeBrokenParts().length;
    }
  }
  const parts = ["wheel-0", "wheel-1", "wheel-2", "wheel-3", "front-wing", "rear-wing"];
  const result = { released, broken: [...car.damage.broken].sort(),
    loose: parts.filter(p => car.damage.isLoose(p)), worst: +car.damage.worstCorner.toFixed(2) };
  world.world.free();
  return result;
}
const cornerCrash = crashIntoBarrierAt(52, 58);
const repeatedCorner = crashIntoBarrierAt(52, 58, 3);
console.log(JSON.stringify({ bigCrash, nudge, cornerCrash, repeatedCorner }));
check("one shunt bends the car, repeated shunts break it, a slow nudge does neither", () => {
  assert.deepEqual(nudge.broken, [], "a 36 km/h bump must leave the car intact: " + JSON.stringify(nudge));
  assert.equal(nudge.loose.length, 0, "and must not even bend it: " + JSON.stringify(nudge));

  assert.deepEqual(bigCrash.broken, [], "a single 137 km/h hit must not detach anything: " + JSON.stringify(bigCrash));
  assert.ok(bigCrash.loose.length > 0, "but it has to bend something: " + JSON.stringify(bigCrash));
  assert.deepEqual(cornerCrash.broken, [], "nor should one corner-on hit: " + JSON.stringify(cornerCrash));
  assert.ok(cornerCrash.loose.some(p => p.startsWith("wheel")),
    "a corner-on hit should leave that wheel hanging: " + JSON.stringify(cornerCrash));

  // Go back into the same barrier three times and the corner finally lets go.
  assert.ok(repeatedCorner.broken.length > 0,
    "three runs into the barrier must break something: " + JSON.stringify(repeatedCorner));
  assert.equal(repeatedCorner.released, repeatedCorner.broken.length,
    "every broken part must come loose exactly once");
  for (const part of repeatedCorner.broken) {
    assert.ok(!repeatedCorner.loose.includes(part), part + " cannot be both loose and gone");
  }
});
const cruise = (() => {
  const world = new PhysicsWorld(rapier);
  buildGroundCollider(rapier, world.world, path);
  const frame = path.frameAtDistance(60);
  const spawn = frame.point.clone();
  spawn.y = DEFAULT_VEHICLE_CONFIG.spawnHeight;
  const car = new Vehicle(rapier, world.world, new THREE.Scene(), spawn,
    Math.atan2(frame.tangent.x, frame.tangent.z), "#fff");
  const line = new RacingLine(path);
  const race = new RaceManager(path, 1);
  const racer = race.addRacer("d", "D", false, car, "#fff");
  const driver = new AIController(path, line, racer, randomAIPersonality(3), race.racers, () => {});
  for (let i = 0; i < 60 * 45; i++) {
    const input = driver.sample(1 / 60);
    world.step(1 / 60, dt => car.physicsStep(dt, input));
    race.update(1000 / 60);
  }
  const result = { broken: [...car.damage.broken], worst: +car.damage.worstCorner.toFixed(3) };
  world.world.free();
  return result;
})();
console.log(JSON.stringify({ cruise }));
check("a clean lap of racing damages nothing", () => {
  assert.deepEqual(cruise.broken, [], "ordinary racing must not break the car: " + JSON.stringify(cruise));
  assert.equal(cruise.worst, 0);
});
check("a wheel that has come off stops driving and stops gripping", () => {
  const world = new PhysicsWorld(rapier);
  world.world.createCollider(rapier.ColliderDesc.cuboid(500, 0.5, 500).setTranslation(0, -0.5, 0));
  const car = new Vehicle(rapier, world.world, new THREE.Scene(), new THREE.Vector3(0, 1.15, 0), 0, "#fff");
  for (let i = 0; i < 100; i++) world.step(1 / 120, dt => car.physicsStep(dt, idle));
  for (let i = 0; i < 360; i++) world.step(1 / 120, dt => car.physicsStep(dt, { ...idle, throttle: 1 }));
  const healthySpeed = car.telemetry.forwardSpeedMs;
  car.resetTo(new THREE.Vector3(0, 0, 0), 0);
  assert.equal(car.damage.broken.size, 0, "a reset must put the car back together");
  // Break both driven wheels outright, then ask for the same three seconds of full throttle.
  // deltaV along +Z throws the car forward, so the blow came from behind and lands on the rear.
  for (let i = 0; i < 4; i++) {
    car.damage.register(0, 40, 40, new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), false);
  }
  assert.ok(car.damage.has("wheel-2") && car.damage.has("wheel-3"), [...car.damage.broken].join(","));
  for (let i = 0; i < 100; i++) world.step(1 / 120, dt => car.physicsStep(dt, idle));
  for (let i = 0; i < 360; i++) world.step(1 / 120, dt => car.physicsStep(dt, { ...idle, throttle: 1 }));
  console.log(JSON.stringify({ healthySpeed: +healthySpeed.toFixed(1), crippledSpeed: +car.telemetry.forwardSpeedMs.toFixed(1) }));
  assert.ok(car.telemetry.forwardSpeedMs < healthySpeed * 0.25,
    "a car with both driven wheels gone must barely move: " + car.telemetry.forwardSpeedMs.toFixed(1));
  world.world.free();
});

check("every car in the garage builds its own shell, with front and rear pieces that can come off", () => {
  const trianglesByStyle = new Map();
  for (const model of CARS) {
    const mesh = buildCarMesh(DEFAULT_VEHICLE_CONFIG, model.paint, model.style);
    assert.equal(mesh.wheels.length, 4, model.id + " needs four wheels");
    assert.ok(mesh.frontWing.children.length > 0, model.id + " needs a detachable front piece");
    assert.ok(mesh.rearWing.children.length > 0, model.id + " needs a detachable rear piece");
    // The collision box is 0.84 either side of centre and the physics track 1.14. A shell whose
    // wheels sit outside the physics track would lay its rubber inboard of its own tyres.
    assert.ok(mesh.trackHalfWidth > 0.84 && mesh.trackHalfWidth <= 1.2, model.id + " track " + mesh.trackHalfWidth);
    for (const wheel of mesh.wheels) {
      const box = new THREE.Box3().setFromObject(wheel), size = box.getSize(new THREE.Vector3());
      assert.ok(Math.abs(size.y / 2 - DEFAULT_VEHICLE_CONFIG.wheelRadius) < 0.02, model.id + " wheel must match the physics radius: " + size.y / 2);
    }
    assert.ok(mesh.brakeLights.length > 0, model.id + " needs a brake light");
    let triangles = 0;
    mesh.root.traverse(o => {
      if (!o.isMesh) return;
      triangles += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
    });
    const previous = trianglesByStyle.get(model.style);
    if (previous === undefined) trianglesByStyle.set(model.style, triangles);
    else assert.equal(triangles, previous, model.id + " should build the same shell as its stablemate");
  }
  assert.equal(trianglesByStyle.size, CAR_STYLES.length, "the garage should cover every shell");
  for (const triangles of trianglesByStyle.values()) {
    assert.ok(triangles > 5000, "shells should carry real detail, got " + triangles + " triangles");
  }
  assert.equal(new Set(trianglesByStyle.values()).size, CAR_STYLES.length, "each shell must really be a different model");
  console.log(JSON.stringify({ shellTriangles: Object.fromEntries(trianglesByStyle) }));
});

check("sprayed panels are lacquered and glossy while rubber and carbon stay matte", () => {
  const mesh = buildCarMesh(DEFAULT_VEHICLE_CONFIG, CARS[0].paint, CARS[0].style);
  const materials = new Map();
  mesh.root.traverse(o => { if (o.isMesh) materials.set(o.material.uuid, o.material); });
  for (const wheel of mesh.wheels) wheel.traverse(o => { if (o.isMesh) materials.set(o.material.uuid, o.material); });
  const all = [...materials.values()];
  const paint = mesh.bodyMaterial;
  assert.equal(paint.type, "MeshPhysicalMaterial", "body paint needs a clearcoat layer");
  assert.equal(paint.clearcoat, 1);
  assert.ok(paint.clearcoatRoughness <= 0.06, "the lacquer has to be polished: " + paint.clearcoatRoughness);
  assert.ok(paint.envMapIntensity >= 1, "paint must pick up the reflection probe");
  // The pigment coat stays matte enough to keep its colour; only the lacquer shines.
  assert.ok(paint.roughness > 0.3, "a mirror-smooth pigment coat washes the colour out");

  const matte = all.filter(m => m.roughness >= 0.9);
  assert.ok(matte.length >= 2, "rubber and carbon must both be matte, found " + matte.length);
  for (const m of matte) {
    assert.ok(m.metalness <= 0.1, "matte surfaces must not be metallic");
    assert.ok(m.envMapIntensity <= 0.3, "matte surfaces must barely reflect: " + m.envMapIntensity);
    assert.ok(!m.clearcoat, "rubber and moulded trim carry no lacquer");
  }
  const polished = all.filter(m => m.metalness >= 0.9 && m.roughness <= 0.3);
  assert.ok(polished.length >= 2, "chrome and glass should both be polished metal, found " + polished.length);
  console.log(JSON.stringify({ materials: all.length, matte: matte.length, polished: polished.length }));
});

check("the driver's view swaps the outer body for a cockpit, and the way back is clean", () => {
  for (const car of CARS) {
    const world = new PhysicsWorld(rapier), scene = new THREE.Scene();
    const vehicle = new Vehicle(rapier, world.world, scene, new THREE.Vector3(0, 1, 0), 0, car.paint.body, DEFAULT_VEHICLE_CONFIG, car);
    const { root, cockpit, steering, eyes, frontWing } = vehicle.meshes;
    assert.ok(cockpit && steering, car.id + " must bring its own cockpit and steering wheel");
    // Only what can actually be seen: a hidden parent hides its children, and a part scaled to nothing is gone.
    const drawn = () => { let n = 0; root.traverseVisible(o => { if (o.isMesh && o.getWorldScale(new THREE.Vector3()).x > 0.01) n++; }); return n; };
    root.updateMatrixWorld(true);
    const outside = drawn();
    assert.equal(cockpit.visible, false, "nobody outside pays for the cockpit");
    vehicle.setInside(true); root.updateMatrixWorld(true);
    let cockpitMeshes = 0; cockpit.traverse(o => { if (o.isMesh) cockpitMeshes++; });
    assert.equal(drawn(), cockpitMeshes, "from the seat only the cockpit may be drawn");
    // Nothing modelled may stand between the driver's eye and the road ahead.
    const ray = new THREE.Raycaster(eyes.driver.clone(), new THREE.Vector3(0, -0.055, 1).normalize(), 0, 6);
    assert.equal(ray.intersectObject(cockpit, true).length, 0, car.id + ": the driver has to see out");
    vehicle.setInside(false); root.updateMatrixWorld(true);
    assert.equal(drawn(), outside); assert.equal(frontWing.scale.x, 1);
    // The version rivals wear is the same car for less.
    const triangles = group => { let n = 0; group.traverse(o => { if (o.isMesh) n += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3; }); return n; };
    const light = buildCarMesh(DEFAULT_VEHICLE_CONFIG, car.paint, car.style, true).root;
    assert.ok(triangles(light) < triangles(buildCarMesh(DEFAULT_VEHICLE_CONFIG, car.paint, car.style).root) * 0.5, car.id + ": the light model must be light");
    world.world.free();
  }
});

check("no car's own bodywork stands in front of its driver or bonnet camera", () => {
  const world = new PhysicsWorld(rapier), side = new THREE.Vector3();
  for (const model of CARS) {
    const vehicle = new Vehicle(rapier, world.world, new THREE.Scene(), new THREE.Vector3(0, 1, 0), 0, "#fff", DEFAULT_VEHICLE_CONFIG, model);
    const { root, eyes } = vehicle.meshes;
    root.position.set(0, 0, 0); root.quaternion.identity();
    for (const view of ["driver", "bonnet"]) {
      vehicle.setInside(view === "driver"); root.updateMatrixWorld(true);
      // The middle of the picture: a third of the width, from just above the horizon to the road ahead.
      const shown = []; root.traverseVisible(o => { if (o.isMesh && o.getWorldScale(side).x > 0.01) shown.push(o); });
      for (const x of [-0.3, 0, 0.3]) for (const y of [0.1, 0, -0.08]) {
        const ray = new THREE.Raycaster(eyes[view].clone(), new THREE.Vector3(x, y, 1).normalize(), 0, 6);
        const hit = ray.intersectObjects(shown, false)[0];
        assert.ok(!hit, `${model.id}, ${view}: bodywork ${hit?.distance.toFixed(2)} m ahead at (${x}, ${y})`);
      }
    }
  }
  world.world.free();
});

const { VIEWS, nextView } = await import("../src/camera/Views.ts");
const { ChaseCamera } = await import("../src/camera/ChaseCamera.ts");
const { QUALITIES } = await import("../src/core/Quality.ts");
check("the view key steps through every camera and back, and each one looks down the road", () => {
  const seen = new Set();
  let view = VIEWS[0].id;
  for (let i = 0; i < VIEWS.length; i++) { seen.add(view); view = nextView(view); }
  assert.equal(seen.size, VIEWS.length); assert.equal(view, VIEWS[0].id);
  const world = new PhysicsWorld(rapier);
  for (const model of CARS) for (const { id } of VIEWS) {
    const vehicle = new Vehicle(rapier, world.world, new THREE.Scene(), new THREE.Vector3(0, 1, 0), 0, "#fff", DEFAULT_VEHICLE_CONFIG, model);
    vehicle.syncVisuals();
    const lens = new THREE.PerspectiveCamera(56, 16 / 9), camera = new ChaseCamera(lens, id);
    camera.snapTo(vehicle);
    for (let i = 0; i < 30; i++) camera.update(1 / 60, vehicle);
    const look = lens.getWorldDirection(new THREE.Vector3());
    assert.ok(look.z > 0.9 && Math.abs(look.x) < 0.05, `${model.id} ${id} must face forwards: ${look.toArray()}`);
    assert.ok(lens.position.y > 0.3, `${model.id} ${id} camera is in the road: ${lens.position.y}`);
  }
  world.world.free();
});
check("each picture setting costs no less than the one below it", () => {
  const { low, medium, high } = QUALITIES;
  for (const key of ["renderScale", "samples", "bloomScale", "reflectionScale", "streakTaps", "raindrops"]) {
    assert.ok(low[key] <= medium[key] && medium[key] <= high[key], key + " runs backwards");
  }
  assert.ok(low.reflectionScale > 0, "the wet road is the point of the city; every setting reflects");
});

const { Debris } = await import("../src/vfx/Debris.ts");
check("debris falls, settles on the ground and is cleaned up", () => {
  const pile = new Debris();
  const piece = new THREE.Object3D();
  piece.position.set(0, 1.4, 0);
  pile.spawn(piece, new THREE.Vector3(0, 0, 20), 1);
  assert.equal(pile.count, 1);
  assert.equal(piece.parent, pile.group);
  for (let i = 0; i < 60 * 4; i++) pile.update(1 / 60);
  assert.ok(piece.position.y >= 0 && piece.position.y < 0.2, "a part must end up on the ground: " + piece.position.y);
  assert.ok(piece.position.z > 1, "it should be thrown along with the car");
  for (let i = 0; i < 60 * 12; i++) pile.update(1 / 60);
  assert.equal(pile.count, 0, "debris must not accumulate forever");
  assert.equal(piece.parent, null);
  // The pool is bounded even if a whole grid disintegrates at once.
  for (let i = 0; i < 80; i++) pile.spawn(new THREE.Object3D(), new THREE.Vector3(), i);
  assert.ok(pile.count <= 28, "debris pool overflowed: " + pile.count);
});

// Trees and trackside props ask this before they are placed, so a wrong answer stands a
// grandstand in a lake. The last patch that covers a point has to win, as it does when drawn.
const { groundAt, findTrack } = await import("../src/track/TrackCatalog.ts");
check("the ground lookup agrees with the patches as drawn", () => {
  const park = findTrack("switchback-park").theme, arena = findTrack("infinity-drift").theme;
  assert.equal(groundAt(park, -80, 150), "water", "the middle of the lake is water");
  assert.equal(groundAt(park, -300, -75), "sand");
  assert.equal(groundAt(park, 900, 900), "grass", "clear of every patch it is the base terrain");
  assert.equal(groundAt(arena, 35, -200), "paddock");
  assert.equal(groundAt(arena, 250, -25), "grass", "a grass island laid over the paddock wins over it");
});

console.log("Completed " + checks.length + " regression checks.");
