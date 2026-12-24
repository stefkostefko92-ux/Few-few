/**
 * Аналитично отражение на трите абажура върху лакираните повърхности (топки).
 * IBL не става за това: един и същ кубичен PMREM носи и дифузната светлина, така че
 * отражението, достатъчно ярко да изгори, би залял и сукното. Тук абажурите се
 * пресмятат във фрагмент шейдъра — лъчът на отражението се пресича с равнината на
 * лампите (с паралакс: всяка топка вижда прозореца си на мястото му), Френел ги
 * приглушава при отвесен поглед. Само за mid/high; не добавя светлина — само отблясък.
 */
import type { MeshPhysicalMaterial } from "three";
import { LAMP_H, LAMP_X, SHADE_HD, SHADE_HW } from "./tableEnv.js";

const f = (n: number): string => n.toFixed(4);

export function addLampReflection(mat: MeshPhysicalMaterial, strength = 1): void {
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      /* glsl */ `
      {
        vec3 lsV = normalize(vViewPosition);
        vec3 lsR = inverseTransformDirection(reflect(-lsV, normal), viewMatrix);
        vec3 lsP = (inverse(viewMatrix) * vec4(-vViewPosition, 1.0)).xyz;
        if (lsR.y > 0.05) {
          float lsT = (${f(LAMP_H)} - lsP.y) / lsR.y;
          vec2 lsQ = lsP.xz + lsR.xz * lsT;
          vec2 lsAA = fwidth(lsQ) * 0.75 + 0.004;
          float lsM = 0.0;
          float lsX[3] = float[3](${LAMP_X.map(f).join(", ")});
          for (int i = 0; i < 3; i++) {
            vec2 d = abs(lsQ - vec2(lsX[i], 0.0));
            // 1 − smoothstep(вътре, вън): обърнати граници са недефинирани по GLSL ES.
            float mk = (1.0 - smoothstep(${f(SHADE_HW)} - lsAA.x, ${f(SHADE_HW)} + lsAA.x, d.x))
                     * (1.0 - smoothstep(${f(SHADE_HD)} - lsAA.y, ${f(SHADE_HD)} + lsAA.y, d.y));
            lsM = max(lsM, mk * (0.8 + 0.2 * (1.0 - d.x / ${f(SHADE_HW)})));
          }
          float lsC = clamp(dot(normal, lsV), 0.0, 1.0);
          float lsF = 0.07 + 0.93 * pow(1.0 - lsC, 5.0);
          outgoingLight += vec3(1.0, 0.93, 0.8) * lsM * lsF * ${f(22 * strength)};
        }
      }
      #include <opaque_fragment>`,
    );
  };
  mat.customProgramCacheKey = () => `lampRefl${strength}`;
}
