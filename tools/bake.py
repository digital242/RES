# Unwraps the house and path-traces its light into textures with Blender's Cycles.
# Usage: python bake.py <work folder> cull | unwrap <atlas> | export | view <name> | bake <atlas> <sky|sun|lamp> <size> <samples> [<group-surface>]
import bpy, sys, json, math, os
import numpy as np
from mathutils import Vector
W, CMD = sys.argv[1], sys.argv[2]
SUN = Vector((.235, -.593, .770))  # mid-morning, towards the sun
ALBEDO = dict(stucco=(.80, .78, .74), dark=(.065, .075, .088), soffit=(.09, .085, .08), paving=(.42, .42, .42), brick=(.30, .13, .09), rock=(.5, .5, .49), bark=(.11, .07, .045),
  wall=(.76, .70, .60), wood=(.38, .21, .095), floor=(.42, .26, .14), sofa=(.56, .49, .41), cloth=(.74, .69, .61), accent=(.33, .075, .035), rug=(.60, .53, .43), stone=(.58, .53, .46), tile=(.60, .56, .49),
  ceil=(.84, .83, .80), ceramic=(.85, .85, .84), metal=(.03, .032, .036), brass=(.45, .28, .1), steel=(.45, .47, .48), screen=(.01, .01, .012), pot=(.09, .09, .092), curtain=(.82, .80, .75), art1=(.55, .4, .3), art2=(.45, .42, .33), leafSolid=(.07, .14, .045), mirror=(.6, .6, .6))
SKIP = {'glass', 'lamp', 'shade', 'mirror'}  # drawn without a light map
ATLAS = {'site': 'low', 'f1': 'low', 'f2': 'high', 'roof': 'high'}

def load():
    raw = np.fromfile(f'{W}/house.bin', 'f4'); out = []
    for e in json.load(open(f'{W}/house.json'))['index']:
        o, n = e['at'] // 4, e['n']; p = raw[o:o + n * 3].reshape(-1, 3); q = raw[o + n * 3:o + n * 6].reshape(-1, 3); u = raw[o + n * 6:o + n * 8].reshape(-1, 2)
        t = p.reshape(-1, 3, 3); ok = np.linalg.norm(np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]), axis=1) > 1e-9; k = np.repeat(ok, 3)
        out.append(dict(g=e['g'], mat=e['mat'], p=p[k], n=q[k], u=u[k]))
    f = f'{W}/seen.npy'
    if os.path.exists(f):
        seen, at = np.load(f), 0
        for d in out: n = len(d['p']) // 3; k = np.repeat(seen[at:at + n], 3); at += n; d.update(p=d['p'][k], n=d['n'][k], u=d['u'][k])
    return out
def cull(H):  # drop faces that are buried inside another solid
    from mathutils.bvhtree import BVHTree
    solid = {'wall', 'stucco', 'ceil', 'floor', 'paving', 'dark', 'soffit', 'wood', 'stone', 'tile', 'brick', 'metal', 'steel', 'screen'}
    P = np.concatenate([d['p'] for d in H if d['mat'] in solid]); t = BVHTree.FromPolygons(P.tolist(), np.arange(len(P)).reshape(-1, 3).tolist(), all_triangles=True); seen = []
    w = [(a, b, 1 - a - b) for a, b in ((.33, .33), (.98, .01), (.01, .98), (.01, .01), (.49, .49), (.02, .49), (.49, .02), (.7, .15), (.15, .7), (.15, .15), (.4, .2), (.2, .4), (.25, .25), (.85, .07), (.07, .85), (.07, .07))]
    for d in H:
        T = d['p'].reshape(-1, 3, 3)
        for v in T:
            n = np.cross(v[1] - v[0], v[2] - v[0]); n /= np.linalg.norm(n); keep = d['mat'] not in solid
            if n[1] < -.9 and v[:, 1].max() < .03: seen.append(False); continue
            if not keep:
                N = Vector(n.tolist())
                for a, b, c in w:
                    q = v[0] * a + v[1] * b + v[2] * c + n * .0015; hit = t.ray_cast(Vector(q.tolist()), N, 30)
                    if hit[0] is None or hit[1].dot(N) < 0: keep = True; break
            seen.append(keep)
    np.save(f'{W}/seen.npy', np.array(seen)); print('kept', sum(seen), 'of', len(seen))
def B3(a): return np.stack([a[:, 0], -a[:, 2], a[:, 1]], 1)
def material(name):
    m = bpy.data.materials.get(name)
    if m: return m
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); out = nt.nodes.new('ShaderNodeOutputMaterial'); d = nt.nodes.new('ShaderNodeBsdfDiffuse'); d.inputs[0].default_value = (*ALBEDO.get(name, (.5, .5, .5)), 1)
    if name == 'curtain':  # sheer: some light passes through, some scatters
        tr = nt.nodes.new('ShaderNodeBsdfTransparent'); tl = nt.nodes.new('ShaderNodeBsdfTranslucent'); tl.inputs[0].default_value = (.8, .78, .72, 1); a = nt.nodes.new('ShaderNodeMixShader'); b = nt.nodes.new('ShaderNodeMixShader')
        a.inputs[0].default_value = .5; nt.links.new(d.outputs[0], a.inputs[1]); nt.links.new(tl.outputs[0], a.inputs[2]); b.inputs[0].default_value = .35; nt.links.new(a.outputs[0], b.inputs[1]); nt.links.new(tr.outputs[0], b.inputs[2]); nt.links.new(b.outputs[0], out.inputs[0])
    elif name == 'shade':
        e = nt.nodes.new('ShaderNodeBsdfTransparent'); e.inputs[0].default_value = (.75, .68, .55, 1); nt.links.new(e.outputs[0], out.inputs[0])
    else: nt.links.new(d.outputs[0], out.inputs[0])
    return m
def mesh(name, parts, weld=True):
    V, F, M, mats, base = [], [], [], [], 0
    for d in parts:
        p = B3(d['p'])
        if weld: key = np.round(p * 20000).astype('i8'); _, i, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); v, f = p[i], inv.reshape(-1, 3)
        else: v, f = p, np.arange(len(p)).reshape(-1, 3)
        if d['mat'] not in mats: mats.append(d['mat'])
        V.append(v); F.append(f + base); M.append(np.full(len(f), mats.index(d['mat']), 'i4')); base += len(v)
    V, F, M = np.concatenate(V).astype('f4'), np.concatenate(F).astype('i4'), np.concatenate(M)
    me = bpy.data.meshes.new(name); me.vertices.add(len(V)); me.vertices.foreach_set('co', V.ravel()); me.loops.add(F.size); me.loops.foreach_set('vertex_index', F.ravel()); me.polygons.add(len(F)); me.polygons.foreach_set('loop_start', np.arange(0, F.size, 3, 'i4'))
    for m in mats: me.materials.append(material(m))
    me.polygons.foreach_set('material_index', M); me.update(calc_edges=True); o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    nn = np.concatenate([B3(d['n']) for d in parts]); nn /= np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-6); me.polygons.foreach_set('use_smooth', np.ones(len(F), bool)); me.normals_split_custom_set(nn.tolist())
    return o
def atlas_parts(H, a): return [d for d in H if ATLAS[d['g']] == a and d['mat'] not in SKIP]

def world(sky=1.0, sun=0.0, gradient=True):
    sc = bpy.context.scene; w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; nt = w.node_tree; bg = nt.nodes['Background']; bg.inputs[1].default_value = sky
    if gradient:
        g = nt.nodes.new('ShaderNodeTexCoord'); s = nt.nodes.new('ShaderNodeSeparateXYZ'); r = nt.nodes.new('ShaderNodeValToRGB'); nt.links.new(g.outputs['Generated'], s.inputs[0]); nt.links.new(s.outputs[2], r.inputs[0]); nt.links.new(r.outputs[0], bg.inputs[0])
        r.color_ramp.elements[0].color = (1.12, 1.08, 1.0, 1); r.color_ramp.elements[1].color = (.62, .82, 1.12, 1); r.color_ramp.elements[1].position = .8
    if sun:
        l = bpy.data.lights.new('sun', 'SUN'); l.energy = sun; l.angle = .012; l.color = (1, .95, .87); o = bpy.data.objects.new('sun', l); o.rotation_euler = SUN.to_track_quat('Z', 'Y').to_euler(); sc.collection.objects.link(o)
def lamps(k=1.0):
    for i, e in enumerate(json.load(open(f'{W}/house.json'))['lights']):
        x, z, y = e['p'][0], -e['p'][2], e['p'][1]; kind = e['kind']; rot = (0, 0, 0)
        if kind == 'spot': l = bpy.data.lights.new('s', 'SPOT'); l.energy = 62; l.spot_size = 1.75; l.spot_blend = .8; l.shadow_soft_size = .03
        elif kind == 'pendant': l = bpy.data.lights.new('p', 'POINT'); l.energy = 34; l.shadow_soft_size = .06
        elif kind == 'table': l = bpy.data.lights.new('t', 'POINT'); l.energy = 9; l.shadow_soft_size = .05
        else:
            l = bpy.data.lights.new('l', 'AREA'); l.shape = 'RECTANGLE'; l.energy = 11 * e['l']; along = e['axis'] == 'x'; l.size = e['l'] if along else .02; l.size_y = .02 if along else e['l']
        l.energy *= k; l.color = (1, .87, .72); o = bpy.data.objects.new('l', l); o.location = (x, z, y); bpy.context.scene.collection.objects.link(o)
def scene(H):
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.render.threads_mode = 'FIXED'; sc.render.threads = 4
    c = sc.cycles; c.max_bounces = 8; c.diffuse_bounces = 7; c.transparent_max_bounces = 12; c.sample_clamp_indirect = 8; c.caustics_reflective = c.caustics_refractive = False
    # lawn, garden trees as rough blockers, closed front door
    def plane(n, col, s, z): bpy.ops.mesh.primitive_plane_add(size=s, location=(6.5, -6, z)); o = bpy.context.object; ALBEDO[n] = col; o.data.materials.append(material(n)); o.name = n; return o
    plane('lawnfar', (.085, .13, .045), 300, -.004); bpy.ops.mesh.primitive_cube_add(size=1, location=(6.6, -10.84, 1.6)); d = bpy.context.object; d.scale = (1.96, .06, 2.28); d.data.materials.append(material('dark'))

bpy.ops.wm.read_factory_settings(use_empty=True)
if CMD == 'cull': cull(load())
elif CMD == 'unwrap':
    a = sys.argv[3]; H = load(); P = atlas_parts(H, a); o = mesh(a, P); me = o.data; bpy.context.view_layer.objects.active = o; o.select_set(True); me.uv_layers.new(name='lm')
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0, area_weight=.3, scale_to_bounds=False); bpy.ops.object.mode_set(mode='OBJECT')
    n = len(me.loops); uv = np.empty(n * 2, 'f4'); me.uv_layers['lm'].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
    at, m = 0, None
    for d in P:  # pleated curtains keep their own flat layout
        k = len(d['p'])
        if d['mat'] == 'curtain': uv[at:at + k] = d['u'] + np.repeat(np.floor(np.arange(k // 3) / (k // 3)), 3)[:, None]
        at += k
    me.uv_layers['lm'].data.foreach_set('uv', uv.ravel()); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.average_islands_scale(); bpy.ops.object.mode_set(mode='OBJECT')
    k = np.repeat(np.concatenate([np.full(len(d['p']), .5 if d['g'] == 'site' else 1.35 if d['mat'] in ('cloth', 'accent', 'sofa') else 1, 'f4') for d in P]), 2); q = np.empty(n * 2, 'f4'); me.uv_layers['lm'].data.foreach_get('uv', q); me.uv_layers['lm'].data.foreach_set('uv', q * k)  # the garden needs less detail
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.pack_islands(rotate=True, rotate_method='CARDINAL', scale=True, margin_method='FRACTION', margin=.00075, shape_method='AABB'); bpy.ops.object.mode_set(mode='OBJECT')
    me.uv_layers['lm'].data.foreach_get('uv', q := np.empty(n * 2, 'f4')); q = q.reshape(-1, 2); np.save(f'{W}/uv_{a}.npy', q)
    p = np.concatenate([d['p'] for d in P]).reshape(-1, 3, 3); A = np.linalg.norm(np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]), axis=1).sum() / 2; t = q.reshape(-1, 3, 2); e, f = t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]; U = np.abs(e[:, 0] * f[:, 1] - e[:, 1] * f[:, 0]).sum() / 2
    print(a, 'area m2', round(float(A)), 'uv filled', round(float(U), 3), 'cm per texel at 4096', round(float(math.sqrt(A / U) / 4096 * 100), 2), 'range', q.min(), q.max())
elif CMD == 'view':
    H = load(); scene(H); mesh('all', [d for d in H if d['mat'] not in ('glass', 'lamp')], weld=False); sc = bpy.context.scene
    V = dict(living=((7.35, 9.7, .45), (10.7, 7.4), 'day'), bed=((9.3, 7.7, 4.05), (12.2, 10.2), 'day'), bednight=((4.05, 8.95, .45), (1.2, 11.2), 'night'), dining=((7.9, 4.4, .45), (6, 1.6), 'day'), out=((1.5, 24, 0), (6.6, 8), 'out'))
    (x, z, y), (lx, lz), kind = V[sys.argv[3]]
    if kind == 'night': world(.02); lamps()
    else: world(1, 6.9); lamps(.5)
    c = bpy.data.cameras.new('c'); o = bpy.data.objects.new('c', c); sc.collection.objects.link(o); sc.camera = o; o.location = (x, -z, y + 1.6); o.rotation_euler = (Vector((lx, -lz, y + (3 if kind == 'out' else 1.1))) - o.location).to_track_quat('-Z', 'Y').to_euler(); c.lens = 20 if kind != 'out' else 32; c.clip_start = .02
    sc.render.resolution_x, sc.render.resolution_y = 900, 560; sc.cycles.samples = 40; sc.cycles.use_denoising = True; sc.view_settings.view_transform = 'AgX'; sc.view_settings.exposure = {'day': 1.3, 'night': 1.2, 'out': -.6}[kind]; sc.render.filepath = f'{W}/v_{sys.argv[3]}.png'; bpy.ops.render.render(write_still=True)
elif CMD == 'bake':  # low | high | lawn; writes raw light as .npy
    import time; a, kind, N, spp = sys.argv[3], sys.argv[4], int(sys.argv[5]), int(sys.argv[6]); H = load(); scene(H); sc = bpy.context.scene; hide = {'glass', 'lamp', 'mirror'}
    if a == 'lawn':
        t = mesh('lawn', [dict(g='site', mat='lawn', p=np.array([[-13.5, 0, -14], [-13.5, 0, 26], [26.5, 0, 26], [-13.5, 0, -14], [26.5, 0, 26], [26.5, 0, -14]], 'f4'), n=np.tile([0., 1, 0], (6, 1)), u=None)]); uv = np.array([[0, 0], [0, 1], [1, 1], [0, 0], [1, 1], [1, 0]], 'f4'); rest = [d for d in H if d['mat'] not in hide]
    elif len(sys.argv) > 7:  # recalculate one surface only, such as roof-ceil, and keep the rest of the atlas
        P = atlas_parts(H, a); own = [f"{d['g']}-{d['mat']}" == sys.argv[7] for d in P]; uv = np.load(f'{W}/uv_{a}.npy')[np.repeat(own, [len(d['p']) for d in P])]; t = mesh(a, [d for d, k in zip(P, own) if k])
        rest = [d for d in H if d['mat'] not in hide and f"{d['g']}-{d['mat']}" != sys.argv[7]]
    else: t = mesh(a, atlas_parts(H, a)); uv = np.load(f'{W}/uv_{a}.npy'); rest = [d for d in H if d['mat'] not in hide and (ATLAS[d['g']] != a or d['mat'] in SKIP)]
    mesh('rest', rest, weld=False); t.data.uv_layers.new(name='lm').data.foreach_set('uv', uv.ravel())
    if kind == 'sky': world(1)
    elif kind == 'sun': world(0, 6.9)
    else: world(0); lamps()
    im = bpy.data.images.new('bake', N, N, alpha=False, float_buffer=True); im.colorspace_settings.name = 'Non-Color'
    for m in t.data.materials: n = m.node_tree.nodes.new('ShaderNodeTexImage'); n.image = im; m.node_tree.nodes.active = n
    for o in bpy.context.selected_objects: o.select_set(False)
    t.select_set(True); bpy.context.view_layer.objects.active = t; sc.cycles.samples = spp; sc.cycles.use_adaptive_sampling = False; t0 = time.time()
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'INDIRECT'} if kind == 'sun' else {'DIRECT', 'INDIRECT'}, margin=max(3, N // 512), margin_type='EXTEND', use_clear=True)
    px = np.empty(N * N * 4, 'f4'); im.pixels.foreach_get(px); new = px.reshape(N, N, 4)[..., :3].astype('f2')
    if len(sys.argv) > 7:
        from PIL import Image, ImageDraw
        m = Image.new('1', (N, N)); g = ImageDraw.Draw(m)
        for q in (uv.reshape(-1, 6) * N - .5).tolist(): g.polygon(q, fill=1)
        old = np.load(f'{W}/raw_{a}_{kind}.npy'); new = np.where(np.array(m)[..., None], new, old)
    np.save(f'{W}/raw_{a}_{kind}.npy', new); print(a, kind, 'baked in', round(time.time() - t0), 's, mean', px.reshape(-1, 4)[:, :3].mean(0))
elif CMD == 'export':  # mesh.bin with both texture layouts, for pack.js
    H = load(); uv = {a: np.load(f'{W}/uv_{a}.npy') for a in ('low', 'high')}; at = dict(low=0, high=0); out, meta, o = [], [], 0
    for d in H:
        n = len(d['p']); e = dict(g=d['g'], mat=d['mat'], n=n); A = ATLAS[d['g']]
        cols = dict(p=d['p'], nn=d['n'], u=d['u'])
        if d['mat'] not in SKIP: cols['l'] = uv[A][at[A]:at[A] + n]; at[A] += n
        for k, v in cols.items(): b = v.astype('<f4').tobytes(); e[k] = o; o += len(b); out.append(b)
        if n: meta.append(e)
    assert all(at[a] == len(uv[a]) for a in at), 'light map layout does not match'
    open(f'{W}/mesh.bin', 'wb').write(b''.join(out)); json.dump(meta, open(f'{W}/mesh.json', 'w')); print('exported', o >> 20, 'MB')
