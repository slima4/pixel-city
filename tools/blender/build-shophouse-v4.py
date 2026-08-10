"""Build shophouse-v4 blockouts and exact receiver maps from one geometry brief."""

import binascii
import json
from math import radians, sqrt
from pathlib import Path
import struct
import sys
import zlib

import bpy
from mathutils.bvhtree import BVHTree
from mathutils import Matrix, Vector


ROOT = Path.cwd()
arguments = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
SOURCE_NAME = arguments[0] if arguments else "shophouse-v4"
SOURCE_ROOT = ROOT / "worlds/prototype/assets/sources" / SOURCE_NAME
BRIEF_PATH = SOURCE_ROOT / "dimensions.json"
BLEND_PATH = SOURCE_ROOT / "geometry.blend"

WIDTH = 449
HEIGHT = 584
ANCHOR_Y = 464
STEP_WORLD = sqrt(1 / 6)
PIXELS_PER_WORLD_UNIT = 32 * sqrt(2)
MAX_HEIGHT_STEPS = 64

brief = json.loads(BRIEF_PATH.read_text())
lot_width = brief["lotCells"]["width"]
lot_depth = brief["lotCells"]["depth"]


def make_material(name, color):
    value = bpy.data.materials.new(name)
    value.diffuse_color = color
    value.use_nodes = True
    nodes = value.node_tree.nodes
    nodes.clear()
    output = nodes.new("ShaderNodeOutputMaterial")
    emission = nodes.new("ShaderNodeEmission")
    emission.inputs["Color"].default_value = color
    emission.inputs["Strength"].default_value = 1
    value.node_tree.links.new(emission.outputs["Emission"], output.inputs["Surface"])
    return value


def make_cube(name, location, dimensions, materials, parent):
    bpy.ops.mesh.primitive_cube_add(location=location)
    value = bpy.context.object
    value.name = name
    value.dimensions = dimensions
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    for entry in materials:
        value.data.materials.append(entry)
    value.parent = parent
    return value


def assign_box_faces(value):
    for polygon in value.data.polygons:
        if polygon.normal.z > 0.5:
            polygon.material_index = 0
        elif abs(polygon.normal.x) > 0.5:
            polygon.material_index = 1
        else:
            polygon.material_index = 2


def plan_center(part):
    return (
        -lot_width / 2 + part["minX"] + part["widthCells"] / 2,
        -lot_depth / 2 + part["minY"] + part["depthCells"] / 2,
    )


def make_beam(name, start, end, thickness, parent):
    direction = end - start
    value = make_cube(
        name,
        tuple((start + end) / 2),
        (thickness, thickness, direction.length),
        (steel,),
        parent,
    )
    value.rotation_mode = "QUATERNION"
    value.rotation_quaternion = direction.to_track_quat("Z", "Y")
    return value


def make_perimeter(part, parent):
    centre_x, centre_y = plan_center(part)
    half_width = part["widthCells"] / 2
    half_depth = part["depthCells"] / 2
    thickness = part["thicknessCells"]
    height = part["heightSteps"] * STEP_WORLD
    z = (part["baseSteps"] + part["heightSteps"] / 2) * STEP_WORLD
    specs = (
        ("west", (centre_x - half_width + thickness / 2, centre_y, z), (thickness, part["depthCells"], height)),
        ("east", (centre_x + half_width - thickness / 2, centre_y, z), (thickness, part["depthCells"], height)),
        ("south", (centre_x, centre_y - half_depth + thickness / 2, z), (part["widthCells"] - thickness * 2, thickness, height)),
        ("north", (centre_x, centre_y + half_depth - thickness / 2, z), (part["widthCells"] - thickness * 2, thickness, height)),
    )
    for side, location, dimensions in specs:
        make_cube(f"{part['id']} · {side}", location, dimensions, (trim,), parent)


def make_open_frame(part, parent):
    centre_x, centre_y = plan_center(part)
    half_x = part["widthCells"] / 2 - part["memberCells"]
    half_y = part["depthCells"] / 2 - part["memberCells"]
    bottom = part["baseSteps"] * STEP_WORLD
    top = (part["baseSteps"] + part["heightSteps"]) * STEP_WORLD
    posts = [
        Vector((centre_x + x, centre_y + y, 0))
        for x in (-half_x, half_x)
        for y in (-half_y, half_y)
    ]
    for index, point in enumerate(posts):
        make_beam(
            f"{part['id']} · leg {index + 1}",
            Vector((point.x, point.y, bottom)),
            Vector((point.x, point.y, top)),
            part["memberCells"],
            parent,
        )
    for index, (left, right_index) in enumerate(((0, 1), (2, 3), (0, 2), (1, 3))):
        make_beam(
            f"{part['id']} · rail {index + 1}",
            Vector((*posts[left].xy, top)),
            Vector((*posts[right_index].xy, top)),
            part["memberCells"],
            parent,
        )
        make_beam(
            f"{part['id']} · brace {index + 1}",
            Vector((*posts[left].xy, bottom + 0.1 * STEP_WORLD)),
            Vector((*posts[right_index].xy, top - 0.1 * STEP_WORLD)),
            part["memberCells"] * 0.72,
            parent,
        )


def make_part(part, parent):
    if part["kind"] == "perimeter":
        make_perimeter(part, parent)
        return
    if part["kind"] == "open-frame":
        make_open_frame(part, parent)
        return
    centre_x, centre_y = plan_center(part)
    height = part["heightSteps"] * STEP_WORLD
    value = make_cube(
        part["id"],
        (centre_x, centre_y, (part["baseSteps"] + part["heightSteps"] / 2) * STEP_WORLD),
        (part["widthCells"], part["depthCells"], height),
        (service_top, service_x, service_y),
        parent,
    )
    assign_box_faces(value)


def make_opening(opening, parent):
    height = opening["heightSteps"] * STEP_WORLD
    z = (opening["baseSteps"] + opening["heightSteps"] / 2) * STEP_WORLD
    width = opening["widthCells"]
    offset = opening["offsetCells"] + width / 2
    face_offset = 0.015
    if opening["side"] == "east":
        location = (lot_width / 2 + face_offset, -lot_depth / 2 + offset, z)
        dimensions = (0.03, width, height)
    elif opening["side"] == "west":
        location = (-lot_width / 2 - face_offset, -lot_depth / 2 + offset, z)
        dimensions = (0.03, width, height)
    elif opening["side"] == "north":
        location = (-lot_width / 2 + offset, lot_depth / 2 + face_offset, z)
        dimensions = (width, 0.03, height)
    else:
        location = (-lot_width / 2 + offset, -lot_depth / 2 - face_offset, z)
        dimensions = (width, 0.03, height)
    opening_material = door if opening["kind"] == "door" else glass
    make_cube(opening["id"], location, dimensions, (opening_material,), parent)


def png_chunk(kind, data):
    kind_bytes = kind.encode("ascii")
    checksum = binascii.crc32(kind_bytes + data) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + kind_bytes + data + struct.pack(">I", checksum)


def write_rgba_png(path, width, height, pixels):
    stride = width * 4
    rows = b"".join(b"\x00" + pixels[y * stride:(y + 1) * stride] for y in range(height))
    header = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    payload = (
        b"\x89PNG\r\n\x1a\n"
        + png_chunk("IHDR", header)
        + png_chunk("IDAT", zlib.compress(rows, 9))
        + png_chunk("IEND", b"")
    )
    path.write_bytes(payload)


def scene_bvh():
    depsgraph = bpy.context.evaluated_depsgraph_get()
    vertices = []
    polygons = []
    for source in (value for value in scene.objects if value.type == "MESH"):
        evaluated = source.evaluated_get(depsgraph)
        mesh = evaluated.to_mesh()
        offset = len(vertices)
        vertices.extend(evaluated.matrix_world @ vertex.co for vertex in mesh.vertices)
        polygons.extend(tuple(offset + index for index in polygon.vertices) for polygon in mesh.polygons)
        evaluated.to_mesh_clear()
    return BVHTree.FromPolygons(vertices, polygons, all_triangles=False)


def export_receiver_map(orientation_id):
    bvh = scene_bvh()
    pixels = bytearray(WIDTH * HEIGHT * 4)
    minimum_x = WIDTH
    minimum_y = HEIGHT
    maximum_x = -1
    maximum_y = -1
    ray_direction = -backward

    for y in range(HEIGHT):
        vertical = (HEIGHT / 2 - (y + 0.5)) / PIXELS_PER_WORLD_UNIT
        for x in range(WIDTH):
            horizontal = ((x + 0.5) - WIDTH / 2) / PIXELS_PER_WORLD_UNIT
            origin = camera.location + right * horizontal + up * vertical
            location, normal, _, _ = bvh.ray_cast(origin, ray_direction, 100)
            if location is None:
                continue

            steps = min(MAX_HEIGHT_STEPS, max(0, location.z / STEP_WORLD))
            if abs(normal.z) > max(abs(normal.x), abs(normal.y)):
                face = 0
            elif abs(normal.x) >= abs(normal.y):
                face = 128
            else:
                face = 255
            index = (y * WIDTH + x) * 4
            pixels[index:index + 4] = bytes((round(steps / MAX_HEIGHT_STEPS * 255), 255, face, 255))
            minimum_x = min(minimum_x, x)
            minimum_y = min(minimum_y, y)
            maximum_x = max(maximum_x, x)
            maximum_y = max(maximum_y, y)

    output = SOURCE_ROOT / f"receiver-{orientation_id}.png"
    write_rgba_png(output, WIDTH, HEIGHT, pixels)
    print(f"wrote {output}")
    return {
        "id": orientation_id,
        "blockout": f"blockout-{orientation_id}.png",
        "receiverMap": f"receiver-{orientation_id}.png",
        "logicalSize": {"width": WIDTH, "height": HEIGHT},
        "anchor": {"x": WIDTH // 2, "y": ANCHOR_Y},
        "visualBounds": {
            "x": minimum_x,
            "y": minimum_y,
            "width": maximum_x - minimum_x + 1,
            "height": maximum_y - minimum_y + 1,
        },
    }


def technical_masses():
    masses = [
        {
            "id": "building-shell",
            "minX": 0,
            "minY": 0,
            "widthCells": lot_width,
            "heightCells": lot_depth,
            "baseSteps": 0,
            "heightSteps": max(level["baseSteps"] + level["heightSteps"] for level in brief["levels"]),
            "occludes": True,
        }
    ]
    for part in brief["parts"]:
        if part["kind"] != "perimeter":
            masses.append({
                "id": part["id"],
                "minX": part["minX"],
                "minY": part["minY"],
                "widthCells": part["widthCells"],
                "heightCells": part["depthCells"],
                "baseSteps": part["baseSteps"],
                "heightSteps": part["heightSteps"],
                "occludes": part["occludesLight"],
            })
            continue
        thickness = part["thicknessCells"]
        masses.extend([
            {
                "id": f"{part['id']}-west",
                "minX": part["minX"],
                "minY": part["minY"],
                "widthCells": thickness,
                "heightCells": part["depthCells"],
                "baseSteps": part["baseSteps"],
                "heightSteps": part["heightSteps"],
                "occludes": part["occludesLight"],
            },
            {
                "id": f"{part['id']}-east",
                "minX": part["minX"] + part["widthCells"] - thickness,
                "minY": part["minY"],
                "widthCells": thickness,
                "heightCells": part["depthCells"],
                "baseSteps": part["baseSteps"],
                "heightSteps": part["heightSteps"],
                "occludes": part["occludesLight"],
            },
            {
                "id": f"{part['id']}-south",
                "minX": part["minX"] + thickness,
                "minY": part["minY"],
                "widthCells": part["widthCells"] - thickness * 2,
                "heightCells": thickness,
                "baseSteps": part["baseSteps"],
                "heightSteps": part["heightSteps"],
                "occludes": part["occludesLight"],
            },
            {
                "id": f"{part['id']}-north",
                "minX": part["minX"] + thickness,
                "minY": part["minY"] + part["depthCells"] - thickness,
                "widthCells": part["widthCells"] - thickness * 2,
                "heightCells": thickness,
                "baseSteps": part["baseSteps"],
                "heightSteps": part["heightSteps"],
                "occludes": part["occludesLight"],
            },
        ])
    return masses


bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)

wall_ground = make_material("Ground-floor masonry", (0.49, 0.31, 0.27, 1))
wall_upper = make_material("Upper-floor masonry", (0.57, 0.37, 0.31, 1))
wall_shadow = make_material("Masonry shadow", (0.37, 0.22, 0.20, 1))
roof = make_material("Roof", (0.22, 0.27, 0.28, 1))
trim = make_material("Stone trim", (0.72, 0.66, 0.56, 1))
service_top = make_material("Roof service top", (0.52, 0.39, 0.29, 1))
service_x = make_material("Roof service X", (0.42, 0.29, 0.22, 1))
service_y = make_material("Roof service Y", (0.34, 0.22, 0.18, 1))
steel = make_material("Steel", (0.11, 0.15, 0.16, 1))
glass = make_material("Opening guide", (0.11, 0.24, 0.29, 1))
door = make_material("Door guide", (0.16, 0.13, 0.13, 1))

asset = bpy.data.objects.new(f"{brief['assetId']} · canonical geometry", None)
bpy.context.collection.objects.link(asset)

for level in brief["levels"]:
    height = level["heightSteps"] * STEP_WORLD
    level_material = wall_ground if level["id"] == "storefront" else wall_upper
    value = make_cube(
        level["id"],
        (0, 0, (level["baseSteps"] + level["heightSteps"] / 2) * STEP_WORLD),
        (lot_width, lot_depth, height),
        (roof, level_material, wall_shadow),
        asset,
    )
    assign_box_faces(value)

for part in brief["parts"]:
    make_part(part, asset)
for opening in brief["openings"]:
    make_opening(opening, asset)

right = Vector((-1 / sqrt(2), 1 / sqrt(2), 0))
up = Vector((-1 / (2 * sqrt(2)), -1 / (2 * sqrt(2)), sqrt(3) / 2))
backward = right.cross(up)
camera_data = bpy.data.cameras.new("Fixed 64x32 orthographic camera")
camera_data.type = "ORTHO"
camera_data.ortho_scale = HEIGHT / PIXELS_PER_WORLD_UNIT
camera = bpy.data.objects.new("Fixed 64x32 orthographic camera", camera_data)
bpy.context.collection.objects.link(camera)
ground_offset_y = -(ANCHOR_Y - HEIGHT / 2) / PIXELS_PER_WORLD_UNIT
target = up * -ground_offset_y
camera.matrix_world = Matrix((right, up, backward)).transposed().to_4x4()
camera.location = target + backward * 30

scene = bpy.context.scene
scene.camera = camera
scene.render.engine = "BLENDER_EEVEE"
scene.render.resolution_x = WIDTH
scene.render.resolution_y = HEIGHT
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.render.film_transparent = True
scene.render.filter_size = 0.01
scene.view_settings.view_transform = "Standard"
scene.view_settings.exposure = 0
scene.view_settings.gamma = 1

technical_orientations = []
for orientation in brief["orientations"]:
    asset.rotation_euler[2] = radians(orientation["rotationDegrees"])
    bpy.context.view_layer.update()
    scene.render.filepath = str(SOURCE_ROOT / f"blockout-{orientation['id']}.png")
    bpy.ops.render.render(write_still=True)
    print(f"wrote {scene.render.filepath}")
    technical_orientations.append(export_receiver_map(orientation["id"]))

technical_contract = {
    "schemaVersion": 1,
    "assetId": brief["assetId"],
    "projection": {
        "tilePixels": {"width": 64, "height": 32},
        "elevationStepPixels": 16,
        "maximumHeightSteps": MAX_HEIGHT_STEPS,
    },
    "footprint": {"widthCells": lot_width, "heightCells": lot_depth},
    "orientations": technical_orientations,
    "shadowMasses": technical_masses(),
}
contract_path = SOURCE_ROOT / "technical-contract.json"
contract_path.write_text(json.dumps(technical_contract, indent=2) + "\n")
print(f"wrote {contract_path}")

asset.rotation_euler[2] = 0
bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH))
print(f"wrote {BLEND_PATH}")
