"""THORNE V8: a long-nosed street bruiser. Flat bonnet, blunt slab of a face, fastback over wide hips. An original design; it copies no real car."""
from carkit import (AXLE_FRONT, AXLE_REAR, Canopy, Part, Shell, arch_lip, cabin, curve, door_mirrors, finish, foil, lerp, loft, round_lamp, scoop, seat,
                    skirts, splitter, wheel, wheel_well, windows)

COLOURS = ("#ef7c1f", "#1b1d22")
TRACK, WIDTH, ARCH = 0.930, 0.325, 0.542
EYE = [0.37, 0.315, -0.22]


def build(d):
    n = lambda k: max(2, round(k * d))
    shell = Shell(2.56, -2.62, {
        "sill_x": curve([(-2.62, 0.90), (-1.45, 1.04), (-0.5, 0.99), (0.7, 0.98), (1.55, 1.03), (2.56, 0.93)]),
        "sill_h": curve([(-2.62, -0.62), (-2.1, -0.76), (-1.45, -0.82), (1.6, -0.82), (2.56, -0.80)]),
        "waist_x": curve([(-2.62, 0.98), (-1.45, 1.12), (-0.5, 1.02), (0.7, 1.01), (1.55, 1.10), (2.56, 0.98)]),
        "waist_h": curve([(-2.62, -0.36), (-1.45, -0.52), (0, -0.56), (1.55, -0.52), (2.56, -0.52)]),
        "wide_x": curve([(-2.62, 1.02), (-2.1, 1.12), (-1.45, 1.185), (-0.75, 1.09), (0.1, 1.05), (0.8, 1.07), (1.55, 1.15), (2.2, 1.08), (2.56, 1.00)]),
        "wide_h": curve([(-2.62, -0.06), (-1.45, -0.04), (-0.5, -0.17), (0.5, -0.19), (1.55, -0.13), (2.56, -0.18)]),
        "crest_x": curve([(-2.62, 0.95), (-1.45, 1.02), (-0.6, 0.97), (0.5, 0.95), (1.55, 1.00), (2.56, 0.93)]),
        "crest_h": curve([(-2.62, 0.155), (-2.1, 0.185), (-1.45, 0.175), (-0.8, 0.09), (0.0, 0.05), (0.8, 0.065), (1.55, 0.085), (2.2, 0.055), (2.56, 0.01)]),
        "inner_x": curve([(-2.62, 0.55), (0.5, 0.60), (2.56, 0.52)]),
        "inner_h": curve([(-2.62, 0.175), (-2.0, 0.19), (-1.0, 0.12), (0.5, 0.075), (1.55, 0.09), (2.3, 0.055), (2.56, 0.025)]),
        "spine_h": curve([(-2.62, 0.18), (-2.0, 0.195), (-1.0, 0.14), (0.5, 0.10), (1.55, 0.115), (2.3, 0.075), (2.56, 0.045)]),
    }, bow=(0.13, 0.10), soft=0.09, density=d, face=TRACK + WIDTH / 2, sharp=0.35)
    canopy = Canopy(0.74, -2.18, {
        "base_x": curve([(-2.18, 0.62), (-1.6, 0.76), (-0.8, 0.88), (0.1, 0.90), (0.74, 0.80)]),
        "base_h": curve([(-2.18, 0.15), (-1.2, 0.08), (0, 0.02), (0.74, 0.04)]),
        "hip_x": curve([(-2.18, 0.56), (-1.2, 0.64), (-0.5, 0.68), (0.1, 0.68), (0.74, 0.70)]),
        "hip_h": curve([(-2.18, 0.17), (-1.6, 0.30), (-1.0, 0.41), (-0.5, 0.445), (-0.1, 0.42), (0.3, 0.27), (0.74, 0.055)]),
        "roof_h": curve([(-2.18, 0.20), (-1.6, 0.345), (-1.0, 0.465), (-0.5, 0.505), (-0.1, 0.485), (0.3, 0.335), (0.74, 0.095)]),
    }, density=d, sharp=0.25)

    body, trim, front, rear = Part("solid"), Part("trim"), Part("front"), Part("rear")
    shell.add_to(body, lambda f, v: "carbon" if v < 0.10 else "paint")
    canopy.add_to(trim, "paint")
    windows(trim, canopy, n, (0.70, -0.06), (-0.98, -2.02), [[(0.34, 0.17), (-0.62, 0.17), (-0.66, 0.44), (-0.02, 0.44)]])
    # The window behind the door is louvred over.
    trim.patch(canopy, [(-0.74, 0.18), (-1.30, 0.22), (-1.12, 0.42), (-0.76, 0.43)], "carbon", 0.005, n(6), n(4))
    for k in range(4):
        v = 0.215 + k * 0.053
        trim.patch(canopy, [(-0.76, v), (-1.28 + k * 0.045, v), (-1.27 + k * 0.045, v + 0.024), (-0.76, v + 0.024)], "paint", 0.020, n(4), 1)
    # Twin stripes from nose to tail, over everything.
    for surface, spans in ((shell, ((2.45, 1.86), (1.86, 0.80), (-2.14, -2.52))), (canopy, ((-0.12, -0.94),))):
        for f0, f1 in spans:
            v0, v1 = (0.755, 0.905) if surface is shell else (0.66, 0.90)
            trim.patch(surface, [(f0, v0), (f1, v0), (f1, v1), (f0, v1)], "accent", 0.0035, n(9), 2)
    # Shut lines.
    for line in ([(0.52, 0.13), (0.50, 0.40), (0.40, 0.585)], [(-0.76, 0.13), (-0.80, 0.40), (-0.70, 0.585)],
                 [(0.84, 0.66), (2.28, 0.665)], [(2.28, 0.665), (2.30, 0.995)], [(-2.16, 0.66), (-2.44, 0.67)]):
        trim.seam(shell, line)
    trim.patch(shell, [(-0.52, 0.475), (-0.66, 0.475), (-0.66, 0.487), (-0.52, 0.487)], "chrome", 0.018, 2, 1)
    # A gill behind the front wheel, and a crease of light trim along the sill.
    for k in range(3):
        f = 0.90 - k * 0.085
        trim.patch(shell, [(f, 0.30), (f - 0.045, 0.30), (f - 0.075, 0.44), (f - 0.030, 0.44)], "carbon", 0.004, 1, n(4))
    arch_lip(trim, shell, AXLE_FRONT, ARCH, "paint", width=0.040, proud=0.016, steps=n(26))
    arch_lip(trim, shell, AXLE_REAR, ARCH, "paint", width=0.045, proud=0.018, steps=n(26))
    skirts(trim, shell, 0.98, -0.88, n, drop=0.03, out=0.045)
    door_mirrors(trim, 0.92, 0.17, 0.40, n, (0.20, 0.13, 0.12), square=0.45)
    scoop(trim, shell, 0.92, 1.66, 0.24, 0.055, "carbon")

    # Face: one deep black slot with four round lamps in it, a chrome blade under it.
    shell.plate(trim, True, [(0.0, -0.36), (0.90, -0.36), (0.88, -0.055), (0.0, -0.055)], "carbon", 0.004, n(8))
    for k in range(5):
        shell.plate(trim, True, [(0.0, -0.325 + k * 0.055), (0.42, -0.325 + k * 0.055), (0.42, -0.313 + k * 0.055), (0.0, -0.313 + k * 0.055)], "metal", 0.018, n(4))
    shell.plate(trim, True, [(0.0, -0.050), (0.90, -0.050), (0.90, -0.030), (0.0, -0.030)], "chrome", 0.030, n(8))
    round_lamp(trim, shell, True, 0.755, -0.205, 0.098, "light", segments=n(22))
    round_lamp(trim, shell, True, 0.530, -0.205, 0.074, "light", segments=n(20))
    shell.belt(front, True, 0.34, -0.475, -0.385, "chrome", 0.045, (0.18, 1), n(9))
    shell.plate(front, True, [(0.0, -0.70), (0.62, -0.70), (0.70, -0.52), (0.0, -0.52)], "carbon", 0.012, n(6))
    shell.plate(front, True, [(0.70, -0.62), (0.84, -0.62), (0.84, -0.54), (0.70, -0.54)], "light", 0.016, 2)
    splitter(front, shell, h=-0.905, out=0.07, steps=n(8))

    # Tail: a dark panel with three stacked bars a side, chrome bumper, big square pipes.
    shell.plate(trim, False, [(0.0, -0.19), (0.94, -0.19), (0.92, 0.075), (0.0, 0.075)], "carbon", 0.004, n(8))
    for k in range(3):
        x0, x1 = 0.34 + k * 0.190, 0.505 + k * 0.190
        shell.plate(trim, False, [(x0, -0.150), (x1, -0.150), (x1 - 0.02, 0.040), (x0 - 0.02, 0.040)], "lamp", 0.018, 2)
        shell.plate(trim, False, [(x0 - 0.01, -0.062), (x1 - 0.01, -0.062), (x1 - 0.013, -0.048), (x0 - 0.013, -0.048)], "carbon", 0.022, 1)
    shell.plate(trim, False, [(-0.13, -0.13), (0.13, -0.13), (0.13, -0.01), (-0.13, -0.01)], "metal", 0.014, 1, mirror=False)
    shell.belt(rear, False, 0.40, -0.345, -0.245, "chrome", 0.045, (0.12, 1), n(9))
    for side in (1, -1):
        trim.pipe(side * 0.60, -0.60, -2.66, 0.070, 0.26, segments=n(18))
        trim.pipe(side * 0.77, -0.60, -2.64, 0.070, 0.26, segments=n(18))
    shell.plate(trim, False, [(0.0, -0.56), (0.92, -0.56), (0.95, -0.40), (0.0, -0.40)], "carbon", 0.006, n(6))
    # Ducktail across the whole deck.
    foil(rear, [(0, 0.205, -2.36, 0.34, 0.030, 17), (0.55, 0.200, -2.35, 0.34, 0.030, 17), (0.90, 0.180, -2.33, 0.31, 0.026, 15), (0.97, 0.150, -2.30, 0.26, 0.022, 12)], "paint")
    foil(rear, [(0, 0.292, -2.655, 0.030, 0.010, 0), (0.90, 0.262, -2.60, 0.030, 0.010, 0)], "carbon")

    hub = Part("wheel")
    wheel(hub, WIDTH, spokes=5, rim=0.310, neon=False, density=d, style="star", stripe="metal")
    bulge = lambda part: scoop(part, shell, 0.92, 1.66, 0.24, 0.055, "carbon")

    def stripes(part):
        bulge(part)
        for f0, f1 in ((2.45, 1.86), (1.86, 0.80)):
            part.patch(shell, [(f0, 0.755), (f1, 0.755), (f1, 0.905), (f0, 0.905)], "accent", 0.0035, 9, 2)
    inside = lambda: cabin(shell, canopy, n, EYE, (0.70, -0.06), (0.075, 0.70), "triple", mirrors=dict(x=0.92, h=0.17, f=0.40, size=(0.20, 0.13, 0.12), square=0.45), extra=stripes)
    return finish(d, n, body, trim, wheel_well(AXLE_FRONT, ARCH, 0.62) + wheel_well(AXLE_REAR, ARCH, 0.62), front, rear, hub, inside, "round", arch=ARCH), {
        "track": TRACK, "exhaust": [0.685, -0.60, -2.68], "driver": EYE, "bonnet": [0, 0.43, 0.62], "steering": seat(EYE)}
