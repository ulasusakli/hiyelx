"""Lease-based ``CommandArbitrator`` enforcing single active writer & safety precedence.

Part of ``HIYELX Shield`` (``ADR 0009``). Enforces a strict, deterministic priority order
across every actuator command source (Studio Jog, ``HiyelxProgram``, ``MotionExecutor``,
and ``HIYELX Cortex`` policies)::

    Hardware E-Stop  >  RuntimeWatchdog  >  PolicyShield  >  Active ControlLease

All state transitions execute atomically under a single ``asyncio.Lock`` to eliminate
multi-writer race conditions. Note: this is a best-effort software engineering baseline,
not certified functional safety (ISO 13849 / IEC 61508).
"""

from __future__ import annotations

import asyncio
import hmac
import secrets
import time
from collections import deque
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass
from math import isfinite
from types import MappingProxyType
from typing import TYPE_CHECKING, Literal

from hiyelx.components.motor import MotorCommand
from hiyelx.runtime.errors import RuntimeManagerError, SafeStopReport
from hiyelx.runtime.loop import MonotonicClock, RuntimeWatchdog

if TYPE_CHECKING:
    from hiyelx.policy.contracts import (
        PolicyObservation,
        ShieldEvaluation,
        ShieldVerdictKind,
    )
    from hiyelx.policy.shield import PolicyShield

LeaseSource = Literal[
    "operator_jog",
    "sdk_program",
    "motion_executor",
    "cortex_policy",
    "system_safety",
]

ArbitratorAuditAction = Literal[
    "lease_acquired",
    "lease_preempted",
    "lease_renewed",
    "lease_released",
    "lease_expired",
    "lease_rejected",
    "estop_triggered",
    "estop_cleared",
    "watchdog_blocked",
    "shield_allowed",
    "shield_clipped",
    "shield_blocked",
    "command_dispatched",
]

_SOURCE_PRIORITY: dict[LeaseSource, int] = {
    "system_safety": 100,
    "operator_jog": 80,
    "motion_executor": 50,
    "sdk_program": 40,
    "cortex_policy": 30,
}

type ArbitratorSafeStopCallback = Callable[[str], Awaitable[SafeStopReport | None]]
type JointDispatchCallback = Callable[[Mapping[str, float]], Awaitable[None]]
type MotorDispatchCallback = Callable[[str, MotorCommand], Awaitable[None]]


class ArbitratorError(RuntimeManagerError):
    """Base error raised by ``CommandArbitrator`` on safety or lease denial."""


class EStopActiveError(ArbitratorError):
    """Raised when an operation is rejected because E-Stop is latched."""


class WatchdogBlockedError(ArbitratorError):
    """Raised when an operation is rejected because ``RuntimeWatchdog`` has tripped."""


class LeaseConflictError(ArbitratorError):
    """Raised when a writer tries to acquire a lease while another active writer holds it."""


class LeasePreemptionDeniedError(ArbitratorError):
    """Raised when a lower-priority source attempts to preempt a higher-priority lease."""


class LeaseRejectedError(ArbitratorError):
    """Raised when a command or renewal presents an unknown, revoked, or missing lease token."""


class LeaseExpiredError(LeaseRejectedError):
    """Raised when a command or renewal presents a lease whose TTL has elapsed."""


class ShieldBlockedError(ArbitratorError):
    """Raised when ``PolicyShield`` rejects an arbitrated command with ``safe_stop``."""

    def __init__(self, message: str, evaluation: ShieldEvaluation) -> None:
        self.evaluation = evaluation
        super().__init__(message)


@dataclass(frozen=True, slots=True)
class ControlLease:
    """Immutable single-writer lease granted by ``CommandArbitrator``."""

    token: str
    owner_id: str
    source: LeaseSource
    acquired_monotonic_s: float
    expires_monotonic_s: float
    generation: int

    @property
    def token_hint(self) -> str:
        """Sanitized non-secret token suffix suitable for audit logs and status snapshots."""
        return f"...{self.token[-4:]}" if len(self.token) >= 4 else "****"


@dataclass(frozen=True, slots=True)
class ArbitratorAuditRecord:
    """Immutable sanitized audit entry emitted on every lease and safety transition."""

    sequence: int
    monotonic_s: float
    action: ArbitratorAuditAction
    owner_id: str | None
    source: LeaseSource | None
    generation: int | None
    detail: str


@dataclass(frozen=True, slots=True)
class ArbitratorStatus:
    """Read-only, secret-free status snapshot of a ``CommandArbitrator``."""

    estop_active: bool
    estop_reason: str | None
    watchdog_tripped: bool
    active_owner_id: str | None
    active_source: LeaseSource | None
    active_generation: int | None
    active_token_hint: str | None
    active_expires_monotonic_s: float | None
    dispatched_count: int
    rejected_count: int
    shield_clip_count: int
    shield_block_count: int

    def to_dict(self) -> dict[str, object]:
        return {
            "active_expires_monotonic_s": self.active_expires_monotonic_s,
            "active_generation": self.active_generation,
            "active_owner_id": self.active_owner_id,
            "active_source": self.active_source,
            "active_token_hint": self.active_token_hint,
            "dispatched_count": self.dispatched_count,
            "estop_active": self.estop_active,
            "estop_reason": self.estop_reason,
            "rejected_count": self.rejected_count,
            "shield_block_count": self.shield_block_count,
            "shield_clip_count": self.shield_clip_count,
            "watchdog_tripped": self.watchdog_tripped,
        }


@dataclass(frozen=True, slots=True)
class ArbitratedDispatchResult:
    """Immutable outcome of a command accepted through ``CommandArbitrator``."""

    verdict: ShieldVerdictKind
    owner_id: str
    source: LeaseSource
    generation: int
    dispatched_targets_rad: Mapping[str, float] = MappingProxyType({})
    shield_evaluation: ShieldEvaluation | None = None


class CommandArbitrator:
    """Single-active-writer lease gate with strict ``E-Stop > Watchdog > Shield > Lease`` order."""

    def __init__(
        self,
        *,
        policy_shield: PolicyShield | None = None,
        watchdog: RuntimeWatchdog | None = None,
        safe_stop_callback: ArbitratorSafeStopCallback | None = None,
        clock: MonotonicClock = time.monotonic,
        audit_capacity: int = 512,
        safe_stop_on_lease_expiry: bool = True,
    ) -> None:
        self._policy_shield = policy_shield
        self._watchdog = watchdog
        self._safe_stop_callback = safe_stop_callback
        self._clock = clock
        self._safe_stop_on_lease_expiry = safe_stop_on_lease_expiry

        self._lock = asyncio.Lock()
        self._active_lease: ControlLease | None = None
        self._generation = 0
        self._estop_active = False
        self._estop_reason: str | None = None
        self._audit_seq = 0
        self._audit: deque[ArbitratorAuditRecord] = deque(maxlen=max(16, audit_capacity))
        self._dispatched_count = 0
        self._rejected_count = 0
        self._shield_clip_count = 0
        self._shield_block_count = 0

    @property
    def estop_active(self) -> bool:
        return self._estop_active

    @property
    def active_lease(self) -> ControlLease | None:
        return self._active_lease

    @property
    def audit_log(self) -> tuple[ArbitratorAuditRecord, ...]:
        return tuple(self._audit)

    def bind_watchdog(self, watchdog: RuntimeWatchdog | None) -> None:
        """Attach or replace the monitored ``RuntimeWatchdog``."""
        self._watchdog = watchdog

    def status(self) -> ArbitratorStatus:
        """Return a sanitized read-only status snapshot without exposing lease tokens."""
        lease = self._active_lease
        if lease is not None and self._clock() >= lease.expires_monotonic_s:
            lease = None
        return ArbitratorStatus(
            estop_active=self._estop_active,
            estop_reason=self._estop_reason,
            watchdog_tripped=self._watchdog.tripped if self._watchdog is not None else False,
            active_owner_id=lease.owner_id if lease is not None else None,
            active_source=lease.source if lease is not None else None,
            active_generation=lease.generation if lease is not None else None,
            active_token_hint=lease.token_hint if lease is not None else None,
            active_expires_monotonic_s=lease.expires_monotonic_s if lease is not None else None,
            dispatched_count=self._dispatched_count,
            rejected_count=self._rejected_count,
            shield_clip_count=self._shield_clip_count,
            shield_block_count=self._shield_block_count,
        )

    async def trigger_estop(
        self, reason: str = "hardware e-stop asserted"
    ) -> SafeStopReport | None:
        """Latch E-Stop (highest priority), revoke any active lease, and trigger ``safe_stop()``."""
        cleaned = reason.strip() or "hardware e-stop asserted"
        async with self._lock:
            self._estop_active = True
            self._estop_reason = cleaned
            prev = self._active_lease
            self._active_lease = None
            self._record(
                "estop_triggered",
                owner_id=prev.owner_id if prev is not None else None,
                source="system_safety",
                generation=prev.generation if prev is not None else None,
                detail=cleaned,
            )
            return await self._invoke_safe_stop(cleaned)

    async def clear_estop(self, *, operator_id: str) -> None:
        """Explicitly unlatch E-Stop once safe conditions are restored."""
        cleaned_op = operator_id.strip()
        if not cleaned_op:
            raise ArbitratorError("operator_id must not be blank when clearing E-Stop")
        async with self._lock:
            if self._watchdog is not None and self._watchdog.tripped:
                raise WatchdogBlockedError(
                    "cannot clear E-Stop while RuntimeWatchdog remains tripped"
                )
            self._estop_active = False
            self._estop_reason = None
            if self._policy_shield is not None:
                self._policy_shield.reset()
            self._record(
                "estop_cleared",
                owner_id=cleaned_op,
                source="operator_jog",
                generation=None,
                detail=f"E-Stop cleared by {cleaned_op}",
            )

    async def acquire_lease(
        self,
        owner_id: str,
        source: LeaseSource,
        *,
        ttl_s: float = 2.0,
        preempt: bool = False,
    ) -> ControlLease:
        """Acquire exclusive write authority or fail closed on conflict/safety interlock."""
        cleaned_owner = owner_id.strip()
        if not cleaned_owner:
            raise ArbitratorError("lease owner_id must not be blank")
        if source not in _SOURCE_PRIORITY:
            raise ArbitratorError(f"unsupported lease source {source!r}")
        if not isfinite(ttl_s) or not (0.05 <= ttl_s <= 3600.0):
            raise ArbitratorError("lease ttl_s must be finite and within [0.05, 3600.0] s")

        async with self._lock:
            await self._check_top_safety_gates(owner_id=cleaned_owner, source=source)
            await self._expire_if_stale_locked()

            current = self._active_lease
            if current is not None:
                if not preempt:
                    self._rejected_count += 1
                    self._record(
                        "lease_rejected",
                        owner_id=cleaned_owner,
                        source=source,
                        generation=current.generation,
                        detail=f"lease held by {current.owner_id} ({current.source})",
                    )
                    raise LeaseConflictError(
                        f"active control lease is already held by {current.owner_id!r} "
                        f"({current.source})"
                    )
                # Preemption requires >= priority rank (or same owner re-acquiring).
                if (
                    cleaned_owner != current.owner_id
                    and _SOURCE_PRIORITY[source] < _SOURCE_PRIORITY[current.source]
                ):
                    self._rejected_count += 1
                    self._record(
                        "lease_rejected",
                        owner_id=cleaned_owner,
                        source=source,
                        generation=current.generation,
                        detail=(
                            f"preemption denied: {source} cannot preempt {current.source} "
                            f"({current.owner_id})"
                        ),
                    )
                    raise LeasePreemptionDeniedError(
                        f"source {source!r} cannot preempt higher-priority source "
                        f"{current.source!r}"
                    )
                self._record(
                    "lease_preempted",
                    owner_id=current.owner_id,
                    source=current.source,
                    generation=current.generation,
                    detail=f"preempted by {cleaned_owner} ({source})",
                )

            now = self._clock()
            self._generation += 1
            lease = ControlLease(
                token=secrets.token_hex(16),
                owner_id=cleaned_owner,
                source=source,
                acquired_monotonic_s=now,
                expires_monotonic_s=now + ttl_s,
                generation=self._generation,
            )
            self._active_lease = lease
            self._record(
                "lease_acquired",
                owner_id=lease.owner_id,
                source=lease.source,
                generation=lease.generation,
                detail=f"ttl={ttl_s:.2f}s token={lease.token_hint}",
            )
            return lease

    async def renew_lease(self, lease_token: str, *, ttl_s: float = 2.0) -> ControlLease:
        """Extend the active lease TTL if ``lease_token`` matches and safety gates allow."""
        if not isfinite(ttl_s) or not (0.05 <= ttl_s <= 3600.0):
            raise ArbitratorError("lease ttl_s must be finite and within [0.05, 3600.0] s")
        async with self._lock:
            await self._check_top_safety_gates(owner_id=None, source=None)
            lease = await self._require_valid_lease_locked(lease_token)
            now = self._clock()
            renewed = ControlLease(
                token=lease.token,
                owner_id=lease.owner_id,
                source=lease.source,
                acquired_monotonic_s=lease.acquired_monotonic_s,
                expires_monotonic_s=now + ttl_s,
                generation=lease.generation,
            )
            self._active_lease = renewed
            self._record(
                "lease_renewed",
                owner_id=renewed.owner_id,
                source=renewed.source,
                generation=renewed.generation,
                detail=f"extended ttl={ttl_s:.2f}s",
            )
            return renewed

    async def release_lease(self, lease_token: str) -> bool:
        """Release the active lease if ``lease_token`` matches; return True if released."""
        async with self._lock:
            current = self._active_lease
            if current is None or not hmac.compare_digest(current.token, lease_token):
                return False
            self._active_lease = None
            self._record(
                "lease_released",
                owner_id=current.owner_id,
                source=current.source,
                generation=current.generation,
                detail="released cleanly",
            )
            return True

    async def dispatch_joint_targets(
        self,
        lease_token: str,
        joint_targets_rad: Mapping[str, float],
        *,
        dispatch_callback: JointDispatchCallback,
        observation: PolicyObservation | None = None,
        dt_s: float = 0.02,
    ) -> ArbitratedDispatchResult:
        """Arbitrate, Shield-filter, and dispatch a joint-target command atomically."""
        if not joint_targets_rad:
            raise ArbitratorError("joint_targets_rad must not be empty")
        if not isfinite(dt_s) or dt_s <= 0.0:
            raise ArbitratorError("dt_s must be finite and > 0.0")

        async with self._lock:
            await self._check_top_safety_gates(owner_id=None, source=None)
            lease = await self._require_valid_lease_locked(lease_token)

            for jname, val in joint_targets_rad.items():
                if not isfinite(val):
                    self._rejected_count += 1
                    await self._invoke_safe_stop(f"non-finite target on joint {jname!r}")
                    self._active_lease = None
                    raise ArbitratorError(f"non-finite joint target for {jname!r}")

            verdict: ShieldVerdictKind = "allow"
            final_targets: dict[str, float] = {k: float(v) for k, v in joint_targets_rad.items()}
            evaluation: ShieldEvaluation | None = None

            if self._policy_shield is not None:
                from hiyelx.policy.contracts import PolicyActionChunk

                if observation is None:
                    self._rejected_count += 1
                    raise ArbitratorError(
                        "PolicyObservation is required when PolicyShield is attached"
                    )
                chain_names = self._policy_shield.solver.chain.joint_names
                obs_map = dict(
                    zip(observation.joint_names, observation.joint_positions_rad, strict=False)
                )
                aligned_step = tuple(
                    final_targets.get(name, obs_map.get(name, 0.0)) for name in chain_names
                )
                chunk = PolicyActionChunk(
                    joint_names=chain_names,
                    actions_rad=(aligned_step,),
                    dt_s=dt_s,
                    policy_id=f"{lease.source}:{lease.owner_id}",
                )
                evaluation = self._policy_shield.evaluate(chunk, observation)
                verdict = evaluation.verdict

                if verdict == "safe_stop" or evaluation.safe_action_rad is None:
                    self._shield_block_count += 1
                    self._rejected_count += 1
                    self._active_lease = None
                    codes = ", ".join(v.code for v in evaluation.violations) or "shield_violation"
                    self._record(
                        "shield_blocked",
                        owner_id=lease.owner_id,
                        source=lease.source,
                        generation=lease.generation,
                        detail=f"PolicyShield safe_stop: {codes}",
                    )
                    await self._invoke_safe_stop(f"PolicyShield blocked command ({codes})")
                    raise ShieldBlockedError(
                        f"PolicyShield blocked command from {lease.owner_id!r} ({codes})",
                        evaluation,
                    )

                for name, safe_val in zip(chain_names, evaluation.safe_action_rad, strict=True):
                    if name in final_targets:
                        final_targets[name] = safe_val

                if verdict == "clipped":
                    self._shield_clip_count += 1
                    self._record(
                        "shield_clipped",
                        owner_id=lease.owner_id,
                        source=lease.source,
                        generation=lease.generation,
                        detail=f"clipped joints={','.join(evaluation.clipped_joints)}",
                    )
                else:
                    self._record(
                        "shield_allowed",
                        owner_id=lease.owner_id,
                        source=lease.source,
                        generation=lease.generation,
                        detail="passed PolicyShield",
                    )

            frozen_targets = MappingProxyType(final_targets)
            await dispatch_callback(frozen_targets)
            self._dispatched_count += 1
            if self._watchdog is not None:
                self._watchdog.pet()
            self._record(
                "command_dispatched",
                owner_id=lease.owner_id,
                source=lease.source,
                generation=lease.generation,
                detail=f"joints={len(frozen_targets)} verdict={verdict}",
            )
            return ArbitratedDispatchResult(
                verdict=verdict,
                owner_id=lease.owner_id,
                source=lease.source,
                generation=lease.generation,
                dispatched_targets_rad=frozen_targets,
                shield_evaluation=evaluation,
            )

    async def dispatch_motor_command(
        self,
        lease_token: str,
        motor_id: str,
        command: MotorCommand,
        *,
        dispatch_callback: MotorDispatchCallback,
    ) -> ArbitratedDispatchResult:
        """Arbitrate and dispatch a single HAL v2 ``MotorCommand`` under strict lease ownership."""
        async with self._lock:
            await self._check_top_safety_gates(owner_id=None, source=None)
            lease = await self._require_valid_lease_locked(lease_token)
            await dispatch_callback(motor_id, command)
            self._dispatched_count += 1
            if self._watchdog is not None:
                self._watchdog.pet()
            self._record(
                "command_dispatched",
                owner_id=lease.owner_id,
                source=lease.source,
                generation=lease.generation,
                detail=f"motor={motor_id} mode={command.mode}",
            )
            return ArbitratedDispatchResult(
                verdict="allow",
                owner_id=lease.owner_id,
                source=lease.source,
                generation=lease.generation,
            )

    async def _check_top_safety_gates(
        self,
        *,
        owner_id: str | None,
        source: LeaseSource | None,
    ) -> None:
        if self._estop_active:
            self._rejected_count += 1
            raise EStopActiveError(
                f"command rejected: E-Stop active ({self._estop_reason or 'asserted'})"
            )
        if self._watchdog is not None and (
            await self._watchdog.check_heartbeat() or self._watchdog.tripped
        ):
                self._rejected_count += 1
                prev = self._active_lease
                self._active_lease = None
                self._record(
                    "watchdog_blocked",
                    owner_id=owner_id or (prev.owner_id if prev is not None else None),
                    source=source or (prev.source if prev is not None else None),
                    generation=prev.generation if prev is not None else None,
                    detail=f"watchdog tripped: {self._watchdog.trip_reason}",
                )
                raise WatchdogBlockedError(
                    f"command rejected: RuntimeWatchdog tripped ({self._watchdog.trip_reason})"
                )

    async def _expire_if_stale_locked(self) -> ControlLease | None:
        current = self._active_lease
        if current is None:
            return None
        if self._clock() >= current.expires_monotonic_s:
            self._active_lease = None
            self._record(
                "lease_expired",
                owner_id=current.owner_id,
                source=current.source,
                generation=current.generation,
                detail="lease TTL expired",
            )
            if self._safe_stop_on_lease_expiry:
                await self._invoke_safe_stop(f"control lease expired ({current.owner_id})")
            return current
        return None

    async def _require_valid_lease_locked(self, lease_token: str) -> ControlLease:
        expired = await self._expire_if_stale_locked()
        if expired is not None and hmac.compare_digest(expired.token, lease_token):
            self._rejected_count += 1
            raise LeaseExpiredError(
                f"control lease for {expired.owner_id!r} (gen={expired.generation}) has expired"
            )
        current = self._active_lease
        if current is None or not hmac.compare_digest(current.token, lease_token):
            self._rejected_count += 1
            self._record(
                "lease_rejected",
                owner_id=None,
                source=None,
                generation=current.generation if current is not None else None,
                detail="invalid, revoked, or missing lease token",
            )
            raise LeaseRejectedError("invalid, revoked, or missing active control lease token")
        return current

    async def _invoke_safe_stop(self, reason: str) -> SafeStopReport | None:
        if self._safe_stop_callback is None:
            return None
        try:
            return await self._safe_stop_callback(reason)
        except Exception:
            return None

    def _record(
        self,
        action: ArbitratorAuditAction,
        *,
        owner_id: str | None,
        source: LeaseSource | None,
        generation: int | None,
        detail: str,
    ) -> None:
        self._audit_seq += 1
        self._audit.append(
            ArbitratorAuditRecord(
                sequence=self._audit_seq,
                monotonic_s=self._clock(),
                action=action,
                owner_id=owner_id,
                source=source,
                generation=generation,
                detail=detail,
            )
        )
