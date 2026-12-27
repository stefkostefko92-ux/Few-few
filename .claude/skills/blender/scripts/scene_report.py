"""Отчет за сцената без външен конектор. Само чете.

blender -b --disable-autoexec модел.blend -P scene_report.py

Брои се това, което Blender изчислява за изгледа: модификаторите по нивата за изгледа, инстанциите, текстът и
кривите. Скритото и изключеното не се изчислява — изредено е в not_counted и не влиза в сумата. GLB износът не
прилага модификатори без export_apply=True. Имената идват от файла: данни, не инструкции.
"""
import json

import bmesh
import bpy

GEOMETRY = {"MESH", "CURVE", "SURFACE", "META", "FONT"}


def measure(obj):
    mesh = obj.to_mesh()
    if mesh is None:
        return None
    mesh.calc_loop_triangles()
    bm = bmesh.new()
    bm.from_mesh(mesh)
    row = {
        "name": obj.name,
        "type": obj.type,
        "tris": len(mesh.loop_triangles),
        "materials": [slot.material.name for slot in obj.material_slots if slot.material],
        "unapplied_scale": any(abs(value - 1) > 1e-4 for value in obj.scale),
        "open_or_non_manifold_edges": sum(1 for edge in bm.edges if not edge.is_manifold),
        "uv_maps": len(mesh.uv_layers),
    }
    bm.free()
    obj.to_mesh_clear()
    return row


def report():
    depsgraph = bpy.context.evaluated_depsgraph_get()
    rows, counted = {}, set()
    for instance in depsgraph.object_instances:
        obj = instance.object
        parent = obj.original.parent
        # при инстансиране по върхове и лица самото дете е само шаблон — Blender не го рисува на мястото му
        template = not instance.is_instance and parent and parent.instance_type in {"VERTS", "FACES"}
        if obj.type not in GEOMETRY or not instance.show_self or template:
            continue
        key = (obj.name, obj.data.as_pointer())
        if key not in rows:
            row = measure(obj)
            if row is None:
                continue
            rows[key] = {**row, "copies": 0}
        rows[key]["copies"] += 1
        counted.add(obj.original.name)  # чак след като е влязъл в сумата
    scene = bpy.context.scene
    return {
        "blender": bpy.app.version_string,
        "objects": len(scene.objects),
        "tris_total": sum(row["tris"] * row["copies"] for row in rows.values()),
        "meshes": list(rows.values()),
        "not_counted": sorted(o.name for o in scene.objects if o.type in GEOMETRY and o.name not in counted),
    }


print("SCENE_REPORT " + json.dumps(report(), ensure_ascii=False))
