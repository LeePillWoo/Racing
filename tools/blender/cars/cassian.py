"""CASSIAN GT: a long four-door grand tourer behind a shield-shaped grille. An original design; it copies no real car."""
from carkit import (AXLE_FRONT, AXLE_REAR, Canopy, Part, Shell, arch_lip, cabin, curve, door_mirrors, finish, foil, seat, skirts, splitter, wheel,
                    wheel_well, windows)

COLOURS = ("#123c33", "#d8a24a")
TRACK, WIDTH, ARCH = 0.935, 0.305, 0.525
EYE = [0.38, 0.385, -0.08]
MIRROR = dict(x=0.95, h=0.235, f=0.56, size=(0.19, 0.125, 0.12), square=0.2)


def build(d):
    n = lambda k: max(2, round(k * d))
    shell = Shell(2.66, -2.78, {
        "sill_x": curve([(-2.78, 0.88), (-1.45, 1.03), (-0.5, 1.00), (0.7, 0.99), (1.55, 1.02), (2.66, 0.90)]),
        "sill_h": curve([(-2.78, -0.66), (-2.1, -0.78), (-1.45, -0.83), (1.6, -0.83), (2.66, -0.82)]),
        "waist_x": curve([(-2.78, 0.96), (-1.45, 1.10), (-0.5, 1.03), (0.7, 1.02), (1.55, 1.09), (2.66, 0.96)]),
        "waist_h": curve([(-2.78, -0.40), (0, -0.55), (1.55, -0.52), (2.66, -0.55)]),
        "wide_x": curve([(-2.78, 1.00), (-2.1, 1.11), (-1.45, 1.16), (-0.6, 1.08), (0.6, 1.065), (1.55, 1.14), (2.2, 1.07), (2.66, 0.98)]),
        "wide_h": curve([(-2.78, -0.05), (-1.45, -0.03), (0, -0.12), (1.55, -0.10), (2.66, -0.20)]),
        "crest_x": curve([(-2.78, 0.92), (-1.45, 1.00), (0, 0.98), (1.55, 0.99), (2.66, 0.90)]),
        "crest_h": curve([(-2.78, 0.185), (-2.2, 0.215), (-1.45, 0.200), (-0.4, 0.130), (0.7, 0.100), (1.55, 0.105), (2.2, 0.060), (2.66, -0.015)]),
        "inner_x": curve([(-2.78, 0.55), (0.5, 0.62), (2.66, 0.50)]),
        "inner_h": curve([(-2.78, 0.205), (-1.8, 0.220), (0, 0.150), (0.9, 0.150), (1.55, 0.140), (2.2, 0.095), (2.66, 0.030)]),
        "spine_h": curve([(-2.78, 0.210), (-1.8, 0.230), (0, 0.170), (0.9, 0.180), (1.55, 0.170), (2.2, 0.120), (2.66, 0.055)]),
    }, bow=(0.20, 0.14), soft=0.11, density=d, face=TRACK + WIDTH / 2)
    canopy = Canopy(1.00, -2.28, {
        "base_x": curve([(-2.28, 0.64), (-1.6, 0.80), (-0.8, 0.92), (0.3, 0.93), (1.00, 0.80)]),
        "base_h": curve([(-2.28, 0.19), (-1.0, 0.12), (0.3, 0.07), (1.00, 0.09)]),
        "hip_x": curve([(-2.28, 0.56), (-1.5, 0.64), (-0.6, 0.70), (0.2, 0.70), (1.00, 0.70)]),
        "hip_h": curve([(-2.28, 0.205), (-1.9, 0.310), (-1.45, 0.435), (-0.9, 0.515), (-0.35, 0.525), (0.10, 0.480), (0.50, 0.315), (1.00, 0.100)]),
        "roof_h": curve([(-2.28, 0.230), (-1.9, 0.350), (-1.45, 0.485), (-0.9, 0.575), (-0.35, 0.590), (0.10, 0.548), (0.50, 0.380), (1.00, 0.155)]),
    }, density=d)

    body, trim, front, rear = Part("solid"), Part("trim"), Part("front"), Part("rear")
    shell.add_to(body, lambda f, v: "carbon" if v < 0.07 else "paint")
    canopy.add_to(trim, "paint")
    sides = [[(0.62, 0.17), (-0.40, 0.17), (-0.40, 0.45), (0.12, 0.45)], [(-0.50, 0.17), (-1.16, 0.17), (-1.16, 0.44), (-0.50, 0.45)], [(-1.24, 0.17), (-1.62, 0.25), (-1.44, 0.40), (-1.24, 0.43)]]
    windows(trim, canopy, n, (0.95, 0.02), (-1.36, -2.16), sides)
    # Bright line round the side glass: along the bottom, and over the top to the tail.
    trim.patch(canopy, [(0.72, 0.135), (-1.68, 0.135), (-1.68, 0.155), (0.72, 0.155)], "chrome", 0.012, n(16), 1)
    trim.patch(canopy, [(0.10, 0.462), (-1.42, 0.452), (-1.42, 0.474), (0.10, 0.480)], "chrome", 0.012, n(14), 1)
    # A glass roof.
    trim.patch(canopy, [(-0.10, 0.60), (-1.16, 0.62), (-1.16, 1.0), (-0.14, 1.0)], "glass", 0.005, n(8), n(4))
    for line in ([(0.76, 0.14), (0.74, 0.40), (0.62, 0.585)], [(-0.45, 0.14), (-0.45, 0.585)], [(-1.20, 0.52), (-1.10, 0.585)], [(-0.92, 0.14), (-1.00, 0.30), (-1.10, 0.50)],
                 [(1.06, 0.64), (2.40, 0.66)], [(2.40, 0.66), (2.44, 0.995)], [(-2.32, 0.65), (-2.62, 0.66)]):
        trim.seam(shell, line)
    for f in (-0.24, -0.86):
        trim.patch(shell, [(f, 0.480), (f - 0.18, 0.480), (f - 0.18, 0.492), (f, 0.492)], "chrome", 0.018, 2, 1)
    # Pin line along the shoulder and a bright blade low on the doors.
    trim.patch(shell, [(2.05, 0.500), (-2.05, 0.510), (-2.05, 0.516), (2.05, 0.506)], "accent", 0.004, n(30), 1)
    trim.patch(shell, [(0.86, 0.130), (-0.80, 0.130), (-0.80, 0.150), (0.86, 0.150)], "chrome", 0.016, n(12), 1)
    # Fender outlet with its own bright bar.
    trim.patch(shell, [(0.96, 0.30), (0.84, 0.30), (0.80, 0.44), (0.92, 0.44)], "carbon", 0.004, 2, n(4))
    trim.patch(shell, [(0.90, 0.355), (0.52, 0.365), (0.52, 0.378), (0.89, 0.378)], "chrome", 0.016, n(4), 1)
    arch_lip(trim, shell, AXLE_FRONT, ARCH, "paint", width=0.035, proud=0.013, steps=n(26))
    arch_lip(trim, shell, AXLE_REAR, ARCH, "paint", width=0.040, proud=0.015, steps=n(26))
    skirts(trim, shell, 0.98, -0.88, n, drop=0.03, out=0.05)
    door_mirrors(trim, n=n, **MIRROR)

    # Face: a shield of a grille, wide at the brow, with thin level bars; narrow stacked lamps out to the corners.
    shell.plate(trim, True, [(0.0, -0.545), (0.235, -0.510), (0.440, -0.030), (0.0, -0.005)], "chrome", 0.032, n(5))
    shell.plate(trim, True, [(0.0, -0.520), (0.222, -0.488), (0.410, -0.052), (0.0, -0.028)], "carbon", 0.037, n(5))
    for k in range(8):
        h = -0.470 + k * 0.056
        x = 0.222 + (h + 0.488) * 0.431
        shell.plate(trim, True, [(0.0, h - 0.006), (x, h), (x + 0.004, h + 0.010), (0.0, h + 0.008)], "metal", 0.048, n(4))
    for low, high, kind in ((-0.215, -0.065, "carbon"), (-0.118, -0.085, "light"), (-0.190, -0.157, "light")):
        shell.belt(trim, True, 0.36, low, high, kind, 0.004 if kind == "carbon" else 0.014, (0.20, 0.80), n(8))
    shell.plate(front, True, [(0.0, -0.740), (0.40, -0.740), (0.36, -0.585), (0.0, -0.585)], "carbon", 0.014, n(5))
    shell.plate(front, True, [(0.50, -0.740), (0.82, -0.720), (0.82, -0.480), (0.62, -0.560)], "carbon", 0.014, n(3))
    shell.plate(front, True, [(0.54, -0.700), (0.81, -0.685), (0.81, -0.665), (0.57, -0.680)], "chrome", 0.028, n(3))
    shell.plate(front, True, [(0.62, -0.620), (0.81, -0.590), (0.81, -0.570), (0.65, -0.600)], "neon", 0.026, n(3))
    splitter(front, shell, h=-0.895, out=0.06, steps=n(8))

    # Tail: thin lamps that run in from the flanks and turn down, a bright bar between them, wide twin outlets.
    shell.belt(trim, False, 0.38, -0.010, 0.085, "carbon", 0.004, (0.12, 1), n(8))
    shell.belt(trim, False, 0.38, 0.030, 0.062, "lamp", 0.014, (0.16, 1), n(8))
    shell.plate(trim, False, [(0.62, -0.170), (0.655, -0.170), (0.675, 0.030), (0.64, 0.030)], "lamp", 0.018, 1)
    shell.plate(trim, False, [(0.71, -0.170), (0.745, -0.170), (0.765, 0.030), (0.73, 0.030)], "lamp", 0.018, 1)
    shell.plate(trim, False, [(-0.21, -0.215), (0.21, -0.215), (0.21, -0.085), (-0.21, -0.085)], "metal", 0.012, 1, mirror=False)
    shell.plate(rear, False, [(0.0, -0.620), (0.84, -0.620), (0.88, -0.430), (0.0, -0.430)], "carbon", 0.012, n(6))
    shell.plate(rear, False, [(0.42, -0.590), (0.80, -0.590), (0.83, -0.470), (0.45, -0.470)], "chrome", 0.050, n(3))
    shell.plate(rear, False, [(0.445, -0.572), (0.782, -0.572), (0.808, -0.488), (0.470, -0.488)], "carbon", 0.054, n(3))
    foil(rear, [(0, 0.215, -2.50, 0.30, 0.022, 14), (0.55, 0.208, -2.50, 0.30, 0.022, 14), (0.86, 0.180, -2.46, 0.26, 0.018, 12)], "paint")

    hub = Part("wheel")
    wheel(hub, WIDTH, spokes=14, rim=0.345, neon=False, density=d, style="turbine")
    inside = lambda: cabin(shell, canopy, n, EYE, (0.95, 0.02), (0.145, 0.96), "slab", mirrors=MIRROR)
    return finish(d, n, body, trim, wheel_well(AXLE_FRONT, ARCH, 0.62) + wheel_well(AXLE_REAR, ARCH, 0.62), front, rear, hub, inside, "flat", arch=ARCH), {
        "track": TRACK, "exhaust": [0.63, -0.53, -2.80], "driver": EYE, "bonnet": [0, 0.47, 0.84], "steering": seat(EYE)}
