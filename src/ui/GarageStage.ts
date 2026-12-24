import * as THREE from "three";
import { Reflector } from "three/addons/objects/Reflector.js";
import { createWetNoise } from "../city/CityTextures";
import { buildCarMesh, roadHeight } from "../vehicle/CarMesh";
import { carModelsReady } from "../vehicle/CarModels";
import type { CarModel } from "../vehicle/CarCatalog";
import { DEFAULT_VEHICLE_CONFIG } from "../vehicle/VehicleConfig";
import { damp } from "../utils/MathUtils";

const BACKDROP = "#070a12";

/** Wet concrete: puddles mirror the car, and the rough parts smear it downwards. */
const FLOOR = {
  name: "GarageFloor",
  uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, noiseMap: { value: null }, backdrop: { value: new THREE.Color(BACKDROP) } },
  vertexShader: /* glsl */ `
uniform mat4 textureMatrix;
varying vec4 vMirror;
varying vec2 vGround;
void main() {
  vMirror = textureMatrix * vec4(position, 1.0);
  vGround = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
  fragmentShader: /* glsl */ `
uniform sampler2D tDiffuse;
uniform sampler2D noiseMap;
uniform vec3 backdrop;
varying vec4 vMirror;
varying vec2 vGround;
void main() {
  vec4 grain = texture2D(noiseMap, vGround * 0.33);
  float blotch = texture2D(noiseMap, vGround * 0.045).b * 0.7 + texture2D(noiseMap, vGround * 0.13).b * 0.3;
  float puddle = smoothstep(0.34, 0.52, blotch);
  vec2 at = vMirror.xy / vMirror.w + (grain.rg - 0.5) * mix(0.030, 0.004, puddle);
  vec3 smear = vec3(0.0);
  for (int i = 0; i < 6; i++) smear += textureLod(tDiffuse, at + vec2(0.0, (float(i) - 2.5) * 0.017), 3.0).rgb;
  vec3 image = mix(smear / 6.0 * (0.34 + grain.a * 0.24), textureLod(tDiffuse, at, 0.6).rgb * 0.68, puddle);
  float range = length(vGround);
  vec3 concrete = vec3(0.013, 0.015, 0.022) * (0.75 + grain.a * 0.5) * mix(1.0, 0.45, puddle) * (1.0 + 2.2 * exp(-range * range * 0.05));
  // Bays marked out in worn paint, either side of the car.
  float mark = 1.0 - smoothstep(0.05, 0.07, abs(abs(vGround.x) - 2.6));
  concrete += vec3(0.10, 0.105, 0.12) * mark * step(abs(vGround.y), 3.4) * smoothstep(0.35, 0.7, grain.a + 0.12);
  gl_FragColor = vec4(mix(backdrop, concrete + image, 1.0 - smoothstep(7.0, 17.0, range)), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
};

/** The car on its turntable: a small scene with a renderer of its own, gone before the race starts. */
export class GarageStage {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 80);
  private readonly floor: Reflector;
  private readonly resizer: ResizeObserver;
  private readonly posts: THREE.Object3D[] = [];
  private car?: THREE.Group;
  private yaw = -0.62;
  private pitch = 0.13;
  private shownYaw = -0.62;
  private shownPitch = 0.13;
  private asked = 0;
  private last = 0;
  private frame = 0;
  private turning: boolean;
  /** Set when something changed that has not been drawn; a still car costs nothing. */
  private stale = true;
  /** Shaders being made. Nothing is drawn, and nothing may be thrown away, until they are done. */
  private making: Promise<unknown> = Promise.resolve();
  private ready = false;

  /** `space` is the part of the canvas no panel covers: the car stands in it, and is dragged by it. */
  constructor(private readonly canvas: HTMLCanvasElement, private readonly space: HTMLElement, calm: boolean) {
    this.turning = !calm;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.scene.background = new THREE.Color(BACKDROP);

    // Tubes in the ceiling and down the back wall. The same tubes make the reflections in the paint.
    const lamps = new THREE.Group();
    const tube = (x: number, y: number, z: number, w: number, h: number, d: number, color: string, power: number): void => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power) }));
      mesh.position.set(x, y, z); lamps.add(mesh);
    };
    for (const x of [-3.4, 0, 3.4]) tube(x, 4.6, 0, 0.22, 0.06, 9, "#dfeaff", 5);
    // A ring of posts round the bay. Those on the camera's side are hidden as it goes round.
    for (let i = 0; i < 10; i++) {
      const angle = (i + 0.5) / 10 * Math.PI * 2;
      tube(Math.sin(angle) * 10.5, 0.95, Math.cos(angle) * 10.5, 0.06, 1.9, 0.06, i % 2 ? "#ff1f86" : "#0fb4ff", 1.7);
      this.posts.push(lamps.children.at(-1)!);
    }
    const room = new THREE.Scene();
    room.background = new THREE.Color("#0b0f19");
    const glow = lamps.clone();
    // Wider panels than the tubes you see, so a door carries a broad highlight and not a thread.
    for (const [x, y, w, h, color] of [[-6.6, 2, 0.1, 2.6, "#ff5fae"], [6.6, 2, 0.1, 2.6, "#4cc4ff"]] as const) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(w, h, 11), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(0.3) }));
      panel.position.set(x, y, 0); glow.add(panel);
    }
    const ceiling = new THREE.Mesh(new THREE.BoxGeometry(9, 0.05, 10), new THREE.MeshBasicMaterial({ color: "#5a6680" }));
    ceiling.position.y = 4.8; glow.add(ceiling); room.add(glow);
    this.making = this.reflect(room);
    this.scene.environmentIntensity = 1.35;
    this.scene.add(lamps);
    const key = new THREE.DirectionalLight("#e8efff", 1.9); key.position.set(3, 7, 4);
    const pink = new THREE.DirectionalLight("#ff8cc6", 0.4); pink.position.set(-7, 2, -2);
    const blue = new THREE.DirectionalLight("#8ad4ff", 0.5); blue.position.set(7, 2, -3);
    this.scene.add(key, pink, blue);

    this.floor = new Reflector(new THREE.PlaneGeometry(44, 44), { shader: FLOOR, textureWidth: 1024, textureHeight: 640, multisample: 0 });
    (this.floor.material as THREE.ShaderMaterial).uniforms.noiseMap.value = createWetNoise();
    // Smaller and smaller copies of the mirror image are the blur of the rough parts.
    Object.assign(this.floor.getRenderTarget().texture, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.floor.rotation.x = -Math.PI / 2;
    this.scene.add(this.floor);

    space.addEventListener("pointerdown", this.onDown);
    space.addEventListener("pointermove", this.onMove);
    space.addEventListener("keydown", this.onKey);
    this.resizer = new ResizeObserver(this.layout);
    this.resizer.observe(space); this.resizer.observe(canvas);
    this.layout();
    this.frame = requestAnimationFrame(this.loop);
  }

  /** Turns the room into the light and reflections on the paint. */
  private async reflect(room: THREE.Scene): Promise<void> {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    // One of its filters takes two seconds to compile, thirty on a busy machine, and three would wait for
    // it on the spot. ponytail: reaches into three's own fields to compile it beforehand; should an upgrade
    // rename them, this quietly does nothing and the garage opens with a pause again.
    const inside = pmrem as unknown as { _setSize?(size: number): void; _allocateTargets?(): THREE.WebGLRenderTarget; _ggxMaterial?: THREE.Material; _blurMaterial?: THREE.Material; _lodMeshes?: THREE.Mesh[] };
    // The same shader as the box it paints behind the room: seen from inside, it is one of its own.
    const backdrop = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: false }));
    if (inside._setSize && inside._allocateTargets) {
      inside._setSize(256);
      const target = inside._allocateTargets(), shape = inside._lodMeshes?.[0]?.geometry;
      this.renderer.setRenderTarget(target);
      const parts: unknown[] = [inside._ggxMaterial, inside._blurMaterial].map(m => m && shape && this.renderer.compileAsync(new THREE.Mesh(shape, m), this.camera));
      parts.push(this.renderer.compileAsync(room, this.camera), this.renderer.compileAsync(backdrop, this.camera));
      this.renderer.setRenderTarget(null);
      await Promise.all(parts);
      target.dispose();
    }
    this.scene.environment = pmrem.fromScene(room, 0.015).texture;
    pmrem.dispose();
    backdrop.geometry.dispose(); backdrop.material.dispose();
  }

  async show(car: CarModel): Promise<void> {
    const turn = ++this.asked;
    await carModelsReady([car.style]);
    // A slower file for a car since passed over must not push out the one now chosen.
    if (turn !== this.asked) return;
    const { root, nightLights, brakeLights } = buildCarMesh(DEFAULT_VEHICLE_CONFIG, car.paint, car.style);
    for (const [i, material] of nightLights.entries()) material.emissiveIntensity = i === 0 ? 2.6 : 1.8;
    for (const lamp of brakeLights) (lamp.material as THREE.MeshStandardMaterial).emissiveIntensity = 1;
    root.position.y = -roadHeight(DEFAULT_VEHICLE_CONFIG);
    await this.prepare(root);
    if (turn !== this.asked) { this.scrap(root); return; }
    this.clearCar();
    this.scene.add(this.car = root);
    this.ready = true;
    this.stale = true;
  }

  /**
   * Has the graphics card make the shaders for a car and the room in the background. Left to the first
   * drawing, that holds up the whole page: five seconds on a small laptop, more on a busy one.
   */
  private prepare(root: THREE.Object3D): Promise<unknown> {
    // Once for the floor's mirror image and once for the picture itself: they need shaders of their own.
    return this.making = this.making.then(() => Promise.all([this.floor.getRenderTarget(), null].flatMap(target => {
      this.renderer.setRenderTarget(target);
      const parts = [this.scene, root].map(part => this.renderer.compileAsync(part, this.camera, this.scene));
      this.renderer.setRenderTarget(null);
      return parts;
    })));
  }

  private clearCar(): void {
    this.car?.removeFromParent();
    // The shapes belong to the shared models; only the paint was this car's own.
    if (this.car) this.scrap(this.car);
  }
  private scrap(root: THREE.Object3D): void {
    root.traverse(node => { if (node instanceof THREE.Mesh) (node.material as THREE.Material).dispose(); });
  }

  private turn(yaw: number, pitch: number): void {
    this.turning = false;
    this.yaw += yaw;
    this.pitch = Math.min(0.75, Math.max(0.03, this.pitch + pitch));
    this.stale = true;
  }
  private onDown = (event: PointerEvent): void => { this.turning = false; this.space.setPointerCapture(event.pointerId); };
  private onMove = (event: PointerEvent): void => {
    if (this.space.hasPointerCapture(event.pointerId)) this.turn(-event.movementX * 0.008, event.movementY * 0.004);
  };
  private onKey = (event: KeyboardEvent): void => {
    const step = { ArrowLeft: [0.22, 0], ArrowRight: [-0.22, 0], ArrowUp: [0, 0.08], ArrowDown: [0, -0.08] }[event.key];
    if (step) { event.preventDefault(); this.turn(step[0], step[1]); }
  };

  private layout = (): void => {
    const width = this.canvas.clientWidth, height = this.canvas.clientHeight;
    if (!width || !height) return;
    const frame = this.canvas.getBoundingClientRect(), free = this.space.getBoundingClientRect();
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    // Slide the picture so the middle of it falls in the middle of the free space.
    this.camera.setViewOffset(width, height, width / 2 - (free.left - frame.left + free.width / 2), height / 2 - (free.top - frame.top + free.height / 2), width, height);
    // Far enough back for the car's length to fit the free width, and its height the free height.
    const perMetre = Math.min(free.width / 5.5, free.height / 2.5);
    this.distance = height / perMetre / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
    this.stale = true;
  };
  private distance = 9;

  private loop = (now: number): void => {
    this.frame = requestAnimationFrame(this.loop);
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (!this.ready) return;
    if (this.turning && this.car) { this.yaw += dt * 0.16; this.stale = true; }
    const moving = Math.abs(this.yaw - this.shownYaw) + Math.abs(this.pitch - this.shownPitch) > 0.0005;
    if (!this.stale && !moving) return;
    this.stale = false;
    this.shownYaw = damp(this.shownYaw, this.yaw, 12, dt);
    this.shownPitch = damp(this.shownPitch, this.pitch, 12, dt);
    const flat = Math.cos(this.shownPitch) * this.distance;
    this.camera.position.set(Math.sin(this.shownYaw) * flat, 0.55 + Math.sin(this.shownPitch) * this.distance, Math.cos(this.shownYaw) * flat);
    this.camera.lookAt(0, 0.55, 0);
    for (const post of this.posts) post.visible = post.position.x * this.camera.position.x + post.position.z * this.camera.position.z < 0;
    this.renderer.render(this.scene, this.camera);
  };

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.asked = -1;
    this.resizer.disconnect();
    this.space.removeEventListener("pointerdown", this.onDown);
    this.space.removeEventListener("pointermove", this.onMove);
    this.space.removeEventListener("keydown", this.onKey);
    void this.making.finally(() => {
      this.clearCar();
      this.floor.dispose();
      this.scene.environment?.dispose();
      this.renderer.dispose();
      this.renderer.forceContextLoss();
    });
  }
}
