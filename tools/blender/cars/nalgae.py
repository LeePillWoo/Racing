"""NALGAE 01: an open-wheel single-seater. An original design; it copies no real car or team."""
import math
from carkit import (AXLE_FRONT, AXLE_H, AXLE_REAR, Part, Shell, curve, display, door_mirrors, foil, join, lerp, loft, seat, steering_wheel, tube, wheel)

COLOURS = ("#d81f34", "#f2f4f7")
TRACK, WIDTH = 0.980, 0.390
EYE = [0, 0.225, -0.06]
MIRROR = dict(x=0.47, h=0.085, f=0.52, size=(0.17, 0.085, 0.09), square=0.3, foot=(0.30, -0.02, 0.50))


def arms(part, shell, f, n):
    """Wishbones, push rod and brake duct for one axle."""
    for side in (1, -1):
        out, sign = side * (TRACK - WIDTH / 2 + 0.03), 1 if f > 0 else -1
        for h, inner_h in ((-0.40, -0.30 if f > 0 else -0.36), (-0.70, -0.62)):
            for df in (0.34, -0.24):
                at = f - sign * df
                x = shell.flank_x(at, inner_h) - 0.02
                tube(part, [(side * x, inner_h, at), (out, h, f)], lambda t: 0.016, "carbon", n(6))
        x = shell.flank_x(f - sign * 0.10, inner_h) - 0.02
        tube(part, [(side * x, -0.24 if f > 0 else -0.32, f - sign * 0.10), (out, -0.68, f)], 0.013, "metal", n(6))
        part.lathe([(-0.05, 0.0), (-0.05, 0.17), (0.03, 0.19), (0.03, 0.0)], (out, AXLE_H, f), "carbon", n(18))


def nose_livery(part, shell, n):
    part.patch(shell, [(2.16, 0.80), (0.86, 0.80), (0.86, 1.0), (2.16, 1.0)], "accent", 0.0035, n(16), 2)
    door_mirrors(part, n=n, **MIRROR)


def front_wing(part, n):
    for h, f, chord, pitch, x0, thick, kind in ((-0.865, 2.72, 0.34, 3, 0.0, 0.022, "accent"), (-0.815, 2.50, 0.20, 14, 0.24, 0.016, "paint"), (-0.755, 2.36, 0.16, 26, 0.30, 0.014, "paint")):
        stations = [(0.0, h, f, chord, thick, pitch), (0.5, h, f, chord, thick, pitch), (1.02, h + 0.02, f - 0.06, chord * 0.9, thick, pitch)]
        if x0:
            for side in (1, -1):
                half = Part("half")
                foil(half, [(side * x0, *stations[0][1:]), (side * 0.6, *stations[1][1:]), (side * 1.02, *stations[2][1:])], kind, mirror=False)
                base = len(part.verts)
                part.verts.extend(half.verts)
                part.faces.extend(tuple(i + base for i in face) for face in half.faces)
                part.kinds.extend(half.kinds)
        else:
            foil(part, stations, kind)
    for side in (1, -1):
        part.prism([(-0.90, 2.70), (-0.80, 2.72), (-0.66, 2.42), (-0.64, 2.12), (-0.90, 2.08)], side * 1.02, side * 1.036, "accent")
        part.prism([(-0.895, 2.60), (-0.885, 2.60), (-0.885, 2.10), (-0.895, 2.10)], side * 1.034, side * 1.075, "carbon")
        part.prism([(-0.84, 2.62), (-0.58, 2.38), (-0.58, 2.18), (-0.84, 2.34)], side * 0.085, side * 0.100, "carbon")


def helmet(part, n):
    ring = [(0.130, 0.04), (0.105, 0.085), (0.04, 0.128), (-0.05, 0.140), (-0.14, 0.120), (-0.19, 0.075), (-0.205, 0.02)]
    loft(part, [(0, 0.165 - 0.02 * (f > 0.08), f - 0.12, w, w * 1.06) for f, w in ring], "accent", segments=n(18), power=1.0)
    visor = [[(0.137 * math.sin(a) * s, 0.170 + h, -0.125 + 0.137 * math.cos(a) * s) for a in (math.radians(lerp(-78, 78, i / n(12))) for i in range(n(12) + 1))]
             for h, s in ((-0.030, 1.0), (0.010, 1.03), (0.048, 0.97))]
    part.grid(visor, "glass")


def cockpit(shell, n):
    """The tub from the driver's seat, with the front wheels out in the open where this kind of car shows them."""
    part = Part("cockpit")
    fs, vs = [lerp(0.50, 2.27, i / 26) for i in range(27)], [lerp(0.20, 1, j / 14) for j in range(15)]
    for side in (1, -1):
        part.grid([[(side * p[0], p[1], p[2]) for p in (shell(f, v) for v in vs)] for f in fs], "paint")
        # Padded rim of the opening, running back past the shoulders, and the tub wall under it.
        rim = [(side * x, h, f) for x, h, f in ((0.0, 0.030, 0.560), (0.13, 0.025, 0.545), (0.225, 0.020, 0.470), (0.275, 0.030, 0.30), (0.295, 0.055, 0.05), (0.300, 0.075, -0.25), (0.295, 0.08, -0.60))]
        tube(part, rim, 0.026, "carbon", 10)
        part.grid([[(x, h - dh, f - 0.02) for x, h, f in rim[2:]] for dh in (0.0, 0.10, 0.30, 0.60)], "carbon")
        part.grid([[(side * shell(f, v)[0], shell(f, v)[1], shell(f, v)[2]) for f in (0.52, 0.30, 0.0, -0.30, -0.60)] for v in (0.40, 0.50, 0.60, 0.70)], "paint")
        part.lathe([(-WIDTH * 0.40, 0.235), (-WIDTH * 0.50, 0.30), (-WIDTH * 0.50, 0.41), (-WIDTH * 0.40, 0.452), (-WIDTH * 0.2, 0.46), (WIDTH * 0.2, 0.46), (WIDTH * 0.40, 0.452),
                    (WIDTH * 0.50, 0.41), (WIDTH * 0.50, 0.30), (WIDTH * 0.40, 0.235)], (side * TRACK, AXLE_H, AXLE_FRONT), "rubber", 40)
    nose_livery(part, shell, n)
    arms(part, shell, AXLE_FRONT, n)
    front_wing(part, n)
    # Dash bulkhead with the display on it, switches either side, and lit shift lights over it.
    top, edge = EYE[1] - 0.275, EYE[2] + 0.715
    part.grid([[(x * w, h, f) for x in (lerp(-1, 1, i / 10) for i in range(11))] for h, f, w in
               ((0.028, 0.570, 0.12), (top + 0.035, edge - 0.045, 0.20), (top + 0.026, edge - 0.050, 0.205), (top + 0.022, edge + 0.018, 0.21), (top - 0.10, edge + 0.004, 0.23), (top - 0.45, edge, 0.24))], "carbon")
    display(part, 0, top, edge)
    for k in range(9):
        x = (k - 4) * 0.026
        part.prism([(top + 0.0275, edge - 0.0530), (top + 0.0345, edge - 0.0480), (top + 0.0345, edge - 0.040), (top + 0.0275, edge - 0.040)], x - 0.008, x + 0.008, "neon" if k < 6 else "lamp")
    return part


def build(d):
    n = lambda k: max(2, round(k * d))
    shell = Shell(2.34, -2.06, {
        "sill_x": curve([(-2.06, 0.10), (-1.2, 0.24), (-0.4, 0.35), (0.3, 0.35), (0.9, 0.28), (1.6, 0.17), (2.34, 0.10)]),
        "sill_h": curve([(-2.06, -0.60), (-1.2, -0.83), (0.5, -0.85), (1.2, -0.78), (2.34, -0.70)]),
        "waist_x": curve([(-2.06, 0.12), (-1.2, 0.27), (-0.4, 0.385), (0.3, 0.385), (0.9, 0.315), (1.6, 0.20), (2.34, 0.120)]),
        "waist_h": curve([(-2.06, -0.48), (0, -0.58), (1.2, -0.56), (2.34, -0.64)]),
        "wide_x": curve([(-2.06, 0.125), (-1.2, 0.28), (-0.4, 0.400), (0.3, 0.400), (0.9, 0.330), (1.6, 0.215), (2.34, 0.130)]),
        "wide_h": curve([(-2.06, -0.36), (-0.5, -0.24), (0.5, -0.25), (1.5, -0.38), (2.34, -0.57)]),
        "crest_x": curve([(-2.06, 0.09), (-1.2, 0.20), (-0.4, 0.315), (0.3, 0.315), (0.9, 0.245), (1.6, 0.155), (2.34, 0.095)]),
        "crest_h": curve([(-2.06, -0.26), (-1.2, -0.08), (-0.4, 0.035), (0.3, 0.000), (0.9, -0.075), (1.6, -0.245), (2.34, -0.515)]),
        "inner_x": curve([(-2.06, 0.05), (-0.4, 0.18), (0.5, 0.17), (2.34, 0.055)]),
        "inner_h": curve([(-2.06, -0.22), (-0.4, 0.055), (0.3, 0.025), (0.9, -0.045), (1.6, -0.210), (2.34, -0.490)]),
        "spine_h": curve([(-2.06, -0.20), (-0.4, 0.060), (0.3, 0.035), (0.9, -0.035), (1.6, -0.200), (2.34, -0.482)]),
    }, bow=(0.0, 0.0), soft=0.07, density=d, stations=52)

    body, front, rear = Part("body"), Part("front"), Part("rear")
    shell.add_to(body, lambda f, v: "carbon" if v < 0.10 else "paint")
    nose_livery(body, shell, n)
    # Opening, padding round it, and whoever is driving.
    body.patch(shell, [(0.50, 0.74), (-0.42, 0.68), (-0.42, 1.0), (0.54, 1.0)], "carbon", 0.004, n(8), n(3))
    tube(body, [(0.0, 0.050, 0.56), (0.13, 0.045, 0.545), (0.225, 0.040, 0.47), (0.270, 0.055, 0.25), (0.275, 0.085, 0.0), (0.260, 0.115, -0.38)], 0.030, "carbon", n(8))
    tube(body, [(0.0, 0.050, 0.56), (-0.13, 0.045, 0.545), (-0.225, 0.040, 0.47), (-0.270, 0.055, 0.25), (-0.275, 0.085, 0.0), (-0.260, 0.115, -0.38)], 0.030, "carbon", n(8))
    helmet(body, n)
    loft(body, [(0, 0.02, 0.02, 0.20, 0.05), (0, 0.04, -0.10, 0.23, 0.08), (0, 0.04, -0.30, 0.22, 0.09)], "accent", segments=n(16))
    # Air intake over the head, running back into the engine cover and its fin.
    loft(body, [(0, 0.330, -0.36, 0.115, 0.090), (0, 0.310, -0.50, 0.130, 0.125), (0, 0.200, -0.95, 0.150, 0.190), (0, 0.040, -1.45, 0.120, 0.210), (0, -0.140, -1.95, 0.060, 0.120), (0, -0.20, -2.10, 0.030, 0.050)],
         "paint", segments=n(20), power=0.8)
    loft(body, [(0, 0.332, -0.352, 0.092, 0.066), (0, 0.332, -0.40, 0.080, 0.055)], "carbon", segments=n(16), power=0.8)
    body.prism([(0.30, -0.80), (0.385, -1.02), (0.365, -1.86), (0.02, -1.90), (-0.10, -1.80)], -0.008, 0.008, "accent")
    # Side pods with open mouths, undercut and drawn in at the back.
    loft(body, [(0.640, -0.465, 0.46, 0.235, 0.185), (0.640, -0.475, 0.30, 0.260, 0.210), (0.625, -0.520, -0.25, 0.265, 0.235), (0.540, -0.590, -0.85, 0.215, 0.190), (0.380, -0.660, -1.40, 0.140, 0.120), (0.260, -0.690, -1.80, 0.070, 0.070)],
         "paint", mirror=True, segments=n(20), power=0.62, cap_kind="carbon")
    loft(body, [(0.640, -0.465, 0.463, 0.205, 0.155), (0.640, -0.465, 0.44, 0.200, 0.150)], "carbon", mirror=True, segments=n(16), power=0.62)
    for side in (1, -1):
        for k in range(5):
            f = -0.10 - k * 0.125
            body.prism([(-0.300 - k * 0.020, f + 0.045), (-0.285 - k * 0.020, f + 0.030), (-0.335 - k * 0.020, f - 0.055), (-0.350 - k * 0.020, f - 0.040)], side * 0.52, side * 0.74, "carbon")
        # A band of the second colour down the pod, and turning vanes ahead of it.
        body.prism([(-0.880, 0.62), (-0.36, 0.66), (-0.30, 0.80), (-0.52, 0.94), (-0.880, 0.90)], side * 0.700, side * 0.712, "accent")
        body.prism([(-0.880, 0.50), (-0.60, 0.54), (-0.56, 0.72), (-0.880, 0.76)], side * 0.860, side * 0.870, "carbon")
    # Plank and floor.
    body.prism([(-0.905, 0.78), (-0.880, 0.78), (-0.880, -1.02), (-0.905, -1.02)], -0.90, 0.90, "carbon")
    body.prism([(-0.905, -1.02), (-0.880, -1.02), (-0.880, -1.86), (-0.905, -1.86)], -0.62, 0.62, "carbon")
    for side in (1, -1):
        body.prism([(-0.879, 0.70), (-0.866, 0.70), (-0.866, -0.98), (-0.879, -0.98)], side * 0.885, side * 0.905, "neon")
        for x in (0.14, 0.32, 0.50):
            body.prism([(-0.880, -1.70), (-0.700, -2.12), (-0.560, -2.12), (-0.720, -1.70)], side * x - 0.006, side * x + 0.006, "carbon")
    body.grid([[(x, h, f) for x in (-0.60, 0, 0.60)] for h, f in ((-0.880, -1.66), (-0.790, -1.90), (-0.620, -2.14))], "carbon")
    arms(body, shell, AXLE_FRONT, n)
    arms(body, shell, AXLE_REAR, n)
    body.pipe(0, -0.235, -2.20, 0.066, 0.34, segments=n(18))
    # Rain light on the crash structure, and lamps in the wing's end plates.
    loft(body, [(0, -0.500, -1.95, 0.075, 0.080), (0, -0.500, -2.26, 0.060, 0.060)], "carbon", segments=n(12))
    body.prism([(-0.555, -2.262), (-0.445, -2.262), (-0.445, -2.272), (-0.555, -2.272)], -0.048, 0.048, "lamp")
    for side in (1, -1):
        body.prism([(-0.46, 2.262), (-0.445, 2.255), (-0.475, 2.345), (-0.49, 2.345)], side * 0.02, side * 0.085, "light")
    front_wing(front, n)
    for side in (1, -1):  # lamps for the night races, on the wing's end plates
        front.prism([(-0.735, 2.505), (-0.690, 2.445), (-0.690, 2.430), (-0.735, 2.490)], side * 0.90, side * 1.018, "light")

    foil(rear, [(0, 0.270, -2.02, 0.34, 0.034, 8), (0.80, 0.270, -2.02, 0.34, 0.034, 8)], "paint")
    foil(rear, [(0, 0.352, -2.300, 0.19, 0.020, 30), (0.80, 0.352, -2.300, 0.19, 0.020, 30)], "accent")
    foil(rear, [(0, -0.200, -2.06, 0.20, 0.018, 8), (0.66, -0.200, -2.06, 0.20, 0.018, 8)], "carbon")
    for side in (1, -1):
        rear.prism([(0.50, -1.99), (0.50, -2.50), (0.12, -2.50), (-0.22, -2.40), (-0.44, -2.30), (-0.44, -2.06), (0.06, -1.99)], side * 0.80, side * 0.816, "paint")
        rear.prism([(0.10, -2.502), (0.46, -2.502), (0.46, -2.512), (0.10, -2.512)], side * 0.797, side * 0.819, "lamp")
        rear.prism([(0.30, -2.06), (0.30, -2.24), (-0.46, -2.14), (-0.46, -1.98)], side * 0.055, side * 0.067, "carbon")

    hub = Part("wheel")
    wheel(hub, WIDTH, spokes=10, rim=0.245, neon=False, density=d, style="turbine", tyre="slick", stripe="accent")
    parts = [join("body", [body.build()]), front.build(), rear.build(), hub.build()]
    if d >= 1:
        parts += [cockpit(shell, n).build(), steering_wheel("yoke")]
    return parts, {"track": TRACK, "exhaust": [0, -0.235, -2.22], "driver": EYE, "bonnet": [0, 0.33, 0.50], "steering": seat(EYE)}
