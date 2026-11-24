import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { Vector3, Color3 } from "@babylonjs/core/Maths/math";
import type { Scene } from "@babylonjs/core/scene";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import type { TargetCamera } from "@babylonjs/core/Cameras/targetCamera";
import { lighting } from "../config/graphics.ts";

/**
 * Camera-relative back light: shines from behind the robot toward the camera, so its
 * silhouette always gets a bright rim whichever way the player looks. Lights only the
 * robot (not the floor) and casts no shadows.
 */
export function createRimLight(scene: Scene, camera: TargetCamera, meshes: AbstractMesh[], materials: PBRMaterial[]) {
  const R = lighting.rim;
  const light = new DirectionalLight("rim", new Vector3(0, -1, 0), scene);
  light.intensity = R.intensity;
  light.diffuse = Color3.FromArray(R.color as unknown as number[]);
  light.specular = light.diffuse;
  light.includedOnlyMeshes = meshes;
  light.shadowEnabled = false;
  // Robot materials need room for sun + hemisphere + rim.
  for (const m of materials) m.maxSimultaneousLights = Math.max(m.maxSimultaneousLights, 3);
  // Sheen = a grazing-angle (Fresnel-like) lobe: brightens the silhouette edges, which is
  // what turns the back light into a crisp rim instead of a flat side light.
  for (const m of materials) {
    m.sheen.isEnabled = true;
    m.sheen.intensity = R.sheen;
    m.sheen.color = Color3.FromArray(R.color as unknown as number[]);
    m.sheen.roughness = R.sheenRoughness;
    m.sheen.albedoScaling = false;
  }
  const dir = new Vector3();
  return {
    light,
    update() {
      // Horizontal camera forward = direction from camera toward robot; the light travels
      // the opposite way (from behind the robot toward the camera), tilted down a little.
      const t = camera.getTarget();
      const f = { x: t.x - camera.position.x, z: t.z - camera.position.z };
      const len = Math.hypot(f.x, f.z) || 1;
      const c = Math.cos(R.elevation);
      dir.set((-f.x / len) * c, -Math.sin(R.elevation), (-f.z / len) * c);
      // Offset sideways so the rim favours one edge (reads more cinematic than a halo).
      const sx = -f.z / len;
      const sz = f.x / len;
      dir.x += sx * R.sideBias;
      dir.z += sz * R.sideBias;
      light.direction.copyFrom(dir.normalize());
    },
  };
}
