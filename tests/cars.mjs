// Checks on the car models themselves: node tests/cars.mjs. No browser, a few seconds.
import assert from "node:assert/strict";
import { readFileSync, existsSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";
import ts from "typescript";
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
const { CARS } = await import("../src/vehicle/CarCatalog.ts");
const { CAR_STYLES, VISIBLE_STEER, buildCarMesh, loadCarModels, modelFile } = await import("../src/vehicle/CarMesh.ts");
const { DEFAULT_VEHICLE_CONFIG: config } = await import("../src/vehicle/VehicleConfig.ts");
const { loadRapier, PhysicsWorld } = await import("../src/physics/PhysicsWorld.ts");
const { Vehicle } = await import("../src/vehicle/Vehicle.ts");
const pathOf = style => new URL("../public/" + modelFile(style), import.meta.url);
await loadCarModels(CAR_STYLES.map(style => { const file = readFileSync(pathOf(style)); return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength); }));

const failures = [];
function check(name, run) {
  try { run(); console.log("PASS " + name); } catch (error) { failures.push(name); console.log("FAIL " + name + "\n  " + error.message); }
}
/** Triangles and meshes of the car as seen from outside. */
function cost(style, light) {
  const { root, cockpit } = buildCarMesh(config, CARS[0].paint, style, light);
  if (cockpit) root.remove(cockpit);
  let triangles = 0, draws = 0;
  root.traverse(o => { if (o.isMesh) { triangles += o.geometry.index.count / 3; draws++; } });
  return { triangles, draws };
}

check("every car has its own shell, name and colours, and specs that add up to 24", () => {
  assert.deepEqual(CARS.map(car => car.style).sort(), [...CAR_STYLES].sort());
  assert.equal(new Set(CARS.map(car => car.id)).size, CARS.length);
  assert.equal(new Set(CARS.map(car => car.name)).size, CARS.length);
  assert.equal(new Set(CARS.map(car => JSON.stringify(car.spec))).size, CARS.length, "two cars drive the same");
  for (const { id, spec, paint, paints } of CARS) {
    const values = [spec.speed, spec.accel, spec.grip, spec.boost];
    assert.ok(values.every(v => Number.isInteger(v) && v >= 1 && v <= 10), id);
    assert.equal(values.reduce((a, b) => a + b), 24, id);
    assert.equal(new Set([paint, ...paints].map(p => p.body)).size, 1 + paints.length, id + " repeats a colour");
    assert.ok(paints.length >= 3, id + " needs colours to choose from");
  }
});

check("no car costs more to draw than NOCTIS, close up or far off", () => {
  const table = {};
  for (const light of [false, true]) {
    const limit = cost("noctis", light);
    for (const style of CAR_STYLES) {
      const own = cost(style, light);
      table[style] = { ...table[style], [light ? "light" : "full"]: own, kb: Math.round(statSync(pathOf(style)).size / 1024) };
      assert.ok(own.triangles <= limit.triangles, `${style}: ${own.triangles} triangles, over ${limit.triangles}`);
      assert.ok(own.draws <= limit.draws, `${style}: ${own.draws} meshes, over ${limit.draws}${light ? ", light" : ""}`);
    }
  }
  console.log(JSON.stringify(table));
});

// How high the wheels sit once the springs carry the car: that, and not the drawing, is what players see.
const rapier = await loadRapier(), physics = new PhysicsWorld(rapier);
physics.world.createCollider(rapier.ColliderDesc.cuboid(100, 0.5, 100).setTranslation(0, -0.5, 0));
const settled = new Vehicle(rapier, physics.world, new THREE.Scene(), new THREE.Vector3(0, 1.15, 0), 0, "#ffffff");
const settle = seconds => {
  for (let i = 0; i < seconds * 120; i++) physics.step(1 / 120, dt => settled.physicsStep(dt, { throttle: 0, brake: 0, steer: 0, handbrake: false, resetRequested: false, cameraToggleRequested: false }));
  settled.syncVisuals();
  return settled.meshes.wheels[1].position.y;
};
// The springs bounce for some seconds after the drop: wait until a whole second changes nothing.
let wheelHeight = settle(3), before = Infinity, waited = 3;
for (; Math.abs(wheelHeight - before) > 0.0005 && waited < 20; waited++) { before = wheelHeight; wheelHeight = settle(1); }
// As far up as the springs can ever let the wheels come.
const pressedHeight = config.connectionPointY - config.suspensionRestLength + config.maxSuspensionTravel;

check("the bodies are exported at the height the springs hold them", () => {
  assert.ok(waited < 20, "the car never comes to rest");
  const gaps = {}, v = new THREE.Vector3();
  for (const style of CAR_STYLES.filter(style => style !== "nalgae")) {
    const { root, wheels, cockpit } = buildCarMesh(config, CARS[0].paint, style), { x, z } = wheels[1].position;
    root.remove(...wheels, ...(cockpit ? [cockpit] : []));
    let arch = Infinity;
    root.updateMatrixWorld(true);
    root.traverse(o => {
      if (!o.isMesh) return;
      const at = o.geometry.getAttribute("position");
      for (let i = 0; i < at.count; i++) {
        v.fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld);
        if (Math.abs(v.x - x) < 0.25 && Math.abs(v.z - z) < 0.12 && v.y > wheelHeight + 0.3) arch = Math.min(arch, v.y);
      }
    });
    const gap = arch - wheelHeight - config.wheelRadius;
    gaps[style] = Math.round(gap * 1000) / 10;
    assert.ok(gap > 0.06 && gap < 0.115, `${style}: ${gaps[style]} cm between tyre and arch; see SAG in tools/blender/build_car.py`);
  }
  console.log(`wheels at ${wheelHeight.toFixed(3)}, pressed ${pressedHeight.toFixed(3)}; tyre to arch, cm: ${JSON.stringify(gaps)}`);
});

check("tyres stand inside their arches, and turn or bottom out without touching the car", () => {
  // The tyre's radius from its middle, 0, to its side, 1: it rounds off at the shoulder. See wheel() in carkit.py.
  const tread = at => config.wheelRadius - (at < 0.6 ? 0 : at < 0.86 ? 0.008 * (at - 0.6) / 0.26 : 0.008 + 0.042 * (at - 0.86) / 0.14);
  const lock = config.maxSteerLowSpeed * VISIBLE_STEER, v = new THREE.Vector3(), report = {};
  // NALGAE 01 has no arches, and its suspension reaches into the wheels by design.
  for (const style of CAR_STYLES.filter(style => style !== "nalgae")) for (const light of [false, true]) {
    const { root, wheels, cockpit } = buildCarMesh(config, CARS[0].paint, style, light);
    root.remove(...wheels, ...(cockpit ? [cockpit] : []));
    // [across, up, along] of the outside of the car, on the side of wheel 1
    const points = [];
    root.updateMatrixWorld(true);
    root.traverse(o => {
      if (!o.isMesh) return;
      const at = o.geometry.getAttribute("position");
      for (let i = 0; i < at.count; i++) { v.fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld); if (v.x > 0.5) points.push(v.toArray()); }
    });
    const tyre = new THREE.Box3().setFromObject(wheels[1].children[0]);
    const half = (tyre.max.x - tyre.min.x) / 2, name = style + (light ? " light" : "");
    for (const wheel of [wheels[1], wheels[3]]) for (const y of [wheelHeight, pressedHeight]) {
      const { x, z } = wheel.position;
      for (let sector = -90; y === wheelHeight && sector <= 90; sector += 30) {
        let reach = 0;
        for (const [px, py, pz] of points) {
          const r = Math.hypot(py - y, pz - z), angle = Math.atan2(pz - z, py - y) * 180 / Math.PI;
          if (r > 0.5 && r < 0.72 && Math.abs(angle - sector) <= 15) reach = Math.max(reach, px);
        }
        const spare = reach - (x + half);
        assert.ok(spare > -0.005, `${name}: the ${z > 0 ? "front" : "rear"} tyre stands ${(-spare * 100).toFixed(1)} cm outside its arch at ${sector} degrees`);
        report[style] = Math.max(report[style] ?? 0, Math.round(spare * 1000) / 10);
      }
      for (const turn of z > 0 ? [0, lock, -lock] : [0]) for (const [px, py, pz] of points) {
        const across = (px - x) * Math.cos(turn) - (pz - z) * Math.sin(turn), along = (px - x) * Math.sin(turn) + (pz - z) * Math.cos(turn);
        assert.ok(Math.abs(across) > half * 0.96 || Math.hypot(py - y, along) > tread(Math.abs(across) / half) - 0.002 || Math.hypot(py - y, along) < 0.16,
          `${name}: something is inside the ${z > 0 ? "front" : "rear"} tyre at ${(turn * 180 / Math.PI).toFixed(0)} degrees, wheel at ${y.toFixed(3)}: ${[px, py, pz].map(n => n.toFixed(3))}`);
      }
    }
  }
  // Nothing may hang into the road either: the splitters are the lowest part of a car.
  for (const style of CAR_STYLES) {
    const { root, wheels, cockpit } = buildCarMesh(config, CARS[0].paint, style);
    root.remove(...wheels, ...(cockpit ? [cockpit] : []));
    const low = new THREE.Box3().setFromObject(root).min.y - (wheelHeight - config.wheelRadius);
    assert.ok(low > 0.03, `${style} hangs ${(low * 100).toFixed(1)} cm over the road`);
  }
  console.log("deepest a tyre sits, cm: " + JSON.stringify(report));
});

check("each cockpit has one instrument glass of the agreed size, facing the driver", () => {
  for (const { id, paint, style } of CARS) {
    const { cockpit, eyes, steering, root } = buildCarMesh(config, paint, style);
    assert.ok(cockpit && steering, id);
    const kinds = buildCarMesh(config, paint, style);
    kinds.root.updateMatrixWorld(true);
    // The glass is the only near-mirror dark surface; find it by its material settings.
    const glass = [];
    kinds.cockpit.traverse(o => { if (o.isMesh && o.material.metalness === 0.95 && o.material.roughness === 0.04) glass.push(o); });
    assert.equal(glass.length, 1, id + " glass surfaces: " + glass.length);
    const box = new THREE.Box3().setFromObject(glass[0]), size = box.getSize(new THREE.Vector3()), middle = box.getCenter(new THREE.Vector3());
    assert.ok(Math.abs(size.x - 0.33) < 0.005 && Math.abs(size.y - 0.097) < 0.01, `${id} glass is ${size.x.toFixed(3)} by ${size.y.toFixed(3)}`);
    assert.ok(Math.abs(middle.x - eyes.driver.x) < 0.01 && middle.z > eyes.driver.z + 0.5, id + " glass must sit in front of the driver");
    // Nothing modelled may cover it, the steering wheel apart.
    kinds.cockpit.remove(kinds.steering.parent);
    for (const dx of [-0.14, 0, 0.14]) {
      const target = new THREE.Vector3(middle.x + dx, middle.y, middle.z), direction = target.clone().sub(eyes.driver).normalize();
      const hit = new THREE.Raycaster(eyes.driver.clone(), direction, 0, 2).intersectObject(kinds.cockpit, true)[0];
      assert.equal(hit?.object, glass[0], `${id}: something covers the glass at ${dx}, ${hit?.distance.toFixed(2)} m from the eye`);
    }
    root.clear();
  }
});

check("the shapes can be told apart by outline alone", () => {
  // Side silhouettes on a coarse grid of heights along the car, wheels left out since they are all one size.
  const outline = style => {
    const { root, wheels, cockpit } = buildCarMesh(config, CARS[0].paint, style);
    root.remove(...wheels, cockpit);
    const top = new Array(58).fill(-1.02), v = new THREE.Vector3();
    root.updateMatrixWorld(true);
    root.traverse(o => {
      if (!o.isMesh) return;
      const at = o.geometry.attributes.position;
      for (let i = 0; i < at.count; i++) {
        v.fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld);
        const cell = Math.min(57, Math.max(0, Math.floor((v.z + 2.9) * 10)));
        top[cell] = Math.max(top[cell], v.y);
      }
    });
    return top;
  };
  const shapes = CAR_STYLES.map(outline);
  let closest = { gap: Infinity };
  for (let a = 0; a < shapes.length; a++) for (let b = a + 1; b < shapes.length; b++) {
    const gap = shapes[a].reduce((sum, h, i) => sum + Math.abs(h - shapes[b][i]), 0) / 58;
    if (gap < closest.gap) closest = { gap: +gap.toFixed(3), pair: CAR_STYLES[a] + " / " + CAR_STYLES[b] };
  }
  console.log(JSON.stringify({ closest }));
  assert.ok(closest.gap > 0.06, `${closest.pair} look alike: ${closest.gap} m apart on average`);
});

console.log(failures.length ? "FAILED: " + failures.join("; ") : "All car checks passed.");
process.exitCode = failures.length ? 1 : 0;
