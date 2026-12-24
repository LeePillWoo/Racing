// Checks on the city's layout: everything src/city plans, short of handing it to a graphics card.
//   node tests/city.mjs
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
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
// A canvas that accepts every drawing call and draws nothing: only the atlas positions matter here.
const pen = new Proxy({}, { get: (_, key) => key === "createLinearGradient" ? () => ({ addColorStop() {} }) : () => {}, set: () => true });
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => pen }) };

const THREE = await import("three");
const { TRACKS } = await import("../src/track/TrackCatalog.ts");
const { TrackPath } = await import("../src/track/TrackPath.ts");
const { barrierOffset } = await import("../src/track/RoadMesh.ts");
const { planCity } = await import("../src/city/NeonCity.ts");
const { createShopAtlas, createSignAtlas } = await import("../src/city/CityTextures.ts");
const { HEADROOM } = await import("../src/city/Structures.ts");
const { LOOKS } = await import("../src/city/Districts.ts");

const shops = createShopAtlas(), signs = createSignAtlas();
let passed = 0;
function check(name, run) { run(); passed++; console.log("PASS " + name); }

for (const def of TRACKS.filter(track => track.scenery === "city")) {
  const path = new TrackPath(def), city = planCity(path, shops, signs), kerb = barrierOffset(path), piles = [...city.batch.piles.values()];

  check(def.id + ": districts cover the lap in order", () => {
    const { districts } = def.city;
    assert.equal(districts[0].from, 0);
    districts.forEach((d, i) => { assert.ok(LOOKS[d.kind], d.kind); assert.ok(d.from < 1 && (!i || d.from > districts[i - 1].from)); });
    assert.ok(new Set(districts.map(d => d.kind)).size >= 4, "a lap needs at least four kinds of place");
  });

  check(def.id + ": every vertex is a real number", () => {
    for (const pile of piles) for (const list of ["position", "uv", "color", "normal", "albedo"])
      assert.ok(pile[list].every(Number.isFinite), `${pile.kind}:${pile.chunk} ${list} has a bad value at ${pile[list].findIndex(v => !Number.isFinite(v))}`);
  });

  check(def.id + ": nothing stands in the road or hangs into the high camera", () => {
    const p = new THREE.Vector3();
    for (const pile of piles) for (let i = 0; i < pile.position.length; i += 12) {
      // Quads are sampled at their corners and middle, so one spanning the road cannot slip through.
      const corners = [0, 3, 6, 9].map(k => pile.position.slice(i + k, i + k + 3)), middle = [0, 1, 2].map(k => corners.reduce((sum, c) => sum + c[k] / 4, 0));
      for (const [x, y, z] of [...corners, middle]) {
        if (y >= HEADROOM - 0.7) continue;
        const { distance } = path.projectPoint(p.set(x, 0, z));
        assert.ok(distance > kerb - 0.6, `${pile.kind}:${pile.chunk} reaches ${(kerb - distance).toFixed(1)} m into the road at height ${y.toFixed(1)}`);
      }
    }
  });

  check(def.id + ": lettering runs to the reader's right", () => {
    for (const pile of piles) if (["sign", "screen", "shop", "farSign"].includes(pile.kind)) for (let q = 0; q < pile.position.length / 12; q++) {
      const at = k => new THREE.Vector3().fromArray(pile.position, q * 12 + k * 3), normal = new THREE.Vector3().fromArray(pile.normal, q * 12);
      const readersRight = normal.clone().negate().cross(new THREE.Vector3(0, 1, 0));
      assert.ok(at(1).sub(at(0)).dot(readersRight) > 0, `${pile.kind}:${pile.chunk} has a sign written backwards`);
      assert.ok(pile.uv[q * 8 + 2] > pile.uv[q * 8], "the picture itself must not be flipped");
    }
  });

  check(def.id + ": stays inside the geometry budget", () => {
    // Drawn twice a frame, once for the wet road. The reference laptop's graphics are integrated.
    assert.ok(city.batch.triangles < 190000, "triangles: " + city.batch.triangles);
    assert.ok(piles.length < 190, "draw calls for the whole lap: " + piles.length);
  });

  check(def.id + ": lamps stand only where the road shader paints their light", () => {
    assert.ok(city.lamps.length >= 2);
    for (const lamp of city.lamps) assert.ok(LOOKS[city.districts.kind(path.projectPoint(lamp).u)].lamps > 0);
  });
  console.log(`     ${def.id}: ${Math.round(path.totalLength)} m, ${city.batch.triangles} triangles, ${piles.length} piles, ${city.plots.length} buildings`);
}
console.log(`${passed} city checks passed`);
