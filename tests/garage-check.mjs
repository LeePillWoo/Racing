// The garage and the sound, in the installed Chrome. Needs the dev server; run by `npm run test:browser`.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";
const BASE = process.env.GAME_URL ?? "http://127.0.0.1:5173/";
mkdirSync("artifacts", { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(120000); // a click waits out shaders being made, which is slow on a busy machine
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  // A car this version does not have must not strand the player.
  await page.addInitScript(() => localStorage.getItem("apex.garage") ?? localStorage.setItem("apex.garage", '{"car":"gone","paints":{"gone":"red"}}'));
  await page.goto(BASE);
  await page.locator(".track-card").first().waitFor({ timeout: 60000 });
  const ready = () => page.waitForFunction(() => document.getElementById("garage-status").textContent === "", null, { timeout: 60000 });
  const shown = () => page.locator("#garage-car-name").textContent();
  await page.locator("#garage-button").click(); await ready();
  const first = await shown();
  assert.ok(first, "an unknown saved car falls back to a real one");
  assert.equal(await page.locator("#garage-screen .car-card.selected").count(), 1);

  // Every car stands in the garage, whatever the catalogue holds. The last one goes to the race.
  const cards = page.locator("#garage-screen .car-card"), total = await cards.count();
  let name, id, colour;
  for (let i = 0; i < total; i++) {
    await cards.nth(i).click(); await ready();
    name = await shown(); id = await cards.nth(i).getAttribute("data-car");
    assert.equal(name, await cards.nth(i).locator(".car-name").textContent());
    assert.equal(await page.locator(".spec").count(), 4);
  }
  assert.match(await page.locator("#compare-note").textContent(), /세로선/);
  assert.ok(await page.locator(".swatch").count() >= 4, "every car comes in colours of its own");
  const swatch = page.locator(".swatch").nth(3); await swatch.click(); colour = await swatch.getAttribute("data-paint");
  assert.equal(await swatch.getAttribute("aria-checked"), "true");
  await page.locator("#garage-view").focus(); await page.keyboard.press("ArrowLeft");
  await page.locator('#garage-screen [data-group="quality"] [data-value="low"]').click();
  await page.locator('#garage-screen [data-group="motion"] [data-value="calm"]').click();
  await page.locator('#garage-screen [data-group="volume"] [data-value="low"]').click();
  await page.screenshot({ path: "artifacts/garage.png" });
  await page.keyboard.press("Escape");
  assert.ok(await page.locator("#start-button").isVisible(), "Escape leaves the garage");
  assert.equal(await page.locator("#my-car-name").textContent(), name);

  await page.reload(); await page.locator(".track-card").first().waitFor();
  assert.equal(await page.locator("#my-car-name").textContent(), name, "the choice outlives the page");
  // Nothing may run off the screen on a phone, either way up.
  await page.locator("#garage-button").click(); await ready();
  for (const [width, height] of [[390, 844], [844, 390]]) {
    await page.setViewportSize({ width, height });
    const fit = await page.evaluate(() => ({ wide: document.documentElement.scrollWidth > innerWidth,
      start: document.getElementById("garage-start").getBoundingClientRect().bottom <= innerHeight, view: document.getElementById("garage-view").clientHeight }));
    assert.ok(!fit.wide && fit.start && fit.view > 120, `${width}x${height}: ` + JSON.stringify(fit));
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator("#garage-start").click();
  await page.waitForFunction(() => window.__racing?.countdown === 0, null, { timeout: 120000 });
  const race = await page.evaluate(() => {
    const g = window.__racing;
    return { car: g.playerVehicle.car.id, body: "#" + g.playerVehicle.meshes.bodyMaterial.color.getHexString(), quality: g.quality.id,
      rivals: g.aiEntries.map(e => e.vehicle.car.id), lively: g.chaseCamera.lively, volume: g.sound.volume, canvases: document.querySelectorAll("#garage-screen canvas").length };
  });
  assert.equal(race.car, id); assert.equal(race.body, colour); assert.equal(race.quality, "low");
  assert.equal(new Set([race.car, ...race.rivals]).size, 8, "eight cars, all different: " + race.rivals);
  assert.equal(race.lively, 0); assert.equal(race.volume, "low");
  await page.locator("#pause-button").click();
  await page.locator('#pause-screen [data-group="motion"] [data-value="full"]').click();
  await page.locator('#pause-screen [data-group="volume"] [data-value="off"]').click();
  assert.deepEqual(await page.evaluate(() => [window.__racing.chaseCamera.lively, window.__racing.sound.volume]), [1, "off"]);
  await page.screenshot({ path: "artifacts/garage-pause.png" });

  // The sound rendered faster than real time, and listened to by numbers: loudness, and pitch by zero crossings.
  const heard = await page.evaluate(async () => {
    const { Sound } = await import("/src/audio/Sound.ts");
    const still = { revs: 0.12, throttle: 0, speedKmh: 0, slide: 0, boosting: false, wet: false, inside: false, rival: { revs: 0, near: 0 } };
    const listen = async (state, volume = "mid", act) => {
      const context = new OfflineAudioContext(1, 44100, 44100), sound = new Sound(context, volume);
      sound.update({ ...still, ...state }); act?.(sound);
      const wave = (await context.startRendering()).getChannelData(0).subarray(22050);
      let sum = 0, peak = 0, turns = 0;
      for (let i = 1; i < wave.length; i++) { sum += wave[i] ** 2; peak = Math.max(peak, Math.abs(wave[i])); if (wave[i] > 0 !== wave[i - 1] > 0) turns++; }
      return { rms: +Math.sqrt(sum / wave.length).toFixed(4), peak: +peak.toFixed(3), turns };
    };
    return {
      idle: await listen({}), flatOut: await listen({ revs: 0.9, throttle: 1, speedKmh: 180 }), rain: await listen({ wet: true }),
      slide: await listen({ slide: 1, speedKmh: 80 }), rolling: await listen({ speedKmh: 80 }),
      boost: await listen({ revs: 0.9, throttle: 1, speedKmh: 180, boosting: true }),
      loud: await listen({ revs: 0.9, throttle: 1, speedKmh: 180, boosting: true, slide: 1, wet: true, rival: { revs: 1, near: 1 } }, "high", s => s.hit(1)),
      quiet: await listen({ revs: 0.9, throttle: 1, speedKmh: 180 }, "low"), off: await listen({ revs: 0.9, throttle: 1 }, "off"),
      paused: await listen({ revs: 0.9, throttle: 1 }, "mid", s => s.setPaused(true)),
    };
  });
  console.log(JSON.stringify({ race, heard }, null, 1));
  assert.ok(heard.idle.rms > 0.004, "the engine idles audibly");
  assert.ok(heard.flatOut.rms > heard.idle.rms * 1.3 && heard.flatOut.turns > heard.idle.turns * 2, "it climbs in pitch and loudness");
  assert.ok(heard.boost.rms > heard.flatOut.rms * 1.05 && heard.slide.rms > heard.rolling.rms * 1.1 && heard.rain.turns > heard.idle.turns);
  assert.ok(heard.loud.peak <= 1, "everything at once must not clip: " + heard.loud.peak);
  assert.ok(heard.quiet.rms < heard.flatOut.rms * 0.7);
  assert.ok(heard.off.peak < 0.002 && heard.paused.peak < 0.002, "off means silent");
  assert.deepEqual(errors, []);
  console.log("Garage and sound checks passed.");
} finally { await browser.close(); }
