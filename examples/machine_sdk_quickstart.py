"""HIYELX Pre-Seed Quickstart — Drive an Arm + Frame-Mounted Gripper via hiyelx.Machine.

Usage:
  1) Offline in-process against a robot.yaml / hiyelx.yaml file:
     uv run python examples/machine_sdk_quickstart.py ./my-arm/hiyelx.yaml resources
     uv run python examples/machine_sdk_quickstart.py ./my-arm/hiyelx.yaml move

  2) Live against HIYELX Studio's 3D Scene over 127.0.0.1 loopback:
     uv run python examples/machine_sdk_quickstart.py \\
       http://127.0.0.1:8765 wave --api-key api-key.json
"""

from __future__ import annotations

import argparse
import asyncio
from pathlib import Path

from hiyelx import Machine


async def run_command(target: str, verb: str, api_key_file: Path | None) -> None:
    async with await Machine.connect(target, api_key_file=api_key_file) as machine:
        details = await machine.resource_details()
        if verb == "resources":
            for item in details:
                print(f"  {item.id:16s} model={item.model:16s} frame_parent={item.parent}")
            print("  controllable_frames:", await machine.motion.frames())
            return

        arm_info = next(
            (r for r in details if "arm" in r.model or r.category == "actuator"),
            None,
        )
        gripper_info = next((r for r in details if "gripper" in r.model), None)

        if verb == "wave" and arm_info is not None:
            arm = machine.arm(arm_info.id)
            joints = await arm.joint_positions()
            pose = ([0.0, -35.0, -25.0, 0.0, 45.0, 0.0])[: max(1, len(joints) or 6)]
            await arm.move_joints(pose, label="quickstart-wave")
            print(f"Moved {arm_info.id} to wave pose (deg): {pose}")
        elif verb == "move":
            frames = await machine.motion.frames()
            target_frame = (
                gripper_info.id
                if gripper_info is not None and gripper_info.id in frames
                else (frames[-1] if frames else "tool0")
            )
            state = await machine.motion.move_to(0.32, 0.05, 0.38, frame=target_frame)
            print(f"Frame-aware move completed: frame={target_frame} rev={state.revision}")
        elif verb == "zero" and arm_info is not None:
            await machine.arm(arm_info.id).zero()
            print(f"Returned {arm_info.id} to zero pose.")
        elif verb == "stop":
            await machine.safe_stop()
            print("Triggered deterministic safe_stop().")
        else:
            raise SystemExit(f"Unsupported verb '{verb}' for available machine resources.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Drive a HIYELX machine via hiyelx.Machine.")
    parser.add_argument("target", help="Path to robot.yaml OR http://127.0.0.1:<port>")
    parser.add_argument(
        "verb",
        nargs="?",
        default="resources",
        choices=("resources", "wave", "move", "zero", "stop"),
    )
    parser.add_argument(
        "--api-key",
        type=Path,
        default=None,
        help="Path to Studio api-key.json when connecting to http://127.0.0.1:<port>",
    )
    args = parser.parse_args()
    asyncio.run(run_command(args.target, args.verb, args.api_key))


if __name__ == "__main__":
    main()
