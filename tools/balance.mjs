// Races every car alone round every circuit, without a browser, and prints who is quick where.
//   node tools/balance.mjs            all circuits, several minutes
//   node tools/balance.mjs apex-gp    one circuit
// Two drivers: "rival" is the game's own opponent, "player" also burns the boost at every chance.
import "../tests/ts-loader.mjs";
import { readFileSync } from "node:fs";
const THREE = await import("three");
const { loadRapier, PhysicsWorld } = await import("../src/physics/PhysicsWorld.ts");
const { Vehicle } = await import("../src/vehicle/Vehicle.ts");
const { CAR_STYLES, loadCarModels, modelFile } = await import("../src/vehicle/CarMesh.ts");
const { CARS } = await import("../src/vehicle/CarCatalog.ts");
const { configFor, lineFor } = await import("../src/vehicle/CarSpecs.ts");
export const { TRACKS } = await import("../src/track/TrackCatalog.ts");
export const { TrackPath } = await import("../src/track/TrackPath.ts");
const { buildGroundCollider } = await import("../src/track/TrackColliders.ts");
export const { RacingLine } = await import("../src/ai/RacingLine.ts");
const { AIController, randomAIPersonality } = await import("../src/ai/AIController.ts");
const { RaceManager } = await import("../src/race/RaceManager.ts");
await loadCarModels(CAR_STYLES.map(style => {
  const file = readFileSync(new URL("../public/" + modelFile(style), import.meta.url));
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
}));
const rapier = await loadRapier();
const skill = { ...randomAIPersonality(2), paceFactor: 1, paceWobble: 0, laneAmplitude: 0, brakingBravery: 0.8, throttleFeather: 0.5, aggression: 1 };

/** Seconds for a race of `laps` alone on the track, from a standing start. */
export function raceTime(path, line, car, player, laps, config = configFor(car)) {
  const physics = new PhysicsWorld(rapier);
  buildGroundCollider(rapier, physics.world, path);
  const start = path.frameAtDistance(-12); start.point.y = config.spawnHeight;
  const vehicle = new Vehicle(rapier, physics.world, new THREE.Scene(), start.point, Math.atan2(start.tangent.x, start.tangent.z), "#fff", config, car);
  const race = new RaceManager(path, laps), racer = race.addRacer("a", "A", false, vehicle, "#fff");
  let rescues = 0;
  let plan = lineFor(line, config);
  if (player) plan = plan.replanned({ lateralG: 1.6 * config.tireFrictionRear / 1.9, accelMs2: 60, maxSpeedMs: 95 });
  const driver = new AIController(path, plan, racer, skill, [racer], r => { rescues++; race.resetRacerToTrack(r); });
  for (let i = 0; i < 60 * 400 && racer.lapTimesMs.length < laps; i++) {
    const input = driver.sample(1 / 60);
    if (player) input.boost = input.throttle > 0.5 && Math.abs(input.steer) < 0.3 && vehicle.telemetry.boostRemainingSec > 0.05;
    physics.step(1 / 60, dt => vehicle.physicsStep(dt, input));
    race.update(1000 / 60);
  }
  physics.world.free();
  return rescues ? Infinity : racer.lapTimesMs.reduce((a, b) => a + b, 0) / 1000;
}
if (import.meta.main) {
  const only = process.argv[2], table = {};
  for (const track of TRACKS.filter(track => !only || track.id === only)) {
    const path = new TrackPath(track), line = new RacingLine(path);
    for (const player of [false, true]) {
      const times = CARS.map(car => ({ id: car.id, time: raceTime(path, line, car, player, track.laps) })), best = Math.min(...times.map(t => t.time));
      times.sort((a, b) => a.time - b.time);
      console.log(`${track.id} ${player ? "player" : "rival"} best ${best.toFixed(2)}s  ` + times.map(t => `${t.id} +${((t.time / best - 1) * 100).toFixed(1)}%`).join("  "));
      for (const t of times) (table[t.id] ??= []).push((t.time / best - 1) * 100);
    }
  }
  if (!only) for (const [id, gaps] of Object.entries(table)) console.log(id.padEnd(11), "average +" + (gaps.reduce((a, b) => a + b) / gaps.length).toFixed(2) + "%", " wins", gaps.filter(g => g === 0).length);
}
