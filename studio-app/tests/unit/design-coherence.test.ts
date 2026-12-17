import { describe, expect, it } from "vitest";
import type { LibraryDesignDetail } from "@hiyelx/api-client";
import type { RobotConfig } from "@hiyelx/config-engine";
import {
  buildKinematicChainFromRobotConfig,
  extractKinematicGroupsFromRobotConfig,
  tryGetPresetKinematicChain,
} from "@hiyelx/kinematics-engine";
import {
  CURATED_ROBOT_DESIGNS,
  getCompatibleMountsForCategory,
  getJointBindingSlots,
  resolveRobotDesignForConfig,
  upsertCustomRobotDesign,
} from "../../features/configuration/designCatalogStore.ts";

function makeBlankConfig(): RobotConfig {
  return {
    schema_version: "2",
    backend: "sim",
    physics_engine: "kinematic",
    robot: {
      id: "blank-cell-01",
      name: "Bespoke Blank Cell",
      version: "1.0.0",
    },
    runtime: {
      tick_rate_hz: 50,
      log_level: "INFO",
      history_retention_days: 7,
    },
    components: [],
  };
}

describe("v1.21 Machine & RobotDesign Single-Source Coherence", () => {
  it("never falls back to a phantom robot for blank, custom, or unknown machine templates", () => {
    expect(tryGetPresetKinematicChain("blank")).toBeNull();
    expect(tryGetPresetKinematicChain("blank-robot")).toBeNull();
    expect(tryGetPresetKinematicChain("custom")).toBeNull();
    expect(tryGetPresetKinematicChain("single-sim-motor")).toBeNull();
    expect(tryGetPresetKinematicChain("")).toBeNull();
    expect(tryGetPresetKinematicChain("non-existent-slug")).toBeNull();

    const blankConfig = makeBlankConfig();
    expect(buildKinematicChainFromRobotConfig(blankConfig)).toBeNull();
    expect(extractKinematicGroupsFromRobotConfig(blankConfig)).toEqual([]);

    // Known preset aliases still resolve explicitly when invoked standalone
    expect(tryGetPresetKinematicChain("six-dof-arm")?.id).toBe("discobolus-a6");
    expect(tryGetPresetKinematicChain("apollo-g2")?.archetype).toBe("gimbal");
  });

  it("constructs a 1:1 kinematic chain directly from a custom imported URDF RobotDesign", () => {
    const customUrdfDesign: LibraryDesignDetail = {
      ref: "local/custom-arm-3dof@1.0.0",
      id: "custom-arm-3dof",
      version: "1.0.0",
      name: "Custom Lab 3-DOF Arm",
      description: "Imported custom URDF manipulator",
      archetype: "arm",
      visibility: "local",
      owner_workspace_id: "ws-local-lab",
      forked_from: null,
      author: "local-engineer",
      publisher: "local-engineer",
      verified: false,
      license: "Apache-2.0",
      sha256: "custom3dof0001",
      source_provider: "urdf_import",
      root_link: "pedestal_base",
      floating_base: false,
      mesh_url_prefix: "/api/v1/library/mesh/local/custom-arm-3dof/1.0.0",
      tags: ["custom", "urdf"],
      links: [
        { name: "pedestal_base", visuals: [], has_collision_override: false, mass_kg: 3.2 },
        { name: "turret_link", visuals: [], has_collision_override: false, mass_kg: 1.1 },
        { name: "boom_link", visuals: [], has_collision_override: false, mass_kg: 0.9 },
        { name: "forearm_link", visuals: [], has_collision_override: false, mass_kg: 0.7 },
      ],
      joints: [
        {
          name: "base_yaw",
          joint_type: "revolute",
          parent_link: "pedestal_base",
          child_link: "turret_link",
          origin_xyz: [0, 0, 0.21],
          origin_rpy: [0, 0, 0],
          axis_xyz: [0, 0, 1],
          lower: -2.8,
          upper: 2.8,
          max_velocity: 3.1,
          max_effort: 18,
        },
        {
          name: "boom_pitch",
          joint_type: "revolute",
          parent_link: "turret_link",
          child_link: "boom_link",
          origin_xyz: [0.05, 0, 0.27],
          origin_rpy: [0, 0, 0],
          axis_xyz: [0, 1, 0],
          lower: -1.6,
          upper: 1.9,
          max_velocity: 2.5,
          max_effort: 16,
        },
        {
          name: "forearm_pitch",
          joint_type: "revolute",
          parent_link: "boom_link",
          child_link: "forearm_link",
          origin_xyz: [0, 0, 0.19],
          origin_rpy: [0, 0, 0],
          axis_xyz: [0, 1, 0],
          lower: -2.1,
          upper: 2.1,
          max_velocity: 2.9,
          max_effort: 12,
        },
      ],
      mounts: [
        {
          name: "tool0",
          parent_link: "forearm_link",
          origin_xyz: [0, 0, 0.085],
          origin_rpy: [0, 0, 0],
          accepted_categories: ["actuator", "feedback"],
        },
        {
          name: "wrist_cam",
          parent_link: "forearm_link",
          origin_xyz: [0.035, 0, 0.05],
          origin_rpy: [0, 0, 0],
          accepted_categories: ["vision", "spatial"],
        },
      ],
      kinematic_groups: {
        arm: {
          joints: ["base_yaw", "boom_pitch", "forearm_pitch"],
          end_effector_link: "forearm_link",
          role: "arm",
        },
      },
      default_bindings: {
        base_yaw: "sim.servo",
        boom_pitch: "sim.servo",
        forearm_pitch: "sim.servo",
      },
    };

    const customStore = upsertCustomRobotDesign([], customUrdfDesign);
    const config: RobotConfig = {
      ...makeBlankConfig(),
      robot: {
        id: "custom-lab-arm",
        name: "Custom Lab 3-DOF Arm",
        version: "1.0.0",
        design_ref: "local/custom-arm-3dof@1.0.0",
      },
      components: [
        {
          id: "m1_yaw",
          category: "actuator",
          model: "sim.servo",
          depends_on: [],
          bind_to: { joint: "base_yaw" },
          settings: { min_angle_deg: -120, max_angle_deg: 120, max_speed_deg_per_s: 180 },
        },
        {
          id: "m2_boom",
          category: "actuator",
          model: "sim.servo",
          depends_on: ["m1_yaw"],
          bind_to: { joint: "boom_pitch" },
          settings: {},
        },
        {
          id: "m3_forearm",
          category: "actuator",
          model: "sim.servo",
          depends_on: ["m2_boom"],
          bind_to: { joint: "forearm_pitch" },
          settings: {},
        },
      ],
    };

    const resolved = resolveRobotDesignForConfig(config, customStore);
    expect(resolved?.ref).toBe("local/custom-arm-3dof@1.0.0");

    const chain = buildKinematicChainFromRobotConfig(config, resolved);
    expect(chain).not.toBeNull();
    expect(chain?.baseLink).toBe("pedestal_base");
    expect(chain?.joints.length).toBe(3);
    expect(chain?.joints[0]?.originXyz).toEqual([0, 0, 0.21]);
    expect(chain?.joints[1]?.originXyz).toEqual([0.05, 0, 0.27]);
    expect(chain?.joints[2]?.originXyz).toEqual([0, 0, 0.19]);
    expect(chain?.joints[0]?.limit.lowerRad).toBeCloseTo((-120 * Math.PI) / 180, 3);
    expect(chain?.toolOffsetXyz).toEqual([0, 0, 0.085]);
    expect(chain?.gripper).toBeNull();
  });

  it("never fabricates a phantom gripper when gripper component is absent", () => {
    const integratedArmWithoutGripper: RobotConfig = {
      ...makeBlankConfig(),
      robot: {
        id: "arm-no-gripper",
        name: "HIYELX Discobolus A6",
        version: "1.0.0",
      },
      components: [
        {
          id: "main_arm",
          category: "actuator",
          model: "arm.hiyelx.ur5e",
          depends_on: [],
          settings: { speed: 1.5 },
        },
      ],
    };

    const chain = buildKinematicChainFromRobotConfig(integratedArmWithoutGripper);
    expect(chain).not.toBeNull();
    expect(chain?.joints.length).toBe(6);
    expect(chain?.gripper).toBeNull();
  });

  it("resolves legacy design_ref aliases and ranks compatible URDF mount ports & joint slots", () => {
    const legacyRoverConfig: RobotConfig = {
      ...makeBlankConfig(),
      robot: {
        id: "legacy-rover",
        name: "Legacy Rover",
        version: "1.0.0",
        design_ref: "community/hiyelx/nike-r2@1.0.0",
      },
      components: [
        {
          id: "left_wheel_joint",
          category: "actuator",
          model: "sim.bldc",
          depends_on: [],
          bind_to: { joint: "left_wheel_joint" },
          settings: {},
        },
      ],
    };

    const lagari = resolveRobotDesignForConfig(legacyRoverConfig, []);
    expect(lagari?.ref).toBe("community/hiyelx/lagari-r2@1.0.0");

    const visionMounts = getCompatibleMountsForCategory(lagari, "vision");
    expect(visionMounts.some((m) => m.name === "front_camera_mount")).toBe(true);

    const slots = getJointBindingSlots(lagari, legacyRoverConfig);
    expect(slots.find((s) => s.jointName === "left_wheel_joint")?.boundComponentId).toBe(
      "left_wheel_joint",
    );
    expect(slots.find((s) => s.jointName === "right_wheel_joint")?.boundComponentId).toBeNull();

    const discobolus = CURATED_ROBOT_DESIGNS.find(
      (d) => d.ref === "community/hiyelx/discobolus-a6@1.0.0",
    )!;
    const discVisionMounts = getCompatibleMountsForCategory(discobolus, "vision");
    expect(discVisionMounts[0]?.name).toBe("wrist_camera_mount");
  });
});
