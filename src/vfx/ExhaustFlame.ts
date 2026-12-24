import * as THREE from "three";

const NOISE = /* glsl */ `
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}`;

const OUTPUT = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>`;

/** A strip that turns about the pipe's own axis to face whoever is looking, mirrored cameras included. */
const JET_VERTEX = /* glsl */ `
uniform float power;
varying vec2 vAt;
void main() {
  vAt = vec2(position.x, position.y);
  vec3 origin = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz, axis = normalize((modelMatrix * vec4(0.0, 0.0, -1.0, 0.0)).xyz);
  vec3 p = origin + axis * position.y * (0.45 + 0.60 * power);
  vec3 side = normalize(cross(axis, cameraPosition - p));
  gl_Position = projectionMatrix * viewMatrix * vec4(p + side * position.x * 0.27, 1.0);
}`;

const JET_FRAGMENT = /* glsl */ `
uniform float time, power, seed;
varying vec2 vAt;
${NOISE}
void main() {
  float along = vAt.y, across = abs(vAt.x);
  // Turbulence blown down the jet: nothing at the pipe, tearing the tip apart.
  float churn = noise(vec2(vAt.x * 2.6 + seed, along * 3.4 - time * 15.0)) * 0.65 + noise(vec2(vAt.x * 6.0, along * 8.0 - time * 27.0 + seed)) * 0.35;
  float reach = along * (1.0 + (churn - 0.42) * 1.1);
  float width = mix(0.36, 0.62, smoothstep(0.0, 0.3, along)) * (1.0 - smoothstep(0.35, 1.0, reach));
  float body = smoothstep(width, width * 0.25, across + (churn - 0.5) * 0.35 * along);
  float core = smoothstep(width * 0.5, 0.0, across) * (1.0 - smoothstep(0.12, 0.62, reach));
  float beads = 0.62 + 0.38 * cos(along * 31.0 - 0.6);
  vec3 color = vec3(0.10, 0.34, 1.60) * body * (1.0 - along * 0.65)
    + vec3(0.55, 0.16, 0.95) * body * smoothstep(0.25, 0.75, along) * (0.45 + churn * 0.6)
    + vec3(1.6, 2.5, 3.6) * core * beads;
  gl_FragColor = vec4(color * power * (0.82 + 0.36 * churn), 1.0);
  ${OUTPUT}
}`;

/** The hot mouth of the pipe, seen from behind, where the jet itself is foreshortened to nothing. */
const MOUTH_VERTEX = /* glsl */ `
uniform float power;
varying vec2 vAt;
void main() {
  vAt = position.xy;
  vec4 eye = modelViewMatrix * vec4(0.0, 0.0, -0.10, 1.0);
  gl_Position = projectionMatrix * (eye + vec4(position.xy * (0.20 + 0.16 * power), 0.0, 0.0));
}`;
const MOUTH_FRAGMENT = /* glsl */ `
uniform float time, power, seed;
varying vec2 vAt;
${NOISE}
void main() {
  float r = length(vAt), flick = 0.8 + 0.4 * noise(vec2(time * 24.0, seed));
  float halo = pow(max(0.0, 1.0 - r), 3.0), heart = smoothstep(0.34, 0.0, r);
  gl_FragColor = vec4((vec3(0.08, 0.30, 1.25) * halo * 1.2 + vec3(1.3, 2.0, 2.9) * heart) * power * flick, 1.0);
  ${OUTPUT}
}`;

/** Light thrown on the ground behind the car. Lies flat, so it must stay out of the road's mirror. */
const SPILL_FRAGMENT = /* glsl */ `
uniform float time, power, seed;
varying vec2 vAt;
${NOISE}
void main() {
  float r = length(vAt), flick = 0.75 + 0.5 * noise(vec2(time * 19.0, seed));
  float fall = max(0.0, 1.0 - r); fall *= fall * (1.0 - r * r);
  gl_FragColor = vec4(vec3(0.10, 0.30, 0.95) * max(fall, 0.0) * power * flick * 0.55, 1.0);
  ${OUTPUT}
}`;
const FLAT_VERTEX = "varying vec2 vAt; void main() { vAt = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position.x * 2.6, 0.0, position.y * 3.6, 1.0); }";

/** The jet's strip runs from the pipe (y 0) to the tip (y 1); the other two are plain squares. */
const strip = new THREE.PlaneGeometry(2, 1, 1, 10).translate(0, 0.5, 0), square = new THREE.PlaneGeometry(2, 2);

/**
 * The boost burning at the tailpipe: a short blue jet with bright beads in it, the glare of the pipe
 * mouth, and the light it throws on the road. A pipe set off-centre gets a twin on the other side,
 * unless the car has only the one. `road` is the height of the road, seen from the car.
 */
export class ExhaustFlame {
  readonly root = new THREE.Group();
  private readonly plume = new THREE.Group();
  private readonly uniforms = { time: { value: 0 }, power: { value: 0 }, seed: { value: Math.random() * 40 } };
  private power = 0;

  constructor(pipe: THREE.Vector3, road: number, single = false) {
    this.root.name = "exhaust-flame";
    this.root.add(this.plume);
    this.root.position.set(single ? pipe.x : 0, pipe.y, pipe.z);
    const layer = (geometry: THREE.BufferGeometry, vertexShader: string, fragmentShader: string, order: number): THREE.Mesh => {
      const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
        uniforms: this.uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false,
        blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      }));
      mesh.frustumCulled = false; mesh.renderOrder = order;
      this.plume.add(mesh);
      return mesh;
    };
    for (const x of !single && Math.abs(pipe.x) > 0.02 ? [pipe.x, -pipe.x] : [0]) {
      layer(strip, JET_VERTEX, JET_FRAGMENT, 16).position.x = x;
      layer(square, MOUTH_VERTEX, MOUTH_FRAGMENT, 17).position.x = x;
    }
    const spill = layer(square, FLAT_VERTEX, SPILL_FRAGMENT, 12);
    spill.name = "spill";
    spill.position.set(0, road + 0.03 - pipe.y, -1.5);
    this.plume.visible = false;
  }

  /** How hard it is burning, 0 to a little over 1 as it lights. */
  get heat(): number { return this.power; }

  update(dt: number, boosting: boolean): void {
    this.uniforms.time.value = (this.uniforms.time.value + dt) % 100;
    // Lights with a flare that settles, and dies away over a few frames rather than switching off.
    if (boosting && this.power < 0.02) this.power = 1.35;
    this.power += ((boosting ? 1 : 0) - this.power) * (1 - Math.exp(-(boosting ? 6 : 16) * dt));
    if (!boosting && (this.power < 0.02 || dt === 0)) this.power = 0;
    this.uniforms.power.value = this.power;
    this.plume.visible = this.power > 0;
  }
}
