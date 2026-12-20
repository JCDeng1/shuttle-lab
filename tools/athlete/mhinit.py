import os, sys, bpy, addon_utils
os.environ.setdefault("BLENDER_USER_SCRIPTS", "/home/claude/mh/scripts")
sys.path.insert(0, "/home/claude/mh/scripts/addons")
bpy.utils.script_paths()
addon_utils.enable("mpfb", default_set=True, persistent=True)
prefs = bpy.context.preferences.addons["mpfb"].preferences if "mpfb" in bpy.context.preferences.addons else None
if prefs: prefs.mpfb_user_data = "/home/claude/mh/mpfbhome"
import importlib
def imp(path, key):
    return getattr(importlib.import_module(path), key)
