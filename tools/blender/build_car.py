"""Builds one car: public/models/cars/<name>.glb for the game and art/cars/<name>.blend to look at.

    blender -b --factory-startup -P tools/blender/build_car.py -- noctis [--preview artifacts/noctis]

--preview also renders Workbench stills. The file gets the full model and a light one, "<name>_lod",
for opponents. tools/blender/cars/<name>.py must define build(density) returning (parts, extras):

    parts    body, front, rear, wheel; and for the driver's view, at full density only, cockpit
             (everything seen from the seat, bonnet included) and steering (centred on its own hub)
    extras   track     half the distance between the wheels
             exhaust   [x, h, f] of the boost flame
             driver    [x, h, f] of the driver's eye      bonnet   [x, h, f] of the bonnet camera
             steering  [x, h, f, tilt in degrees] of the steering wheel
"""
import importlib
import math
import os
import sys
from pathlib import Path

import bpy
import zstandard
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
sys.path[:0] = [str(HERE), str(HERE / "cars")]
import carkit  # noqa: E402

args = sys.argv[sys.argv.index("--") + 1:]
name = args[0]
bpy.ops.wm.read_factory_settings(use_empty=True)
car = importlib.import_module(name)


def make(node, density, suffix):
    parts, extras = car.build(density)
    for part in parts:
        part.name += suffix
    return carkit.assemble(node, parts, extras)


lod = make(name + "_lod", 0.5, "_lod")
full = make(name, 1.0, "")
out = ROOT / "public" / "models" / "cars" / f"{name}.glb"
bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB", export_extras=True, export_yup=True, export_apply=True,
                          export_texcoords=False, export_materials="EXPORT", export_animations=False)
print("wrote", out, out.stat().st_size // 1024, "KB")

# For whoever opens the .blend: the light model out of the way, and all four wheels on the car.
lod.hide_set(True)
for obj in lod.children:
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
bpy.context.preferences.filepaths.save_version = 0
neutral = Path(os.environ.get("PUBLIC", "/tmp")) / f"{name}.blend"
bpy.ops.wm.save_as_mainfile(filepath=str(neutral), compress=False)
user = Path.home().name.encode()
data = neutral.read_bytes().replace(user, b"x" * len(user))
neutral.unlink()
(ROOT / "art" / "cars" / f"{name}.blend").write_bytes(zstandard.ZstdCompressor(level=9).compress(data))

if "--preview" in args:
    prefix = Path(args[args.index("--preview") + 1]).resolve()
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.render.resolution_x, scene.render.resolution_y = 1100, 620
    shading = scene.display.shading
    shading.light, shading.color_type, shading.show_cavity = "STUDIO", "MATERIAL", True
    shading.show_specular_highlight = True
    scene.world = bpy.data.worlds.new("w")
    scene.world.color = (0.35, 0.37, 0.42)
    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    camera.data.lens = 55
    scene.collection.objects.link(camera)
    scene.camera = camera
    target = Vector(carkit.P(0, -0.42, 0))
    for view, at in {"front": (4.4, 0.6, 6.4), "rear": (-4.0, 1.3, -6.6), "side": (8.2, 0.0, 0.0), "chase": (0, 2.2, -8.4)}.items():
        camera.location = carkit.P(*at)
        camera.rotation_euler = (target - camera.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = f"{prefix}-{view}.png"
        bpy.ops.render.render(write_still=True)

    # From the driver's seat: the cockpit on its own, which is what the game shows in that view.
    for obj in scene.objects:
        obj.hide_render = obj.name not in ("cockpit", "steering", "camera")
    x, h, f, tilt = full["steering"]
    column = bpy.data.objects["steering"]
    column.location = carkit.P(x, h, f)
    column.rotation_euler.x = math.radians(-tilt)
    eye = full["driver"]
    camera.data.lens, camera.data.clip_start = 20, 0.05
    camera.location = carkit.P(*eye)
    camera.rotation_euler = (Vector(carkit.P(eye[0], eye[1] - 0.7, eye[2] + 9)) - camera.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = f"{prefix}-driver.png"
    bpy.ops.render.render(write_still=True)
