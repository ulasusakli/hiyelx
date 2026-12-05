"""LeRobot v2.1-compatible local-first runtime data pipeline & validator.

Exports live ``PolicyRunner`` rollouts and ``HIYELX Forge`` ``SyntheticDatasetBundle``
batches into the standard LeRobot v2.1 directory structure with zero mandatory third-party
dependencies (deterministic JSONL always emitted; optional Parquet emitted automatically
when ``pyarrow`` is installed):

    <dataset_dir>/
      meta/
        info.json
        tasks.jsonl
        episodes.jsonl
        stats.json
      data/
        chunk-000/
          episode_000000.jsonl
          [episode_000000.parquet]   # optional when pyarrow is installed
"""

from __future__ import annotations

import importlib
import json
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from math import sqrt
from pathlib import Path
from typing import Any, Literal, cast

from hiyelx.policy.contracts import PolicyObservation, ShieldEvaluation
from hiyelx.policy.shield import PolicyRolloutReport
from hiyelx.simulation.forge.dataset import SyntheticDatasetBundle

LEROBOT_CODEBASE_VERSION = "v2.1"
EpisodeLabel = Literal["success", "negative_edge_case"]


def is_pyarrow_available() -> bool:
    """Return True when optional ``pyarrow`` is installed for Parquet output."""
    try:
        importlib.import_module("pyarrow")
        importlib.import_module("pyarrow.parquet")
        return True
    except ImportError:
        return False


@dataclass(frozen=True, slots=True)
class LeRobotFrameRow:
    """One synchronized LeRobot v2.1 frame row with PolicyShield audit telemetry."""

    episode_index: int
    frame_index: int
    index: int
    timestamp: float
    task_index: int
    observation_state: tuple[float, ...]
    observation_velocity: tuple[float, ...]
    observation_effort: tuple[float, ...]
    observation_wrist_ft: tuple[float, float, float, float, float, float]
    action: tuple[float, ...]
    next_done: bool
    shield_verdict_code: int

    def to_dict(self) -> dict[str, object]:
        return {
            "episode_index": self.episode_index,
            "frame_index": self.frame_index,
            "index": self.index,
            "timestamp": self.timestamp,
            "task_index": self.task_index,
            "observation.state": list(self.observation_state),
            "observation.velocity": list(self.observation_velocity),
            "observation.effort": list(self.observation_effort),
            "observation.wrist_ft": list(self.observation_wrist_ft),
            "action": list(self.action),
            "next.done": self.next_done,
            "shield.verdict_code": self.shield_verdict_code,
        }


@dataclass(frozen=True, slots=True)
class LeRobotEpisodeMeta:
    """Metadata header for one recorded LeRobot episode."""

    episode_index: int
    task: str
    length: int
    label: EpisodeLabel
    shield_interventions: int
    safe_stop_triggered: bool
    seed: int | None = None

    def to_dict(self) -> dict[str, object]:
        out: dict[str, object] = {
            "episode_index": self.episode_index,
            "tasks": [self.task],
            "length": self.length,
            "label": self.label,
            "shield_interventions": self.shield_interventions,
            "safe_stop_triggered": self.safe_stop_triggered,
        }
        if self.seed is not None:
            out["seed"] = self.seed
        return out


@dataclass(frozen=True, slots=True)
class LeRobotExportSummary:
    """Summary returned after flushing a ``LeRobotDatasetRecorder`` to disk."""

    output_dir: str
    codebase_version: str
    robot_type: str
    fps: float
    total_episodes: int
    total_frames: int
    total_tasks: int
    success_episodes: int
    edge_case_episodes: int
    parquet_written: bool
    joint_names: tuple[str, ...]

    def to_dict(self) -> dict[str, object]:
        return {
            "output_dir": self.output_dir,
            "codebase_version": self.codebase_version,
            "robot_type": self.robot_type,
            "fps": self.fps,
            "total_episodes": self.total_episodes,
            "total_frames": self.total_frames,
            "total_tasks": self.total_tasks,
            "success_episodes": self.success_episodes,
            "edge_case_episodes": self.edge_case_episodes,
            "parquet_written": self.parquet_written,
            "joint_names": list(self.joint_names),
        }


@dataclass(frozen=True, slots=True)
class LeRobotValidationReport:
    """Fail-closed validation summary for a LeRobot v2.1 dataset directory."""

    dataset_dir: str
    valid: bool
    codebase_version: str | None
    total_episodes: int
    total_frames: int
    errors: tuple[str, ...]

    def to_dict(self) -> dict[str, object]:
        return {
            "dataset_dir": self.dataset_dir,
            "valid": self.valid,
            "codebase_version": self.codebase_version,
            "total_episodes": self.total_episodes,
            "total_frames": self.total_frames,
            "errors": list(self.errors),
        }


class LeRobotDatasetRecorder:
    """In-memory episode accumulator that flushes deterministic LeRobot v2.1 datasets."""

    def __init__(
        self,
        *,
        robot_type: str,
        joint_names: Sequence[str],
        fps: float = 50.0,
        chunks_size: int = 1000,
    ) -> None:
        if not robot_type.strip():
            raise ValueError("robot_type must not be blank")
        if not joint_names:
            raise ValueError("joint_names must not be empty")
        if fps <= 0.0:
            raise ValueError("fps must be positive")
        self._robot_type = robot_type.strip()
        self._joint_names = tuple(joint_names)
        self._fps = round(float(fps), 3)
        self._chunks_size = max(1, chunks_size)
        self._tasks: dict[str, int] = {}
        self._episodes: list[tuple[LeRobotEpisodeMeta, tuple[LeRobotFrameRow, ...]]] = []
        self._global_index = 0

    @property
    def robot_type(self) -> str:
        return self._robot_type

    @property
    def joint_names(self) -> tuple[str, ...]:
        return self._joint_names

    @property
    def episode_count(self) -> int:
        return len(self._episodes)

    def _intern_task(self, task: str) -> int:
        normalized = task.strip() or "Execute robot trajectory."
        existing = self._tasks.get(normalized)
        if existing is not None:
            return existing
        idx = len(self._tasks)
        self._tasks[normalized] = idx
        return idx

    def record_policy_rollout(
        self,
        report: PolicyRolloutReport,
        *,
        task_instruction: str | None = None,
    ) -> int:
        """Append one ``PolicyRunner`` rollout as a LeRobot episode and return episode_index."""
        if not report.steps:
            raise ValueError("cannot record an empty PolicyRolloutReport")
        task_text = (
            task_instruction
            or report.steps[0].observation.task_instruction
            or f"Run policy {report.policy_id}"
        )
        task_idx = self._intern_task(task_text)
        ep_idx = len(self._episodes)
        rows: list[LeRobotFrameRow] = []
        interventions = 0
        total = len(report.steps)

        for local_idx, step in enumerate(report.steps):
            obs = step.observation
            if step.evaluation.verdict != "allow":
                interventions += 1
            wrist_ft = (
                obs.wrist_ft_force_n[0],
                obs.wrist_ft_force_n[1],
                obs.wrist_ft_force_n[2],
                obs.wrist_ft_torque_nm[0],
                obs.wrist_ft_torque_nm[1],
                obs.wrist_ft_torque_nm[2],
            )
            rows.append(
                LeRobotFrameRow(
                    episode_index=ep_idx,
                    frame_index=local_idx,
                    index=self._global_index,
                    timestamp=obs.timestamp_s,
                    task_index=task_idx,
                    observation_state=_pad_or_trim(obs.joint_positions_rad, len(self._joint_names)),
                    observation_velocity=_pad_or_trim(
                        obs.joint_velocities_rad_s, len(self._joint_names)
                    ),
                    observation_effort=_pad_or_trim(obs.joint_torques_nm, len(self._joint_names)),
                    observation_wrist_ft=wrist_ft,
                    action=_pad_or_trim(step.executed_action_rad, len(self._joint_names)),
                    next_done=(local_idx == total - 1),
                    shield_verdict_code=step.evaluation.verdict_code,
                )
            )
            self._global_index += 1

        label: EpisodeLabel = "success" if report.completed else "negative_edge_case"
        meta = LeRobotEpisodeMeta(
            episode_index=ep_idx,
            task=task_text,
            length=len(rows),
            label=label,
            shield_interventions=interventions,
            safe_stop_triggered=report.safe_stop_triggered,
        )
        self._episodes.append((meta, tuple(rows)))
        return ep_idx

    def record_transition_episode(
        self,
        transitions: Sequence[tuple[PolicyObservation, Sequence[float], ShieldEvaluation | None]],
        *,
        task_instruction: str,
        label: EpisodeLabel = "success",
        seed: int | None = None,
    ) -> int:
        """Append raw ``(observation, action, optional evaluation)`` transitions as an episode."""
        if not transitions:
            raise ValueError("cannot record an empty transition sequence")
        task_idx = self._intern_task(task_instruction)
        ep_idx = len(self._episodes)
        rows: list[LeRobotFrameRow] = []
        interventions = 0
        safe_stopped = False
        total = len(transitions)
        n = len(self._joint_names)

        for local_idx, (obs, action, eval_res) in enumerate(transitions):
            verdict_code = 0
            if eval_res is not None:
                verdict_code = eval_res.verdict_code
                if eval_res.verdict != "allow":
                    interventions += 1
                if eval_res.verdict == "safe_stop":
                    safe_stopped = True
            wrist_ft = (
                obs.wrist_ft_force_n[0],
                obs.wrist_ft_force_n[1],
                obs.wrist_ft_force_n[2],
                obs.wrist_ft_torque_nm[0],
                obs.wrist_ft_torque_nm[1],
                obs.wrist_ft_torque_nm[2],
            )
            rows.append(
                LeRobotFrameRow(
                    episode_index=ep_idx,
                    frame_index=local_idx,
                    index=self._global_index,
                    timestamp=obs.timestamp_s,
                    task_index=task_idx,
                    observation_state=_pad_or_trim(obs.joint_positions_rad, n),
                    observation_velocity=_pad_or_trim(obs.joint_velocities_rad_s, n),
                    observation_effort=_pad_or_trim(obs.joint_torques_nm, n),
                    observation_wrist_ft=wrist_ft,
                    action=_pad_or_trim(action, n),
                    next_done=(local_idx == total - 1),
                    shield_verdict_code=verdict_code,
                )
            )
            self._global_index += 1

        meta = LeRobotEpisodeMeta(
            episode_index=ep_idx,
            task=task_instruction.strip() or "Execute robot trajectory.",
            length=len(rows),
            label=label,
            shield_interventions=interventions,
            safe_stop_triggered=safe_stopped,
            seed=seed,
        )
        self._episodes.append((meta, tuple(rows)))
        return ep_idx

    def flush(
        self,
        output_dir: str | Path,
        *,
        write_parquet: bool = True,
    ) -> LeRobotExportSummary:
        """Write deterministic LeRobot v2.1 ``meta/`` + ``data/`` directory tree to disk."""
        root = Path(output_dir)
        meta_dir = root / "meta"
        meta_dir.mkdir(parents=True, exist_ok=True)

        use_parquet = write_parquet and is_pyarrow_available()
        pa_mod: Any = importlib.import_module("pyarrow") if use_parquet else None
        pq_mod: Any = importlib.import_module("pyarrow.parquet") if use_parquet else None

        all_rows: list[LeRobotFrameRow] = []
        for ep_meta, ep_rows in self._episodes:
            chunk_idx = ep_meta.episode_index // self._chunks_size
            chunk_dir = root / "data" / f"chunk-{chunk_idx:03d}"
            chunk_dir.mkdir(parents=True, exist_ok=True)

            jsonl_path = chunk_dir / f"episode_{ep_meta.episode_index:06d}.jsonl"
            row_dicts = [r.to_dict() for r in ep_rows]
            jsonl_lines = [json.dumps(d, separators=(",", ":"), sort_keys=True) for d in row_dicts]
            jsonl_path.write_text("\n".join(jsonl_lines) + "\n", encoding="utf-8")

            if use_parquet and pa_mod is not None and pq_mod is not None:
                pq_path = chunk_dir / f"episode_{ep_meta.episode_index:06d}.parquet"
                table = pa_mod.Table.from_pylist(row_dicts)
                pq_mod.write_table(table, pq_path)

            all_rows.extend(ep_rows)

        # meta/tasks.jsonl
        tasks_lines = [
            json.dumps({"task_index": idx, "task": task}, sort_keys=True)
            for task, idx in sorted(self._tasks.items(), key=lambda item: item[1])
        ]
        (meta_dir / "tasks.jsonl").write_text(
            ("\n".join(tasks_lines) + "\n") if tasks_lines else "",
            encoding="utf-8",
        )

        # meta/episodes.jsonl
        episodes_lines = [
            json.dumps(meta.to_dict(), sort_keys=True) for meta, _ in self._episodes
        ]
        (meta_dir / "episodes.jsonl").write_text(
            ("\n".join(episodes_lines) + "\n") if episodes_lines else "",
            encoding="utf-8",
        )

        # meta/stats.json
        stats_doc = _compute_feature_stats(all_rows, len(self._joint_names))
        (meta_dir / "stats.json").write_text(
            json.dumps(stats_doc, indent=2, sort_keys=True) + "\n",
            encoding="utf-8",
        )

        # meta/info.json
        dof = len(self._joint_names)
        names_list = list(self._joint_names)
        data_ext = "parquet" if use_parquet else "jsonl"
        data_path_tpl = (
            f"data/chunk-{{episode_chunk:03d}}/episode_{{episode_index:06d}}.{data_ext}"
        )
        info_doc: dict[str, object] = {
            "codebase_version": LEROBOT_CODEBASE_VERSION,
            "schema": "hiyelx.lerobot_dataset.v2_1",
            "robot_type": self._robot_type,
            "fps": self._fps,
            "total_episodes": len(self._episodes),
            "total_frames": len(all_rows),
            "total_tasks": len(self._tasks),
            "chunks_size": self._chunks_size,
            "data_path": data_path_tpl,
            "jsonl_path": "data/chunk-{episode_chunk:03d}/episode_{episode_index:06d}.jsonl",
            "parquet_written": use_parquet,
            "features": {
                "observation.state": {
                    "dtype": "float32",
                    "shape": [dof],
                    "names": names_list,
                },
                "observation.velocity": {
                    "dtype": "float32",
                    "shape": [dof],
                    "names": names_list,
                },
                "observation.effort": {
                    "dtype": "float32",
                    "shape": [dof],
                    "names": names_list,
                },
                "observation.wrist_ft": {
                    "dtype": "float32",
                    "shape": [6],
                    "names": ["fx_n", "fy_n", "fz_n", "tx_nm", "ty_nm", "tz_nm"],
                },
                "action": {
                    "dtype": "float32",
                    "shape": [dof],
                    "names": names_list,
                },
                "timestamp": {"dtype": "float32", "shape": [1], "names": None},
                "frame_index": {"dtype": "int64", "shape": [1], "names": None},
                "episode_index": {"dtype": "int64", "shape": [1], "names": None},
                "index": {"dtype": "int64", "shape": [1], "names": None},
                "task_index": {"dtype": "int64", "shape": [1], "names": None},
                "next.done": {"dtype": "bool", "shape": [1], "names": None},
                "shield.verdict_code": {"dtype": "int64", "shape": [1], "names": None},
            },
        }
        (meta_dir / "info.json").write_text(
            json.dumps(info_doc, indent=2, sort_keys=True) + "\n",
            encoding="utf-8",
        )

        success_eps = sum(1 for meta, _ in self._episodes if meta.label == "success")
        return LeRobotExportSummary(
            output_dir=str(root),
            codebase_version=LEROBOT_CODEBASE_VERSION,
            robot_type=self._robot_type,
            fps=self._fps,
            total_episodes=len(self._episodes),
            total_frames=len(all_rows),
            total_tasks=len(self._tasks),
            success_episodes=success_eps,
            edge_case_episodes=len(self._episodes) - success_eps,
            parquet_written=use_parquet,
            joint_names=self._joint_names,
        )


def export_synthetic_bundle_to_lerobot(
    bundle: SyntheticDatasetBundle,
    output_dir: str | Path,
    *,
    write_parquet: bool = True,
) -> LeRobotExportSummary:
    """Convert a HIYELX Forge ``SyntheticDatasetBundle`` into LeRobot v2.1 format."""
    if not bundle.episodes:
        raise ValueError("cannot export an empty SyntheticDatasetBundle")
    first = bundle.episodes[0]
    joint_names = first.joint_names or tuple(
        f"joint_{i}" for i in range(len(first.frames[0].joint_positions_rad))
    )
    recorder = LeRobotDatasetRecorder(
        robot_type=bundle.robot_id,
        joint_names=joint_names,
        fps=first.control_hz,
    )
    for ep in bundle.episodes:
        if not ep.frames:
            continue
        transitions: list[tuple[PolicyObservation, Sequence[float], ShieldEvaluation | None]] = []
        for frame in ep.frames:
            obs = PolicyObservation(
                timestamp_s=frame.timestamp_s,
                joint_names=ep.joint_names or joint_names,
                joint_positions_rad=frame.joint_positions_rad,
                joint_velocities_rad_s=frame.joint_velocities_rad_s,
                joint_torques_nm=frame.joint_torques_nm,
                wrist_ft_force_n=frame.wrist_ft_force_n,
                wrist_ft_torque_nm=frame.wrist_ft_torque_nm,
                contact_count=frame.contact_count,
                max_contact_force_n=frame.max_contact_force_n,
                task_instruction=ep.task_instruction,
            )
            transitions.append((obs, frame.action_target_rad, None))
        recorder.record_transition_episode(
            transitions,
            task_instruction=ep.task_instruction,
            label=ep.label,
            seed=ep.seed,
        )
    return recorder.flush(output_dir, write_parquet=write_parquet)


def validate_lerobot_dataset(dataset_dir: str | Path) -> LeRobotValidationReport:
    """Fail-closed structural & statistical integrity validator for LeRobot v2.1 datasets."""
    root = Path(dataset_dir)
    errors: list[str] = []
    meta_dir = root / "meta"
    info_path = meta_dir / "info.json"
    episodes_path = meta_dir / "episodes.jsonl"
    tasks_path = meta_dir / "tasks.jsonl"
    stats_path = meta_dir / "stats.json"

    for required in (info_path, episodes_path, tasks_path, stats_path):
        if not required.is_file():
            errors.append(f"missing required metadata file: {required.relative_to(root)}")

    if errors:
        return LeRobotValidationReport(
            dataset_dir=str(root),
            valid=False,
            codebase_version=None,
            total_episodes=0,
            total_frames=0,
            errors=tuple(errors),
        )

    try:
        info = cast(dict[str, object], json.loads(info_path.read_text(encoding="utf-8")))
    except Exception as err:
        return LeRobotValidationReport(
            dataset_dir=str(root),
            valid=False,
            codebase_version=None,
            total_episodes=0,
            total_frames=0,
            errors=(f"invalid meta/info.json: {err}",),
        )

    raw_ver = info.get("codebase_version")
    codebase_version: str | None = raw_ver if isinstance(raw_ver, str) else None
    if codebase_version != LEROBOT_CODEBASE_VERSION:
        errors.append(
            f"unsupported codebase_version {codebase_version!r} "
            f"(expected {LEROBOT_CODEBASE_VERSION!r})"
        )

    raw_ep_count = info.get("total_episodes")
    raw_frame_count = info.get("total_frames")
    raw_chunk_size = info.get("chunks_size", 1000)
    expected_ep_count = raw_ep_count if isinstance(raw_ep_count, int) else -1
    expected_frame_count = raw_frame_count if isinstance(raw_frame_count, int) else -1
    chunk_size = raw_chunk_size if isinstance(raw_chunk_size, int) and raw_chunk_size > 0 else 1000

    features = info.get("features")
    expected_dof = -1
    if isinstance(features, Mapping):
        feat_map = cast(Mapping[str, object], features)
        state_feat = feat_map.get("observation.state")
        if isinstance(state_feat, Mapping):
            shape = cast(Mapping[str, object], state_feat).get("shape")
            if isinstance(shape, list):
                shape_items = cast(list[object], shape)
                if len(shape_items) == 1 and isinstance(shape_items[0], int):
                    expected_dof = shape_items[0]
    if expected_dof <= 0:
        errors.append("meta/info.json missing valid features['observation.state'].shape")

    ep_lines = [
        line.strip()
        for line in episodes_path.read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    if len(ep_lines) != expected_ep_count:
        errors.append(
            f"meta/episodes.jsonl has {len(ep_lines)} entries, "
            f"expected total_episodes={expected_ep_count}"
        )

    counted_frames = 0
    for idx, line in enumerate(ep_lines):
        try:
            ep_doc = cast(dict[str, object], json.loads(line))
        except Exception as err:
            errors.append(f"invalid JSON in meta/episodes.jsonl line {idx + 1}: {err}")
            continue
        ep_index = ep_doc.get("episode_index")
        ep_len = ep_doc.get("length")
        if not isinstance(ep_index, int) or not isinstance(ep_len, int) or ep_len < 1:
            errors.append(f"invalid episode header at line {idx + 1}")
            continue
        chunk_idx = ep_index // chunk_size
        ep_file = root / "data" / f"chunk-{chunk_idx:03d}" / f"episode_{ep_index:06d}.jsonl"
        if not ep_file.is_file():
            errors.append(f"missing episode data file: {ep_file.relative_to(root)}")
            continue
        frame_lines = [
            fl.strip()
            for fl in ep_file.read_text(encoding="utf-8").splitlines()
            if fl.strip()
        ]
        if len(frame_lines) != ep_len:
            errors.append(
                f"{ep_file.name} has {len(frame_lines)} frames, header declares {ep_len}"
            )
        for f_idx, fline in enumerate(frame_lines):
            try:
                fdoc = cast(dict[str, object], json.loads(fline))
            except Exception as err:
                errors.append(f"invalid JSON in {ep_file.name}:{f_idx + 1}: {err}")
                break
            obs_state = fdoc.get("observation.state")
            act = fdoc.get("action")
            if (
                expected_dof > 0
                and (
                    not isinstance(obs_state, list)
                    or len(cast(list[object], obs_state)) != expected_dof
                    or not isinstance(act, list)
                    or len(cast(list[object], act)) != expected_dof
                )
            ):
                errors.append(
                    f"dimension mismatch in {ep_file.name}:{f_idx + 1} (expected {expected_dof})"
                )
                break
        counted_frames += len(frame_lines)

    if expected_frame_count >= 0 and counted_frames != expected_frame_count:
        errors.append(
            f"counted {counted_frames} frames on disk, "
            f"expected total_frames={expected_frame_count}"
        )

    try:
        stats_doc = cast(dict[str, object], json.loads(stats_path.read_text(encoding="utf-8")))
        for required_stat in ("observation.state", "action"):
            if required_stat not in stats_doc:
                errors.append(f"meta/stats.json missing key {required_stat!r}")
    except Exception as err:
        errors.append(f"invalid meta/stats.json: {err}")

    return LeRobotValidationReport(
        dataset_dir=str(root),
        valid=len(errors) == 0,
        codebase_version=codebase_version,
        total_episodes=len(ep_lines),
        total_frames=counted_frames,
        errors=tuple(errors),
    )


def _pad_or_trim(values: Sequence[float], length: int) -> tuple[float, ...]:
    vals = [round(float(v), 6) for v in values[:length]]
    while len(vals) < length:
        vals.append(0.0)
    return tuple(vals)


def _vector_stats(vectors: Sequence[Sequence[float]], dim: int) -> dict[str, object]:
    if not vectors:
        zeros = [0.0 for _ in range(dim)]
        return {"min": zeros, "max": zeros, "mean": zeros, "std": zeros, "count": [0]}
    n = len(vectors)
    mins = [float("inf")] * dim
    maxs = [float("-inf")] * dim
    sums = [0.0] * dim
    for vec in vectors:
        for i in range(dim):
            val = float(vec[i])
            if val < mins[i]:
                mins[i] = val
            if val > maxs[i]:
                maxs[i] = val
            sums[i] += val
    means = [s / n for s in sums]
    var_sums = [0.0] * dim
    for vec in vectors:
        for i in range(dim):
            diff = float(vec[i]) - means[i]
            var_sums[i] += diff * diff
    stds = [sqrt(vs / n) for vs in var_sums]
    return {
        "min": [round(v, 6) for v in mins],
        "max": [round(v, 6) for v in maxs],
        "mean": [round(v, 6) for v in means],
        "std": [round(v, 6) for v in stds],
        "count": [n],
    }


def _compute_feature_stats(
    rows: Sequence[LeRobotFrameRow],
    dof: int,
) -> dict[str, object]:
    return {
        "observation.state": _vector_stats([r.observation_state for r in rows], dof),
        "observation.velocity": _vector_stats([r.observation_velocity for r in rows], dof),
        "observation.effort": _vector_stats([r.observation_effort for r in rows], dof),
        "observation.wrist_ft": _vector_stats([r.observation_wrist_ft for r in rows], 6),
        "action": _vector_stats([r.action for r in rows], dof),
    }
