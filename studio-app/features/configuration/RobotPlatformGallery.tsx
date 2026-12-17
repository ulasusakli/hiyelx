import {
  ArrowRight,
  BadgeCheck,
  Box,
  Cpu,
  Gauge,
  Layers,
  Plus,
  RefreshCw,
  Upload,
} from "lucide-react";
import {
  HIYELX_ROBOT_TEMPLATES,
  type RobotTemplateSpec,
} from "@hiyelx/workspace-engine";

function formatPlatformBadge(tpl: RobotTemplateSpec): string {
  if (tpl.id === "tpl-hiyelx-hera-m6") return "AMR + 6-DOF";
  if (tpl.id === "tpl-hiyelx-lagari-r2") return "DIFF-DRIVE AMR";
  if (tpl.id === "tpl-hiyelx-laocoon-b8") return "2×4-DOF BIMANUAL";
  if (tpl.id === "tpl-hiyelx-kouros-s5") return "5-DOF + JAW";
  return `${tpl.dofCount}-DOF ARM`;
}

export function RobotPlatformGallery({
  machineName,
  activeDesignRef,
  onBindPlatform,
  onOpenUrdfImport,
  onOpenHalComponents,
}: {
  readonly machineName: string;
  readonly activeDesignRef?: string | null;
  readonly onBindPlatform: (template: RobotTemplateSpec) => void;
  readonly onOpenUrdfImport: () => void;
  readonly onOpenHalComponents: () => void;
}) {
  const flagshipPlatforms = HIYELX_ROBOT_TEMPLATES.filter((t) => t.designRef !== null);

  return (
    <section
      aria-label="Robot Platform Binding Workbench"
      className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-6 py-6"
    >
      {/* Header Bar */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#e2e5e9] pb-4">
        <div>
          <p className="font-mono text-[10.5px] font-semibold tracking-[0.14em] text-slate-500 uppercase">
            02 · Robot Platform Binding
          </p>
          <h2 className="mt-1 text-lg font-semibold tracking-tight text-[#111317]">
            Bind a HIYELX robot platform to {machineName}
          </h2>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-600">
            Choose one of the 5 reference HIYELX platforms below to bind URDF kinematics, HAL
            actuators, sensor mounts, and a matching simulation cell in one step—or import your own
            URDF package.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenUrdfImport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#d6dbe2] bg-white px-3 py-1.5 text-xs font-semibold text-[#111317] transition hover:border-[#111317]"
          >
            <Upload className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
            Import Custom URDF / ZIP
          </button>
          <button
            type="button"
            onClick={onOpenHalComponents}
            className="inline-flex items-center gap-1.5 rounded-lg border border-transparent px-2.5 py-1.5 text-xs font-medium text-slate-500 transition hover:bg-white hover:text-[#111317]"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add HAL Component
          </button>
        </div>
      </div>

      {/* 5 Flagship HIYELX Robot Platform Spec Cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
        {flagshipPlatforms.map((tpl) => {
          const specs = tpl.mechanicalSpecs;
          const isBound = Boolean(activeDesignRef && tpl.designRef === activeDesignRef);
          const primaryMetricLabel = specs?.reachMm ? "REACH" : "MAX SPEED";
          const primaryMetricValue = specs?.reachMm
            ? `${specs.reachMm} mm`
            : specs?.maxSpeedMps
              ? `${specs.maxSpeedMps.toFixed(1)} m/s`
              : "—";
          const secondaryMetricLabel = specs?.repeatabilityMm
            ? "REPEATABILITY"
            : specs?.maxSpeedMps
              ? "BASE SPEED"
              : "DOF";
          const secondaryMetricValue = specs?.repeatabilityMm
            ? `±${specs.repeatabilityMm} mm`
            : specs?.maxSpeedMps
              ? `${specs.maxSpeedMps.toFixed(1)} m/s`
              : `${tpl.dofCount}-DOF`;

          return (
            <article
              key={tpl.id}
              aria-label={`Robot platform ${tpl.name}`}
              className={`flex flex-col justify-between rounded-xl border bg-white p-4 transition ${
                isBound
                  ? "border-[#111317] ring-1 ring-[#111317]"
                  : "border-[#e2e5e9] hover:border-slate-400"
              }`}
            >
              <div>
                {/* Top Plate: Title + Class Pill */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h3 className="truncate text-sm font-semibold tracking-tight text-[#111317]">
                        {tpl.name}
                      </h3>
                      <BadgeCheck
                        className="h-3.5 w-3.5 shrink-0 text-emerald-600"
                        aria-hidden="true"
                      />
                    </div>
                    <p className="mt-0.5 truncate font-mono text-[10.5px] text-slate-500">
                      {tpl.designRef}
                    </p>
                  </div>
                  <span className="shrink-0 rounded border border-[#e2e5e9] bg-[#f4f5f6] px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wide text-[#111317]">
                    {formatPlatformBadge(tpl)}
                  </span>
                </div>

                {/* Class + Summary */}
                {specs && (
                  <p className="mt-2 font-mono text-[10.5px] font-medium text-slate-700">
                    {specs.platformClass}
                  </p>
                )}
                <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-600">
                  {tpl.summary}
                </p>

                {/* 4-Cell Tabular Mechanical Spec Plate */}
                {specs && (
                  <div className="mt-3.5 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-[#e2e5e9] bg-[#e2e5e9]">
                    <div className="bg-[#f8f9fa] px-2.5 py-2">
                      <p className="font-mono text-[9px] font-semibold tracking-wider text-slate-400 uppercase">
                        {primaryMetricLabel}
                      </p>
                      <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-[#111317]">
                        {primaryMetricValue}
                      </p>
                    </div>
                    <div className="bg-[#f8f9fa] px-2.5 py-2">
                      <p className="font-mono text-[9px] font-semibold tracking-wider text-slate-400 uppercase">
                        PAYLOAD
                      </p>
                      <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-[#111317]">
                        {specs.payloadKg.toFixed(1)} kg
                      </p>
                    </div>
                    <div className="bg-[#f8f9fa] px-2.5 py-2">
                      <p className="font-mono text-[9px] font-semibold tracking-wider text-slate-400 uppercase">
                        {secondaryMetricLabel}
                      </p>
                      <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-[#111317]">
                        {secondaryMetricValue}
                      </p>
                    </div>
                    <div className="bg-[#f8f9fa] px-2.5 py-2">
                      <p className="font-mono text-[9px] font-semibold tracking-wider text-slate-400 uppercase">
                        MASS
                      </p>
                      <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-[#111317]">
                        {specs.massKg.toFixed(1)} kg
                      </p>
                    </div>
                  </div>
                )}

                {/* Interface & Sensor Tags */}
                {specs && (
                  <div className="mt-3 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[10.5px] text-slate-600">
                      <Cpu className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                      <span className="truncate font-mono">{specs.actuatorClass}</span>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {specs.sensorSuite.slice(0, 3).map((sensor) => (
                        <span
                          key={sensor}
                          className="rounded border border-[#e2e5e9] bg-white px-1.5 py-0.5 font-mono text-[9.5px] text-slate-600"
                        >
                          {sensor}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Footer Action */}
              <div className="mt-4 flex items-center justify-between gap-2 border-t border-[#eef0f3] pt-3">
                <span className="font-mono text-[10px] text-slate-400">
                  {tpl.components.length} HAL bindings
                </span>
                <button
                  type="button"
                  aria-label={`Bind ${tpl.name}`}
                  onClick={() => onBindPlatform(tpl)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    isBound
                      ? "border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                      : "bg-[#111317] text-white hover:bg-slate-800"
                  }`}
                >
                  {isBound ? "Bound · Re-Apply" : "Bind Platform"}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

export function BoundRobotSpecBanner({
  designRef,
  componentCount,
  onSwitchPlatform,
  onOpenUrdfImport,
  onOpenMotion,
}: {
  readonly designRef: string | null | undefined;
  readonly componentCount: number;
  readonly onSwitchPlatform: () => void;
  readonly onOpenUrdfImport: () => void;
  readonly onOpenMotion?: () => void;
}) {
  const matchedTemplate = designRef
    ? (HIYELX_ROBOT_TEMPLATES.find((t) => t.designRef === designRef) ?? null)
    : null;
  const specs = matchedTemplate?.mechanicalSpecs;

  return (
    <div
      aria-label="Bound robot platform datasheet"
      className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e5e9] bg-white px-4 py-2.5"
    >
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#e2e5e9] bg-[#f4f5f6] text-[#111317]">
            <Box className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold tracking-tight text-[#111317]">
                {matchedTemplate ? matchedTemplate.name : "Custom URDF / Hardware Configuration"}
              </span>
              {matchedTemplate && (
                <span className="rounded border border-[#e2e5e9] bg-[#f4f5f6] px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-[#111317]">
                  {formatPlatformBadge(matchedTemplate)}
                </span>
              )}
            </div>
            <p className="font-mono text-[10px] text-slate-500">
              {designRef ?? `${componentCount} HAL components · Local YAML`}
            </p>
          </div>
        </div>

        {specs && (
          <div className="hidden items-center gap-3 border-l border-[#e2e5e9] pl-3 font-mono text-[10.5px] tabular-nums text-slate-600 xl:flex">
            {specs.reachMm && (
              <span className="inline-flex items-center gap-1">
                <Layers className="h-3 w-3 text-slate-400" aria-hidden="true" />
                {specs.reachMm} mm
              </span>
            )}
            {specs.maxSpeedMps && (
              <span className="inline-flex items-center gap-1">
                <Gauge className="h-3 w-3 text-slate-400" aria-hidden="true" />
                {specs.maxSpeedMps.toFixed(1)} m/s
              </span>
            )}
            <span>{specs.payloadKg.toFixed(1)} kg payload</span>
            <span>{specs.massKg.toFixed(1)} kg mass</span>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onSwitchPlatform}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#d6dbe2] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#111317] transition hover:border-[#111317]"
        >
          <RefreshCw className="h-3 w-3 text-slate-500" aria-hidden="true" />
          Switch Platform
        </button>
        <button
          type="button"
          onClick={onOpenUrdfImport}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#e2e5e9] bg-[#f8f9fa] px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:border-slate-400 hover:bg-white"
        >
          <Upload className="h-3 w-3 text-slate-500" aria-hidden="true" />
          URDF
        </button>
        {onOpenMotion && (
          <button
            type="button"
            onClick={onOpenMotion}
            className="inline-flex items-center gap-1 rounded-lg bg-[#111317] px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-slate-800"
          >
            Drive in Motion
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
