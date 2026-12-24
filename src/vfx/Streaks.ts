import * as THREE from "three";

const GRAVITY = 14;

/**
 * Pooled streaks drawn along their own motion: sparks off a barrier, and water thrown by a tyre.
 * One draw call however many are in the air.
 */
export class Streaks {
  readonly lines: THREE.LineSegments;
  private readonly at: Float32Array;
  private readonly velocity: Float32Array;
  private readonly tint: Float32Array;
  private readonly life: Float32Array;
  private readonly span: Float32Array;
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  private next = 0;
  private live = 0;

  constructor(private readonly max = 260) {
    this.at = new Float32Array(max * 3); this.velocity = new Float32Array(max * 3); this.tint = new Float32Array(max * 3);
    this.life = new Float32Array(max); this.span = new Float32Array(max).fill(1);
    this.positions = new Float32Array(max * 6); this.colors = new Float32Array(max * 6);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(this.positions, 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(this.colors, 3));
    this.lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    }));
    this.lines.frustumCulled = false; this.lines.visible = false; this.lines.renderOrder = 18;
    this.lines.name = "streaks";
  }

  spawn(at: THREE.Vector3, velocity: THREE.Vector3, color: THREE.Color, seconds: number): void {
    const i = this.next; this.next = (this.next + 1) % this.max;
    at.toArray(this.at, i * 3); velocity.toArray(this.velocity, i * 3); color.toArray(this.tint, i * 3);
    this.life[i] = this.span[i] = seconds;
    this.live = Math.max(this.live, seconds);
  }

  update(dt: number): void {
    this.live -= dt;
    this.lines.visible = this.live > 0;
    if (!this.lines.visible) { this.life.fill(0); return; }
    for (let i = 0; i < this.max; i++) {
      const p = i * 3, q = i * 6;
      this.life[i] = Math.max(0, this.life[i] - dt);
      if (this.life[i] === 0) { this.positions.fill(0, q, q + 6); this.colors.fill(0, q, q + 6); continue; }
      this.velocity[p + 1] -= GRAVITY * dt;
      for (let a = 0; a < 3; a++) this.at[p + a] += this.velocity[p + a] * dt;
      if (this.at[p + 1] < 0.03) { this.at[p + 1] = 0.03; this.velocity[p + 1] = Math.abs(this.velocity[p + 1]) * 0.35; }
      const glow = this.life[i] / this.span[i];
      for (let a = 0; a < 3; a++) {
        this.positions[q + a] = this.at[p + a];
        this.positions[q + 3 + a] = this.at[p + a] - this.velocity[p + a] * 0.032;
        this.colors[q + a] = this.tint[p + a] * glow; this.colors[q + 3 + a] = 0;
      }
    }
    this.lines.geometry.attributes.position.needsUpdate = true;
    this.lines.geometry.attributes.color.needsUpdate = true;
  }
}
