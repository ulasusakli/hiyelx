"""Central deterministic mapping from domain failures to gRPC status."""

from __future__ import annotations

from dataclasses import dataclass

import grpc

from hiyelx.components import (
    ArmUnavailableError,
    CameraUnavailableError,
    InvalidArmCommandError,
    InvalidMotorCommandError,
    MotorUnavailableError,
)
from hiyelx.resources import BackendUnavailableError, OperationDeadlineExceeded
from hiyelx.rpc.errors import (
    InvalidRpcIdentityError,
    ResourceNotArmError,
    ResourceNotCameraError,
    ResourceNotMotorError,
    RpcServiceFeatureUnavailableError,
    RuntimeNotRunningError,
)
from hiyelx.runtime import (
    ArbitratorError,
    EStopActiveError,
    LeaseConflictError,
    LeaseExpiredError,
    LeasePreemptionDeniedError,
    LeaseRejectedError,
    ShieldBlockedError,
    UnknownOwnedResourceError,
    WatchdogBlockedError,
)


@dataclass(frozen=True, slots=True)
class RpcStatus:
    """Stable status code and client-safe detail for one failure."""

    code: grpc.StatusCode
    detail: str


def status_for_error(error: Exception) -> RpcStatus:
    """Map an expected domain error, or conceal an unexpected one."""
    if isinstance(error, OperationDeadlineExceeded):
        return RpcStatus(grpc.StatusCode.DEADLINE_EXCEEDED, "operation deadline exceeded")
    if isinstance(error, InvalidRpcIdentityError):
        return RpcStatus(grpc.StatusCode.INVALID_ARGUMENT, "identity must not be blank")
    if isinstance(error, InvalidMotorCommandError):
        return RpcStatus(
            grpc.StatusCode.INVALID_ARGUMENT,
            "angular velocity must be finite",
        )
    if isinstance(error, UnknownOwnedResourceError):
        return RpcStatus(
            grpc.StatusCode.NOT_FOUND,
            f"resource '{error.identity!s}' was not found",
        )
    if isinstance(error, ResourceNotMotorError):
        return RpcStatus(
            grpc.StatusCode.FAILED_PRECONDITION,
            f"resource '{error.identity!s}' is not a motor",
        )
    if isinstance(error, ResourceNotArmError):
        return RpcStatus(
            grpc.StatusCode.FAILED_PRECONDITION,
            f"resource '{error.identity!s}' is not an arm",
        )
    if isinstance(error, ResourceNotCameraError):
        return RpcStatus(
            grpc.StatusCode.FAILED_PRECONDITION,
            f"resource '{error.identity!s}' is not a camera",
        )
    if isinstance(error, InvalidArmCommandError):
        return RpcStatus(grpc.StatusCode.INVALID_ARGUMENT, str(error))
    if isinstance(error, (ArmUnavailableError, CameraUnavailableError)):
        return RpcStatus(grpc.StatusCode.FAILED_PRECONDITION, str(error))
    if isinstance(error, RpcServiceFeatureUnavailableError):
        return RpcStatus(grpc.StatusCode.UNIMPLEMENTED, str(error))
    if isinstance(error, (EStopActiveError, WatchdogBlockedError, ShieldBlockedError)):
        return RpcStatus(grpc.StatusCode.FAILED_PRECONDITION, str(error))
    if isinstance(error, (LeaseRejectedError, LeaseExpiredError, LeasePreemptionDeniedError)):
        return RpcStatus(grpc.StatusCode.PERMISSION_DENIED, str(error))
    if isinstance(error, LeaseConflictError):
        return RpcStatus(grpc.StatusCode.ABORTED, str(error))
    if isinstance(error, ArbitratorError):
        return RpcStatus(grpc.StatusCode.INVALID_ARGUMENT, str(error))
    if isinstance(error, MotorUnavailableError):
        return RpcStatus(
            grpc.StatusCode.FAILED_PRECONDITION,
            f"motor '{error.identity!s}' is not available",
        )
    if isinstance(error, RuntimeNotRunningError):
        return RpcStatus(grpc.StatusCode.UNAVAILABLE, "runtime is not running")
    if isinstance(error, BackendUnavailableError):
        return RpcStatus(grpc.StatusCode.UNAVAILABLE, "resource backend is unavailable")
    return RpcStatus(grpc.StatusCode.INTERNAL, "internal server error")
