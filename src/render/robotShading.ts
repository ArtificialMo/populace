import { MaterialPluginBase } from "@babylonjs/core/Materials/materialPluginBase";
import { ShaderLanguage } from "@babylonjs/core/Materials/shaderLanguage";
import type { Material } from "@babylonjs/core/Materials/material";
import type { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { robotShading as S } from "../config/graphics.ts";

const f = (v: number) => (Number.isInteger(v) ? `${v}.0` : String(v));
const v3 = (a: readonly number[]) => `vec3<f32>(${a.map(f).join(", ")})`;

/**
 * Robot grade + fake ambient occlusion, injected into the PBR WGSL shader (robot only).
 *  - Grade ("HDR look"): surfaces facing down take a warm, earthy bounce tint; surfaces facing
 *    up take a cool sky tint. Strengthens the natural sky/ground split of the lighting.
 *  - Fake AO: undersides darken (under the head, arms, torso), and so does everything close to
 *    the floor (contact occlusion fades as the robot jumps). Cheap, stable, no extra passes.
 * Values are baked as shader constants (no per-frame uniforms), so frozen materials work.
 * Runs before the rim line (lower priority number), so the rim stays crisp on top.
 */
class RobotShadingPlugin extends MaterialPluginBase {
  constructor(material: Material) {
    super(material, "RobotShading", 200, { ROBOTSHADING: false });
    this._enable(true);
  }
  override isCompatible(shaderLanguage: ShaderLanguage): boolean {
    return shaderLanguage === ShaderLanguage.WGSL;
  }
  override prepareDefines(defines: Record<string, unknown>): void {
    defines["ROBOTSHADING"] = true;
  }
  override getClassName(): string {
    return "RobotShadingPlugin";
  }
  override getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType !== "fragment") return null;
    return {
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `
#ifdef ROBOTSHADING
{
  // Neutral when facing sideways; warm when facing down, cool when facing up.
  let rsDown = pow(clamp(-normalW.y, 0.0, 1.0), ${f(S.gradeFalloff)});
  let rsUp = pow(clamp(normalW.y, 0.0, 1.0), ${f(S.gradeFalloff)});
  let rsTint = mix(vec3<f32>(1.0), ${v3(S.warm)}, rsDown) * mix(vec3<f32>(1.0), ${v3(S.cool)}, rsUp);
  let rsUnder = pow(clamp(-normalW.y, 0.0, 1.0), 1.5);
  let rsGround = 1.0 - smoothstep(0.0, ${f(S.groundRange)}, fragmentInputs.vPositionW.y);
  let rsAO = clamp(1.0 - ${f(S.underAO)} * rsUnder - ${f(S.groundAO)} * rsGround, ${f(S.minAO)}, 1.0);
  finalColor = vec4<f32>(finalColor.rgb * mix(vec3<f32>(1.0), rsTint, ${f(S.gradeStrength)}) * rsAO, finalColor.a);
}
#endif
`,
    };
  }
}

export function addRobotShading(materials: PBRMaterial[]): void {
  for (const m of materials) new RobotShadingPlugin(m);
}
