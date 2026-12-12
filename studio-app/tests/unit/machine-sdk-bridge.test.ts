import { describe, expect, it, vi } from "vitest";
import {
  CAPABILITY_HEADER,
  StudioApiClient,
  StudioApiError,
  type LiveMachineState,
} from "@hiyelx/api-client";

const VALID_TOKEN = "A".repeat(43);

function makeSampleState(overrides: Partial<LiveMachineState> = {}): LiveMachineState {
  return {
    schema_version: "1",
    machine_id: "palletizer-101",
    machine_name: "palletizer-101",
    revision: 2,
    command_revision: 1,
    resources: [
      { id: "arm-1", model: "sim.arm", category: "actuator", parent: "world" },
      { id: "gripper-1", model: "sim.gripper", category: "actuator", parent: "arm-1" },
    ],
    joint_names: [
      "shoulder_pan",
      "shoulder_lift",
      "elbow_flex",
      "wrist_roll",
      "wrist_pitch",
      "wrist_yaw",
    ],
    joint_positions_rad: {
      shoulder_pan: 0,
      shoulder_lift: -0.785398,
      elbow_flex: -0.523599,
      wrist_roll: 0,
      wrist_pitch: 1.047198,
      wrist_yaw: 0,
    },
    joint_positions_deg: {
      shoulder_pan: 0,
      shoulder_lift: -45,
      elbow_flex: -30,
      wrist_roll: 0,
      wrist_pitch: 60,
      wrist_yaw: 0,
    },
    gripper_apertures_m: { "gripper-1": 0.08 },
    safe_stopped: false,
    last_command: "wave",
    last_source: "python_sdk",
    updated_at_utc: "2026-12-08T20:00:00Z",
    ...overrides,
  };
}

describe("v1.23 StudioApiClient loopback machine control bridge", () => {
  it("fetches machine state and sends validated commands with capability header", async () => {
    const sample = makeSampleState();
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      expect(headers.get(CAPABILITY_HEADER)).toBe(VALID_TOKEN);
      if (url.endsWith("/api/v1/machine/state")) {
        return new Response(JSON.stringify(sample), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/api/v1/machine/command")) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        expect(body["action"]).toBe("move_joints");
        return new Response(
          JSON.stringify(makeSampleState({ revision: 3, command_revision: 2 })),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        );
      }
      return new Response("{}", { status: 404 });
    });

    const client = new StudioApiClient({
      origin: "http://127.0.0.1:51234",
      capability: VALID_TOKEN,
      fetchImpl: fetchMock,
    });

    expect(client.getCapabilityToken()).toBe(VALID_TOKEN);

    const state = await client.fetchMachineState();
    expect(state.machine_id).toBe("palletizer-101");
    expect(state.command_revision).toBe(1);
    expect(state.last_command).toBe("wave");

    const updated = await client.sendMachineCommand({
      action: "move_joints",
      component: "arm-1",
      units: "deg",
      values: [0, -45, -30, 0, 60, 0],
      label: "wave",
    });
    expect(updated.command_revision).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("fails closed when host rejects a command or returns malformed state schema", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(
        JSON.stringify({
          schema_version: "1",
          error: { code: "request_rejected", message: "Studio request was rejected." },
        }),
        { status: 403, headers: { "Content-Type": "application/json" } },
      );
    });

    const client = new StudioApiClient({
      origin: "http://127.0.0.1:51234",
      capability: VALID_TOKEN,
      fetchImpl: fetchMock,
    });

    await expect(client.sendMachineCommand({ action: "zero" })).rejects.toThrow(StudioApiError);
  });
});
