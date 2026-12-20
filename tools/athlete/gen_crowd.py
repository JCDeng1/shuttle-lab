"""Generate instanced-crowd meshes (CC0 MakeHuman low-poly proxies) for Shuttle Lab.

Output /home/claude/mh/build/crowd.glb with static meshes
  {sit,cheer}_{body,head}_{m,f}
and crowd_meta.json (head pivots). Origin of every body mesh = centre of the seat surface
(feet rest 0.44 m below on the tread). Heads are exported around their neck pivot.
Vertex colour COLOR_0: R = skin weight, G = "dark fixed" (shoes), B = hair (head meshes) / shirt (body).
"""
exec(open('/home/claude/mh/mhinit.py').read())
import bpy, bmesh, json, os, math
from mathutils import Vector, Matrix

HumanService = imp("mpfb.services.humanservice", "HumanService")
AssetService = imp("mpfb.services.assetservice", "AssetService")
OUT = "/home/claude/mh/build"
SEAT_H = 0.44

BODIES = {
    "m": ({"gender": 1.0, "age": 0.5, "muscle": 0.5, "weight": 0.55, "proportions": 0.5, "height": 0.5, "cupsize": 0.5, "firmness": 0.5,
           "race": {"asian": 0.6, "caucasian": 0.3, "african": 0.1}}, "male1591"),
    "f": ({"gender": 0.0, "age": 0.45, "muscle": 0.45, "weight": 0.5, "proportions": 0.5, "height": 0.45, "cupsize": 0.5, "firmness": 0.5,
           "race": {"asian": 0.6, "caucasian": 0.3, "african": 0.1}}, "female1605"),
}

# desired bone directions in Blender armature space (+Z up, character faces -Y, character right = -X)
POSES = {
    "sit": {
        "spine_01": (0, 0.06, 1), "spine_02": (0, 0.02, 1), "spine_03": (0, -0.02, 1),
        "thigh_l": (0.10, -1, -0.06), "thigh_r": (-0.10, -1, -0.06),
        "calf_l": (0.04, -0.12, -1), "calf_r": (-0.04, -0.12, -1),
        "foot_l": (0.05, -0.9, -0.35), "foot_r": (-0.05, -0.9, -0.35),
        "upperarm_l": (0.18, -0.30, -1), "upperarm_r": (-0.18, -0.30, -1),
        "lowerarm_l": (-0.25, -1, -0.25), "lowerarm_r": (0.25, -1, -0.25),
        "hand_l": (-0.2, -1, -0.35), "hand_r": (0.2, -1, -0.35),
        "neck_01": (0, -0.12, 1), "head": (0, -0.05, 1),
    },
    "cheer": {
        "spine_01": (0, 0.02, 1), "spine_02": (0, 0.0, 1), "spine_03": (0, -0.02, 1),
        "thigh_l": (0.07, 0, -1), "thigh_r": (-0.07, 0, -1),
        "calf_l": (0.02, 0.04, -1), "calf_r": (-0.02, 0.04, -1),
        "upperarm_l": (0.55, -0.12, 1), "upperarm_r": (-0.55, -0.12, 1),
        "lowerarm_l": (0.22, -0.18, 1), "lowerarm_r": (-0.22, -0.18, 1),
        "hand_l": (0.15, -0.1, 1), "hand_r": (-0.15, -0.1, 1),
        "neck_01": (0, -0.08, 1), "head": (0, -0.04, 1),
    },
}
ORDER = ["pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "head",
         "clavicle_l", "upperarm_l", "lowerarm_l", "hand_l", "clavicle_r", "upperarm_r", "lowerarm_r", "hand_r",
         "thigh_l", "calf_l", "foot_l", "thigh_r", "calf_r", "foot_r"]


KEEP = set()


def clear_scene():
    for o in list(bpy.data.objects):
        if o.name not in KEEP:
            bpy.data.objects.remove(o, do_unlink=True)


def pose(rig, spec):
    for name in ORDER:
        if name not in spec:
            continue
        pb = rig.pose.bones[name]
        bpy.context.view_layer.update()
        M = pb.matrix.copy()
        cur = (M.to_3x3() @ Vector((0, 1, 0))).normalized()
        want = Vector(spec[name]).normalized()
        q = cur.rotation_difference(want)
        R = q.to_matrix().to_4x4()
        T = Matrix.Translation(M.translation)
        pb.matrix = T @ R @ Matrix.Translation(-M.translation) @ M
    bpy.context.view_layer.update()


def build(key, pose_name):
    clear_scene()
    macro, proxy = BODIES[key]
    body = HumanService.create_human(macro_detail_dict=macro)
    HumanService.add_builtin_rig(body, "game_engine")
    pp = AssetService.find_asset_absolute_path(proxy + ".proxy", asset_subdir="proxymeshes") or \
        AssetService.find_asset_absolute_path(proxy + ".mhclo", asset_subdir="proxymeshes")
    HumanService.add_mhclo_asset(pp, body, asset_type="Proxymeshes", material_type="GAMEENGINE")
    prox = [o for o in bpy.data.objects if o.type == 'MESH' and o is not body and proxy in o.name][0]
    rig = body.parent
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='POSE')
    pose(rig, POSES[pose_name])
    bpy.ops.object.mode_set(mode='OBJECT')
    dg = bpy.context.evaluated_depsgraph_get()
    ev = prox.evaluated_get(dg)
    me = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=dg)
    world = prox.matrix_world.copy()
    me.transform(world)
    # dominant bone per vertex (from the original proxy's weights)
    gname = {g.index: g.name for g in prox.vertex_groups}
    dom = []
    for v in prox.data.vertices:
        best, bw = "", -1
        for ge in v.groups:
            if ge.weight > bw:
                best, bw = gname.get(ge.group, ""), ge.weight
        dom.append(best)
    # pivots
    def bone_head(n):
        return rig.matrix_world @ rig.pose.bones[n].head
    pelvis = bone_head("pelvis")
    neck = bone_head("neck_01")
    head_top = max(v.co.z for i, v in enumerate(me.vertices) if dom[i] in ("head",))
    head_center = sum((v.co for i, v in enumerate(me.vertices) if dom[i] == "head"), Vector()) / max(1, sum(1 for d in dom if d == "head"))
    return me, dom, pelvis, neck, head_top, head_center


def split_and_colour(me, dom, origin, neck, head_top, head_center, pose_name, key):
    bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
    is_head = [d in ("head", "neck_01") for d in dom]
    results = {}
    for part in ("body", "head"):
        b2 = bm.copy(); b2.verts.ensure_lookup_table()
        kill = [v for v in b2.verts if (is_head[v.index] if part == "body" else not is_head[v.index])]
        # keep faces that straddle the cut on the head side for a closed neck
        bmesh.ops.delete(b2, geom=kill, context='VERTS')
        m2 = bpy.data.meshes.new(f"{pose_name}_{part}_{key}")
        # colour masks
        col = m2.color_attributes.new("Col", 'BYTE_COLOR', 'POINT') if False else None
        b2.to_mesh(m2)
        col = m2.color_attributes.new("Col", 'FLOAT_COLOR', 'POINT')
        # map back to dominant bone via nearest original index (b2 keeps order of survivors)
        survivors = [i for i in range(len(dom)) if not (is_head[i] if part == "body" else not is_head[i])]
        pivot = Vector((origin.x, origin.y, origin.z)) if part == "body" else neck
        for vi, v in enumerate(m2.vertices):
            d = dom[survivors[vi]]
            co = v.co
            skin = shoes = hair = shirt = 0.0
            if part == "head":
                if d == "neck_01":
                    skin = 1
                else:
                    rel = co - head_center
                    front = rel.y < -0.045  # face side (-Y)
                    top = co.z > head_top - 0.1
                    nape = head_center.z - (0.16 if key == "f" else 0.085)
                    back = rel.y > -0.02 and co.z > nape
                    temples = abs(rel.x) > 0.062 and co.z > head_center.z + 0.005 and rel.y > -0.06
                    if top or ((back or temples) and not front):
                        hair = 1
                    else:
                        skin = 1
            else:
                if d.startswith(("hand", "lowerarm", "index", "middle", "ring", "pinky", "thumb")):
                    skin = 1
                elif d.startswith(("foot", "ball")):
                    shoes = 1
                elif d.startswith(("upperarm", "clavicle", "spine")):
                    shirt = 1
                # pelvis / thigh / calf -> trousers (instance colour 2)
            col.data[vi].color = (skin, shoes, hair if part == "head" else shirt, 1.0)
            v.co = co - pivot
        m2.update()
        results[part] = m2
    bm.free()
    return results


meta = {"seatHeight": SEAT_H}
made = []
for key in BODIES:
    for pose_name in POSES:
        me, dom, pelvis, neck, head_top, head_center = build(key, pose_name)
        zs = [v.co.z for v in me.vertices]
        ys = [v.co.y for v in me.vertices]
        floor_z = min(zs)
        if pose_name == "sit":
            # seat surface ~ bottom of the buttocks: lowest pelvis/thigh-root vertex
            seat_z = min(v.co.z for i, v in enumerate(me.vertices) if dom[i] in ("pelvis", "thigh_l", "thigh_r") and v.co.z < pelvis.z + 0.02)
            origin = Vector((pelvis.x, pelvis.y + 0.02, seat_z))
            # feet must land SEAT_H below the seat: report the actual drop for the runtime
            drop = seat_z - floor_z
        else:
            origin = Vector((pelvis.x, pelvis.y, floor_z + SEAT_H))
            drop = SEAT_H
        parts = split_and_colour(me, dom, origin, neck, head_top, head_center, pose_name, key)
        rel_neck = neck - origin
        # glTF space: (x, z, -y); Blender character faces -Y -> glTF +Z
        meta[f"{pose_name}_{key}"] = {"neck": [round(rel_neck.x, 4), round(rel_neck.z, 4), round(-rel_neck.y, 4)], "feetDrop": round(drop, 4)}
        for part, m2 in parts.items():
            o = bpy.data.objects.new(m2.name, m2)
            bpy.context.scene.collection.objects.link(o)
            made.append(o)
            KEEP.add(o.name)
        print("POSE", key, pose_name, "verts", len(me.vertices), "drop %.3f" % drop, "neck", meta[f"{pose_name}_{key}"]["neck"])
        # keep the made objects but drop the human for the next build
        clear_scene()

for o in made:
    mat = bpy.data.materials.new("crowd")
    o.data.materials.append(mat)
bpy.ops.object.select_all(action="DESELECT")
for o in made:
    o.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT + "/crowd.glb", export_format='GLB', use_selection=True, export_yup=True,
                          export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_normals=True,
                          export_texcoords=False, export_materials='PLACEHOLDER')
json.dump(meta, open(OUT + "/crowd_meta.json", "w"), indent=1)
print("DONE", os.path.getsize(OUT + "/crowd.glb"))
