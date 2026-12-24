"""KKOMA R: a short, upright hot hatch with round eyes and boxed arches. An original design; it copies no real car."""
from carkit import (AXLE_FRONT, AXLE_REAR, Canopy, Part, Shell, arch_lip, cabin, curve, door_mirrors, finish, foil, lerp, round_lamp, scoop, seat, skirts,
                    splitter, wheel, wheel_well, windows)

COLOURS = ("#ffcf1f", "#15181d")
TRACK, WIDTH, ARCH = 0.915, 0.285, 0.542
EYE = [0.36, 0.435, 0.02]
MIRROR = dict(x=0.93, h=0.27, f=0.66, size=(0.18, 0.14, 0.12), square=0.25, kind="accent")


def build(d):
    n = lambda k: max(2, round(k * d))
    shell = Shell(2.32, -2.12, {
        "sill_x": curve([(-2.12, 0.86), (-1.45, 1.00), (-0.5, 0.95), (0.7, 0.94), (1.55, 0.99), (2.32, 0.84)]),
        "sill_h": curve([(-2.12, -0.66), (-1.45, -0.82), (1.6, -0.82), (2.32, -0.80)]),
        "waist_x": curve([(-2.12, 0.94), (-1.45, 1.07), (-0.5, 0.99), (0.7, 0.98), (1.55, 1.06), (2.32, 0.90)]),
        "waist_h": curve([(-2.12, -0.40), (0, -0.54), (1.55, -0.50), (2.32, -0.54)]),
        "wide_x": curve([(-2.12, 0.99), (-1.45, 1.11), (-0.7, 1.03), (0.7, 1.02), (1.55, 1.10), (2.32, 0.93)]),
        "wide_h": curve([(-2.12, -0.12), (-1.45, -0.14), (0, -0.19), (1.55, -0.17), (2.32, -0.24)]),
        "crest_x": curve([(-2.12, 0.92), (-1.45, 0.96), (0.5, 0.95), (1.55, 0.95), (2.32, 0.80)]),
        "crest_h": curve([(-2.12, 0.17), (-1.0, 0.15), (0.2, 0.12), (1.0, 0.11), (1.6, 0.065), (2.0, -0.02), (2.32, -0.10)]),
        "inner_x": curve([(-2.12, 0.55), (0.5, 0.60), (2.32, 0.46)]),
        "inner_h": curve([(-2.12, 0.19), (0.2, 0.15), (1.0, 0.17), (1.6, 0.12), (2.0, 0.03), (2.32, -0.06)]),
        "spine_h": curve([(-2.12, 0.20), (0.2, 0.17), (1.0, 0.20), (1.6, 0.14), (2.0, 0.045), (2.32, -0.045)]),
    }, bow=(0.14, 0.06), soft=0.14, density=d, face=TRACK + WIDTH / 2)
    canopy = Canopy(1.12, -2.06, {
        "base_x": curve([(-2.06, 0.84), (-1.4, 0.91), (0, 0.92), (0.7, 0.89), (1.12, 0.80)]),
        "base_h": curve([(-2.06, 0.14), (0, 0.09), (1.12, 0.12)]),
        "hip_x": curve([(-2.06, 0.80), (-1.8, 0.70), (-1.2, 0.73), (0, 0.745), (0.5, 0.73), (1.12, 0.71)]),
        "hip_h": curve([(-2.06, 0.17), (-1.95, 0.36), (-1.82, 0.54), (-1.4, 0.605), (-0.5, 0.625), (0.05, 0.60), (0.45, 0.46), (0.8, 0.28), (1.12, 0.13)]),
        "roof_h": curve([(-2.06, 0.20), (-1.95, 0.41), (-1.82, 0.60), (-1.4, 0.670), (-0.5, 0.695), (0.05, 0.670), (0.45, 0.53), (0.8, 0.345), (1.12, 0.175)]),
    }, density=d, sharp=0.15)

    body, trim, front, rear = Part("solid"), Part("trim"), Part("front"), Part("rear")
    shell.add_to(body, lambda f, v: "accent" if v < 0.13 else "paint")
    canopy.add_to(trim, "paint")
    windows(trim, canopy, n, (1.07, 0.14), (-1.86, -2.05), [[(0.70, 0.17), (-0.62, 0.17), (-0.62, 0.45), (0.18, 0.45)], [(-0.74, 0.17), (-1.42, 0.19), (-1.30, 0.44), (-0.74, 0.45)]])
    # Contrast roof.
    trim.patch(canopy, [(0.06, 0.52), (-1.70, 0.52), (-1.70, 1.0), (0.02, 1.0)], "accent", 0.005, n(14), n(5))
    for line in ([(0.86, 0.14), (0.86, 0.40), (0.74, 0.585)], [(-0.66, 0.14), (-0.72, 0.40), (-0.66, 0.585)], [(1.16, 0.64), (2.00, 0.67)], [(2.00, 0.67), (2.04, 0.995)]):
        trim.seam(shell, line)
    trim.patch(shell, [(-0.42, 0.47), (-0.58, 0.47), (-0.58, 0.485), (-0.42, 0.485)], "accent", 0.018, 2, 1)
    trim.patch(shell, [(0.80, 0.235), (-0.86, 0.235), (-0.86, 0.300), (0.80, 0.300)], "accent", 0.004, n(12), 1)
    # Squared-off arches bolted on over the skin.
    for f in (AXLE_FRONT, AXLE_REAR):
        arch_lip(trim, shell, f, ARCH, "accent", width=0.070, proud=0.036, steps=n(24))
    skirts(trim, shell, 0.98, -0.88, n, out=0.06, light="neon")
    door_mirrors(trim, n=n, **MIRROR)
    scoop(trim, shell, 1.25, 1.62, 0.085, 0.040, "accent", x=0.40, v=0.83)

    # Face: two big round eyes, a smile of a grille between them, a wide lower mouth.
    round_lamp(trim, shell, True, 0.640, -0.265, 0.142, "light", "carbon", n(26), 0.045)
    round_lamp(trim, shell, True, 0.640, -0.265, 0.062, "light", "metal", n(16), 0.075)
    shell.plate(trim, True, [(0.0, -0.345), (0.40, -0.330), (0.42, -0.200), (0.0, -0.215)], "carbon", 0.008, n(5))
    for h in (-0.312, -0.262):
        shell.plate(trim, True, [(0.0, h), (0.40, h + 0.013), (0.40, h + 0.027), (0.0, h + 0.014)], "metal", 0.020, n(5))
    shell.belt(front, True, 0.30, -0.745, -0.500, "accent", 0.012, (0.16, 1), n(8))
    shell.plate(front, True, [(0.0, -0.700), (0.50, -0.700), (0.58, -0.545), (0.0, -0.545)], "carbon", 0.026, n(5))
    for k in range(3):
        shell.plate(front, True, [(0.0, -0.680 + k * 0.045), (0.51 + k * 0.02, -0.680 + k * 0.045), (0.51 + k * 0.02, -0.668 + k * 0.045), (0.0, -0.668 + k * 0.045)], "metal", 0.036, n(4))
    round_lamp(front, shell, True, 0.690, -0.620, 0.055, "light", "carbon", n(14), 0.040)
    splitter(front, shell, h=-0.905, out=0.08, steps=n(8))

    # Tail: tall lamps in the corners either side of a flat hatch, twin centre pipes.
    shell.belt(trim, False, 0.34, -0.215, 0.105, "carbon", 0.004, (0.10, 0.84), n(8))
    for low, high in ((-0.190, -0.105), (-0.085, 0.000), (0.020, 0.085)):
        shell.belt(trim, False, 0.34, low, high, "lamp" if high != 0.0 else "light", 0.016, (0.16, 0.81), n(7))
    shell.plate(trim, False, [(-0.17, -0.20), (0.17, -0.20), (0.17, -0.08), (-0.17, -0.08)], "metal", 0.012, 1, mirror=False)
    shell.belt(rear, False, 0.30, -0.565, -0.330, "accent", 0.012, (0.14, 1), n(8))
    shell.plate(rear, False, [(0.0, -0.545), (0.52, -0.545), (0.46, -0.400), (0.0, -0.400)], "carbon", 0.026, n(5))
    for side in (1, -1):
        trim.pipe(side * 0.115, -0.565, -2.24, 0.072, 0.24, segments=n(18))
    # Roof spoiler: off it comes with the bumper.
    foil(rear, [(0, 0.652, -1.62, 0.54, 0.045, 3), (0.45, 0.642, -1.62, 0.54, 0.045, 3), (0.70, 0.590, -1.64, 0.50, 0.040, 3)], "accent")
    foil(rear, [(0, 0.672, -2.155, 0.020, 0.012, 0), (0.26, 0.670, -2.155, 0.020, 0.012, 0)], "lamp")
    for side in (1, -1):
        rear.prism([(0.610, -1.64), (0.655, -2.15), (0.560, -2.13), (0.500, -1.88)], side * 0.705, side * 0.722, "accent")

    hub = Part("wheel")
    wheel(hub, WIDTH, spokes=9, rim=0.325, neon=False, density=d, style="mesh")
    lids = lambda part: scoop(part, shell, 1.25, 1.62, 0.085, 0.040, "accent", x=0.40, v=0.83)
    inside = lambda: cabin(shell, canopy, n, EYE, (1.07, 0.14), (0.165, 1.08), "twin", mirrors=MIRROR, extra=lids)
    return finish(d, n, body, trim, wheel_well(AXLE_FRONT, ARCH, 0.62) + wheel_well(AXLE_REAR, ARCH, 0.62), front, rear, hub, inside, "flat", arch=ARCH), {
        "track": TRACK, "exhaust": [0.115, -0.565, -2.26], "driver": EYE, "bonnet": [0, 0.52, 0.95], "steering": seat(EYE)}
