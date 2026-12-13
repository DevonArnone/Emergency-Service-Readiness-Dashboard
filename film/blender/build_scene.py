"""The film's 3D plates: Fairfax County at night, built from the committed county GIS and the seeded story.

    blender -b -P film/blender/build_scene.py -- [--frames 0-345] [--still 150] [--out DIR] [--samples 32] [--save x.blend]

Inputs: dashboard/public/maps/fairfax-command-map.json (county, roads, streams), film/data/story.json
(stations, the fire, the gap) and film/data/camera.json (the live map's camera, written by the capture
step; without it the match camera is computed from film/data/match.json for a full-frame map).

Space: one Blender unit is one kilometre of Web Mercator, the same space MapLibre and deck.gl draw in, so
column sizes and the camera can be copied from the app. Columns follow GeoMap.tsx: hexagons of radius
620 m, 650 m tall per assigned unit, both in metres at the station's latitude.
"""
import json
import math
import re
import sys
from pathlib import Path

import bpy
from mathutils import Euler, Vector

ROOT = Path(__file__).resolve().parents[2]
FPS = 30
R_EARTH = 6378137.0

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
opts = {"frames": None, "still": None, "out": str(ROOT / "film/stage/plates"), "samples": "32", "save": None, "pct": "100"}
for flag, value in zip(argv[::2], argv[1::2]):
    opts[flag.lstrip("-")] = value

geo = json.loads((ROOT / "dashboard/public/maps/fairfax-command-map.json").read_text())
story = json.loads((ROOT / "film/data/story.json").read_text())
match = json.loads((ROOT / "film/data/match.json").read_text())
camera_file = ROOT / "film/data/camera.json"
captured = json.loads(camera_file.read_text()) if camera_file.exists() else None

# ---------------------------------------------------------------- projection
T = geo["projection"]["transform"]
sx0, sy0, sx1, sy1 = geo["projection"]["sourceBounds"]
ORIGIN = ((sx0 + sx1) / 2, (sy0 + sy1) / 2)


def merc(lon, lat):
    return R_EARTH * math.radians(lon), R_EARTH * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


def lonlat(lon, lat, z=0.0):
    x, y = merc(lon, lat)
    return Vector(((x - ORIGIN[0]) / 1000, (y - ORIGIN[1]) / 1000, z))


def svg(x, y, z=0.0):
    mx, my = (x - T["translateX"]) / T["scale"], (T["translateY"] - y) / T["scale"]
    return Vector(((mx - ORIGIN[0]) / 1000, (my - ORIGIN[1]) / 1000, z))


def mercator_scale(lat):
    return 1 / math.cos(math.radians(lat))


def subpaths(d):
    paths, current = [], None
    for token in re.findall(r"[MLZ]|-?\d*\.?\d+(?:e-?\d+)?", d):
        if token == "M":
            current = {"points": [], "closed": False, "pending": []}
            paths.append(current)
        elif token == "L":
            pass
        elif token == "Z":
            current["closed"] = True
        else:
            current["pending"].append(float(token))
            if len(current["pending"]) == 2:
                current["points"].append(tuple(current["pending"]))
                current["pending"] = []
    return [(p["points"], p["closed"]) for p in paths if len(p["points"]) >= 2]


# ---------------------------------------------------------------- easing (cubic-bezier, as in CSS and timeline.ts)
def bezier(x1, y1, x2, y2):
    def at(t, a, b):
        return 3 * a * t * (1 - t) ** 2 + 3 * b * t ** 2 * (1 - t) + t ** 3

    def solve(x):
        lo, hi = 0.0, 1.0
        for _ in range(40):
            mid = (lo + hi) / 2
            if at(mid, x1, x2) < x:
                lo = mid
            else:
                hi = mid
        return at((lo + hi) / 2, y1, y2)
    return solve


EASE = {
    "linear": lambda t: t,
    "snap": bezier(0.2, 0, 0, 1),        # something matters
    "settle": bezier(0.3, 0, 0.1, 1),    # the move lands, then holds
    "drift": bezier(0.45, 0, 0.55, 1),   # attention wandering
    "pen": bezier(0.25, 0.1, 0.25, 1),   # lines drawing
}

# ---------------------------------------------------------------- scene reset
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = FPS
scene.render.resolution_x, scene.render.resolution_y = 1920, 1080
scene.render.resolution_percentage = int(opts["pct"])
scene.frame_start, scene.frame_end = 0, 750
for engine in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"):
    try:
        scene.render.engine = engine
        break
    except TypeError:
        continue
scene.eevee.taa_render_samples = int(opts["samples"])
scene.view_settings.view_transform = "Standard"
scene.view_settings.look = "None"
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGB"
scene.render.image_settings.compression = 15

world = bpy.data.worlds.new("Night")
scene.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.004, 0.005, 0.007, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 1.0


def hexcolor(value, alpha=1.0):
    value = value.lstrip("#")
    srgb = [int(value[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    linear = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb]
    return (*linear, alpha)


# DESIGN.md stage tokens.
C = {
    "land": "#14181e", "bg": "#0c0f13", "ink2": "#a3adba", "quiet": "#5c6674", "rule": "#29303a",
    "ok": "#3fcf8e", "warn": "#f2a93b", "bad": "#f2605f", "cobalt": "#6f97ff", "dark": "#1f242c", "slate": "#2f4a68",
}


def material(name, base, emit=None, strength=0.0, rough=0.6, alpha=None):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = hexcolor(base)
    bsdf.inputs["Roughness"].default_value = rough
    if emit:
        bsdf.inputs["Emission Color"].default_value = hexcolor(emit)
        bsdf.inputs["Emission Strength"].default_value = strength
    return mat


def key(target, path, frame, value, interp="BEZIER", easing="AUTO", index=-1):
    """Key one property; the interpolation and easing apply to the segment that starts at this key."""
    setattr(target, path, value)
    target.keyframe_insert(path, frame=frame, index=index)
    data = target.id_data.animation_data
    if not data or not data.action:
        return
    for fcurve in _fcurves(data.action):
        if not fcurve.data_path.endswith(path):
            continue
        for point in fcurve.keyframe_points:
            if abs(point.co.x - frame) < 1e-6:
                point.interpolation = interp
                if easing != "AUTO":
                    point.easing = easing


def _fcurves(action):
    # Blender 5 stores F-curves in layered action channelbags.
    if hasattr(action, "fcurves") and len(getattr(action, "fcurves", [])):
        return list(action.fcurves)
    curves = []
    for layer in getattr(action, "layers", []):
        for strip in layer.strips:
            for bag in getattr(strip, "channelbags", []):
                curves.extend(bag.fcurves)
    return curves


def curve_object(name, paths, bevel, z, closed_fill=False, extrude=0.0, dim="3D"):
    data = bpy.data.curves.new(name, "CURVE")
    data.dimensions = "2D" if closed_fill else dim
    if closed_fill:
        data.fill_mode = "BOTH"
        data.extrude = extrude
    data.bevel_depth = bevel
    data.bevel_resolution = 0
    for points, closed in paths:
        spline = data.splines.new("POLY")
        spline.points.add(len(points) - 1)
        for point, (x, y) in zip(spline.points, points):
            v = svg(x, y, 0)
            point.co = (v.x, v.y, 0, 1)
        spline.use_cyclic_u = closed or closed_fill
    obj = bpy.data.objects.new(name, data)
    obj.location.z = z
    scene.collection.objects.link(obj)
    return obj


# ---------------------------------------------------------------- the county
county_paths = subpaths(geo["layers"]["county"]["path"])
SLAB = 0.12
slab = curve_object("County", county_paths, 0, -SLAB, closed_fill=True, extrude=SLAB)
slab.data.materials.append(material("Land", C["land"], rough=0.55))

ground = bpy.data.objects.new("Ground", bpy.data.meshes.new("Ground"))
ground.data.from_pydata([(-400, -400, 0), (400, -400, 0), (400, 400, 0), (-400, 400, 0)], [], [(0, 1, 2, 3)])
ground.location.z = -SLAB - 0.002
ground.data.materials.append(material("Ground", C["bg"], rough=1.0))
scene.collection.objects.link(ground)

# The outline traces itself on: 0.0–1.2 s.
outline = curve_object("Outline", [(p, True) for p, _ in county_paths], 0.03, 0.012)
outline_mat = material("Outline", C["ink2"], C["ink2"], 0.9)
outline.data.materials.append(outline_mat)
outline.data.bevel_factor_mapping_end = "SPLINE"
key(outline.data, "bevel_factor_end", 0, 0.0, "BEZIER")
key(outline.data, "bevel_factor_end", 36, 1.0)


def fade_in(mat, start, end, strength):
    socket = mat.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"]
    key(socket, "default_value", start, 0.0)
    key(socket, "default_value", end, strength)
    return socket


# Roads come up like a city from a night flight (1.5 s), streams after them, fainter.
streets = geo["layers"]["streets"]
roads = curve_object("Roads", subpaths(geo["layers"]["majorRoads"]["path"]) + subpaths(streets["freeway"]), 0.018, 0.006)
roads_mat = material("Roads", C["dark"], C["quiet"], 0.0)
roads.data.materials.append(roads_mat)
fade_in(roads_mat, 42, 78, 1.1)

arterial = curve_object("Arterial", subpaths(streets["arterial"]), 0.009, 0.005)
arterial_mat = material("Arterial", C["dark"], C["rule"], 0.0)
arterial.data.materials.append(arterial_mat)
fade_in(arterial_mat, 50, 96, 1.4)

streams = curve_object("Streams", subpaths(geo["layers"]["streams"]["path"]), 0.008, 0.004)
streams_mat = material("Streams", C["dark"], C["slate"], 0.0)
streams.data.materials.append(streams_mat)
fade_in(streams_mat, 62, 105, 0.9)

# ---------------------------------------------------------------- stations
stations = {row["station_id"]: row for row in story["stations"]}
fire = story["fire"]
gap = story["gap"]
fire_station = stations[fire["station_id"]]
leaving = [unit["call_sign"] for unit in fire["units"] if unit["home"] == fire["station_id"]]
county_mid = Vector((0, 0, 0))
far = max((lonlat(s["lon"], s["lat"]) - county_mid).length for s in stations.values())
segment_mats = {}


def hexagon(name, radius, height, z0):
    mesh = bpy.data.meshes.new(name)
    ring = [(radius * math.cos(math.radians(60 * i)), radius * math.sin(math.radians(60 * i))) for i in range(6)]
    verts = [(x, y, z0) for x, y in ring] + [(x, y, z0 + height) for x, y in ring]
    faces = [tuple(range(5, -1, -1)), tuple(range(6, 12))] + [(i, (i + 1) % 6, 6 + (i + 1) % 6, 6 + i) for i in range(6)]
    mesh.from_pydata(verts, [], faces)
    return mesh


RISE_START, RISE_SPREAD, RISE_LEN = 75, 48, 20
for station in stations.values():
    base = lonlat(station["lon"], station["lat"])
    k = mercator_scale(station["lat"])
    radius, unit_height, gap_h = 0.62 * k, 0.65 * k, 0.05
    pivot = bpy.data.objects.new(f"{station['station_id']}", None)
    pivot.location = base
    scene.collection.objects.link(pivot)
    color = C["ok"] if station["condition"] == "normal" else C["warn"] if station["condition"] == "attention" else C["bad"]
    # Units leave from the top of the stack, so the ones going to the fire sit above the one that stays.
    order = [u for u in station["units"] if u not in leaving] + [u for u in station["units"] if u in leaving]
    for index, call_sign in enumerate(order):
        segment = bpy.data.objects.new(f"{station['station_id']}-{call_sign}", hexagon(call_sign, radius, unit_height - gap_h, index * unit_height))
        segment.parent = pivot
        scene.collection.objects.link(segment)
        mat = material(f"{station['station_id']}-{call_sign}", color, color, 1.25, rough=0.35)
        segment.data.materials.append(mat)
        segment_mats[(station["station_id"], call_sign)] = mat
    # A ripple from the middle of the county outward.
    start = RISE_START + round(RISE_SPREAD * (base - county_mid).length / far)
    pivot.scale = (1, 1, 0.001)
    key(pivot, "scale", start, (1, 1, 0.001), "EXPO", "EASE_OUT")
    key(pivot, "scale", start + RISE_LEN, (1, 1, 1))


def set_emission(mat, frame, color, strength, base=None, span=6):
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    for socket, value in ((bsdf.inputs["Emission Color"], hexcolor(color)), (bsdf.inputs["Emission Strength"], strength), (bsdf.inputs["Base Color"], hexcolor(base or color))):
        key(socket, "default_value", frame - span, socket.default_value[:] if hasattr(socket.default_value, "__len__") else socket.default_value)
        key(socket, "default_value", frame, value)


# ---------------------------------------------------------------- the fire and the units that go to it
FIRE_AT = 180
fire_pos = lonlat(fire["lon"], fire["lat"], 0.15)
bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=0.55, location=fire_pos)
ember = bpy.context.object
ember.name = "Fire"
ember_mat = material("Fire", C["bad"], C["bad"], 0.0, rough=0.4)
ember.data.materials.append(ember_mat)
glow = ember_mat.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"]
key(glow, "default_value", FIRE_AT - 1, 0.0)
key(glow, "default_value", FIRE_AT + 4, 14.0, "EXPO", "EASE_OUT")
key(glow, "default_value", FIRE_AT + 26, 4.0)
ember.scale = (0.001,) * 3
key(ember, "scale", FIRE_AT - 1, (0.001,) * 3, "EXPO", "EASE_OUT")
key(ember, "scale", FIRE_AT + 8, (1.5,) * 3, "SINE", "EASE_IN_OUT")
key(ember, "scale", FIRE_AT + 22, (1.0,) * 3)

bpy.ops.mesh.primitive_torus_add(major_radius=1.0, minor_radius=0.025, major_segments=96, minor_segments=8, location=(fire_pos.x, fire_pos.y, 0.02))
pulse = bpy.context.object
pulse.name = "Pulse"
pulse_mat = material("Pulse", C["bad"], C["bad"], 0.0)
pulse.data.materials.append(pulse_mat)
pulse.scale = (0.2, 0.2, 1)
key(pulse, "scale", FIRE_AT, (0.2, 0.2, 1), "EXPO", "EASE_OUT")
key(pulse, "scale", FIRE_AT + 40, (2.6, 2.6, 1))
pulse_glow = pulse_mat.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"]
key(pulse_glow, "default_value", FIRE_AT - 1, 0.0)
key(pulse_glow, "default_value", FIRE_AT + 3, 6.0)
key(pulse_glow, "default_value", FIRE_AT + 40, 0.0)

arc_mat = material("Arc", C["cobalt"], C["cobalt"], 5.0, rough=0.3)
departures = {}
ARC_START, ARC_STAGGER, ARC_LEN = 204, 11, 22
for order_index, unit in enumerate(sorted(fire["units"], key=lambda u: (u["home"] != fire["station_id"], u["call_sign"]))):
    home = stations[unit["home"]]
    a = lonlat(home["lon"], home["lat"], 0.1)
    b = lonlat(fire["lon"], fire["lat"], 0.1)
    span = (b - a).length
    lift = 0.35 * span + 0.35 * order_index
    data = bpy.data.curves.new(f"Arc-{unit['call_sign']}", "CURVE")
    data.dimensions = "3D"
    data.bevel_depth = 0.045
    data.bevel_resolution = 2
    data.resolution_u = 48
    spline = data.splines.new("BEZIER")
    spline.bezier_points.add(1)
    p0, p1 = spline.bezier_points
    p0.co, p1.co = a, b
    up = Vector((0, 0, lift * 1.33))
    p0.handle_left, p0.handle_right = a - (b - a) * 0.1, a + (b - a) * 0.25 + up
    p1.handle_left, p1.handle_right = b - (b - a) * 0.25 + up, b + (b - a) * 0.1
    arc = bpy.data.objects.new(data.name, data)
    scene.collection.objects.link(arc)
    data.materials.append(arc_mat)
    # The commander comes from further away and leaves last, after the Station 15 companies.
    start = ARC_START + order_index * ARC_STAGGER + (24 if unit["home"] != fire["station_id"] else 0)
    length = ARC_LEN if span < 6 else 34
    key(data, "bevel_factor_end", start - 1, 0.0, "BEZIER")
    key(data, "bevel_factor_end", start + length, 1.0)
    departures[unit["call_sign"]] = start

# Each company that leaves quarters goes dark in the stack; the column keeps its height (still assigned).
for call_sign, start in departures.items():
    mat = segment_mats.get((fire["station_id"], call_sign))
    if mat:
        set_emission(mat, start + 4, C["rule"], 0.5, base=C["dark"], span=8)

# ---------------------------------------------------------------- the area the fire emptied
def voronoi_cell(site, others, bounds):
    poly = [Vector((bounds[0], bounds[1], 0)), Vector((bounds[2], bounds[1], 0)), Vector((bounds[2], bounds[3], 0)), Vector((bounds[0], bounds[3], 0))]
    for other in others:
        mid = (site + other) / 2
        normal = other - site
        clipped = []
        for i, p in enumerate(poly):
            q = poly[(i + 1) % len(poly)]
            dp, dq = (p - mid).dot(normal), (q - mid).dot(normal)
            if dp <= 0:
                clipped.append(p)
            if dp * dq < 0:
                clipped.append(p + (q - p) * (dp / (dp - dq)))
        poly = clipped
    return poly


sites = {sid: lonlat(s["lon"], s["lat"]) for sid, s in stations.items()}
cell = voronoi_cell(sites[fire["station_id"]], [v for k_, v in sites.items() if k_ != fire["station_id"]], (-60, -60, 60, 60))
cell_mesh = bpy.data.meshes.new("Area")
cell_mesh.from_pydata([(p.x, p.y, -0.3) for p in cell] + [(p.x, p.y, 0.008) for p in cell], [],
                      [tuple(range(len(cell) - 1, -1, -1)), tuple(range(len(cell), 2 * len(cell)))] + [(i, (i + 1) % len(cell), len(cell) + (i + 1) % len(cell), len(cell) + i) for i in range(len(cell))])
area = bpy.data.objects.new("Area", cell_mesh)
scene.collection.objects.link(area)
clip = slab.copy()
clip.data = slab.data.copy()
clip.data.extrude = SLAB + 0.004
clip.location.z = -SLAB + 0.004
scene.collection.objects.link(clip)
bpy.context.view_layer.objects.active = clip
bpy.ops.object.select_all(action="DESELECT")
clip.select_set(True)
bpy.ops.object.convert(target="MESH")
boolean = area.modifiers.new("Clip", "BOOLEAN")
boolean.operation = "INTERSECT"
boolean.object = clip
bpy.context.view_layer.objects.active = area
bpy.ops.object.modifier_apply(modifier="Clip")
bpy.data.objects.remove(clip)

hatch = bpy.data.materials.new("Hatch")
hatch.use_nodes = True
if hasattr(hatch, "surface_render_method"):
    hatch.surface_render_method = "BLENDED"
nodes, links = hatch.node_tree.nodes, hatch.node_tree.links
nodes.clear()
out = nodes.new("ShaderNodeOutputMaterial")
coord = nodes.new("ShaderNodeTexCoord")
mapping = nodes.new("ShaderNodeMapping")
mapping.inputs["Rotation"].default_value = (0, 0, math.radians(45))
wave = nodes.new("ShaderNodeTexWave")
wave.wave_profile = "SAW"
wave.inputs["Scale"].default_value = 1.6
wave.inputs["Distortion"].default_value = 0
ramp = nodes.new("ShaderNodeValToRGB")
ramp.color_ramp.interpolation = "CONSTANT"
ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = 0.0, 0.78
ramp.color_ramp.elements[0].color, ramp.color_ramp.elements[1].color = (0, 0, 0, 1), (1, 1, 1, 1)
emission = nodes.new("ShaderNodeEmission")
emission.inputs["Color"].default_value = hexcolor(C["warn"])
transparent = nodes.new("ShaderNodeBsdfTransparent")
mix = nodes.new("ShaderNodeMixShader")
opacity = nodes.new("ShaderNodeMath")
opacity.operation = "MULTIPLY"
links.new(coord.outputs["Object"], mapping.inputs["Vector"])
links.new(mapping.outputs["Vector"], wave.inputs["Vector"])
links.new(wave.outputs["Fac"], ramp.inputs["Fac"])
links.new(ramp.outputs["Color"], opacity.inputs[0])
links.new(opacity.outputs[0], mix.inputs["Fac"])
links.new(transparent.outputs[0], mix.inputs[1])
links.new(emission.outputs[0], mix.inputs[2])
links.new(mix.outputs[0], out.inputs["Surface"])
emission.inputs["Strength"].default_value = 0.9
TURN = 262
key(opacity.inputs[1], "default_value", TURN, 0.0)
key(opacity.inputs[1], "default_value", TURN + 30, 0.55)
area.data.materials.clear()  # the boolean leaves the operand's slots behind
area.data.materials.append(hatch)

# The fix lands at 0:18.5 in the cut; by the coda the gap station reads green.
FIX_AT = 556
for (sid, _), mat in segment_mats.items():
    if sid == gap["station_id"] and stations[sid]["condition"] == "attention":
        set_emission(mat, FIX_AT, C["ok"], 1.25, span=10)

# ---------------------------------------------------------------- light
sun = bpy.data.objects.new("Key", bpy.data.lights.new("Key", "SUN"))
sun.data.energy = 0.8
sun.data.color = hexcolor("#c9d4ff")[:3]
sun.data.angle = math.radians(12)
sun.rotation_euler = Euler((math.radians(52), 0, math.radians(-140)))
scene.collection.objects.link(sun)
fill = bpy.data.objects.new("FireLight", bpy.data.lights.new("FireLight", "POINT"))
fill.location = fire_pos + Vector((0, 0, 0.6))
fill.data.color = hexcolor(C["bad"])[:3]
fill.data.shadow_soft_size = 0.4
scene.collection.objects.link(fill)
key(fill.data, "energy", FIRE_AT - 1, 0.0)
key(fill.data, "energy", FIRE_AT + 6, 400.0, "EXPO", "EASE_OUT")
key(fill.data, "energy", FIRE_AT + 30, 140.0)

# ---------------------------------------------------------------- camera, in MapLibre's terms
FOV = 2 * math.atan(0.5 / 1.5)  # MapLibre's default vertical field of view, 36.87 degrees
SCALE = 1.2                      # film pixels per CSS pixel (1600x900 CSS captured at 1920x1080)
if captured:
    canvas = captured["canvas"]  # CSS px rect of the map canvas inside the 1600x900 viewport
    match_center = captured["center"]
else:
    canvas = {"x": 0, "y": 0, "width": 1600, "height": 900}
    pts = [fire_station, stations[gap["station_id"]], {"lon": fire["lon"], "lat": fire["lat"]}]
    match_center = [sum(p["lon"] for p in pts) / 3, sum(p["lat"] for p in pts) / 3]
canvas_h_film = canvas["height"] * SCALE
angle_y = 2 * math.atan(math.tan(FOV / 2) * 1080 / canvas_h_film)
# Lens shift moves the view window, in units of the fitted (vertical) dimension: to put the map's centre
# at the canvas centre in the frame, the window moves the opposite way.
match_shift = (960 - (canvas["x"] + canvas["width"] / 2) * SCALE) / 1080, ((canvas["y"] + canvas["height"] / 2) * SCALE - 540) / 1080

cam = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera"))
scene.collection.objects.link(cam)
scene.camera = cam
cam.data.sensor_fit = "VERTICAL"
cam.data.angle_y = angle_y
cam.data.clip_start, cam.data.clip_end = 0.05, 2000


def pose(center, zoom, pitch, bearing):
    """Camera location and rotation for a MapLibre view (center lon/lat, zoom, pitch, bearing in degrees)."""
    ppm = 512 * 2 ** zoom / (2 * math.pi * R_EARTH)  # CSS px per Mercator metre
    distance = 1.5 * canvas["height"] / ppm / 1000    # km; MapLibre: 0.5 / tan(fov / 2) * height
    target = lonlat(*center)
    p, b = math.radians(pitch), math.radians(bearing)
    back = Vector((-math.sin(b), -math.cos(b), 0)) * distance * math.sin(p)
    location = target + back + Vector((0, 0, distance * math.cos(p)))
    return location, Euler((p, 0, -b))


county_center = [(geo["projection"]["geographicBounds"][0] + geo["projection"]["geographicBounds"][2]) / 2,
                 (geo["projection"]["geographicBounds"][1] + geo["projection"]["geographicBounds"][3]) / 2 - 0.03]
fire_center = [fire["lon"] + 0.01, fire["lat"] + 0.004]
M = (match_center, match["zoom"], match["pitch"], match["bearing"])
# (frame, center, zoom, pitch, bearing, easing into this key, shift 0..1 toward the match framing)
TRACK = [
    (0, county_center, 9.85, 60, -30, "linear", 0),
    (176, [county_center[0] + 0.02, county_center[1] + 0.01], 10.05, 57, -22, "linear", 0),   # Act I: slow dolly
    (186, [county_center[0] + 0.021, county_center[1] + 0.01], 10.06, 57, -21.8, "linear", 0),
    (246, fire_center, 11.15, 52, -20, "snap", 0.3),                                       # something matters
    (262, [fire_center[0] + 0.002, fire_center[1]], 11.2, 52, -19.6, "linear", 0.4),       # the stall
    (290, [(fire_center[0] + match_center[0]) / 2, (fire_center[1] + match_center[1]) / 2], 10.25, 50, -18.5, "drift", 0.7),  # attention leaves the fire
    (318, match_center, M[1], M[2], M[3], "settle", 1),                                    # and finds the quiet exception
    (345, match_center, M[1], M[2], M[3], "linear", 1),                                    # the match frame holds
    (620, [county_center[0] - 0.01, county_center[1] + 0.02], 9.95, 46, -12, "linear", 0),  # coda
    (750, [county_center[0] + 0.01, county_center[1] + 0.025], 10.02, 48, -6, "linear", 0),
]


def track_at(frame):
    for (f0, c0, z0, p0, b0, _, s0), (f1, c1, z1, p1, b1, ease, s1) in zip(TRACK, TRACK[1:]):
        if f0 <= frame <= f1:
            if 345 < frame < 620:
                return (c1, z1, p1, b1, s1)
            t = EASE[ease]((frame - f0) / (f1 - f0)) if f1 > f0 else 1
            lerp = lambda a, b: a + (b - a) * t
            return ([lerp(c0[0], c1[0]), lerp(c0[1], c1[1])], lerp(z0, z1), lerp(p0, p1), lerp(b0, b1), lerp(s0, s1))
    last = TRACK[-1]
    return (last[1], last[2], last[3], last[4], last[6])


for frame in range(0, 751):
    center, zoom, pitch, bearing, shift = track_at(frame)
    location, rotation = pose(center, zoom, pitch, bearing)
    cam.location, cam.rotation_euler = location, rotation
    cam.data.shift_x, cam.data.shift_y = match_shift[0] * shift, match_shift[1] * shift
    cam.keyframe_insert("location", frame=frame)
    cam.keyframe_insert("rotation_euler", frame=frame)
    cam.data.keyframe_insert("shift_x", frame=frame)
    cam.data.keyframe_insert("shift_y", frame=frame)

# Where every station lands on the match frame, for checking the cut against the live map.
scene.frame_set(330)
from bpy_extras.object_utils import world_to_camera_view  # noqa: E402
projected = {}
for sid, station in stations.items():
    v = world_to_camera_view(scene, cam, lonlat(station["lon"], station["lat"]))
    projected[sid] = [round(v.x * 1920, 1), round((1 - v.y) * 1080, 1)]
out_dir = Path(opts["out"])
out_dir.mkdir(parents=True, exist_ok=True)
(out_dir / "match_projection.json").write_text(json.dumps(projected))

# ---------------------------------------------------------------- render
if opts["save"]:
    bpy.ops.wm.save_as_mainfile(filepath=str(Path(opts["save"]).resolve()))
if opts["still"] is not None:
    frame = int(opts["still"])
    scene.frame_set(frame)
    scene.render.filepath = str(out_dir / f"f{frame:04d}.png")
    bpy.ops.render.render(write_still=True)
elif opts["frames"]:
    for chunk in opts["frames"].split(","):
        first, last = (int(n) for n in chunk.split("-"))
        scene.frame_start, scene.frame_end = first, last
        scene.render.filepath = str(out_dir / "f")
        bpy.ops.render.render(animation=True)
