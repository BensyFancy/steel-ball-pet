# Builds the steel ball model from scratch (no third-party geometry).
#
#   blender -b --python scripts/build-ball-model.py -- [OUT_DIR]
#
# Writes OUT_DIR/steel-ball.blend (the mesh, Z-up, to look at or edit in Blender) and
# OUT_DIR/steel-ball.bin (what the extension loads; format below). OUT_DIR defaults to
# source/; copy the .bin to assets/models/ to use it.
#
# Shape: a sphere with a hexagonal pocket at each pole and six slots along the meridians,
# one under each hexagon corner. It is a radial height field r(u) on the unit sphere,
# with sharp (but not razor) walls. The mesh is a grid laid out in one 30° wedge of one
# hemisphere: its rows follow the hexagon edge and its columns follow the slot wall, and
# both are packed close together only where a wall is. The wedge is mirrored/rotated
# into the other 23. Normals come from the height field itself, so they are exact.
#
# steel-ball.bin, little-endian, Y-up (Blender's Z-up turned to three.js' Y-up):
#   char[4]  "SBM1"
#   uint32   vertexCount, indexCount
#   int16    positions[3 * vertexCount]   (value / 32767, radius 1)
#   int16    normals[3 * vertexCount]     (value / 32767)
#   uint16   indices[indexCount]          (triangles, counter-clockwise from outside)

import math
import os
import struct
import sys

import bpy
import numpy as np

D = math.radians

# ---- shape (angles in radians, depths as a fraction of the radius) ----
HEX_CORNER_POLAR = D(29)        # polar angle of the hexagon corners
HEX_DEPTH = 0.05                # the whole hexagon is sunk, its floor parallel to the surface
SLOT_HALF_WIDTH = D(3.0)
SLOT_END_POLAR = D(40)          # centre of the slot's rounded end (it runs to 180° minus this)
SLOT_DEPTH = 0.04
EDGE = D(0.9)                   # width of a wall (smaller = sharper)
SLOT_AZIMUTH = D(30)            # the wedge is azimuth 0..30°: hexagon corner and slot at 30°

# wall rows/columns: offsets from the wall centre line, in units of EDGE
WALL = [-1.6, -1.1, -0.8, -0.6, -0.45, -0.3, -0.15, 0.0, 0.15, 0.3, 0.45, 0.6, 0.8, 1.1, 1.6]


def smoothstep(x):
    x = np.clip(x, 0.0, 1.0)
    return x * x * x * (x * (x * 6 - 15) + 10)  # quintic: no kink where a wall meets the flat


def hex_planes():
    """Outward normals of the six great circles that form the hexagon's edges."""
    st, ct = math.sin(HEX_CORNER_POLAR), math.cos(HEX_CORNER_POLAR)
    corners = [np.array([st * math.cos(a), st * math.sin(a), ct])
               for a in (SLOT_AZIMUTH + D(60) * k for k in range(6))]
    planes = []
    for i in range(6):
        n = np.cross(corners[i], corners[(i + 1) % 6])
        n /= np.linalg.norm(n)
        if n[2] > 0:  # the pole is on the inside (negative side)
            n = -n
        planes.append(n)
    return np.array(planes)


PLANES = hex_planes()


def distances(u):
    """Angular signed distances (negative inside) to the hexagon pockets and to the slots."""
    up = u.copy()
    up[:, 2] = np.abs(up[:, 2])  # both poles alike
    d_hex = np.max(np.arcsin(np.clip(up @ PLANES.T, -1, 1)), axis=1)
    d_hex = np.where(up[:, 2] > 0, d_hex, 1.0)

    d_slot = np.full(len(u), 1.0)
    half_len = math.pi / 2 - SLOT_END_POLAR
    for k in range(6):
        a = SLOT_AZIMUTH + D(60) * k
        e = np.array([math.cos(a), math.sin(a), 0.0])   # slot centre, on the equator
        m = np.array([-math.sin(a), math.cos(a), 0.0])  # normal of the slot's meridian plane
        lateral = np.arcsin(np.clip(u @ m, -1, 1))
        along = np.arctan2(u[:, 2], u @ e)              # latitude measured in that plane
        over = np.maximum(np.abs(along) - half_len, 0.0)
        d_slot = np.minimum(d_slot, np.sqrt(lateral ** 2 + over ** 2) - SLOT_HALF_WIDTH)
    return d_hex, d_slot


def radius(u):
    d_hex, d_slot = distances(u)
    m_hex = smoothstep(0.5 - d_hex / EDGE)
    m_slot = smoothstep(0.5 - d_slot / EDGE)
    return 1.0 - np.maximum(HEX_DEPTH * m_hex, SLOT_DEPTH * m_slot)


def surface(u):
    return u * radius(u)[:, None]


def normals(u, h=2e-5):
    """Normals of the surface at unit directions u, by central differences."""
    ref = np.where(np.abs(u[:, 2:3]) < 0.9, [[0.0, 0.0, 1.0]], [[1.0, 0.0, 0.0]])
    t1 = np.cross(u, ref)
    t1 /= np.linalg.norm(t1, axis=1, keepdims=True)
    t2 = np.cross(u, t1)

    def p(v):
        return surface(v / np.linalg.norm(v, axis=1, keepdims=True))

    n = np.cross(p(u + h * t1) - p(u - h * t1), p(u + h * t2) - p(u - h * t2))
    n /= np.linalg.norm(n, axis=1, keepdims=True)
    n[np.sum(n * u, axis=1) < 0] *= -1
    return n


def direction(theta, az):
    return np.stack([np.sin(theta) * np.cos(az), np.sin(theta) * np.sin(az), np.cos(theta)], axis=-1)


def hex_row(az, d):
    """Polar angle where the hexagon distance equals d, along each meridian az (bisection)."""
    lo, hi = np.zeros_like(az), np.full_like(az, D(60))
    for _ in range(50):
        mid = (lo + hi) / 2
        inside = distances(direction(mid, az))[0] < d
        lo, hi = np.where(inside, mid, lo), np.where(inside, hi, mid)
    return (lo + hi) / 2


def wedge():
    """Grid of unit directions covering azimuth 0..30°, polar 0..90°: (rows, cols, 3)."""
    # columns: plain meridians away from the slot; near it, lines at a fixed angular
    # distance l from the slot's meridian plane, so they follow the slot walls exactly.
    # Above BEND polar (where the hexagon is) those turn into plain meridians as well.
    w, bend = SLOT_HALF_WIDTH, D(34)
    lat = [0.0, 0.5 * w] + [w + o * EDGE for o in WALL] + [w + 2.6 * EDGE, w + 4.2 * EDGE]
    plain = [D(x) for x in (0, 3, 6, 9, 12, 15)]

    def column_az(theta):  # theta: (rows, cols) -> azimuth of each column at those rows
        st = np.sin(np.maximum(theta, bend))
        az = np.empty_like(theta)
        for j, a in enumerate(plain):
            az[:, j] = a
        for j, l in enumerate(reversed(lat)):
            az[:, len(plain) + j] = SLOT_AZIMUTH - np.arcsin(np.sin(l) / st[:, len(plain) + j])
        return az

    ncol = len(plain) + len(lat)
    top_az = column_az(np.zeros((1, ncol)))[0]  # column azimuths above BEND

    # rows: the pole, fractions of the hexagon, the hexagon wall (following its edge),
    # a dense band for the slot's rounded end, then down to the equator.
    se, tip = SLOT_END_POLAR, SLOT_END_POLAR - w
    hex_rows = [hex_row(top_az, 0.0) * f for f in (0.0, 0.25, 0.5, 0.7, 0.82)]
    hex_rows += [hex_row(top_az, o * EDGE) for o in WALL + [2.2]]
    assert max(r.max() for r in hex_rows) < bend
    flat = np.concatenate([
        [hex_rows[-1].max() + D(1.0)],
        tip + np.array(WALL) * EDGE,                         # the tip of the rounded end
        np.linspace(tip + 2.0 * EDGE, se + 0.5 * EDGE, 14),  # its curved sides
        [se + D(2), se + D(5)],
        np.arange(D(50), D(90.01), D(5)),
    ])
    rows = np.array(hex_rows + [np.full(ncol, t) for t in np.unique(np.round(flat, 9))])
    assert np.all(np.diff(rows, axis=0)[1:] > 0), "rows overlap"
    return direction(rows, column_az(rows))


def mesh_from_wedge(g):
    """Replicate the wedge into the full sphere; returns unit verts and triangles."""
    nr, nc, _ = g.shape
    idx = np.arange(nr * nc).reshape(nr, nc)
    quads = np.stack([idx[:-1, :-1], idx[1:, :-1], idx[1:, 1:], idx[:-1, 1:]], axis=-1).reshape(-1, 4)
    base = g.reshape(-1, 3)

    verts, faces = [], []
    for k in range(6):
        c, s = math.cos(D(60) * k), math.sin(D(60) * k)
        rot = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])
        for mirror_y in (1, -1):
            for mirror_z in (1, -1):
                v = base * [1, mirror_y, mirror_z]
                verts.append(v @ rot.T)
                faces.append(quads + sum(len(x) for x in verts[:-1]))
    v = np.concatenate(verts)
    q = np.concatenate(faces)

    # weld (wedge borders, the pole, the equator)
    key = np.round(v * 1e7).astype(np.int64)
    _, first, inverse = np.unique(key, axis=0, return_index=True, return_inverse=True)
    v = v[first]
    v /= np.linalg.norm(v, axis=1, keepdims=True)
    q = inverse.reshape(-1)[q]

    tris = []
    for a, b, c_, d in q:
        # split each quad along its shorter diagonal; drop collapsed corners (pole)
        if np.linalg.norm(v[a] - v[c_]) <= np.linalg.norm(v[b] - v[d]):
            cand = [(a, b, c_), (a, c_, d)]
        else:
            cand = [(a, b, d), (b, c_, d)]
        for t in cand:
            if len(set(t)) == 3:
                tris.append(t)
    return v, np.array(tris)


def build(out_dir):
    u, tris = mesh_from_wedge(wedge())
    pos = surface(u)
    nrm = normals(u)

    # counter-clockwise seen from outside (the ball is star-shaped around its centre)
    p0, p1, p2 = pos[tris[:, 0]], pos[tris[:, 1]], pos[tris[:, 2]]
    flip = np.sum(np.cross(p1 - p0, p2 - p0) * (p0 + p1 + p2), axis=1) < 0
    tris[flip] = tris[flip][:, [0, 2, 1]]
    area = np.linalg.norm(np.cross(p1 - p0, p2 - p0), axis=1)
    tris = tris[area > 1e-12]

    bpy.ops.wm.read_factory_settings(use_empty=True)
    me = bpy.data.meshes.new("SteelBall")
    me.from_pydata(pos.tolist(), [], tris.tolist())
    me.update()
    me.validate()
    for p in me.polygons:
        p.use_smooth = True
    me.normals_split_custom_set_from_vertices(nrm.tolist())
    mat = bpy.data.materials.new("Steel")
    mat.diffuse_color = (0.45, 0.85, 0.2, 1.0)
    mat.metallic = 1.0
    mat.roughness = 0.08
    me.materials.append(mat)
    ob = bpy.data.objects.new("SteelBall", me)
    bpy.context.scene.collection.objects.link(ob)

    os.makedirs(out_dir, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out_dir, "steel-ball.blend"), compress=True)

    # ---- binary export, Z-up -> Y-up: (x, y, z) -> (x, z, -y) (a rotation: winding kept) ----
    zy = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], axis=1)
    assert len(pos) < 65536, "too many vertices for 16-bit indices"
    pos_q = np.round(zy(pos) / np.max(np.linalg.norm(pos, axis=1)) * 32767).astype("<i2")
    nrm_q = np.round(zy(nrm) * 32767).astype("<i2")
    idx = tris.reshape(-1).astype("<u2")
    path = os.path.join(out_dir, "steel-ball.bin")
    with open(path, "wb") as f:
        f.write(b"SBM1" + struct.pack("<II", len(pos), idx.size))
        f.write(pos_q.tobytes() + nrm_q.tobytes() + idx.tobytes())
    print(f"BUILT verts={len(pos)} tris={len(tris)} bytes={os.path.getsize(path)}")


if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    here = os.path.dirname(os.path.abspath(__file__))
    build(args[0] if args else os.path.join(here, "..", "source"))
