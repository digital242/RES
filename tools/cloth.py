# Simulates the bedding and cushions once and saves them as plain meshes.
# Usage: python cloth.py <out folder> pillow|cushion|duvet|throw   (needs the bpy package)
import bpy, bmesh, sys, os, json, math, random
from mathutils import noise, Vector
OUT = sys.argv[1]; which = sys.argv[2]

def clean():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.gravity = (0, 0, -9.81)

def grid(name, w, d, step):
    nx, ny = round(w / step), round(d / step)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new('uv')
    v = [[bm.verts.new((-w / 2 + w * i / nx, -d / 2 + d * j / ny, 0)) for i in range(nx + 1)] for j in range(ny + 1)]
    for j in range(ny):
        for i in range(nx):
            f = bm.faces.new((v[j][i], v[j][i + 1], v[j + 1][i + 1], v[j + 1][i]))
            for l in f.loops: l[uv].uv = (l.vert.co.x + w / 2, l.vert.co.y + d / 2)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); return o

def cloth(o, mass=.3, tension=15, bending=.5, pressure=None, shrink=0, quality=8, selfc=False):
    m = o.modifiers.new('c', 'CLOTH'); s = m.settings
    s.quality = quality; s.mass = mass; s.tension_stiffness = s.compression_stiffness = tension; s.shear_stiffness = tension / 2; s.bending_stiffness = bending
    s.air_damping = 2; s.shrink_min = shrink
    if pressure: s.use_pressure = True; s.uniform_pressure_force = pressure
    m.collision_settings.distance_min = .008; m.collision_settings.collision_quality = 3
    m.collision_settings.use_self_collision = selfc; m.collision_settings.self_distance_min = .006
    return m

def run(o, frames):
    sc = bpy.context.scene; sc.frame_end = frames
    for m in o.modifiers:
        if m.type == 'CLOTH': m.point_cache.frame_end = frames
    for f in range(1, frames + 1): sc.frame_set(f)

def save(o, name, target, smooth=2, thick=0):
    dg = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    n = bpy.data.objects.new('out', me); bpy.context.collection.objects.link(n); bpy.context.view_layer.objects.active = n
    if name in ('duvet', 'throw'):  # fine creases that the simulation grid is too coarse for
        for v in me.vertices:
            c = v.co; r = 1 - abs(noise.noise(Vector((c.x * 3.1 + c.y * 2, c.y * 5.5 - c.x, 3)))) * 2; q = 1 - abs(noise.noise(Vector((c.x * 7, c.y * 4 + c.x * 3, 8)))) * 2
            v.co.z += (max(r, 0) ** 3 * .016 + max(q, 0) ** 3 * .007)
    for p in me.polygons: p.use_smooth = True
    n.modifiers.new('s', 'SMOOTH').iterations = smooth
    if thick: t = n.modifiers.new('t', 'SOLIDIFY'); t.thickness = thick; t.offset = 1
    tris = sum(len(p.vertices) - 2 for p in me.polygons) * (2 if thick else 1)
    if tris > target: n.modifiers.new('d', 'DECIMATE').ratio = target / tris
    n.modifiers.new('tri', 'TRIANGULATE')
    dg.update(); m = n.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    uv = m.uv_layers[0].data; P, N, U = [], [], []
    W = o.matrix_world.copy(); R = W.to_3x3()
    for l in m.loops:
        c = W @ m.vertices[l.vertex_index].co; k = R @ m.corner_normals[l.index].vector
        P += [round(c.x, 4), round(c.z, 4), round(-c.y, 4)]; N += [round(k.x, 3), round(k.z, 3), round(-k.y, 3)]; U += [round(uv[l.index].uv.x, 4), round(uv[l.index].uv.y, 4)]
    json.dump({'p': P, 'n': N, 'u': U}, open(f'{OUT}/{name}.json', 'w'))
    zs = P[1::3]; print(name, len(P) // 9, 'tris, height', min(zs), max(zs), 'x', min(P[0::3]), max(P[0::3]), 'z', min(P[2::3]), max(P[2::3]))

def box(w, d, z0, z1, y=0, r=.05, friction=20):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, y, (z0 + z1) / 2)); o = bpy.context.object; o.scale = (w, d, z1 - z0)
    bpy.ops.object.transform_apply(scale=True); b = o.modifiers.new('b', 'BEVEL'); b.width = r; b.segments = 4
    o.modifiers.new('col', 'COLLISION'); o.collision.thickness_outer = .006; o.collision.cloth_friction = friction; return o

def pillow(name, w, d, pressure, seed, press=0, target=1500):
    clean(); random.seed(seed)
    a = grid('p', w, d, .021); bm = bmesh.new(); bm.from_mesh(a.data)
    dup = bmesh.ops.duplicate(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:]); vs = [g for g in dup['geom'] if isinstance(g, bmesh.types.BMVert)]
    bmesh.ops.reverse_faces(bm, faces=[g for g in dup['geom'] if isinstance(g, bmesh.types.BMFace)])
    for v in bm.verts: v.co.z = .004
    for v in vs: v.co.z = -.004
    bmesh.ops.remove_doubles(bm, verts=[v for v in bm.verts if abs(abs(v.co.x) - w / 2) < 1e-4 or abs(abs(v.co.y) - d / 2) < 1e-4], dist=.009)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(a.data); bm.free()
    for v in a.data.vertices: v.co.z += noise.noise(Vector((v.co.x * 9 + seed, v.co.y * 9, 0))) * .004
    bpy.context.scene.gravity = (0, 0, 0); cloth(a, .25, 12, .15, pressure, -.04, 6); run(a, 45); save(a, name, target, 1)

if which == 'pillow': pillow('pillow', .74, .5, 2.6, 3)
if which == 'cushion': pillow('cushion', .5, .5, 3.2, 11, target=1300)
if which == 'duvet':  # mattress top at .50, bed head at y=+1, foot at y=-1
    clean(); box(1.86, 2.02, .1, .5, 0, .07); box(3.4, 4, -.1, .0, 0, .01)
    o = grid('duvet', 2.5, 1.72, .026); o.location = (0, -.36, .56)
    for v in o.data.vertices:
        c = v.co; v.co.z += noise.noise(Vector((c.x * 2.3, c.y * 2.3, 4))) * .05 + noise.noise(Vector((c.x * 6, c.y * 5, 9))) * .022
    cloth(o, .5, 14, 3.2, None, -.05, 7); run(o, 60); save(o, 'duvet', 9000, 2, .035)
if which == 'throw':
    clean(); box(1.94, 2.1, .1, .545, 0, .09); box(3.4, 4, -.1, .0, 0, .01)
    o = grid('throw', 2.7, .62, .022); o.location = (0, -.62, .6); o.rotation_euler = (0, 0, .05)
    for v in o.data.vertices:
        c = v.co; v.co.z += noise.noise(Vector((c.x * 3, c.y * 7, 2))) * .05
    cloth(o, .3, 10, .8, None, -.03, 7); run(o, 60); save(o, 'throw', 4200, 2, .012)
