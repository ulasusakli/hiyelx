import { Activity, ShieldCheck, Sliders, Sparkles, Trash2 } from "lucide-react";
import type { ForgeControllerPayload, ForgeSimulationState } from "@hiyelx/api-client";
import type { PhysicsEngine } from "@hiyelx/config-engine";
import type { ForgeKernelStatus } from "../configuration/simulationEngines.ts";
import type { StageCameraPreset } from "./WebGLRobotStage.tsx";

export interface ForgePhysicsTuning {
  readonly gravityZ: number;
  readonly substepHz: 250 | 500 | 1000;
  readonly floorFriction: number;
  readonly sensorNoiseEnabled: boolean;
}

export interface JointTorqueRow {
  readonly name: string;
  readonly torqueNm: number;
  readonly maxTorqueNm: number;
  readonly saturated: boolean;
}

interface ForgePhysicsPanelProps {
  readonly physicsEngine: PhysicsEngine;
  readonly onChangePhysicsEngine: (engine: PhysicsEngine) => void;
  readonly forgeKernelStatus: ForgeKernelStatus | null;
  readonly forgeState: ForgeSimulationState | null;
  readonly physicsTuning: ForgePhysicsTuning;
  readonly onChangePhysicsTuning: (patch: Partial<ForgePhysicsTuning>) => void;
  readonly controller: ForgeControllerPayload;
  readonly onChangeController: (patch: Partial<ForgeControllerPayload>) => void;
  readonly showContactForces: boolean;
  readonly onToggleContactForces: () => void;
  readonly contactCount: number;
  readonly jointTorqueRows: readonly JointTorqueRow[];
  readonly streamHz: 15 | 20 | 30;
  readonly onChangeStreamHz: (hz: 15 | 20 | 30) => void;
  readonly camera: StageCameraPreset;
  readonly onChangeCamera: (preset: StageCameraPreset) => void;
  readonly orbitYawDeg: number;
  readonly onChangeOrbitYawDeg: (deg: number) => void;
  readonly obstacleCount: number;
  readonly onClearObstacles: () => void;
  readonly sampleCount: number;
  readonly ringCapacity: number;
  readonly droppedCount: number;
  readonly imuConnected: boolean;
  readonly frontRangeM: number;
}

const STREAM_HZ_OPTIONS = [15, 20, 30] as const;
const SUBSTEP_OPTIONS = [250, 500, 1000] as const;

const CAMERA_LABELS: Record<StageCameraPreset, string> = {
  iso: "Iso 3D",
  front: "Ön (XZ)",
  side: "Yan (YZ)",
  top: "Üst (XY)",
};

const CONTROLLER_OPTIONS: readonly {
  readonly id: ForgeControllerPayload["architecture"];
  readonly label: string;
  readonly formula: string;
}[] = [
  {
    id: "computed_torque",
    label: "Computed Torque",
    formula: "M(q)(ω²e + 2ωė) + C + G",
  },
  {
    id: "pid_ff",
    label: "PID + G(q)",
    formula: "Kp·e + Ki∫e + Kd·ė + G(q)",
  },
  {
    id: "impedance",
    label: "Impedance",
    formula: "K_s·e + D_d·ė + G(q)",
  },
];

export function ForgePhysicsPanel({
  physicsEngine,
  onChangePhysicsEngine,
  forgeKernelStatus,
  forgeState,
  physicsTuning,
  onChangePhysicsTuning,
  controller,
  onChangeController,
  showContactForces,
  onToggleContactForces,
  contactCount,
  jointTorqueRows,
  streamHz,
  onChangeStreamHz,
  camera,
  onChangeCamera,
  orbitYawDeg,
  onChangeOrbitYawDeg,
  obstacleCount,
  onClearObstacles,
  sampleCount,
  ringCapacity,
  droppedCount,
  imuConnected,
  frontRangeM,
}: ForgePhysicsPanelProps) {
  const isForge = physicsEngine === "mujoco";
  const wristFt = forgeState?.wrist_ft ?? null;

  return (
    <div className="space-y-3.5">
      {/* 1. Workspace Physics Engine Selector (Synced with Workspace Settings) */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="sim-physics-engine" className="text-[11px] font-semibold text-slate-700">
            Workspace Physics Engine
          </label>
          <span className="font-mono text-[9.5px] text-slate-400">
            Synced with Workspace Settings
          </span>
        </div>
        <select
          id="sim-physics-engine"
          aria-label="Simulation physics engine"
          value={physicsEngine === "mujoco" ? "mujoco" : "kinematic"}
          onChange={(event) => onChangePhysicsEngine(event.target.value as PhysicsEngine)}
          className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-[11.5px] font-medium text-slate-900 outline-none hover:border-slate-300"
        >
          <option value="kinematic">HIYELX Pulse · Fast Kinematic (50 Hz)</option>
          <option value="mujoco">HIYELX Forge · MuJoCo 3D Physics (500 Hz)</option>
        </select>
      </div>

      {/* 2. HIYELX Forge Local Kernel Card, Solver Controls & Contact Force Overlay */}
      {isForge && (
        <div
          aria-label="HIYELX Forge physics kernel status"
          className="space-y-2.5 rounded-xl border border-indigo-200/80 bg-indigo-50/45 p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold text-indigo-900 uppercase">
              <Sparkles className="h-3 w-3 text-indigo-600" aria-hidden="true" />
              HIYELX Forge Kernel
            </span>
            <span
              className={`rounded-full px-2 py-0.5 font-mono text-[9.5px] font-semibold ${
                forgeKernelStatus?.available
                  ? "bg-emerald-100 text-emerald-800"
                  : forgeKernelStatus?.available === false
                    ? "bg-amber-100 text-amber-800"
                    : "bg-white text-indigo-700 ring-1 ring-indigo-200"
              }`}
            >
              {forgeKernelStatus?.available
                ? `Active · v${forgeKernelStatus.version ?? "3+"}`
                : forgeKernelStatus?.available === false
                  ? "Install Required"
                  : "Local Host Ready"}
            </span>
          </div>

          {forgeKernelStatus?.available === false && (
            <code className="block rounded-lg bg-white px-2 py-1 font-mono text-[10px] text-amber-900 ring-1 ring-amber-200">
              {forgeKernelStatus.installCommand ?? "uv add 'hiyelx[mujoco]'"}
            </code>
          )}

          {/* Physics Solver Sub-Step & Environment Parameters */}
          <div className="grid grid-cols-2 gap-2 pt-0.5">
            <label className="rounded-lg border border-indigo-100 bg-white px-2 py-1.5">
              <div className="flex justify-between font-mono text-[9.5px] text-slate-500">
                <span>Gravity Z</span>
                <span className="font-semibold text-slate-800">
                  {physicsTuning.gravityZ.toFixed(2)}
                </span>
              </div>
              <input
                aria-label="Forge gravity Z"
                type="range"
                min={-15}
                max={0}
                step={0.1}
                value={physicsTuning.gravityZ}
                onChange={(e) => onChangePhysicsTuning({ gravityZ: Number(e.target.value) })}
                className="mt-1 w-full accent-indigo-600"
              />
            </label>
            <label className="rounded-lg border border-indigo-100 bg-white px-2 py-1.5">
              <div className="flex justify-between font-mono text-[9.5px] text-slate-500">
                <span>Friction μ</span>
                <span className="font-semibold text-slate-800">
                  {physicsTuning.floorFriction.toFixed(2)}
                </span>
              </div>
              <input
                aria-label="Forge floor friction"
                type="range"
                min={0.1}
                max={2.0}
                step={0.05}
                value={physicsTuning.floorFriction}
                onChange={(e) => onChangePhysicsTuning({ floorFriction: Number(e.target.value) })}
                className="mt-1 w-full accent-indigo-600"
              />
            </label>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[10.5px] font-medium text-slate-700">Sub-Step Rate</span>
            <div className="inline-flex gap-1">
              {SUBSTEP_OPTIONS.map((hz) => (
                <button
                  key={hz}
                  type="button"
                  aria-pressed={physicsTuning.substepHz === hz}
                  onClick={() => onChangePhysicsTuning({ substepHz: hz })}
                  className={`rounded-md px-1.5 py-0.5 font-mono text-[9.5px] font-semibold transition ${
                    physicsTuning.substepHz === hz
                      ? "bg-indigo-600 text-white"
                      : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
                  }`}
                >
                  {hz}Hz
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-indigo-100/80 pt-2">
            <span className="text-[10.5px] font-medium text-slate-700">
              Contact Force Vectors ({contactCount})
            </span>
            <button
              type="button"
              role="switch"
              aria-label="Toggle contact force vectors"
              aria-checked={showContactForces}
              onClick={onToggleContactForces}
              className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold transition ${
                showContactForces
                  ? "bg-indigo-600 text-white"
                  : "bg-white text-slate-500 ring-1 ring-slate-200"
              }`}
            >
              {showContactForces ? "ON" : "OFF"}
            </button>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[10.5px] font-medium text-slate-700">
              Realistic Sensor Noise
            </span>
            <button
              type="button"
              role="switch"
              aria-label="Toggle realistic sensor noise"
              aria-checked={physicsTuning.sensorNoiseEnabled}
              onClick={() =>
                onChangePhysicsTuning({ sensorNoiseEnabled: !physicsTuning.sensorNoiseEnabled })
              }
              className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold transition ${
                physicsTuning.sensorNoiseEnabled
                  ? "bg-indigo-600 text-white"
                  : "bg-white text-slate-500 ring-1 ring-slate-200"
              }`}
            >
              {physicsTuning.sensorNoiseEnabled ? "ON" : "IDEAL"}
            </button>
          </div>

          {forgeState?.real_time_factor != null && (
            <div className="flex items-center justify-between border-t border-indigo-100/80 pt-1.5 font-mono text-[10px] text-indigo-800">
              <span>Real-Time Factor</span>
              <span className="font-semibold">{forgeState.real_time_factor.toFixed(1)}× CPU</span>
            </div>
          )}
        </div>
      )}

      {/* 3. Real Dynamics Control Architecture (Computed Torque / PID+G(q) / Impedance) */}
      <div
        aria-label="Forge closed-loop dynamics controller"
        className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5"
      >
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold text-slate-800">
            <Activity className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
            Control Law
          </span>
          <span className="font-mono text-[9.5px] text-slate-400">
            {isForge ? "MuJoCo M(q)" : "Kinematic"}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-1">
          {CONTROLLER_OPTIONS.map((opt) => {
            const active = controller.architecture === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                title={opt.formula}
                onClick={() => onChangeController({ architecture: opt.id })}
                className={`rounded-lg border px-1.5 py-1.5 text-[10px] font-semibold transition ${
                  active
                    ? "border-blue-600 bg-blue-600 text-white"
                    : "border-slate-200 bg-white text-slate-600 hover:border-blue-300"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="rounded-lg border border-slate-200 bg-white px-2 py-1">
            <div className="flex justify-between font-mono text-[9.5px] text-slate-500">
              <span>Kp Scale</span>
              <span className="font-semibold text-blue-700">
                {(controller.kp_scale ?? 1.0).toFixed(2)}×
              </span>
            </div>
            <input
              aria-label="Controller Kp scale"
              type="range"
              min={0.3}
              max={2.5}
              step={0.1}
              value={controller.kp_scale ?? 1.0}
              onChange={(e) => onChangeController({ kp_scale: Number(e.target.value) })}
              className="mt-0.5 w-full accent-blue-600"
            />
          </label>
          <label className="rounded-lg border border-slate-200 bg-white px-2 py-1">
            <div className="flex justify-between font-mono text-[9.5px] text-slate-500">
              <span>Kd Scale</span>
              <span className="font-semibold text-blue-700">
                {(controller.kd_scale ?? 1.0).toFixed(2)}×
              </span>
            </div>
            <input
              aria-label="Controller Kd scale"
              type="range"
              min={0.2}
              max={2.5}
              step={0.1}
              value={controller.kd_scale ?? 1.0}
              onChange={(e) => onChangeController({ kd_scale: Number(e.target.value) })}
              className="mt-0.5 w-full accent-blue-600"
            />
          </label>
        </div>

        <label className="flex items-center justify-between text-[10.5px] text-slate-700">
          <span>Gravity Comp G(q)</span>
          <input
            type="checkbox"
            checked={controller.gravity_compensation ?? true}
            onChange={(e) => onChangeController({ gravity_compensation: e.target.checked })}
            className="accent-blue-600"
          />
        </label>
      </div>

      {/* 4. 6-Axis Wrist Force/Torque HUD (Live from Forge tool0_flange) */}
      {wristFt && (
        <div
          aria-label="6-axis wrist force torque sensor"
          className="space-y-1.5 rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-2.5"
        >
          <div className="flex items-center justify-between text-[10.5px]">
            <span className="inline-flex items-center gap-1 font-semibold text-emerald-900">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              Wrist F/T (tool0)
            </span>
            <span className="font-mono text-[9.5px] text-emerald-700">6-Axis Live</span>
          </div>
          <div className="grid grid-cols-3 gap-1 font-mono text-[9.5px]">
            {(["Fx", "Fy", "Fz"] as const).map((lbl, i) => (
              <div
                key={lbl}
                className="rounded-md bg-white px-1.5 py-1 text-center ring-1 ring-emerald-200/70"
              >
                <span className="block text-[8.5px] text-slate-400">{lbl}</span>
                <span className="font-semibold text-slate-800">
                  {wristFt.force_xyz_n[i]!.toFixed(2)} N
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 5. Joint Torque Load Bars */}
      {jointTorqueRows.length > 0 && (
        <div
          aria-label="Joint torque utilization"
          className="space-y-1.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5"
        >
          <div className="flex items-center justify-between text-[10.5px]">
            <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
              <Sliders className="h-3 w-3 text-blue-600" aria-hidden="true" />
              Joint Torque Load
            </span>
            <span className="font-mono text-[9.5px] text-slate-400">
              {forgeState ? "Forge Nm" : "Est. Nm"}
            </span>
          </div>
          <div className="space-y-1.5">
            {jointTorqueRows.map((row) => {
              const pct = Math.min(
                100,
                Math.round((row.torqueNm / Math.max(0.1, row.maxTorqueNm)) * 100),
              );
              return (
                <div key={row.name} className="space-y-0.5">
                  <div className="flex items-center justify-between font-mono text-[10px]">
                    <span className="truncate text-slate-600">{row.name}</span>
                    <span
                      className={
                        row.saturated || pct >= 85
                          ? "font-semibold text-rose-600"
                          : "text-slate-700"
                      }
                    >
                      {row.torqueNm.toFixed(1)} / {row.maxTorqueNm.toFixed(0)} Nm
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                    <div
                      className={`h-full rounded-full transition-all ${
                        row.saturated || pct >= 85
                          ? "bg-rose-500"
                          : pct >= 60
                            ? "bg-amber-500"
                            : "bg-blue-600"
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 6. Visual Stream Rate & Camera Controls */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
          <span>Visual Stream Rate</span>
          <span className="font-mono text-[10.5px] text-slate-400">WebGL · 50 Hz</span>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {STREAM_HZ_OPTIONS.map((hz) => (
            <button
              key={hz}
              type="button"
              aria-pressed={streamHz === hz}
              onClick={() => onChangeStreamHz(hz)}
              className={`rounded-lg border py-1.5 font-mono text-[11px] font-medium transition ${
                streamHz === hz
                  ? "border-blue-500 bg-blue-50 text-blue-700"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              {hz} Hz
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
          <span>Camera Preset &amp; Orbit</span>
          <span className="font-mono text-[10.5px] text-slate-400">{orbitYawDeg}°</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {(["iso", "front", "side", "top"] as const).map((preset) => (
            <button
              key={preset}
              type="button"
              aria-pressed={camera === preset}
              onClick={() => onChangeCamera(preset)}
              className={`rounded-lg border py-1.5 text-[11px] font-medium transition ${
                camera === preset
                  ? "border-blue-500 bg-blue-50 text-blue-700"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              {CAMERA_LABELS[preset]}
            </button>
          ))}
        </div>
        <input
          id="sim-orbit-yaw"
          aria-label="Camera orbit yaw"
          type="range"
          min={-180}
          max={180}
          step={5}
          value={orbitYawDeg}
          onChange={(event) => onChangeOrbitYawDeg(Number(event.target.value))}
          className="w-full accent-blue-600"
        />
      </div>

      {obstacleCount > 0 && (
        <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
          <span>Scene Obstacles ({obstacleCount})</span>
          <button
            type="button"
            aria-label="Clear scene obstacles"
            onClick={onClearObstacles}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[10.5px] text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
          >
            <Trash2 className="h-3 w-3" aria-hidden="true" />
            Clear All
          </button>
        </div>
      )}

      {/* 7. Compact Telemetry Diagnostics Footer */}
      <div className="flex flex-col gap-2 border-t border-slate-100 pt-3 text-[11px]">
        <div className="flex items-center justify-between">
          <span className="text-slate-500">Ring Buffer</span>
          <span className="font-mono text-slate-700">
            {sampleCount} / {ringCapacity} (drop {droppedCount})
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-500">base_imu</span>
          <span
            className={`font-mono font-medium ${imuConnected ? "text-emerald-600" : "text-rose-600"}`}
          >
            {imuConnected ? "Online · 9.81 m/s²" : "Disconnected"}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-500">front_range</span>
          <span className="font-mono text-slate-700">{frontRangeM.toFixed(3)} m</span>
        </div>
      </div>
    </div>
  );
}
