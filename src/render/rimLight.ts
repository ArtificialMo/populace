import { MaterialPluginBase } from "@babylonjs/core/Materials/materialPluginBase";
import { ShaderLanguage } from "@babylonjs/core/Materials/shaderLanguage";
import type { Material } from "@babylonjs/core/Materials/material";
import type { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import type { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { lighting } from "../config/graphics.ts";

const f = (v: number) => (Number.isInteger(v) ? `${v}.0` : String(v));
const v3 = (a: readonly number[]) => `vec3<f32>(${a.map(f).join(", ")})`;

/**
 * Sharp rim line: a thin Fresnel edge on the robot's silhouette, injected into the PBR
 * WGSL shader. It's a crisp line (narrow smoothstep on 1 − N·V), not a soft glow, and it
 * is modulated a little by light: strongest on edges facing the camera-relative back
 * light (behind/above, biased to one side) and the sun.
 * All values are baked as shader constants from `lighting.rim`: no per-frame uniforms,
 * so frozen materials keep working.
 */
/** Sun direction baked into the shader (set by addRimLine before plugins are created). */
let bakedSun: Vector3 | null = null;

class RimLinePlugin extends MaterialPluginBase {
  constructor(material: Material) {
    super(material, "RimLine", 300, { RIMLINE: false });
    this._enable(true);
  }
  override isCompatible(shaderLanguage: ShaderLanguage): boolean {
    return shaderLanguage === ShaderLanguage.WGSL;
  }
  override prepareDefines(defines: Record<string, unknown>): void {
    defines["RIMLINE"] = true;
  }
  override getClassName(): string {
    return "RimLinePlugin";
  }
  override getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType !== "fragment") return null;
    const R = lighting.rim;
    const s = bakedSun ?? { x: 0, y: 1, z: 0 };
    return {
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `
#ifdef RIMLINE
{
  let rimNV = clamp(dot(normalW, viewDirectionW), 0.0, 1.0);
  let rimF = 1.0 - rimNV;
  // Thin, crisp edge band.
  let rimLine = smoothstep(${f(R.edgeStart)}, ${f(R.edgeEnd)}, rimF);
  // Light response: view-space normal vs camera-relative back-light direction, plus the sun.
  let rimNView = normalize((scene.view * vec4<f32>(normalW, 0.0)).xyz);
  let rimBack = clamp(dot(rimNView.xy, normalize(vec2<f32>(${f(R.side)}, ${f(R.up)}))) * 0.5 + 0.5, 0.0, 1.0);
  let rimSun = clamp(dot(normalW, normalize(vec3<f32>(${f(s.x)}, ${f(s.y)}, ${f(s.z)}))), 0.0, 1.0);
  let rimLit = mix(1.0, 0.25 + 0.75 * max(rimBack * rimBack, rimSun), ${f(R.lightInfluence)});
  finalColor = vec4<f32>(finalColor.rgb + ${v3(R.color)} * (${f(R.intensity)} * rimLine * rimLit), finalColor.a);
}
#endif
`,
    };
  }
}

export function addRimLine(materials: PBRMaterial[], toSun: Vector3): void {
  bakedSun = toSun;
  for (const m of materials) new RimLinePlugin(m);
}
