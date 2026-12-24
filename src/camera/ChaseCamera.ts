import * as THREE from "three";
import { Vehicle } from "../vehicle/Vehicle";
import { clamp, damp, lerp } from "../utils/MathUtils";
import type { ViewId } from "./Views";
import type { Motion } from "../core/Settings";

/** Behind-the-car framing: how far back and up, and how the lens opens as speed builds. */
const RIG = {
  chase: { back: 7.0, up: 2.35, lookUp: 0.55, backFast: 6.5, upFast: 2.0 },
  far: { back: 11.5, up: 4.2, lookUp: 0.6, backFast: 11.5, upFast: 4.0 },
};
/** Vertical field of view, standing still and flat out, plus what the boost adds on top. */
const LENS = { chase: [54, 74, 9], far: [54, 68, 7], bonnet: [62, 80, 9], driver: [66, 76, 7] } as const;

/**
 * The player's camera. Two views hang behind the car on a smoothed boom; two are bolted to it, at
 * the eye points the car model itself supplies. All four share the speed cues: the lens widens,
 * the picture leans into corners, and at the top end the road starts to come through the chassis.
 */
export class ChaseCamera {
  private readonly position = new THREE.Vector3();
  private readonly lookAt = new THREE.Vector3();
  private readonly followDir = new THREE.Vector3(0, 0, 1);
  private clock = 0;
  private roll = 0;
  private glance = 0;
  private boost = 0;
  private boosting = false;
  /** The kick as the boost lights: gone within half a second. */
  private punch = 0;
  /** How far the tail is out, -1 to 1, positive when the car slides to its left. */
  private slide = 0;
  /** Pitch, yaw and roll knocked into the view by a hit, on a spring that brings them back. */
  private readonly jolt = new THREE.Vector3();
  private readonly joltSpeed = new THREE.Vector3();
  /** 1 for the full show; turned down, the camera keeps the framing and drops the shaking. */
  private lively = 1;
  private yaw = 0;
  /** How much the edges of the picture blur: less from the seat, where the edges are the cockpit. */
  get blur(): number { return (this.rush + this.punch * 0.25) * (this.view === "driver" ? 0.35 : 1) * lerp(0.35, 1, this.lively); }

  /** 0 standing still, 1 at full speed, above 1 on the boost. */
  rush = 0;

  /** `keepInside` pulls a point back between the walls: a car knocked round would swing the long boom through one. */
  constructor(private readonly camera: THREE.PerspectiveCamera, private view: ViewId = "chase", public keepInside?: (point: THREE.Vector3) => void) {}

  setMotion(motion: Motion): void { this.lively = motion === "calm" ? 0 : 1; }

  /** Changes view on the spot. The driver's view swaps the outer body for the cockpit. */
  setView(view: ViewId, vehicle: Vehicle): void {
    this.view = view;
    this.snapTo(vehicle);
  }

  private get onBoard(): boolean { return this.view === "bonnet" || this.view === "driver"; }

  snapTo(vehicle: Vehicle): void {
    vehicle.setInside(this.view === "driver");
    const pos = vehicle.position(), forward = vehicle.forwardVector();
    const rig = RIG[this.view === "far" ? "far" : "chase"];
    this.followDir.copy(forward);
    this.position.copy(pos).addScaledVector(forward, -rig.back); this.position.y += rig.up;
    this.lookAt.copy(pos).addScaledVector(forward, 9); this.lookAt.y += rig.lookUp;
    this.yaw = Math.atan2(forward.x, forward.z);
    this.roll = this.glance = this.slide = this.punch = 0;
    this.jolt.set(0, 0, 0); this.joltSpeed.set(0, 0, 0);
    this.camera.fov = LENS[this.view][0];
    this.camera.near = this.view === "driver" ? 0.08 : 0.3;
    this.place(vehicle);
    this.camera.updateProjectionMatrix();
  }

  /**
   * Knocks the view the way the car was knocked: nodding for a hit on the nose, snapping round and
   * leaning for one on the flank. `ahead` and `aside` are the push on the car, forwards and to its left.
   */
  knock(speed: number, ahead: number, aside: number): void {
    const force = clamp(speed / 22, 0.12, 1) * lerp(0.2, 1, this.lively);
    this.joltSpeed.x += ahead * force * 1.5;
    this.joltSpeed.y += aside * force * 0.9;
    this.joltSpeed.z += -aside * force * 1.7;
  }

  update(dt: number, vehicle: Vehicle): void {
    const pos = vehicle.position(), forward = vehicle.forwardVector(), velocity = vehicle.linearVelocity();
    const speedMs = velocity.length(), speed = clamp(speedMs / 50, 0, 1);
    this.clock += dt;
    const boosting = vehicle.telemetry.boosting;
    if (boosting && !this.boosting && this.boost < 0.4) this.punch = this.lively;
    this.boosting = boosting;
    this.punch *= Math.exp(-5 * dt);
    this.boost = damp(this.boost, boosting ? 1 : 0, boosting ? 7 : 2.5, dt);
    const sliding = vehicle.telemetry.isDrifting ? clamp(vehicle.slide() / 9, -1, 1) : 0;
    this.slide = damp(this.slide, sliding, sliding === 0 ? 3 : 4.5, dt);
    this.rush = speed * speed * 0.8 + this.boost * 0.5;

    // Lean and glance into the corner, by how fast the car is turning rather than by the key held.
    const yaw = Math.atan2(forward.x, forward.z), turned = Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw));
    this.yaw = yaw;
    const yawRate = clamp(turned / Math.max(dt, 1e-3), -1.6, 1.6) * Math.min(1, speedMs / 12);
    this.roll = damp(this.roll, yawRate * (this.onBoard ? 0.012 : 0.032) * lerp(0.4, 1, this.lively), 4, dt);
    this.glance = damp(this.glance, yawRate * 0.10, 3.5, dt);

    const desiredDir = forward.clone();
    if (speedMs > 2.2) {
      desiredDir.lerp(velocity.clone().normalize(), vehicle.telemetry.isDrifting ? 0.5 : 0.12);
      if (desiredDir.lengthSq() > 1e-6) desiredDir.normalize(); else desiredDir.copy(forward);
    }
    this.followDir.lerp(desiredDir, 1 - Math.exp(-6.5 * dt)).normalize();

    const rig = RIG[this.view === "far" ? "far" : "chase"];
    const wanted = pos.clone().addScaledVector(this.followDir, -lerp(rig.back, rig.backFast, speed) - this.boost * 0.7 - this.punch * 0.9);
    // In a slide the boom drops and swings to the outside, so the car shows its flank and the road
    // it is heading for opens up past the nose.
    const slip = Math.abs(this.slide), left = new THREE.Vector3(forward.z, 0, -forward.x);
    wanted.y += lerp(rig.up, rig.upFast, speed) - slip * 0.45;
    wanted.addScaledVector(left, this.slide * 1.3);
    // The boom drags behind by speed/stiffness metres; feeding the velocity back in holds the car
    // at the same size on screen at 40 and at 200.
    wanted.addScaledVector(velocity, 0.75 / 10);
    this.position.x = damp(this.position.x, wanted.x, 10, dt);
    this.position.y = damp(this.position.y, wanted.y, 8, dt);
    this.position.z = damp(this.position.z, wanted.z, 10, dt);
    this.keepInside?.(this.position);

    const target = pos.clone().addScaledVector(forward, 9); target.y += rig.lookUp;
    target.addScaledVector(velocity, 0.75 / 12).addScaledVector(left, this.slide * 1.6);
    this.lookAt.x = damp(this.lookAt.x, target.x, 12, dt);
    this.lookAt.y = damp(this.lookAt.y, target.y, 12, dt);
    this.lookAt.z = damp(this.lookAt.z, target.z, 12, dt);

    // A stiff, well damped spring: one clear jolt and a small rebound, not a rattle.
    this.joltSpeed.addScaledVector(this.jolt, -190 * dt).multiplyScalar(Math.exp(-13 * dt));
    this.jolt.addScaledVector(this.joltSpeed, dt);

    const [slow, fast, kick] = LENS[this.view];
    this.camera.fov = damp(this.camera.fov, lerp(slow, fast, Math.pow(speed, 1.3)) + this.boost * kick * lerp(0.5, 1, this.lively), 4, dt);
    this.camera.fov += this.punch * 14 * dt;
    this.place(vehicle);
    this.camera.updateProjectionMatrix();
  }

  private place(vehicle: Vehicle): void {
    const camera = this.camera;
    if (this.onBoard) {
      const car = vehicle.meshes.root, eye = this.view === "driver" ? vehicle.meshes.eyes.driver : vehicle.meshes.eyes.bonnet;
      car.updateMatrixWorld();
      camera.position.copy(eye).applyMatrix4(car.matrixWorld);
      // From the bonnet a shade below level, so the road ahead takes the middle of the screen rather than the sky.
      const ahead = new THREE.Vector3(Math.sin(this.glance) * 10, this.view === "driver" ? -0.1 : -0.55, Math.cos(this.glance) * 10).applyQuaternion(car.quaternion);
      camera.lookAt(ahead.add(camera.position));
    } else {
      camera.position.copy(this.position);
      camera.lookAt(this.lookAt);
    }
    camera.rotateZ(this.roll - this.slide * 0.035 * this.lively + this.jolt.z);
    // Road buzz, growing with speed, and the jolt of a crash. Turned rather than moved: inside the
    // cockpit even a few centimetres of travel would push the eye through the bodywork.
    const buzz = (this.rush * 0.0009 + this.boost * 0.0011 + this.punch * 0.003) * this.lively;
    camera.rotateX(Math.sin(this.clock * 61) * buzz + this.jolt.x);
    camera.rotateY(Math.sin(this.clock * 47 + 1.3) * buzz * 0.7 + this.jolt.y);
  }
}
