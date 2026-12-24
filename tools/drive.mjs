// Drives the running game on this machine's GPU with the AI at the player's wheel: takes
// screenshots, and measures frame times. Needs the dev server (npm run dev).
//   node tools/drive.mjs --track neon-district --car noctis --quality high --view chase --seconds 20 --shots 3,9 --out artifacts/neon
// The result carries the processor load before the browser started (cpuBefore): much above 40 and the
// frame rate says more about whatever else is running than about the game.
// --view takes several, comma separated: one race, and each view gets its own shots and measurement.
// Options: --url, --size 1920x1080, --warmup 3 (seconds driven before measuring), --no-hud, --quiet-below 45
import { parseArgs } from "node:util";
import { cpus } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright-core";

/** Share of the whole processor in use over three seconds. */
async function cpuLoad() {
  const total = () => cpus().reduce((sum, { times }) => {
    const all = Object.values(times).reduce((a, b) => a + b, 0);
    return [sum[0] + all, sum[1] + times.idle];
  }, [0, 0]);
  const before = total(); await sleep(3000); const after = total();
  return Math.round(100 * (1 - (after[1] - before[1]) / (after[0] - before[0])));
}

const { values: opt } = parseArgs({ options: {
  url: { type: "string", default: "http://127.0.0.1:5173/" },
  track: { type: "string" }, car: { type: "string" }, quality: { type: "string" }, view: { type: "string" },
  size: { type: "string", default: "1920x1080" },
  seconds: { type: "string", default: "0" }, warmup: { type: "string", default: "4" },
  shots: { type: "string", default: "" }, out: { type: "string", default: "artifacts/drive" },
  // Stunts, comma separated: "boost" keeps it lit, "drift" throws the car sideways every few seconds, "wall" runs it into the barrier.
  hold: { type: "string", default: "" },
  "no-hud": { type: "boolean", default: false },
  // Hold off until everything else on the machine uses less than this share of the processor.
  "quiet-below": { type: "string", default: "101" },
} });
const [width, height] = opt.size.split("x").map(Number);
let cpuBefore = await cpuLoad();
for (let tries = 0; cpuBefore >= Number(opt["quiet-below"]) && tries < 200; tries++) cpuBefore = await cpuLoad();
const browser = await chromium.launch({ channel: "chrome", headless: true,
  args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] });
try {
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  if (opt.quality) await page.addInitScript(q => localStorage.setItem("apex.quality", q), opt.quality);
  const views = opt.view?.split(",") ?? [undefined];
  if (views[0]) await page.addInitScript(v => localStorage.setItem("apex.view", v), views[0]);
  await page.goto(opt.url);
  await page.locator(".track-card").first().waitFor({ timeout: 60000 });
  if (opt.track) await page.locator(`[data-track="${opt.track}"]`).click();
  if (opt.car) {
    await page.locator("#garage-button").click();
    await page.locator(`.car-card[data-car="${opt.car}"]`).click();
    await page.locator("#garage-back").click();
  }
  await page.locator("#start-button").click();
  await page.waitForFunction(() => window.__racing?.countdown === 0, null, { timeout: 240000 })
    .catch(async error => {
      throw new Error(`${error.message}\nloading: ${await page.locator("#loading-label").textContent()}  countdown: ${await page.evaluate(() => window.__racing?.countdown)}\n${errors.join("\n")}`);
    });
  if (opt["no-hud"]) await page.addStyleTag({ content: "#app > :not(canvas){display:none!important}" });

  const info = await page.evaluate(hold => {
    const g = window.__racing, gl = g.renderer.getContext();
    // The same driver the opponents use, put behind the player's wheel.
    const Driver = g.aiEntries[0].controller.constructor;
    const driver = new Driver(g.path, g.racingLine, g.playerRacer, g.aiEntries[0].controller.personality,
      g.raceManager.racers, racer => g.raceManager.resetRacerToTrack(racer));
    let step = 0;
    g.input.sample = () => {
      const input = driver.sample(1 / 60), t = (step += 1) && performance.now() / 1000, fast = g.playerVehicle.telemetry.speedKmh > 70;
      if (hold.includes("boost")) { g.playerVehicle.drift.boostRemaining = 3; Object.assign(input, { boost: true, brake: 0, handbrake: false }); }
      if (hold.includes("drift") && fast && t % 3.2 < 1.7) Object.assign(input, { handbrake: t % 3.2 < 0.55, steer: 1, throttle: 1, brake: 0 });
      if (hold.includes("wall") && fast && t % 5 < 1.6) Object.assign(input, { steer: 1, throttle: 1, brake: 0 });
      return input;
    };
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    window.__frames = [];
    let last = 0;
    const tick = now => { if (last) window.__frames.push(now - last); last = now; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    return { gpu: gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER), buffer: [gl.drawingBufferWidth, gl.drawingBufferHeight] };
  }, opt.hold);
  for (const view of views) {
    if (view) await page.evaluate(v => window.__racing.setView(v), view);
    let clock = 0;
    for (const at of opt.shots.split(",").filter(Boolean).map(Number)) {
      await page.waitForTimeout((at - clock) * 1000); clock = at;
      await page.screenshot({ path: `${opt.out}-${views.length > 1 ? `${view}-` : ""}${at}s.png` });
    }
    const result = { track: opt.track, quality: opt.quality ?? "default", view: view ?? "default", viewport: opt.size, cpuBefore, ...info };
    if (Number(opt.seconds) > 0) {
      await page.waitForTimeout(Number(opt.warmup) * 1000);
      await page.evaluate(() => { window.__frames.length = 0; });
      await page.waitForTimeout(Number(opt.seconds) * 1000);
      Object.assign(result, await page.evaluate(() => {
        const g = window.__racing, frames = [...window.__frames].sort((a, b) => a - b);
        const total = frames.reduce((s, v) => s + v, 0), slow = frames.slice(Math.floor(frames.length * 0.99));
        return {
          seconds: +(total / 1000).toFixed(1), frames: frames.length, avgFps: +(1000 * frames.length / total).toFixed(1),
          medianMs: +frames[frames.length >> 1].toFixed(1), p95Ms: +frames[Math.floor(frames.length * 0.95)].toFixed(1),
          low1Fps: +(1000 * slow.length / slow.reduce((s, v) => s + v, 0)).toFixed(1), worstMs: +frames.at(-1).toFixed(1),
          drawCalls: g.renderer.info.render.calls, triangles: g.renderer.info.render.triangles,
          kmh: Math.round(g.playerVehicle.telemetry.speedKmh),
        };
      }));
    }
    console.log(JSON.stringify({ ...result, errors }));
  }
} finally { await browser.close(); }
