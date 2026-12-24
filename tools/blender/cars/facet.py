"""FACET-E: an electric wedge folded out of flat planes, eight-sided arches and all. An original design; it copies no real car."""
import math
from carkit import (AXLE_FRONT, AXLE_H, AXLE_REAR, Canopy, Part, Shell, cabin, finish, lerp, line, seat, skirts, splitter, wheel, wheel_well, windows)

COLOURS = ("#aeb9c4", "#35f2b4")
TRACK, WIDTH, ARCH = 0.935, 0.310, 0.580
EYE = [0.25, 0.300, 0.16]


def eyes(part, canopy):
    """Camera stalks where mirrors would be: thin folded blades."""
    for side in (1, -1):
        part.grid([[(side * x, h + dh, f + df) for dh, df in ((0.014, 0.0), (0.0, 0.055), (-0.014, 0.0), (0.0, -0.055))]
                   for x, h, f in ((0.82, 0.10, 0.80), (1.06, 0.165, 0.74), (1.20, 0.155, 0.70))], "carbon", wrap=True)
        part.poly([(side * 1.20, 0.169, 0.70), (side * 1.20, 0.155, 0.755), (side * 1.20, 0.141, 0.70), (side * 1.20, 0.155, 0.645)], "neon")


def arch(part, shell, f, n):
    """An eight-sided flare, following the body side along each straight."""
    for side in (1, -1):
        rows = []
        for k in range(5):
            a, b = (math.radians(-112.5 + 45 * (k + i)) for i in (0, 1))
            for t in ((0, 0.25, 0.5, 0.75) if k < 4 else (0, 0.25, 0.5, 0.75, 1)):
                row = []
                for r, out in ((ARCH - 0.004, -0.11), (ARCH - 0.004, 0.030), (ARCH + 0.030, 0.030), (ARCH + 0.062, -0.004)):
                    h = AXLE_H + r * lerp(math.cos(a), math.cos(b), t)
                    at = f + r * lerp(math.sin(a), math.sin(b), t)
                    h = max(h, shell.m["sill_h"](at) + 0.02)
                    x = shell.flank_at(at, min(h, shell.m["crest_h"](at) - 0.035)) + out
                    row.append((side * (max(x, TRACK + WIDTH / 2 + 0.012) if out > 0 else x), h, at))
                rows.append(row)
        part.grid(rows, "carbon")


def build(d):
    n = lambda k: max(2, round(k * d))
    knots = (1.60, 0.20, -0.60, -1.45)
    shell = Shell(2.40, -2.38, {
        "sill_x": line([(-2.38, 0.95), (-1.45, 1.04), (0.20, 0.98), (1.60, 1.04), (2.40, 0.92)]),
        "sill_h": line([(-2.38, -0.60), (-1.45, -0.84), (1.60, -0.84), (2.40, -0.80)]),
        "waist_x": line([(-2.38, 1.02), (-1.45, 1.09), (0.20, 1.01), (1.60, 1.09), (2.40, 0.98)]),
        "waist_h": line([(-2.38, -0.40), (-1.45, -0.62), (-0.60, -0.66), (0.20, -0.60), (1.60, -0.60), (2.40, -0.62)]),
        "wide_x": line([(-2.38, 1.06), (-1.45, 1.145), (-0.60, 1.07), (0.20, 1.05), (1.60, 1.12), (2.40, 0.99)]),
        "wide_h": line([(-2.38, -0.08), (-1.45, -0.02), (-0.60, -0.36), (0.20, -0.30), (1.60, -0.14), (2.40, -0.40)]),
        "crest_x": line([(-2.38, 0.90), (-1.45, 1.00), (-0.60, 0.94), (0.20, 0.93), (1.60, 1.01), (2.40, 0.86)]),
        "crest_h": line([(-2.38, 0.155), (-1.45, 0.180), (-0.60, 0.080), (0.20, 0.050), (1.60, 0.075), (2.40, -0.220)]),
        "inner_x": line([(-2.38, 0.52), (2.40, 0.42)]),
        "inner_h": line([(-2.38, 0.175), (-1.45, 0.190), (0.20, 0.070), (1.60, 0.100), (2.40, -0.185)]),
        "spine_h": line([(-2.38, 0.185), (-1.45, 0.200), (0.20, 0.080), (1.60, 0.115), (2.40, -0.165)]),
    }, bow=(0.16, 0.08), soft=0.05, density=d, sharp=1.0, knots=knots)
    canopy = Canopy(1.70, -2.10, {
        "base_x": line([(-2.10, 0.66), (-0.90, 0.86), (0.30, 0.87), (1.70, 0.74)]),
        "base_h": line([(-2.10, 0.14), (-0.90, 0.08), (0.30, 0.02), (1.70, 0.045)]),
        "hip_x": line([(-2.10, 0.50), (-0.90, 0.60), (0.30, 0.62), (1.70, 0.66)]),
        "hip_h": line([(-2.10, 0.185), (-0.90, 0.455), (0.30, 0.425), (1.70, 0.080)]),
        "roof_h": line([(-2.10, 0.215), (-0.90, 0.515), (0.30, 0.480), (1.70, 0.115)]),
    }, density=d, sharp=1.0, knots=(0.30, -0.90))

    body, trim, front, rear = Part("solid"), Part("trim"), Part("front"), Part("rear")
    # The triangles between the creases take turns in paint and carbon.
    shell.add_to(body, lambda f, v: "carbon" if v < 0.2 else "paint")
    canopy.add_to(trim, "paint")
    windows(trim, canopy, n, (1.62, 0.34), (-0.98, -1.98), 
            # Every pane ends on the fold in the roof line, or the paint behind would cut through it.
            [[(1.02, 0.17), (0.30, 0.17), (0.30, 0.45), (0.34, 0.45)], [(0.30, 0.17), (-0.26, 0.17), (-0.26, 0.45), (0.30, 0.45)],
             [(-0.36, 0.17), (-0.90, 0.17), (-0.90, 0.45), (-0.36, 0.45)], [(-0.90, 0.17), (-1.42, 0.17), (-0.96, 0.45), (-0.90, 0.45)]], header=0.54, rows=7)
    trim.patch(canopy, [(0.26, 0.60), (-0.84, 0.60), (-0.84, 1.0), (0.26, 1.0)], "glass", 0.005, n(6), 2)
    for seam in ([(0.94, 0.21), (0.94, 0.585)], [(-0.44, 0.21), (-0.44, 0.585)], [(1.66, 0.62), (2.34, 0.66)], [(-1.50, 0.62), (-2.30, 0.64)]):
        trim.seam(shell, seam)
    # A lit thread along the crease from arch to arch.
    trim.patch(shell, [(0.94, 0.392), (-0.84, 0.392), (-0.84, 0.402), (0.94, 0.402)], "neon", 0.006, n(18), 1)
    # Folded blades on the doors, pointing back along the crease.
    trim.patch(shell, [(0.70, 0.235), (-0.80, 0.300), (-0.80, 0.355), (0.70, 0.245)], "carbon", 0.005, n(10), 1)
    trim.patch(shell, [(0.10, 0.460), (-0.62, 0.430), (-0.72, 0.500), (0.10, 0.468)], "accent", 0.005, n(8), 1)
    for f in (AXLE_FRONT, AXLE_REAR):
        arch(trim, shell, f, n)
    skirts(trim, shell, 0.94, -0.84, n, out=0.07, light="neon")
    eyes(trim, canopy)

    # Nose: no grille. A folded thread of light from corner to corner, with a solid shard at each end.
    zig = lambda base: (lambda t: base + (0.0 if t < 0.36 else -0.085 * min(1, (t - 0.36) / 0.14)))
    shell.belt(trim, True, 0.22, zig(-0.345), zig(-0.295), "carbon", 0.004, (0.0, 1), n(10))
    shell.belt(trim, True, 0.22, zig(-0.330), zig(-0.312), "light", 0.014, (0.0, 1), n(10))
    shell.plate(trim, True, [(0.50, -0.385), (0.80, -0.375), (0.79, -0.350), (0.58, -0.350)], "light", 0.012, 2)
    shell.plate(front, True, [(0.0, -0.735), (0.44, -0.735), (0.30, -0.600), (0.0, -0.600)], "carbon", 0.012, n(4))
    shell.plate(front, True, [(0.50, -0.740), (0.80, -0.730), (0.80, -0.540), (0.72, -0.540)], "carbon", 0.012, 2)
    shell.plate(front, True, [(0.62, -0.705), (0.785, -0.700), (0.785, -0.685), (0.64, -0.690)], "neon", 0.020, 2)
    splitter(front, shell, h=-0.905, out=0.08, steps=n(6))

    # Tail: chopped flat and lit by the same folded thread, over a diffuser with a lit thrust slot.
    zag = lambda base: (lambda t: base + (0.0 if t < 0.44 else -0.090 * min(1, (t - 0.44) / 0.12)))
    shell.plate(trim, False, [(0.0, -0.160), (0.86, -0.160), (0.88, 0.125), (0.0, 0.125)], "carbon", 0.004, n(6))
    shell.belt(trim, False, 0.36, zag(0.040), zag(0.070), "lamp", 0.016, (0.10, 1), n(10))
    shell.plate(trim, False, [(0.50, -0.125), (0.83, -0.125), (0.83, 0.000), (0.72, 0.000)], "lamp", 0.012, 2)
    shell.plate(rear, False, [(0.0, -0.560), (0.50, -0.560), (0.62, -0.340), (0.0, -0.340)], "carbon", 0.018, n(4))
    shell.plate(rear, False, [(0.0, -0.500), (0.20, -0.500), (0.24, -0.440), (0.0, -0.440)], "neon", 0.026, 2)
    for x in (0.34, 0.50):
        for side in (1, -1):
            rear.prism([(-0.36, -2.40), (-0.60, -2.44), (-0.80, -1.96), (-0.62, -1.96)], side * x - 0.008, side * x + 0.008, "carbon")
    # A deck blade in two halves, folded down towards the middle.
    for side in (1, -1):
        blade = [[(side * x, h + dh, f) for dh, f in ((0.0, -2.02), (0.052, -2.44), (0.036, -2.445), (-0.016, -2.03))] for x, h in ((0.05, 0.225), (0.62, 0.265), (0.92, 0.190))]
        rear.grid(blade, "carbon", wrap=True)
        rear.poly(blade[0], "carbon")
        rear.poly(blade[-1][::-1], "neon")

    hub = Part("wheel")
    wheel(hub, WIDTH, spokes=7, rim=0.350, neon=True, density=d, style="aero")
    wells = wheel_well(AXLE_FRONT, ARCH, 0.62, segments=8, turn=math.pi / 8) + wheel_well(AXLE_REAR, ARCH, 0.62, segments=8, turn=math.pi / 8)
    inside = lambda: cabin(shell, canopy, n, EYE, (1.62, 0.34), (0.070, 1.56), "wall", extra=lambda part: eyes(part, canopy))
    return finish(d, n, body, trim, wells, front, rear, hub, inside, "yoke", smooth=9, arch=ARCH * math.cos(math.pi / 8)), {
        "track": TRACK, "exhaust": [0, -0.47, -2.42], "driver": EYE, "bonnet": [0, 0.36, 1.10], "steering": seat(EYE)}
