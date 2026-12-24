"""DOLMEN: a slab-sided off-roader on tall tyres, with a rack, a snorkel and its spare on the back door. An original design; it copies no real car."""
import math
from carkit import (AXLE_FRONT, AXLE_REAR, Canopy, Part, Shell, arch_lip, cabin, curve, door_mirrors, finish, lerp, round_lamp, seat, spin_f, tube, wheel,
                    wheel_well, windows)

COLOURS = ("#7d8a4e", "#f08a24")
TRACK, WIDTH, ARCH = 0.965, 0.320, 0.565
EYE = [0.39, 0.700, -0.22]
MIRROR = dict(x=0.99, h=0.520, f=0.44, size=(0.17, 0.21, 0.10), square=0.8, kind="carbon")


def build(d):
    n = lambda k: max(2, round(k * d))
    flat = lambda *keys: curve(list(keys))
    shell = Shell(2.26, -2.16, {
        "sill_x": flat((-2.16, 0.94), (2.26, 0.94)),
        "sill_h": flat((-2.16, -0.50), (-1.45, -0.56), (1.55, -0.56), (2.26, -0.48)),
        "waist_x": flat((-2.16, 1.00), (2.26, 1.00)),
        "waist_h": flat((-2.16, -0.32), (0, -0.40), (2.26, -0.32)),
        "wide_x": flat((-2.16, 1.03), (0, 1.045), (2.26, 1.02)),
        "wide_h": flat((-2.16, 0.12), (2.26, 0.08)),
        "crest_x": flat((-2.16, 0.98), (0, 0.99), (2.26, 0.96)),
        "crest_h": flat((-2.16, 0.300), (0.5, 0.300), (1.8, 0.285), (2.26, 0.240)),
        "inner_x": flat((-2.16, 0.62), (2.26, 0.62)),
        "inner_h": flat((-2.16, 0.310), (0.8, 0.318), (1.8, 0.310), (2.26, 0.262)),
        "spine_h": flat((-2.16, 0.315), (0.8, 0.335), (1.8, 0.328), (2.26, 0.280)),
    }, bow=(0.06, 0.02), soft=0.07, density=d, sharp=0.65, stations=52)
    canopy = Canopy(0.80, -2.12, {
        "base_x": flat((-2.12, 0.955), (0.4, 0.960), (0.80, 0.93)),
        "base_h": flat((-2.12, 0.26), (0.80, 0.26)),
        "hip_x": flat((-2.12, 0.90), (-1.9, 0.835), (0.2, 0.835), (0.80, 0.86)),
        "hip_h": flat((-2.12, 0.29), (-2.08, 0.70), (-1.99, 0.955), (-1.7, 0.975), (0.05, 0.975), (0.30, 0.915), (0.52, 0.66), (0.80, 0.29)),
        "roof_h": flat((-2.12, 0.31), (-2.08, 0.74), (-1.99, 1.000), (-1.7, 1.025), (0.05, 1.025), (0.30, 0.965), (0.52, 0.71), (0.80, 0.33)),
    }, density=d, sharp=0.75, knots=(0.52, 0.30, 0.05, -1.24, -1.36, -1.92, -1.99, -2.08))

    body, trim, front, rear = Part("solid"), Part("trim"), Part("front"), Part("rear")
    shell.add_to(body, lambda f, v: "carbon" if v < 0.19 else "paint")
    canopy.add_to(trim, "paint")
    windows(trim, canopy, n, (0.76, 0.34), (-2.04, -2.105),
            [[(0.50, 0.15), (-0.42, 0.15), (-0.42, 0.45), (0.24, 0.45)], [(-0.54, 0.15), (-1.24, 0.15), (-1.24, 0.45), (-0.54, 0.45)], [(-1.36, 0.15), (-1.92, 0.15), (-1.92, 0.45), (-1.36, 0.45)]])
    trim.patch(canopy, [(0.10, 0.52), (-1.94, 0.52), (-1.94, 1.0), (0.10, 1.0)], "accent", 0.005, n(8), n(5))
    rack_h = 1.135
    for side in (1, -1):
        tube(trim, [(side * 0.76, rack_h - 0.09, 0.10), (side * 0.76, rack_h, 0.02), (side * 0.76, rack_h, -1.86), (side * 0.76, rack_h - 0.09, -1.92)], 0.020, "carbon", n(8))
        for f in (-0.10, -0.95, -1.80):
            trim.prism([(0.955, f - 0.035), (rack_h, f - 0.015), (rack_h, f + 0.015), (0.955, f + 0.035)], side * 0.748, side * 0.772, "carbon")
    for k in range(8):
        f = lerp(0.00, -1.82, k / 7)
        trim.prism([(rack_h - 0.014, f - 0.030), (rack_h + 0.010, f - 0.030), (rack_h + 0.010, f + 0.030), (rack_h - 0.014, f + 0.030)], -0.76, 0.76, "carbon")
    # A recovery board and a long case lashed to it.
    trim.prism([(rack_h + 0.012, -0.55), (rack_h + 0.150, -0.55), (rack_h + 0.150, -1.65), (rack_h + 0.012, -1.65)], 0.12, 0.62, "carbon")
    for f in (-0.80, -1.38):
        trim.prism([(rack_h + 0.012, f - 0.025), (rack_h + 0.156, f - 0.025), (rack_h + 0.156, f + 0.025), (rack_h + 0.012, f + 0.025)], 0.113, 0.627, "accent")
    # Light bar over the screen.
    trim.prism([(1.035, 0.14), (1.125, 0.15), (1.125, 0.24), (1.050, 0.25)], -0.62, 0.62, "carbon")
    for k in range(6):
        x = -0.51 + k * 0.204
        trim.prism([(1.058, 0.251), (1.115, 0.243), (1.115, 0.249), (1.058, 0.257)], x - 0.085, x + 0.085, "light")
    # Snorkel up the driver's side pillar.
    tube(trim, [(1.045, 0.20, 1.10), (1.075, 0.33, 0.98), (1.030, 0.42, 0.80), (0.935, 0.95, 0.36), (0.930, 1.08, 0.33)], 0.036, "carbon", n(10))
    spin_f(trim, [(-0.05, 0.030), (-0.04, 0.062), (0.05, 0.062), (0.055, 0.040), (0.02, 0.001)], (0.930, 1.12, 0.345), "carbon", n(14))
    for line in ([(0.60, 0.20), (0.60, 0.585)], [(-0.48, 0.20), (-0.48, 0.585)], [(-0.86, 0.20), (-0.98, 0.35), (-1.30, 0.50), (-1.30, 0.585)], [(0.90, 0.62), (2.16, 0.62)], [(0.90, 0.62), (0.90, 0.995)]):
        trim.seam(shell, line, 0.010)
    for f in (-0.24, -1.05):
        trim.patch(shell, [(f, 0.470), (f - 0.17, 0.470), (f - 0.17, 0.492), (f, 0.492)], "carbon", 0.024, 2, 1)
    for f in (0.45, 0.05, -0.62):  # hinges stand on the skin here
        trim.patch(shell, [(f + 0.09, 0.300), (f + 0.06, 0.300), (f + 0.06, 0.335), (f + 0.09, 0.335)], "carbon", 0.016, 1, 1)
    trim.patch(shell, [(0.92, 0.215), (-0.80, 0.215), (-0.80, 0.290), (0.92, 0.290)], "carbon", 0.020, n(8), 1)
    trim.patch(shell, [(2.06, 0.70), (1.00, 0.70), (1.00, 0.82), (2.06, 0.82)], "carbon", 0.005, n(6), 1)
    for side in (1, -1):
        # Bolt-on flares, square-shouldered; a step under the doors.
        for axle in (AXLE_FRONT, AXLE_REAR):
            rows = []
            for i in range(n(16) + 1):
                a = math.radians(lerp(-96, 96, i / n(16)))
                q = lambda c: math.copysign(abs(c) ** 0.80, c)
                at = lambda r, x: (side * x, -0.56 + r * q(math.cos(a)), axle + r * q(math.sin(a)))
                rows.append([at(ARCH - 0.004, 0.96), at(ARCH - 0.004, 1.155), at(ARCH + 0.045, 1.155), at(ARCH + 0.095, 1.02)])
            trim.grid(rows, "carbon")
            for row in (rows[0], rows[-1]):
                trim.poly(row, "carbon")
        tube(trim, [(side * 0.90, -0.56, 0.80), (side * 1.12, -0.68, 0.70), (side * 1.12, -0.68, -0.60), (side * 0.90, -0.56, -0.70)], 0.032, "metal", n(8))
    # What hangs underneath, since the body rides high enough to see it: rails, axles, diffs.
    for side in (1, -1):
        trim.prism([(-0.48, 2.05), (-0.64, 1.95), (-0.64, -1.95), (-0.48, -2.05)], side * 0.36, side * 0.46, "carbon")
    for f in (AXLE_FRONT, AXLE_REAR):
        tube(trim, [(-0.86, -0.56, f), (0.86, -0.56, f)], 0.050, "carbon", n(8))
        spin_f(trim, [(-0.16, 0.05), (-0.09, 0.13), (0.09, 0.13), (0.15, 0.06)], (0.18, -0.57, f), "metal", n(14))
    door_mirrors(trim, n=n, **MIRROR)

    # Face: a black slab with round lamps at its ends and three heavy bars between them.
    shell.plate(trim, True, [(0.0, -0.160), (0.92, -0.160), (0.92, 0.175), (0.0, 0.175)], "carbon", 0.010, n(6))
    round_lamp(trim, shell, True, 0.735, 0.010, 0.118, "light", "metal", n(22), 0.040)
    shell.belt(trim, True, 0.20, -0.105, -0.055, "light", 0.018, (0.585, 0.69), n(4))
    for k in range(3):
        h = -0.105 + k * 0.088
        shell.plate(trim, True, [(0.0, h), (0.565, h), (0.565, h + 0.050), (0.0, h + 0.050)], "metal", 0.024, n(4))
    # Winch bumper and a hoop of a bull bar, which a crash takes off together.
    shell.belt(front, True, 0.16, -0.440, -0.235, "carbon", 0.130, (0.0, 1), n(6))
    front.prism([(-0.440, 2.36), (-0.560, 2.22), (-0.560, 2.18), (-0.440, 2.18)], -0.62, 0.62, "metal")
    tube(front, [(-0.60, -0.30, 2.40), (-0.55, 0.02, 2.44), (-0.44, 0.115, 2.44), (0.44, 0.115, 2.44), (0.55, 0.02, 2.44), (0.60, -0.30, 2.40)], 0.030, "metal", n(10), up=(0, 0, 1))
    front.lathe([(-0.17, 0.0), (-0.17, 0.062), (0.17, 0.062), (0.17, 0.0)], (0, -0.330, 2.42), "metal", n(14))
    for side in (1, -1):
        spin_f(front, [(-0.03, 0.060), (0.03, 0.060), (0.034, 0.052)], (side * 0.40, -0.185, 2.42), "carbon", n(16))
        spin_f(front, [(0.030, 0.054), (0.044, 0.030), (0.046, 0.001)], (side * 0.40, -0.185, 2.42), "light", n(16))
        front.prism([(-0.40, 2.38), (-0.30, 2.38), (-0.30, 2.47), (-0.40, 2.47)], side * 0.54, side * 0.60, "accent")

    # Tail: small stacked lamps low in the corners, the spare in the middle.
    shell.plate(trim, False, [(0.76, -0.170), (0.94, -0.170), (0.94, 0.160), (0.76, 0.160)], "carbon", 0.010, 2)
    for low, high, kind in ((-0.155, -0.060, "lamp"), (-0.045, 0.020, "light"), (0.035, 0.145, "lamp")):
        shell.plate(trim, False, [(0.775, low), (0.925, low), (0.925, high), (0.775, high)], kind, 0.026, 2)
    shell.belt(rear, False, 0.16, -0.440, -0.265, "carbon", 0.110, (0.0, 1), n(6))
    spare = (0.10, 0.215, -2.30)
    spin_f(rear, [(0.17, 0.05), (0.14, 0.27), (0.11, 0.385), (0.04, 0.410), (-0.05, 0.410), (-0.11, 0.385), (-0.13, 0.27)], spare, "rubber", n(30))
    spin_f(rear, [(-0.128, 0.275), (-0.128, 0.250), (-0.070, 0.225), (-0.075, 0.08), (-0.110, 0.06), (-0.110, 0.001)], spare, "metal", n(26))
    for k in range(6):
        a = 2 * math.pi * k / 6
        rear.poly([(spare[0] + 0.155 * math.cos(a) + 0.032 * math.cos(b), spare[1] + 0.155 * math.sin(a) + 0.032 * math.sin(b), spare[2] - 0.0765) for b in (2 * math.pi * j / 8 for j in range(8))], "carbon")
    # Ladder on the other side of the door, jerrycan colours on the tow hooks.
    for x in (-0.66, -0.44):
        tube(trim, [(x, -0.16, -2.20), (x, 0.40, -2.22), (x, 0.92, -2.10), (x, rack_h - 0.02, -1.98)], 0.014, "metal", n(6))
    for h, f in ((-0.02, -2.21), (0.20, -2.215), (0.42, -2.22), (0.66, -2.16), (0.88, -2.11)):
        tube(trim, [(-0.66, h, f), (-0.44, h, f)], 0.012, "metal", n(6))
    for side in (1, -1):
        rear.prism([(-0.40, -2.27), (-0.31, -2.27), (-0.31, -2.35), (-0.40, -2.35)], side * 0.56, side * 0.62, "accent")
    trim.pipe(-0.70, -0.520, -2.30, 0.045, 0.40, "metal", segments=n(14))

    hub = Part("wheel")
    wheel(hub, WIDTH, spokes=8, rim=0.255, neon=False, density=d, style="steel", tyre="knob")

    def lid(part):
        part.patch(shell, [(2.06, 0.70), (1.00, 0.70), (1.00, 0.82), (2.06, 0.82)], "carbon", 0.005, 6, 1)
        tube(part, [(1.045, 0.20, 1.10), (1.075, 0.33, 0.98), (1.030, 0.42, 0.80), (0.935, 0.95, 0.36), (0.930, 1.08, 0.33)], 0.036, "carbon", 10)
        tube(part, [(-0.55, 0.02, 2.44), (-0.44, 0.115, 2.44), (0.44, 0.115, 2.44), (0.55, 0.02, 2.44)], 0.030, "metal", 10, up=(0, 0, 1))
    inside = lambda: cabin(shell, canopy, n, EYE, (0.76, 0.34), (0.32, 0.76), "slab", mirrors=MIRROR, pillar=0.034, extra=lid)
    return finish(d, n, body, trim, wheel_well(AXLE_FRONT, ARCH, 0.62, square=0.80) + wheel_well(AXLE_REAR, ARCH, 0.62, square=0.80), front, rear, hub, inside, "wide", arch=ARCH), {
        "track": TRACK, "exhaust": [-0.70, -0.520, -2.32], "driver": EYE, "bonnet": [0, 0.68, 0.72], "steering": seat(EYE)}
