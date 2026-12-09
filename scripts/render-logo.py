# Renders the extension's icon from the ball model (source/steel-ball.blend): a cartoon
# (cel-shaded) green steel ball with an outline, on a transparent background.
#
#   blender -b source/steel-ball.blend --python scripts/render-logo.py -- [OUT_DIR]
#
# Writes OUT_DIR/icon-{16,32,48,64,96,128}.png; OUT_DIR defaults to assets/icons/.
# Small icons get a thicker outline so they still read in the toolbar. Each render is
# made large and shrunk by halving, so edges stay clean.

import math
import os
import sys

import bpy
from mathutils import Vector

RENDER = 1024
# (sizes, outline width as a fraction of the radius)
VARIANTS = [([48, 64, 96, 128], 0.045), ([16, 32], 0.08)]
RIM = 0.035  # the cyan/orange ring between the ball and the outline

GREENS = [(0.00, "#17600a"), (0.10, "#34a012"), (0.42, "#62d622"), (0.88, "#a6f356")]
OUTLINE = "#0b2e04"
GROOVE = "#0f4806"
RIM_TOP, RIM_BOTTOM = "#3ad0ff", "#ffa31f"
HIGHLIGHT = "#f4ffe0"


def rgb(h):
    """sRGB hex -> linear RGBA (the render uses the Standard view transform)."""
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1.0,)


def ramp(nt, stops, interpolation="CONSTANT"):
    r = nt.nodes.new("ShaderNodeValToRGB")
    r.color_ramp.interpolation = interpolation
    els = r.color_ramp.elements
    while len(els) < len(stops):
        els.new(0.5)
    for e, (pos, col) in zip(els, stops):
        e.position, e.color = pos, col
    return r


def mix(nt, a, b, fac):
    m = nt.nodes.new("ShaderNodeMix")
    m.data_type = "RGBA"
    for sock, v in (("A", a), ("B", b), ("Factor", fac)):
        if isinstance(v, bpy.types.NodeSocket):
            nt.links.new(v, m.inputs[sock])
        else:
            m.inputs[sock].default_value = v
    return m.outputs["Result"]


def toon_material():
    mat = bpy.data.materials.new("LogoToon")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    N, L = nt.nodes.new, nt.links.new

    def lit(shader):
        """Brightness of a shader under the scene lights, 0..1 (EEVEE's Shader to RGB)."""
        s2r = N("ShaderNodeShaderToRGB")
        L(shader.outputs[0], s2r.inputs[0])
        bw = N("ShaderNodeRGBToBW")
        L(s2r.outputs["Color"], bw.inputs[0])
        return bw.outputs[0]

    # flat green tones from the diffuse light
    diffuse = N("ShaderNodeBsdfDiffuse")
    tones = ramp(nt, [(p, rgb(c)) for p, c in GREENS])
    L(lit(diffuse), tones.inputs["Fac"])
    col = tones.outputs["Color"]

    # grooves: a darker green inside the slots and the hexagon walls
    ao = N("ShaderNodeAmbientOcclusion")
    ao.inputs["Distance"].default_value = 0.08
    ao.samples = 24
    groove = ramp(nt, [(0.0, (1, 1, 1, 1)), (0.78, (0, 0, 0, 1))])
    L(ao.outputs["AO"], groove.inputs["Fac"])
    col = mix(nt, col, rgb(GROOVE), groove.outputs["Color"])

    # one hard highlight
    gloss = N("ShaderNodeBsdfGlossy")
    gloss.inputs["Roughness"].default_value = 0.14
    spot = ramp(nt, [(0.0, (0, 0, 0, 1)), (0.6, (1, 1, 1, 1))])
    L(lit(gloss), spot.inputs["Fac"])
    col = mix(nt, col, rgb(HIGHLIGHT), spot.outputs["Color"])

    emit = N("ShaderNodeEmission")
    L(col, emit.inputs["Color"])
    out = N("ShaderNodeOutputMaterial")
    L(emit.outputs[0], out.inputs["Surface"])
    return mat


def flat_material(name, color):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    emit = nt.nodes.new("ShaderNodeEmission")
    if isinstance(color, str):
        emit.inputs["Color"].default_value = rgb(color)
    else:
        nt.links.new(color(nt), emit.inputs["Color"])
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(emit.outputs[0], out.inputs["Surface"])
    return mat


def rim_colour(nt):
    """Cyan towards the light (upper left), orange on the far side, split hard."""
    tc = nt.nodes.new("ShaderNodeTexCoord")
    dot = nt.nodes.new("ShaderNodeVectorMath")
    dot.operation = "DOT_PRODUCT"
    dot.inputs[1].default_value = (-0.6, 0.8, 0.0)
    nt.links.new(tc.outputs["Object"], dot.inputs[0])
    side = ramp(nt, [(0.0, rgb(RIM_BOTTOM)), (0.55, rgb(RIM_TOP))])
    to01 = nt.nodes.new("ShaderNodeMapRange")
    to01.inputs["From Min"].default_value = -1.0
    nt.links.new(dot.outputs["Value"], to01.inputs["Value"])
    nt.links.new(to01.outputs["Result"], side.inputs["Fac"])
    return side.outputs["Color"]


def disc(scale, depth, material, cam):
    """A flat circle behind the ball, facing the (orthographic) camera."""
    bpy.ops.mesh.primitive_circle_add(vertices=256, radius=1.0, fill_type="NGON")
    ob = bpy.context.active_object
    ob.data.materials.append(material)
    ob.rotation_euler = cam.rotation_euler
    ob.location = -cam.location.normalized() * depth
    ob.scale = (scale,) * 3
    return ob


def main():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    here = os.path.dirname(os.path.abspath(__file__))
    out_dir = args[0] if args else os.path.join(here, "..", "assets", "icons")

    sc = bpy.context.scene
    ball = bpy.data.objects["SteelBall"]
    ball.data.materials.clear()
    ball.data.materials.append(toon_material())
    ball.rotation_euler = (0, 0, math.radians(-15))  # a slot facing the camera

    sun = bpy.data.lights.new("Sun", "SUN")
    sun.energy = 3.0
    sun_ob = bpy.data.objects.new("Sun", sun)
    sc.collection.objects.link(sun_ob)
    sun_ob.rotation_euler = Vector((-1.2, -2.6, 3.0)).to_track_quat("Z", "Y").to_euler()

    w = bpy.data.worlds.new("Dark")
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.3
    sc.world = w

    cam = bpy.data.cameras.new("LogoCam")
    cam.type = "ORTHO"
    co = bpy.data.objects.new("LogoCam", cam)
    sc.collection.objects.link(co)
    co.location = Vector((2.4, -1.8, 4.6))
    view = (-co.location).normalized()
    co.rotation_euler = view.to_track_quat("-Z", "Y").to_euler()
    sc.camera = co
    # a coloured rim ring and a dark outline, as discs behind the ball
    disc(1 + RIM, 1.5, flat_material("LogoRim", rim_colour), co)
    outline = disc(1.0, 1.6, flat_material("LogoOutline", OUTLINE), co)

    sc.render.engine = "BLENDER_EEVEE"
    sc.eevee.taa_render_samples = 64
    sc.render.film_transparent = True
    sc.render.resolution_x = sc.render.resolution_y = RENDER
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA"
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "None"

    os.makedirs(out_dir, exist_ok=True)
    for sizes, width in VARIANTS:
        outline.scale = (1 + RIM + width,) * 3
        cam.ortho_scale = 2 * (1 + RIM + width) * 1.01
        big = os.path.join(out_dir, f"icon-render-{sizes[0]}.png")
        sc.render.filepath = big
        bpy.ops.render.render(write_still=True)

        img = bpy.data.images.load(big)
        for size in sorted(sizes, reverse=True):
            while img.size[0] // 2 >= size:  # halve: a clean box filter
                img.scale(img.size[0] // 2, img.size[1] // 2)
            work = img.copy()
            if work.size[0] != size:
                work.scale(size, size)
            work.filepath_raw = os.path.join(out_dir, f"icon-{size}.png")
            work.file_format = "PNG"
            work.save()
        if "--keep" not in args:
            os.remove(big)
    print("LOGO", out_dir)


main()
