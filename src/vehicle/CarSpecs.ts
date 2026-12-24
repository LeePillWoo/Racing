import type { CarModel } from "./CarCatalog";
import { DEFAULT_VEHICLE_CONFIG, VehicleConfig } from "./VehicleConfig";

/** What sets one car apart from another on the road, each 1 to 10. A fair car adds up to 24. */
export interface CarSpec { speed: number; accel: number; grip: number; boost: number }

export const SPEC_LABELS: [keyof CarSpec, string][] = [["speed", "최고 속도"], ["accel", "가속"], ["grip", "코너 그립"], ["boost", "부스터"]];

const EVEN: CarSpec = { speed: 6, accel: 6, grip: 6, boost: 6 };
/** For shells whose catalogue entry does not say. */
const BY_STYLE: Record<string, CarSpec> = {
  formula: { speed: 6, accel: 6, grip: 8, boost: 4 },
  gt: { speed: 6, accel: 5, grip: 7, boost: 6 },
  hyper: { speed: 8, accel: 6, grip: 5, boost: 5 },
  muscle: { speed: 5, accel: 8, grip: 4, boost: 7 },
};

export function specFor(car: CarModel): CarSpec {
  return (car as { spec?: CarSpec }).spec ?? BY_STYLE[car.style] ?? EVEN;
}

/** The shared chassis, tuned. The steps are small enough that a clean lap still beats a better car. */
export function configFor(car: CarModel, base: VehicleConfig = DEFAULT_VEHICLE_CONFIG): VehicleConfig {
  const spec = specFor(car), step = (value: number): number => (value - 6) / 4;
  const speed = step(spec.speed), accel = step(spec.accel), grip = 1 + step(spec.grip) * 0.06, boost = step(spec.boost);
  return {
    ...base,
    // Top speed is where drag meets drive, so a faster car needs less of one and longer gears.
    aeroDragCoefficient: base.aeroDragCoefficient * (1 - speed * 0.14),
    topSpeedMs: base.topSpeedMs * (1 + speed * 0.05),
    drivetrain: {
      ...base.drivetrain,
      peakTorqueNm: base.drivetrain.peakTorqueNm * (1 + accel * 0.12 + speed * 0.05),
      finalDrive: base.drivetrain.finalDrive * (1 - speed * 0.05),
    },
    tireFrictionFront: base.tireFrictionFront * grip,
    tireFrictionRear: base.tireFrictionRear * grip,
    boostAcceleration: base.boostAcceleration * (1 + boost * 0.12),
    drift: { ...base.drift, maxBoostSec: base.drift.maxBoostSec * (1 + boost * 0.15) },
  };
}
