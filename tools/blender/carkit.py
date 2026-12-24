"""Shared modelling kit for the game's cars. Each car is one file in tools/blender/cars/.

Everything is authored in the game's own chassis space, metres:
    x  across the car; +x is the car's left, which is screen left from behind
    h  up; the road is at about -1.02 and the axles at -0.56
    f  forward; the axles are at +1.55 and -1.45
Blender is Z-up, and its glTF exporter turns (x, y, z) into (x, z, -y), so `P` stores (x, -f, h).

A car is made of smooth parametric surfaces, never of boxes:
    Shell    the lower body, lofted from cross-sections whose measurements are curves along f
    Canopy   the glasshouse, lofted the same way
    patch()  a panel that lies on one of those surfaces: windows, vents, shut lines, lamps
    belt()   a strip that wraps round the nose or tail at a given height: light bars, grilles
    lathe()  tyres, rims, pipes
Surfaces carry a material *kind* (paint, glass, lamp ...); the game paints each kind itself.
"""
import functools
import math
import bpy
import bmesh

# What the physics expects; see src/vehicle/VehicleConfig.ts.
WHEEL_RADIUS, AXLE_H, AXLE_FRONT, AXLE_REAR = 0.46, -0.56, 1.55, -1.45

# Preview colours for the .blend. The game looks materials up by name and ignores these.
KINDS = {
    "paint": (0.10, 0.02, 0.16, 0.25, 0.3), "accent": (0.0, 0.75, 0.8, 0.3, 0.2), "carbon": (0.02, 0.022, 0.028, 0.6, 0.1),
    "rubber": (0.015, 0.015, 0.017, 0.95, 0.0), "metal": (0.32, 0.34, 0.38, 0.3, 1.0), "chrome": (0.8, 0.82, 0.86, 0.08, 1.0),
    "glass": (0.01, 0.015, 0.025, 0.04, 0.6), "lamp": (1.0, 0.03, 0.08, 0.3, 0.0), "light": (0.85, 0.95, 1.0, 0.2, 0.0),
    "neon": (0.0, 0.95, 1.0, 0.4, 0.0),
}
KIND_LIST = list(KINDS)


def P(x, h, f):
    return (x, -f, h)


def curve(keys):
    """Smooth curve through (position, value) keys; clamps outside them."""
    keys = sorted(keys)
    xs, ys = [k[0] for k in keys], [k[1] for k in keys]
    n = len(keys)
    slope = [(ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]) for i in range(n - 1)]
    # Monotone tangents, so a curve never overshoots a measurement it was given.
    tangent = [slope[0]] + [0 if slope[i - 1] * slope[i] <= 0 else 2 * slope[i - 1] * slope[i] / (slope[i - 1] + slope[i])
                            for i in range(1, n - 1)] + [slope[-1]]

    def at(x):
        if x <= xs[0]:
            return ys[0]
        if x >= xs[-1]:
            return ys[-1]
        i = max(k for k in range(n - 1) if xs[k] <= x)
        w = xs[i + 1] - xs[i]
        t = (x - xs[i]) / w
        return ((2 * t**3 - 3 * t**2 + 1) * ys[i] + (t**3 - 2 * t**2 + t) * w * tangent[i]
                + (-2 * t**3 + 3 * t**2) * ys[i + 1] + (t**3 - t**2) * w * tangent[i + 1])
    return at


def spline(points, t):
    """Catmull-Rom through 2D points, t in 0..1."""
    n = len(points) - 1
    s = min(max(t, 0.0), 1.0) * n
    i = min(int(s), n - 1)
    t = s - i
    a, b, c, d = points[max(i - 1, 0)], points[i], points[i + 1], points[min(i + 2, n)]
    return tuple(0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t
                        + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t**3) for k in range(2))


def lerp(a, b, t):
    return a + (b - a) * t


class Part:
    """Collects geometry for one glTF node: body, front, rear or wheel."""

    def __init__(self, name):
        self.name, self.verts, self.faces, self.kinds = name, [], [], []

    def grid(self, rows, kind, wrap=False):
        """Quads between equally long rows of points. `kind` is a name or a function of (row, column)."""
        base, width = len(self.verts), len(rows[0])
        for row in rows:
            self.verts.extend(P(*p) for p in row)
        for i in range(len(rows) - 1):
            for j in range(width if wrap else width - 1):
                k = (j + 1) % width
                self.faces.append((base + i * width + j, base + i * width + k, base + (i + 1) * width + k, base + (i + 1) * width + j))
                self.kinds.append(kind(i, j) if callable(kind) else kind)

    def poly(self, points, kind):
        base = len(self.verts)
        self.verts.extend(P(*p) for p in points)
        self.faces.append(tuple(range(base, base + len(points))))
        self.kinds.append(kind)

    def prism(self, outline, x0, x1, kind):
        """A plate: an (h, f) outline extruded from x0 to x1."""
        a, b = [(x0, h, f) for h, f in outline], [(x1, h, f) for h, f in outline]
        self.poly(a, kind)
        self.poly(b[::-1], kind)
        self.grid([a, b], kind, wrap=True)

    def lathe(self, profile, centre, kind, segments=32):
        """Spins (x offset, radius) points round an axle through `centre`."""
        cx, ch, cf = centre
        rows = [[(cx + dx, ch + r * math.cos(a), cf + r * math.sin(a))
                 for a in (2 * math.pi * k / segments for k in range(segments))] for dx, r in profile]
        self.grid(rows, kind, wrap=True)

    def pipe(self, x, h, f, radius, length, kind="chrome", segments=20):
        """A tailpipe opening backwards: outer skin, rolled lip, dark bore."""
        def ring(r, at):
            return [(x + r * math.cos(a), h + r * math.sin(a), at) for a in (2 * math.pi * k / segments for k in range(segments))]
        self.grid([ring(radius, f + length), ring(radius, f + 0.01), ring(radius * 0.97, f), ring(radius * 0.86, f), ring(radius * 0.84, f + 0.012)], kind, wrap=True)
        self.grid([ring(radius * 0.84, f + 0.012), ring(radius * 0.78, f + length * 0.8)], "carbon", wrap=True)
        self.poly(ring(radius * 0.78, f + length * 0.8), "carbon")

    def patch(self, surface, corners, kind, offset=0.005, nu=10, nv=5, mirror=True):
        """
        A thin panel lying on `surface(u, v)`. `corners` are four (u, v) pairs in order round the
        panel, so its edges can be slanted; `offset` is how proud of the surface it stands.
        """
        a, b, c, d = corners
        for side in ((1, -1) if mirror else (1,)):
            top, low = [], []
            for i in range(nu + 1):
                rows = ([], [])
                for j in range(nv + 1):
                    s, t = i / nu, j / nv
                    u = lerp(lerp(a[0], b[0], s), lerp(d[0], c[0], s), t)
                    v = lerp(lerp(a[1], b[1], s), lerp(d[1], c[1], s), t)
                    x, h, f = surface(u, v)
                    n = normal(surface, u, v)
                    rows[0].append((side * (x + n[0] * offset), h + n[1] * offset, f + n[2] * offset))
                    rows[1].append((side * (x - n[0] * 0.004), h - n[1] * 0.004, f - n[2] * 0.004))
                top.append(rows[0])
                low.append(rows[1])
            self.grid(top, kind)
            edge = lambda g: g[0] + [r[-1] for r in g[1:]] + g[-1][-2::-1] + [r[0] for r in g[-2:0:-1]]
            self.grid([edge(top), edge(low)], kind, wrap=True)

    def seam(self, surface, points, width=0.007, kind="carbon", steps=14):
        """A shut line: a hair-thin dark strip along a (u, v) polyline."""
        for (a, b) in zip(points, points[1:]):
            du, dv = b[0] - a[0], b[1] - a[1]
            pa, pb = surface(*a), surface(*b)
            length = math.dist(pa, pb) or 1
            # Sideways step in (u, v) that comes to `width` on the surface.
            su, sv = -dv, du
            q = surface(a[0] + su * 0.01, a[1] + sv * 0.01)
            scale = width / (math.dist(pa, q) / 0.01 or 1)
            su, sv = su * scale / 2, sv * scale / 2
            self.patch(surface, [(a[0] - su, a[1] - sv), (b[0] - su, b[1] - sv), (b[0] + su, b[1] + sv), (a[0] + su, a[1] + sv)],
                       kind, 0.0025, max(2, int(steps * min(1, length))), 1)

    def build(self, smooth_deg=32, cutters=None):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.verts, [], self.faces)
        for kind in KIND_LIST:
            mesh.materials.append(material(kind))
        for polygon, kind in zip(mesh.polygons, self.kinds):
            polygon.material_index = KIND_LIST.index(kind)
        tidy(mesh)
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        for cutter in cutters or []:
            cut = cutter.build()
            mod = obj.modifiers.new("cut", "BOOLEAN")
            mod.object, mod.operation, mod.solver = cut, "DIFFERENCE", "EXACT"
            evaluated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
            obj.data = bpy.data.meshes.new_from_object(evaluated)
            obj.modifiers.clear()
            bpy.data.objects.remove(cut)
        for polygon in obj.data.polygons:
            polygon.use_smooth = True
        obj.data.set_sharp_from_angle(angle=math.radians(smooth_deg))
        return obj


def join(name, objects):
    """Welds separately built objects into one, so each stays a clean solid while it is being cut."""
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    objects[0].name = objects[0].data.name = name
    return objects[0]


def normal(surface, u, v, e=0.004):
    """Outward unit normal; surfaces are always sampled on the right-hand (x >= 0) side."""
    a, b, c, d = surface(u - e, v), surface(u + e, v), surface(u, v - e), surface(u, v + e)
    p, q = [b[k] - a[k] for k in range(3)], [d[k] - c[k] for k in range(3)]
    n = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]
    size = math.sqrt(sum(k * k for k in n)) or 1
    n = [k / size for k in n]
    # Away from the car's own spine, which runs low through the middle.
    x, h, _ = surface(u, v)
    return n if n[0] * x + n[1] * (h + 0.45) >= 0 else [-k for k in n]


def tidy(mesh):
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0002)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=0.0002)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()


def material(kind):
    if kind in bpy.data.materials:
        return bpy.data.materials[kind]
    r, g, b, rough, metal = KINDS[kind]
    mat = bpy.data.materials.new(kind)
    mat.diffuse_color, mat.roughness, mat.metallic = (r, g, b, 1), rough, metal
    mat.use_nodes = True
    shader = mat.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value = (r, g, b, 1)
    shader.inputs["Roughness"].default_value, shader.inputs["Metallic"].default_value = rough, metal
    if kind in ("lamp", "light", "neon"):
        shader.inputs["Emission Color"].default_value, shader.inputs["Emission Strength"].default_value = (r, g, b, 1), 4
    return mat


class Shell:
    """
    The lower body. `m` maps measurement names to curves along f:
      sill_x sill_h    bottom edge            waist_x waist_h  the tuck between sill and flank
      wide_x wide_h    widest point           crest_x crest_h  the crease along the fender tops
      inner_x inner_h  between crest and spine            spine_h  the centreline of bonnet and deck
    `bow` sweeps the corners of the nose and tail back; `soft` rounds the bumper edges over.
    """
    CREST = 0.6  # v of the fender crease; below it is flank, above it is bonnet and deck

    def __init__(self, front, rear, m, bow=(0.34, 0.16), soft=0.13, density=1.0):
        self.front, self.rear, self.m, self.bow, self.soft, self.density = front, rear, m, bow, soft, density

    @functools.lru_cache(maxsize=None)
    def measures(self, f):
        return {k: c(f) for k, c in self.m.items()}

    def section(self, f, v):
        m = self.measures(f)
        if v <= self.CREST:
            return spline([(m["sill_x"], m["sill_h"]), (m["waist_x"], m["waist_h"]), (m["wide_x"], m["wide_h"]),
                           (m["crest_x"], m["crest_h"])], v / self.CREST)
        return spline([(m["crest_x"], m["crest_h"]), (m["inner_x"], m["inner_h"]), (0, m["spine_h"])], (v - self.CREST) / (1 - self.CREST))

    def swept(self, x, f):
        nose = max(0, (f - 1.0) / (self.front - 1.0)) ** 2 * self.bow[0]
        tail = max(0, (f + 1.0) / (self.rear + 1.0)) ** 2 * self.bow[1] if f < -1.0 else 0
        return f + (tail - nose) * (abs(x) / 1.1) ** 2.2

    def __call__(self, f, v):
        f = min(max(f, self.rear), self.front)
        x, h = self.section(f, min(max(v, 0), 1))
        gap = min(self.front - f, f - self.rear)
        if gap < self.soft:
            t = 1 - gap / self.soft
            inset = self.soft * 0.75 * (1 - math.sqrt(max(0, 1 - t * t)))
            middle = (self.m["sill_h"](f) + self.m["spine_h"](f)) / 2
            x, h = x * (1 - inset / 1.05), h + (middle - h) * inset * 1.6
        return (x, h, self.swept(x, f))

    def stations(self):
        n = round(64 * self.density)
        ends = max(3, round(6 * self.density))
        cosine = [self.soft * (1 - math.cos(math.pi / 2 * i / ends)) for i in range(ends)]
        inner = [lerp(self.rear + self.soft, self.front - self.soft, i / n) for i in range(n + 1)]
        return [self.rear + c for c in cosine] + inner + [self.front - c for c in reversed(cosine)]

    def add_to(self, part, kind_at):
        """Closed solid: both flanks, bonnet, floor and bumper faces. `kind_at(f, v)` picks the paint."""
        low, high = round(14 * self.density), round(9 * self.density)
        vs = [self.CREST * i / low for i in range(low)] + [lerp(self.CREST, 1, i / high) for i in range(high + 1)]
        fs = self.stations()
        for side in (1, -1):
            part.grid([[(side * p[0], p[1], p[2]) for p in (self(f, v) for v in vs)] for f in fs],
                      lambda i, j: kind_at((fs[i] + fs[i + 1]) / 2, (vs[j] + vs[j + 1]) / 2))
        across = [i / 5 - 1 for i in range(11)]
        part.grid([[(self(f, 0)[0] * t, self(f, 0)[1], self(f, 0)[2]) for t in across] for f in fs], "carbon")
        for f in (self.front, self.rear):
            # Bumper faces: horizontal strips from flank to flank, bowed like the edges they join.
            rows = []
            for v in vs:
                x, h, _ = self(f, v)
                rows.append([(x * t, h, self.swept(x * t, f)) for t in across])
            part.grid(rows, lambda i, j, f=f: kind_at(f, (vs[i] + vs[i + 1]) / 2))

    @functools.lru_cache(maxsize=None)
    def outline(self, f):
        """One cross-section, sampled. Cached: light bars ask for the same few over and over."""
        return [self(f, i / 60) for i in range(61)]

    def flank_x(self, f, h):
        """Outer x of the body at a height, for things that have to sit on its side."""
        best = 0.0
        outline = self.outline(f)
        previous = outline[0]
        for point in outline[1:]:
            if (previous[1] - h) * (point[1] - h) <= 0 and previous[1] != point[1]:
                best = max(best, lerp(previous[0], point[0], (h - previous[1]) / (point[1] - previous[1])))
            previous = point
        return best

    def ring(self, front, reach, h, steps=9):
        """Half outline of the nose or tail at height h, from `reach` metres along the flank to the middle."""
        end, sign = (self.front, 1) if front else (self.rear, -1)
        line = []
        for i in range(steps * 2 + 1):
            f = end - sign * reach * math.cos(math.pi / 2 * i / (steps * 2))
            x = self.flank_x(f, h)
            line.append((x, self.swept(x, f)))
        x_end = line[-1][0]
        line += [(x_end * (1 - i / steps), self.swept(x_end * (1 - i / steps), end)) for i in range(1, steps + 1)]
        return line

    def belt(self, part, front, reach, low, high, kind, offset=0.008, span=(0.0, 1.0), steps=9):
        """
        Wraps a strip round the nose or tail. `low` and `high` are heights, or functions of t in
        0..1 from the flank end to the middle; `span` keeps only part of that run.
        """
        lo, hi = (low if callable(low) else lambda t: low), (high if callable(high) else lambda t: high)
        rows = []
        count = steps * 3
        for i in range(count + 1):
            t = lerp(span[0], span[1], i / count)
            column = []
            for level in (lo(t), hi(t)):
                line = self.ring(front, reach, level, steps)
                s = t * (len(line) - 1)
                k = min(int(s), len(line) - 2)
                (x0, f0), (x1, f1) = line[k], line[k + 1]
                x, f = lerp(x0, x1, s - k), lerp(f0, f1, s - k)
                nx, nf = (f1 - f0), -(x1 - x0)
                size = math.hypot(nx, nf) or 1
                nx, nf = nx / size, nf / size
                if nx * x + nf * (1 if front else -1) < 0:
                    nx, nf = -nx, -nf
                column.append((x, level, f, nx, nf))
            rows.append(column)
        for side in (1, -1):
            place = lambda c, o: (side * (c[0] + c[3] * o), c[1], c[2] + c[4] * o)
            part.grid([[place(r[0], -0.012), place(r[0], offset), place(r[1], offset), place(r[1], -0.012)] for r in rows], kind)
            for row in ([rows[0]] if span[0] > 0 or reach else []) + ([rows[-1]] if span[1] < 1 else []):
                part.poly([place(row[0], -0.012), place(row[0], offset), place(row[1], offset), place(row[1], -0.012)], kind)


class Canopy:
    """The glasshouse. `m`: base_x base_h, hip_x hip_h (side glass top), roof_h, all curves along f."""

    def __init__(self, front, rear, m, density=1.0):
        self.front, self.rear, self.m, self.density = front, rear, m, density

    def __call__(self, f, v):
        f = min(max(f, self.rear), self.front)
        m = {k: c(f) for k, c in self.m.items()}
        mid = (lerp(m["base_x"], m["hip_x"], 0.45) + 0.02, lerp(m["base_h"], m["hip_h"], 0.5))
        x, h = spline([(m["base_x"], m["base_h"]), mid, (m["hip_x"], m["hip_h"]), (m["hip_x"] * 0.55, m["roof_h"] - 0.012), (0, m["roof_h"])],
                      min(max(v, 0), 1))
        return (max(0, x), h, f)

    def add_to(self, part, kind):
        n, k = round(34 * self.density), round(16 * self.density)
        fs = [lerp(self.front, self.rear, i / n) for i in range(n + 1)]
        for side in (1, -1):
            part.grid([[(side * p[0], p[1], p[2]) for p in (self(f, j / k) for j in range(k + 1))] for f in fs], kind)


def wheel_well(f, radius, inner_x, outer_x=1.6, segments=40):
    """Cutters for the pair of arches on one axle."""
    cutters = []
    for side in (1, -1):
        part = Part("well")
        rings = [[(side * x, AXLE_H + radius * math.cos(a), f + radius * math.sin(a))
                  for a in (2 * math.pi * k / segments for k in range(segments))] for x in (inner_x, outer_x)]
        part.grid(rings, "carbon", wrap=True)
        for ring in rings:
            part.poly(ring, "carbon")
        cutters.append(part)
    return cutters


def arch_lip(part, shell, f, radius, kind="carbon", width=0.055, proud=0.022, steps=26):
    """A flared lip that follows the body's side round a wheel arch, down to the sill on both sides."""
    for side in (1, -1):
        rows = []
        for i in range(steps + 1):
            a = math.radians(lerp(-118, 118, i / steps))
            row = []
            for r, out in ((radius - 0.004, -0.05), (radius - 0.004, proud), (radius + width * 0.4, proud), (radius + width, -0.004)):
                h, at = AXLE_H + r * math.cos(a), f + r * math.sin(a)
                at_h = max(h, shell.m["sill_h"](at) + 0.02)
                row.append((side * (shell.flank_x(at, at_h) + out), h, at))
            rows.append(row)
        part.grid(rows, kind)


def wheel(part, width, spokes=5, rim=0.345, neon=True, density=1.0):
    """The one wheel the game uses four times: centred on its axle, outer face towards +x."""
    seg = max(20, round(44 * density))
    half, o = width / 2, (0, 0, 0)
    R = WHEEL_RADIUS
    part.lathe([(-half * 0.8, rim), (-half * 0.97, rim + 0.03), (-half, R - 0.05), (-half * 0.86, R - 0.008), (-half * 0.6, R),
                (-half * 0.3, R), (-half * 0.28, R - 0.009), (-half * 0.22, R - 0.009), (-half * 0.2, R),
                (half * 0.2, R), (half * 0.22, R - 0.009), (half * 0.28, R - 0.009), (half * 0.3, R),
                (half * 0.6, R), (half * 0.86, R - 0.008), (half, R - 0.05), (half * 0.97, rim + 0.03), (half * 0.8, rim)], o, "rubber", seg)
    # Barrel and rolled lip.
    part.lathe([(half * 0.80, rim), (half * 0.93, rim - 0.004), (half * 0.93, rim - 0.022), (half * 0.72, rim - 0.034),
                (-half * 0.8, rim - 0.05), (-half * 0.8, rim)], o, "metal", seg)
    if neon:
        part.lathe([(half * 0.935, rim - 0.006), (half * 0.965, rim - 0.009), (half * 0.965, rim - 0.017), (half * 0.935, rim - 0.02)], o, "neon", seg)
    # Drilled-look disc behind the spokes, and a closed back so daylight does not show through.
    part.lathe([(half * 0.05, 0.09), (half * 0.05, 0.25), (-half * 0.05, 0.25), (-half * 0.05, 0.09)], o, "chrome", seg)
    part.lathe([(-half * 0.5, 0.0), (-half * 0.5, rim - 0.045)], o, "carbon", seg)
    part.lathe([(half * 0.1, 0.085), (half * 0.62, 0.075), (half * 0.7, 0.05), (half * 0.7, 0.0)], o, "metal", max(12, seg // 2))
    part.lathe([(half * 0.7, 0.032), (half * 0.78, 0.028), (half * 0.78, 0.0)], o, "accent", 12)
    # Twin blades that lean into the turn, dished from hub to rim, each a closed four-sided spar.
    steps = max(3, round(5 * density))
    for s in range(spokes):
        for lean in (-1, 1):
            base = 2 * math.pi * s / spokes
            rows = []
            for i in range(steps + 1):
                t = i / steps
                r = lerp(0.055, rim - 0.024, t)
                angle = base + lean * lerp(0.42, 0.13, t ** 0.8) + 0.10 * t
                x = lerp(half * 0.66, half * 0.84, t ** 2)
                w = lerp(0.024, 0.017, t)
                row = []
                for dw, dx in ((-w, -0.03), (-w * 0.55, 0), (w * 0.55, 0), (w, -0.03)):
                    a = angle + dw / r
                    row.append((x + dx, r * math.cos(a), r * math.sin(a)))
                rows.append(row)
            part.grid(rows, "metal", wrap=True)


def foil(part, stations, kind="carbon", mirror=True):
    """A wing: stations of (x, h, f, chord, thickness, pitch in degrees), nose of the section forward."""
    shape = [(0, 0), (0.03, 0.4), (0.15, 0.85), (0.4, 1), (0.75, 0.55), (1, 0.05), (1, -0.05), (0.7, 0.12), (0.35, -0.05), (0.1, -0.28), (0.02, -0.2)]
    rows = []
    for x, h, f, chord, thick, pitch in stations:
        c, s = math.cos(math.radians(pitch)), math.sin(math.radians(pitch))
        rows.append([(x, h + b * thick * c + a * chord * s, f - a * chord * c + b * thick * s) for a, b in shape])
    if mirror:
        rows = [[(-x, h, f) for x, h, f in row] for row in reversed(rows[1:])] + rows
    part.grid(rows, kind, wrap=True)
    part.poly(rows[0], kind)
    part.poly(rows[-1][::-1], kind)


def triangles(obj):
    obj.data.calc_loop_triangles()
    return len(obj.data.loop_triangles)


def tube(part, path, radius, kind, segments=8, up=None):
    """
    A round bar along (x, h, f) points: pillars, rims, roll hoops. For a loop give `up`, the axis it
    turns about, or the bar twists where it runs vertical.
    """
    rows = []
    for i, p in enumerate(path):
        a, b = path[max(i - 1, 0)], path[min(i + 1, len(path) - 1)]
        d = [b[k] - a[k] for k in range(3)]
        size = math.sqrt(sum(k * k for k in d)) or 1
        d = [k / size for k in d]
        w = up or ((0, 1, 0) if abs(d[1]) < 0.9 else (1, 0, 0))
        s = [d[1] * w[2] - d[2] * w[1], d[2] * w[0] - d[0] * w[2], d[0] * w[1] - d[1] * w[0]]
        size = math.sqrt(sum(k * k for k in s))
        s = [k / size for k in s]
        t = [s[1] * d[2] - s[2] * d[1], s[2] * d[0] - s[0] * d[2], s[0] * d[1] - s[1] * d[0]]
        r = radius(i / (len(path) - 1)) if callable(radius) else radius
        rows.append([tuple(p[k] + r * (s[k] * math.cos(a) + t[k] * math.sin(a)) for k in range(3))
                     for a in (2 * math.pi * j / segments for j in range(segments))])
    part.grid(rows, kind, wrap=True)
    part.poly(rows[0], kind)
    part.poly(rows[-1][::-1], kind)


def assemble(name, parts, extras):
    """`extras` reach the game as they are; see build_car.py for what it reads."""
    root = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(root)
    for key, value in extras.items():
        root[key] = value
    for obj in parts:
        obj.parent = root
    print(f"CAR {name}: " + ", ".join(f"{o.name} {triangles(o)}" for o in parts) + f", as raced {sum(triangles(o) * (4 if o.name.startswith('wheel') else 1) for o in parts if o.name.split('_')[0] not in ('cockpit', 'steering'))}")
    return root
