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
        "Modular multi-DOF articulated arm resource supporting HIYELX Discobolus A6 (6-DOF), Kouros S5 (5-DOF), and Hera M6 (6-DOF deck arm). Place at world origin (or mobile base deck) and mount grippers or wrist cameras via the Frame Tree.",
      hardwareNotes:
        "Application code runs with 1:1 parity across HIYELX Pulse (50 Hz), HIYELX Forge (500 Hz MuJoCo), and physical robot drivers behind the HAL boundary.",
      pythonExample: `from hiyelx import Machine

async with await Machine.connect(api_key_file="api-key.json") as machine:
    arm = machine.arm("arm-1")
    await arm.move_joints([0, -25, 48, 0, 28, 0], label="ready")
    print("Joint positions:", await arm.joint_positions())`,
      parameters: [
        {
          key: "arm-model",
          type: "string",
          defaultValue: '"discobolus-a6"',
          description: 'Kinematic profile: "discobolus-a6" (6-DOF), "kouros-s5" (5-DOF), or "hera-m6".',
        },
        {
          key: "simulate-time",
          type: "boolean",
          defaultValue: "true",
          description: "Simulate deterministic TOPP-RA trajectory travel duration.",
        },
        {
          key: "speed",
          type: "number",
          defaultValue: "1.5",
          description: "Joint velocity multiplier (0.2 – 3.0×).",
        },
      ],
      examples: [
        {
          title: "HIYELX Discobolus A6 (6-DOF Industrial Arm)",
          description: "850 mm reach, 5 kg payload collaborative reference manipulator.",
          jsonConfig: { "arm-model": "discobolus-a6", "simulate-time": true, speed: 1.5 },
        },
        {
          title: "HIYELX Kouros S5 (5-DOF Benchtop Arm)",
          description: "Compact 460 mm reach desktop arm for rapid prototyping.",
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
        "Closed-loop articulated joint actuator powering HIYELX Discobolus A6, Kouros S5, Laocoon B8 dual arms, and Hera M6 deck manipulator. Supports per-joint zero_offset_rad, direction (+1/-1), and trim_rad calibration in robot.yaml.",
      hardwareNotes:
        "Swap model to motor.dynamixel.xl430 (or a vendor HAL motor driver) on physical hardware without changing Python application code.",
      pythonExample: `from hiyelx import Machine

async with await Machine.connect(api_key_file="api-key.json") as machine:
    await machine.send_raw_command({
        "action": "move_joints",
        "units": "deg",
        "values": {"joint_1": 30.0},
    })
    print("State:", await machine.state())`,
      parameters: [
        { key: "min_angle_deg", type: "number", defaultValue: "-150", description: "Lower software joint limit (deg)." },
        { key: "max_angle_deg", type: "number", defaultValue: "150", description: "Upper software joint limit (deg)." },
        { key: "max_speed_deg_per_s", type: "number", defaultValue: "220", description: "Maximum angular velocity (deg/s)." },
        { key: "max_torque_nm", type: "number", defaultValue: "3.5", description: "Peak torque clamp before PolicyShield guard (N·m)." },
      ],
      examples: [
        {
          title: "HIYELX Discobolus A6 Shoulder",
          description: "High-torque base/shoulder joint (45 N·m peak).",
          jsonConfig: { min_angle_deg: -170, max_angle_deg: 170, max_speed_deg_per_s: 180, max_torque_nm: 45.0 },
        },
        {
          title: "HIYELX Kouros S5 / Laocoon B8 Joint",
          description: "Responsive benchtop/bimanual servo envelope.",
          jsonConfig: { min_angle_deg: -135, max_angle_deg: 135, max_speed_deg_per_s: 210, max_torque_nm: 14.0 },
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
        "Continuous-rotation FOC brushless traction drive powering HIYELX Lagari R2 differential-drive AMRs and HIYELX Hera M6 mobile manipulator wheelbases. Pairs with sim.encoder for deterministic closed-loop odometry.",
      hardwareNotes:
        "Maps 1:1 to CAN/FOC ESC drivers on physical mobile bases. Enforce safe_stop() deceleration through PolicyShield.",
      pythonExample: `from hiyelx import Machine

async with await Machine.connect(api_key_file="api-key.json") as machine:
    base = machine.base("mobile-base")
    await base.set_velocity(linear_mps=0.35, angular_rad_s=0.0, duration_s=1.0)
    await base.stop()`,
      parameters: [
        { key: "max_rpm", type: "number", defaultValue: "140", description: "Maximum continuous wheel speed (RPM)." },
        { key: "max_torque_nm", type: "number", defaultValue: "3.5", description: "Continuous torque rating (N·m)." },
        { key: "wheel_radius_m", type: "number", defaultValue: "0.055", description: "Tire radius in meters for linear odometry." },
      ],
      examples: [
        {
          title: "HIYELX Lagari R2 Traction Wheel",
          description: "Compact differential-drive AMR wheel (55 mm radius, 140 RPM).",
          jsonConfig: { max_rpm: 140, max_torque_nm: 3.5, wheel_radius_m: 0.055 },
        },
        {
          title: "HIYELX Hera M6 Heavy Mobile Base Wheel",
          description: "High-torque traction wheel for mobile manipulator chassis (85 mm radius).",
          jsonConfig: { max_rpm: 120, max_torque_nm: 12.0, wheel_radius_m: 0.085 },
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
        "ISO-9409 parallel jaw end-effector supporting open/grab commands, deterministic payload attachment, and 500 Hz MuJoCo condim=4 friction grasps on Discobolus A6, Kouros S5, Laocoon B8, and Hera M6.",
      hardwareNotes:
        "Mount onto an arm flange via Frame parent (e.g., parent: arm-1, z: 196 mm) or URDF tool0 mount.",
      pythonExample: `from hiyelx import Machine

async with await Machine.connect(api_key_file="api-key.json") as machine:
    gripper = machine.gripper("gripper-1")
    await gripper.open()
    await gripper.close()
    await gripper.set_aperture(0.04)`,
      parameters: [
        { key: "grab_delay_ms", type: "number", defaultValue: "250", description: "Simulated actuation settle delay (ms)." },
        { key: "min_aperture_m", type: "number", defaultValue: "0.0", description: "Closed jaw spacing (m)." },
        { key: "max_aperture_m", type: "number", defaultValue: "0.08", description: "Maximum jaw opening stroke (m)." },
        { key: "max_force_n", type: "number", defaultValue: "30.0", description: "Maximum gripping force cap (N)." },
      ],
      examples: [
        {
          title: "HIYELX Discobolus A6 / Hera M6 Industrial Jaw",
          description: "85 mm stroke, 40 N gripping force for industrial pick-and-place.",
          jsonConfig: { grab_delay_ms: 220, min_aperture_m: 0.0, max_aperture_m: 0.085, max_force_n: 40.0 },
        },
        {
          title: "HIYELX Kouros S5 Benchtop Jaw",
          description: "Lightweight 60 mm jaw bounds for desktop assembly.",
          jsonConfig: { grab_delay_ms: 250, min_aperture_m: 0.0, max_aperture_m: 0.06, max_force_n: 18.0 },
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
        "Reference physical smart-servo driver shipping inside HIYELX (Protocol 2.0 TTL). Preserves exact API parity with sim.servo and supports per-joint zero_offset_rad, direction, and trim_rad calibration.",
      hardwareNotes:
        "Requires U2D2 / USB-RS485 adapter on physical benches. Always verify bus voltage and free travel with `uv run hiyelx hardware preflight` before energizing.",
      pythonExample: `from hiyelx import Machine

async with await Machine.connect("robot.yaml") as machine:
    print("Resources:", await machine.resources())
    await machine.send_raw_command({"action": "move_joints", "values": {"joint_1": 15.0}})
    await machine.safe_stop()`,
      parameters: [
        { key: "port", type: "string", defaultValue: '"/dev/ttyUSB0"', description: "Serial port path (Linux /dev/ttyUSB0 or macOS /dev/cu.usbserial-*)." },
        { key: "baud_rate", type: "number", defaultValue: "57600", description: "Protocol 2.0 serial baud rate (57600 or 1000000)." },
        { key: "motor_id", type: "number", defaultValue: "1", description: "DYNAMIXEL bus ID (1–252)." },
        { key: "timeout_s", type: "number", defaultValue: "0.25", description: "Per-packet serial timeout (s)." },
      ],
      examples: [
        {
          title: "Bench Joint #1 (Linux USB-TTL)",
          description: "Standard 57,600 baud single-servo verification setup.",
          jsonConfig: { port: "/dev/ttyUSB0", baud_rate: 57600, motor_id: 1, timeout_s: 0.25 },
        },
        {
          title: "High-Speed Multi-Joint Bus (1 Mbps)",
          description: "Low-latency 1,000,000 baud chain for 5-DOF Kouros physical builds.",
          jsonConfig: { port: "/dev/ttyUSB0", baud_rate: 1000000, motor_id: 1, timeout_s: 0.15 },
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
        "6-axis MEMS inertial unit streaming orientation quaternion, angular velocity, and linear acceleration for HIYELX Lagari R2 chassis tilt protection, Discobolus A6 wrist vibration monitoring, and Hera M6 mobile stabilization.",
      hardwareNotes:
        "Bind via Frame parent (e.g., parent: joint_6) or URDF bind_to: { mount: imu_mount } in robot.yaml.",
      pythonExample: `from hiyelx import Machine

async with await Machine.connect(api_key_file="api-key.json") as machine:
    imu = machine.imu("wrist_imu")
    reading = await imu.read()
    print("Orientation / Accel:", reading)`,
      parameters: [
        { key: "sample_rate_hz", type: "number", defaultValue: "100.0", description: "Telemetry sampling rate (Hz)." },
      ],
      examples: [
        {
          title: "Discobolus A6 / Hera M6 Wrist IMU",
          description: "100 Hz inertial feedback mounted on the tool flange.",
          jsonConfig: { sample_rate_hz: 100.0 },
        },
        {
          title: "Lagari R2 Chassis Tilt Guard",
          description: "200 Hz high-rate chassis stability stream for AMR navigation.",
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
        "Optical LiDAR / rangefinder scanner measuring real-time obstacle clearance for HIYELX Lagari R2 AMRs, Hera M6 mobile bases, and fixed workcell safety perimeters. Integrates with Automation Triggers for automatic safe_stop().",
      hardwareNotes:
        "Bind to lidar_mount or front_bumper frame. In HIYELX Forge, raycasts evaluate directly against Working Environment obstacles.",
      pythonExample: `from hiyelx import Machine

async with await Machine.connect(api_key_file="api-key.json") as machine:
    state = await machine.state()
    print("World objects:", [obj.id for obj in state.world_objects])
    await machine.safe_stop(reason="perimeter check")`,
      parameters: [
        { key: "min_range_m", type: "number", defaultValue: "0.05", description: "Minimum measurable distance (m)." },
        { key: "max_range_m", type: "number", defaultValue: "4.0", description: "Maximum detection range (m)." },
        { key: "fov_deg", type: "number", defaultValue: "60.0", description: "Horizontal field of view (deg)." },
      ],
      examples: [
        {
          title: "HIYELX Lagari R2 Forward LiDAR",
          description: "4 m forward obstacle guard (90° FOV) for warehouse AMR navigation.",
          jsonConfig: { min_range_m: 0.05, max_range_m: 4.0, fov_deg: 90.0 },
        },
        {
          title: "HIYELX Hera M6 Wide-Area Perimeter Scanner",
          description: "6 m wide-field obstacle detection for mobile manipulator docking.",
          jsonConfig: { min_range_m: 0.08, max_range_m: 6.0, fov_deg: 120.0 },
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
      overview:
        "Optical quadrature rotary encoder delivering deterministic tick counts and angular position for HIYELX Lagari R2 and Hera M6 wheel odometry, or auxiliary conveyor shafts.",
      hardwareNotes:
        "Link upstream of traction motors via Connections & Links so encoder ticks initialize before velocity control.",
      pythonExample: `from hiyelx import Machine

async with await Machine.connect(api_key_file="api-key.json") as machine:
    pose = await machine.base("mobile-base").pose()
    print(f"Odometry x={pose.x:.3f} m, y={pose.y:.3f} m, theta={pose.theta:.2f} rad")`,
      parameters: [
        { key: "ticks_per_rev", type: "number", defaultValue: "2048", description: "Quadrature counts per full revolution (CPR)." },
      ],
      examples: [
        {
          title: "HIYELX Lagari R2 Wheel Encoder",
          description: "2048 CPR quadrature wheel odometry sensor.",
          jsonConfig: { ticks_per_rev: 2048 },
        },
        {
          title: "HIYELX Hera M6 High-Precision Shaft Encoder",
          description: "4096 CPR high-resolution wheel odometry for precision docking.",
          jsonConfig: { ticks_per_rev: 4096 },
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
        "Vendor-neutral RGB-D perception stream bound to wrist, overhead, or chassis camera mounts across Discobolus A6, Kouros S5, Laocoon B8, Lagari R2, and Hera M6. Exports aligned RGB + Depth frames for vision QA and LeRobot v2.1 episodes.",
      hardwareNotes:
        "Runs deterministically in local Studio simulation; swap seamlessly to USB/V4L2 or depth-camera HAL drivers on Edge Hardware.",
      pythonExample: `from hiyelx import Machine

async with await Machine.connect(api_key_file="api-key.json") as machine:
    cam = machine.camera("wrist_camera")
    frame = await cam.capture()
    print(f"Captured {frame.width}x{frame.height} RGB-D frame")`,
      parameters: [
        { key: "width", type: "number", defaultValue: "640", description: "Frame width (px)." },
        { key: "height", type: "number", defaultValue: "480", description: "Frame height (px)." },
        { key: "fps", type: "number", defaultValue: "30", description: "Target stream capture rate (FPS)." },
      ],
      examples: [
        {
          title: "Discobolus A6 / Hera M6 HD Wrist Camera",
          description: "1280×720 @ 30 FPS mounted on wrist_camera_mount.",
          jsonConfig: { width: 1280, height: 720, fps: 30 },
        },
        {
          title: "Laocoon B8 / Lagari R2 Fast Perception Stream",
          description: "640×480 @ 60 FPS low-latency tracking feed.",
          jsonConfig: { width: 640, height: 480, fps: 60 },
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
      overview:
        "Minimal zero-dependency Motor HAL stub intended for headless pytest CI pipelines, lifecycle testing, and driver protocol prototyping.",
      hardwareNotes:
        "Developer diagnostic stub — use sim.servo (arm joints) or sim.bldc (traction wheels) for 3D physics-twin machines.",
      pythonExample: `from hiyelx import Machine

async with await Machine.connect("robot.yaml") as machine:
    print(await machine.resources())
    await machine.safe_stop()`,
      parameters: [
        { key: "max_velocity_rad_s", type: "number", defaultValue: "6.0", description: "Velocity clamp (rad/s)." },
      ],
      examples: [
        {
          title: "CI Smoke Test Motor",
          description: "Basic mock actuator for runtime lifecycle & safe_stop tests.",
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
    publishedAt: "2026-12-17",
    version: "1.0.0",
    license: "Apache-2.0",
    designRef: "community/hiyelx/discobolus-a6@1.0.0",
    summary:
      "UR5e-class 6-DOF industrial collaborative arm (850 mm reach, 5.0 kg payload, ±0.03 mm repeatability) with ISO-9409 tool0 flange, wrist RGB-D, and 6-axis F/T.",
    readme:
      "Industrial collaborative reference arm bound 1:1 to community/hiyelx/discobolus-a6@1.0.0. Built for full 6-DOF SE(3) TOPP-RA trajectories, PolicyShield safety enforcement, HIYELX Cortex tasks, and 500 Hz Forge CI.",
    simDisplayName: "HIYELX Discobolus A6 · 6-DOF Industrial Arm",
    dofCount: 6,
    recommendedEnvTemplateId: "env-tpl-industrial-sort",
    mechanicalSpecs: {
      platformClass: "6-DOF Industrial Collaborative Arm",
      reachMm: 850,
      payloadKg: 5.0,
      repeatabilityMm: 0.03,
      massKg: 14.6,
      actuatorClass: "Harmonic FOC Servo (45 Nm base)",
      sensorSuite: ["Wrist RGB-D Camera", "6-Axis F/T & IMU", "Joint Encoders"],
      flangeOrDeck: "ISO-9409-1-50-4-M6 (tool0)",
    },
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
    publishedAt: "2026-12-17",
    version: "1.0.0",
    license: "Apache-2.0",
    designRef: "community/hiyelx/kouros-s5@1.0.0",
    summary:
      "5-DOF + parallel jaw desktop Physical-AI manipulator (450 mm reach, 0.8 kg payload, SO-101 / LeRobot v2.1 compatible) with 1 Mbps serial bus actuators and wrist RGB-D.",
    readme:
      "Desktop Physical-AI arm bound 1:1 to community/hiyelx/kouros-s5@1.0.0. Zero-offset flush link geometry engineered for Guided Calibration, teleoperation HIL, and LeRobot v2.1 episode capture.",
    simDisplayName: "HIYELX Kouros S5 · 5-DOF Physical-AI Arm",
    dofCount: 5,
    recommendedEnvTemplateId: "env-tpl-desktop-kitting",
    mechanicalSpecs: {
      platformClass: "5-DOF Desktop Physical-AI Arm",
      reachMm: 450,
      payloadKg: 0.8,
      repeatabilityMm: 0.4,
      massKg: 1.9,
      actuatorClass: "Serial Bus Smart Servos (1 Mbps)",
      sensorSuite: ["Wrist RGB-D Camera", "12-bit Magnetic Encoders"],
      flangeOrDeck: "Parallel Jaw Gripper (60 mm stroke)",
    },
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
    publishedAt: "2026-12-17",
    version: "1.0.0",
    license: "Apache-2.0",
    designRef: "community/hiyelx/laocoon-b8@1.0.0",
    summary:
      "ALOHA-class 2×4-DOF synchronized bimanual Physical-AI workstation on anodized gantry torso with dual grippers, stereo head visor, dual wrist cameras, and cross-arm PolicyShield.",
    readme:
      "Bimanual workstation bound 1:1 to community/hiyelx/laocoon-b8@1.0.0. Symmetric flush torso shoulders, Left/Right kinematic groups, synchronized handover, and real-time cross-arm self-collision protection.",
    simDisplayName: "HIYELX Laocoon B8 · Bimanual Workstation",
    dofCount: 8,
    recommendedEnvTemplateId: "env-tpl-bimanual-workbench",
    mechanicalSpecs: {
      platformClass: "Bimanual Physical-AI Workstation",
      reachMm: 520,
      payloadKg: 1.5,
      repeatabilityMm: 0.2,
      massKg: 11.2,
      actuatorClass: "Dual 4-DOF Synchronized Servos (500 Hz)",
      sensorSuite: ["Overhead Stereo RGB-D", "Dual Wrist Cameras"],
      flangeOrDeck: "Dual Parallel Grippers (68 mm stroke)",
    },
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
    id: "tpl-hiyelx-lagari-r2",
    name: "HIYELX Lagari R2",
    category: "mobile",
    curriculumTrack: "edu_l1",
    visibility: "community",
    publisher: "hiyelx",
    verified: true,
    publishedAt: "2026-12-17",
    version: "1.0.0",
    license: "Apache-2.0",
    designRef: "community/hiyelx/lagari-r2@1.0.0",
    summary:
      "Industrial Clearpath-class differential-drive AMR (1.5 m/s, 40 kg deck payload) with dual BLDC hub drives, 4096 CPR encoders, 360° LiDAR mast, front stereo RGB-D, and 9-DOF IMU.",
    readme:
      "Autonomous Mobile Robot bound 1:1 to community/hiyelx/lagari-r2@1.0.0. Engineered for wheel odometry, 2D Hybrid A* waypoint navigation, keep-out zone safety envelopes, and deterministic safe_stop().",
    simDisplayName: "HIYELX Lagari R2 · Autonomous Mobile Robot",
    dofCount: 2,
    recommendedEnvTemplateId: "env-tpl-amr-arena",
    mechanicalSpecs: {
      platformClass: "Autonomous Mobile Robot (AMR)",
      payloadKg: 40.0,
      maxSpeedMps: 1.5,
      massKg: 19.4,
      actuatorClass: "Dual BLDC Hub Traction (12 Nm)",
      sensorSuite: ["360° LiDAR Mast", "Front Stereo RGB-D", "9-DOF IMU", "4096 CPR Encoders"],
      flangeOrDeck: "Anodized Payload Utility Deck (440×320 mm)",
    },
    components: [
      {
        suggestedId: "base_imu",
        category: "spatial",
        model: "sim.imu",
        dependsOn: [],
        bindTo: { mount: "imu_mount" },
        settings: { sample_rate_hz: 200.0 },
      },
      {
        suggestedId: "front_range",
        category: "spatial",
        model: "sim.range_sensor",
        dependsOn: ["base_imu"],
        bindTo: { mount: "lidar_mount" },
        settings: { min_range_m: 0.08, max_range_m: 12.0, fov_deg: 360.0 },
      },
      {
        suggestedId: "left_encoder",
        category: "feedback",
        model: "sim.encoder",
        dependsOn: [],
        settings: { ticks_per_rev: 4096 },
      },
      {
        suggestedId: "right_encoder",
        category: "feedback",
        model: "sim.encoder",
        dependsOn: [],
        settings: { ticks_per_rev: 4096 },
      },
      {
        suggestedId: "left_wheel_joint",
        category: "actuator",
        model: "sim.bldc",
        dependsOn: ["left_encoder", "front_range"],
        bindTo: { joint: "left_wheel_joint" },
        settings: { max_rpm: 172, max_torque_nm: 12.0, wheel_radius_m: 0.085 },
      },
      {
        suggestedId: "right_wheel_joint",
        category: "actuator",
        model: "sim.bldc",
        dependsOn: ["right_encoder", "front_range"],
        bindTo: { joint: "right_wheel_joint" },
        settings: { max_rpm: 172, max_torque_nm: 12.0, wheel_radius_m: 0.085 },
      },
      {
        suggestedId: "front_camera",
        category: "vision",
        model: "mock.camera",
        dependsOn: ["base_imu"],
        bindTo: { mount: "front_camera_mount" },
        settings: { width: 1280, height: 720, fps: 30 },
      },
    ],
  },
  {
    id: "tpl-hiyelx-hera-m6",
    name: "HIYELX Hera M6",
    category: "manipulator",
    curriculumTrack: "professional",
    visibility: "community",
    publisher: "hiyelx",
    verified: true,
    publishedAt: "2026-12-17",
    version: "1.0.0",
    license: "Apache-2.0",
    designRef: "community/hiyelx/hera-m6@1.0.0",
    summary:
      "Autonomous mobile manipulator combining an industrial diff-drive AMR chassis (1.2 m/s) with a deck-mounted 6-DOF spherical-wrist arm (750 mm reach, 3.5 kg payload), gripper, LiDAR, and wrist RGB-D.",
    readme:
      "Mobile manipulator bound 1:1 to community/hiyelx/hera-m6@1.0.0. Unifies 2-wheel AMR mobility with a full 6-DOF industrial manipulator for multi-station pick-transport-place, mobile inspection, and Forge 500 Hz CI.",
    simDisplayName: "HIYELX Hera M6 · Mobile Manipulator",
    dofCount: 8,
    recommendedEnvTemplateId: "env-tpl-mobile-tending",
    mechanicalSpecs: {
      platformClass: "Mobile Manipulator (AMR + 6-DOF Arm)",
      reachMm: 750,
      payloadKg: 3.5,
      repeatabilityMm: 0.05,
      maxSpeedMps: 1.2,
      massKg: 44.5,
      actuatorClass: "Dual BLDC Base (18 Nm) + 6-DOF Harmonic Arm",
      sensorSuite: ["360° Safety LiDAR", "Wrist RGB-D Camera", "Nav RGB-D", "9-DOF Base IMU"],
      flangeOrDeck: "ISO-9409 tool0 + AMR Deck (580×420 mm)",
    },
    components: [
      {
        suggestedId: "left_wheel_joint",
        category: "actuator",
        model: "sim.bldc",
        dependsOn: [],
        bindTo: { joint: "left_wheel_joint" },
        settings: { max_rpm: 120, max_torque_nm: 18.0, wheel_radius_m: 0.095 },
      },
      {
        suggestedId: "right_wheel_joint",
        category: "actuator",
        model: "sim.bldc",
        dependsOn: [],
        bindTo: { joint: "right_wheel_joint" },
        settings: { max_rpm: 120, max_torque_nm: 18.0, wheel_radius_m: 0.095 },
      },
      {
        suggestedId: "arm_joint_1",
        category: "actuator",
        model: "sim.servo",
        dependsOn: [],
        bindTo: { joint: "arm_joint_1" },
        settings: { min_angle_deg: -170, max_angle_deg: 170, max_speed_deg_per_s: 180, max_torque_nm: 45.0 },
      },
      {
        suggestedId: "arm_joint_2",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["arm_joint_1"],
        bindTo: { joint: "arm_joint_2" },
        settings: { min_angle_deg: -110, max_angle_deg: 110, max_speed_deg_per_s: 160, max_torque_nm: 42.0 },
      },
      {
        suggestedId: "arm_joint_3",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["arm_joint_2"],
        bindTo: { joint: "arm_joint_3" },
        settings: { min_angle_deg: -135, max_angle_deg: 135, max_speed_deg_per_s: 180, max_torque_nm: 28.0 },
      },
      {
        suggestedId: "arm_joint_4",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["arm_joint_3"],
        bindTo: { joint: "arm_joint_4" },
        settings: { min_angle_deg: -180, max_angle_deg: 180, max_speed_deg_per_s: 218, max_torque_nm: 16.0 },
      },
      {
        suggestedId: "arm_joint_5",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["arm_joint_4"],
        bindTo: { joint: "arm_joint_5" },
        settings: { min_angle_deg: -125, max_angle_deg: 125, max_speed_deg_per_s: 229, max_torque_nm: 12.0 },
      },
      {
        suggestedId: "arm_joint_6",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["arm_joint_5"],
        bindTo: { joint: "arm_joint_6" },
        settings: { min_angle_deg: -180, max_angle_deg: 180, max_speed_deg_per_s: 286, max_torque_nm: 8.0 },
      },
      {
        suggestedId: "tool_gripper",
        category: "actuator",
        model: "sim.gripper",
        dependsOn: ["arm_joint_6"],
        bindTo: { mount: "tool0" },
        settings: { min_aperture_m: 0.0, max_aperture_m: 0.085, max_force_n: 40.0 },
      },
      {
        suggestedId: "wrist_camera",
        category: "vision",
        model: "mock.camera",
        dependsOn: ["arm_joint_5"],
        bindTo: { mount: "wrist_camera_mount" },
        settings: { width: 1280, height: 720, fps: 30 },
      },
      {
        suggestedId: "lidar_sensor",
        category: "spatial",
        model: "sim.range_sensor",
        dependsOn: [],
        bindTo: { mount: "lidar_mount" },
        settings: { min_range_m: 0.08, max_range_m: 12.0, fov_deg: 360.0 },
      },
      {
        suggestedId: "base_imu",
        category: "spatial",
        model: "sim.imu",
        dependsOn: [],
        bindTo: { mount: "imu_mount" },
        settings: { sample_rate_hz: 200.0 },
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
    publishedAt: "2026-12-17",
    version: "1.0.0",
    license: "Apache-2.0",
    designRef: null,
    summary:
      "Clean empty robot.yaml with zero pre-installed components — ideal when importing your own URDF/ZIP or assembling a custom machine.",
    readme:
      "Starts with a blank component list and no design_ref. Import a custom .urdf / .zip or bind one of the 5 flagship HIYELX robot platforms.",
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
  "tpl-hiyelx-rover-diff": "tpl-hiyelx-lagari-r2",
  "tpl-hiyelx-nike-r2": "tpl-hiyelx-lagari-r2",
  "tpl-hiyelx-mobile-manipulator": "tpl-hiyelx-hera-m6",
};

export function findComponentProfile(model: string): ComponentCatalogProfile | null {
  return HIYELX_COMPONENT_PROFILES.find((profile) => profile.model === model) ?? null;
}

export function findRobotTemplate(id: string): RobotTemplateSpec | null {
  const canonicalId = LEGACY_TEMPLATE_ID_MAP[id] ?? id;
  return HIYELX_ROBOT_TEMPLATES.find((tpl) => tpl.id === canonicalId) ?? null;
}
