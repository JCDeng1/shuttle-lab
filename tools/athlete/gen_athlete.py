"""Generate the realistic Shuttle Lab athlete (CC0 MakeHuman assets) as a glTF.

Outputs (in /home/claude/mh/build):
  athlete.glb            skinned body + suit (tee + cut shorts) + shoes + eyes/brows/lashes + 6 hair meshes
                         + first-person arm meshes; body & suit carry `lean` / `sturdy` morph targets
  suit_regions.png       region ID map in the suit UV layout (front/back/sleeves/shorts)
  suit_ao.webp, suit_normal.webp
  skins/*.webp           three skin base textures
  athlete_meta.json      UV island boxes, heights, bone names
"""
exec(open('/home/claude/mh/mhinit.py').read())
import bpy, bmesh, json, os, math
from mathutils import Vector

HumanService = imp("mpfb.services.humanservice", "HumanService")
AssetService = imp("mpfb.services.assetservice", "AssetService")
ExportService = imp("mpfb.services.exportservice", "ExportService")
ObjectService = imp("mpfb.services.objectservice", "ObjectService")

OUT = "/home/claude/mh/build"
os.makedirs(OUT + "/skins", exist_ok=True)

BASE_MACRO = {"gender": 1.0, "age": 0.5, "muscle": 0.72, "weight": 0.45, "proportions": 0.85, "height": 0.75,
              "cupsize": 0.5, "firmness": 0.5, "race": {"asian": 0.8, "caucasian": 0.15, "african": 0.05}}
VARIANTS = {
    "standard": {},
    "lean": {"muscle": 0.62, "weight": 0.28},
    "sturdy": {"muscle": 0.86, "weight": 0.66},
}
# game hair style id -> MakeHuman hair proxy
HAIRS = {
    "swept_crop": "short02",
    "high_ponytail": "ponytail01",
    "buzz_cut": "short04",
    "side_part": "short03",
    "curly_top": "afro01",
    "short_bob": "bob01",
}
SUIT = "male_casualsuit06"
SHOES = "shoes05"
PANTS_V = 0.56          # suit UV: v below this is the trouser piece
SHORTS_HEM = 0.395      # hem height as a fraction of body height (mid-thigh)


def clear_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.armatures, bpy.data.materials):
        for d in list(coll):
            if d.users == 0:
                coll.remove(d)


def add(path_name, sub, atype, basemesh):
    p = AssetService.find_asset_absolute_path(path_name + ".mhclo", asset_subdir=sub)
    if p is None:
        raise RuntimeError(f"missing asset {sub}/{path_name}")
    HumanService.add_mhclo_asset(p, basemesh, asset_type=atype, material_type="GAMEENGINE")
    for o in bpy.data.objects:
        if o.type == 'MESH' and o.name.endswith("." + path_name):
            return o
    raise RuntimeError("asset object not found " + path_name)


def build(variant, with_extras, plan=None):
    """Build one body variant. The first (standard) call computes `plan` (which suit vertices to cut,
    which body vertices to un-mask); variants reuse it so every morph target has identical topology."""
    macro = json.loads(json.dumps(BASE_MACRO))
    macro.update(VARIANTS[variant])
    body = HumanService.create_human(macro_detail_dict=macro)
    HumanService.set_character_skin(AssetService.find_asset_absolute_path("young_asian_male.mhmat", asset_subdir="skins"),
                                    body, skin_type="GAMEENGINE")
    HumanService.add_builtin_rig(body, "game_engine")
    suit = add(SUIT, "clothes", "Clothes", body)
    shoes = add(SHOES, "clothes", "Clothes", body)
    if with_extras:
        add("low-poly", "eyes", "Eyes", body)
        add("eyebrow001", "eyebrows", "Eyebrows", body)
        add("eyelashes01", "eyelashes", "Eyelashes", body)
        for hid, proxy in HAIRS.items():
            add(proxy, "hair", "Hair", body)
    bpy.context.view_layer.update()
    height = body.dimensions.z
    hem = SHORTS_HEM * height

    me = suit.data
    if plan is None:
        uvl = me.uv_layers.active.data
        pants = set()
        for poly in me.polygons:
            for li, vi in zip(poly.loop_indices, poly.vertices):
                if uvl[li].uv.y < PANTS_V:
                    pants.add(vi)
        waist = max(me.vertices[i].co.z for i in pants)
        cut = set()
        for v in me.vertices:
            if v.index in pants and v.co.z < hem:
                cut.add(v.index)                       # trouser legs -> shorts
            elif v.index not in pants and v.co.z < waist - 0.07:
                cut.add(v.index)                       # tee hem ends just below the waistband
        tee_low = [v.index for v in me.vertices if v.index not in pants and v.index not in cut and v.co.z < waist + 0.10]
        unhide = [v.index for v in body.data.vertices if v.co.z < hem + 0.015]
        plan = {"cut": sorted(cut), "pants": sorted(pants), "tee_low": tee_low, "unhide": unhide, "waist": waist}

    # tee hem follows the pelvis only (thigh weights dragged it into the crotch on lunges)
    groups = {g.name: g for g in suit.vertex_groups}
    pelvis = groups.get("pelvis") or suit.vertex_groups.new(name="pelvis")
    for vi in plan["tee_low"]:
        moved = 0.0
        for ge in list(me.vertices[vi].groups):
            name = suit.vertex_groups[ge.group].name
            if name.startswith("thigh") or name.startswith("calf"):
                moved += ge.weight
                suit.vertex_groups[ge.group].remove([vi])
        if moved > 0:
            pelvis.add([vi], moved, 'ADD')
    # shorts stand 4 mm off the skin
    me.calc_normals_split() if hasattr(me, "calc_normals_split") else None
    pants = set(plan["pants"])
    for vi in pants:
        v = me.vertices[vi]
        v.co += v.normal * 0.004
    # cut
    bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
    cutset = set(plan["cut"])
    bmesh.ops.delete(bm, geom=[bm.verts[i] for i in cutset], context='VERTS')
    bm.to_mesh(me); bm.free(); me.update()

    vg = body.vertex_groups.get("Delete." + SUIT)
    if vg:
        vg.remove(plan["unhide"])
    for m in list(body.modifiers):
        if m.type == 'MASK' and any(m.vertex_group == "Delete." + p for p in HAIRS.values()):
            body.modifiers.remove(m)

    root = ExportService.create_character_copy(body, name_suffix="_x")
    xbody = ObjectService.find_object_of_type_amongst_nearest_relatives(root, "Basemesh")
    ExportService.bake_modifiers_remove_helpers(xbody, bake_masks=True, bake_subdiv=True, remove_helpers=True, also_proxy=True)
    objs = {o.name: o for o in ObjectService.get_list_of_children(root)}
    return root, xbody, objs, height, hem, plan


def coords(o):
    return [tuple(v.co) for v in o.data.vertices]


def find(objs, suffix):
    for n, o in objs.items():
        if n.endswith(suffix) or n.endswith(suffix + "_x"):
            return o
    raise KeyError(suffix + " in " + ",".join(objs))


# ---- variants: record baked body/suit coordinates for morph targets ----
clear_scene()
_, _, _, _, _, PLAN = build("standard", with_extras=False)
variant_coords = {}
for vname in ("lean", "sturdy"):
    clear_scene()
    root, xbody, objs, height, hem, _ = build(vname, with_extras=False, plan=PLAN)
    variant_coords[vname] = {"body": coords(xbody), "suit": coords(find(objs, "." + SUIT))}
    print("VARIANT", vname, len(variant_coords[vname]["body"]), len(variant_coords[vname]["suit"]), "h=%.3f" % height)

clear_scene()
root, xbody, objs, height, hem, _ = build("standard", with_extras=True, plan=PLAN)
print("STANDARD objs", sorted(objs))
xsuit = find(objs, "." + SUIT)

# ---- morph targets ----
for target, o in (("body", xbody), ("suit", xsuit)):
    if not o.data.shape_keys:
        o.shape_key_add(name="Basis", from_mix=False)
    for vname, vc in variant_coords.items():
        pts = vc[target]
        if len(pts) != len(o.data.vertices):
            raise RuntimeError(f"{target} vertex count mismatch for {vname}: {len(pts)} vs {len(o.data.vertices)}")
        sk = o.shape_key_add(name=vname, from_mix=False)
        for i, p in enumerate(pts):
            sk.data[i].co = p
print("MORPHS OK")

# ---- first-person arms (copies of body + sleeves, only arm-weighted vertices) ----
ARM_BONES = [b for b in [n for n in ("clavicle", "upperarm", "lowerarm", "hand", "index", "middle", "ring", "pinky", "thumb")]]


def arm_only_copy(src, name, min_w=0.5):
    dup = src.copy(); dup.data = src.data.copy(); dup.name = name
    bpy.context.scene.collection.objects.link(dup)
    if dup.data.shape_keys:
        dup.shape_key_clear()
    groups = {g.index: g.name for g in dup.vertex_groups}
    keep = set()
    for v in dup.data.vertices:
        w = 0.0
        for ge in v.groups:
            gname = groups.get(ge.group, "")
            if any(gname.startswith(b) for b in ARM_BONES if b != "clavicle"):
                w += ge.weight
        if w >= min_w:
            keep.add(v.index)
    bm = bmesh.new(); bm.from_mesh(dup.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.index not in keep], context='VERTS')
    bm.to_mesh(dup.data); bm.free()
    return dup


fp_body = arm_only_copy(xbody, "fp_arms_body")
fp_suit = arm_only_copy(xsuit, "fp_arms_suit")
for o in (fp_body, fp_suit):
    o.parent = xbody.parent
print("FP arms", len(fp_body.data.vertices), len(fp_suit.data.vertices))

# ---- rename for the web ----
names = {xbody: "body", xsuit: "suit", find(objs, "." + SHOES): "shoes",
         find(objs, ".low-poly"): "eyes", find(objs, ".eyebrow001"): "brows", find(objs, ".eyelashes01"): "lashes"}
for hid, proxy in HAIRS.items():
    names[find(objs, "." + proxy)] = "hair_" + hid
for o, n in names.items():
    o.name = n
rig = [o for o in ObjectService.get_list_of_children(root) if o.type == 'ARMATURE'] or ([root] if root.type == 'ARMATURE' else [])
rig = rig[0]
rig.name = "athlete_rig"

# ---- suit region map + UV island boxes ----
from PIL import Image, ImageDraw
W = 1024
regions = Image.new('RGBA', (W, W), (0, 0, 0, 0)); dr = ImageDraw.Draw(regions)
me = xsuit.data
bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table()
uvl = bm.loops.layers.uv.active
# UV islands
seen = set(); islands = []
for f in bm.faces:
    if f.index in seen:
        continue
    stack = [f]; isl = []; seen.add(f.index)
    while stack:
        cur = stack.pop(); isl.append(cur)
        for e in cur.edges:
            for nb in e.link_faces:
                if nb.index in seen:
                    continue
                # same island only if the shared edge has identical UVs on both sides
                ok = True
                for v in e.verts:
                    a = [l[uvl].uv for l in cur.loops if l.vert == v][0]
                    b = [l[uvl].uv for l in nb.loops if l.vert == v][0]
                    if (a - b).length > 1e-5:
                        ok = False
                if ok:
                    seen.add(nb.index); stack.append(nb)
    islands.append(isl)
COLORS = {"front": (255, 0, 0, 255), "back": (0, 255, 0, 255), "sleeve": (0, 0, 255, 255), "shorts": (255, 255, 0, 255)}
boxes = {}
for isl in islands:
    us = [l[uvl].uv for f in isl for l in f.loops]
    cu = sum(u.x for u in us) / len(us); cv = sum(u.y for u in us) / len(us)
    c3 = sum((f.calc_center_median() for f in isl), Vector()) / len(isl)
    if cv < PANTS_V:
        kind = "shorts"
    elif len(isl) < 0.08 * len(bm.faces) or abs(c3.x) > 0.17:
        kind = "sleeve"
    else:
        kind = "front" if c3.y < 0 else "back"
    for f in isl:
        dr.polygon([(l[uvl].uv.x * W, (1 - l[uvl].uv.y) * W) for l in f.loops], fill=COLORS[kind])
    bx = [min(u.x for u in us), 1 - max(u.y for u in us), max(u.x for u in us), 1 - min(u.y for u in us)]
    boxes.setdefault(kind, []).append([round(x, 4) for x in bx])
    print("ISLAND", kind, len(isl), [round(x, 3) for x in bx])
bm.free()
regions.save(OUT + "/suit_regions.png")

# ---- textures: suit AO / normal (flatten denim detail on the shorts), skins ----
src = "/home/claude/mh/sysassets/clothes/" + SUIT + "/"
reg_small = regions.resize((W, W))
ao = Image.open(src + SUIT + "_ao.png").convert('L').resize((W, W), Image.LANCZOS)
ao.save(OUT + "/suit_ao.webp", quality=88)
nrm = Image.open(src + SUIT + "_normal.png").convert('RGB').resize((W, W), Image.LANCZOS)
px = nrm.load(); rp = reg_small.load()
import random
random.seed(7)
for y in range(W):
    for x in range(W):
        r, g, b, a = rp[x, y]
        if a and r == 255 and g == 255:  # shorts: smooth athletic fabric
            n = random.randint(-3, 3)
            px[x, y] = (128 + n, 128 - n, 252)
nrm.save(OUT + "/suit_normal.webp", quality=90)
for sk in ("young_asian_male", "young_caucasian_male", "young_african_male"):
    d = "/home/claude/mh/sysassets/skins/" + sk
    diff = [f for f in os.listdir(d) if f.endswith(".png") and "diffuse" in f]
    Image.open(os.path.join(d, diff[0])).convert('RGB').resize((2048, 2048), Image.LANCZOS).save(OUT + f"/skins/{sk}.webp", quality=86)
    print("SKIN", sk, diff[0])

# ---- strip the suit/skin diffuse from the glTF (runtime textures) ----
for o in (xbody, xsuit, fp_body, fp_suit):
    for m in o.data.materials:
        if m and m.use_nodes:
            for n in list(m.node_tree.nodes):
                if n.type == 'TEX_IMAGE':
                    m.node_tree.nodes.remove(n)

# ---- export ----
bpy.ops.object.select_all(action="DESELECT")
keep = [rig] + list(names) + [fp_body, fp_suit]
for o in keep:
    o.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.export_scene.gltf(
    filepath=OUT + "/athlete.glb", export_format='GLB', use_selection=True,
    export_skins=True, export_morph=True, export_morph_normal=True, export_animations=False,
    export_yup=True, export_image_format='WEBP', export_apply=False, export_extras=False)
meta = {
    "height": round(height, 4), "hem": round(hem, 4),
    "bones": [b.name for b in rig.data.bones],
    "suitBoxes": boxes, "hairs": HAIRS, "skins": ["young_asian_male", "young_caucasian_male", "young_african_male"],
    "source": "MakeHuman system assets (CC0) via MPFB2; generated by gen_athlete.py",
}
json.dump(meta, open(OUT + "/athlete_meta.json", "w"), indent=1)
print("DONE", os.path.getsize(OUT + "/athlete.glb"))
