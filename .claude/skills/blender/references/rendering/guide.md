> Адаптирано от arjun988/blender-skills@357fc8f940ec (MIT), без външния конектор към Blender. Първо предпазителите в SKILL.md на умението „blender“.

**When:** Blender rendering with Cycles and Eevee including sampling, denoising, camera setup, render passes, color management, and render optimization. Use for final output and look validation.
**Related:** lighting, materials, realistic-style, stylized-style

# Rendering

Appropriate engine selection. Optimized settings. Production render passes.

## When to Use

- Final portfolio/cinematic renders
- Look development validation
- Render pass output for compositing
- Game asset preview renders (Turntable)
- Style validation (realistic vs stylized)

## Engine Selection

| Engine | Use When |
|--------|----------|
| Cycles | Final quality, realistic, portfolio |
| Eevee | Real-time preview, stylized, game look dev |

## Workflow

```
Camera Setup → Render Settings → Sample Tests → Full Render
    → Pass Output → Color Management → Delivery
```

## Camera Setup

Naming: `CAM_[Shot]_[Number]`
- Focal length: 35mm (environment), 85mm (hero detail), 24mm (wide horror)
- Depth of field: subject distance focused
- Composition: rule of thirds; leading lines
- Turntable: empty parent rotating 360° for asset preview

## Cycles Settings

| Setting | Preview | Production |
|---------|---------|------------|
| Samples | 64–128 | 512–2048 |
| Denoise | OpenImageDenoise | OpenImageDenoise |
| Max bounces | 8 | 12 |
| Caustics | Off (default) | On if glass/water hero |

## Eevee Settings (Blender 5.3, engine id `BLENDER_EEVEE`)

| Setting | Value |
|---------|-------|
| Ray tracing (`scene.eevee.use_raytracing`) | On for reflective metals |
| Fast GI (`use_fast_gi`, `fast_gi_method`) | Ambient occlusion only, or global illumination |
| Bloom | Glare node in the compositor (stylized or emissive scenes) |
| Shadows (`use_shadows`, `shadow_resolution_scale`) | Raise the scale for hero shots |

## Render Passes

| Pass | Use |
|------|-----|
| Combined | Final composite |
| Diffuse Direct/Indirect | Relighting |
| Glossy | Reflection control |
| Normal | Compositing effects |
| AO | Contact shadow enhancement |
| Z (Depth) | DOF, fog in comp |
| Cryptomatte | Object masking |
| Emission | Screen glow effects |

## Color Management

```
View Transform: AgX (default) or Filmic
Look with AgX: AgX - Medium High Contrast, or AgX - High Contrast (dramatic)
Look with Filmic: Medium Contrast or High Contrast
Exposure: Adjust in compositor, not by blowing lights
```

## Render Optimization

- Use render region for test crops
- Adaptive sampling (Cycles)
- Disable unseen objects in render layers
- GPU rendering default when available
- Persistent data for animation sequences

## Asset Turntable Template

```
1. CAM_Turntable at 3/4 height, 45° angle
2. Empty at asset origin → rotate animation 0–360° (120 frames)
3. 3-point lighting rig
4. Render 1280×1280 or project-specified resolution
5. Output PNG sequence or MP4
```

## Reference Image Validation

When matching a photo/concept (`../_shared/reference-image-match.md`):

| Setting | Reference match |
|---------|-----------------|
| Hero camera | Match reference angle before grading |
| Look (AgX) | `AgX - Base Contrast` default; `AgX - High Contrast` if the reference is punchy |
| Exposure | 0.15–0.45 typical; hull must read, not clip white |
| Preview playback | EEVEE, motion blur off, `taa_samples` 1–8 |
| Final still | Render at hero `CAM_*` — compare to reference |
| Compare tool | bpy render still |

Run `../_shared/visual-match-checklist.md` before delivery.

## Execution checklist

1. Configure render engine settings
2. Setup camera
3. Trigger test render
4. Query render settings validation
5. Set output paths

## Constraints

### MUST DO
- Match render engine to project style
- **Screenshot or render compare** when reference image was provided
- Use denoising for Cycles production renders
- Setup color management before final render
- Render validation turntable for hero assets
- Organize cameras in `COL_Cameras`

### MUST NOT DO
- Production render without sample test
- Ignore color management (sRGB vs Linear)
- Render at excessive resolution without purpose
- Skip render passes when compositing planned
- Use Cycles for real-time game preview needs

## Reference Guide

| Topic | Reference | Load When |
|-------|-----------|-----------|
| Pass compositing | `references/render-passes.md` | Multi-pass output |
| NPR/stylized render | `references/npr-rendering.md` | Stylized-style projects |
| Reference image match | `../_shared/reference-image-match.md` | Photo/concept attached |
| Visual match validation | `../_shared/visual-match-checklist.md` | Before delivery |
