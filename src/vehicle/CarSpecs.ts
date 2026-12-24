import type { CarModel, CarSpec } from "./CarCatalog";
import { DEFAULT_RACING_LINE_OPTIONS, RacingLine } from "../ai/RacingLine";
import { DEFAULT_VEHICLE_CONFIG, VehicleConfig } from "./VehicleConfig";

export const SPEC_LABELS: [keyof CarSpec, string][] = [["speed", "최고 속도"], ["accel", "가속"], ["grip", "코너 그립"], ["boost", "부스터"]];

const EVEN: CarSpec = { speed: 6, accel: 6, grip: 6, boost: 6 };
export function specFor(car: CarModel): CarSpec { return car.spec ?? EVEN; }

/** The shared chassis, tuned. The steps are small enough that a clean lap still beats a better car. */
export function configFor(car: CarModel, base: VehicleConfig = DEFAULT_VEHICLE_CONFIG): VehicleConfig {
  const spec = specFor(car), step = (value: number): number => (value - 6) / 4;
  const accel = step(spec.accel), speed = step(spec.speed), grip = 1 + step(spec.grip) * 0.022, boost = step(spec.boost);
  const top = 1 + speed * 0.09, pull = 1 + accel * 0.24 - speed * 0.04;
  // Rapier's own damping holds the car back too, in step with speed rather than its square.
  const damping = base.linearDamping * base.chassisMass / base.topSpeedMs;
  return {
    ...base,
    // Longer gears and more torque leave the push at the wheels to `accel` alone, and the drag is
    // whatever meets that push at the speed the car is meant to reach.
    topSpeedMs: base.topSpeedMs * top,
    aeroDragCoefficient: (base.aeroDragCoefficient * pull + damping * (pull - top)) / (top * top),
    drivetrain: {
      ...base.drivetrain,
      peakTorqueNm: base.drivetrain.peakTorqueNm * pull * top,
      finalDrive: base.drivetrain.finalDrive / top,
    },
    tireFrictionFront: base.tireFrictionFront * grip,
    tireFrictionRear: base.tireFrictionRear * grip,
    // A car that grips also answers the wheel sooner, which is felt before the lap time is.
    steerResponse: base.steerResponse * (1 + step(spec.grip) * 0.3),
    boostAcceleration: base.boostAcceleration * (1 + boost * 0.18 + speed * 0.06 + accel * 0.05),
    drift: { ...base.drift, maxBoostSec: base.drift.maxBoostSec * (1 + boost * 0.2) },
  };
}

/** The circuit's racing line with the speeds this car can hold, so an opponent drives the car it has. */
export function lineFor(line: RacingLine, config: VehicleConfig, base: VehicleConfig = DEFAULT_VEHICLE_CONFIG): RacingLine {
  // How hard the boost pushes shows in how fast a driver who has it expects to be going.
  const push = config.boostAcceleration / base.boostAcceleration - 1;
  const { lateralG, accelMs2, maxSpeedMs } = DEFAULT_RACING_LINE_OPTIONS;
  return line.replanned({
    lateralG: lateralG * config.tireFrictionRear / base.tireFrictionRear,
    accelMs2: accelMs2 * (config.drivetrain.peakTorqueNm * config.drivetrain.finalDrive) / (base.drivetrain.peakTorqueNm * base.drivetrain.finalDrive) * (1 + push * 0.8),
    maxSpeedMs: maxSpeedMs * config.topSpeedMs / base.topSpeedMs * (1 + push * 0.5),
  });
}
