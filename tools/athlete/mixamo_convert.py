"""Merge Mixamo FBX clips (skeleton only) into one glTF with one action per clip.
Usage: python3 convert.py out.glb a.fbx b.fbx ...   (action name = file stem without 'mx_')"""
import bpy, sys, os
out = sys.argv[1]; files = sys.argv[2:]
bpy.ops.wm.read_factory_settings(use_empty=True)
base = None
for f in files:
    key = os.path.splitext(os.path.basename(f))[0].replace("mx_", "")
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=f, automatic_bone_orientation=False)
    arm = [o for o in bpy.data.objects if o not in before and o.type == 'ARMATURE'][0]
    act = arm.animation_data.action
    act.name = key
    act.use_fake_user = True
    if base is None:
        base = arm
        base.name = "mixamo"
        for b in base.data.bones:
            b.name = b.name.replace("mixamorig:", "")
    else:
        # rename the incoming action's channels to the prefix-free bone names, then drop the extra armature
        for o in [o for o in bpy.data.objects if o not in before]:
            bpy.data.objects.remove(o, do_unlink=True)
    print("CLIP", key, act.frame_range[:])
# strip the bone prefix inside every action's data paths
for act in bpy.data.actions:
    try:
        curves = act.fcurves
    except AttributeError:
        curves = [fc for layer in act.layers for strip in layer.strips for bag in strip.channelbags for fc in bag.fcurves]
    for fc in curves:
        fc.data_path = fc.data_path.replace("mixamorig:", "")
    for g in list(getattr(act, "groups", [])):
        g.name = g.name.replace("mixamorig:", "")
# put every action on an NLA track so the exporter writes them all
base.animation_data_create()
for act in bpy.data.actions:
    tr = base.animation_data.nla_tracks.new(); tr.name = act.name
    tr.strips.new(act.name, int(act.frame_range[0]), act)
base.animation_data.action = None
bpy.ops.object.select_all(action='DESELECT'); base.select_set(True)
bpy.context.view_layer.objects.active = base
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_animations=True,
    export_animation_mode='NLA_TRACKS', export_skins=False, export_yup=True, export_force_sampling=True,
    export_frame_step=1, export_anim_single_armature=True, export_def_bones=False)
print("DONE", os.path.getsize(out))
