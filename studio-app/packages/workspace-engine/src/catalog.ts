/**
 * Curated HIYELX Catalog (HAL Components + Ancient Greek Sculpture Robot Platforms).
 *
 * Single visibility model matching HIYELX LibraryProvider:
 *   - "community" (public registry — HIYELX publishes here as @hiyelx with verified: true)
 *   - "workspace" (private to one workspace / team)
 *   - "local"     (device-local drafts / imports)
 *
 * Every component maps 1:1 to a real runnable Python HAL / simulation driver.
 * Every machine template binds directly to a curated @hiyelx RobotDesign via designRef + bindTo.
 */

import type {
  ComponentCatalogProfile,
  RobotTemplateSpec,
} from "./index.ts";

export const HIYELX_COMPONENT_PROFILES: readonly ComponentCatalogProfile[] = [
  {
    model: "sim.arm",
    name: "HIYELX Discobolus Arm (6-DOF / 5-DOF)",
    partNumber: "HX-ARM-DISC6",
    category: "actuator",
    visibility: "community",
    publisher: "hiyelx",
    verified: true,
    publishedAt: "2026-12-08",
    version: "1.0.0",
    license: "Apache-2.0",
    summary:
      "Composable 6-DOF (Discobolus A6) or 5-DOF (Kouros S5) articulated manipulator component. Attach grippers, cameras, or sensors to its flange via the Frame System.",
    contents: [
      "6-DOF / 5-DOF Articulated Arm HAL (sim.arm)",
      "Live World → Arm → Child Frame Tree Export",
      "50 Hz HIYELX Pulse & 500 Hz Forge Parity",
    ],
    capabilities: [
      "can_set_position",
      "can_set_velocity",
      "has_angular_position",
      "has_angular_velocity",
    ],
    specs: {
      Models: "discobolus-a6 (6-DOF) · kouros-s5 (5-DOF)",
      Reach: "780 mm / 460 mm",
      Speed: "1.5× default scale",
      Flange: "ISO-9409-1-50-4-M6",
    },
    defaultSettings: {
      "arm-model": "discobolus-a6",
      "simulate-time": true,
      speed: 1.5,
    },
    documentation: {
      overview:
        "Modular simulated robotic arm resource. Place arm-1 at the world origin (0, 0, 0), then mount a gripper or wrist camera by setting that child component's frame parent to arm-1.",
      hardwareNotes:
        "Same application-level Motion API runs identically on simulated arms and real industrial/servo arms behind HAL.",
      parameters: [
        {
          key: "arm-model",
          type: "string",
          defaultValue: '"discobolus-a6"',
          description: 'Kinematic profile: "discobolus-a6" (6-DOF), "kouros-s5" (5-DOF), or "ur5e".',
        },
        {
          key: "simulate-time",
          type: "boolean",
          defaultValue: "true",
          description: "Simulate deterministic trajectory travel duration.",
        },
        {
          key: "speed",
          type: "number",
          defaultValue: "1.5",
          description: "Joint velocity multiplier (0.2 – 3.0).",
        },
      ],
      examples: [
        {
          title: "HIYELX Discobolus A6 (6-DOF Workcell Arm)",
          description: "Standard 6-DOF industrial manipulator at world origin.",
          jsonConfig: { "arm-model": "discobolus-a6", "simulate-time": true, speed: 1.5 },
        },
        {
          title: "HIYELX Kouros S5 (5-DOF Benchtop Arm)",
          description: "Compact 5-DOF desktop arm for rapid iteration.",
          jsonConfig: { "arm-model": "kouros-s5", "simulate-time": true, speed: 1.5 },
        },
      ],
    },
  },
  {
    model: "sim.servo",
    name: "HIYELX Precision Servo (HD-S)",
    partNumber: "HX-ACT-HDS100",
    category: "actuator",
    visibility: "community",
    publisher: "hiyelx",
    verified: true,
    publishedAt: "2026-12-08",
    version: "1.0.0",
    license: "Apache-2.0",
    summary:
      "Closed-loop articulated joint actuator with harmonic-drive speed/torque envelope, software limits, and 1:1 Pulse & Forge parity.",
    contents: [
      "Position / Velocity Servo HAL (sim.servo)",
      "Joint Zero-Offset & Direction Calibration",
      "50 Hz Pulse & 500 Hz Forge Parity",
    ],
    capabilities: ["can_set_position", "can_set_velocity", "has_angular_position"],
    specs: {
      "Peak Torque": "3.5 – 45.0 N·m",
      "Max Speed": "220 deg/s",
      "Control Loop": "50 Hz / 500 Hz",
      Interface: "HIYELX HAL v2",
    },
    defaultSettings: {
      min_angle_deg: -150,
      max_angle_deg: 150,
      max_speed_deg_per_s: 220,
      max_torque_nm: 3.5,
    },
    documentation: {
      overview:
        "Standard articulated joint actuator for robotic arms, bimanual limbs, and pan-tilt gimbals. Supports per-machine zero_offset_rad, direction (+1/-1), and trim_rad calibration via robot.yaml.",
      hardwareNotes:
        "Swap model to motor.dynamixel.xl430 (or any external Motor HAL driver) on physical benches without changing application code.",
      parameters: [
        { key: "min_angle_deg", type: "number", defaultValue: "-150", description: "Lower joint angle bound in degrees." },
        { key: "max_angle_deg", type: "number", defaultValue: "150", description: "Upper joint angle bound in degrees." },
        { key: "max_speed_deg_per_s", type: "number", defaultValue: "220", description: "Maximum angular speed in deg/s." },
        { key: "max_torque_nm", type: "number", defaultValue: "3.5", description: "Peak torque limit in N·m." },
      ],
      examples: [
        {
          title: "HIYELX Kouros S5 Desktop Joint",
          description: "Compact servo bounds suitable for 5-DOF desktop manipulators.",
          jsonConfig: { min_angle_deg: -120, max_angle_deg: 120, max_speed_deg_per_s: 200, max_torque_nm: 2.2 },
        },
        {
          title: "HIYELX Discobolus A6 Industrial Shoulder",
          description: "Higher torque envelope for 6-DOF industrial reference arm.",
          jsonConfig: { min_angle_deg: -170, max_angle_deg: 170, max_speed_deg_per_s: 180, max_torque_nm: 42.0 },
        },
      ],
    },
  },
  {
    model: "sim.bldc",
    name: "HIYELX Brushless Traction Drive (BLDC-W)",
    partNumber: "HX-DRV-BLDC55",
    category: "actuator",
    visibility: "community",
    publisher: "hiyelx",
    verified: true,
    publishedAt: "2026-12-08",
    version: "1.0.0",
    license: "Apache-2.0",
    summary:
      "Continuous-rotation FOC brushless drive motor for differential-drive AMR traction wheels and rotary conveyor axes.",
    contents: [
      "Continuous Velocity HAL (sim.bldc)",
      "Torque & RPM Envelope Guard",
      "Differential-Drive Odometry & Forge Coupling",
    ],
    capabilities: ["can_set_velocity", "has_angular_velocity", "has_angular_position"],
    specs: {
      "Wheel Radius": "55 mm",
      "Rated Speed": "140 RPM",
      "Continuous Torque": "3.5 N·m",
      Mode: "Continuous Velocity",
    },
    defaultSettings: {
      max_rpm: 140,
      max_torque_nm: 3.5,
      wheel_radius_m: 0.055,
    },
    documentation: {
      overview:
        "Continuous-rotation brushless traction motor designed for wheeled AMR bases such as HIYELX Nike R2. Pairs cleanly with sim.encoder for closed-loop odometry.",
      hardwareNotes: "Maps directly to CAN/FOC ESC drivers on physical mobile bases.",
      parameters: [
        { key: "max_rpm", type: "number", defaultValue: "140", description: "Maximum continuous wheel speed (RPM)." },
        { key: "max_torque_nm", type: "number", defaultValue: "3.5", description: "Continuous torque rating (N·m)." },
        { key: "wheel_radius_m", type: "number", defaultValue: "0.055", description: "Wheel radius in meters for odometry." },
      ],
      examples: [
        {
          title: "HIYELX Nike R2 Traction Wheel",
          description: "Standard left/right wheel motor for differential-drive AMR.",
          jsonConfig: { max_rpm: 140, max_torque_nm: 3.5, wheel_radius_m: 0.055 },
        },
      ],
    },
  },
  {
    model: "sim.gripper",
    name: "HIYELX Parallel Jaw Gripper (PG-80)",
    partNumber: "HX-EOA-PG80",
    category: "actuator",
    visibility: "community",
    publisher: "hiyelx",
    verified: true,
    publishedAt: "2026-12-08",
    version: "1.0.0",
    license: "Apache-2.0",
    summary:
      "ISO-9409 electric 2-finger parallel jaw end-effector with aperture control, grip force cap, and MuJoCo condim=4 friction contact.",
    contents: [
      "Aperture & Force Control (sim.gripper)",
      "Attached Payload WorldState Sync",
      "Forge Compliant Grasp Physics",
    ],
    capabilities: ["can_set_aperture", "can_set_position", "has_angular_position"],
    specs: {
      Stroke: "0 – 80 mm",
      "Grip Force": "15 – 40 N",
      Flange: "ISO-9409-1-50-4-M6",
      Fingers: "Dual Rubber Pads",
    },
    defaultSettings: {
      grab_delay_ms: 250,
      min_aperture_m: 0.0,
      max_aperture_m: 0.08,
      max_force_n: 30.0,
    },
    documentation: {
      overview:
        "End-of-arm parallel gripper supporting open/close motion steps, multi-object manipulation, and realistic grasp contact inside HIYELX Forge. Mount onto an arm by setting Frame parent to arm-1 (e.g. z = 196 mm).",
      hardwareNotes: "Attach to an arm via Frame parent (e.g. parent: arm-1, z: 196 mm) or URDF tool0 mount.",
      parameters: [
        { key: "grab_delay_ms", type: "number", defaultValue: "250", description: "Simulated actuation settle delay in milliseconds." },
        { key: "min_aperture_m", type: "number", defaultValue: "0.0", description: "Closed jaw spacing in meters." },
        { key: "max_aperture_m", type: "number", defaultValue: "0.08", description: "Maximum jaw opening in meters." },
        { key: "max_force_n", type: "number", defaultValue: "30.0", description: "Maximum gripping force in Newtons." },
      ],
      examples: [
        {
          title: "HIYELX Kouros S5 Desktop Jaw",
          description: "Lightweight jaw bounds for desktop manipulation.",
          jsonConfig: { min_aperture_m: 0.0, max_aperture_m: 0.06, max_force_n: 15.0 },
        },
      ],
    },
  },
  {
    model: "motor.dynamixel.xl430",
    name: "ROBOTIS DYNAMIXEL XL430-W250-T",
    partNumber: "902-0136-000",
    category: "actuator",
    visibility: "community",
    publisher: "hiyelx",
    verified: true,
    publishedAt: "2026-12-08",
    version: "1.0.0",
    license: "Apache-2.0",
    summary:
      "Verified physical smart servo driver (Protocol 2.0 half-duplex TTL bus) with transparent calibration and fail-closed safe_stop().",
    contents: [
      "ROBOTIS Protocol 2.0 Serial HAL",
      "CalibratedMotor Offset & Sign Inversion",
      "HCA-HW-0 Preflight & Safe-Stop",
    ],
    capabilities: ["can_set_velocity", "has_angular_position", "has_angular_velocity"],
    specs: {
      "Stall Torque": "1.5 N·m @ 12 V",
      "No-Load Speed": "61 RPM",
      Resolution: "4096 PPR (12-bit)",
      Bus: "Protocol 2.0 TTL",
    },
    defaultSettings: {
      port: "/dev/ttyUSB0",
      baud_rate: 57600,
      motor_id: 1,
      timeout_s: 0.25,
    },
    documentation: {
      overview:
        "Reference physical motor driver shipping inside HIYELX. Preserves full API parity with sim.servo and supports per-joint zero_offset_rad, direction, and trim_rad calibration.",
      hardwareNotes:
        "Requires U2D2 / USB-RS485 adapter on physical benches. Always verify voltage and free travel with hiyelx hardware preflight before energizing.",
      parameters: [
        { key: "port", type: "string", defaultValue: '"/dev/ttyUSB0"', description: "Serial device path." },
        { key: "baud_rate", type: "number", defaultValue: "57600", description: "Protocol 2.0 baud rate." },
        { key: "motor_id", type: "number", defaultValue: "1", description: "Servo bus ID (1–252)." },
        { key: "timeout_s", type: "number", defaultValue: "0.25", description: "Per-packet serial timeout in seconds." },
      ],
      examples: [
        {
          title: "Bench Joint #1 (macOS / Linux USB)",
          description: "Standard 57,600 baud bench setup.",
          jsonConfig: { port: "/dev/ttyUSB0", baud_rate: 57600, motor_id: 1, timeout_s: 0.25 },
        },
      ],
    },
  },
  {
    model: "sim.imu",
    name: "HIYELX 6-Axis Inertial Unit (IMU-6D)",
    partNumber: "HX-SNS-IMU6D",
    category: "spatial",
    visibility: "community",
    publisher: "hiyelx",
    verified: true,
    publishedAt: "2026-12-08",
    version: "1.0.0",
    license: "Apache-2.0",
    summary:
      "6-DOF industrial MEMS inertial measurement unit streaming orientation quaternion, angular rate, and linear acceleration.",
    contents: [
      "Accelerometer + Gyroscope Stream",
      "Mount-Frame Transform Alignment",
      "Tilt / Impact Safe-Stop Trigger Support",
    ],
    capabilities: ["has_orientation_quaternion", "has_angular_velocity_3d", "has_linear_acceleration_3d"],
    specs: {
      "Output Rate": "100 – 200 Hz",
      Axes: "3-Gyro + 3-Accel",
      Output: "Quaternion + Twist",
      Mount: "imu_mount / wrist_ft",
    },
    defaultSettings: {
      sample_rate_hz: 100.0,
    },
    documentation: {
      overview:
        "Inertial sensor used for Apollo G2 gimbal horizon stabilization, Nike R2 chassis tilt protection, and Discobolus A6 wrist vibration telemetry.",
      hardwareNotes: "Bind via bind_to: { mount: imu_mount } in robot.yaml.",
      parameters: [
        { key: "sample_rate_hz", type: "number", defaultValue: "100.0", description: "Telemetry output rate in Hz." },
      ],
      examples: [
        {
          title: "Apollo G2 Stabilization IMU",
          description: "200 Hz inertial stream mounted on the gimbal optical head.",
          jsonConfig: { sample_rate_hz: 200.0 },
        },
      ],
    },
  },
  {
    model: "sim.range_sensor",
    name: "HIYELX LiDAR & Proximity Array (RNG-4M)",
    partNumber: "HX-SNS-RNG4M",
    category: "spatial",
    visibility: "community",
    publisher: "hiyelx",
    verified: true,
    publishedAt: "2026-12-08",
    version: "1.0.0",
    license: "Apache-2.0",
    summary:
      "Deterministic 4 m optical rangefinder & proximity scanner supporting Forge raycasts and distance-gated safe_stop triggers.",
    contents: [
      "Range Meter Stream (sim.range_sensor)",
      "MuJoCo Rangefinder Raycast",
      "Configurable Min/Max Range & FOV",
    ],
    capabilities: ["has_range_meters"],
    specs: {
      Range: "0.05 – 4.00 m",
      "Field of View": "60° – 90°",
      Mount: "lidar_mount",
      Safety: "Trigger-Capable",
    },
    defaultSettings: {
      min_range_m: 0.05,
      max_range_m: 4.0,
      fov_deg: 60.0,
    },
    documentation: {
      overview:
        "Measures obstacle clearance in front of mobile bases like HIYELX Nike R2 or workcell perimeter guards.",
      hardwareNotes: "Bind to lidar_mount or wrist mount frame.",
      parameters: [
        { key: "min_range_m", type: "number", defaultValue: "0.05", description: "Minimum measurable distance (m)." },
        { key: "max_range_m", type: "number", defaultValue: "4.0", description: "Maximum measurable distance (m)." },
        { key: "fov_deg", type: "number", defaultValue: "60.0", description: "Sensor field of view (degrees)." },
      ],
      examples: [
        {
          title: "Nike R2 Forward LiDAR Guard",
          description: "4 m forward obstacle detection for AMR navigation.",
          jsonConfig: { min_range_m: 0.05, max_range_m: 4.0, fov_deg: 90.0 },
        },
      ],
    },
  },
  {
    model: "sim.encoder",
    name: "HIYELX Optical Quadrature Encoder (ENC-2048)",
    partNumber: "HX-FBK-ENC2048",
    category: "feedback",
    visibility: "community",
    publisher: "hiyelx",
    verified: true,
    publishedAt: "2026-12-08",
    version: "1.0.0",
    license: "Apache-2.0",
    summary:
      "High-resolution 2048 CPR optical quadrature rotary encoder delivering deterministic tick and angle feedback for wheels and shafts.",
    contents: [
      "Quadrature Tick Counter (sim.encoder)",
      "Deterministic Differential Odometry Feedback",
    ],
    capabilities: ["has_encoder_ticks", "has_angular_position"],
    specs: {
      Resolution: "2048 CPR",
      Signal: "A/B Quadrature",
      Latency: "< 1 ms",
      Pairing: "sim.bldc / sim.servo",
    },
    defaultSettings: {
      ticks_per_rev: 2048,
    },
    documentation: {
      overview: "Tracks wheel or joint rotation for closed-loop velocity estimation and AMR odometry.",
      hardwareNotes: "Attach as an upstream dependency of wheel drive motors.",
      parameters: [
        { key: "ticks_per_rev", type: "number", defaultValue: "2048", description: "Encoder counts per revolution." },
      ],
      examples: [
        {
          title: "Nike R2 Wheel Encoder",
          description: "2048 CPR quadrature wheel feedback.",
          jsonConfig: { ticks_per_rev: 2048 },
        },
      ],
    },
  },
  {
    model: "mock.camera",
    name: "HIYELX RGB-D Vision Camera (CAM-RGBD)",
    partNumber: "HX-VIS-RGBD720",
    category: "vision",
    visibility: "community",
    publisher: "hiyelx",
    verified: true,
    publishedAt: "2026-12-08",
    version: "1.0.0",
    license: "Apache-2.0",
    summary:
      "Vendor-neutral RGB-D optical perception stream bound to a RobotDesign camera mount for tracking, QA, and LeRobot v2.1 episodes.",
    contents: [
      "RGB + Depth Frame Contract",
      "Mount-Frame Extrinsics",
      "LeRobot v2.1 Observation Hook",
    ],
    capabilities: ["can_stream_frames", "has_rgb_frame", "has_depth_frame"],
    specs: {
      Resolution: "640×480 / 1280×720",
      "Frame Rate": "30 – 60 FPS",
      Channels: "RGB + Aligned Depth",
      Export: "LeRobot v2.1 Ready",
    },
    defaultSettings: {
      width: 640,
      height: 480,
      fps: 30,
    },
    documentation: {
      overview:
        "Provides deterministic camera frame metadata bound to wrist_camera_mount, head_camera_mount, front_camera_mount, or gimbal camera_mount.",
      hardwareNotes: "Local deterministic stream in Studio dev; drop-in swap for USB/V4L2 HAL driver.",
      parameters: [
        { key: "width", type: "number", defaultValue: "640", description: "Frame width in pixels." },
        { key: "height", type: "number", defaultValue: "480", description: "Frame height in pixels." },
        { key: "fps", type: "number", defaultValue: "30", description: "Target frame rate (Hz)." },
      ],
      examples: [
        {
          title: "Wrist Inspection Camera",
          description: "640×480 @ 30 FPS mounted on wrist_camera_mount.",
          jsonConfig: { width: 640, height: 480, fps: 30 },
        },
      ],
    },
  },
  {
    model: "mock.motor",
    name: "CI Diagnostic Motor Stub (mock.motor)",
    partNumber: "HX-DEV-MOCK",
    category: "actuator",
    visibility: "community",
    publisher: "hiyelx",
    verified: true,
    publishedAt: "2026-12-08",
    version: "1.0.0",
    license: "Apache-2.0",
    internalStub: true,
    summary:
      "Internal zero-dependency diagnostic motor stub for headless CI unit tests and driver protocol prototyping.",
    contents: [
      "Vendor-Neutral Motor Protocol",
      "Zero-Overhead CI Stub",
    ],
    capabilities: ["can_set_velocity", "has_angular_position", "has_angular_velocity"],
    specs: {
      Scope: "CI / Unit Test Stub",
      Velocity: "±6.0 rad/s",
    },
    defaultSettings: {
      max_velocity_rad_s: 6.0,
    },
    documentation: {
      overview: "Minimal deterministic Motor HAL stub intended for headless unit tests and driver bring-up.",
      hardwareNotes: "Developer diagnostic stub — use sim.servo or sim.bldc for physical-twin machines.",
      parameters: [
        { key: "max_velocity_rad_s", type: "number", defaultValue: "6.0", description: "Velocity clamp in rad/s." },
      ],
      examples: [
        {
          title: "CI Smoke Test Motor",
          description: "Basic mock actuator for runtime lifecycle tests.",
          jsonConfig: { max_velocity_rad_s: 6.0 },
        },
      ],
    },
  },
];

export const HIYELX_ROBOT_TEMPLATES: readonly RobotTemplateSpec[] = [
  {
    id: "tpl-hiyelx-discobolus-a6",
    name: "HIYELX Discobolus A6",
    category: "manipulator",
    curriculumTrack: "professional",
    visibility: "community",
    publisher: "hiyelx",
    verified: true,
    publishedAt: "2026-12-08",
    version: "1.0.0",
    license: "Apache-2.0",
    designRef: "community/hiyelx/discobolus-a6@1.0.0",
    summary:
      "6-DOF Spherical-Wrist Industrial Reference Arm with ISO-9409 tool0 flange, parallel gripper, wrist RGB-D camera, and 6-axis IMU.",
    readme:
      "Pro industrial reference platform bound 1:1 to community/hiyelx/discobolus-a6@1.0.0. Built for full 6-DOF SE(3) downward-grasp IK, TOPP-RA 50 Hz trajectories, HIYELX Cortex multi-step tasks, and 500 Hz Forge CI.",
    simDisplayName: "HIYELX Discobolus A6 · 6-DOF Arm",
    dofCount: 6,
    recommendedEnvTemplateId: "env-tpl-industrial-sort",
    components: [
      {
        suggestedId: "joint_1",
        category: "actuator",
        model: "sim.servo",
        dependsOn: [],
        bindTo: { joint: "joint_1" },
        settings: { min_angle_deg: -170, max_angle_deg: 170, max_speed_deg_per_s: 180, max_torque_nm: 45.0 },
      },
      {
        suggestedId: "joint_2",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["joint_1"],
        bindTo: { joint: "joint_2" },
        settings: { min_angle_deg: -110, max_angle_deg: 110, max_speed_deg_per_s: 160, max_torque_nm: 42.0 },
      },
      {
        suggestedId: "joint_3",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["joint_2"],
        bindTo: { joint: "joint_3" },
        settings: { min_angle_deg: -135, max_angle_deg: 135, max_speed_deg_per_s: 180, max_torque_nm: 28.0 },
      },
      {
        suggestedId: "joint_4",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["joint_3"],
        bindTo: { joint: "joint_4" },
        settings: { min_angle_deg: -180, max_angle_deg: 180, max_speed_deg_per_s: 218, max_torque_nm: 16.0 },
      },
      {
        suggestedId: "joint_5",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["joint_4"],
        bindTo: { joint: "joint_5" },
        settings: { min_angle_deg: -125, max_angle_deg: 125, max_speed_deg_per_s: 229, max_torque_nm: 12.0 },
      },
      {
        suggestedId: "joint_6",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["joint_5"],
        bindTo: { joint: "joint_6" },
        settings: { min_angle_deg: -180, max_angle_deg: 180, max_speed_deg_per_s: 286, max_torque_nm: 8.0 },
      },
      {
        suggestedId: "tool_gripper",
        category: "actuator",
        model: "sim.gripper",
        dependsOn: ["joint_6"],
        bindTo: { mount: "tool0" },
        settings: { min_aperture_m: 0.0, max_aperture_m: 0.085, max_force_n: 40.0 },
      },
      {
        suggestedId: "wrist_camera",
        category: "vision",
        model: "mock.camera",
        dependsOn: ["joint_5"],
        bindTo: { mount: "wrist_camera_mount" },
        settings: { width: 1280, height: 720, fps: 30 },
      },
      {
        suggestedId: "wrist_imu",
        category: "spatial",
        model: "sim.imu",
        dependsOn: ["joint_6"],
        bindTo: { mount: "wrist_ft_mount" },
        settings: { sample_rate_hz: 100.0 },
      },
    ],
    triggers: [
      {
        id: "trig-discobolus-torque",
        name: "Shoulder Torque > 90% Safe-Stop",
        enabled: true,
        event: "sensor_threshold",
        sourceComponent: "joint_2",
        metric: "torque_ratio",
        operator: "gt",
        threshold: 0.9,
        action: "safe_stop",
        actionTarget: null,
        cooldownSeconds: 2.0,
      },
    ],
  },
  {
    id: "tpl-hiyelx-kouros-s5",
    name: "HIYELX Kouros S5",
    category: "manipulator",
    curriculumTrack: "edu_l2",
    visibility: "community",
    publisher: "hiyelx",
    verified: true,
    publishedAt: "2026-12-08",
    version: "1.0.0",
    license: "Apache-2.0",
    designRef: "community/hiyelx/kouros-s5@1.0.0",
    summary:
      "5-DOF Desktop Manipulation Arm + Parallel Jaw Gripper (SO-101 / LeRobot compatible) for FK/IK, Calibration, Pick & Place, and Physical-AI.",
    readme:
      "Academy Track 2 platform bound 1:1 to community/hiyelx/kouros-s5@1.0.0. Zero-offset flush link geometry ideal for desktop manipulation labs, Guided Calibration Wizard practice, and LeRobot v2.1 episode capture.",
    simDisplayName: "HIYELX Kouros S5 · 5-DOF Arm",
    dofCount: 5,
    recommendedEnvTemplateId: "env-tpl-industrial-sort",
    components: [
      {
        suggestedId: "shoulder_pan",
        category: "actuator",
        model: "sim.servo",
        dependsOn: [],
        bindTo: { joint: "shoulder_pan" },
        settings: { min_angle_deg: -120, max_angle_deg: 120, max_speed_deg_per_s: 218, max_torque_nm: 1.9 },
      },
      {
        suggestedId: "shoulder_lift",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["shoulder_pan"],
        bindTo: { joint: "shoulder_lift" },
        settings: { min_angle_deg: -90, max_angle_deg: 90, max_speed_deg_per_s: 200, max_torque_nm: 2.2 },
      },
      {
        suggestedId: "elbow_flex",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["shoulder_lift"],
        bindTo: { joint: "elbow_flex" },
        settings: { min_angle_deg: -100, max_angle_deg: 100, max_speed_deg_per_s: 218, max_torque_nm: 1.8 },
      },
      {
        suggestedId: "wrist_flex",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["elbow_flex"],
        bindTo: { joint: "wrist_flex" },
        settings: { min_angle_deg: -95, max_angle_deg: 95, max_speed_deg_per_s: 240, max_torque_nm: 1.2 },
      },
      {
        suggestedId: "wrist_roll",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["wrist_flex"],
        bindTo: { joint: "wrist_roll" },
        settings: { min_angle_deg: -150, max_angle_deg: 150, max_speed_deg_per_s: 258, max_torque_nm: 1.0 },
      },
      {
        suggestedId: "gripper_jaw",
        category: "actuator",
        model: "sim.gripper",
        dependsOn: ["wrist_roll"],
        bindTo: { joint: "gripper_jaw" },
        settings: { min_aperture_m: 0.0, max_aperture_m: 0.06, max_force_n: 15.0 },
      },
      {
        suggestedId: "wrist_camera",
        category: "vision",
        model: "mock.camera",
        dependsOn: ["wrist_roll"],
        bindTo: { mount: "wrist_camera_mount" },
        settings: { width: 640, height: 480, fps: 30 },
      },
    ],
  },
  {
    id: "tpl-hiyelx-laocoon-b8",
    name: "HIYELX Laocoon B8",
    category: "manipulator",
    curriculumTrack: "edu_l3",
    visibility: "community",
    publisher: "hiyelx",
    verified: true,
    publishedAt: "2026-12-08",
    version: "1.0.0",
    license: "Apache-2.0",
    designRef: "community/hiyelx/laocoon-b8@1.0.0",
    summary:
      "2×4-DOF Synchronized Dual-Arm Bimanual Platform with flush torso shoulders, dual parallel grippers, head RGB-D visor, and cross-arm collision protection.",
    readme:
      "Academy Track 3 platform bound 1:1 to community/hiyelx/laocoon-b8@1.0.0. Zero shoulder-axis shift, simultaneous 3D rendering of both arms, Left/Right kinematic groups, synchronized bimanual handover, and MultiLimbPolicyShield.",
    simDisplayName: "HIYELX Laocoon B8 · 2×4-DOF Bimanual",
    dofCount: 8,
    recommendedEnvTemplateId: "env-tpl-bimanual-workbench",
    components: [
      {
        suggestedId: "left_shoulder_yaw",
        category: "actuator",
        model: "sim.servo",
        dependsOn: [],
        bindTo: { joint: "left_shoulder_yaw" },
        settings: { min_angle_deg: -70, max_angle_deg: 70, max_speed_deg_per_s: 183, max_torque_nm: 6.0 },
      },
      {
        suggestedId: "left_shoulder_pitch",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["left_shoulder_yaw"],
        bindTo: { joint: "left_shoulder_pitch" },
        settings: { min_angle_deg: -95, max_angle_deg: 105, max_speed_deg_per_s: 183, max_torque_nm: 6.0 },
      },
      {
        suggestedId: "left_elbow_pitch",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["left_shoulder_pitch"],
        bindTo: { joint: "left_elbow_pitch" },
        settings: { min_angle_deg: -115, max_angle_deg: 115, max_speed_deg_per_s: 206, max_torque_nm: 4.5 },
      },
      {
        suggestedId: "left_wrist_pitch",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["left_elbow_pitch"],
        bindTo: { joint: "left_wrist_pitch" },
        settings: { min_angle_deg: -100, max_angle_deg: 100, max_speed_deg_per_s: 230, max_torque_nm: 2.8 },
      },
      {
        suggestedId: "left_gripper",
        category: "actuator",
        model: "sim.gripper",
        dependsOn: ["left_wrist_pitch"],
        bindTo: { mount: "left_tool0" },
        settings: { min_aperture_m: 0.0, max_aperture_m: 0.068, max_force_n: 22.0 },
      },
      {
        suggestedId: "right_shoulder_yaw",
        category: "actuator",
        model: "sim.servo",
        dependsOn: [],
        bindTo: { joint: "right_shoulder_yaw" },
        settings: { min_angle_deg: -70, max_angle_deg: 70, max_speed_deg_per_s: 183, max_torque_nm: 6.0 },
      },
      {
        suggestedId: "right_shoulder_pitch",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["right_shoulder_yaw"],
        bindTo: { joint: "right_shoulder_pitch" },
        settings: { min_angle_deg: -95, max_angle_deg: 105, max_speed_deg_per_s: 183, max_torque_nm: 6.0 },
      },
      {
        suggestedId: "right_elbow_pitch",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["right_shoulder_pitch"],
        bindTo: { joint: "right_elbow_pitch" },
        settings: { min_angle_deg: -115, max_angle_deg: 115, max_speed_deg_per_s: 206, max_torque_nm: 4.5 },
      },
      {
        suggestedId: "right_wrist_pitch",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["right_elbow_pitch"],
        bindTo: { joint: "right_wrist_pitch" },
        settings: { min_angle_deg: -100, max_angle_deg: 100, max_speed_deg_per_s: 230, max_torque_nm: 2.8 },
      },
      {
        suggestedId: "right_gripper",
        category: "actuator",
        model: "sim.gripper",
        dependsOn: ["right_wrist_pitch"],
        bindTo: { mount: "right_tool0" },
        settings: { min_aperture_m: 0.0, max_aperture_m: 0.068, max_force_n: 22.0 },
      },
      {
        suggestedId: "head_camera",
        category: "vision",
        model: "mock.camera",
        dependsOn: [],
        bindTo: { mount: "head_camera_mount" },
        settings: { width: 1280, height: 720, fps: 30 },
      },
    ],
  },
  {
    id: "tpl-hiyelx-nike-r2",
    name: "HIYELX Nike R2",
    category: "mobile",
    curriculumTrack: "edu_l1",
    visibility: "community",
    publisher: "hiyelx",
    verified: true,
    publishedAt: "2026-12-08",
    version: "1.0.0",
    license: "Apache-2.0",
    designRef: "community/hiyelx/nike-r2@1.0.0",
    summary:
      "2-Wheel Differential-Drive Autonomous Mobile Rover (AMR) with dual BLDC traction drives, 2048 CPR encoders, 360° LiDAR, IMU, and front RGB-D camera.",
    readme:
      "Academy Track 1 mobility platform bound 1:1 to community/hiyelx/nike-r2@1.0.0. Built for wheel odometry, 2D Hybrid A* waypoint navigation, keep-out zone avoidance, and deterministic safe_stop().",
    simDisplayName: "HIYELX Nike R2 · Diff-Drive AMR",
    dofCount: 2,
    recommendedEnvTemplateId: "env-tpl-amr-arena",
    components: [
      {
        suggestedId: "base_imu",
        category: "spatial",
        model: "sim.imu",
        dependsOn: [],
        bindTo: { mount: "imu_mount" },
        settings: { sample_rate_hz: 100.0 },
      },
      {
        suggestedId: "front_range",
        category: "spatial",
        model: "sim.range_sensor",
        dependsOn: ["base_imu"],
        bindTo: { mount: "lidar_mount" },
        settings: { min_range_m: 0.05, max_range_m: 4.0, fov_deg: 90.0 },
      },
      {
        suggestedId: "left_encoder",
        category: "feedback",
        model: "sim.encoder",
        dependsOn: [],
        settings: { ticks_per_rev: 2048 },
      },
      {
        suggestedId: "right_encoder",
        category: "feedback",
        model: "sim.encoder",
        dependsOn: [],
        settings: { ticks_per_rev: 2048 },
      },
      {
        suggestedId: "left_wheel_joint",
        category: "actuator",
        model: "sim.bldc",
        dependsOn: ["left_encoder", "front_range"],
        bindTo: { joint: "left_wheel_joint" },
        settings: { max_rpm: 140, max_torque_nm: 3.5, wheel_radius_m: 0.055 },
      },
      {
        suggestedId: "right_wheel_joint",
        category: "actuator",
        model: "sim.bldc",
        dependsOn: ["right_encoder", "front_range"],
        bindTo: { joint: "right_wheel_joint" },
        settings: { max_rpm: 140, max_torque_nm: 3.5, wheel_radius_m: 0.055 },
      },
      {
        suggestedId: "front_camera",
        category: "vision",
        model: "mock.camera",
        dependsOn: ["base_imu"],
        bindTo: { mount: "front_camera_mount" },
        settings: { width: 640, height: 480, fps: 30 },
      },
    ],
  },
  {
    id: "tpl-hiyelx-apollo-g2",
    name: "HIYELX Apollo G2",
    category: "vision",
    curriculumTrack: "gimbal",
    visibility: "community",
    publisher: "hiyelx",
    verified: true,
    publishedAt: "2026-12-08",
    version: "1.0.0",
    license: "Apache-2.0",
    designRef: "community/hiyelx/apollo-g2@1.0.0",
    summary:
      "2-Axis Stabilized Optical Pan-Tilt Gimbal with forward +X optical boresight, balanced U-yoke, 200 Hz head IMU, and 60 FPS RGB-D camera.",
    readme:
      "Optical tracking platform bound 1:1 to community/hiyelx/apollo-g2@1.0.0. Clean forward +X camera boresight and FOV cone for automated visual target lock-on and PID stabilization labs.",
    simDisplayName: "HIYELX Apollo G2 · Optical Gimbal",
    dofCount: 2,
    recommendedEnvTemplateId: "env-tpl-optical-range",
    components: [
      {
        suggestedId: "pan_yaw",
        category: "actuator",
        model: "sim.servo",
        dependsOn: [],
        bindTo: { joint: "pan_yaw" },
        settings: { min_angle_deg: -170, max_angle_deg: 170, max_speed_deg_per_s: 258, max_torque_nm: 2.0 },
      },
      {
        suggestedId: "tilt_pitch",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["pan_yaw"],
        bindTo: { joint: "tilt_pitch" },
        settings: { min_angle_deg: -45, max_angle_deg: 85, max_speed_deg_per_s: 229, max_torque_nm: 1.6 },
      },
      {
        suggestedId: "head_imu",
        category: "spatial",
        model: "sim.imu",
        dependsOn: ["tilt_pitch"],
        bindTo: { mount: "imu_mount" },
        settings: { sample_rate_hz: 200.0 },
      },
      {
        suggestedId: "optical_camera",
        category: "vision",
        model: "mock.camera",
        dependsOn: ["tilt_pitch"],
        bindTo: { mount: "camera_mount" },
        settings: { width: 1280, height: 720, fps: 60 },
      },
    ],
  },
  {
    id: "tpl-hiyelx-empty-machine",
    name: "Blank Machine · Start Empty",
    category: "lab",
    curriculumTrack: "custom",
    visibility: "local",
    publisher: "local",
    verified: false,
    publishedAt: "2026-12-08",
    version: "1.0.0",
    license: "Apache-2.0",
    designRef: null,
    summary:
      "Clean empty robot.yaml with zero pre-installed components — ideal when importing your own URDF/ZIP or assembling a custom machine.",
    readme:
      "Starts with a blank component list and no design_ref. Open HIYELX Registry to import a custom .urdf / .zip or install individual HAL components.",
    simDisplayName: "HIYELX Robotics · Custom Machine",
    dofCount: 0,
    recommendedEnvTemplateId: "env-tpl-clean-bench",
    components: [],
  },
];

const LEGACY_TEMPLATE_ID_MAP: Readonly<Record<string, string>> = {
  "tpl-hiyelx-arm-6dof": "tpl-hiyelx-discobolus-a6",
  "tpl-hiyelx-so101-arm": "tpl-hiyelx-kouros-s5",
  "tpl-hiyelx-bimanual-starter": "tpl-hiyelx-laocoon-b8",
  "tpl-hiyelx-rover-diff": "tpl-hiyelx-nike-r2",
  "tpl-hiyelx-pan-tilt-gimbal": "tpl-hiyelx-apollo-g2",
};

export function findComponentProfile(model: string): ComponentCatalogProfile | null {
  return HIYELX_COMPONENT_PROFILES.find((profile) => profile.model === model) ?? null;
}

export function findRobotTemplate(id: string): RobotTemplateSpec | null {
  const canonicalId = LEGACY_TEMPLATE_ID_MAP[id] ?? id;
  return HIYELX_ROBOT_TEMPLATES.find((tpl) => tpl.id === canonicalId) ?? null;
}
