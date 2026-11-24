import { Bone } from "@babylonjs/core/Bones/bone";
import { Skeleton } from "@babylonjs/core/Bones/skeleton";
import { Matrix } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { Material } from "@babylonjs/core/Materials/material";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";

class RobotBatch extends Mesh {
  override get nonUniformScaling(): boolean {
    // PBR needs the inverse transpose of the skinned transform for squash and stretch.
    return true;
  }
}

/** Bake geometry in the robot's rest pose and give each vertex one rigid joint. */
export function batchRobotMeshes(root: TransformNode, parts: Mesh[]): Mesh[] {
  const scene = root.getScene();
  const skeleton = new Skeleton("robotSkeleton", "robotSkeleton", scene);
  const bones = new Map<TransformNode, Bone>();
  const getBone = (joint: TransformNode): Bone => {
    const existing = bones.get(joint);
    if (existing) return existing;
    const parentJoint = joint.parent as TransformNode;
    const parent = parentJoint === root ? null : getBone(parentJoint);
    const bind = joint.computeWorldMatrix(true).multiply(Matrix.Invert(parentJoint.computeWorldMatrix(true)));
    const bone = new Bone(joint.name, skeleton, parent, bind);
    bone.linkTransformNode(joint);
    bones.set(joint, bone);
    return bone;
  };

  const groups = new Map<Material, VertexData[]>();
  const inverseRoot = root.computeWorldMatrix(true).clone().invert();
  for (const part of parts) {
    const boneIndex = getBone(part.parent as TransformNode).getIndex();
    const data = VertexData.ExtractFromMesh(part, false, true);
    data.transform(part.computeWorldMatrix(true).multiply(inverseRoot));
    const vertexCount = part.getTotalVertices();
    const indices = new Float32Array(vertexCount * 4);
    const weights = new Float32Array(vertexCount * 4);
    for (let i = 0; i < indices.length; i += 4) {
      indices[i] = boneIndex;
      weights[i] = 1;
    }
    data.matricesIndices = indices;
    data.matricesWeights = weights;
    const material = part.material!;
    const group = groups.get(material) ?? [];
    group.push(data);
    groups.set(material, group);
    part.dispose();
  }

  return Array.from(groups, ([material, [first, ...rest]]) => {
    const batch = new RobotBatch(`${material.name}Batch`, scene);
    first!.merge(rest, true).applyToMesh(batch);
    batch.parent = root;
    batch.material = material;
    batch.skeleton = skeleton;
    batch.numBoneInfluencers = 1;
    batch.isPickable = false;
    batch.receiveShadows = true;
    // The follow camera tracks the robot. Rest-pose bounds can miss animated limbs.
    batch.alwaysSelectAsActiveMesh = true;
    return batch;
  });
}
