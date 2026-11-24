import { describe, expect, it } from "vitest";
import { humanPose, humanStride, humanDuty, footLowest, humanMaxSweep } from "../../src/robot/humanGait.ts";
import { emptyPose } from "../../src/robot/locoPose.ts";
import { RIG } from "../../src/robot/rig.ts";
import { mocapPose, mocapStride } from "../../src/robot/mocapGait.ts";
import { robotPose, robotStride, robotDuty, robotMaxSweep } from "../../src/robot/robotGait.ts";

const walkSpeed = 2.3;

describe("human gait", () => {
  for (const run of [0, 1]) {
    const stride = humanStride(run ? 5.8 : walkSpeed, run, walkSpeed);
    const duty = humanDuty(run);

    it(`keeps a flat stance foot planted (run=${run})`, () => {
      // While the foot is flat (between heel rocker and heel rise), its ground position
      // (foot z + distance travelled) must not change: no sliding.
      const pose = emptyPose();
      const worldZ: number[] = [];
      for (let u = 0.16; u <= 0.48; u += 0.04) {
        const phase = u * duty;
        humanPose(phase, run, 1, stride, pose);
        worldZ.push(pose.feet[0].z + phase * stride);
      }
      const spread = Math.max(...worldZ) - Math.min(...worldZ);
      expect(spread).toBeLessThan(1e-6);
    });

    it(`never puts a foot through the floor (run=${run})`, () => {
      const pose = emptyPose();
      for (let phase = 0; phase < 1; phase += 0.005) {
        humanPose(phase, run, 1, stride, pose);
        for (const f of pose.feet) expect(f.y + footLowest(f.pitch)).toBeGreaterThan(-1e-6);
      }
    });

    it(`uses a stride the legs can reach (run=${run})`, () => {
      expect(duty * stride).toBeLessThanOrEqual(humanMaxSweep(run));
      expect(stride).toBeGreaterThan(RIG.thigh); // sanity: real steps, not shuffles
    });
  }

  it("swivels the hips and counter-rotates the trunk", () => {
    const pose = emptyPose();
    humanPose(0, 0, 1, humanStride(walkSpeed, 0, walkSpeed), pose);
    const thoraxYaw = pose.pelvisYaw + pose.spineYaw;
    expect(pose.pelvisYaw).toBeLessThan(-0.1); // right hip forward at right heel strike
    expect(thoraxYaw).toBeGreaterThan(0.1); // shoulders the other way
  });
});

describe("mocap gait", () => {
  it("keeps feet above the floor and the stance foot nearly planted", () => {
    const pose = emptyPose();
    const stride = mocapStride(walkSpeed, 0, walkSpeed);
    for (let phase = 0; phase < 1; phase += 0.01) {
      mocapPose(phase, 0, 1, walkSpeed, walkSpeed, pose);
      for (const f of pose.feet) expect(f.y + footLowest(f.pitch)).toBeGreaterThan(-1e-6);
    }
    // Right foot mid-stance (captured data, so allow a little slip).
    const zs: number[] = [];
    for (let phase = 0.15; phase <= 0.35; phase += 0.05) {
      mocapPose(phase, 0, 1, walkSpeed, walkSpeed, pose);
      zs.push(pose.feet[0].z + phase * stride);
    }
    expect(Math.max(...zs) - Math.min(...zs)).toBeLessThan(0.03);
  });
});

describe("robot gait", () => {
  for (const run of [0, 1]) {
    const stride = robotStride(run ? 5.8 : walkSpeed, run, walkSpeed);
    const duty = robotDuty(run);
    it(`plants flat feet, clears the floor, keeps the chest steady (run=${run})`, () => {
      const pose = emptyPose();
      expect(duty * stride).toBeLessThanOrEqual(robotMaxSweep(run));
      const zs: number[] = [];
      for (let phase = 0; phase < 1; phase += 0.005) {
        robotPose(phase, run, 1, stride, pose);
        for (const f of pose.feet) expect(f.y + footLowest(f.pitch)).toBeGreaterThan(-1e-6);
        expect(Math.abs(pose.pelvisYaw + pose.spineYaw)).toBeLessThan(0.03); // gyro-stable chest
        expect(pose.pelvisRoll).toBe(0); // level hips
        const u = phase / duty;
        if (u > 0.15 && u < 0.8) zs.push(pose.feet[0].z + phase * stride);
      }
      expect(Math.max(...zs) - Math.min(...zs)).toBeLessThan(1e-6);
    });
  }
});
