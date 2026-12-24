"""Builds one car: public/models/cars/<name>.glb for the game and art/cars/<name>.blend to look at.

    blender -b --factory-startup -P tools/blender/build_car.py -- noctis [--preview artifacts/noctis]

--preview also renders Workbench stills onto one sheet, <prefix>.png; with --draft it does only that. The file gets the full model and a light one, "<name>_lod",
for opponents. tools/blender/cars/<name>.py must define build(density) returning (parts, extras):

    parts    body, front, rear, wheel; and for the driver's view, at full density only, cockpit
             (everything seen from the seat, bonnet included) and steering (centred on its own hub)
    extras   track     half the distance between the wheels
             exhaust   [x, h, f] of the boost flame
             driver    [x, h, f] of the driver's eye      bonnet   [x, h, f] of the bonnet camera
             steering  [x, h, f, tilt in degrees] of the steering wheel

and may define COLOURS, the "#rrggbb" of paint and accent for the stills.
"""
import importlib
import math
import os
import sys
from pathlib import Path

import bpy
import zstandard
from mathutils import Matrix, Vector

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
sys.path[:0] = [str(HERE), str(HERE / "cars")]
import carkit  # noqa: E402

# The cars are drawn with their springs unloaded, axles at -0.56. In the game the weight of the car presses
# the wheels up to -0.473, so everything else goes into the GLB that much higher and lands where it was drawn.
# That is where the wheels stay once a car has stood for a few seconds; a landing or a hard knock can press
# them up to -0.400 for a moment, and the arches leave room for it.
SAG = 0.087

args = sys.argv[sys.argv.index("--") + 1:]
name = args[0]
bpy.ops.wm.read_factory_settings(use_empty=True)
car = importlib.import_module(name)


def make(node, density, suffix):
    parts, extras = car.build(density)
    for part in parts:
        part.name += suffix
    return carkit.assemble(node, parts, extras)


def ride(root, by):
    """Moves all of a car but its wheels (and the steering wheel, which hangs on an extra) up or down."""
    for part in root.children:
        if part.name.split("_")[0] not in ("wheel", "steering"):
            part.data.transform(Matrix.Translation((0, 0, by)))
    for key in ("exhaust", "driver", "bonnet", "steering"):
        x, h, *rest = root[key]
        root[key] = [x, h + by, *rest]


draft = "--draft" in args
lod = None if draft else make(name + "_lod", 0.5, "_lod")
full = make(name, 1.0, "")
out = ROOT / "public" / "models" / "cars" / f"{name}.glb"
if not draft:
    for root in (lod, full):
        ride(root, SAG)
    bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB", export_extras=True, export_yup=True, export_apply=True,
                              export_texcoords=False, export_materials="EXPORT", export_animations=False)
    for root in (lod, full):
        ride(root, -SAG)
    print("wrote", out, out.stat().st_size // 1024, "KB")

# For whoever opens the .blend: the light model out of the way, and all four wheels on the car.
for obj in [] if draft else [lod, *lod.children]:
    obj.hide_set(True)
    obj.hide_render = True
hub = next(o for o in full.children if o.name == "wheel")
for side in (1, -1):
    for f in (carkit.AXLE_FRONT, carkit.AXLE_REAR):
        copy = bpy.data.objects.new("preview-wheel", hub.data)
        copy.location = carkit.P(side * full["track"], carkit.AXLE_H, f)
        copy.rotation_euler.z = 0 if side > 0 else math.pi
        bpy.context.scene.collection.objects.link(copy)
for obj in full.children:
    if obj.name in ("wheel", "cockpit", "steering"):
        obj.hide_render = True
        obj.hide_set(True)
# A .blend remembers where it was saved and where the file browser stood, user name and all, and this
# repository is public. Save it somewhere neutral, blank the user name (same length, so every offset
# in the file holds), and compress it the way Blender does.
if not draft:
    bpy.context.preferences.filepaths.save_version = 0
    neutral = Path(os.environ.get("PUBLIC", "/tmp")) / f"{name}.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(neutral), compress=False)
    user = Path.home().name.encode()
    data = neutral.read_bytes().replace(user, b"x" * len(user))
    neutral.unlink()
    (ROOT / "art" / "cars" / f"{name}.blend").write_bytes(zstandard.ZstdCompressor(level=9).compress(data))

if "--preview" in args:
    import numpy
    prefix = Path(args[args.index("--preview") + 1]).resolve()
    for kind, colour in zip(("paint", "accent"), getattr(car, "COLOURS", ())):
        srgb = [int(colour[i:i + 2], 16) / 255 for i in (1, 3, 5)]
        carkit.material(kind).diffuse_color = (*(c / 12.92 if c < 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb), 1)
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    W, H = 720, 400
    scene.render.resolution_x, scene.render.resolution_y = W, H
    shading = scene.display.shading
    shading.light, shading.color_type, shading.show_cavity = "STUDIO", "MATERIAL", True
    shading.show_specular_highlight = True
    scene.view_settings.view_transform = "Standard"
    scene.world = bpy.data.worlds.new("w")
    scene.world.color = (0.35, 0.37, 0.42)
    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    scene.collection.objects.link(camera)
    scene.camera = camera
    shots = []

    def shoot(at, target, lens):
        camera.data.lens, camera.data.clip_start = lens, 0.05
        camera.location = carkit.P(*at)
        camera.rotation_euler = (Vector(carkit.P(*target)) - camera.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = f"{prefix}-shot.png"
        bpy.ops.render.render(write_still=True)
        image = bpy.data.images.load(scene.render.filepath)
        shots.append(numpy.array(image.pixels[:], dtype="f4").reshape(H, W, 4))
        bpy.data.images.remove(image)
        os.remove(scene.render.filepath)

    tall = max((part.matrix_world @ v.co).z for part in full.children if part.name == "body" for v in part.data.vertices)
    middle = (0, min(-0.30, -0.62 + tall * 0.5) if tall < 0.8 else 0.0, -0.05)
    for at in ((4.4, 0.6, 6.4), (8.4, 0.0, -0.05), (-4.0, 1.3, -6.6)):
        shoot(at, middle, 48)
    shoot((0, 0.1, 8.0), middle, 60)
    eye = full["bonnet"]
    shoot(eye, (eye[0], eye[1] - 0.55, eye[2] + 10), 22)
    # From the driver's seat: the cockpit on its own, which is what the game shows in that view.
    for obj in scene.objects:
        obj.hide_render = obj.name not in ("cockpit", "steering", "camera")
    x, h, f, tilt = full["steering"]
    column = bpy.data.objects["steering"]
    column.location = carkit.P(x, h, f)
    column.rotation_euler.x = math.radians(-tilt)
    eye = full["driver"]
    shoot(eye, (eye[0], eye[1] - 0.10, eye[2] + 10), 16)
    rows = [numpy.concatenate(shots[i:i + 2], axis=1) for i in (4, 2, 0)]  # Blender's rows run bottom to top
    sheet = bpy.data.images.new("sheet", W * 2, H * 3)
    sheet.pixels.foreach_set(numpy.concatenate(rows).ravel())
    sheet.filepath_raw, sheet.file_format = f"{prefix}.png", "PNG"
    sheet.save()
