import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
// The catalogue is plain data with type annotations, which Node reads as it is.
const { CARS } = await import("../src/vehicle/CarCatalog.ts");
const { TRACKS } = await import("../src/track/TrackCatalog.ts");
const BASE = process.env.GAME_URL ?? "http://127.0.0.1:5173/";
mkdirSync("artifacts", { recursive: true });
// Headless Chromium renders in software unless asked not to, and at one frame a second the
// countdown alone outlasts the timeouts below. These flags put it on the real GPU when there is one.
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(120000); // a click waits out shaders being made, which is slow on a busy machine
const errors = [], warnings = [];
page.on("pageerror", error => errors.push(error.message));
page.on("console", message => {
  if (message.type() === "error") errors.push(message.text());
  if (message.type() === "warning") warnings.push(message.text());
});
try {
  await page.goto(BASE);
  await page.locator("#start-button").waitFor({ state: "visible", timeout: 60000 });
  await page.waitForTimeout(600);
  assert.equal(await page.locator(".track-card").count(), TRACKS.length, "the grid should offer every circuit");
  assert.equal(await page.locator(".track-card.selected").count(), 1);
  assert.equal(await page.locator(".car-card").count(), CARS.length, "the garage should offer every car in the catalogue");
  assert.equal(await page.locator(".track-card").first().getAttribute("data-track"), "neon-district", "the new circuit leads");
  await page.locator('.track-card[data-track="apex-gp"]').click();
  assert.equal(await page.locator(".car-card.selected").count(), 1);
  await page.locator("#garage-button").click();
  await page.locator('.car-card[data-car="thorne-v8"]').click();
  assert.equal(await page.locator('.car-card[data-car="thorne-v8"]').getAttribute("aria-checked"), "true");
  await page.locator("#garage-back").click();
  await page.screenshot({ path: "artifacts/start-desktop.png" });
  await page.locator("#start-button").click();
  await page.waitForFunction(() => window.__racing && window.__racing.countdown === 0, null, { timeout: 240000 });
  await page.waitForTimeout(150);
  await page.screenshot({ path: "artifacts/race-desktop.png" });
  await page.keyboard.down("KeyW"); await page.waitForFunction(() => window.__racing.playerVehicle.telemetry.forwardSpeedMs > 8, { timeout: 20000 }); await page.keyboard.up("KeyW");
  const speed = await page.evaluate(() => window.__racing.playerVehicle.telemetry.forwardSpeedMs);
  assert.ok(speed > 4, "Browser throttle should accelerate, speed=" + speed);
  await page.keyboard.press("Escape");
  const before = await page.evaluate(() => window.__racing.playerVehicle.position().toArray());
  await page.waitForTimeout(400);
  assert.deepEqual(await page.evaluate(() => window.__racing.playerVehicle.position().toArray()), before);
  await page.locator("#resume-button").click();
  await page.keyboard.press("KeyR");
  await page.waitForTimeout(300);
  // Wait for the car to actually be reversing rather than for a stopwatch: a slow machine
  // simulates less time per frame, and a fixed sleep then fails for no reason worth failing over.
  await page.keyboard.down("KeyS");
  await page.waitForFunction(() => window.__racing.playerVehicle.telemetry.forwardSpeedMs < -1, null, { timeout: 40000 });
  await page.keyboard.up("KeyS");
  // C walks through all four views and lands back where it began, and the choice is remembered.
  // The key is read once a frame, so each press waits for the one before it to land.
  for (const next of ["far", "bonnet", "driver", "chase"]) {
    await page.keyboard.press("KeyC");
    await page.waitForFunction(view => localStorage.getItem("apex.view") === view, next, { timeout: 10000 });
  }
  await page.keyboard.down("Space");
  assert.equal(await page.evaluate(() => window.__racing.input.sample().handbrake), true, "Space should engage the drift handbrake");
  await page.keyboard.up("Space");
  assert.equal(await page.evaluate(() => window.__racing.input.sample().handbrake), false);
  await page.keyboard.press("KeyR");
  await page.waitForTimeout(500);
  await page.keyboard.down("ShiftLeft");
  assert.equal(await page.evaluate(() => window.__racing.input.sample().boost), true);
  assert.equal(await page.evaluate(() => window.__racing.input.sample().handbrake), false);
  await page.waitForFunction(() => window.__racing.playerVehicle.telemetry.boosting);
  assert.equal(await page.evaluate(() => window.__racing.playerVehicle.meshes.root.getObjectByName("exhaust-flame").children[0].visible), true);
  await page.waitForTimeout(600);
  await page.screenshot({ path: "artifacts/boost-desktop.png" });
  await page.keyboard.up("ShiftLeft");
  await page.waitForFunction(() => !window.__racing.playerVehicle.telemetry.boosting);
  await page.keyboard.down("KeyW");
  await page.waitForFunction(() => window.__racing.playerVehicle.telemetry.forwardSpeedMs > 10);
  await page.keyboard.down("Space");
  await page.keyboard.down("KeyD");
  await page.waitForFunction(() => [...window.__racing.tireSmoke.points.geometry.attributes.alpha.array].some(a => a > 0.1));
  await page.waitForTimeout(250);
  assert.ok(await page.evaluate(() => [...window.__racing.skidMarks.mesh.geometry.attributes.color.array].some((a, i) => i % 4 === 3 && a > 0.1)));
  await page.screenshot({ path: "artifacts/drift-desktop.png" });
  await page.keyboard.up("Space"); await page.keyboard.up("KeyD"); await page.keyboard.up("KeyW");
  // Crash the car into a barrier on purpose and check that parts actually leave it on screen.
  // Point the car at the barrier, let the suspension settle so it is not launched over the wall,
  // then fire it in at 150 km/h. Damage comes in two stages, so this takes two runs at the wall.
  await page.evaluate(() => {
    const g = window.__racing;
    const frame = g.path.frameAtDistance(200);
    frame.point.y = 0;
    window.__crashYaw = Math.atan2(frame.tangent.x, frame.tangent.z) + Math.PI * 0.32;
    window.__crashAt = { x: frame.point.x, y: g.playerVehicle.config.spawnHeight, z: frame.point.z };
    // Put the car on the spot without repairing whatever is already bent.
    window.__aimAtWall = () => {
      const yaw = window.__crashYaw, body = g.playerVehicle.body;
      body.setTranslation(window.__crashAt, true);
      body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    };
    window.__fireAtWall = () => {
      const yaw = window.__crashYaw;
      g.playerVehicle.body.setLinvel({ x: Math.sin(yaw) * 48, y: 0, z: Math.cos(yaw) * 48 }, true);
    };
    window.__crashPoint = frame.point;
  });
  // Waits are in simulated time: under load the game runs slower than the clock on the wall. And the
  // field laps through here, so a run that a passing car spoils starts over with a repaired car.
  const simulate = async ms => {
    const until = await page.evaluate(add => window.__racing.raceManager.clockMs + add, ms);
    await page.waitForFunction(at => window.__racing.raceManager.clockMs >= at, until, { timeout: 60000 });
  };
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.evaluate(() => window.__racing.playerVehicle.resetTo(window.__crashPoint, window.__crashYaw));
    await simulate(700);
    await page.evaluate(() => window.__fireAtWall());
    await simulate(1500);
    const worst = await page.evaluate(() => window.__racing.playerVehicle.damage.worstCorner);
    console.log(`run ${attempt + 1} at the wall: worst corner ${worst.toFixed(2)}`);
    if (worst > 0.55) break;
  }
  const bent = await page.evaluate(() => ({
    broken: window.__racing.playerVehicle.telemetry.brokenParts,
    debris: window.__racing.debris.count,
    wingVisible: window.__racing.playerVehicle.meshes.frontWing.visible,
    looseMarkers: document.querySelectorAll('[data-el="damage"] .loose').length,
    readout: document.querySelector('[data-el="damagepct"]').textContent,
  }));
  assert.equal(bent.broken, 0, "one hit must only bend the car, never detach: " + JSON.stringify(bent));
  assert.equal(bent.debris, 0, "nothing should have come off yet: " + JSON.stringify(bent));
  assert.equal(bent.wingVisible, true);
  assert.ok(bent.looseMarkers > 0, "the panel must warn that something is hanging: " + JSON.stringify(bent));
  assert.notEqual(bent.readout, "0%");
  await page.screenshot({ path: "artifacts/crash-bent.png" });

  // Back into the same barrier: the second hit is the one that tears parts off.
  for (let attempt = 0; attempt < 4; attempt++) {
    if (await page.evaluate(() => window.__racing.playerVehicle.telemetry.brokenParts > 0)) break;
    await page.evaluate(() => window.__aimAtWall());
    await simulate(500);
    await page.evaluate(() => window.__fireAtWall());
    await simulate(1500);
  }
  await page.waitForFunction(() => window.__racing.playerVehicle.telemetry.brokenParts > 0, null, { timeout: 15000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: "artifacts/crash-damage.png" });
  const crash = await page.evaluate(() => ({
    broken: window.__racing.playerVehicle.telemetry.brokenParts,
    damage: window.__racing.playerVehicle.telemetry.damage,
    debris: window.__racing.debris.count,
    wingVisible: window.__racing.playerVehicle.meshes.frontWing.visible,
    // The HUD has to say so too, or the player has no way to know what is bent.
    readout: document.querySelector('[data-el="damagepct"]').textContent,
    critical: document.querySelector('[data-el="damage"]').classList.contains("critical"),
    goneMarkers: document.querySelectorAll('[data-el="damage"] .gone').length,
    stillLoose: [...document.querySelectorAll('[data-el="damage"] .gone')].filter(e => e.classList.contains("loose")).length,
  }));
  assert.ok(crash.broken > 0, "a 150 km/h barrier hit should break something: " + JSON.stringify(crash));
  assert.ok(crash.debris > 0, "broken parts must appear as debris in the scene: " + JSON.stringify(crash));
  assert.equal(crash.wingVisible, false, "a broken front wing must stop being drawn on the car");
  assert.notEqual(crash.readout, "0%", "the damage panel must report the hit: " + JSON.stringify(crash));
  assert.equal(crash.critical, true, "a wrecked car should light the panel up");
  assert.ok(crash.goneMarkers > 0, "the panel must mark the parts that have gone");
  assert.equal(crash.stillLoose, 0, "a part that has gone must stop being marked as merely loose");
  await page.keyboard.press("KeyR");
  await simulate(400);
  const repaired = await page.evaluate(() => ({
    broken: window.__racing.playerVehicle.telemetry.brokenParts,
    wingVisible: window.__racing.playerVehicle.meshes.frontWing.visible,
    readout: document.querySelector('[data-el="damagepct"]').textContent,
    goneMarkers: document.querySelectorAll('[data-el="damage"] .gone').length,
    looseMarkers: document.querySelectorAll('[data-el="damage"] .loose').length,
    wingStraight: window.__racing.playerVehicle.meshes.frontWing.rotation.z === 0,
  }));
  assert.equal(repaired.broken, 0, "the R recovery must put the car back together");
  assert.equal(repaired.wingVisible, true);
  assert.equal(repaired.readout, "0%", "a repaired car must read zero damage");
  assert.equal(repaired.goneMarkers, 0);
  assert.equal(repaired.looseMarkers, 0);
  assert.equal(repaired.wingStraight, true, "a repair must straighten a bent wing, not just re-show it");

  const diagnostics = await page.evaluate(() => ({
    cars: window.__racing.raceManager.racers.length,
    playerCar: window.__racing.playerVehicle.car.id,
    reflectionProbe: !!window.__racing.scene.environment,
    environmentIntensity: window.__racing.scene.environmentIntensity,
    shells: [...new Set(window.__racing.aiEntries.map(e => e.vehicle.car.style))].sort(),
    playerShellOnGrid: window.__racing.aiEntries.filter(e => e.vehicle.car.id === window.__racing.playerVehicle.car.id).length,
    drawCalls: window.__racing.renderer.info.render.calls,
    triangles: window.__racing.renderer.info.render.triangles,
    ai: window.__racing.aiEntries.map(e => ({ name: e.racer.name, speed: e.vehicle.telemetry.speedKmh, progress: e.racer.distanceTraveled })),
  }));
  assert.equal(diagnostics.cars, 12);
  assert.equal(diagnostics.playerCar, "thorne-v8", "the picked car must be the one you drive");
  assert.equal(diagnostics.reflectionProbe, true, "the sky has to be baked into a reflection probe");
  assert.ok(diagnostics.environmentIntensity > 0);
  assert.ok(diagnostics.shells.length >= 3, "the grid must field a mixed set of shells: " + diagnostics.shells);
  assert.equal(diagnostics.playerShellOnGrid, 0, "no opponent should be driving your exact car");
  await page.setViewportSize({ width: 640, height: 1138 });
  await page.keyboard.press("KeyR"); await page.waitForTimeout(700);
  await page.screenshot({ path: "artifacts/race-portrait.png" });

  const mobileContext = await browser.newContext({ viewport: { width: 640, height: 1138 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  const mobile = await mobileContext.newPage();
  mobile.setDefaultTimeout(120000); // a click waits out shaders being made, which is slow on a busy machine
  mobile.on("pageerror", error => errors.push(error.message));
  await mobile.goto(BASE);
  await mobile.locator("#start-button").waitFor({ state: "visible", timeout: 60000 });
  await mobile.locator("#start-button").tap();
  await mobile.locator(".touch-controls").waitFor({ state: "visible" });
  await mobile.waitForFunction(() => window.__racing && window.__racing.countdown === 0, null, { timeout: 240000 });
  assert.equal(await mobile.locator('[data-control="KeyA"]').count(), 0, "the arrow keys gave way to the steering pad");
  const gasBox = await mobile.locator('[data-control="KeyW"]').boundingBox();
  const padBox = await mobile.locator("[data-steer-pad]").boundingBox();
  const padX = padBox.x + padBox.width / 2, padY = padBox.y + padBox.height * 0.6;
  const session = await mobileContext.newCDPSession(mobile);
  // Throttle under one thumb, steering under the other: both have to work at the same time.
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [
    { x: gasBox.x + gasBox.width / 2, y: gasBox.y + gasBox.height / 2, id: 1 },
    { x: padX, y: padY, id: 2 },
  ]});
  const resting = await mobile.evaluate(() => window.__racing.input.sample());
  assert.equal(resting.throttle, 1, "the GO button must hold throttle while the other thumb steers");
  assert.equal(resting.steer, 0, "a thumb that has not moved yet is dead centre");
  // Steering is proportional: a short drag is a small input, not full lock.
  await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [
    { x: gasBox.x + gasBox.width / 2, y: gasBox.y + gasBox.height / 2, id: 1 },
    { x: padX - 26, y: padY, id: 2 },
  ]});
  // CDP dispatch and the renderer are not in lockstep, so wait for the value rather than read once.
  await mobile.waitForFunction(() => {
    const s = window.__racing.input.sample().steer;
    return s < -0.05 && s > -0.95;
  }, null, { timeout: 8000 }).catch(async () => {
    throw new Error("a short drag should be a partial input, got " +
      await mobile.evaluate(() => window.__racing.input.sample().steer));
  });
  await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [
    { x: gasBox.x + gasBox.width / 2, y: gasBox.y + gasBox.height / 2, id: 1 },
    { x: padBox.x + padBox.width - 6, y: padY, id: 2 },
  ]});
  await mobile.waitForFunction(() => window.__racing.input.sample().steer === 1, null, { timeout: 8000 })
    .catch(async () => {
      throw new Error("dragging to the far edge of the pad should be full lock, got " +
        await mobile.evaluate(() => window.__racing.input.sample().steer));
    });
  assert.equal(await mobile.evaluate(() => document.querySelector("[data-steer-pad]").classList.contains("active")), true);
  const driftBox = await mobile.locator('[data-control="Space"]').boundingBox();
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [
    { x: driftBox.x + driftBox.width / 2, y: driftBox.y + driftBox.height / 2, id: 3 },
  ]});
  assert.equal(await mobile.evaluate(() => window.__racing.input.sample().handbrake), true, "the DRIFT touch button should engage the handbrake");
  await session.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
  const released = await mobile.evaluate(() => window.__racing.input.sample());
  assert.equal(released.throttle, 0); assert.equal(released.steer, 0);
  assert.equal(await mobile.evaluate(() => document.querySelector("[data-steer-pad]").classList.contains("active")), false);
  // Nothing may overflow or overlap once the HUD has to share the screen with a thumb band.
  const fit = await mobile.evaluate(() => {
    const rect = (sel) => { const el = document.querySelector(sel); return el && el.getBoundingClientRect(); };
    const overlaps = (a, b) => a && b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const left = rect(".hud-left"), right = rect(".hud-right"), bottom = rect(".hud-bottom");
    const drive = rect(".drive-pad");
    return {
      scrollX: document.documentElement.scrollWidth > innerWidth,
      leftHitsRight: overlaps(left, right),
      leftHitsBottom: overlaps(left, bottom),
      rightHitsBottom: overlaps(right, bottom),
      bottomHitsButtons: overlaps(bottom, drive),
      offScreen: [left, right, bottom].some(r => r && (r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.left < -1)),
    };
  });
  assert.deepEqual(fit, { scrollX: false, leftHitsRight: false, leftHitsBottom: false,
    rightHitsBottom: false, bottomHitsButtons: false, offScreen: false },
    "the racing HUD must not collide with itself or run off a phone screen: " + JSON.stringify(fit));
  assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await mobile.locator("#pause-button").tap();
  await mobile.locator("#resume-button").waitFor({ state: "visible" });
  await mobile.locator("#resume-button").tap();
  await mobile.screenshot({ path: "artifacts/race-touch.png" });
  await mobileContext.close();

  // Race a lap of each new circuit for real: a layout can pass the geometry tests and still
  // break in the browser (missing kerbs, a barrier across the crossover, a scenery crash).
  const tours = {};
  for (const id of ["switchback-park", "infinity-drift"]) {
    const tour = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    tour.setDefaultTimeout(120000); // a click waits out shaders being made, which is slow on a busy machine
    tour.on("pageerror", error => errors.push(id + ": " + error.message));
    tour.on("console", message => { if (message.type() === "error") errors.push(id + ": " + message.text()); });
    await tour.goto(BASE);
    await tour.locator(`.track-card[data-track="${id}"]`).click();
    await tour.locator("#start-button").click();
    await tour.waitForFunction(() => window.__racing && window.__racing.countdown === 0, null, { timeout: 240000 });
    await tour.keyboard.down("KeyW");
    await tour.waitForTimeout(6000);
    await tour.keyboard.up("KeyW");
    tours[id] = await tour.evaluate(() => ({
      track: window.__racing.track.id,
      halfWidth: window.__racing.path.halfWidth,
      laps: window.__racing.track.laps,
      offTrack: window.__racing.path.projectPoint(window.__racing.playerVehicle.position()).distance,
      drawCalls: window.__racing.renderer.info.render.calls,
      props: window.__racing.scene.getObjectByName("trackside").children.reduce((sum, child) =>
        sum + child.children.reduce((n, mesh) => n + (mesh.count ?? 0), 0), 0),
      floodlights: window.__racing.scene.children.filter(child => child.isPointLight && child.intensity > 0).length,
    }));
    assert.equal(tours[id].track, id, "the picked circuit must be the one that loads");
    assert.ok(tours[id].props > 500, "the trackside model must load and be laid out: " + tours[id].props);
    assert.equal(tours[id].floodlights > 0, id === "infinity-drift", "only the blue-hour circuit burns its floodlights");
    await tour.screenshot({ path: `artifacts/track-${id}.png` });
    await tour.close();
  }

  // The pause screen has to offer a way back out of the race.
  const menuPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  menuPage.setDefaultTimeout(120000); // a click waits out shaders being made, which is slow on a busy machine
  menuPage.on("pageerror", error => errors.push("menu: " + error.message));
  menuPage.on("console", message => { if (message.type() === "error") errors.push("menu: " + message.text()); });
  // Picture and view chosen on the start screen have to reach the race. This one runs in the city.
  await menuPage.goto(BASE);
  await menuPage.locator('#start-screen [data-group="quality"] [data-value="low"]').click();
  await menuPage.locator('#start-screen [data-group="view"] [data-value="driver"]').click();
  await menuPage.locator("#start-button").click();
  await menuPage.waitForFunction(() => window.__racing && window.__racing.countdown === 0, null, { timeout: 240000 });
  const city = await menuPage.evaluate(() => {
    const g = window.__racing, m = g.playerVehicle.meshes, eye = m.root.worldToLocal(g.camera.position.clone());
    return { track: g.track.id, cars: g.raceManager.racers.length, quality: g.quality.id, cockpit: m.cockpit.visible,
      body: m.root.children.some(c => c.isMesh && c.visible), eyeOff: eye.distanceTo(m.eyes.driver) };
  });
  assert.equal(city.track, "neon-district");
  assert.equal(city.cars, 8);
  assert.equal(city.quality, "low");
  assert.equal(city.cockpit, true, "the driver's view must draw the cockpit");
  assert.equal(city.body, false, "the outer body must not show through in the driver's view");
  assert.ok(city.eyeOff < 0.3, "the camera must sit at the driver's eyes: " + city.eyeOff);
  await menuPage.screenshot({ path: "artifacts/city-driver-low.png" });
  await menuPage.locator("#pause-button").click();
  await menuPage.screenshot({ path: "artifacts/pause.png" });
  await menuPage.locator("#menu-button").waitFor({ state: "visible" });
  await menuPage.locator("#menu-button").click();
  // The start screen is static markup, so wait for the cards the script builds rather than the button.
  await menuPage.locator(".track-card").first().waitFor({ state: "visible", timeout: 30000 });
  assert.equal(await menuPage.locator(".track-card").count(), TRACKS.length, "leaving a race must land back on the track picker");
  assert.ok(await menuPage.locator("#start-button").isVisible());
  await menuPage.close();

  console.log(JSON.stringify({ errors, warnings, speed, bent, crash, diagnostics, tours, city, menu: "passed", touch: "passed" }, null, 2));
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
