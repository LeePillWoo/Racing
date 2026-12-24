// What driving feels like and what the garage remembers. No browser needed; run by `npm test`.
import "./ts-loader.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const THREE = await import("three");
const { loadRapier, PhysicsWorld } = await import("../src/physics/PhysicsWorld.ts");
const { Vehicle } = await import("../src/vehicle/Vehicle.ts");
const { buildCarMesh, roadHeight, CAR_STYLES, loadCarModels, modelFile } = await import("../src/vehicle/CarMesh.ts");
const { CARS, FEATURED_CAR } = await import("../src/vehicle/CarCatalog.ts");
const { configFor, specFor } = await import("../src/vehicle/CarSpecs.ts");
const { DEFAULT_VEHICLE_CONFIG } = await import("../src/vehicle/VehicleConfig.ts");
const { ExhaustFlame } = await import("../src/vfx/ExhaustFlame.ts");
const { Streaks } = await import("../src/vfx/Streaks.ts");
const { ChaseCamera } = await import("../src/camera/ChaseCamera.ts");
const { cameraBounds, barrierOffset } = await import("../src/track/RoadMesh.ts");
const { TRACKS } = await import("../src/track/TrackCatalog.ts");
const { TrackPath } = await import("../src/track/TrackPath.ts");
const { buildGroundCollider } = await import("../src/track/TrackColliders.ts");
const { HEADROOM } = await import("../src/city/Structures.ts");
const { loadGarage, paintId, paintName, paintsOf, saveGarage, chosenCar } = await import("../src/core/Garage.ts");

await loadCarModels(CAR_STYLES.map(style => {
  const file = readFileSync(new URL("../public/" + modelFile(style), import.meta.url));
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
}));
const rapier = await loadRapier();
let count = 0;
function check(name, run) { run(); count++; console.log("PASS " + name); }

const idle = { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false };
/** A car settled on an endless flat floor, and a function that drives it for some seconds. */
function onFlat(car = FEATURED_CAR, config = configFor(car)) {
  const physics = new PhysicsWorld(rapier);
  physics.world.createCollider(rapier.ColliderDesc.cuboid(5000, 1, 5000).setTranslation(0, -1, 0));
  const vehicle = new Vehicle(rapier, physics.world, new THREE.Scene(), new THREE.Vector3(0, config.spawnHeight, 0), 0, car.paint.body, config, car);
  const drive = (seconds, input = {}, each) => {
    for (let t = 0; t < seconds; t += 1 / 60) {
      physics.step(1 / 60, dt => vehicle.physicsStep(dt, { ...idle, ...input }));
      if (each?.(t)) return t;
    }
    return seconds;
  };
  drive(1);
  return { physics, vehicle, drive };
}
const withSpec = spec => ({ ...FEATURED_CAR, spec: { speed: 6, accel: 6, grip: 6, boost: 6, ...spec } });

check("every car has figures from 1 to 10, and even figures leave the chassis as it was", () => {
  for (const car of CARS) for (const value of Object.values(specFor(car))) assert.ok(value >= 1 && value <= 10, car.id);
  assert.deepEqual(configFor(withSpec({})), DEFAULT_VEHICLE_CONFIG);
});

check("each figure does what the garage says it does", () => {
  const measure = spec => {
    const run = onFlat(withSpec(spec));
    const toHundred = run.drive(30, { throttle: 1 }, () => run.vehicle.telemetry.speedKmh > 100);
    run.drive(35, { throttle: 1 });
    return { toHundred, top: run.vehicle.telemetry.speedKmh, gear: run.vehicle.telemetry.gear };
  };
  const even = measure({}), fast = measure({ speed: 9 }), slow = measure({ speed: 3 }), quick = measure({ accel: 9 });
  console.log(JSON.stringify({ even, fast, slow, quick }));
  assert.ok(fast.top > even.top + 5 && even.top > slow.top + 5, "top speed must follow its figure");
  assert.ok(quick.toHundred < even.toHundred - 0.1, "acceleration must follow its figure");
  assert.ok(fast.top < even.top * 1.15 && slow.top > even.top * 0.85, "no car may be out of reach of the rest");
  assert.equal(slow.gear, "6");
  assert.ok(configFor(withSpec({ grip: 9 })).tireFrictionRear > DEFAULT_VEHICLE_CONFIG.tireFrictionRear);
  assert.ok(configFor(withSpec({ boost: 9 })).boostAcceleration > DEFAULT_VEHICLE_CONFIG.boostAcceleration);
});

check("the cars differ enough to feel, and none is slowest or quickest at everything", () => {
  const table = CARS.map(car => {
    const run = onFlat(car), toHundred = run.drive(30, { throttle: 1 }, () => run.vehicle.telemetry.speedKmh > 100);
    run.drive(25, { throttle: 1 });
    const top = run.vehicle.telemetry.speedKmh;
    run.drive(2, { throttle: 1, boost: true });
    run.physics.world.free();
    return { id: car.id, toHundred: +toHundred.toFixed(2), top: Math.round(top), boosted: Math.round(run.vehicle.telemetry.speedKmh - top), grip: specFor(car).grip };
  });
  console.table(table);
  const spread = key => { const all = table.map(row => row[key]); return Math.max(...all) - Math.min(...all); };
  assert.ok(spread("toHundred") > 0.5 && spread("top") > 15, "a good launch and a high top speed must show on the dial");
  for (const a of CARS) for (const b of CARS) {
    const [one, two] = [a, b].map(car => ({ ...specFor(car), ...table.find(row => row.id === car.id) }));
    if (one.speed > two.speed) assert.ok(one.top > two.top, `${a.id} must outrun ${b.id}, as the garage says`);
    if (one.accel > two.accel) assert.ok(one.toHundred < two.toHundred, `${a.id} must outsprint ${b.id}, as the garage says`);
  }
  for (const pick of [Math.max, Math.min]) {
    const ends = [["toHundred", -1], ["top", 1], ["boosted", 1], ["grip", 1]].map(([key, sign]) => table.filter(row => sign * row[key] === pick(...table.map(r => sign * r[key]))).map(row => row.id));
    assert.ok(!table.some(row => ends.every(ids => ids.includes(row.id))), JSON.stringify(ends));
  }
});

const store = new Map();
globalThis.localStorage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) };
check("the garage remembers a car and its colour, and forgets ones that no longer exist", () => {
  assert.equal(chosenCar(loadGarage()).id, FEATURED_CAR.id);
  const car = CARS.find(entry => entry !== FEATURED_CAR), paint = car.paints[1];
  saveGarage({ car: car.id, paints: { [car.id]: paintId(paint) } });
  assert.equal(chosenCar(loadGarage()).id, car.id);
  assert.deepEqual(chosenCar(loadGarage()).paint, paint);
  saveGarage({ car: "no-such-car", paints: { "no-such-car": "red", [car.id]: "no-such-paint" } });
  assert.equal(chosenCar(loadGarage()).id, FEATURED_CAR.id);
  assert.deepEqual(loadGarage().paints, {});
  for (const garbled of ["{", "null", "7", '{"car":5,"paints":null}']) {
    store.set("apex.garage", garbled);
    assert.equal(chosenCar(loadGarage()).id, FEATURED_CAR.id, garbled);
  }
});

check("the colours of a car have names that tell them apart", () => {
  for (const car of CARS) { const names = paintsOf(car).map(paintName); assert.equal(new Set(names).size, names.length, car.id + ": " + names); }
});

check("the boost lights with a flare, burns steadily and dies away, from one pipe or two", () => {
  for (const [x, single, layers] of [[0, false, 3], [0.2, false, 5], [-0.7, true, 3]]) {
    const flame = new ExhaustFlame(new THREE.Vector3(x, -0.5, -2), -0.9, single), plume = flame.root.children[0];
    assert.equal(plume.children.length, layers);
    assert.equal(flame.root.position.x, single ? x : 0, "a lone pipe burns where it is, and its light with it");
    assert.equal(plume.visible, false);
    flame.update(1 / 60, true); const flare = flame.heat;
    for (let i = 0; i < 90; i++) flame.update(1 / 60, true);
    assert.ok(flare > 1.1 && Math.abs(flame.heat - 1) < 0.02 && plume.visible);
    flame.update(1 / 60, false); assert.ok(plume.visible, "it must not switch off like a lamp");
    for (let i = 0; i < 60; i++) flame.update(1 / 60, false);
    assert.equal(plume.visible, false);
  }
});

check("sparks and drops fly, land and leave nothing behind", () => {
  const streaks = new Streaks(8), p = streaks.lines.geometry.attributes.position.array;
  for (let i = 0; i < 20; i++) streaks.spawn(new THREE.Vector3(0, 1, 0), new THREE.Vector3(4, 2, 0), new THREE.Color("white"), 0.6);
  for (let i = 0; i < 30; i++) { streaks.update(1 / 60); assert.ok([...p].every((v, k) => k % 6 !== 1 || v >= 0), "nothing falls through the road"); }
  assert.ok(streaks.lines.visible);
  for (let i = 0; i < 30; i++) streaks.update(1 / 60);
  assert.equal(streaks.lines.visible, false);
});

check("a knock from another car is reported once, with the push it gave", () => {
  const { physics, vehicle, drive } = onFlat();
  drive(3, { throttle: 1 });
  assert.equal(vehicle.consumeHit(), null, "driving alone is not a hit");
  const at = vehicle.position(), other = new Vehicle(rapier, physics.world, new THREE.Scene(), at.clone().add(new THREE.Vector3(0, 0, 12)), 0, "#fff");
  let hit = null;
  drive(3, { throttle: 1 }, () => { other.physicsStep(1 / 60, idle); return hit = vehicle.consumeHit(); });
  assert.ok(hit, "running into a parked car must register");
  assert.ok(hit.speed > 2 && hit.normalZ < -0.7, "it pushes back the way it came: " + JSON.stringify(hit));
});

/** Films three seconds of boost, a slide and a crash, and returns how far the picture moved. */
function film(motion) {
  const { vehicle, drive } = onFlat(), camera = new THREE.PerspectiveCamera(56, 16 / 9), chase = new ChaseCamera(camera, "chase");
  chase.setMotion(motion); chase.snapTo(vehicle);
  let shake = 0, roll = 0, lens = 0, last = null;
  const shoot = () => {
    chase.update(1 / 60, vehicle);
    const angles = new THREE.Euler().setFromQuaternion(camera.quaternion, "YXZ");
    if (last) shake += Math.abs(angles.x - last.x);
    roll = Math.max(roll, Math.abs(angles.z)); lens = Math.max(lens, camera.fov); last = angles;
    assert.ok(camera.position.y > 0.3 && Number.isFinite(camera.fov));
  };
  drive(3, { throttle: 1, boost: true }, shoot);
  chase.knock(20, -0.8, 0.6);
  drive(1, { throttle: 1 }, shoot);
  const settled = Math.abs(chase.jolt.length());
  drive(1.5, { throttle: 1, steer: 1, handbrake: true }, shoot);
  return { shake, roll, lens, settled };
}
check("reduced motion takes the shake, the lean and the lens kick down, and a jolt always settles", () => {
  const full = film("full"), calm = film("calm");
  console.log(JSON.stringify({ full, calm }));
  assert.ok(calm.shake < full.shake * 0.6 && calm.roll < full.roll * 0.6 && calm.lens < full.lens - 2);
  assert.ok(full.roll < 0.2, "even the full show may not tip the horizon far");
  assert.ok(full.settled < 0.01);
});
check("a car at rest stands where the garage and the boost's glow take the road to be", () => {
  for (const car of CARS) {
    const { vehicle, drive } = onFlat(car); drive(6);
    vehicle.syncVisuals(); vehicle.meshes.root.updateMatrixWorld(true);
    const parked = buildCarMesh(vehicle.config, car.paint, car.style), road = -vehicle.position().y;
    for (const [i, wheel] of vehicle.meshes.wheels.entries())
      assert.ok(Math.abs(wheel.position.y - parked.wheels[i].position.y) < 0.02, `${car.id}: wheel ${i} ${wheel.position.y.toFixed(3)} / ${parked.wheels[i].position.y.toFixed(3)}`);
    assert.ok(Math.abs(road - roadHeight(vehicle.config)) < 0.02, `${car.id}: road ${road.toFixed(3)} / ${roadHeight(vehicle.config).toFixed(3)}`);
    const glow = vehicle.meshes.root.getObjectByName("spill").getWorldPosition(new THREE.Vector3()).y;
    assert.ok(glow > 0 && glow < 0.08, `${car.id}: the glow lies ${glow.toFixed(3)} over the road`);
  }
});
check("knocked about in the city, no view goes through a wall or a ceiling", () => {
  for (const track of TRACKS.filter(track => track.scenery === "city")) {
    const path = new TrackPath(track), kerb = barrierOffset(path), physics = new PhysicsWorld(rapier);
    buildGroundCollider(rapier, physics.world, path);
    for (const { from, kind } of track.city.districts) {
      const at = path.frameAtDistance((from + 0.06) * path.totalLength), config = configFor(CARS[0]), spot = at.point.clone().setY(config.spawnHeight);
      const vehicle = new Vehicle(rapier, physics.world, new THREE.Scene(), spot, Math.atan2(at.tangent.x, at.tangent.z), "#fff", config, CARS[0]);
      const views = ["chase", "far", "bonnet", "driver"].map(view => {
        const camera = new THREE.PerspectiveCamera(56, 16 / 9), chase = new ChaseCamera(camera, view, cameraBounds(path));
        chase.snapTo(vehicle); return { view, camera, chase };
      });
      // Flat out into one wall, then backwards into the other.
      for (let t = 0; t < 7; t += 1 / 60) {
        physics.step(1 / 60, dt => vehicle.physicsStep(dt, { ...idle, ...(t < 3 ? { throttle: 1, steer: 1 } : t < 3.6 ? { steer: -1, handbrake: true } : { brake: 1, steer: -1 }) }));
        vehicle.syncVisuals();
        for (const { view, camera, chase } of views) {
          chase.update(1 / 60, vehicle);
          const { distance } = path.projectPoint(camera.position);
          assert.ok(distance < kerb && camera.position.y < HEADROOM - 0.7, `${track.id} ${kind} ${view}: ${distance.toFixed(1)} of ${kerb.toFixed(1)} m out, ${camera.position.y.toFixed(1)} m up`);
        }
      }
    }
  }
});
console.log(`Completed ${count} feel checks.`);
