// Checks on the car models themselves: node tests/cars.mjs. No browser, no physics, a few seconds.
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
const { CAR_STYLES, buildCarMesh, loadCarModels, modelFile } = await import("../src/vehicle/CarMesh.ts");
const { DEFAULT_VEHICLE_CONFIG: config } = await import("../src/vehicle/VehicleConfig.ts");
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
