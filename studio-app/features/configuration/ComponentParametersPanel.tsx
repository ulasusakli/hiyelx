import { Plus, Sliders } from "lucide-react";
import type { RobotConfig } from "@hiyelx/config-engine";
import type { ComponentCatalogProfile } from "@hiyelx/workspace-engine";

interface ComponentParametersPanelProps {
  readonly component: RobotConfig["components"][number];
  readonly profile: ComponentCatalogProfile | null;
  readonly onUpdateSetting: (key: string, value: unknown) => void;
}

type ParameterGroupId = "identity" | "limits" | "dynamics" | "runtime";

interface ParameterMeta {
  readonly label: string;
  readonly unit?: string;
  readonly step?: number;
  readonly group: ParameterGroupId;
  readonly order: number;
}

const GROUP_TITLES: Record<ParameterGroupId, string> = {
  identity: "Profile & Interface",
  limits: "Limits & Geometry",
  dynamics: "Dynamics & Sampling",
  runtime: "Runtime & Custom",
};

const GROUP_ORDER: readonly ParameterGroupId[] = ["identity", "limits", "dynamics", "runtime"];

const PARAMETER_CATALOG: Readonly<Record<string, ParameterMeta>> = {
  // 1. Profile & Interface
  profile: { label: "Profile", group: "identity", order: 10 },
  "arm-model": { label: "Arm Model", group: "identity", order: 11 },
  axis: { label: "Joint Axis", group: "identity", order: 12 },
  port: { label: "Serial / Bus Port", group: "identity", order: 13 },
  baud_rate: { label: "Baud Rate", unit: "bps", step: 100, group: "identity", order: 14 },
  motor_id: { label: "Motor ID", step: 1, group: "identity", order: 15 },
  frame_id: { label: "Frame ID", group: "identity", order: 16 },
  encoding: { label: "Encoding", group: "identity", order: 17 },

  // 2. Limits & Geometry
  min_angle_deg: { label: "Min Angle", unit: "deg", step: 1, group: "limits", order: 20 },
  max_angle_deg: { label: "Max Angle", unit: "deg", step: 1, group: "limits", order: 21 },
  min_position_rad: { label: "Min Position", unit: "rad", step: 0.05, group: "limits", order: 22 },
  max_position_rad: { label: "Max Position", unit: "rad", step: 0.05, group: "limits", order: 23 },
  home_rad: { label: "Home Pose", unit: "rad", step: 0.05, group: "limits", order: 24 },
  min_aperture_m: { label: "Min Aperture", unit: "m", step: 0.005, group: "limits", order: 25 },
  max_aperture_m: { label: "Max Aperture", unit: "m", step: 0.005, group: "limits", order: 26 },
  min_range_m: { label: "Min Range", unit: "m", step: 0.05, group: "limits", order: 27 },
  max_range_m: { label: "Max Range", unit: "m", step: 0.1, group: "limits", order: 28 },
  fov_deg: { label: "Field of View", unit: "deg", step: 1, group: "limits", order: 29 },
  width_px: { label: "Width", unit: "px", step: 16, group: "limits", order: 30 },
  height_px: { label: "Height", unit: "px", step: 16, group: "limits", order: 31 },
  resolution_cpr: { label: "Resolution", unit: "CPR", step: 64, group: "limits", order: 32 },

  // 3. Dynamics & Sampling
  max_speed_deg_per_s: {
    label: "Max Speed",
    unit: "deg/s",
    step: 5,
    group: "dynamics",
    order: 40,
  },
  max_velocity_rad_s: {
    label: "Max Velocity",
    unit: "rad/s",
    step: 0.1,
    group: "dynamics",
    order: 41,
  },
  max_rpm: { label: "Max Speed", unit: "RPM", step: 10, group: "dynamics", order: 42 },
  speed: { label: "Speed Scale", unit: "×", step: 0.1, group: "dynamics", order: 43 },
  max_torque_nm: { label: "Max Torque", unit: "Nm", step: 0.5, group: "dynamics", order: 44 },
  max_force_n: { label: "Max Force", unit: "N", step: 1, group: "dynamics", order: 45 },
  gear_ratio: { label: "Gear Ratio", step: 0.5, group: "dynamics", order: 46 },
  sample_rate_hz: { label: "Sample Rate", unit: "Hz", step: 5, group: "dynamics", order: 47 },
  scan_rate_hz: { label: "Scan Rate", unit: "Hz", step: 1, group: "dynamics", order: 48 },
  fps: { label: "Frame Rate", unit: "FPS", step: 1, group: "dynamics", order: 49 },

  // 4. Runtime & Flags
  "simulate-time": { label: "Simulate Time", group: "runtime", order: 60 },
  gravity_compensation: { label: "Gravity Comp.", group: "runtime", order: 61 },
};

function formatFallbackLabel(key: string): string {
  return key
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function resolveMeta(key: string): ParameterMeta {
  const known = PARAMETER_CATALOG[key];
  if (known) return known;
  const lower = key.toLowerCase();
  if (
    lower.includes("min_") ||
    lower.includes("max_") ||
    lower.includes("limit") ||
    lower.includes("angle") ||
    lower.includes("range") ||
    lower.includes("aperture") ||
    lower.includes("fov") ||
    lower.includes("width") ||
    lower.includes("height") ||
    lower.includes("offset") ||
    lower.includes("home_")
  ) {
    return { label: formatFallbackLabel(key), group: "limits", order: 39 };
  }
  if (
    lower.includes("speed") ||
    lower.includes("vel") ||
    lower.includes("accel") ||
    lower.includes("torque") ||
    lower.includes("force") ||
    lower.includes("rate") ||
    lower.includes("hz") ||
    lower.includes("fps") ||
    lower.includes("rpm") ||
    lower.includes("gear") ||
    lower.includes("damping") ||
    lower.includes("stiffness") ||
    lower.includes("gain")
  ) {
    return { label: formatFallbackLabel(key), group: "dynamics", order: 59 };
  }
  if (
    lower.includes("port") ||
    lower.includes("host") ||
    lower.includes("ip") ||
    lower.includes("device") ||
    lower.includes("bus") ||
    lower.includes("frame") ||
    lower.includes("axis") ||
    lower.includes("model") ||
    lower.includes("profile") ||
    lower.includes("topic") ||
    lower.endsWith("_id")
  ) {
    return { label: formatFallbackLabel(key), group: "identity", order: 19 };
  }
  return { label: formatFallbackLabel(key), group: "runtime", order: 80 };
}

function parseDefaultValue(raw: string, typeHint: string): unknown {
  const trimmed = raw.trim();
  if (typeHint === "boolean") return trimmed === "true";
  if (typeHint === "number" || typeHint === "integer") {
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : 0;
  }
  return trimmed.replace(/^["']|["']$/g, "");
}

export function ComponentParametersPanel({
  component,
  profile,
  onUpdateSetting,
}: ComponentParametersPanelProps) {
  const docParamByKey = new Map(
    (profile?.documentation?.parameters ?? []).map((p) => [p.key, p]),
  );

  const entries = Object.entries(component.settings);
  const grouped = new Map<
    ParameterGroupId,
    { readonly key: string; readonly value: unknown; readonly meta: ParameterMeta }[]
  >();

  for (const [key, value] of entries) {
    const meta = resolveMeta(key);
    const list = grouped.get(meta.group) ?? [];
    list.push({ key, value, meta });
    grouped.set(meta.group, list);
  }

  for (const list of grouped.values()) {
    list.sort((a, b) => a.meta.order - b.meta.order || a.key.localeCompare(b.key));
  }

  const orderedGroups = GROUP_ORDER.filter((g) => (grouped.get(g)?.length ?? 0) > 0);
  const missingDocParams = (profile?.documentation?.parameters ?? []).filter(
    (param) => !(param.key in component.settings),
  );

  return (
    <div
      aria-label="Component structured parameters"
      className="space-y-3 rounded-2xl border border-slate-200/90 bg-slate-50/70 p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-900">
          <Sliders className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
          01 · Parameters
        </span>
        <span className="rounded-full bg-white px-2 py-0.5 font-mono text-[10px] font-medium text-slate-600 ring-1 ring-slate-200/80">
          {entries.length} {entries.length === 1 ? "field" : "fields"}
        </span>
      </div>

      {entries.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-200 bg-white/80 px-3 py-2 text-[11px] text-slate-500">
          No parameters configured yet. Add a recommended parameter below or author raw JSON in
          section 02.
        </p>
      ) : (
        <div className="space-y-3">
          {orderedGroups.map((groupId) => {
            const items = grouped.get(groupId) ?? [];
            return (
              <div key={groupId} className="space-y-1.5">
                <p className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-400 uppercase">
                  {GROUP_TITLES[groupId]}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {items.map(({ key, value, meta }) => {
                    const doc = docParamByKey.get(key);
                    const inputId = `comp-param-${key}`;

                    if (typeof value === "boolean") {
                      return (
                        <div
                          key={key}
                          title={doc?.description}
                          className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-2"
                        >
                          <span className="truncate text-[10.5px] font-semibold text-slate-700">
                            {meta.label}
                          </span>
                          <button
                            type="button"
                            role="switch"
                            aria-label={meta.label}
                            aria-checked={value}
                            onClick={() => onUpdateSetting(key, !value)}
                            className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold transition ${
                              value
                                ? "bg-blue-600 text-white"
                                : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                            }`}
                          >
                            {value ? "true" : "false"}
                          </button>
                        </div>
                      );
                    }

                    if (typeof value === "number") {
                      return (
                        <div
                          key={key}
                          title={doc?.description}
                          className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <label
                              htmlFor={inputId}
                              className="truncate text-[10px] font-semibold text-slate-600"
                            >
                              {meta.label}
                            </label>
                            {meta.unit && (
                              <span className="font-mono text-[9px] text-slate-400">
                                {meta.unit}
                              </span>
                            )}
                          </div>
                          <input
                            id={inputId}
                            type="number"
                            step={meta.step ?? "any"}
                            value={value}
                            onChange={(event) => {
                              const parsed = Number(event.target.value);
                              if (Number.isFinite(parsed)) {
                                onUpdateSetting(key, parsed);
                              }
                            }}
                            className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
                          />
                        </div>
                      );
                    }

                    if (typeof value === "string") {
                      return (
                        <div
                          key={key}
                          title={doc?.description}
                          className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5"
                        >
                          <label
                            htmlFor={inputId}
                            className="block truncate text-[10px] font-semibold text-slate-600"
                          >
                            {meta.label}
                          </label>
                          <input
                            id={inputId}
                            type="text"
                            value={value}
                            onChange={(event) => onUpdateSetting(key, event.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
                          />
                        </div>
                      );
                    }

                    return (
                      <div
                        key={key}
                        title={doc?.description}
                        className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5"
                      >
                        <p className="truncate text-[10px] font-semibold text-slate-600">
                          {meta.label}
                        </p>
                        <p className="mt-1 truncate font-mono text-[10px] text-slate-400">
                          Nested · Edit in JSON
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Optional 1-Click Add for Undefaulted Documented Parameters */}
      {missingDocParams.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-200/70 pt-2">
          <span className="font-mono text-[9.5px] font-semibold text-slate-400 uppercase">
            Add Field:
          </span>
          {missingDocParams.map((param) => (
            <button
              key={param.key}
              type="button"
              title={param.description}
              onClick={() =>
                onUpdateSetting(param.key, parseDefaultValue(param.defaultValue, param.type))
              }
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 font-mono text-[10px] text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
            >
              <Plus className="h-2.5 w-2.5" aria-hidden="true" />
              {param.key}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
