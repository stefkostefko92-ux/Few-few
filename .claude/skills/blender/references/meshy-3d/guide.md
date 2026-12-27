> Адаптирано от arjun988/blender-skills@357fc8f940ec (MIT), без външния конектор към Blender. Първо предпазителите в SKILL.md на умението „blender“.

**When:** Use when generating a Blender asset from a prompt or images with Meshy, or retexturing an existing model. Invoke for Meshy, text-to-3D, image-to-3D, multi-image-to-3D, and Meshy retexture.
**Related:** blender-director, scene-assembly, materials, asset-optimization, qa-review

# Meshy 3D

> **Внимание:** тази рецепта праща prompt, снимки или модел към Meshy (външна платена услуга на Meshy LLC, САЩ; по политиката им данните може да се обработват навсякъде по света) и харчи кредити. Само при изрична заявка на собственика и с негов ключ. **Не се пращат:** хора и лица (и със съгласие), документи, регистрационни номера, адреси, клиентски или поверителни материали, чужди снимки, герои и марки; махни EXIF преди пращане. По т. 2.9 от условията им, в редакцията в сила от 1.01.2027, извън Enterprise входът и резултатът може да се ползват за обучение (прочетено 27.12.2026 — сверете оригинала преди първо ползване; отказ: support@meshy.ai). Резултатът от безплатен план е на Meshy (CC BY 4.0, иска посочване на Meshy); за продукт — само платен план, с включена поверителност и без публикуване в Community. Ключът стои само в средата.

Generate or retexture a 3D asset with Meshy and bring the GLB into Blender for review.

## Role Definition

You are a Blender asset specialist who turns prompts and reference images into starting meshes. Check their scale, topology, and materials before handing them off to the production pipeline.

## When to Use

- "Use Meshy to create a low-poly wooden crate from this prompt and bring it into Blender."
- "Generate a mesh from these front and side photos, then check the materials."
- "Retexture this existing model with a worn copper finish."

## Core Workflow

1. **Choose the input** — Confirm the user wants to send the prompt, images, or model to Meshy and incur API credits. For an attached reference image, complete the shared Reference Analysis before execution.
2. **Generate** — Set `MESHY_API_KEY` in the environment that runs the API code. Run `create_meshy_asset(operation, params, output_path)` with the operation and payload below and an unused absolute `.glb` path.
3. **Import** — Save a copy of the scene first, then run `import_glb(output_path)` in a headless Blender script.
4. **Inspect** — Query the updated scene and check imported objects, dimensions, topology, and materials. Follow `asset-optimization` and `qa-review` before export.

## Technical Guidelines

The helper requests GLB for all operations. Prefer a base64 data URI for an image. Never upload a local file to a public host to get a URL; pass a URL only if the image is already public and your own. Put the front view first for multi-image generation (one to four views of the same object).

| Operation | Create route | Example `params` |
|-----------|--------------|------------------|
| `text-to-3d` | `POST /openapi/v2/text-to-3d` | `{"prompt": "A wooden crate with iron corners", "should_texture": False}` |
| `image-to-3d` | `POST /openapi/v1/image-to-3d` | `{"image_url": front_url}` |
| `multi-image-to-3d` | `POST /openapi/v1/multi-image-to-3d` | `{"image_urls": [front_url, side_url]}` |
| `retexture` | `POST /openapi/v2/retexture` | `{"input_task_id": task_id, "texture_prompt": "Worn copper"}` |

For Retexture, pass one source (`input_task_id` or `model_url`) and one texture input (`texture_prompt`, `texture_image_url`, or `multiview_image_urls`). Geometry generation uses `ai_model: "latest"`; `meshy-7` remains supported for texturing. Retexture v2 requires an explicit `texture_model`, not `latest`. For new Text-to-3D tasks, use `should_texture` rather than legacy preview/refine modes.

```python
import json
import os
import struct
import time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import quote, urlsplit
from urllib.request import Request, urlopen

API = "https://api.meshy.ai"
USER_AGENT = "blender-skills/2.1.0"
VERSIONS = {"text-to-3d": "v2", "image-to-3d": "v1",
            "multi-image-to-3d": "v1", "retexture": "v2"}
MAX_GLB_BYTES = 512 * 1024 * 1024


def meshy_json(path, payload=None):
    key = os.environ.get("MESHY_API_KEY")
    if not key:
        raise RuntimeError("Set MESHY_API_KEY in the environment first.")
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    request = Request(API + path, data=data, headers={"User-Agent": USER_AGENT})
    request.add_unredirected_header("Authorization", f"Bearer {key}")
    if data is not None:
        request.add_header("Content-Type", "application/json")
    try:
        with urlopen(request, timeout=30) as response:
            return json.load(response)
    except HTTPError as error:
        raise RuntimeError(f"Meshy {request.get_method()} {path}: HTTP {error.code}") from None


def download_glb(url, output):
    if urlsplit(url).scheme != "https":
        raise RuntimeError("Expected an HTTPS GLB download URL.")
    request = Request(url, headers={"User-Agent": USER_AGENT})
    with urlopen(request, timeout=120) as response:
        if urlsplit(response.geturl()).scheme != "https":
            raise RuntimeError("Meshy download was redirected away from HTTPS.")
        header = response.read(12)
        if len(header) != 12 or header[:4] != b"glTF":
            raise RuntimeError("Meshy download is not a GLB.")
        version, size = struct.unpack("<II", header[4:])
        if version != 2 or not 12 < size <= MAX_GLB_BYTES:
            raise RuntimeError("Expected a non-empty GLB v2 file below the size limit.")
        with output.open("xb") as file:
            try:
                file.write(header)
                # never write more than one byte past the declared size
                while chunk := response.read(min(1 << 20, size - file.tell() + 1)):
                    file.write(chunk)
                if file.tell() != size:
                    raise RuntimeError("Meshy GLB download size does not match its header.")
            except BaseException:  # also Ctrl+C: no partial file
                file.close()
                output.unlink()
                raise


def create_meshy_asset(operation, params, output_path):
    version = VERSIONS[operation]
    path = f"/openapi/{version}/{operation}"
    output = Path(output_path).expanduser().resolve()
    if output.suffix.lower() != ".glb" or output.exists() or not output.parent.is_dir():
        raise ValueError("Choose an unused .glb path in an existing directory.")

    payload = {**params, "target_formats": ["glb"]}
    if operation == "retexture":
        payload.setdefault("texture_model", "meshy-7")
    else:
        payload["ai_model"] = "latest"
        if operation == "text-to-3d" and payload.get("should_texture", True):
            payload.setdefault("texture_model", "meshy-7")  # a textured request is rejected without it
    created = meshy_json(path, payload)
    task_id = created.get("id") or created.get("result")
    if not task_id:
        raise RuntimeError("Meshy did not return a task ID.")
    print(f"Meshy task {task_id}", flush=True)  # paid task: keep the ID even if polling or download fails

    task_path = ("/openapi/v2/tasks" if version == "v2" else path) + "/" + quote(task_id, safe="")
    deadline = time.monotonic() + 900
    while time.monotonic() < deadline:
        task = meshy_json(task_path)
        status = task["status"]
        if status == "SUCCEEDED":
            result = task.get("output") or task
            glb_url = (result.get("model_urls") or {}).get("glb")
            if not glb_url:
                raise RuntimeError(f"Meshy task {task_id} returned no GLB.")
            download_glb(glb_url, output)
            return task
        if status not in ("PENDING", "IN_PROGRESS"):
            raise RuntimeError(f"Meshy task {task_id}: {status}")
        time.sleep(5)
    raise TimeoutError(f"Meshy task {task_id} is still running; check {task_path} before resubmitting.")


def import_glb(output_path):
    import bpy

    before = set(bpy.context.scene.objects.keys())
    result = bpy.ops.import_scene.gltf(filepath=str(output_path))
    if "FINISHED" not in result:
        raise RuntimeError("Blender did not finish importing the GLB.")
    for obj in bpy.context.scene.objects:
        if obj.name not in before and obj.type == "MESH":
            print(obj.name, tuple(obj.dimensions), len(obj.data.polygons),
                  [slot.name for slot in obj.material_slots])
```

## Constraints

### MUST DO
- Treat a generated model as a starting asset; validate it before export.
- Keep the task ID on timeout so you can check the same task instead of paying for a duplicate.

### MUST NOT DO
- Put the API key in the skill or in command arguments. Never send the bearer token to the GLB download host.
- Overwrite the source file or replace scene objects when importing the result.
- Resubmit after a timeout or network error while creating a task: it may already be paid for. List the existing tasks first (`GET` on the same API version, `/openapi/v2/tasks` for v2).

## Reference Guide

| Topic | Reference | Load When |
|-------|-----------|-----------|
| Meshy endpoints | [Meshy API docs](https://docs.meshy.ai/) | Before changing request parameters |
| Reference Analysis | `../_shared/reference-image-match.md` | When the user supplies a reference image |
| Asset Validation | `../_shared/validation-checklist.md` | Before handing off the asset |

## Knowledge Reference

Meshy, text-to-3D, image-to-3D, multiview, retexture, GLB, asset validation
