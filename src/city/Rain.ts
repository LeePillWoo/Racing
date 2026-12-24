import * as THREE from "three";

/** Size of the box of rain that travels with the camera. */
const BOX = new THREE.Vector3(44, 22, 44);
const FALL = 17;

/**
 * Streaks of rain, moved entirely on the GPU. Each drop wraps round a box centred ahead of the
 * camera and is drawn along its motion *relative to the camera*, so at speed the rain leans over
 * and comes at the windscreen.
 */
export class Rain {
  readonly lines: THREE.LineSegments;
  private readonly uniforms = {
    time: { value: 0 }, centre: { value: new THREE.Vector3() }, motion: { value: new THREE.Vector3() }, box: { value: BOX },
    // Mouth of the nearest tunnel: a point on it, and the way out. No drops are drawn behind it.
    mouth: { value: new THREE.Vector3() }, out_: { value: new THREE.Vector3() },
  };
  private readonly last = new THREE.Vector3();
  private primed = false;

  constructor(drops: number) {
    const positions = new Float32Array(drops * 6), ends = new Float32Array(drops * 2);
    for (let i = 0; i < drops; i++) {
      const x = Math.random() * BOX.x, y = Math.random() * BOX.y, z = Math.random() * BOX.z;
      positions.set([x, y, z, x, y, z], i * 6);
      ends[i * 2 + 1] = 1;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("tail", new THREE.BufferAttribute(ends, 1));
    this.lines = new THREE.LineSegments(geometry, new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute float tail;
        uniform float time;
        uniform vec3 centre, motion, box, mouth, out_;
        varying float vAlpha;
        void main() {
          vec3 drop = position + vec3(time * 1.5, -time * ${FALL.toFixed(1)}, time * 0.8);
          vec3 low = centre - box * 0.5;
          drop = low + mod(drop - low, box);
          vec3 streak = vec3(1.5, -${FALL.toFixed(1)}, 0.8) - motion;
          float far = distance(drop, cameraPosition);
          vAlpha = (1.0 - tail) * 0.30 * smoothstep(1.2, 4.0, far) * (1.0 - smoothstep(15.0, 23.0, far));
          vAlpha *= step(0.0, dot(drop - mouth, out_));
          gl_Position = projectionMatrix * viewMatrix * vec4(drop - streak * tail * 0.026, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        void main() {
          gl_FragColor = vec4(vec3(0.62, 0.74, 0.95) * vAlpha, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 20;
  }

  /** Keeps the rain out of tunnels. */
  shelter(inside: boolean, mouths: readonly { at: THREE.Vector3; out: THREE.Vector3 }[], eye: THREE.Vector3): void {
    let nearest = Infinity;
    for (const { at, out } of mouths) {
      const distance = at.distanceTo(eye);
      if (distance < nearest) { nearest = distance; this.uniforms.mouth.value.copy(at); this.uniforms.out_.value.copy(out); }
    }
    // Far from a mouth its plane means nothing: outside everything is wet, inside nothing is.
    if (nearest > 45) this.uniforms.out_.value.set(0, 0, 0);
    this.lines.visible = !inside || nearest <= 45;
  }

  update(dt: number, elapsed: number, camera: THREE.Camera): void {
    this.uniforms.time.value = elapsed % 1000;
    if (this.primed && dt > 0) {
      const motion = camera.position.clone().sub(this.last).divideScalar(dt).clampLength(0, 70);
      this.uniforms.motion.value.lerp(motion, Math.min(1, dt * 8));
    }
    this.last.copy(camera.position); this.primed = true;
    camera.getWorldDirection(this.uniforms.centre.value).multiplyScalar(13).add(camera.position);
  }
}
