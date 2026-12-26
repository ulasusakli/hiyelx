import { describe, expect, it } from "vitest";
import { validateRobotConfigYaml } from "@hiyelx/config-engine";
import {
  generateHiyelxProgramCode,
  getDefaultJointPositions,
  getPresetKinematicChain,
  type MotionTaskStep,
} from "@hiyelx/kinematics-engine";
import {
  createMachineRecord,
  generateMachinePythonSdkCode,
} from "@hiyelx/workspace-engine";
import { compilePraxisPythonProgram } from "../../features/kinematics/PraxisPlannerPanel.tsx";
import { createDefaultSharedScene } from "../../features/simulation/sceneTypes.ts";

describe("Phase 2 — Unified HiyelxProgram Python SDK Codegen Parity", () => {
  it("generates verified HiyelxProgram code for Arms (JointPose & Pose3D + Workpiece + Saved Poses)", () => {
    const chain = getPresetKinematicChain("6-dof-arm");
    const home = getDefaultJointPositions(chain);
    const steps: readonly MotionTaskStep[] = [
      {
        id: "s1",
        name: "Approach Cube",
        joints: { ...home, [chain.joints[0]!.name]: 0.35 },
        action: "move",
        gripperApertureM: 0.08,
        dwellS: 0,
        blendRadiusM: 0,
        speedScale: 0.9,
        space: "joint",
        targetObjectId: null,
      },
      {
        id: "s2",
        name: "Grasp Cube",
        joints: { ...home, [chain.joints[0]!.name]: 0.35, [chain.joints[1]!.name]: -0.4 },
        action: "grasp",
        gripperApertureM: 0.02,
        dwellS: 0.25,
        blendRadiusM: 0,
        speedScale: 0.4,
        space: "cartesian",
        targetObjectId: "blue-cube",
      },
    ];

    const code = generateHiyelxProgramCode({
      machineName: "Discobolus Cell",
      chain,
      steps,
      archetype: "arm",
      targetFrameId: "gripper-1",
      armId: "arm-1",
      gripperId: "gripper-1",
      space: "joint",
      maxSpeed: 0.7,
      programName: "discobolus-pick",
      savedPoseNames: ["Zero", "Pick Ready", "Drop Zone"],
      workpieces: [
        {
          id: "blue-cube",
          position: [0.34, 0.16, 0.04],
          sizeM: 0.045,
          color: "#2563eb",
          label: "Blue Cube",
          shape: "box",
        },
      ],
    });

    expect(code).toContain("from hiyelx import HiyelxProgram, JointPose, MotionSpeed, Pose3D, RobotCell, Workpiece");
    expect(code).toContain("class DiscobolusCellProgram(HiyelxProgram):");
    expect(code).toContain('target_frame = "gripper-1"');
    expect(code).toContain("Pick Ready, Drop Zone");
    expect(code).toContain("await cell.move_joints(JointPose.degrees(");
    expect(code).toContain("await cell.move_to(Pose3D(");
    expect(code).toContain("await cell.grasp(BLUE_CUBE)");
    expect(code).toContain('await cell.go_to_pose("Zero"');
    expect(code).toContain("DiscobolusCellProgram.execute()");
    expect(code).not.toContain("HIYELXSolver.from_project");
    expect(code).not.toContain('api_key="..."');
  });

  it("generates verified cell.drive_to(Pose2D) (never nonexistent navigate_to) for AMR and Praxis", () => {
    const amrChain = getPresetKinematicChain("2-wheel-amr");
    const amrSteps: readonly MotionTaskStep[] = [
      {
        id: "w1",
        name: "Station A",
        joints: getDefaultJointPositions(amrChain),
        basePose2D: { x: 1.2, y: 0.45, theta: Math.PI / 2 },
        action: "move",
        gripperApertureM: 0,
        dwellS: 0.3,
        blendRadiusM: 0,
        speedScale: 0.75,
        space: "joint",
        targetObjectId: null,
      },
    ];

    const praxisAmrCode = compilePraxisPythonProgram({
      machineName: "HIYELX Lagari R2",
      archetype: "amr_diff",
      chain: amrChain,
      targetFrameId: "base_link",
      prompt: "Drive to Station A",
      planResult: null,
      steps: amrSteps,
      scene: createDefaultSharedScene(1.2),
    });

    expect(praxisAmrCode).toContain("from hiyelx import HiyelxProgram, MotionSpeed, Pose2D, RobotCell");
    expect(praxisAmrCode).toContain("await cell.drive_to(Pose2D(x=1.2, y=0.45, heading_deg=90)");
    expect(praxisAmrCode).toContain("await cell.base.stop()");
    expect(praxisAmrCode).not.toContain("navigate_to");
  });

  it("emits unified HiyelxProgram code in Configure -> Code (sdk/machine_sdk.py) without hardcoded URLs or nonexistent methods", () => {
    const yaml = `schema_version: "2"
robot:
  id: hera-cell
  name: Hera Mobile Cell
  version: "1.0.0"
backend: sim
physics_engine: kinematic
runtime:
  tick_rate_hz: 50
  log_level: INFO
  history_retention_days: 7
components:
  - id: mobile-base
    category: actuator
    model: sim.mobile_base
    depends_on: []
    settings: {}
  - id: arm-1
    category: actuator
    model: sim.arm
    depends_on: [mobile-base]
    settings:
      arm-model: discobolus-a6
  - id: gripper-1
    category: actuator
    model: sim.gripper
    depends_on: [arm-1]
    frame:
      parent: arm-1
      translation: { x: 0, y: 0, z: 196 }
      orientation:
        type: ov_degrees
        value: { x: 0, y: 0, z: 1, th: 0 }
    settings:
      min_aperture_m: 0.0
      max_aperture_m: 0.08
`;
    const parsed = validateRobotConfigYaml(yaml);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const machine = createMachineRecord({
      machineName: "Hera Mobile Cell",
      workspaceId: "ws-local",
      locationId: "loc-lab",
      archetype: "mobile",
      primaryProjectId: "hera-cell",
      existingMachines: {},
    });

    const sdkCode = generateMachinePythonSdkCode({
      machine,
      projectName: "Hera Mobile Cell",
      robotConfig: parsed.config,
      workspaceSlug: "hiyelx-local",
    });

    expect(sdkCode).toContain("from hiyelx import HiyelxProgram, MotionSpeed, Pose2D, Pose3D, RobotCell");
    expect(sdkCode).toContain("class HeraMobileCellProgram(HiyelxProgram):");
    expect(sdkCode).toContain('arm_id = "arm-1"');
    expect(sdkCode).toContain('gripper_id = "gripper-1"');
    expect(sdkCode).toContain('base_id = "mobile-base"');
    expect(sdkCode).toContain('target_frame = "gripper-1"');
    expect(sdkCode).toContain("await cell.drive_to(Pose2D(");
    expect(sdkCode).toContain("await cell.move_to(Pose3D(");
    expect(sdkCode).toContain("HeraMobileCellProgram.execute()");
    expect(sdkCode).toContain("HiyelxMotionService");
    expect(sdkCode).not.toContain('api_key="..."');
    expect(sdkCode).not.toContain("get_state()");
    expect(sdkCode).not.toContain("navigate_to");
  });
});
