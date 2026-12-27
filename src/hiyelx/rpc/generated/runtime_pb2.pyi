from google.protobuf.internal import containers as _containers
from google.protobuf.internal import enum_type_wrapper as _enum_type_wrapper
from google.protobuf import descriptor as _descriptor
from google.protobuf import message as _message
from collections.abc import Iterable as _Iterable, Mapping as _Mapping
from typing import ClassVar as _ClassVar, Optional as _Optional, Union as _Union

DESCRIPTOR: _descriptor.FileDescriptor

class RuntimeLifecycleState(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    RUNTIME_LIFECYCLE_STATE_UNSPECIFIED: _ClassVar[RuntimeLifecycleState]
    RUNTIME_LIFECYCLE_STATE_CREATED: _ClassVar[RuntimeLifecycleState]
    RUNTIME_LIFECYCLE_STATE_STARTING: _ClassVar[RuntimeLifecycleState]
    RUNTIME_LIFECYCLE_STATE_RUNNING: _ClassVar[RuntimeLifecycleState]
    RUNTIME_LIFECYCLE_STATE_STOPPING: _ClassVar[RuntimeLifecycleState]
    RUNTIME_LIFECYCLE_STATE_STOPPED: _ClassVar[RuntimeLifecycleState]
    RUNTIME_LIFECYCLE_STATE_FAILED: _ClassVar[RuntimeLifecycleState]
RUNTIME_LIFECYCLE_STATE_UNSPECIFIED: RuntimeLifecycleState
RUNTIME_LIFECYCLE_STATE_CREATED: RuntimeLifecycleState
RUNTIME_LIFECYCLE_STATE_STARTING: RuntimeLifecycleState
RUNTIME_LIFECYCLE_STATE_RUNNING: RuntimeLifecycleState
RUNTIME_LIFECYCLE_STATE_STOPPING: RuntimeLifecycleState
RUNTIME_LIFECYCLE_STATE_STOPPED: RuntimeLifecycleState
RUNTIME_LIFECYCLE_STATE_FAILED: RuntimeLifecycleState

class ResourceEntry(_message.Message):
    __slots__ = ("identity", "kind", "lifecycle_state")
    IDENTITY_FIELD_NUMBER: _ClassVar[int]
    KIND_FIELD_NUMBER: _ClassVar[int]
    LIFECYCLE_STATE_FIELD_NUMBER: _ClassVar[int]
    identity: str
    kind: str
    lifecycle_state: RuntimeLifecycleState
    def __init__(self, identity: _Optional[str] = ..., kind: _Optional[str] = ..., lifecycle_state: _Optional[_Union[RuntimeLifecycleState, str]] = ...) -> None: ...

class ArbitratorSnapshot(_message.Message):
    __slots__ = ("estop_active", "estop_reason", "watchdog_tripped", "active_owner_id", "active_source", "active_generation", "active_token_hint", "dispatched_count", "rejected_count", "shield_block_count")
    ESTOP_ACTIVE_FIELD_NUMBER: _ClassVar[int]
    ESTOP_REASON_FIELD_NUMBER: _ClassVar[int]
    WATCHDOG_TRIPPED_FIELD_NUMBER: _ClassVar[int]
    ACTIVE_OWNER_ID_FIELD_NUMBER: _ClassVar[int]
    ACTIVE_SOURCE_FIELD_NUMBER: _ClassVar[int]
    ACTIVE_GENERATION_FIELD_NUMBER: _ClassVar[int]
    ACTIVE_TOKEN_HINT_FIELD_NUMBER: _ClassVar[int]
    DISPATCHED_COUNT_FIELD_NUMBER: _ClassVar[int]
    REJECTED_COUNT_FIELD_NUMBER: _ClassVar[int]
    SHIELD_BLOCK_COUNT_FIELD_NUMBER: _ClassVar[int]
    estop_active: bool
    estop_reason: str
    watchdog_tripped: bool
    active_owner_id: str
    active_source: str
    active_generation: int
    active_token_hint: str
    dispatched_count: int
    rejected_count: int
    shield_block_count: int
    def __init__(self, estop_active: _Optional[bool] = ..., estop_reason: _Optional[str] = ..., watchdog_tripped: _Optional[bool] = ..., active_owner_id: _Optional[str] = ..., active_source: _Optional[str] = ..., active_generation: _Optional[int] = ..., active_token_hint: _Optional[str] = ..., dispatched_count: _Optional[int] = ..., rejected_count: _Optional[int] = ..., shield_block_count: _Optional[int] = ...) -> None: ...

class GetMachineStatusRequest(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class GetMachineStatusResponse(_message.Message):
    __slots__ = ("runtime_state", "resource_count", "resources", "arbitrator")
    RUNTIME_STATE_FIELD_NUMBER: _ClassVar[int]
    RESOURCE_COUNT_FIELD_NUMBER: _ClassVar[int]
    RESOURCES_FIELD_NUMBER: _ClassVar[int]
    ARBITRATOR_FIELD_NUMBER: _ClassVar[int]
    runtime_state: str
    resource_count: int
    resources: _containers.RepeatedCompositeFieldContainer[ResourceEntry]
    arbitrator: ArbitratorSnapshot
    def __init__(self, runtime_state: _Optional[str] = ..., resource_count: _Optional[int] = ..., resources: _Optional[_Iterable[_Union[ResourceEntry, _Mapping]]] = ..., arbitrator: _Optional[_Union[ArbitratorSnapshot, _Mapping]] = ...) -> None: ...

class SafeStopMachineRequest(_message.Message):
    __slots__ = ("reason",)
    REASON_FIELD_NUMBER: _ClassVar[int]
    reason: str
    def __init__(self, reason: _Optional[str] = ...) -> None: ...

class SafeStopMachineResponse(_message.Message):
    __slots__ = ("safe_stopped", "runtime_state")
    SAFE_STOPPED_FIELD_NUMBER: _ClassVar[int]
    RUNTIME_STATE_FIELD_NUMBER: _ClassVar[int]
    safe_stopped: bool
    runtime_state: str
    def __init__(self, safe_stopped: _Optional[bool] = ..., runtime_state: _Optional[str] = ...) -> None: ...

class AcquireControlLeaseRequest(_message.Message):
    __slots__ = ("owner_id", "source", "ttl_seconds", "preempt")
    OWNER_ID_FIELD_NUMBER: _ClassVar[int]
    SOURCE_FIELD_NUMBER: _ClassVar[int]
    TTL_SECONDS_FIELD_NUMBER: _ClassVar[int]
    PREEMPT_FIELD_NUMBER: _ClassVar[int]
    owner_id: str
    source: str
    ttl_seconds: float
    preempt: bool
    def __init__(self, owner_id: _Optional[str] = ..., source: _Optional[str] = ..., ttl_seconds: _Optional[float] = ..., preempt: _Optional[bool] = ...) -> None: ...

class AcquireControlLeaseResponse(_message.Message):
    __slots__ = ("token", "token_hint", "owner_id", "source", "generation", "expires_monotonic_s")
    TOKEN_FIELD_NUMBER: _ClassVar[int]
    TOKEN_HINT_FIELD_NUMBER: _ClassVar[int]
    OWNER_ID_FIELD_NUMBER: _ClassVar[int]
    SOURCE_FIELD_NUMBER: _ClassVar[int]
    GENERATION_FIELD_NUMBER: _ClassVar[int]
    EXPIRES_MONOTONIC_S_FIELD_NUMBER: _ClassVar[int]
    token: str
    token_hint: str
    owner_id: str
    source: str
    generation: int
    expires_monotonic_s: float
    def __init__(self, token: _Optional[str] = ..., token_hint: _Optional[str] = ..., owner_id: _Optional[str] = ..., source: _Optional[str] = ..., generation: _Optional[int] = ..., expires_monotonic_s: _Optional[float] = ...) -> None: ...

class ReleaseControlLeaseRequest(_message.Message):
    __slots__ = ("token",)
    TOKEN_FIELD_NUMBER: _ClassVar[int]
    token: str
    def __init__(self, token: _Optional[str] = ...) -> None: ...

class ReleaseControlLeaseResponse(_message.Message):
    __slots__ = ("released",)
    RELEASED_FIELD_NUMBER: _ClassVar[int]
    released: bool
    def __init__(self, released: _Optional[bool] = ...) -> None: ...

class ArmSummary(_message.Message):
    __slots__ = ("identity", "joint_names", "lifecycle_state")
    IDENTITY_FIELD_NUMBER: _ClassVar[int]
    JOINT_NAMES_FIELD_NUMBER: _ClassVar[int]
    LIFECYCLE_STATE_FIELD_NUMBER: _ClassVar[int]
    identity: str
    joint_names: _containers.RepeatedScalarFieldContainer[str]
    lifecycle_state: RuntimeLifecycleState
    def __init__(self, identity: _Optional[str] = ..., joint_names: _Optional[_Iterable[str]] = ..., lifecycle_state: _Optional[_Union[RuntimeLifecycleState, str]] = ...) -> None: ...

class ArmStateMessage(_message.Message):
    __slots__ = ("identity", "joint_names", "joint_positions_rad", "joint_velocities_rad_s", "joint_torques_nm", "lifecycle_state")
    IDENTITY_FIELD_NUMBER: _ClassVar[int]
    JOINT_NAMES_FIELD_NUMBER: _ClassVar[int]
    JOINT_POSITIONS_RAD_FIELD_NUMBER: _ClassVar[int]
    JOINT_VELOCITIES_RAD_S_FIELD_NUMBER: _ClassVar[int]
    JOINT_TORQUES_NM_FIELD_NUMBER: _ClassVar[int]
    LIFECYCLE_STATE_FIELD_NUMBER: _ClassVar[int]
    identity: str
    joint_names: _containers.RepeatedScalarFieldContainer[str]
    joint_positions_rad: _containers.RepeatedScalarFieldContainer[float]
    joint_velocities_rad_s: _containers.RepeatedScalarFieldContainer[float]
    joint_torques_nm: _containers.RepeatedScalarFieldContainer[float]
    lifecycle_state: RuntimeLifecycleState
    def __init__(self, identity: _Optional[str] = ..., joint_names: _Optional[_Iterable[str]] = ..., joint_positions_rad: _Optional[_Iterable[float]] = ..., joint_velocities_rad_s: _Optional[_Iterable[float]] = ..., joint_torques_nm: _Optional[_Iterable[float]] = ..., lifecycle_state: _Optional[_Union[RuntimeLifecycleState, str]] = ...) -> None: ...

class ListArmsRequest(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class ListArmsResponse(_message.Message):
    __slots__ = ("arms",)
    ARMS_FIELD_NUMBER: _ClassVar[int]
    arms: _containers.RepeatedCompositeFieldContainer[ArmSummary]
    def __init__(self, arms: _Optional[_Iterable[_Union[ArmSummary, _Mapping]]] = ...) -> None: ...

class GetArmStateRequest(_message.Message):
    __slots__ = ("identity",)
    IDENTITY_FIELD_NUMBER: _ClassVar[int]
    identity: str
    def __init__(self, identity: _Optional[str] = ...) -> None: ...

class GetArmStateResponse(_message.Message):
    __slots__ = ("state",)
    STATE_FIELD_NUMBER: _ClassVar[int]
    state: ArmStateMessage
    def __init__(self, state: _Optional[_Union[ArmStateMessage, _Mapping]] = ...) -> None: ...

class CommandArmJointsRequest(_message.Message):
    __slots__ = ("identity", "joint_targets_rad", "lease_token", "dt_seconds")
    class JointTargetsRadEntry(_message.Message):
        __slots__ = ("key", "value")
        KEY_FIELD_NUMBER: _ClassVar[int]
        VALUE_FIELD_NUMBER: _ClassVar[int]
        key: str
        value: float
        def __init__(self, key: _Optional[str] = ..., value: _Optional[float] = ...) -> None: ...
    IDENTITY_FIELD_NUMBER: _ClassVar[int]
    JOINT_TARGETS_RAD_FIELD_NUMBER: _ClassVar[int]
    LEASE_TOKEN_FIELD_NUMBER: _ClassVar[int]
    DT_SECONDS_FIELD_NUMBER: _ClassVar[int]
    identity: str
    joint_targets_rad: _containers.ScalarMap[str, float]
    lease_token: str
    dt_seconds: float
    def __init__(self, identity: _Optional[str] = ..., joint_targets_rad: _Optional[_Mapping[str, float]] = ..., lease_token: _Optional[str] = ..., dt_seconds: _Optional[float] = ...) -> None: ...

class CommandArmJointsResponse(_message.Message):
    __slots__ = ("state", "shield_verdict")
    STATE_FIELD_NUMBER: _ClassVar[int]
    SHIELD_VERDICT_FIELD_NUMBER: _ClassVar[int]
    state: ArmStateMessage
    shield_verdict: str
    def __init__(self, state: _Optional[_Union[ArmStateMessage, _Mapping]] = ..., shield_verdict: _Optional[str] = ...) -> None: ...

class StopArmRequest(_message.Message):
    __slots__ = ("identity",)
    IDENTITY_FIELD_NUMBER: _ClassVar[int]
    identity: str
    def __init__(self, identity: _Optional[str] = ...) -> None: ...

class StopArmResponse(_message.Message):
    __slots__ = ("state",)
    STATE_FIELD_NUMBER: _ClassVar[int]
    state: ArmStateMessage
    def __init__(self, state: _Optional[_Union[ArmStateMessage, _Mapping]] = ...) -> None: ...

class CameraSummary(_message.Message):
    __slots__ = ("identity", "has_depth", "lifecycle_state")
    IDENTITY_FIELD_NUMBER: _ClassVar[int]
    HAS_DEPTH_FIELD_NUMBER: _ClassVar[int]
    LIFECYCLE_STATE_FIELD_NUMBER: _ClassVar[int]
    identity: str
    has_depth: bool
    lifecycle_state: RuntimeLifecycleState
    def __init__(self, identity: _Optional[str] = ..., has_depth: _Optional[bool] = ..., lifecycle_state: _Optional[_Union[RuntimeLifecycleState, str]] = ...) -> None: ...

class CameraIntrinsicsMessage(_message.Message):
    __slots__ = ("width", "height", "fx", "fy", "cx", "cy", "distortion_coeffs")
    WIDTH_FIELD_NUMBER: _ClassVar[int]
    HEIGHT_FIELD_NUMBER: _ClassVar[int]
    FX_FIELD_NUMBER: _ClassVar[int]
    FY_FIELD_NUMBER: _ClassVar[int]
    CX_FIELD_NUMBER: _ClassVar[int]
    CY_FIELD_NUMBER: _ClassVar[int]
    DISTORTION_COEFFS_FIELD_NUMBER: _ClassVar[int]
    width: int
    height: int
    fx: float
    fy: float
    cx: float
    cy: float
    distortion_coeffs: _containers.RepeatedScalarFieldContainer[float]
    def __init__(self, width: _Optional[int] = ..., height: _Optional[int] = ..., fx: _Optional[float] = ..., fy: _Optional[float] = ..., cx: _Optional[float] = ..., cy: _Optional[float] = ..., distortion_coeffs: _Optional[_Iterable[float]] = ...) -> None: ...

class CameraFrameMessage(_message.Message):
    __slots__ = ("identity", "width", "height", "pixel_format", "data", "timestamp_monotonic_s", "frame_id", "has_intrinsics", "intrinsics", "depth_data", "depth_format")
    IDENTITY_FIELD_NUMBER: _ClassVar[int]
    WIDTH_FIELD_NUMBER: _ClassVar[int]
    HEIGHT_FIELD_NUMBER: _ClassVar[int]
    PIXEL_FORMAT_FIELD_NUMBER: _ClassVar[int]
    DATA_FIELD_NUMBER: _ClassVar[int]
    TIMESTAMP_MONOTONIC_S_FIELD_NUMBER: _ClassVar[int]
    FRAME_ID_FIELD_NUMBER: _ClassVar[int]
    HAS_INTRINSICS_FIELD_NUMBER: _ClassVar[int]
    INTRINSICS_FIELD_NUMBER: _ClassVar[int]
    DEPTH_DATA_FIELD_NUMBER: _ClassVar[int]
    DEPTH_FORMAT_FIELD_NUMBER: _ClassVar[int]
    identity: str
    width: int
    height: int
    pixel_format: str
    data: bytes
    timestamp_monotonic_s: float
    frame_id: int
    has_intrinsics: bool
    intrinsics: CameraIntrinsicsMessage
    depth_data: bytes
    depth_format: str
    def __init__(self, identity: _Optional[str] = ..., width: _Optional[int] = ..., height: _Optional[int] = ..., pixel_format: _Optional[str] = ..., data: _Optional[bytes] = ..., timestamp_monotonic_s: _Optional[float] = ..., frame_id: _Optional[int] = ..., has_intrinsics: _Optional[bool] = ..., intrinsics: _Optional[_Union[CameraIntrinsicsMessage, _Mapping]] = ..., depth_data: _Optional[bytes] = ..., depth_format: _Optional[str] = ...) -> None: ...

class ListCamerasRequest(_message.Message):
    __slots__ = ()
    def __init__(self) -> None: ...

class ListCamerasResponse(_message.Message):
    __slots__ = ("cameras",)
    CAMERAS_FIELD_NUMBER: _ClassVar[int]
    cameras: _containers.RepeatedCompositeFieldContainer[CameraSummary]
    def __init__(self, cameras: _Optional[_Iterable[_Union[CameraSummary, _Mapping]]] = ...) -> None: ...

class CaptureFrameRequest(_message.Message):
    __slots__ = ("identity",)
    IDENTITY_FIELD_NUMBER: _ClassVar[int]
    identity: str
    def __init__(self, identity: _Optional[str] = ...) -> None: ...

class CaptureFrameResponse(_message.Message):
    __slots__ = ("frame",)
    FRAME_FIELD_NUMBER: _ClassVar[int]
    frame: CameraFrameMessage
    def __init__(self, frame: _Optional[_Union[CameraFrameMessage, _Mapping]] = ...) -> None: ...

class JointActionStep(_message.Message):
    __slots__ = ("positions_rad",)
    POSITIONS_RAD_FIELD_NUMBER: _ClassVar[int]
    positions_rad: _containers.RepeatedScalarFieldContainer[float]
    def __init__(self, positions_rad: _Optional[_Iterable[float]] = ...) -> None: ...

class ShieldViolationMessage(_message.Message):
    __slots__ = ("code", "joint_name", "measured", "limit", "message")
    CODE_FIELD_NUMBER: _ClassVar[int]
    JOINT_NAME_FIELD_NUMBER: _ClassVar[int]
    MEASURED_FIELD_NUMBER: _ClassVar[int]
    LIMIT_FIELD_NUMBER: _ClassVar[int]
    MESSAGE_FIELD_NUMBER: _ClassVar[int]
    code: str
    joint_name: str
    measured: float
    limit: float
    message: str
    def __init__(self, code: _Optional[str] = ..., joint_name: _Optional[str] = ..., measured: _Optional[float] = ..., limit: _Optional[float] = ..., message: _Optional[str] = ...) -> None: ...

class EvaluatePolicyChunkRequest(_message.Message):
    __slots__ = ("policy_id", "dt_seconds", "joint_names", "observed_positions_rad", "observed_velocities_rad_s", "observed_torques_nm", "action_chunk")
    POLICY_ID_FIELD_NUMBER: _ClassVar[int]
    DT_SECONDS_FIELD_NUMBER: _ClassVar[int]
    JOINT_NAMES_FIELD_NUMBER: _ClassVar[int]
    OBSERVED_POSITIONS_RAD_FIELD_NUMBER: _ClassVar[int]
    OBSERVED_VELOCITIES_RAD_S_FIELD_NUMBER: _ClassVar[int]
    OBSERVED_TORQUES_NM_FIELD_NUMBER: _ClassVar[int]
    ACTION_CHUNK_FIELD_NUMBER: _ClassVar[int]
    policy_id: str
    dt_seconds: float
    joint_names: _containers.RepeatedScalarFieldContainer[str]
    observed_positions_rad: _containers.RepeatedScalarFieldContainer[float]
    observed_velocities_rad_s: _containers.RepeatedScalarFieldContainer[float]
    observed_torques_nm: _containers.RepeatedScalarFieldContainer[float]
    action_chunk: _containers.RepeatedCompositeFieldContainer[JointActionStep]
    def __init__(self, policy_id: _Optional[str] = ..., dt_seconds: _Optional[float] = ..., joint_names: _Optional[_Iterable[str]] = ..., observed_positions_rad: _Optional[_Iterable[float]] = ..., observed_velocities_rad_s: _Optional[_Iterable[float]] = ..., observed_torques_nm: _Optional[_Iterable[float]] = ..., action_chunk: _Optional[_Iterable[_Union[JointActionStep, _Mapping]]] = ...) -> None: ...

class EvaluatePolicyChunkResponse(_message.Message):
    __slots__ = ("verdict", "passed", "safe_action_rad", "clipped_joints", "violations", "min_clearance_m", "manipulability", "peak_torque_ratio", "latency_ms")
    VERDICT_FIELD_NUMBER: _ClassVar[int]
    PASSED_FIELD_NUMBER: _ClassVar[int]
    SAFE_ACTION_RAD_FIELD_NUMBER: _ClassVar[int]
    CLIPPED_JOINTS_FIELD_NUMBER: _ClassVar[int]
    VIOLATIONS_FIELD_NUMBER: _ClassVar[int]
    MIN_CLEARANCE_M_FIELD_NUMBER: _ClassVar[int]
    MANIPULABILITY_FIELD_NUMBER: _ClassVar[int]
    PEAK_TORQUE_RATIO_FIELD_NUMBER: _ClassVar[int]
    LATENCY_MS_FIELD_NUMBER: _ClassVar[int]
    verdict: str
    passed: bool
    safe_action_rad: _containers.RepeatedScalarFieldContainer[float]
    clipped_joints: _containers.RepeatedScalarFieldContainer[str]
    violations: _containers.RepeatedCompositeFieldContainer[ShieldViolationMessage]
    min_clearance_m: float
    manipulability: float
    peak_torque_ratio: float
    latency_ms: float
    def __init__(self, verdict: _Optional[str] = ..., passed: _Optional[bool] = ..., safe_action_rad: _Optional[_Iterable[float]] = ..., clipped_joints: _Optional[_Iterable[str]] = ..., violations: _Optional[_Iterable[_Union[ShieldViolationMessage, _Mapping]]] = ..., min_clearance_m: _Optional[float] = ..., manipulability: _Optional[float] = ..., peak_torque_ratio: _Optional[float] = ..., latency_ms: _Optional[float] = ...) -> None: ...
