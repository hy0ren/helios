"""Render the Agent city's building models in Blender and write sections/agents-art.js.

    /Applications/Blender.app/Contents/MacOS/Blender -b -P city3d.py            # every model's sprite
    /Applications/Blender.app/Contents/MacOS/Blender -b -P city3d.py -- preview # all models on one contact sheet
    ... -- day / -- preview day: the same in daylight for the Apollo (light) theme -> sections/agents-art-day.js, preview-day.png

Also runs in a live Blender over the Blender MCP (exec this file under another __name__, then call scene() and build(model_id)).
The camera is the city's isometric projection P() from sections/agents.js. Each model renders alone at the city centre;
agents.js shifts its sprite to the building's site, which is exact because the camera is orthographic.
agents-art.js carries each model's tiers and beacon too, so this file is the one source for building geometry.
The SVG still draws what changes live (window state colours, figures, beacons, the HQ pad ring, trails).
To add a model: add an entry to MODELS (tier h >= lobby + n * FH), render, and it shows up in the New agent dialog.
"""
import base64
import json
import math
import pathlib
import sys

import bmesh
import bpy
import numpy as np
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

HERE = pathlib.Path(__file__).resolve().parent
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
PREVIEW, DAY = 'preview' in ARGS, 'day' in ARGS     # day: Apollo's daylight; night (Helios, Luna) stays the default
OUT = HERE / 'sections' / ('agents-art-day.js' if DAY else 'agents-art.js')
TMP = HERE / 'shots' / 'city3d'
PRE = 'day-' if DAY else ''             # day scratch renders sit beside the night ones

S = 2                                   # sprite px per viewBox unit
VW, VH, CX, CY, KC, KS = 900, 522, 450, 282, 0.866, 0.5
D, FH, BS, GI = 188, 24, 1.12, 1.0      # GI: how far the glass sits in from the facade
DOME_H = 0.9                            # dome height / radius
R = dict                                # a tier: footprint w x d with corner radius r (or c = round), base z, height h, lobby, agent floors n
# name: shown in the New agent dialog. tiers: ground up. plant: rooftop units (x, y, z, w, d, h). roof: what crowns the top tier.
# Keep footprints inside about 100 x 100 (sites are D apart) and two towers side by side along (a, -a), so neither hides the other's glass.
MODELS = {
    'hq': dict(name='Helios HQ', roof='hq', plant=[], tiers=[R(c=62, z=0, h=6, n=0), R(c=44, z=6, h=112, lobby=16, n=4)]),
    'clothing': dict(name='Midrise', roof='mast', tiers=[R(w=66, d=66, r=12, z=0, h=88, lobby=16, n=3), R(w=26, d=20, r=5, dx=-8, dy=-8, z=88, h=8, n=0)],
                     plant=[(17, 14, 88, 14, 10, 5), (18, -14, 88, 10, 8, 3.5), (-20, 18, 88, 8, 8, 3)]),
    'print': dict(name='Works', roof='mast', tiers=[R(w=98, d=62, r=12, z=0, h=40, lobby=16, n=1), R(w=70, d=44, r=10, dx=-6, dy=-5, z=40, h=24, n=1)],
                  plant=[(39, -12, 40, 10, 16, 5), (39, 12, 40, 10, 10, 3.5), (-24, -14, 64, 12, 8, 4), (12, 8, 64, 8, 8, 3)]),
    'career': dict(name='Podium', roof='mast', tiers=[R(w=82, d=82, r=16, z=0, h=14, lobby=14, n=0), R(w=54, d=54, r=10, z=14, h=48, n=2), R(w=38, d=38, r=8, z=62, h=5, n=0)],
                   plant=[(33, -10, 14, 6, 16, 2.5), (-10, 33, 14, 16, 6, 2.5), (0, 0, 67, 14, 10, 3)]),
    'research': dict(name='Lab', roof='mast', tiers=[R(w=74, d=74, r=14, z=0, h=64, lobby=16, n=2, dome=24)],
                     plant=[(24, -24, 64, 10, 8, 4), (-24, 24, 64, 8, 10, 4), (25, 22, 64, 8, 8, 3)]),
    'slab': dict(name='Slab', roof='mast', tiers=[R(w=104, d=58, r=10, z=0, h=40, lobby=16, n=1)],
                 plant=[(30, -10, 40, 14, 12, 5), (30, 12, 40, 10, 10, 4), (-30, 0, 40, 16, 10, 4), (-8, 16, 40, 8, 8, 3)]),
    'spire': dict(name='Spire', roof='spire', tiers=[R(w=54, d=54, r=8, z=0, h=136, lobby=16, n=5)],
                  plant=[(15, 15, 136, 10, 8, 4), (-15, 15, 136, 8, 8, 3)]),
    'rotunda': dict(name='Rotunda', roof='crown', tiers=[R(c=48, z=0, h=8, n=0), R(c=32, z=8, h=112, lobby=16, n=4)], plant=[]),
    'ziggurat': dict(name='Ziggurat', roof='mast', tiers=[R(w=88, d=88, r=10, z=0, h=40, lobby=16, n=1), R(w=66, d=66, r=9, z=40, h=24, n=1), R(w=44, d=44, r=7, z=64, h=24, n=1)],
                     plant=[(38, 0, 40, 6, 14, 3), (0, 38, 40, 14, 6, 3), (-38, -10, 40, 6, 10, 3), (26, -8, 64, 8, 8, 3), (12, -12, 88, 8, 6, 3)]),
    'twin': dict(name='Twin towers', roof='mast', tiers=[R(w=88, d=88, r=12, z=0, h=16, lobby=14, n=0), R(w=36, d=36, r=6, dx=-22, dy=22, z=16, h=56, n=2),
                                                         R(w=36, d=36, r=6, dx=22, dy=-22, z=16, h=80, n=3)],
                 plant=[(-22, 22, 72, 10, 8, 4), (34, 34, 16, 10, 10, 3), (-34, -34, 16, 10, 10, 3)]),
    'drum': dict(name='Drum', roof='crown', tiers=[R(c=52, z=0, h=64, lobby=16, n=2)], plant=[(26, -18, 64, 12, 10, 4), (-20, 22, 64, 10, 10, 4)]),
    'pavilion': dict(name='Pavilion', roof='mast', tiers=[R(w=84, d=84, r=34, z=0, h=40, lobby=16, n=1)], plant=[(-16, 16, 40, 20, 12, 4), (18, -16, 40, 12, 12, 4)]),
    'needle': dict(name='Needle', roof='antenna', tiers=[R(c=40, z=0, h=12, n=0), R(c=22, z=12, h=136, lobby=16, n=5)], plant=[]),
    'setback': dict(name='Setback', roof='mast', tiers=[R(w=70, d=70, r=10, z=0, h=88, lobby=16, n=3), R(w=50, d=50, r=8, z=88, h=56, n=2)],
                    plant=[(28, -28, 88, 8, 8, 3), (-28, 28, 88, 8, 8, 3), (29, 20, 88, 8, 10, 3), (14, -12, 144, 10, 8, 4)]),
    'cube': dict(name='Cube', roof='mast', tiers=[R(w=64, d=64, r=4, z=0, h=64, lobby=16, n=2)], plant=[(14, -14, 64, 12, 12, 5), (-16, 16, 64, 10, 8, 3), (16, 16, 64, 8, 8, 3)]),
    'workshop': dict(name='Workshop', roof='mast', tiers=[R(w=104, d=72, r=8, z=0, h=34, lobby=10, n=1)],
                     plant=[(-32, -20, 34, 16, 12, 5), (0, -20, 34, 16, 12, 5), (32, -20, 34, 16, 12, 5), (-26, 18, 34, 10, 10, 4), (24, 20, 34, 12, 8, 3)]),
    'observatory': dict(name='Observatory', roof='mast', tiers=[R(c=40, z=0, h=40, lobby=16, n=1, dome=30)], plant=[]),
    'oval': dict(name='Oval', roof='mast', tiers=[R(w=50, d=78, r=23, z=0, h=112, lobby=16, n=4)], plant=[(0, -22, 112, 10, 10, 4), (0, 22, 112, 10, 8, 3)]),
    'terrace': dict(name='Terraces', roof='mast', tiers=[R(w=92, d=92, r=14, z=0, h=40, lobby=16, n=1), R(w=70, d=70, r=12, dx=-11, dy=-11, z=40, h=24, n=1),
                                                     R(w=48, d=48, r=10, dx=-22, dy=-22, z=64, h=24, n=1)],
                    plant=[(30, 30, 40, 16, 8, 2.5), (30, 8, 40, 8, 16, 2.5), (8, 30, 40, 16, 8, 2.5), (10, 10, 64, 12, 6, 2.5), (-12, -32, 88, 8, 8, 3)]),
    'relay': dict(name='Relay', roof='antenna', tiers=[R(w=58, d=58, r=10, z=0, h=64, lobby=16, n=2)], plant=[(16, -16, 64, 12, 10, 5), (-16, 16, 64, 10, 10, 4)]),
    'heli': dict(name='Helipad', roof='helipad', tiers=[R(w=64, d=64, r=12, z=0, h=88, lobby=16, n=3)], plant=[]),
    'cantilever': dict(name='Cantilever', roof='mast', tiers=[R(w=60, d=60, r=8, z=0, h=64, lobby=16, n=2), R(w=82, d=50, r=8, dx=11, z=64, h=48, n=2)],
                       plant=[(30, -12, 112, 12, 10, 4), (-14, 12, 112, 10, 10, 3)]),
    'campus': dict(name='Campus', roof='mast', tiers=[R(w=100, d=100, r=16, z=0, h=12, n=0), R(w=36, d=36, r=6, dx=-20, dy=20, z=12, h=40, lobby=16, n=1),
                                                  R(w=36, d=36, r=6, dx=20, dy=-20, z=12, h=40, lobby=16, n=1)],
                   plant=[(38, 38, 12, 12, 12, 3), (-38, -38, 12, 12, 12, 3), (-20, 20, 52, 10, 8, 3), (38, -2, 12, 8, 14, 2.5)]),
}
for m in MODELS.values():
    for t in m['tiers']:
        assert t['h'] >= t.get('lobby', 0) + t['n'] * FH, (m['name'], t)


def V(x, y, z):                         # SVG ground (x, y, z up) is left-handed; Blender gets y flipped
    return (x, -y, z)


def lin(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c) + (1.0,)


def rrect(cx, cy, w, d, r, seg=8):
    pts, hw, hd = [], w / 2 - r, d / 2 - r
    for ox, oy, a0 in ((hw, hd, 0), (-hw, hd, 90), (-hw, -hd, 180), (hw, -hd, 270)):
        for i in range(seg + 1):
            a = math.radians(a0 + 90 * i / seg)
            pts.append((cx + ox + r * math.cos(a), cy + oy + r * math.sin(a)))
    return pts


def circ(cx, cy, r, n=72):
    return [(cx + r * math.cos(2 * math.pi * i / n), cy + r * math.sin(2 * math.pi * i / n)) for i in range(n)]


def foot(t, k=0.0):
    cx, cy = t.get('dx', 0), t.get('dy', 0)
    return circ(cx, cy, t['c'] - k) if 'c' in t else rrect(cx, cy, t['w'] - 2 * k, t['d'] - 2 * k, t['r'] - k)


# ---------- materials ----------
def bsdf(m):                            # by type: node names are localised
    return next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')


def mat(name, col, metal=0.0, rough=0.5, emit=None, strength=0.0, coat=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = bsdf(m)
    p.inputs['Base Color'].default_value = lin(col)
    p.inputs['Metallic'].default_value = metal
    p.inputs['Roughness'].default_value = rough
    p.inputs['Coat Weight'].default_value = coat
    if emit:
        p.inputs['Emission Color'].default_value = lin(emit)
        p.inputs['Emission Strength'].default_value = strength
    return m


def grain(m, scale, bump=0.0, var=0.0):
    """Weathering: noise in object space (SVG units) darkens/lightens the base colour and roughens the surface."""
    nt, p = m.node_tree, bsdf(m)
    tc, nz = nt.nodes.new('ShaderNodeTexCoord'), nt.nodes.new('ShaderNodeTexNoise')
    nz.inputs['Scale'].default_value, nz.inputs['Detail'].default_value, nz.inputs['Roughness'].default_value = scale, 10, 0.62
    nt.links.new(tc.outputs['Object'], nz.inputs['Vector'])
    if var:
        c = p.inputs['Base Color'].default_value
        rp = nt.nodes.new('ShaderNodeValToRGB')
        rp.color_ramp.elements[0].color = [v * (1 - var) for v in c[:3]] + [1]
        rp.color_ramp.elements[1].color = [v * (1 + var) for v in c[:3]] + [1]
        rp.color_ramp.elements[0].position, rp.color_ramp.elements[1].position = 0.3, 0.7
        nt.links.new(nz.outputs['Fac'], rp.inputs['Fac'])
        nt.links.new(rp.outputs['Color'], p.inputs['Base Color'])
    if bump:
        b = nt.nodes.new('ShaderNodeBump')
        b.inputs['Strength'].default_value, b.inputs['Distance'].default_value = bump, 0.05
        nt.links.new(nz.outputs['Fac'], b.inputs['Height'])
        nt.links.new(b.outputs['Normal'], p.inputs['Normal'])
    return m


def offices(m, strength=0.55):
    """Rooms behind the glass: some lit warm, some dim, most dark, so each floor reads as occupied space, not a black strip.
    Object space snapped to 9 x 9 x FH cells, one random value per room. The SVG screens the agent's colour over this."""
    nt, p = m.node_tree, bsdf(m)
    tc, sn, wn, rp = (nt.nodes.new(t) for t in ('ShaderNodeTexCoord', 'ShaderNodeVectorMath', 'ShaderNodeTexWhiteNoise', 'ShaderNodeValToRGB'))
    sn.operation = 'SNAP'
    sn.inputs[1].default_value = (9, 9, FH)
    nt.links.new(tc.outputs['Object'], sn.inputs[0])
    nt.links.new(sn.outputs['Vector'], wn.inputs['Vector'])
    rp.color_ramp.interpolation = 'CONSTANT'
    els = rp.color_ramp.elements
    els[0].position, els[0].color = 0.0, (0, 0, 0, 1)
    els[1].position, els[1].color = 0.5, lin('#1E3448')
    e = els.new(0.8)
    e.color = lin('#8CCBFF')
    nt.links.new(wn.outputs['Value'], rp.inputs['Fac'])
    nt.links.new(rp.outputs['Color'], p.inputs['Emission Color'])
    p.inputs['Emission Strength'].default_value = strength
    return m


MATS = {}
MAT_SPEC = lambda: {                    # Helios tokens: graphite --raised/--line-2/--tick, arc #3FA9FF / --arc-hi #8CCBFF
    'body': grain(mat('body', '#3A4856', metal=0.0, rough=0.72), 0.35, bump=0.25, var=0.18),
    'trim': grain(mat('trim', '#64727F', metal=0.85, rough=0.36), 1.5, var=0.08),
    'glass': offices(mat('glass', '#04080D', rough=0.06, coat=0.4)),
    'lobby': offices(mat('lobby', '#05080C', rough=0.06, coat=1.0)),
    'roof': grain(mat('roof', '#151D26', rough=0.9), 1.2, bump=0.5, var=0.25),
    'plant': grain(mat('plant', '#3A4856', metal=0.6, rough=0.5), 0.8, var=0.12),
    'dome': grain(mat('dome', '#64727F', metal=0.85, rough=0.32), 0.6, var=0.1),
    'pad': grain(mat('pad', '#0E141B', rough=0.6), 1.0, bump=0.2, var=0.2),
    'dark': mat('dark', '#05080C', rough=0.8),
    'led': mat('led', '#04121F', emit='#3FA9FF', strength=5),
    'lamp': mat('lamp', '#04121F', emit='#3FA9FF', strength=18),
}
DAY_SPEC = lambda: {                    # Apollo tokens: porcelain #E6EAEF / #F4F6F9, navy ink #0E1A26, cobalt #1F6FD6
    'body': grain(mat('body', '#D3D9E0', rough=0.8), 0.35, bump=0.25, var=0.1),    # light architectural concrete
    'trim': grain(mat('trim', '#B4BCC4', metal=0.9, rough=0.3), 1.5, var=0.06),   # brushed aluminium
    'glass': offices(mat('glass', '#2B3F55', rough=0.04, coat=0.6), 0.06),       # daylight glass: reflects the sky, rooms barely show
    'lobby': offices(mat('lobby', '#2B3F55', rough=0.04, coat=1.0), 0.06),
    'roof': grain(mat('roof', '#74716D', rough=0.9), 1.2, bump=0.5, var=0.15),   # warm-grey membrane
    'plant': grain(mat('plant', '#C6CCD2', metal=0.5, rough=0.45), 0.8, var=0.08),
    'dome': grain(mat('dome', '#C9D0D7', metal=0.9, rough=0.35), 0.6, var=0.06),
    'pad': grain(mat('pad', '#535B65', rough=0.6), 1.0, bump=0.2, var=0.15),
    'dark': mat('dark', '#2A3038', rough=0.8),
    'led': mat('led', '#1F6FD6', rough=0.4, emit='#1F6FD6', strength=0.4),      # painted cobalt line, not a light
    'lamp': mat('lamp', '#1F6FD6', rough=0.4, emit='#1F6FD6', strength=1.5),
}


# ---------- geometry, gathered per material into one bmesh per building ----------
def prism(bm, pts, z0, z1, smooth=True):
    lo = [bm.verts.new(V(x, y, z0)) for x, y in pts]
    hi = [bm.verts.new(V(x, y, z1)) for x, y in pts]
    for i in range(len(pts)):
        j = (i + 1) % len(pts)
        bm.faces.new((lo[i], lo[j], hi[j], hi[i])).smooth = smooth
    bm.faces.new(hi)
    bm.faces.new(lo[::-1])


def ring(bm, out, inn, z0, z1):
    ob, ot = [bm.verts.new(V(x, y, z0)) for x, y in out], [bm.verts.new(V(x, y, z1)) for x, y in out]
    ib, it = [bm.verts.new(V(x, y, z0)) for x, y in inn], [bm.verts.new(V(x, y, z1)) for x, y in inn]
    for i in range(len(out)):
        j = (i + 1) % len(out)
        bm.faces.new((ob[i], ob[j], ot[j], ot[i])).smooth = True
        bm.faces.new((ib[j], ib[i], it[i], it[j])).smooth = True
        bm.faces.new((ot[i], ot[j], it[j], it[i]))


def box(bm, cx, cy, z0, w, d, h, ang=0.0):
    c, s = math.cos(ang), math.sin(ang)
    prism(bm, [(cx + c * x - s * y, cy + s * x + c * y) for x, y in ((w / 2, d / 2), (-w / 2, d / 2), (-w / 2, -d / 2), (w / 2, -d / 2))],
          z0, z0 + h, smooth=False)


def mullions(bm, pts, z0, z1, w=0.9, d=2 * GI):
    segs = [(pts[i], pts[(i + 1) % len(pts)]) for i in range(len(pts))]
    L = [math.dist(a, b) for a, b in segs]
    n, tot = max(6, round(sum(L) / 11)), sum(L)
    for j in range(n):
        s, i = tot * j / n, 0
        while s > L[i]:
            s -= L[i]
            i += 1
        (ax, ay), (bx, by) = segs[i]
        k = s / (L[i] or 1)
        box(bm, ax + (bx - ax) * k, ay + (by - ay) * k, z0, w, d, z1 - z0, math.atan2(by - ay, bx - ax))


def cylinder(bm, x, y, z0, h, r0, r1, seg=16):
    m = bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r0, radius2=r1, depth=h)
    bmesh.ops.translate(bm, verts=m['verts'], vec=Vector(V(x, y, z0 + h / 2)))


def dome(bm, x, y, z, r):
    m = bmesh.ops.create_uvsphere(bm, u_segments=48, v_segments=24, radius=r)
    vs = m['verts']
    bmesh.ops.delete(bm, geom=[v for v in vs if v.co.z < -1e-4], context='VERTS')
    vs = [v for v in vs if v.is_valid]
    for v in vs:
        v.co.z *= DOME_H
    for f in {f for v in vs for f in v.link_faces}:
        f.smooth = True
    bmesh.ops.translate(bm, verts=vs, vec=Vector(V(x, y, z)))
    # the slit an observatory opens to the sky, facing the camera
    box(bm, x + r * 0.32, y + r * 0.32, z + r * DOME_H * 0.15, 4, 2.2 * r * 0.3, r * DOME_H * 0.8, math.radians(45))


def build(mid, site=(0, 0)):
    """One model under an empty at `site`; returns (objects, beacon) with the beacon in model-local SVG units."""
    M = MODELS[mid]
    g = {k: bmesh.new() for k in MATS}
    top = None
    for t in M['tiers']:
        z0, z1, lob = t['z'], t['z'] + t['h'], t.get('lobby', 0)
        out, inn = foot(t), foot(t, GI)
        bands = [(z0 + 2, z0 + lob - 2, 'lobby')] if lob else []
        for k in range(t['n']):
            fz = z0 + lob + k * FH
            bands.append((fz + 7, fz + 18, 'glass'))
            if k or lob:
                prism(g['trim'], foot(t, -0.6), fz - 0.7, fz + 0.7)
        cuts = [z0] + [z for a, b, _ in bands for z in (a, b)] + [z1]
        for a, b in zip(cuts[::2], cuts[1::2]):
            if b - a > 0.01:
                prism(g['body'], out, a, b)
            if b - a > 3:                   # fins on the solid bands, on the mullion rhythm, so the facade has depth
                mullions(g['trim'], out, a + 0.7, b - 0.7, w=1.3, d=1.8)
        for a, b, m in bands:
            prism(g[m], inn, a - 0.5, b + 0.5)
            mullions(g['trim'], inn, a, b)
        cap = foot(t, 1.4)
        ring(g['trim'], foot(t, -0.3), cap, z1, z1 + 1.6)
        ring(g['led'], foot(t, -0.35), foot(t, 0.2), z1 - 0.9, z1 - 0.3)   # the arc line under each parapet, Helios's edge light
        prism(g['roof'], cap, z1, z1 + 0.3, smooth=False)
        cx, cy = t.get('dx', 0), t.get('dy', 0)
        top = (cx, cy, z1)
        if t.get('dome'):
            dome(g['dome'], cx, cy, z1, t['dome'])
            top = (cx, cy, z1 + t['dome'] * DOME_H)
    for x, y, z, w, d, h in M['plant']:
        box(g['plant'], x, y, z + 0.3, w, d, h)
        box(g['trim'], x, y, z + 0.3 + h, w - 1.5, d - 1.5, 0.4)
        if min(w, d) >= 8:                  # a fan in a shroud on the bigger units
            r = min(w, d) * 0.32
            cylinder(g['trim'], x, y, z + 0.7 + h, 1.4, r, r, seg=24)
            cylinder(g['dark'], x, y, z + 0.7 + h, 1.45, r - 0.6, r - 0.6, seg=24)
    x, y, z = top
    roof, last = M['roof'], M['tiers'][-1]
    if roof == 'hq':
        prism(g['pad'], circ(0, 0, 30), 118.3, 118.6, smooth=False)
        for i in range(24):
            a = 2 * math.pi * (i + 0.5) / 24
            box(g['lamp'], 53 * math.cos(a), 53 * math.sin(a), 6.3, 1.4, 1.4, 1.2, a)
        beacon = (0, 0, 118)
    elif roof == 'spire':
        box(g['plant'], x, y, z, 10, 10, 3)
        cylinder(g['trim'], x, y, z + 3, 36, 4.5, 0.25, seg=8)
        beacon = (x, y, z + 39)
    elif roof == 'antenna':
        box(g['plant'], x, y, z, 7, 7, 3)
        cylinder(g['trim'], x, y, z + 3, 44, 1.3, 0.35, seg=8)
        for k in range(1, 4):               # cross arms
            box(g['trim'], x, y, z + 3 + 11 * k, 9 - 2 * k, 0.6, 0.6, math.radians(45))
        beacon = (x, y, z + 47)
    elif roof == 'crown':
        mullions(g['trim'], foot(last, 1.6), z, z + 10, w=1.1, d=1.1)
        ring(g['trim'], foot(last, 0.9), foot(last, 2.3), z + 9.4, z + 10.2)
        box(g['plant'], x, y, z, 3, 3, 1.6)
        cylinder(g['trim'], x, y, z, 16, 0.8, 0.45)
        beacon = (x, y, z + 16)
    elif roof == 'helipad':
        for a in range(4):
            cylinder(g['trim'], x + 9 * math.cos(a * math.pi / 2), y + 9 * math.sin(a * math.pi / 2), z, 3, 0.8, 0.8, seg=8)
        prism(g['pad'], circ(x, y, 22, 48), z + 3, z + 4)
        prism(g['trim'], circ(x, y, 22.4, 48), z + 3.2, z + 3.8)
        for i in range(16):
            a = 2 * math.pi * i / 16
            box(g['lamp'], x + 20 * math.cos(a), y + 20 * math.sin(a), z + 4, 1, 1, 0.5, a)
        beacon = (x, y, z + 4.5)
    else:                                   # mast
        box(g['plant'], x, y, z, 3, 3, 1.6)
        cylinder(g['trim'], x, y, z, 16, 0.8, 0.45)
        beacon = (x, y, z + 16)
    objs = []
    for k, bm in g.items():
        if not bm.verts:
            bm.free()
            continue
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        me = bpy.data.meshes.new(f'{mid}-{k}')
        bm.to_mesh(me)
        bm.free()
        me.materials.append(MATS[k])
        ob = bpy.data.objects.new(me.name, me)
        bpy.context.scene.collection.objects.link(ob)
        if k in ('body', 'roof'):
            bv = ob.modifiers.new('bevel', 'BEVEL')
            bv.width, bv.segments, bv.limit_method, bv.angle_limit, bv.harden_normals = 0.45, 2, 'ANGLE', math.radians(40), True
        objs.append(ob)
    pin = bpy.data.objects.new(f'{mid}-site', None)
    bpy.context.scene.collection.objects.link(pin)
    pin.location, pin.scale = V(*site, 0), (BS, BS, BS)
    for ob in objs:
        ob.parent = pin
    return objs, beacon


# ---------- scene ----------
def scene():
    for ob in list(bpy.data.objects):     # not read_factory_settings: that unloads add-ons, the Blender MCP server among them
        bpy.data.objects.remove(ob)
    bpy.data.orphans_purge(do_recursive=True)
    MATS.update((DAY_SPEC if DAY else MAT_SPEC)())
    sc = bpy.context.scene
    r = sc.render
    r.engine = 'CYCLES'
    r.resolution_x, r.resolution_y = VW * S, VH * S
    r.film_transparent = True
    r.image_settings.file_format, r.image_settings.color_mode = 'PNG', 'RGBA'
    sc.cycles.samples = 32 if PREVIEW else 128
    sc.cycles.use_denoising = True
    try:
        pr = bpy.context.preferences.addons['cycles'].preferences
        pr.compute_device_type = 'METAL'
        pr.get_devices()
        for dv in pr.devices:
            dv.use = True
        sc.cycles.device = 'GPU'
    except Exception as e:                # CPU still renders, just slower
        print('GPU unavailable:', e)
    sc.view_settings.view_transform = 'AgX'
    for look in ('AgX - Medium High Contrast', 'Medium High Contrast'):
        try:
            sc.view_settings.look = look
            break
        except TypeError:
            pass
    sc.view_settings.exposure = 0.0

    # night sky: dark at the horizon, a cool lift overhead, so the glass has something to reflect
    w = bpy.data.worlds.new('sky')
    sc.world = w
    w.use_nodes = True
    nt = w.node_tree
    tc, sep, ramp, bg = nt.nodes.new('ShaderNodeTexCoord'), nt.nodes.new('ShaderNodeSeparateXYZ'), nt.nodes.new('ShaderNodeValToRGB'), nt.nodes['Background']
    nt.links.new(tc.outputs['Generated'], sep.inputs[0])
    nt.links.new(sep.outputs['Z'], ramp.inputs['Fac'])
    nt.links.new(ramp.outputs['Color'], bg.inputs['Color'])
    sky = ((0.0, '#CBD6E1'), (0.9, '#94BAE2'), 1.0) if DAY else ((0.45, '#05090E'), (0.95, '#24384D'), 0.9)   # day: hazy horizon, pale blue zenith
    for el, (pos, col) in zip(ramp.color_ramp.elements, sky[:2]):
        el.position, el.color = pos, lin(col)
    bg.inputs['Strength'].default_value = sky[2]

    def light(kind, name, at, energy, col, size=0.0, angle=None):
        ld = bpy.data.lights.new(name, kind)
        ld.energy, ld.color = energy, lin(col)[:3]
        if kind == 'SUN':
            ld.angle = math.radians(angle or 2)
        else:
            ld.size = size
        ob = bpy.data.objects.new(name, ld)
        sc.collection.objects.link(ob)
        ob.location = at
        ob.rotation_euler = (Vector((0, 0, 0)) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
        return ob
    # key from the front right (the SVG lights right faces), short shadows that stay off the neighbours
    # high (about 63 degrees) so shadows stay short; from the right so right faces are lit and left faces sit in shade
    if DAY:                                 # the same key direction so shadows read the same; the sky does most of the fill
        light('SUN', 'key', V(500, -100, 1000), 8.0, '#FFF4E6', angle=3)
        light('AREA', 'fill', V(-150, 700, 420), 0.15e6, '#C9DCF0', size=600)
    else:
        light('SUN', 'key', V(500, -100, 1000), 6.0, '#FFE6CC', angle=2.5)
        light('AREA', 'fill', V(-150, 700, 420), 1.1e6, '#7FA6CF', size=600)
        light('AREA', 'rim', V(-700, -700, 520), 0.7e6, '#9FB8D6', size=400)

    # the table catches shadows only; the SVG draws the table itself
    me = bpy.data.meshes.new('table')
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=1200)
    bm.to_mesh(me)
    bm.free()
    tb = bpy.data.objects.new('table', me)
    sc.collection.objects.link(tb)
    tb.is_shadow_catcher = True
    me.materials.append(mat('table', '#5C636B' if DAY else '#0A1118', rough=0.55))   # what the glass reflects and the walls pick up from below
    if DAY:                                 # the page's own daylight: lights only the table, unshadowed, so cast shadows read soft grey, not black
        ob = light('SUN', 'page', V(0, 0, 1000), 9.0, '#FFFFFF')
        ob.data.use_shadow = False
        ob.light_linking.receiver_collection = bpy.data.collections.new('table-only')
        ob.light_linking.receiver_collection.objects.link(tb)

    # P(x, y, z) = [CX + (x - y)·KC, CY + (x + y)·KS - z] is a true isometric view at 1.2247 px per unit
    e = math.asin(1 / math.sqrt(3))
    cd = bpy.data.cameras.new('cam')
    cd.type, cd.ortho_scale, cd.clip_start, cd.clip_end = 'ORTHO', VW / 1.224745, 1, 6000
    cam = bpy.data.objects.new('cam', cd)
    sc.collection.objects.link(cam)
    aim = Vector(V(0, 0, CY - VH / 2))
    cam.location = aim + 2500 * Vector((math.cos(e) / math.sqrt(2), -math.cos(e) / math.sqrt(2), math.sin(e)))
    cam.rotation_euler = (math.pi / 2 - e, 0, math.pi / 4)
    sc.camera = cam
    bpy.context.view_layer.update()
    err = 0
    for x, y, z in ((0, 0, 0), (-D, 0, 0), (0, D, 50), (120, -80, 118)):
        u = world_to_camera_view(sc, cam, Vector(V(x, y, z)))
        err = max(err, abs(u.x * VW - (CX + (x - y) * KC)), abs((1 - u.y) * VH - (CY + (x + y) * KS - z)))
    assert err < 0.5, f'camera is off the SVG projection by {err:.2f} px'
    return sc


def main():
    sc = scene()
    TMP.mkdir(parents=True, exist_ok=True)
    if PREVIEW:                             # contact sheet: every model on a 6-wide grid, camera pulled back
        for i, mid in enumerate(MODELS):
            build(mid, ((i % 6 - 2.5) * 150, (i // 6 - 1.5) * 150))
        sc.camera.data.ortho_scale *= 2.1
        sc.render.filepath = str(TMP / f'{PRE}preview.png')
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(sc.render.filepath)    # over the table colour, as the page shows it
        px = np.empty(len(img.pixels), np.float32)
        img.pixels.foreach_get(px)
        px = px.reshape(-1, 4)
        a = px[:, 3:4]
        px[:, :3] = px[:, :3] * a + np.array([0xE6, 0xEA, 0xEF] if DAY else [0x0A, 0x11, 0x18]) / 255 * (1 - a)
        px[:, 3] = 1
        img.pixels.foreach_set(px.ravel())
        img.filepath_raw = str(TMP / ('preview-day.png' if DAY else 'preview-dark.png'))
        img.save()
        print('wrote', img.filepath_raw)
        return
    built = {mid: build(mid) for mid in MODELS}
    art = {}
    for mid, (objs, beacon) in built.items():
        for m2, (o2, _) in built.items():
            for ob in o2:
                ob.hide_render = m2 != mid
        png = TMP / f'{PRE}{mid}.png'
        sc.render.filepath = str(png)
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(str(png))
        W, Hh = img.size
        px = np.empty(W * Hh * 4, np.float32)
        img.pixels.foreach_get(px)
        px = px.reshape(Hh, W, 4)                 # rows run bottom-up
        ys, xs = np.nonzero(px[..., 3] > 0.02)
        x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
        x0, y0 = x0 - x0 % 2, y0 - y0 % 2         # even px, so the box is whole viewBox halves
        x1, y1 = x1 + x1 % 2, y1 + y1 % 2
        out = bpy.data.images.new(mid, int(x1 - x0), int(y1 - y0), alpha=True)
        out.pixels.foreach_set(np.ascontiguousarray(px[y0:y1, x0:x1]).ravel())
        webp = TMP / f'{PRE}{mid}.webp'
        out.filepath_raw, out.file_format = str(webp), 'WEBP'
        out.save(quality=86)
        M = MODELS[mid]
        art[mid] = dict(name=M['name'], tiers=M['tiers'], beacon=[round(v, 2) for v in beacon],
                        x=x0 / S, y=(Hh - y1) / S, w=(x1 - x0) / S, h=(y1 - y0) / S,
                        src='data:image/webp;base64,' + base64.b64encode(webp.read_bytes()).decode())
    rows = ',\n'.join(f'  {json.dumps(k)}: {json.dumps(v, separators=(",", ":"))}' for k, v in art.items())
    OUT.write_text('/* Agent city building models, rendered in Blender by city3d.py. Generated: do not edit.\n'
                   '   Per model: tiers and beacon in building-local ground units; x, y, w, h: the sprite in the city viewBox\n'
                   '   with the model at the centre site (agents.js shifts it to its own site). */\n'
                   f'window.HeliosCityArt{"Day" if DAY else ""} = {{\n{rows}\n}};\n', encoding='utf-8')
    print('wrote', OUT, f'({OUT.stat().st_size // 1024} KB)')


if __name__ == '__main__':
    main()
