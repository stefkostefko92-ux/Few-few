> Адаптирано от arjun988/blender-skills@357fc8f940ec (MIT), без външния конектор към Blender. Първо предпазителите в SKILL.md на умението „blender“.

# Vehicle Object Split

| Object | Animate? | LOD keep until |
|--------|----------|----------------|
| Body | Rare | LOD3 |
| Wheels | Yes | LOD2 |
| Calipers | Optional | LOD1 |
| Glass | No | LOD2 |
| Lights | Emissive | LOD2 |
| Interior | No | LOD1 (drop after) |
| Wipers/mirrors | Optional | LOD0–1 |

Collision: body convex pieces + wheel cylinders/capsules.
