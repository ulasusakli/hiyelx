"""Versioned local gRPC adapter and loopback transport."""

from hiyelx.rpc.errors import (
    InvalidRpcBindAddressError,
    InvalidRpcIdentityError,
    InvalidRpcPortError,
    InvalidRpcTransportStateError,
    ResourceNotArmError,
    ResourceNotCameraError,
    ResourceNotMotorError,
    RpcBoundaryError,
    RpcServiceFeatureUnavailableError,
    RpcTransportBindingError,
    RpcTransportError,
    RpcTransportNotBoundError,
    RpcTransportStartError,
    RpcTransportState,
    RpcTransportStopError,
    RuntimeNotRunningError,
)
from hiyelx.rpc.motor_service import MotorService
from hiyelx.rpc.runtime_services import (
    ArmRpcService,
    CameraRpcService,
    MachineRpcService,
    PolicyRpcService,
)
from hiyelx.rpc.server import MotorGrpcServer, RuntimeGrpcServer
from hiyelx.rpc.status import RpcStatus, status_for_error

__all__ = [
    "ArmRpcService",
    "CameraRpcService",
    "InvalidRpcBindAddressError",
    "InvalidRpcIdentityError",
    "InvalidRpcPortError",
    "InvalidRpcTransportStateError",
    "MachineRpcService",
    "MotorGrpcServer",
    "MotorService",
    "PolicyRpcService",
    "ResourceNotArmError",
    "ResourceNotCameraError",
    "ResourceNotMotorError",
    "RpcBoundaryError",
    "RpcServiceFeatureUnavailableError",
    "RpcStatus",
    "RpcTransportBindingError",
    "RpcTransportError",
    "RpcTransportNotBoundError",
    "RpcTransportStartError",
    "RpcTransportState",
    "RpcTransportStopError",
    "RuntimeGrpcServer",
    "RuntimeNotRunningError",
    "status_for_error",
]
