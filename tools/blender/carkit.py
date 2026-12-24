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
    plate()  a panel on the flat face of the nose or tail: grilles, lamps, number plates
    lathe()  tyres, rims, pipes
cabin() and steering_wheel() build the driver's surroundings from the same surfaces.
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
    "glass": (0.03, 0.05, 0.08, 0.04, 0.6), "lamp": (1.0, 0.03, 0.08, 0.3, 0.0), "light": (0.85, 0.95, 1.0, 0.2, 0.0),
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


def line(keys):
    """Straight runs between (position, value) keys, for bodies made of flat planes."""
    keys = sorted(keys)

    def at(x):
        for (x0, y0), (x1, y1) in zip(keys, keys[1:]):
            if x <= x1:
                return lerp(y0, y1, min(max((x - x0) / (x1 - x0), 0), 1))
        return keys[-1][1]
    return at


def section_line(points, t, sharp):
    """Between a smooth section (sharp 0) and one folded along straight edges (sharp 1)."""
    soft = spline(points, t)
    if not sharp:
        return soft
    s = min(max(t, 0.0), 1.0) * (len(points) - 1)
    i = min(int(s), len(points) - 2)
    return tuple(lerp(soft[k], lerp(points[i][k], points[i + 1][k], s - i), sharp) for k in range(2))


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

    def clear_wheels(self, radius, inner=0.60):
        """Moves whatever reaches into a wheel arch, a splitter's tips say, along the car until its lip hides it."""
        for i, (x, y, h) in enumerate(self.verts):
            for axle in (AXLE_FRONT, AXLE_REAR):
                if abs(x) > inner and math.hypot(h - AXLE_H, -y - axle) < radius - 0.006:
                    out = math.sqrt((radius + 0.015) ** 2 - (h - AXLE_H) ** 2)
                    self.verts[i] = (x, -(axle + math.copysign(out, -y - axle)), h)
        return self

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
    `sharp` folds the cross-section along its measured points; `knots` are f positions that must get
    a cross-section of their own, so a crease across the car lands exactly there.
    `face` is the x of the tyres' outer side: the flank is filled out to it round both axles, so that
    the tyres stand inside their arches all the way round and not only under the widest point.
    """
    CREST = 0.6  # v of the fender crease; below it is flank, above it is bonnet and deck

    def __init__(self, front, rear, m, bow=(0.34, 0.16), soft=0.13, density=1.0, sharp=0.0, knots=(), stations=64, face=None):
        self.face = face
        self.front, self.rear, self.m, self.bow, self.soft, self.density = front, rear, m, bow, soft, density
        self.sharp, self.knots, self.count = sharp, knots, stations

    @functools.lru_cache(maxsize=None)
    def measures(self, f):
        m = {k: c(f) for k, c in self.m.items()}
        if self.face:
            # Full width across the arch, blended back into the drawn shape towards the doors and bumpers.
            t = min(1, max(0, (0.95 - min(abs(f - AXLE_FRONT), abs(f - AXLE_REAR))) / 0.40))
            t = t * t * (3 - 2 * t)
            for key, low, high in (("sill_x", -0.035, 0.02), ("waist_x", -0.005, 0.03), ("wide_x", 0.015, 0.055), ("crest_x", -0.09, 0.0)):
                m[key] = lerp(m[key], min(max(m[key], self.face + low), self.face + high), t)
        return m

    def section(self, f, v):
        m = self.measures(f)
        if v <= self.CREST:
            return section_line([(m["sill_x"], m["sill_h"]), (m["waist_x"], m["waist_h"]), (m["wide_x"], m["wide_h"]),
                                 (m["crest_x"], m["crest_h"])], v / self.CREST, self.sharp)
        return section_line([(m["crest_x"], m["crest_h"]), (m["inner_x"], m["inner_h"]), (0, m["spine_h"])],
                            (v - self.CREST) / (1 - self.CREST), self.sharp)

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
        n = round(self.count * self.density)
        ends = max(3, round(6 * self.density))
        cosine = [self.soft * (1 - math.cos(math.pi / 2 * i / ends)) for i in range(ends)]
        inner = [lerp(self.rear + self.soft, self.front - self.soft, i / n) for i in range(n + 1)]
        # A knot replaces the station it all but touches.
        gap = (inner[1] - inner[0]) * 0.35
        inner = sorted([f for f in inner if all(abs(f - k) > gap for k in self.knots)] + list(self.knots))
        return [self.rear + c for c in cosine] + inner + [self.front - c for c in reversed(cosine)]

    def add_to(self, part, kind_at):
        """Closed solid: both flanks, bonnet, floor and bumper faces. `kind_at(f, v)` picks the paint."""
        low, high = round(14 * self.density), round(9 * self.density)
        if self.sharp:  # whole steps between the measured points, so every fold falls on an edge
            low, high = 3 * round(low / 3), 2 * round(high / 2)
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

    def flank_at(self, at, h):
        """Outer x where the side of the body really passes `at` once the corners are swept back."""
        f = at
        for _ in range(6):
            f = at - (self.swept(self.flank_x(f, h), f) - f)
        return self.flank_x(min(max(f, self.rear + 0.01), self.front - 0.01), h)

    def plate(self, part, front, corners, kind, offset=0.010, nu=5, nv=1, mirror=True, deep=0.03):
        """A panel on the flat face of the nose or tail; four (x, h) corners in order round it."""
        a, b, c, d = corners
        end, out = (self.front, 1) if front else (self.rear, -1)
        for side in ((1, -1) if mirror else (1,)):
            rows = []
            for j in range(nv + 1):
                row = []
                for i in range(nu + 1):
                    s, t = i / nu, j / nv
                    x, h = (lerp(lerp(a[k], b[k], s), lerp(d[k], c[k], s), t) for k in range(2))
                    row.append((side * x, h, self.swept(x, end) + out * offset))
                rows.append(row)
            part.grid(rows, kind)
            edge = rows[0] + [r[-1] for r in rows[1:]] + rows[-1][-2::-1] + [r[0] for r in rows[-2:0:-1]]
            part.grid([edge, [(x, h, f - out * deep) for x, h, f in edge]], kind, wrap=True)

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

    def __init__(self, front, rear, m, density=1.0, sharp=0.0, knots=(), stations=34):
        self.front, self.rear, self.m, self.density = front, rear, m, density
        self.sharp, self.knots, self.count = sharp, knots, stations

    def __call__(self, f, v):
        f = min(max(f, self.rear), self.front)
        m = {k: c(f) for k, c in self.m.items()}
        mid = (lerp(m["base_x"], m["hip_x"], 0.45) + 0.02, lerp(m["base_h"], m["hip_h"], 0.5))
        x, h = section_line([(m["base_x"], m["base_h"]), mid, (m["hip_x"], m["hip_h"]), (m["hip_x"] * 0.55, m["roof_h"] - 0.012), (0, m["roof_h"])],
                            min(max(v, 0), 1), self.sharp)
        return (max(0, x), h, f)

    def stations(self):
        """Evenly spaced along the roof line rather than along the car, so an upright tailgate gets its share."""
        fine = [lerp(self.front, self.rear, i / 400) for i in range(401)]
        run = [0.0]
        for a, b in zip(fine, fine[1:]):
            run.append(run[-1] + math.hypot(a - b, self.m["roof_h"](a) - self.m["roof_h"](b)))
        n = round(self.count * self.density)
        fs, i = [], 0
        for k in range(n + 1):
            while i < 400 and run[i] < run[-1] * k / n - 1e-9:
                i += 1
            fs.append(fine[i])
        return sorted(set([f for f in fs if all(abs(f - k) > 0.02 for k in self.knots)] + list(self.knots)), reverse=True)

    def add_to(self, part, kind):
        k, fs = round(16 * self.density), self.stations()
        for side in (1, -1):
            part.grid([[(side * p[0], p[1], p[2]) for p in (self(f, j / k) for j in range(k + 1))] for f in fs], kind)


def wheel_well(f, radius, inner_x, outer_x=1.6, segments=40, turn=0.0, square=1.0):
    """
    Cutters for the pair of arches on one axle. Few `segments`, turned by `turn`, cut a faceted arch;
    `square` below 1 pulls the round one towards a square.
    """
    q = lambda c: math.copysign(abs(c) ** square, c)
    cutters = []
    for side in (1, -1):
        part = Part("well")
        rings = [[(side * x, AXLE_H + radius * q(math.cos(a)), f + radius * q(math.sin(a)))
                  for a in (turn + 2 * math.pi * k / segments for k in range(segments))] for x in (inner_x, outer_x)]
        part.grid(rings, "carbon", wrap=True)
        for ring in rings:
            part.poly(ring, "carbon")
        cutters.append(part)
    return cutters


def arch_lip(part, shell, f, radius, kind="carbon", width=0.055, proud=0.022, steps=26):
    """
    A flared lip that follows the body's side round a wheel arch, down to the sill on both sides.
    Where the body falls short of the tyre's face, the lip reaches out to cover it.
    """
    for side in (1, -1):
        rows = []
        for i in range(steps + 1):
            a = math.radians(lerp(-118, 118, i / steps))
            row = []
            for r, out in ((radius - 0.004, -0.11), (radius - 0.004, proud), (radius + width * 0.4, proud), (radius + width, -0.004)):
                h, at = AXLE_H + r * math.cos(a), f + r * math.sin(a)
                # Never below the sill, where there is no body left to sit on.
                h = max(h, shell.m["sill_h"](at) + 0.02)
                # Above the crease the side turns into bonnet; stay on the flank.
                x = shell.flank_at(at, min(h, shell.m["crest_h"](at) - 0.035)) + out
                row.append((side * (max(x, shell.face + 0.012) if out == proud and shell.face else x), h, at))
            rows.append(row)
        part.grid(rows, kind)


def wheel(part, width, spokes=5, rim=0.345, neon=True, density=1.0, style="twin", tyre="road", stripe=None):
    """
    The one wheel the game uses four times: centred on its axle, outer face towards +x.
        style   twin     pairs of thin blades leaning together       star    broad single spokes
                mesh     crossed wires                                turbine many leaning vanes
                aero     a nearly closed cover with slots             steel   a pressed dish with round holes
        tyre    road, slick (no grooves) or knob (off-road blocks)
        stripe  kind of a painted ring on the sidewall
    """
    seg = max(20, round(44 * density))
    half, o = width / 2, (0, 0, 0)
    R = WHEEL_RADIUS
    # A rival's wheel is a few dozen pixels: fold the rarer surfaces into the common ones and save the draw calls.
    chrome, accent = ("chrome", "accent") if density >= 1 else ("metal", "metal")
    grooves = [] if tyre == "slick" or density < 1 else [(-half * 0.3, R), (-half * 0.28, R - 0.009), (-half * 0.22, R - 0.009), (-half * 0.2, R),
                                         (half * 0.2, R), (half * 0.22, R - 0.009), (half * 0.28, R - 0.009), (half * 0.3, R)]
    T = R - 0.016 if tyre == "knob" else R
    if tyre == "knob":
        grooves = []
    part.lathe([(-half * 0.8, rim), (-half * 0.97, rim + 0.03), (-half, T - 0.05), (-half * 0.86, T - 0.008), (-half * 0.6, T)] + grooves
               + [(half * 0.6, T), (half * 0.86, T - 0.008), (half, T - 0.05), (half * 0.97, rim + 0.03), (half * 0.8, rim)], o, "rubber", seg)
    if tyre == "knob":
        count = round(26 * density)
        for k in range(count):
            for x0, x1, shift in ((-1.0, -0.42, 0), (-0.30, 0.30, 0.5), (0.42, 1.0, 0)):
                rows = []
                for r in (T - 0.03, R):
                    a0, wide = 2 * math.pi * (k + shift) / count, 0.30 * 2 * math.pi / count
                    rows.append([(x * half, r * math.cos(a), r * math.sin(a)) for x, a in
                                 ((x0, a0 - wide), (x1, a0 - wide), (x1, a0 + wide), (x0, a0 + wide))])
                part.grid(rows, "rubber", wrap=True)
                part.poly(rows[1], "rubber")
    if stripe and density >= 1:
        part.lathe([(half * 0.995, rim + 0.045), (half * 1.012, rim + 0.047), (half * 1.012, rim + 0.066), (half * 0.995, rim + 0.068)], o, stripe, seg)
    # Rolled lip in metal, then a dark barrel: a bright one shows through the spokes as a blank white wall.
    part.lathe([(half * 0.80, rim), (half * 0.93, rim - 0.004), (half * 0.93, rim - 0.022), (half * 0.72, rim - 0.034)], o, "metal", seg)
    part.lathe([(half * 0.72, rim - 0.034), (-half * 0.8, rim - 0.05), (-half * 0.8, rim)], o, "carbon", seg)
    if neon:
        part.lathe([(half * 0.935, rim - 0.006), (half * 0.965, rim - 0.009), (half * 0.965, rim - 0.017), (half * 0.935, rim - 0.02)], o, "neon", seg)
    # Brake disc with its vents cut in, and a closed back so daylight does not show through.
    disc = min(0.262, rim - 0.055)
    if style not in ("aero", "steel"):
        part.lathe([(half * 0.05, 0.145), (half * 0.05, disc), (-half * 0.05, disc)], o, chrome, seg)
        part.lathe([(half * 0.05, 0.145), (half * 0.16, 0.140), (half * 0.16, 0.05)], o, "carbon", max(12, seg // 2))
        for k in range(round(14 * density)):
            a = 2 * math.pi * k / round(14 * density)
            part.poly([(half * 0.05 + 0.0015, r * math.cos(a + d), r * math.sin(a + d)) for r, d in
                       ((0.160, -0.03), (disc - 0.015, 0.10), (disc - 0.015, 0.16), (0.160, 0.05))], "carbon")
    part.lathe([(-half * 0.5, 0.0), (-half * 0.5, rim - 0.045)], o, "carbon", seg)
    if style != "aero":
        part.lathe([(half * 0.1, 0.085), (half * 0.62, 0.075), (half * 0.7, 0.05), (half * 0.7, 0.0)], o, "metal", max(12, seg // 2))
    part.lathe([(half * 0.7, 0.032), (half * 0.78, 0.028), (half * 0.78, 0.0)], o, accent, 12)
    steps = max(3, round(5 * density))

    def spar(base, turn, wide, face=0.55, lift=0.03, dish=(0.66, 0.84), kind="metal"):
        """One closed four-sided spoke. `turn(t)` is its angle off `base` and `wide(t)` its half width, hub to rim."""
        rows = []
        for i in range(steps + 1):
            t = i / steps
            r, x, w = lerp(0.055, rim - 0.024, t), lerp(half * dish[0], half * dish[1], t ** 2), wide(t)
            rows.append([(x + dx, r * math.cos(base + turn(t) + dw / r), r * math.sin(base + turn(t) + dw / r))
                         for dw, dx in ((-w, -lift), (-w * face, 0), (w * face, 0), (w, -lift))])
        part.grid(rows, kind, wrap=True)

    for s in range(spokes if style != "aero" else 0):
        base = 2 * math.pi * s / spokes
        if style == "twin":
            # Twin blades that lean into the turn, dished from hub to rim.
            for lean in (-1, 1):
                spar(base, lambda t: lean * lerp(0.42, 0.13, t ** 0.8) + 0.10 * t, lambda t: lerp(0.024, 0.017, t))
        elif style == "star":
            spar(base, lambda t: 0, lambda t: lerp(0.040, 0.052, t) + 0.018 * (2 * t - 1) ** 4, 0.72, 0.045, (0.62, 0.80))
        elif style == "mesh":
            for lean in (-1, 1):
                spar(base, lambda t: lean * lerp(0.0, 1.35 * math.pi / spokes, t), lambda t: 0.0105, 0.6, 0.022, (0.60, 0.70))
        elif style == "turbine":
            spar(base, lambda t: 0.34 * t * t, lambda t: lerp(0.012, 0.020, t), 0.5, 0.03, (0.62, 0.86))
        elif style == "steel":
            hole = [(half * 0.605, 0.205 * math.cos(base) + 0.040 * math.cos(a), 0.205 * math.sin(base) + 0.040 * math.sin(a))
                    for a in (2 * math.pi * k / 10 for k in range(10))]
            part.poly(hole, "carbon")
    if style == "steel":
        part.lathe([(half * 0.70, 0.05), (half * 0.62, 0.13), (half * 0.58, 0.16), (half * 0.58, 0.25), (half * 0.70, rim - 0.03)], o, "metal", seg)
        for s in range(6):
            a = 2 * math.pi * (s + 0.5) / 6
            part.lathe([(half * 0.64, 0.012), (half * 0.80, 0.012), (half * 0.80, 0.0)], (0, 0.095 * math.cos(a), 0.095 * math.sin(a)), chrome, 6)
    if style == "aero":
        part.lathe([(half * 0.90, rim - 0.02), (half * 0.86, rim - 0.06), (half * 0.74, 0.10), (half * 0.74, 0.0)], o, "metal", seg)
        for s in range(spokes):
            a0, wide = 2 * math.pi * s / spokes, math.pi / spokes
            rows = []
            for r, x, w, turn in ((0.120, 0.760, 0.30, 0.0), (0.205, 0.815, 0.52, 0.06), (rim - 0.055, 0.880, 0.62, 0.12)):
                rows.append([(half * x + 0.004, r * math.cos(a0 + turn + q * w * wide), r * math.sin(a0 + turn + q * w * wide)) for q in (-1, 0, 1)])
            part.grid(rows, "carbon")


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


def spin_f(part, profile, centre, kind, segments=20):
    """Like Part.lathe, but round an axis that runs along the car: (forward offset, radius) points."""
    cx, ch, cf = centre
    part.grid([[(cx + r * math.cos(a), ch + r * math.sin(a), cf + df) for a in (2 * math.pi * k / segments for k in range(segments))]
               for df, r in profile], kind, wrap=True)


def round_lamp(part, shell, front, x, h, radius, kind, bezel="chrome", segments=20, proud=0.03):
    """A pair of round lamps let into the nose or tail: bezel, domed lens."""
    out = 1 if front else -1
    at = shell.swept(x, shell.front if front else shell.rear)
    for side in (1, -1):
        spin_f(part, [(-out * 0.05, radius * 1.16), (out * proud, radius * 1.16), (out * proud * 1.1, radius * 1.06), (out * proud * 0.5, radius)],
               (side * x, h, at), bezel, segments)
        spin_f(part, [(out * proud * 0.5, radius), (out * proud * 0.95, radius * 0.72), (out * proud * 1.2, radius * 0.36), (out * proud * 1.25, 0.001)],
               (side * x, h, at), kind, segments)


def loft(part, sections, kind, mirror=False, segments=16, power=0.6, caps=True, cap_kind=None):
    """
    A closed form through rounded boxes of (x, h, f, half width, half height), front to back or back to
    front: pods, helmets, scoops. `power` 1 gives ellipses, towards 0 square corners.
    """
    q = lambda c: math.copysign(abs(c) ** power, c)
    for side in ((1, -1) if mirror else (1,)):
        rows = [[(side * (x + w * q(math.cos(a))), h + t * q(math.sin(a)), f)
                 for a in (2 * math.pi * (k + 0.5) / segments for k in range(segments))] for x, h, f, w, t in sections]
        part.grid(rows, kind, wrap=True)
        if caps:
            part.poly(rows[0], cap_kind or kind)
            part.poly(rows[-1][::-1], kind)


def scoop(part, shell, back, mouth, half, high, kind="paint", x=0.0, v=1.0, inside="carbon", segments=14):
    """A raised intake on the bonnet with its mouth facing forward at f = `mouth`, fading into the surface at `back`."""
    rows = []
    for t in (0, 0.10, 0.35, 0.65, 1.0):
        f, up = lerp(mouth, back, t), high * (1 - t ** 1.8) + 0.004
        w = half * lerp(1.0, 0.72, t)
        rows.append([(x + w * math.copysign(abs(math.cos(a)) ** 0.45, math.cos(a)), shell(f, v)[1] - 0.03 + (up + 0.03) * math.sin(a) ** 0.45, f)
                     for a in (math.pi * k / segments for k in range(segments + 1))])
    for side in ((1, -1) if x else (1,)):
        flip = lambda row, grow=1.0, df=0.0: [(side * (x + (p[0] - x) * grow), lerp(shell(mouth, v)[1], p[1], grow), p[2] + df) for p in row]
        part.grid([flip(r) for r in rows], kind)
        part.grid([flip(rows[0]), flip(rows[0], 0.86), flip(rows[0], 0.80, -0.05)], kind)
        part.poly(flip(rows[0], 0.82, -0.03), inside)


def windows(part, canopy, n, screen, rear, sides, pillar=0.56, header=0.53, back=0.58, rows=None):
    """Screen, back window and side glass. `screen` and `rear` are (foot, head) along f; `sides` are four-corner panels in (f, v), `rows` high."""
    part.patch(canopy, [(screen[0], pillar), (screen[1], header), (screen[1] - 0.04, 1.0), (screen[0], 1.0)], "glass", 0.006, n(12), n(6))
    if rear:
        part.patch(canopy, [(rear[1], back), (rear[0], back + 0.03), (rear[0], 1.0), (rear[1] + 0.03, 1.0)], "glass", 0.006, n(12), n(6))
    for corners in sides:
        part.patch(canopy, corners, "glass", 0.006, n(8), rows or n(4))


def finish(d, n, body, trim, wells, front, rear, hub, inside=None, wheel_style="flat", trim_kind="accent", smooth=32, arch=0.525):
    """Cuts the arches and puts the parts in the order build_car.py wants. `inside` returns the unbuilt cockpit."""
    for part in (trim, front, rear):
        part.clear_wheels(arch)
    parts = [join("body", [body.build(smooth, cutters=wells), trim.build(smooth)]), front.build(), rear.build(), hub.build()]
    if d >= 1 and inside:
        parts += [inside().build(), steering_wheel(wheel_style, trim_kind)]
    return parts


def seat(eye):
    """Where the steering wheel hangs for a driver whose eye is here; the cockpit's instruments are laid out to match."""
    return [eye[0], round(eye[1] - 0.335, 4), round(eye[2] + 0.48, 4), 22]


def splitter(part, shell, h=-0.905, out=0.10, at=-0.80, reach=0.62, thick=0.022, kind="carbon", steps=8, front=True, up=0.10):
    """A lip under the nose (or tail), carried down from the bodywork so no daylight shows between them."""
    s = 1 if front else -1
    # The bumper edge is rounded up at the very end; measure where there still is a bumper.
    at = max(at, shell(shell.front if front else shell.rear, 0)[1] + 0.02)
    edge = shell.ring(front, reach, at, steps)
    wide = max(x for x, _ in edge) or 1
    push = lambda x, by: by * (1 - (x / (wide * 1.12)) ** 2)
    rows = []
    for grow, by, level in ((0.955, -0.05, max(h + thick + up, at + 0.03)), (0.955, -0.05, h + thick), (1.03, out * 0.85, h + thick), (1.045, out, h + thick * 0.45),
                            (1.03, out * 0.85, h), (0.80, -0.20, h)):
        rows.append([(x * grow, level, f + s * push(x, by)) for x, f in edge])
    for side in (1, -1):
        part.grid([[(side * x, level, f) for x, level, f in row] for row in rows], kind)


def skirts(part, shell, f0, f1, n, drop=0.035, out=0.075, kind="carbon", light=None):
    """Sills that stand out from the body between the wheels, with an optional light line under them."""
    for side in (1, -1):
        rows = []
        for i in range(n(12) + 1):
            f = lerp(f0, f1, i / n(12))
            x, h, _ = shell(f, 0.04)
            rows.append([(side * (x + dx), h + dh, f) for dx, dh in ((-0.04, 0.0), (out, -drop), (out + 0.010, -drop + 0.013), (0.0, 0.05))])
        part.grid(rows, kind, wrap=True)
        part.poly(rows[0], kind)
        part.poly(rows[-1][::-1], kind)
        if light:
            part.grid([[(side * (shell(f, 0.04)[0] + out - 0.015), shell(f, 0.04)[1] - drop + dh, f) for dh in (-0.010, -0.003)]
                       for f in (lerp(f0 - 0.1, f1 + 0.1, i / 4) for i in range(5))], light)


def door_mirrors(part, x, h, f, n, size=(0.20, 0.13, 0.11), kind="paint", square=0.0, foot=None):
    """
    A pair of mirrors: housing inner edge at (x, h, f), `size` across, high and deep. `square` goes from an
    egg (0) to a box (1). `foot` is where the stalk meets the car.
    """
    wide, high, deep = size
    foot = foot or (x - 0.10, h - 0.07, f + 0.02)
    corner = lambda c: math.copysign(abs(c) ** lerp(1.0, 0.35, square), c)
    for side in (1, -1):
        rows = []
        for i in range(n(6) + 1):
            t = i / n(6)
            swell = lerp(math.sin(math.pi * lerp(0.10, 0.90, t)) ** 0.5, 1.0, square)
            rows.append([(side * (x + wide * t), h + high / 2 * swell * corner(math.sin(a)), f - 0.04 * t + deep / 2 * swell * corner(math.cos(a)))
                         for a in (2 * math.pi * (k + 0.5) / n(12) for k in range(n(12)))])
        part.grid(rows, kind, wrap=True)
        part.poly(rows[0], kind)
        part.poly(rows[-1][::-1], kind)
        # The glass, on the face that looks back.
        glass = [[(side * (x + wide * t), h + high * 0.36 * q * lerp(math.sin(math.pi * lerp(0.14, 0.86, t)) ** 0.5, 1, square), f - 0.04 * t - deep * 0.52)
                  for q in (-1, 1)] for t in (0.08, 0.35, 0.65, 0.92)]
        part.grid(glass, "chrome")
        tip = (x + wide * 0.25, h - high * 0.25, f)
        part.grid([[(side * p[0], p[1] + dh, p[2] + df) for dh, df in ((0.016, 0), (0, 0.035), (-0.016, 0), (0, -0.035))] for p in (foot, tip)], "carbon", wrap=True)


def steering_wheel(style="round", trim="accent"):
    """
    Centred on its hub, facing back along -f; the game tilts and turns it.
        round   thin rim, three arched spokes       flat    chunky, cut off below, spokes sweeping into the thumb grips
        wide    big rim for a tall cab, four spokes  yoke    a squared grip with no top
    """
    part = Part("steering")
    rx, rh, bar, floor = {"round": (0.170, 0.162, 0.0135, -9), "flat": (0.168, 0.150, 0.0155, -0.108), "wide": (0.186, 0.176, 0.0145, -9),
                          "yoke": (0.165, 0.112, 0.0160, -9)}[style]
    rim, count = [], 56
    for i in range(count + 1):
        a = 2 * math.pi * i / count
        if style == "yoke":
            # Open at the top: the grip runs from one horn, down and round to the other.
            a = lerp(math.radians(38), math.radians(322), i / count)
            q = lambda c: math.copysign(abs(c) ** 0.55, c)
            rim.append((rx * q(math.sin(a)), rh * q(math.cos(a)), 0))
        else:
            rim.append((rx * math.sin(a), max(rh * math.cos(a), floor), 0))
    # Thicker where the hands sit, a little below ten and two.
    grip = lambda t: bar * (1 + 0.26 * math.exp(-((rim[round(t * count)][1] - 0.035) / 0.050) ** 2))
    tube(part, rim, grip, "rubber", 10, up=(0, 0, 1))

    def spoke(points, wide, kind="metal", thick=0.0045, dish=0.018, steps=9):
        """A flat blade along a curve through (x, h) points, dished away from the driver at the hub."""
        rows = []
        for i in range(steps + 1):
            t = i / steps
            x, h = spline(points, t)
            x1, h1 = spline(points, min(1, t + 0.02))
            x0, h0 = spline(points, max(0, t - 0.02))
            size = math.hypot(x1 - x0, h1 - h0) or 1
            nx, nh = -(h1 - h0) / size, (x1 - x0) / size
            w, z = wide(t) / 2, dish * (1 - t) ** 2 - 0.002
            rows.append([(x + nx * q * w, h + nh * q * w, z + dz) for q, dz in ((-1, 0.002), (-0.45, -thick), (0.45, -thick), (1, 0.002), (0.45, thick), (-0.45, thick))])
        part.grid(rows, kind, wrap=True)

    taper = lambda a, b, waist=0.75: (lambda t: lerp(a, b, t) * (1 - (1 - waist) * math.sin(math.pi * t)))
    for side in (1, -1):
        if style in ("flat", "yoke"):
            spoke([(side * 0.030, 0.004), (side * 0.075, 0.018), (side * 0.118, 0.020), (side * (rx - 0.004), 0.006)], taper(0.034, 0.026))
            spoke([(side * 0.022, -0.026), (side * 0.036, -0.058), (side * 0.044, -0.084), (side * 0.046, (floor if style == "flat" else -rh) + 0.003)], taper(0.020, 0.016))
            # Shift paddles behind, and one lit key on each thumb spoke.
            part.prism([(-0.020, 0.028), (0.050, 0.028), (0.060, 0.035), (-0.018, 0.035)], side * 0.078, side * 0.134, "carbon")
            spin_f(part, [(-0.0078, 0.001), (-0.0078, 0.0055), (-0.002, 0.0062)], (side * 0.098, 0.0185, 0), trim, 10)
        elif style == "round":
            spoke([(side * 0.030, 0.008), (side * 0.078, 0.026), (side * 0.122, 0.026), (side * (rx - 0.003), 0.012)], taper(0.026, 0.024))
        else:
            spoke([(side * 0.036, 0.012), (side * 0.085, 0.030), (side * 0.135, 0.032), (side * (rx - 0.004), 0.022)], taper(0.026, 0.022))
            spoke([(side * 0.028, -0.026), (side * 0.055, -0.070), (side * 0.078, -0.112), (side * 0.094, -0.150)], taper(0.026, 0.022))
    if style == "round":
        spoke([(0, -0.030), (0.0001, -0.075), (0.0001, -0.120), (0, -rh + 0.004)], taper(0.028, 0.024))
    # A round, domed hub with a ring round the badge.
    r = {"round": 0.046, "flat": 0.044, "wide": 0.056, "yoke": 0.044}[style]
    spin_f(part, [(0.040, r * 0.62), (0.016, r), (-0.002, r), (-0.012, r * 0.88), (-0.016, r * 0.55), (-0.017, 0.001)], (0, 0, 0), "carbon", 24)
    spin_f(part, [(-0.0145, r * 0.66), (-0.0185, r * 0.60), (-0.0185, r * 0.52), (-0.0160, r * 0.48)], (0, 0, 0), "metal", 24)
    spin_f(part, [(-0.0172, r * 0.30), (-0.0195, r * 0.22), (-0.0195, 0.001)], (0, 0, 0), trim, 14)
    return part.build()


def display(part, x, top, edge):
    """
    The instrument glass, 0.33 by 0.10 and the only glass in a cockpit: the game finds it by that and
    draws the live speed, gear and revs on it, so nothing else may be modelled on its face.
    """
    part.prism([(top - 0.085, edge - 0.020), (top + 0.012, edge + 0.010), (top + 0.012, edge + 0.017), (top - 0.085, edge - 0.013)], x - 0.165, x + 0.165, "glass")


def cabin(shell, canopy, n, eye, screen, cowl, dash="twin", bonnet=(-0.12, 0.05), mirrors=None, pillar=0.028, tall=0.0, width=0.97, extra=None):
    """
    The driver's view: the outer body is not drawn in it, so everything seen from the seat is here.
        eye      [x, h, f] of the driver
        screen   (f at the foot, f at the top) of the windscreen, on the canopy
        cowl     (h, f) where the dashboard meets the glass
        dash     what surrounds the instruments: twin (arched binnacle), triple (three small dials on the dash),
                 slab (plain hood, console) or wall (one dark band from door to door)
        bonnet   where the drawn bonnet starts relative to the cowl, and how far it stops short of the nose
        tall     lowers the dash from the eye for an upright cab
        extra    called with the part to add whatever stands on this bonnet
    Returns the unbuilt part.
    """
    part = Part("cockpit")
    ex, eh, ef = eye
    top, edge = eh - 0.275 - tall, ef + 0.715
    # Bonnet and fender tops, straight off the body surface.
    f0, f1 = cowl[1] + bonnet[0], shell.front - bonnet[1]
    fs, vs = [lerp(f0, f1, i / 24) for i in range(25)], [lerp(0.44, 1, j / 12) for j in range(13)]
    for side in (1, -1):
        part.grid([[(side * p[0], p[1], p[2]) for p in (shell(f, v) for v in vs)] for f in fs], "paint")
    if extra:
        extra(part)
    if mirrors:
        door_mirrors(part, n=n, **mirrors)
    foot, head = screen
    inside = lambda f, v, by=0.015: (lambda p: (p[0] - by, p[1] - by, p[2]))(canopy(f, v))
    back = min(ef - 0.75, head - 0.5)
    for side in (1, -1):
        place = lambda f, v: (lambda p: (side * p[0], p[1], p[2]))(inside(f, v))
        tube(part, [place(lerp(foot, head, i / 12), 0.51) for i in range(13)], pillar, "carbon")
        tube(part, [place(lerp(foot, back, i / 12), 0.12) for i in range(13)], 0.026, "carbon")
        rail = [place(lerp(foot, back, i / 10), 0.12) for i in range(11)]
        part.grid([rail, [(x * 0.96, h - 0.10, f) for x, h, f in rail], [(x * 0.90, min(h, top) - 0.62, f) for x, h, f in rail]], "carbon")
        part.grid([[(x * 0.952, h - at, f) for x, h, f in rail[1:9]] for at in (0.120, 0.128)], "accent")
        # Roof lining, from just behind the glass to over the driver's head.
        part.grid([[(side * p[0], p[1] - 0.02, p[2]) for p in (canopy(f, lerp(0.48, 1, j / 8)) for j in range(9))]
                   for f in (head + 0.03, head - 0.05, lerp(head, back, 0.3), lerp(head, back, 0.65), back)], "carbon")
    # Mirror on the header, unless the seat is so close under it that it would only be a blur.
    if head - ef > 0.25:
        roof = canopy(head, 1.0)[1]
        part.prism([(roof - 0.075, head + 0.055), (roof - 0.020, head + 0.040), (roof - 0.018, head + 0.060), (roof - 0.073, head + 0.075)], -0.115, 0.115, "carbon")
        part.prism([(roof - 0.071, head + 0.0535), (roof - 0.024, head + 0.0400), (roof - 0.024, head + 0.042), (roof - 0.071, head + 0.056)], -0.108, 0.108, "chrome")
    # Dash: a shelf from the foot of the glass that rolls over towards the driver.
    reach = lambda f: (canopy(min(f, foot), 0.12)[0] - 0.02) * width
    depth = max(0.16, cowl[1] - edge)
    # Up to the bonnet, or daylight shows between the two.
    cowl = (max(cowl[0], shell(edge + depth, 1)[1] - 0.012), cowl[1])
    shelf = [(cowl[0], edge + depth), (lerp(cowl[0], top, 0.7), edge + depth * 0.62), (top, edge + depth * 0.30), (top - 0.010, edge + 0.045),
             (top - 0.045, edge), (top - 0.12, edge - 0.015), (top - 0.30, edge + 0.005), (top - 0.60, edge + 0.065)]
    part.grid([[(q * reach(f), h, f) for q in (lerp(-1, 1, i / 16) for i in range(17))] for h, f in shelf], "carbon")
    face = lambda h: edge + 0.012 - (top - 0.045 - h) * 0.12  # just proud of the dash front, facing the driver
    trim = lambda h0, h1, x0, x1, kind, lift=0.006: part.grid([[(x, h, face(h) - 0.020 - lift) for x in (x0, x1)] for h in (h0, h1)], kind)
    wide = reach(edge)
    hood = lambda half, rise, bend: part.grid(
        [[(ex + x, top + rise - bend * abs(x / half) ** 3 + dh, f) for x in (lerp(-half, half, i / 12) for i in range(13))]
         for dh, f in ((-0.05, edge + 0.165), (0.0, edge + 0.085), (0.0, edge - 0.055), (-0.012, edge - 0.055), (-0.012, edge + 0.065))], "carbon")

    def dial(x, h, r, f, ticks=7, needle=0.35):
        """A small round gauge leaning back towards the eye: rim, face, ticks and a needle."""
        spin_f(part, [(0.09, r * 1.0), (-0.012, r * 1.14), (-0.012, r), (0.002, r * 0.98), (0.002, 0.001)], (x, h, f), "carbon", 20)
        spin_f(part, [(-0.0125, r * 1.14), (-0.0135, r * 1.06), (-0.0125, r)], (x, h, f), "chrome", 20)
        ray = lambda a, kind, points: part.poly([(x - q * math.cos(a) * r + w * math.sin(a), h + q * math.sin(a) * r + w * math.cos(a), f - 0.0015) for q, w in points], kind)
        for k in range(ticks):
            ray(math.radians(lerp(225, -45, k / (ticks - 1))), "light", ((0.66, -0.0014), (0.90, -0.0014), (0.90, 0.0014), (0.66, 0.0014)))
        ray(math.radians(lerp(225, -45, needle)), "lamp", ((-0.15, -0.0018), (0.80, -0.0008), (0.80, 0.0008), (-0.15, 0.0018)))

    display(part, ex, top, edge)
    # Cheeks either side of the glass, so it sits in the dash rather than on it.
    for side in (1, -1):
        part.prism([(top - 0.100, edge - 0.030), (top + 0.020, edge + 0.004), (top + 0.020, edge + 0.050), (top - 0.100, edge + 0.050)], ex + side * 0.167, ex + side * 0.182, "metal" if dash == "triple" else "carbon")
    console = lambda x0, x1, h0, h1: part.prism([(h0, edge - 0.040), (h1, edge - 0.012), (h1, edge + 0.010), (h0, edge + 0.010)], x0, x1, "carbon")
    on = lambda h, h0, h1: edge - 0.0415 + (h - h0) / (h1 - h0) * 0.028
    if dash == "twin":
        hood(0.205, 0.055, 0.035)
        console(-0.150, 0.110, top - 0.215, top - 0.070)
        for k in range(3):  # heater knobs
            spin_f(part, [(0.03, 0.021), (-0.012, 0.019), (-0.014, 0.001)], (-0.095 + k * 0.075, top - 0.175, edge - 0.030), "metal", 14)
        for k in range(3):
            part.grid([[(x, h, on(h, top - 0.215, top - 0.070) - 0.001) for x in (-0.12, 0.01 + 0.03 * k)] for h in (top - 0.095 - k * 0.018, top - 0.090 - k * 0.018)], "light")
    elif dash == "triple":
        hood(0.205, 0.050, 0.020)
        for k in range(3):
            dial(-0.02 + (k - 1) * 0.098, top + 0.024, 0.036, edge + 0.010, 7, 0.35 + 0.12 * k)
        console(-0.150, 0.110, top - 0.190, top - 0.075)
        for k in range(4):  # toggles
            part.prism([(top - 0.150, edge - 0.052), (top - 0.110, edge - 0.044), (top - 0.112, edge - 0.030), (top - 0.150, edge - 0.030)],
                       -0.118 + k * 0.058, -0.104 + k * 0.058, "chrome")
    elif dash == "slab":
        hood(0.195, 0.040, 0.012)
        console(-0.150, 0.105, top - 0.170, top + 0.026)
        for k in range(4):
            part.grid([[(x, h, on(h, top - 0.170, top + 0.026) - 0.001) for x in (-0.128, 0.03 - 0.04 * (k % 2))] for h in (top - 0.020 - k * 0.034, top - 0.014 - k * 0.034)], "light" if k else "neon")
    else:
        for x0, x1 in ((-wide * 0.95, ex - 0.182), (ex + 0.182, wide * 0.95)):
            part.prism([(top - 0.070, edge - 0.030), (top + 0.018, edge - 0.004), (top + 0.018, edge + 0.010), (top - 0.070, edge)], x0, x1, "carbon")
            part.grid([[(x, h, edge - 0.0315 + (h - top + 0.070) * 0.2955) for x in (lerp(x0, x1, i / 5) for i in range(6))] for h in (top + 0.004, top + 0.009)], "neon")
        for k in range(3):
            part.grid([[(x, h, edge - 0.0315 + (h - top + 0.070) * 0.2955) for x in (-0.14, 0.03 - 0.04 * k)] for h in (top - 0.018 - k * 0.018, top - 0.013 - k * 0.018)], "light")
    # Vents at both ends of the dash.
    if dash != "wall":
        for x in (wide * 0.86, -wide * 0.86, -wide * 0.45):
            trim(top - 0.125, top - 0.075, x - 0.055, x + 0.055, "carbon")
            for k in range(3):
                trim(top - 0.117 + k * 0.014, top - 0.113 + k * 0.014, x - 0.050, x + 0.050, "metal", 0.008)
    trim(top - 0.066, top - 0.060, -wide * 0.93, wide * 0.93, "accent", 0.002)
    return part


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
