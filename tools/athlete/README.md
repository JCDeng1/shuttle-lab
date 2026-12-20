# Realistic athlete model pipeline

`public/models/athlete/` is generated offline from the **MakeHuman system assets (CC0)** with
**MPFB2** running inside Blender-as-a-Python-module (`pip install bpy`).

1. `pip install bpy`, clone `https://github.com/makehumancommunity/mpfb2`, download
   `makehuman_system_assets_cc0.zip` from files.makehumancommunity.org and point `mhinit.py` at them.
2. `python3 gen_athlete.py` → `build/athlete.glb` (+ suit region map, AO/normal, three skin textures).
   It builds the standard / lean / sturdy bodies, turns the tee + trousers into a jersey + shorts,
   stores the body types as morph targets, adds six hair styles (first person collapses the head bone at runtime).
3. Compress: `gltf-transform resize --width 1024 --height 1024`, `webp`, `meshopt` → `athlete.glb`.

At runtime `src/character/RealisticAthlete.ts` paints the jersey into the suit UVs and copies the
gameplay `HumanRig` pose onto the realistic skeleton every frame (with arm/leg IK).
