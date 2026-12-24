"""HARBOR: a long-roofed wagon dressed for a gravel stage, spare lamps on its nose and rails on its roof. An original design; it copies no real car."""
from carkit import (AXLE_FRONT, AXLE_REAR, Canopy, Part, Shell, arch_lip, cabin, curve, door_mirrors, finish, foil, scoop, seat,
                    skirts, spin_f, splitter, tube, wheel, wheel_well, windows)

COLOURS = ("#2f6fb5", "#f4efe2")
TRACK, WIDTH, ARCH = 0.935, 0.300, 0.535
EYE = [0.37, 0.410, 0.00]
MIRROR = dict(x=0.94, h=0.260, f=0.64, size=(0.19, 0.135, 0.12), square=0.35)


def build(d):
    n = lambda k: max(2, round(k * d))
    shell = Shell(2.54, -2.66, {
        "sill_x": curve([(-2.66, 0.90), (-1.45, 1.02), (-0.5, 0.98), (0.7, 0.97), (1.55, 1.01), (2.54, 0.88)]),
        "sill_h": curve([(-2.66, -0.60), (-2.1, -0.70), (-1.45, -0.79), (1.6, -0.79), (2.54, -0.74)]),
        "waist_x": curve([(-2.66, 0.96), (-1.45, 1.08), (-0.5, 1.01), (0.7, 1.00), (1.55, 1.07), (2.54, 0.94)]),
        "waist_h": curve([(-2.66, -0.36), (0, -0.50), (1.55, -0.48), (2.54, -0.48)]),
        "wide_x": curve([(-2.66, 0.99), (-1.45, 1.12), (-0.6, 1.05), (0.7, 1.04), (1.55, 1.11), (2.2, 1.04), (2.54, 0.96)]),
        "wide_h": curve([(-2.66, -0.06), (-1.45, -0.08), (0, -0.14), (1.55, -0.12), (2.54, -0.18)]),
        "crest_x": curve([(-2.66, 0.93), (-1.45, 0.97), (0, 0.97), (1.55, 0.97), (2.54, 0.88)]),
        "crest_h": curve([(-2.66, 0.170), (-1.0, 0.150), (0.5, 0.120), (1.55, 0.115), (2.2, 0.070), (2.54, 0.000)]),
        "inner_x": curve([(-2.66, 0.55), (0.5, 0.62), (2.54, 0.50)]),
        "inner_h": curve([(-2.66, 0.190), (0, 0.160), (0.9, 0.165), (1.55, 0.150), (2.2, 0.100), (2.54, 0.040)]),
        "spine_h": curve([(-2.66, 0.200), (0, 0.180), (0.9, 0.185), (1.55, 0.170), (2.2, 0.120), (2.54, 0.060)]),
    }, bow=(0.13, 0.05), soft=0.11, density=d, face=TRACK + WIDTH / 2, sharp=0.2)
    canopy = Canopy(1.06, -2.60, {
        "base_x": curve([(-2.60, 0.88), (-1.6, 0.92), (0.3, 0.92), (1.06, 0.80)]),
        "base_h": curve([(-2.60, 0.14), (0.3, 0.09), (1.06, 0.11)]),
        "hip_x": curve([(-2.60, 0.80), (-2.3, 0.72), (-1.4, 0.74), (0, 0.735), (1.06, 0.71)]),
        "hip_h": curve([(-2.60, 0.17), (-2.44, 0.36), (-2.24, 0.52), (-1.7, 0.570), (-0.6, 0.590), (0.0, 0.565), (0.42, 0.435), (0.76, 0.265), (1.06, 0.12)]),
        "roof_h": curve([(-2.60, 0.20), (-2.44, 0.41), (-2.24, 0.575), (-1.7, 0.635), (-0.6, 0.655), (0.0, 0.632), (0.42, 0.500), (0.76, 0.325), (1.06, 0.17)]),
    }, density=d, sharp=0.3)

    body, trim, front, rear = Part("solid"), Part("trim"), Part("front"), Part("rear")
    # Bare plastic along the bottom, as on anything that has met a gravel road.
    shell.add_to(body, lambda f, v: "carbon" if v < 0.17 else "paint")
    canopy.add_to(trim, "paint")
    windows(trim, canopy, n, (1.01, 0.06), (-2.27, -2.54),
            [[(0.66, 0.17), (-0.36, 0.17), (-0.36, 0.45), (0.16, 0.45)], [(-0.46, 0.17), (-1.22, 0.17), (-1.22, 0.45), (-0.46, 0.45)], [(-1.32, 0.17), (-2.24, 0.19), (-2.10, 0.43), (-1.32, 0.45)]])
    # Roof rails on feet, and a flat stripe down the roof between them.
    for side in (1, -1):
        rail = [(side * (canopy(f, 0.62)[0] + 0.02), canopy(f, 0.62)[1] + lift, f) for f, lift in ((0.02, 0.0), (-0.10, 0.060), (-0.7, 0.066), (-1.4, 0.066), (-2.0, 0.060), (-2.12, 0.0))]
        tube(trim, rail, 0.019, "metal", n(8))
        for f in (-0.75, -1.40):
            x, h, _ = canopy(f, 0.62)
            trim.prism([(h - 0.01, f - 0.05), (h + 0.06, f - 0.02), (h + 0.06, f + 0.02), (h - 0.01, f + 0.05)], side * (x + 0.008), side * (x + 0.032), "metal")
    for v0, v1 in ((0.66, 0.74), (0.77, 0.80)):
        trim.patch(canopy, [(-0.04, v0), (-2.16, v0), (-2.16, v1), (-0.04, v1)], "accent", 0.004, n(14), 1)
        trim.patch(shell, [(2.42, v0 + 0.06), (1.08, v0 + 0.06), (1.08, v1 + 0.06), (2.42, v1 + 0.06)], "accent", 0.004, n(12), 1)
    # A broad band rising along the side.
    trim.patch(shell, [(0.98, 0.215), (-0.88, 0.215), (-0.88, 0.375), (0.98, 0.285)], "accent", 0.004, n(16), n(3))
    trim.patch(shell, [(0.98, 0.310), (-0.88, 0.400), (-0.88, 0.420), (0.98, 0.326)], "accent", 0.004, n(16), 1)
    for line in ([(0.82, 0.18), (0.80, 0.40), (0.70, 0.585)], [(-0.41, 0.18), (-0.41, 0.585)], [(-0.90, 0.18), (-1.04, 0.32), (-1.26, 0.52), (-1.27, 0.585)], [(1.12, 0.64), (2.28, 0.66)], [(2.28, 0.66), (2.31, 0.995)]):
        trim.seam(shell, line)
    for f in (-0.18, -0.94):
        trim.patch(shell, [(f, 0.480), (f - 0.17, 0.480), (f - 0.17, 0.494), (f, 0.494)], "carbon", 0.018, 2, 1)
    arch_lip(trim, shell, AXLE_FRONT, ARCH, "carbon", width=0.060, proud=0.028, steps=n(26))
    arch_lip(trim, shell, AXLE_REAR, ARCH, "carbon", width=0.060, proud=0.028, steps=n(26))
    skirts(trim, shell, 0.98, -0.88, n, drop=0.02, out=0.05)
    door_mirrors(trim, n=n, **MIRROR)
    scoop(trim, shell, 1.02, 1.58, 0.20, 0.060, "paint")
    for side in (1, -1):  # mud flaps
        for f in (AXLE_FRONT - 0.60, AXLE_REAR - 0.60):
            trim.prism([(-0.70, f + 0.05), (-0.93, f - 0.02), (-0.93, f - 0.035), (-0.70, f + 0.035)], side * 0.84, side * 1.10, "accent")

    # Face: square lamps, a plain mesh between them, and four round spots on a bar.
    shell.plate(trim, True, [(0.0, -0.320), (0.86, -0.320), (0.84, -0.065), (0.0, -0.065)], "carbon", 0.004, n(7))
    shell.plate(trim, True, [(0.520, -0.292), (0.835, -0.292), (0.818, -0.095), (0.520, -0.095)], "light", 0.020, n(3))
    shell.plate(trim, True, [(0.520, -0.200), (0.835, -0.200), (0.835, -0.188), (0.520, -0.188)], "carbon", 0.026, n(3))
    for k in range(3):
        shell.plate(trim, True, [(0.0, -0.275 + k * 0.066), (0.47, -0.275 + k * 0.066), (0.47, -0.261 + k * 0.066), (0.0, -0.261 + k * 0.066)], "metal", 0.018, n(4))
    shell.belt(front, True, 0.32, -0.520, -0.385, "carbon", 0.050, (0.14, 1), n(8))
    shell.plate(front, True, [(0.0, -0.690), (0.60, -0.690), (0.68, -0.540), (0.0, -0.540)], "carbon", 0.012, n(5))
    for x in (0.185, 0.545):
        at = shell.swept(x, shell.front) + 0.100
        for side in (1, -1):
            spin_f(front, [(-0.090, 0.040), (-0.045, 0.105), (0.018, 0.112), (0.024, 0.104)], (side * x, -0.335, at), "carbon", n(20))
            spin_f(front, [(0.010, 0.106), (0.026, 0.075), (0.032, 0.001)], (side * x, -0.335, at), "light", n(20))
    splitter(front, shell, h=-0.860, out=0.03, steps=n(8), kind="metal", up=0.12)

    # Tail: tall lamps up the pillars beside the tailgate, a low black bumper.
    for low, high, kind, proud in ((-0.200, 0.130, "carbon", 0.004), (-0.180, -0.040, "lamp", 0.016), (-0.022, 0.028, "light", 0.014), (0.046, 0.115, "lamp", 0.016)):
        shell.belt(trim, False, 0.30, low, high, kind, proud, (0.14, 0.80), n(7))
    shell.plate(trim, False, [(-0.21, -0.190), (0.21, -0.190), (0.21, -0.060), (-0.21, -0.060)], "metal", 0.012, 1, mirror=False)
    shell.belt(rear, False, 0.32, -0.470, -0.320, "carbon", 0.050, (0.12, 1), n(8))
    trim.pipe(0.60, -0.600, -2.76, 0.066, 0.28, segments=n(18))
    trim.pipe(0.44, -0.600, -2.76, 0.066, 0.28, segments=n(18))
    foil(rear, [(0, 0.610, -2.10, 0.42, 0.036, 4), (0.45, 0.602, -2.10, 0.42, 0.036, 4), (0.69, 0.556, -2.12, 0.38, 0.032, 3)], "paint")
    foil(rear, [(0, 0.638, -2.518, 0.020, 0.012, 0), (0.24, 0.636, -2.518, 0.020, 0.012, 0)], "lamp")

    hub = Part("wheel")
    wheel(hub, WIDTH, spokes=8, rim=0.315, neon=False, density=d, style="star")
    lid = lambda part: scoop(part, shell, 1.02, 1.58, 0.20, 0.060, "paint")
    inside = lambda: cabin(shell, canopy, n, EYE, (1.01, 0.06), (0.17, 1.02), "triple", mirrors=MIRROR, extra=lid)
    return finish(d, n, body, trim, wheel_well(AXLE_FRONT, ARCH, 0.62) + wheel_well(AXLE_REAR, ARCH, 0.62), front, rear, hub, inside, "wide", arch=ARCH), {
        "track": TRACK, "exhaust": [0.52, -0.600, -2.78], "driver": EYE, "bonnet": [0, 0.50, 0.90], "steering": seat(EYE)}
