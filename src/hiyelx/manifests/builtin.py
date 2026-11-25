"""Built-in canonical manifest catalog for HIYELX Runtime components and drivers."""

from __future__ import annotations

from hiyelx.core.capabilities import ComponentCapability
from hiyelx.core.types import ComponentCategory
from hiyelx.manifests.models import (
    ComponentManifest,
    InterfaceDirection,
    ManifestConfigurationSpec,
    ManifestInterface,
    ManifestRuntimeRequirement,
    ManifestType,
)


def builtin_manifests() -> tuple[ComponentManifest, ...]:
    """Return the immutable sorted catalog of built-in HIYELX manifests."""
    catalog = (
        ComponentManifest(
            manifest_version="1.0",
            id="hiyelx.camera.mock",
            model="mock.camera",
            name="Mock RGB Camera",
            version="0.2.0a1",
            type=ManifestType.COMPONENT,
            category=ComponentCategory.VISION,
            description="Hardware-free deterministic mock RGB camera component.",
            runtime=ManifestRuntimeRequirement(min_version="0.2.0a1"),
            capabilities=(
                ComponentCapability.CAN_STREAM_FRAMES,
                ComponentCapability.HAS_RGB_FRAME,
            ),
            interfaces=(
                ManifestInterface(
                    name="frame",
                    type="camera.frame",
                    direction=InterfaceDirection.OUTPUT,
                ),
            ),
            configuration=ManifestConfigurationSpec(
                schema="settings.schema.json",
                defaults={"width": 640, "height": 480, "fps": 30},
            ),
        ),
        ComponentManifest(
            manifest_version="1.0",
            id="hiyelx.encoder.mock",
            model="mock.encoder",
            name="Mock Wheel Encoder",
            version="0.2.0a1",
            type=ManifestType.COMPONENT,
            category=ComponentCategory.FEEDBACK,
            description="Hardware-free deterministic quadrature encoder feedback component.",
            runtime=ManifestRuntimeRequirement(min_version="0.2.0a1"),
            capabilities=(
                ComponentCapability.HAS_ENCODER_TICKS,
                ComponentCapability.HAS_ANGULAR_POSITION,
                ComponentCapability.HAS_ANGULAR_VELOCITY,
            ),
            interfaces=(
                ManifestInterface(
                    name="state",
                    type="encoder.state",
                    direction=InterfaceDirection.OUTPUT,
                ),
            ),
            configuration=ManifestConfigurationSpec(
                schema="settings.schema.json",
                defaults={"resolution": 4096},
            ),
        ),
        ComponentManifest(
            manifest_version="1.0",
            id="hiyelx.imu.mock",
            model="mock.imu",
            name="Mock 9-DOF IMU",
            version="0.2.0a1",
            type=ManifestType.COMPONENT,
            category=ComponentCategory.SPATIAL,
            description="Hardware-free deterministic inertial measurement component.",
            runtime=ManifestRuntimeRequirement(min_version="0.2.0a1"),
            capabilities=(
                ComponentCapability.HAS_ORIENTATION_QUATERNION,
                ComponentCapability.HAS_ANGULAR_VELOCITY_3D,
                ComponentCapability.HAS_LINEAR_ACCELERATION_3D,
            ),
            interfaces=(
                ManifestInterface(
                    name="imu",
                    type="imu.measurement",
                    direction=InterfaceDirection.OUTPUT,
                ),
            ),
            configuration=ManifestConfigurationSpec(
                schema="settings.schema.json",
                defaults={"sample_rate_hz": 100.0},
            ),
        ),
        ComponentManifest(
            manifest_version="1.0",
            id="hiyelx.motor.dynamixel.xl430",
            model="motor.dynamixel.xl430",
            name="DYNAMIXEL XL430-W250-T Motor Driver",
            version="0.2.0a1",
            type=ManifestType.DRIVER,
            category=ComponentCategory.ACTUATOR,
            description=(
                "Reference Protocol 2.0 serial motor driver (opt-in physical bench track; "
                "software readiness only, not physical acceptance)."
            ),
            runtime=ManifestRuntimeRequirement(min_version="0.1.0"),
            capabilities=(
                ComponentCapability.CAN_SET_VELOCITY,
                ComponentCapability.HAS_ANGULAR_POSITION,
                ComponentCapability.HAS_ANGULAR_VELOCITY,
            ),
            interfaces=(
                ManifestInterface(
                    name="command",
                    type="motor.command",
                    direction=InterfaceDirection.INPUT,
                ),
                ManifestInterface(
                    name="state",
                    type="motor.state",
                    direction=InterfaceDirection.OUTPUT,
                ),
            ),
            configuration=ManifestConfigurationSpec(
                schema="settings.schema.json",
                defaults={"port": "/dev/ttyUSB0", "baudrate": 57600, "motor_id": 1},
            ),
            scaffold_command=(
                "hiyelx scaffold motor-driver ./acme-driver "
                "--package-name acme_motor_driver "
                "--model-name motor.acme.reference"
            ),
        ),
        ComponentManifest(
            manifest_version="1.0",
            id="hiyelx.motor.mock",
            model="mock.motor",
            name="Mock Drive Motor",
            version="0.2.0a1",
            type=ManifestType.COMPONENT,
            category=ComponentCategory.ACTUATOR,
            description="Hardware-free canonical mock actuator component for RobotConfig v2.",
            runtime=ManifestRuntimeRequirement(min_version="0.2.0a1"),
            capabilities=(
                ComponentCapability.CAN_SET_VELOCITY,
                ComponentCapability.HAS_ANGULAR_POSITION,
                ComponentCapability.HAS_ANGULAR_VELOCITY,
            ),
            interfaces=(
                ManifestInterface(
                    name="command",
                    type="motor.command",
                    direction=InterfaceDirection.INPUT,
                ),
                ManifestInterface(
                    name="state",
                    type="motor.state",
                    direction=InterfaceDirection.OUTPUT,
                ),
            ),
            configuration=ManifestConfigurationSpec(
                schema="settings.schema.json",
                defaults={"max_rpm": 300.0},
            ),
        ),
        ComponentManifest(
            manifest_version="1.0",
            id="hiyelx.motor.simulated",
            model="motor.simulated",
            name="Deterministic Simulated Motor",
            version="0.2.0a1",
            type=ManifestType.DRIVER,
            category=ComponentCategory.ACTUATOR,
            description="Explicit-time deterministic simulated motor driver.",
            runtime=ManifestRuntimeRequirement(min_version="0.1.0"),
            capabilities=(
                ComponentCapability.CAN_SET_VELOCITY,
                ComponentCapability.HAS_ANGULAR_POSITION,
                ComponentCapability.HAS_ANGULAR_VELOCITY,
            ),
            interfaces=(
                ManifestInterface(
                    name="command",
                    type="motor.command",
                    direction=InterfaceDirection.INPUT,
                ),
                ManifestInterface(
                    name="state",
                    type="motor.state",
                    direction=InterfaceDirection.OUTPUT,
                ),
            ),
            configuration=ManifestConfigurationSpec(
                schema="settings.schema.json",
                defaults={},
            ),
            scaffold_command=(
                "hiyelx scaffold motor-driver ./acme-driver "
                "--package-name acme_motor_driver "
                "--model-name motor.acme.reference"
            ),
        ),
        ComponentManifest(
            manifest_version="1.0",
            id="hiyelx.sim.bldc",
            model="sim.bldc",
            name="SimBLDC Brushless Actuator",
            version="0.2.0a1",
            type=ManifestType.COMPONENT,
            category=ComponentCategory.ACTUATOR,
            description=(
                "Hardware-free simulated brushless DC actuator with RPM and torque limits."
            ),
            runtime=ManifestRuntimeRequirement(min_version="0.2.0a1"),
            capabilities=(
                ComponentCapability.CAN_SET_VELOCITY,
                ComponentCapability.CAN_SET_TORQUE,
                ComponentCapability.HAS_ANGULAR_POSITION,
                ComponentCapability.HAS_ANGULAR_VELOCITY,
            ),
            interfaces=(
                ManifestInterface(
                    name="command",
                    type="motor.command",
                    direction=InterfaceDirection.INPUT,
                ),
                ManifestInterface(
                    name="state",
                    type="motor.state",
                    direction=InterfaceDirection.OUTPUT,
                ),
            ),
            configuration=ManifestConfigurationSpec(
                schema="settings.schema.json",
                defaults={"max_rpm": 1200.0, "max_torque_nm": 5.0},
            ),
        ),
        ComponentManifest(
            manifest_version="1.0",
            id="hiyelx.sim.encoder",
            model="sim.encoder",
            name="SimEncoder Rotary Feedback",
            version="0.2.0a1",
            type=ManifestType.COMPONENT,
            category=ComponentCategory.FEEDBACK,
            description="Hardware-free deterministic simulated rotary encoder preset.",
            runtime=ManifestRuntimeRequirement(min_version="0.2.0a1"),
            capabilities=(
                ComponentCapability.HAS_ENCODER_TICKS,
                ComponentCapability.HAS_ANGULAR_POSITION,
                ComponentCapability.HAS_ANGULAR_VELOCITY,
            ),
            interfaces=(
                ManifestInterface(
                    name="state",
                    type="encoder.state",
                    direction=InterfaceDirection.OUTPUT,
                ),
            ),
            configuration=ManifestConfigurationSpec(
                schema="settings.schema.json",
                defaults={"resolution_cpr": 4096},
            ),
        ),
        ComponentManifest(
            manifest_version="1.0",
            id="hiyelx.sim.gripper",
            model="sim.gripper",
            name="SimGripper Parallel End-Effector",
            version="0.2.0a1",
            type=ManifestType.COMPONENT,
            category=ComponentCategory.ACTUATOR,
            description=(
                "Hardware-free simulated parallel gripper with aperture and force limits."
            ),
            runtime=ManifestRuntimeRequirement(min_version="0.2.0a1"),
            capabilities=(
                ComponentCapability.CAN_SET_APERTURE,
                ComponentCapability.CAN_SET_TORQUE,
            ),
            interfaces=(
                ManifestInterface(
                    name="command",
                    type="gripper.command",
                    direction=InterfaceDirection.INPUT,
                ),
                ManifestInterface(
                    name="state",
                    type="gripper.state",
                    direction=InterfaceDirection.OUTPUT,
                ),
            ),
            configuration=ManifestConfigurationSpec(
                schema="settings.schema.json",
                defaults={
                    "min_aperture_m": 0.0,
                    "max_aperture_m": 0.08,
                    "max_force_n": 40.0,
                },
            ),
        ),
        ComponentManifest(
            manifest_version="1.0",
            id="hiyelx.sim.imu",
            model="sim.imu",
            name="SimIMU 9-DOF Sensor",
            version="0.2.0a1",
            type=ManifestType.COMPONENT,
            category=ComponentCategory.SPATIAL,
            description="Hardware-free deterministic simulated 9-DOF IMU preset.",
            runtime=ManifestRuntimeRequirement(min_version="0.2.0a1"),
            capabilities=(
                ComponentCapability.HAS_ORIENTATION_QUATERNION,
                ComponentCapability.HAS_ANGULAR_VELOCITY_3D,
                ComponentCapability.HAS_LINEAR_ACCELERATION_3D,
            ),
            interfaces=(
                ManifestInterface(
                    name="imu",
                    type="imu.measurement",
                    direction=InterfaceDirection.OUTPUT,
                ),
            ),
            configuration=ManifestConfigurationSpec(
                schema="settings.schema.json",
                defaults={"sample_rate_hz": 100.0},
            ),
        ),
        ComponentManifest(
            manifest_version="1.0",
            id="hiyelx.sim.range_sensor",
            model="sim.range_sensor",
            name="SimRangeSensor Distance Probe",
            version="0.2.0a1",
            type=ManifestType.COMPONENT,
            category=ComponentCategory.SPATIAL,
            description="Hardware-free deterministic simulated 1D range sensor preset.",
            runtime=ManifestRuntimeRequirement(min_version="0.2.0a1"),
            capabilities=(ComponentCapability.HAS_RANGE_METERS,),
            interfaces=(
                ManifestInterface(
                    name="range",
                    type="range.measurement",
                    direction=InterfaceDirection.OUTPUT,
                ),
            ),
            configuration=ManifestConfigurationSpec(
                schema="settings.schema.json",
                defaults={"min_range_m": 0.02, "max_range_m": 4.0, "fov_deg": 15.0},
            ),
        ),
        ComponentManifest(
            manifest_version="1.0",
            id="hiyelx.sim.servo",
            model="sim.servo",
            name="SimServo Joint Actuator (MG995 / XL430)",
            version="0.2.0a1",
            type=ManifestType.COMPONENT,
            category=ComponentCategory.ACTUATOR,
            description=(
                "Hardware-free simulated servo actuator with MG995, XL430, and GENERIC "
                "joint-angle, speed, and torque limit profiles."
            ),
            runtime=ManifestRuntimeRequirement(min_version="0.2.0a1"),
            capabilities=(
                ComponentCapability.CAN_SET_POSITION,
                ComponentCapability.CAN_SET_VELOCITY,
                ComponentCapability.HAS_ANGULAR_POSITION,
                ComponentCapability.HAS_ANGULAR_VELOCITY,
            ),
            interfaces=(
                ManifestInterface(
                    name="command",
                    type="servo.command",
                    direction=InterfaceDirection.INPUT,
                ),
                ManifestInterface(
                    name="state",
                    type="servo.state",
                    direction=InterfaceDirection.OUTPUT,
                ),
            ),
            configuration=ManifestConfigurationSpec(
                schema="settings.schema.json",
                defaults={
                    "profile": "MG995",
                    "min_angle_deg": 0.0,
                    "max_angle_deg": 180.0,
                    "max_speed_deg_per_s": 300.0,
                    "max_torque_nm": 1.0,
                },
            ),
        ),
    )
    return tuple(sorted(catalog, key=lambda item: item.id))
