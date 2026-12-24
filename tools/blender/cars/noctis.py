"""NOCTIS: a low, wide mid-engined night racer with the driver sat on the centreline. An original design; it copies no real car."""
import math
from carkit import (AXLE_FRONT, AXLE_REAR, Canopy, Part, Shell, arch_lip, curve, foil, join, lerp, tube, wheel, wheel_well)

TRACK = 0.985
ARCH = 0.525


def mirrors(part, n):
    """Slim camera pods on stalks. Seen from outside and from the seat, so both parts get them."""
    for side in (1, -1):
        stalk, pod = [], []
        for i in range(n(8) + 1):
            t = i / n(8)
            swell = math.sin(math.pi * lerp(0.08, 0.92, t)) ** 0.5
            pod.append([(side * lerp(0.98, 1.16, t), 0.115 + 0.040 * swell * math.sin(a), 0.60 - 0.05 * t + 0.085 * swell * math.cos(a))
                        for a in (2 * math.pi * k / n(12) for k in range(n(12)))])
        part.grid(pod, "paint", wrap=True)
        part.poly(pod[0], "carbon")
        part.poly(pod[-1], "carbon")
        for t in (0, 1):
            stalk.append([(side * lerp(0.76, 1.02, t), lerp(0.00, 0.10, t) + dh, lerp(0.56, 0.60, t) + df)
                          for dh, df in ((0.010, 0.0), (0, 0.035), (-0.010, 0.0), (0, -0.035))])
        part.grid(stalk, "carbon", wrap=True)


def cockpit(shell, canopy, n):
    """What the driver sees. The outer body is not drawn in that view, so this has to be complete."""
    part = Part("cockpit")
    # Bonnet and fender tops, straight off the body surface.
    for side in (1, -1):
        fs, vs = [lerp(0.62, 2.40, i / 24) for i in range(25)], [lerp(0.46, 1, j / 12) for j in range(13)]
        part.grid([[(side * p[0], p[1], p[2]) for p in (shell(f, v) for v in vs)] for f in fs], "paint")
    part.patch(shell, [(1.62, 0.71), (1.18, 0.69), (1.10, 0.84), (1.50, 0.86)], "carbon", 0.004, 6, 4)
    for k in range(3):
        f = 1.24 + k * 0.12
        part.patch(shell, [(f, 0.70), (f + 0.035, 0.70), (f, 0.85), (f - 0.035, 0.85)], "paint", 0.016, 1, 4)
    part.seam(shell, [(1.02, 0.63), (2.05, 0.66), (2.22, 0.82), (2.24, 0.995)])
    mirrors(part, n)
    # Screen frame: slim pillars, header and roof lining, window rail.
    inside = lambda f, v, by=0.015: (lambda p: (p[0] - by, p[1] - by, p[2]))(canopy(f, v))
    for side in (1, -1):
        place = lambda f, v: (lambda p: (side * p[0], p[1], p[2]))(inside(f, v))
        tube(part, [place(lerp(1.15, 0.10, i / 12), lerp(0.57, 0.52, i / 12)) for i in range(13)], 0.021, "carbon")
        tube(part, [place(lerp(1.10, -0.60, i / 12), 0.10) for i in range(13)], 0.024, "carbon")
        tube(part, [place(-0.32, lerp(0.10, 0.52, i / 6)) for i in range(7)], 0.030, "carbon")
        # Door card from the rail down past the seat.
        rail = [place(lerp(1.10, -0.60, i / 10), 0.10) for i in range(11)]
        part.grid([rail, [(x * 0.97, h - 0.10, f) for x, h, f in rail], [(x * 0.90, -0.62, f) for x, h, f in rail]], "carbon")
        part.grid([[(x * 0.962, h - at, f) for x, h, f in rail[1:9]] for at in (0.125, 0.131)], "neon")
        part.grid([[(side * p[0], p[1] - 0.02, p[2]) for p in (canopy(f, lerp(0.50, 1, j / 8)) for j in range(9))] for f in (0.09, 0.02, -0.15, -0.35, -0.60)], "carbon")
    # Dash: a shelf that rolls over towards the driver, with a hooded display in the middle.
    across = [lerp(-0.80, 0.80, i / 20) for i in range(21)]
    shelf = [(-0.035, 1.12), (-0.012, 0.98), (0.000, 0.86), (-0.012, 0.78), (-0.045, 0.735), (-0.12, 0.72), (-0.30, 0.74), (-0.60, 0.80)]
    part.grid([[(x, h - 0.05 * (x / 0.8) ** 2, f - 0.10 * (x / 0.8) ** 2) for x in across] for h, f in shelf], "carbon")
    part.grid([[(x, h - 0.05 * (x / 0.8) ** 2, f - 0.10 * (x / 0.8) ** 2) for x in across] for h, f in ((-0.066, 0.726), (-0.072, 0.724))], "neon")
    hood = [[(x, 0.030 - 0.9 * abs(x) ** 2.4 + dh, f) for x in (lerp(-0.19, 0.19, i / 12) for i in range(13))] for dh, f in ((-0.05, 0.90), (0.0, 0.82), (0.0, 0.68), (-0.012, 0.68), (-0.012, 0.80))]
    part.grid(hood, "carbon")
    part.prism([(-0.085, 0.715), (0.012, 0.745), (0.012, 0.752), (-0.085, 0.722)], -0.165, 0.165, "glass")
    # Lit segments on the display, like a rev strip over two readouts.
    for k in range(12):
        x = -0.138 + k * 0.025
        part.grid([[(x, h, f), (x + 0.017, h, f)] for h, f in ((-0.012, 0.7365), (0.000, 0.7402))], "neon" if k < 9 else "lamp")
    for x0, x1 in ((-0.135, -0.045), (0.045, 0.135)):
        for k in range(3):
            h = -0.035 - k * 0.014
            part.grid([[(x, h + dh, 0.7295 - k * 0.0043 + dh * 0.31) for x in (x0, lerp(x0, x1, 0.95 - 0.25 * k))] for dh in (0, 0.005)], "light")
    return part.build()


def steering():
    """A flat-bottomed wheel, centred on its hub, facing back along -f. The game tilts and turns it."""
    part = Part("steering")
    rim = []
    for i in range(41):
        a = 2 * math.pi * i / 40
        x, h = 0.168 * math.sin(a), 0.150 * math.cos(a)
        rim.append((x, max(h, -0.108), 0))
    tube(part, rim, 0.0145, "rubber", 10, up=(0, 0, 1))
    for side in (1, -1):
        part.prism([(-0.020, -0.004), (0.022, -0.004), (0.022, 0.012), (-0.020, 0.012)], side * 0.03, side * 0.160, "metal")
        part.prism([(-0.022, 0.026), (0.052, 0.026), (0.060, 0.034), (-0.022, 0.034)], side * 0.070, side * 0.135, "carbon")
        part.prism([(0.002, -0.009), (0.008, -0.009), (0.008, -0.003), (0.002, -0.003)], side * 0.075, side * 0.125, "neon")
    part.prism([(-0.052, -0.014), (0.040, -0.014), (0.046, 0.016), (-0.058, 0.016)], -0.058, 0.058, "carbon")
    part.prism([(-0.110, -0.004), (-0.050, -0.004), (-0.050, 0.010), (-0.110, 0.010)], -0.016, 0.016, "metal")
    return part.build()


def build(d):
    shell = Shell(2.46, -2.40, {
        "sill_x": curve([(-2.4, 0.86), (-1.9, 1.02), (-1.45, 1.10), (-0.6, 0.98), (0.7, 0.97), (1.55, 1.06), (2.1, 0.98), (2.46, 0.86)]),
        "sill_h": curve([(-2.4, -0.60), (-2.0, -0.74), (-1.5, -0.86), (1.6, -0.88), (2.46, -0.84)]),
        "waist_x": curve([(-2.4, 0.98), (-1.45, 1.14), (-0.7, 0.99), (0.1, 0.96), (0.8, 0.99), (1.55, 1.12), (2.1, 1.05), (2.46, 0.93)]),
        "waist_h": curve([(-2.4, -0.42), (-1.45, -0.56), (0, -0.62), (1.55, -0.60), (2.46, -0.70)]),
        "wide_x": curve([(-2.4, 1.05), (-2.0, 1.14), (-1.45, 1.19), (-0.7, 1.10), (0.1, 1.04), (0.8, 1.06), (1.55, 1.155), (2.1, 1.07), (2.46, 0.93)]),
        "wide_h": curve([(-2.4, -0.18), (-1.45, -0.13), (-0.4, -0.27), (0.5, -0.30), (1.55, -0.24), (2.1, -0.38), (2.46, -0.53)]),
        "crest_x": curve([(-2.4, 0.97), (-1.45, 1.01), (-0.5, 0.95), (0.4, 0.93), (1.55, 0.97), (2.1, 0.88), (2.46, 0.80)]),
        "crest_h": curve([(-2.4, 0.09), (-2.0, 0.15), (-1.45, 0.165), (-0.7, 0.07), (0.2, -0.02), (0.9, -0.01), (1.45, 0.045), (1.85, -0.03), (2.2, -0.22), (2.46, -0.41)]),
        "inner_x": curve([(-2.4, 0.56), (-1.45, 0.62), (0.5, 0.60), (1.55, 0.58), (2.46, 0.46)]),
        "inner_h": curve([(-2.4, 0.115), (-1.9, 0.13), (-1.2, 0.09), (0, 0.02), (0.9, 0.00), (1.45, -0.022), (1.9, -0.125), (2.2, -0.255), (2.46, -0.385)]),
        "spine_h": curve([(-2.4, 0.13), (-1.9, 0.155), (-1.2, 0.12), (0, 0.06), (0.9, 0.035), (1.45, -0.035), (1.9, -0.13), (2.2, -0.235), (2.46, -0.365)]),
    }, density=d)
    canopy = Canopy(1.18, -1.98, {
        "base_x": curve([(-1.98, 0.50), (-1.4, 0.66), (-0.7, 0.81), (0, 0.84), (0.6, 0.79), (1.18, 0.66)]),
        "base_h": curve([(-1.98, 0.09), (-1.2, 0.06), (0, -0.04), (1.18, -0.05)]),
        "hip_x": curve([(-1.98, 0.40), (-1.2, 0.50), (-0.5, 0.60), (0, 0.61), (0.5, 0.62), (1.18, 0.60)]),
        "hip_h": curve([(-1.98, 0.135), (-1.3, 0.25), (-0.8, 0.345), (-0.35, 0.385), (0.05, 0.345), (0.5, 0.215), (0.9, 0.075), (1.18, -0.03)]),
        "roof_h": curve([(-1.98, 0.165), (-1.3, 0.305), (-0.8, 0.405), (-0.35, 0.445), (0.05, 0.415), (0.5, 0.28), (0.9, 0.115), (1.18, 0.005)]),
    }, density=d)

    # --- body -------------------------------------------------------------------------------
    solid = Part("solid")
    shell.add_to(solid, lambda f, v: "carbon" if v < 0.13 or (f < -1.9 and v < 0.24) else "paint")
    wells = wheel_well(AXLE_FRONT, ARCH, 0.74) + wheel_well(AXLE_REAR, ARCH, 0.60)
    trim = Part("trim")
    canopy.add_to(trim, "paint")
    n = lambda k: max(2, round(k * d))

    # Glass. Corners are (f, v): v 0.5 is the shoulder of the roof, so slanting f along v rakes the pillars.
    trim.patch(canopy, [(1.13, 0.56), (0.12, 0.53), (0.06, 1.0), (1.13, 1.0)], "glass", 0.006, n(14), n(6))
    trim.patch(canopy, [(0.72, 0.16), (-0.28, 0.16), (-0.34, 0.44), (0.20, 0.44)], "glass", 0.006, n(12), n(4))
    trim.patch(canopy, [(-0.36, 0.16), (-0.92, 0.18), (-0.70, 0.43), (-0.42, 0.44)], "glass", 0.006, n(8), n(4))
    trim.patch(canopy, [(-0.66, 0.58), (-1.84, 0.62), (-1.84, 1.0), (-0.62, 1.0)], "glass", 0.006, n(14), n(6))
    # Black roof panel between the screens, with a bright spine down the car.
    trim.patch(canopy, [(0.05, 0.56), (-0.60, 0.60), (-0.56, 1.0), (0.0, 1.0)], "carbon", 0.005, n(8), n(5))
    # Louvres over the engine: the view the chase camera has all race.
    for k in range(5):
        f = -0.80 - k * 0.21
        w = lerp(0.30, 0.22, k / 4)
        roof = canopy(f, 1.0)[1]
        foil(trim, [(0, roof + 0.035, f + 0.07, 0.17, 0.014, 7), (w, canopy(f, 0.8)[1] + 0.035, f + 0.06, 0.17, 0.014, 7),
                    (w + 0.10, canopy(f, 0.66)[1] + 0.012, f + 0.04, 0.15, 0.012, 5)], "carbon")

    # Shut lines.
    trim.seam(shell, [(0.86, 0.14), (0.80, 0.40), (0.62, 0.585)])
    trim.seam(shell, [(-0.40, 0.14), (-0.46, 0.40), (-0.36, 0.585)])
    trim.seam(shell, [(1.02, 0.63), (2.05, 0.66), (2.22, 0.82), (2.24, 0.995)])
    trim.seam(shell, [(-2.02, 0.63), (-1.96, 0.80), (-1.96, 0.995)])
    # Side intake ahead of the rear wheel, framed by the light line that runs in from the door.
    trim.patch(shell, [(-0.50, 0.22), (-0.86, 0.22), (-0.80, 0.47), (-0.56, 0.43)], "carbon", 0.004, n(6), n(5))
    for k in range(3):
        v = 0.26 + k * 0.065
        trim.patch(shell, [(-0.52, v), (-0.84, v), (-0.84, v + 0.018), (-0.52, v + 0.018)], "metal", 0.016, n(5), 1)
    trim.patch(shell, [(0.76, 0.485), (-0.92, 0.500), (-0.92, 0.512), (0.76, 0.491)], "neon", 0.006, n(20), 1)
    # Bonnet outlets and fender vents over the front wheels.
    trim.patch(shell, [(1.62, 0.71), (1.18, 0.69), (1.10, 0.84), (1.50, 0.86)], "carbon", 0.004, n(6), n(4))
    for k in range(3):
        f = 1.24 + k * 0.12
        trim.patch(shell, [(f, 0.70), (f + 0.035, 0.70), (f, 0.85), (f - 0.035, 0.85)], "paint", 0.016, 1, n(4))
    for k in range(4):
        f = 1.32 + k * 0.13
        trim.patch(shell, [(f, 0.615), (f + 0.05, 0.615), (f + 0.02, 0.655), (f - 0.03, 0.655)], "carbon", 0.004, 1, 2)
    arch_lip(trim, shell, AXLE_FRONT, ARCH, steps=n(26))
    arch_lip(trim, shell, AXLE_REAR, ARCH, width=0.065, steps=n(26))

    # Nose: a dark mouth, a blade of light over it that sweeps back along the fender, slim fog bars.
    b = n(8)
    shell.belt(trim, True, 0.06, lambda t: lerp(-0.72, -0.76, t), lambda t: lerp(-0.60, -0.57, t), "carbon", 0.004, (0.12, 1), b)
    for k in range(3):
        shell.belt(trim, True, 0.06, -0.725 + k * 0.045, -0.712 + k * 0.045, "metal", 0.014, (0.40, 1), b)
    shell.belt(trim, True, 0.40, lambda t: lerp(-0.42, -0.500, min(1, t * 1.7)), lambda t: lerp(-0.375, -0.462, min(1, t * 1.7)), "carbon", 0.003, (0.05, 0.86), b)
    shell.belt(trim, True, 0.40, lambda t: lerp(-0.405, -0.488, min(1, t * 1.7)), lambda t: lerp(-0.388, -0.470, min(1, t * 1.7)), "light", 0.010, (0.08, 0.84), b)
    for k in range(3):
        shell.belt(trim, True, 0.06, -0.575, -0.525, "light", 0.012, (0.40 + k * 0.085, 0.455 + k * 0.085), max(2, b // 3))

    # Tail: full-width light bar in a dark band, mesh panel, diffuser with fins, twin centre pipes.
    shell.belt(trim, False, 0.30, lambda t: lerp(-0.10, -0.135, t), lambda t: lerp(0.035, 0.055, t), "carbon", 0.004, (0.04, 1), b)
    shell.belt(trim, False, 0.30, lambda t: lerp(-0.035, -0.015, t), lambda t: lerp(-0.005, 0.017, t), "lamp", 0.012, (0.06, 1), b)
    shell.belt(trim, False, 0.30, lambda t: -0.092, lambda t: -0.066, "lamp", 0.012, (0.42, 0.74), b)
    shell.belt(trim, False, 0.06, -0.40, -0.20, "carbon", 0.003, (0.42, 1), b)
    for k in range(4):
        shell.belt(trim, False, 0.06, -0.385 + k * 0.047, -0.374 + k * 0.047, "metal", 0.012, (0.46, 1), b)
    for side in (1, -1):
        trim.pipe(side * 0.155, -0.47, -2.50, 0.085, 0.24, segments=n(20))
    for x in (-0.66, -0.44, -0.22, 0.22, 0.44, 0.66):
        trim.prism([(-0.60, -2.43), (-0.70, -2.42), (-0.86, -1.80), (-0.76, -1.80)], x - 0.009, x + 0.009, "carbon")
    trim.grid([[(x, h, f) for x in (-0.80, -0.4, 0, 0.4, 0.80)] for h, f in ((-0.86, -1.72), (-0.76, -2.12), (-0.61, -2.43), (-0.585, -2.43), (-0.60, -2.36))], "carbon")

    # Skirts with a light line under them, and slim camera mirrors.
    for side in (1, -1):
        skirt = [[(side * (shell(f, 0.04)[0] + out), h, f) for out, h in ((-0.04, -0.84), (0.075, -0.875), (0.085, -0.862), (0.0, -0.80))]
                 for f in (lerp(1.00, -0.90, i / n(12)) for i in range(n(12) + 1))]
        trim.grid(skirt, "carbon", wrap=True)
        trim.poly(skirt[0], "carbon")
        trim.poly(skirt[-1][::-1], "carbon")
        trim.grid([[(side * (shell(f, 0.04)[0] + 0.060), h, f) for h in (-0.8845, -0.878)] for f in (0.9, 0.3, -0.3, -0.8)], "neon")
    mirrors(trim, n)

    body = join("body", [solid.build(cutters=wells), trim.build()])

    # --- pieces that crash damage takes off ---------------------------------------------------
    front = Part("front")
    for lift, inset, kind in ((-0.905, 0.0, "carbon"),):
        edge = shell.ring(True, 0.62, -0.80, n(8))
        rows = [[(x * grow, lift + dh, f + push * (1 - (x / 1.25) ** 2)) for x, f in edge] for grow, push, dh in
                ((0.80, -0.20, 0.022), (1.03, 0.085, 0.022), (1.045, 0.100, 0.010), (1.03, 0.085, 0.0), (0.80, -0.20, 0.0))]
        for side in (1, -1):
            front.grid([[(side * x, h, f) for x, h, f in row] for row in rows], kind)
    for side in (1, -1):
        front.prism([(-0.90, 2.02), (-0.70, 1.98), (-0.74, 2.16), (-0.90, 2.30)], side * 1.045, side * 1.062, "carbon")
        for h, reach in ((-0.60, 0.13), (-0.70, 0.16)):
            root = shell.flank_x(2.14, h)
            front.grid([[(side * (root - 0.03), h + 0.05, 2.02), (side * (root + reach), h + 0.075, 2.00)],
                        [(side * (root - 0.05), h, 2.28), (side * (root + reach * 0.35), h, 2.22)]], "carbon")
    shell.belt(front, True, 0.05, -0.788, -0.774, "neon", 0.012, (0.30, 1), b)

    rear = Part("rear")
    wing_h, wing_f = 0.43, -2.02
    foil(rear, [(0, wing_h, wing_f, 0.36, 0.036, 7), (0.5, wing_h, wing_f - 0.005, 0.36, 0.036, 7),
                (0.92, wing_h - 0.02, wing_f - 0.03, 0.34, 0.032, 5), (1.08, wing_h - 0.045, wing_f - 0.05, 0.32, 0.028, 4)], "carbon")
    foil(rear, [(0, wing_h + 0.066, wing_f - 0.335, 0.10, 0.012, 24), (1.06, wing_h + 0.035, wing_f - 0.345, 0.10, 0.012, 22)], "paint")
    foil(rear, [(0, wing_h + 0.034, wing_f - 0.352, 0.022, 0.009, 0), (0.62, wing_h + 0.032, wing_f - 0.354, 0.022, 0.009, 0)], "lamp")
    for side in (1, -1):
        rear.prism([(wing_h + 0.10, wing_f - 0.46), (wing_h + 0.05, wing_f + 0.02), (wing_h - 0.10, wing_f + 0.02), (wing_h - 0.16, wing_f - 0.30), (wing_h - 0.02, wing_f - 0.47)],
                   side * 1.075, side * 1.092, "paint")
        # Swan necks: rise from the deck and hook over the wing's leading edge.
        neck = [[(side * (0.46 + dx), h, f + df) for dx, df in ((-0.011, -w), (0.011, -w), (0.011, w), (-0.011, w))]
                for h, f, w in ((0.09, -1.80, 0.10), (0.24, -1.88, 0.062), (0.40, -1.955, 0.045), (0.495, -2.02, 0.042), (0.515, -2.09, 0.036), (0.475, -2.15, 0.03))]
        rear.grid(neck, "carbon", wrap=True)

    hub = Part("wheel")
    wheel(hub, 0.335, density=d)
    parts = [body, front.build(), rear.build(), hub.build()]
    if d >= 1:
        parts += [cockpit(shell, canopy, n), steering()]
    return parts, {"track": TRACK, "exhaust": [0, -0.47, -2.52], "driver": [0, 0.275, 0.02], "bonnet": [0, 0.34, 0.95],
                   "steering": [0, -0.060, 0.50, 22]}
