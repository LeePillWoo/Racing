"""NARU 97: a slim nineties coupe with its pop-up lamps raised and a hoop of a wing. An original design; it copies no real car."""
from carkit import (AXLE_FRONT, AXLE_REAR, Canopy, Part, Shell, arch_lip, cabin, curve, door_mirrors, finish, foil, lerp, round_lamp, seat, skirts,
                    splitter, wheel, wheel_well, windows)

COLOURS = ("#e9edf2", "#d6263c")
TRACK, WIDTH, ARCH = 0.930, 0.300, 0.525
EYE = [0.36, 0.285, -0.10]
MIRROR = dict(x=0.89, h=0.135, f=0.60, size=(0.19, 0.115, 0.12), square=0.1)


def popups(part, shell):
    """Lamp pods standing up out of the bonnet, hinged at the back."""
    for side in (1, -1):
        x0, x1 = side * 0.50, side * 0.80
        deck = shell(2.02, 0.80)[1] - 0.05
        part.prism([(deck, 2.18), (deck + 0.165, 2.16), (deck + 0.180, 2.10), (deck + 0.115, 1.80), (deck, 1.78)], x0, x1, "paint")
        part.prism([(deck + 0.030, 2.182), (deck + 0.155, 2.166), (deck + 0.155, 2.172), (deck + 0.030, 2.190)], x0 + side * 0.018, x1 - side * 0.018, "carbon")
        part.prism([(deck + 0.052, 2.186), (deck + 0.142, 2.174), (deck + 0.142, 2.182), (deck + 0.052, 2.196)], x0 + side * 0.034, x1 - side * 0.034, "light")


def build(d):
    n = lambda k: max(2, round(k * d))
    shell = Shell(2.52, -2.50, {
        "sill_x": curve([(-2.50, 0.84), (-1.45, 1.00), (-0.5, 0.94), (0.7, 0.93), (1.55, 1.00), (2.52, 0.82)]),
        "sill_h": curve([(-2.50, -0.64), (-1.9, -0.78), (-1.45, -0.84), (1.6, -0.84), (2.52, -0.82)]),
        "waist_x": curve([(-2.50, 0.94), (-1.45, 1.08), (-0.5, 0.97), (0.7, 0.96), (1.55, 1.07), (2.52, 0.90)]),
        "waist_h": curve([(-2.50, -0.42), (0, -0.58), (1.55, -0.55), (2.52, -0.62)]),
        "wide_x": curve([(-2.50, 1.00), (-2.0, 1.09), (-1.45, 1.135), (-0.7, 1.04), (0.2, 1.00), (0.9, 1.03), (1.55, 1.12), (2.1, 1.05), (2.52, 0.92)]),
        "wide_h": curve([(-2.50, -0.16), (-1.45, -0.14), (-0.4, -0.25), (0.6, -0.27), (1.55, -0.22), (2.52, -0.42)]),
        "crest_x": curve([(-2.50, 0.92), (-1.45, 0.97), (-0.5, 0.92), (0.5, 0.91), (1.55, 0.95), (2.1, 0.90), (2.52, 0.80)]),
        "crest_h": curve([(-2.50, 0.085), (-2.0, 0.115), (-1.45, 0.110), (-0.6, 0.030), (0.3, -0.005), (1.0, 0.000), (1.5, 0.010), (2.0, -0.055), (2.3, -0.155), (2.52, -0.27)]),
        "inner_x": curve([(-2.50, 0.55), (0.5, 0.58), (2.52, 0.48)]),
        "inner_h": curve([(-2.50, 0.105), (-1.6, 0.115), (0, 0.03), (0.9, 0.050), (1.5, 0.020), (2.0, -0.060), (2.3, -0.150), (2.52, -0.245)]),
        "spine_h": curve([(-2.50, 0.110), (-1.6, 0.125), (0, 0.05), (0.9, 0.070), (1.5, 0.035), (2.0, -0.050), (2.3, -0.140), (2.52, -0.235)]),
    }, bow=(0.20, 0.13), soft=0.12, density=d, face=TRACK + WIDTH / 2)
    canopy = Canopy(1.02, -1.84, {
        "base_x": curve([(-1.84, 0.62), (-1.2, 0.76), (-0.5, 0.84), (0.3, 0.84), (1.02, 0.72)]),
        "base_h": curve([(-1.84, 0.09), (-0.8, 0.03), (0.3, -0.03), (1.02, 0.00)]),
        "hip_x": curve([(-1.84, 0.52), (-1.1, 0.60), (-0.4, 0.64), (0.2, 0.64), (1.02, 0.63)]),
        "hip_h": curve([(-1.84, 0.105), (-1.45, 0.215), (-1.0, 0.345), (-0.55, 0.400), (-0.15, 0.395), (0.25, 0.300), (0.65, 0.140), (1.02, 0.01)]),
        "roof_h": curve([(-1.84, 0.130), (-1.45, 0.255), (-1.0, 0.395), (-0.55, 0.455), (-0.15, 0.450), (0.25, 0.360), (0.65, 0.195), (1.02, 0.055)]),
    }, density=d)

    body, trim, front, rear = Part("solid"), Part("trim"), Part("front"), Part("rear")
    shell.add_to(body, lambda f, v: "paint")
    canopy.add_to(trim, "paint")
    windows(trim, canopy, n, (0.97, 0.02), (-0.92, -1.72), [[(0.62, 0.17), (-0.56, 0.17), (-0.52, 0.45), (0.14, 0.45)], [(-0.66, 0.18), (-1.22, 0.24), (-1.02, 0.41), (-0.62, 0.44)]])
    for line in ([(0.80, 0.14), (0.76, 0.40), (0.60, 0.585)], [(-0.60, 0.14), (-0.66, 0.40), (-0.58, 0.585)], [(1.06, 0.64), (2.24, 0.66)], [(2.24, 0.66), (2.27, 0.995)],
                 [(-1.86, 0.65), (-2.38, 0.66)], [(-2.38, 0.66), (-2.40, 0.995)]):
        trim.seam(shell, line)
    # Two-tone: a coloured flash that thins from the tail to the nose, under a thin black rubbing strip.
    trim.patch(shell, [(1.02, 0.150), (-0.92, 0.150), (-0.92, 0.300), (1.02, 0.215)], "accent", 0.004, n(16), n(2))
    trim.patch(shell, [(1.02, 0.232), (-0.92, 0.322), (-0.92, 0.340), (1.02, 0.246)], "carbon", 0.012, n(16), 1)
    trim.patch(shell, [(-0.36, 0.480), (-0.52, 0.480), (-0.52, 0.492), (-0.36, 0.492)], "carbon", 0.014, 2, 1)
    for k in range(2):  # slots in the bonnet
        trim.patch(shell, [(1.62 - k * 0.12, 0.87), (1.56 - k * 0.12, 0.87), (1.56 - k * 0.12, 0.99), (1.62 - k * 0.12, 0.99)], "carbon", 0.004, 1, n(4))
    arch_lip(trim, shell, AXLE_FRONT, ARCH, "paint", width=0.035, proud=0.014, steps=n(26))
    arch_lip(trim, shell, AXLE_REAR, ARCH, "paint", width=0.040, proud=0.016, steps=n(26))
    skirts(trim, shell, 0.98, -0.88, n, drop=0.025, out=0.05, kind="paint")
    door_mirrors(trim, n=n, **MIRROR)
    popups(trim, shell)

    # Nose: a slim slot, amber-free running lamps, a wide low mouth with a bar across it.
    shell.belt(trim, True, 0.30, -0.445, -0.385, "carbon", 0.004, (0.14, 1), n(8))
    shell.belt(trim, True, 0.30, -0.436, -0.394, "light", 0.012, (0.18, 0.72), n(6))
    shell.plate(front, True, [(0.0, -0.735), (0.62, -0.735), (0.70, -0.545), (0.0, -0.545)], "carbon", 0.008, n(6))
    shell.plate(front, True, [(0.0, -0.655), (0.66, -0.655), (0.67, -0.630), (0.0, -0.630)], "paint", 0.022, n(6))
    round_lamp(front, shell, True, 0.535, -0.590, 0.040, "light", "metal", n(14), 0.03)
    splitter(front, shell, h=-0.905, out=0.07, kind="accent", steps=n(8))

    # Tail: a smoked panel with two round lamps a side.
    shell.plate(trim, False, [(0.0, -0.225), (0.86, -0.225), (0.84, 0.010), (0.0, 0.010)], "carbon", 0.004, n(7))
    for x, r in ((0.685, 0.092), (0.470, 0.092)):
        round_lamp(trim, shell, False, x, -0.108, r, "lamp", "carbon", n(22), 0.025)
        round_lamp(trim, shell, False, x, -0.108, r * 0.42, "light" if x < 0.5 else "lamp", "carbon", n(12), 0.045)
    shell.plate(trim, False, [(-0.20, -0.175), (0.20, -0.175), (0.20, -0.055), (-0.20, -0.055)], "metal", 0.012, 1, mirror=False)
    shell.belt(rear, False, 0.30, -0.560, -0.420, "accent", 0.012, (0.14, 1), n(8))
    shell.plate(rear, False, [(0.0, -0.60), (0.58, -0.60), (0.50, -0.46), (0.0, -0.46)], "carbon", 0.026, n(5))
    trim.pipe(0.52, -0.62, -2.60, 0.085, 0.30, segments=n(20))
    # The hoop: uprights grow out of the rear wings, the blade runs across between them.
    foil(rear, [(0, 0.400, -2.12, 0.30, 0.040, 6), (0.55, 0.392, -2.12, 0.30, 0.040, 6), (0.80, 0.350, -2.10, 0.30, 0.042, 5), (0.90, 0.250, -2.06, 0.32, 0.050, 3), (0.925, 0.080, -1.98, 0.38, 0.055, 0)], "paint")
    foil(rear, [(0, 0.432, -2.425, 0.022, 0.012, 0), (0.30, 0.430, -2.425, 0.022, 0.012, 0)], "lamp")

    hub = Part("wheel")
    wheel(hub, WIDTH, spokes=6, rim=0.330, neon=False, density=d, style="star")
    inside = lambda: cabin(shell, canopy, n, EYE, (0.97, 0.02), (0.045, 0.98), "twin", mirrors=MIRROR, extra=lambda part: popups(part, shell))
    return finish(d, n, body, trim, wheel_well(AXLE_FRONT, ARCH, 0.62) + wheel_well(AXLE_REAR, ARCH, 0.62), front, rear, hub, inside, "round", arch=ARCH), {
        "track": TRACK, "exhaust": [0.52, -0.62, -2.62], "driver": EYE, "bonnet": [0, 0.37, 0.86], "steering": seat(EYE)}
