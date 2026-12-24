import * as THREE from "three";
import type { VehicleTelemetry } from "./Vehicle";

const WIDTH = 384, HEIGHT = 128;

/**
 * A working display for the dashboard: revs, gear and speed. It finds its own place by the dark glass
 * modelled into the cockpit, so any new car whose dash has a glass panel gets one.
 */
export class Instruments {
  readonly mesh: THREE.Mesh;
  private readonly context: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private shown = "";

  static fit(cockpit: THREE.Object3D, accent: THREE.ColorRepresentation): Instruments | undefined {
    if (typeof document === "undefined") return undefined;
    let glass: THREE.Mesh | undefined;
    cockpit.traverse(node => { if (node instanceof THREE.Mesh && node.userData.kind === "glass") glass ??= node; });
    return glass && new Instruments(glass, accent);
  }

  private readonly accent: string;

  private constructor(glass: THREE.Mesh, accent: THREE.ColorRepresentation) {
    // Some cars are trimmed in black, which would vanish on the dark display.
    const trim = new THREE.Color(accent), hsl = trim.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
    this.accent = "#" + trim.setHSL(hsl.h, hsl.s, Math.max(hsl.l, 0.6), THREE.SRGBColorSpace).getHexString();
    glass.geometry.computeBoundingBox();
    const box = glass.geometry.boundingBox!, size = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
    const canvas = document.createElement("canvas");
    canvas.width = WIDTH; canvas.height = HEIGHT;
    this.context = canvas.getContext("2d")!;
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    const slope = Math.atan2(size.z, size.y), tall = Math.hypot(size.y, size.z);
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(size.x * 0.97, tall * 0.94), new THREE.MeshBasicMaterial({ map: this.texture, fog: false }));
    // Faces back along the car, leaning away at the top the way the glass does.
    this.mesh.rotation.set(-slope, Math.PI, 0, "YXZ");
    this.mesh.position.set(centre.x, centre.y + 0.006, centre.z - 0.012);
    glass.parent!.add(this.mesh);
  }

  update(t: VehicleTelemetry): void {
    const lit = Math.round(t.rpmFraction * 24), speed = Math.round(t.speedKmh);
    const state = `${lit}|${speed}|${t.gear}|${t.boosting}`;
    if (state === this.shown) return;
    this.shown = state;
    const c = this.context, accent = this.accent;
    c.fillStyle = "#05080f"; c.fillRect(0, 0, WIDTH, HEIGHT);
    // The rim of the wheel covers the top corners, so everything sits low and towards the middle.
    for (let i = 0; i < 24; i++) {
      c.fillStyle = i >= lit ? "#1b2536" : i > 19 ? "#ff3148" : i > 15 ? "#ffd04a" : accent;
      c.fillRect(48 + i * 12, 108, 9, 14);
    }
    c.textBaseline = "alphabetic"; c.fillStyle = "#eef5ff";
    c.font = "800 72px 'Segoe UI', sans-serif"; c.textAlign = "center"; c.fillText(t.gear, WIDTH / 2, 96);
    c.font = "700 44px 'Segoe UI', sans-serif"; c.textAlign = "right"; c.fillText(String(speed), 144, 78);
    c.font = "600 16px 'Segoe UI', sans-serif"; c.fillStyle = "#8fa3ba"; c.fillText("km/h", 144, 98);
    c.textAlign = "left"; c.fillText("부스터", 240, 98);
    c.fillStyle = "#1b2536"; c.fillRect(240, 52, 92, 26);
    c.fillStyle = t.boosting ? "#8fd2ff" : accent; c.fillRect(240, 52, 92 * Math.min(1, t.boostRemainingSec / 3.2), 26);
    this.texture.needsUpdate = true;
  }
}
