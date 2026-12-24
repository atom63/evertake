"""Models the recorder in Blender and renders one picture of it, from the front, without perspective.

    python recorder.py <what> <out.png> [--part body|arm] [--pressed] [--no-plate] [--dark] [--samples 32] [--scale 100]

<what> is `d` (desktop), `m` (phone), `frame` (an empty screen block), `cta` (the wide red key) or `icon`.
Needs `pip install bpy` (Blender as a Python module). render.sh runs every picture the site uses.

x goes right, z up, and y away from the camera. The front face of a block is at y = 0, and one unit is a block of
layout.json: a key is 3.75 wide on the desktop recorder.
"""
import argparse
import json
import math
from pathlib import Path

import bpy  # first: it brings the two below

import bmesh
from mathutils import Matrix, Vector

cli = argparse.ArgumentParser()
cli.add_argument('what', choices=['d', 'm', 'frame', 'cta', 'icon'])
cli.add_argument('out')
cli.add_argument('--part', choices=['body', 'arm'])
cli.add_argument('--pressed', action='store_true')
cli.add_argument('--no-plate', action='store_true', help='leave out the plate behind the blocks')
cli.add_argument('--dark', action='store_true', help='icon: on a dark ground, with a silver arm')
cli.add_argument('--samples', type=int, default=32)
cli.add_argument('--scale', type=int, default=100, help='percent of the full size')
args = cli.parse_args()

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
DEPTH = 1.5  # of every block
groups = {'arm': [], 'body': []}
group = 'body'


# ---- materials -----------------------------------------------------------------------------------------------------


def material(name, color, metallic=0, roughness=0.4, bump=0, grain=60, coat=0):
    made = bpy.data.materials.new(name)
    made.use_nodes = True
    tree = made.node_tree
    bsdf = tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Coat Weight'].default_value = coat
    bsdf.inputs['Coat Roughness'].default_value = 0.08
    if bump:  # a fine blasted surface
        where = tree.nodes.new('ShaderNodeTexCoord')
        noise = tree.nodes.new('ShaderNodeTexNoise')
        noise.inputs['Scale'].default_value = grain
        bumps = tree.nodes.new('ShaderNodeBump')
        bumps.inputs['Strength'].default_value = bump
        bumps.inputs['Distance'].default_value = 0.01
        tree.links.new(where.outputs['Object'], noise.inputs['Vector'])
        tree.links.new(noise.outputs['Fac'], bumps.inputs['Height'])
        tree.links.new(bumps.outputs['Normal'], bsdf.inputs['Normal'])
    return made


SILVER = material('silver', (0.8, 0.795, 0.78), 0.55, 0.36, 0.1, 34)
GRAPHITE = material('graphite', (0.035, 0.035, 0.037), 0.3, 0.4, 0.18, 34)
KEY = material('key', (0.06, 0.06, 0.063), 0.1, 0.42, 0.12, 40)
BLACK = material('black', (0.016, 0.016, 0.017), 0.1, 0.4, 0.14, 40)
PIT = material('pit', (0.003, 0.003, 0.003), 0, 0.7)
GLASS = material('glass', (0.003, 0.003, 0.0035), 0, 0.1)
RED = material('red', (0.72, 0.014, 0.006), 0, 0.34, 0.05, 40, 0.25)
STEEL = material('steel', (0.62, 0.62, 0.61), 1, 0.3, 0.05, 40)
WHITE = material('white', (0.86, 0.86, 0.84), 0, 0.5)


# ---- outlines, as lists of (x, z) ----------------------------------------------------------------------------------


def arc(cx, cz, r, start, end, steps=20):
    turn = [math.radians(start + (end - start) * i / steps) for i in range(steps + 1)]
    return [(cx + r * math.cos(t), cz + r * math.sin(t)) for t in turn]


def circle(cx, cz, r):
    return arc(cx, cz, r, 0, 360, 160)[:-1]


CORNERS = ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270))


def rounded(cx, cz, w, h, r):
    """A rounded rectangle. `r` is one radius, or four: top right, top left, bottom left, bottom right."""
    radii = r if isinstance(r, tuple) else (r,) * 4
    points = []
    for (sx, sz, start), q in zip(CORNERS, radii):
        points += arc(cx + sx * (w / 2 - q), cz + sz * (h / 2 - q), q, start, start + 90)
    return points


def rounded_dense(cx, cz, w, h, r):
    """The same with points along the straight sides too, for faces that curve."""
    corner = []
    for sx, sz, start in CORNERS:
        corner += arc(cx + sx * (w / 2 - r), cz + sz * (h / 2 - r), r, start, start + 90, 24)
    points = []
    for k, a in enumerate(corner):
        b = corner[(k + 1) % len(corner)]
        n = 16 if k % 25 == 24 else 1
        points += [(a[0] + (b[0] - a[0]) * t / n, a[1] + (b[1] - a[1]) * t / n) for t in range(n)]
    return points


# ---- solids --------------------------------------------------------------------------------------------------------


def add(mesh, mat):
    for polygon in mesh.polygons:
        polygon.use_smooth = True
    made = bpy.data.objects.new(mesh.name, mesh)
    scene.collection.objects.link(made)
    mesh.materials.append(mat)
    return made


def solid(outline, front, back, mat, bevel=0.06, cuts=(), cutter=False):
    """An outline pushed from `front` to `back`, with a rounded edge and holes where the `cuts` are."""
    points = []
    for p in outline:
        if not points or math.dist(p, points[-1]) > 1e-4:
            points.append(p)
    if math.dist(points[0], points[-1]) < 1e-4:
        points.pop()
    bm = bmesh.new()
    face = bm.faces.new([bm.verts.new((x, front, z)) for x, z in points])
    pushed = bmesh.ops.extrude_face_region(bm, geom=[face])['geom']
    bmesh.ops.translate(bm, verts=[v for v in pushed if isinstance(v, bmesh.types.BMVert)], vec=(0, back - front, 0))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new('solid')
    bm.to_mesh(mesh)
    made = add(mesh, mat)
    for hole in cuts:
        hole.hide_render = True
        change = made.modifiers.new('cut', 'BOOLEAN')
        change.object, change.operation, change.solver = hole, 'DIFFERENCE', 'EXACT'
    if bevel:
        change = made.modifiers.new('bevel', 'BEVEL')
        change.width, change.segments, change.harden_normals = bevel, 5, True
        change.limit_method, change.angle_limit = 'ANGLE', math.radians(35)
    if cutter:
        made.hide_render = True
    else:
        groups[group].append(made)
    return made


def cutter(outline, front=-1.0, back=0.5):
    return solid(outline, front, back, PIT, 0, cutter=True)


def pit(outline, depth=0.5):
    """The dark floor of a well."""
    solid(outline, depth, depth + 0.1, PIT, 0)


def loft(rings, mat, tip=None):
    """A skin over rings of (outline, y), where y is a depth or a function of x and z. No booleans, so no creases."""
    bm = bmesh.new()
    loops = [[bm.verts.new((x, y(x, z) if callable(y) else y, z)) for x, z in outline] for outline, y in rings]
    for a, b in zip(loops, loops[1:]):
        for k in range(len(a)):
            n = (k + 1) % len(a)
            bm.faces.new((a[k], a[n], b[n], b[k]))
    if tip:
        top, last = bm.verts.new(tip), loops[-1]
        for k in range(len(last)):
            bm.faces.new((last[k], last[(k + 1) % len(last)], top))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new('loft')
    bm.to_mesh(mesh)
    groups[group].append(add(mesh, mat))


def lip(t):
    """A quarter round in eight steps: how far in, and how far down."""
    return 1 - math.cos(t * math.pi / 16), 1 - math.sin(t * math.pi / 16)


def cap(outline, front, back, mat, bevel, dish, hole=0, wide=False):
    """A key cap. `outline(inset)` gives its edge; the face sinks by `dish` to its middle.

    `hole` makes it a ring. `wide` is for a rectangle: its face sinks along both sides, not in rings, which would crease.
    """
    rings = [(outline(0), back)] + [(outline(bevel * lip(t)[0]), front + bevel * lip(t)[1]) for t in range(9)]
    edge = outline(bevel)
    cx = sum(p[0] for p in edge) / len(edge)
    cz = sum(p[1] for p in edge) / len(edge)
    shrunk = lambda k: [(cx + (x - cx) * k, cz + (z - cz) * k) for x, z in edge]
    steps = 28
    if hole:
        outer = math.dist(edge[0], (cx, cz))
        inner = hole + bevel
        for i in range(1, steps + 1):
            u = i / steps
            rings.append((shrunk((outer + (inner - outer) * u) / outer), front + dish * 4 * u * (1 - u)))
        for t in range(1, 9):
            down, across = lip(t)
            rings.append((shrunk((inner - bevel * (1 - across)) / outer), front + bevel * down))
        rings.append((shrunk(hole / outer), back))
        return loft(rings, mat)
    half_w, half_h = max(p[0] for p in edge) - cx, max(p[1] for p in edge) - cz

    def across_both(k):
        flat = 1 - k**10  # level with the lip at the edge
        return lambda x, z: front + dish * (1 - ((x - cx) / half_w) ** 2) * (1 - ((z - cz) / half_h) ** 2) * flat

    for i in range(1, steps):
        k = 1 - i / steps
        rings.append((shrunk(k), across_both(k) if wide else front + dish * (1 - k * k) ** 2))
    loft(rings, mat, tip=(cx, front + dish, cz))


def round_key(cx, cz, r, mat, front=-0.24, dish=0.16, bevel=0.1, hole=0, height=0.9, travels=False):
    front += 0.2 if travels and args.pressed else 0
    cap(lambda inset: circle(cx, cz, r - inset), front, front + height, mat, bevel, dish, hole)


def plate(cx, cz, w, h, r, mat, well, bevel):
    """A block with a round well, built as rings so its face stays one clean plane."""
    outline = lambda inset: rounded_dense(cx, cz, w - 2 * inset, h - 2 * inset, r - inset)
    edge = outline(bevel)
    turn = [math.atan2(z - cz, x - cx) for x, z in edge]
    around = lambda q: [(cx + q * math.cos(t), cz + q * math.sin(t)) for t in turn]
    rings = [(outline(0), DEPTH)] + [(outline(bevel * lip(t)[0]), bevel * lip(t)[1]) for t in range(9)]
    rim = around(well + 0.05)
    for k in range(1, 11):
        rings.append(([(p[0] + (q[0] - p[0]) * k / 10, p[1] + (q[1] - p[1]) * k / 10) for p, q in zip(edge, rim)], 0))
    rings += [(around(well + 0.05 * lip(t)[1]), 0.05 * lip(t)[0]) for t in range(1, 9)]
    loft(rings + [(around(well), 0.6)], mat)


def block(box, mat, well=0):
    """One block of the recorder: with a round well for a key, or a screen."""
    cx, cz, w, h = box
    if well:
        plate(cx, cz, w, h, 0.5, mat, well, 0.09)
        return pit(circle(cx, cz, well + 0.04))
    solid(rounded(cx, cz, w, h, 0.5), 0, DEPTH, mat, 0.09, cuts=[cutter(rounded(cx, cz, w - 0.5, h - 0.5, 0.3), -1, 0.3)])
    solid(rounded(cx, cz, w - 0.56, h - 0.56, 0.28), 0.06, 0.4, GLASS, 0.03)


def arm(box, mat):
    cx, cz, w, h = box
    r = h / 2 - 0.01
    solid(rounded(cx, cz, w, h, (0.5, r, r, 0.5)), 0, DEPTH, mat, 0.09)
    x, q = cx - w / 2 + h / 2, h / 4  # a domed screw at the pivot
    solid(circle(x, cz, q * 1.09), -0.012, 0.1, PIT, 0)
    round_key(x, cz, q, STEEL, front=-0.05, dish=-q * 0.18, bevel=q * 0.13)
    solid(rounded(x, cz, q * 1.56, q * 0.2, 0.02), -q * 0.5, 0, PIT, 0)


# ---- the pictures: each sets the view, as (width, centre x, centre z) and its shape --------------------------------

if args.what in 'dm':
    layout = json.loads((Path(__file__).parent.parent / 'src/layout.json').read_text())[args.what]
    boxes, unit = layout['t'], layout['u']
    group = 'arm'
    arm(boxes['arm'], GRAPHITE)
    group = 'body'
    screen = boxes['screen']
    top, bottom = screen[1] + screen[3] / 2, boxes['post'][1] - unit / 2
    if not args.no_plate:
        solid(rounded(0, (top + bottom) / 2, 15.1, top - bottom - 0.5, 0.4), 0.75, DEPTH, PIT, 0.05)
    block(screen, GRAPHITE)
    block(boxes['counter'], GRAPHITE)
    dial = boxes['dial']
    block(dial, GRAPHITE, unit * 0.363)
    round_key(dial[0], dial[1], unit * 0.341, SILVER, front=-0.8, bevel=0.12, height=1.3)
    for name in ('take', 'play', 'compare', 'post'):
        box = boxes[name]
        block(box, RED if name == 'take' else GRAPHITE, unit * 0.416)
        round_key(box[0], box[1], unit * 0.395, RED if name == 'take' else KEY, travels=True)
    x, z, w, h = layout['view']
    view, shape = (w, x + w / 2, z + h / 2), (w, h)
elif args.what == 'frame':
    block((0, 0, 8, 5), GRAPHITE)
    view, shape = (8, 0, 0), (8, 5)
elif args.what == 'cta':
    solid(rounded(0, 0, 5.2, 1.7, 0.42), 0, DEPTH, GRAPHITE, 0.08, cuts=[cutter(rounded(0, 0, 4.72, 1.22, 0.24))])
    pit(rounded(0, 0, 4.8, 1.3, 0.24), 0.45)
    front = -0.16 + (0.17 if args.pressed else 0)
    face = lambda inset: rounded_dense(0, 0, 4.6 - 2 * inset, 1.1 - 2 * inset, max(0.02, 0.2 - inset))
    cap(face, front, front + 0.9, RED, 0.09, 0.06, wide=True)
    view, shape = (5.3, 0, 0), (5.3, 1.8)
else:  # the icon: close to the pivot, the ruler and the top edge of the red key
    side, middle = 8.7, -3.55
    ink = PIT if args.dark else WHITE
    plate(0, middle, side, side, 1.05, RED, 3.42, 0.17)
    pit(circle(0, middle, 3.5), 0.75)
    round_key(0, middle, 3.4, STEEL, front=0.1, dish=-0.05, bevel=0.03, hole=3.27)
    round_key(0, middle, 3.14, RED, front=-0.3, dish=0.46, bevel=0.24, height=1.2)
    solid(rounded(-side / 2 + 1, 1.25, 1.3, 1.6, 0.12), 0.55, 1.2, BLACK, 0.05)
    group = 'arm'
    px, pz, h = -side / 2 + 1.02, 2.02, 2.04
    solid(rounded(0, pz, side, h, (0.5, 1.01, 1.01, 0.5)), 0, DEPTH, SILVER if args.dark else GRAPHITE, 0.13)
    solid(circle(px, pz, 0.6), 0, 0.3, PIT, 0)
    round_key(px, pz, 0.55, STEEL, front=-0.1, dish=-0.1, bevel=0.07)
    solid(rounded(px, pz, 0.86, 0.11, 0.03), -0.24, 0, PIT, 0)
    start, end = px + 1.15, side / 2 - 0.62
    for i in range(25):
        length = 0.3 if i % 8 else 0.62
        solid(rounded(start + (end - start) * i / 24, pz - 0.66 + length / 2, 0.055, length, 0.02), -0.012, 0.05, ink, 0)
    solid(rounded(start + (end - start) * 0.4375, pz, 0.13, 1.62, 0.06), -0.06, 0.1, RED, 0.03)
    pivot = bpy.data.objects.new('pivot', None)
    scene.collection.objects.link(pivot)
    pivot.location = (px, 0, pz)
    for part in groups['arm']:
        part.parent = pivot
        part.matrix_parent_inverse = Matrix.Translation((-px, 0, -pz))
    pivot.rotation_euler = (0, math.radians(-10), 0)
    view, shape = (6.8, -1.5, 0.35), (1, 1)

if args.part:
    for hidden in groups['body' if args.part == 'arm' else 'arm']:
        hidden.hide_render = True

# ---- ground, light and camera: the same for every picture ----------------------------------------------------------

ground = bpy.data.meshes.new('ground')
y = DEPTH + 0.15
ground.from_pydata([(-60, y, -60), (60, y, -60), (60, y, 60), (-60, y, 60)], [], [(0, 1, 2, 3)])
wall = add(ground, material('ground', (0.012, 0.012, 0.013) if args.dark else (0.5, 0.5, 0.49), 0, 0.8))
wall.hide_render = args.what != 'icon'  # the others are cut out: the page draws their shadow

world = bpy.data.worlds.new('world')
scene.world = world
world.use_nodes = True
world.node_tree.nodes['Background'].inputs[0].default_value = (0.5, 0.5, 0.51, 1)
world.node_tree.nodes['Background'].inputs[1].default_value = 0.55
for place, target, w, h, energy in (
    ((-11, -15, 20), (-1, 0, 1), 7, 7, 7600),  # key light, from the top left
    ((2, -3, 20), (1, 0.2, 2), 22, 2, 2400),  # a strip along the top edges
    ((20, -5, 3), (6, 0, 0), 2, 16, 800),
):
    light = bpy.data.lights.new('light', 'AREA')
    light.shape, light.size, light.size_y, light.energy = 'RECTANGLE', w, h, energy
    lamp = bpy.data.objects.new('light', light)
    scene.collection.objects.link(lamp)
    lamp.location = place
    lamp.rotation_euler = (Vector(target) - Vector(place)).to_track_quat('-Z', 'Y').to_euler()

lens = bpy.data.cameras.new('camera')
camera = bpy.data.objects.new('camera', lens)
scene.collection.objects.link(camera)
scene.camera = camera
lens.type = 'ORTHO'
lens.ortho_scale = view[0] * max(1, shape[1] / shape[0])
camera.location = (view[1], -60, view[2])
camera.rotation_euler = (math.pi / 2, 0, 0)

out = scene.render
out.resolution_x = {'d': 1800, 'm': 1200, 'frame': 900, 'cta': 720, 'icon': 1100}[args.what]
out.resolution_y = round(out.resolution_x * shape[1] / shape[0])
out.resolution_percentage = args.scale
out.film_transparent = True
out.engine = 'CYCLES'
out.filepath = str(Path(args.out).resolve())
out.image_settings.file_format = 'PNG'
cycles = scene.cycles
cycles.device, cycles.samples, cycles.max_bounces = 'CPU', args.samples, 5
cycles.use_denoising, cycles.denoiser = True, 'OPENIMAGEDENOISE'
cycles.use_adaptive_sampling, cycles.adaptive_threshold = True, 0.02
scene.view_settings.view_transform = 'Standard'
bpy.ops.render.render(write_still=True)
