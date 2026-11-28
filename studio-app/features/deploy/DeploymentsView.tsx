import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Rocket,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import {
  buildZeroTouchDefaultsJson,
  getLocationPath,
  type FragmentDefinition,
  type LocationNode,
  type MachineFleetRecord,
  type MaintenanceWindow,
  type RolloutAuditEntry,
  type RolloutTag,
  type WeekdayCode,
  type Workspace,
} from "@hiyelx/workspace-engine";

const WEEKDAYS: readonly WeekdayCode[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

export function DeploymentsView({
  workspace,
  locations,
  fragments,
  machines,
  rolloutAudit,
  onPromoteFragment,
  onVerifyRevisionInSim,
  onUpdateMaintenanceWindow,
}: {
  readonly workspace: Workspace;
  readonly locations: readonly LocationNode[];
  readonly fragments: readonly FragmentDefinition[];
  readonly machines: Readonly<Record<string, MachineFleetRecord>>;
  readonly rolloutAudit: readonly RolloutAuditEntry[];
  readonly onPromoteFragment: (
    fragmentId: string,
    targetTag: RolloutTag,
    targetRevision: string,
  ) => RolloutAuditEntry;
  readonly onVerifyRevisionInSim: (fragmentId: string, revision: string) => void;
  readonly onUpdateMaintenanceWindow: (locationId: string, next: MaintenanceWindow) => void;
}) {
  const wsLocations = useMemo(
    () => locations.filter((loc) => loc.workspaceId === workspace.id),
    [locations, workspace.id],
  );
  const wsFragments = useMemo(
    () => fragments.filter((f) => f.workspaceId === workspace.id),
    [fragments, workspace.id],
  );

  const [selectedFragId, setSelectedFragId] = useState<string>(wsFragments[0]?.id ?? "");
  const selectedFrag = wsFragments.find((f) => f.id === selectedFragId) ?? wsFragments[0] ?? null;

  const [selectedRevision, setSelectedRevision] = useState<string>(
    selectedFrag?.revisions[selectedFrag.revisions.length - 1]?.revision ?? "rev-1",
  );
  const [targetTag, setTargetTag] = useState<RolloutTag>("stable");
  const [lastOutcome, setLastOutcome] = useState<RolloutAuditEntry | null>(null);

  const [selectedLocationId, setSelectedLocationId] = useState<string>(
    wsLocations.find((l) => l.environment === "production")?.id ?? wsLocations[0]?.id ?? "",
  );
  const selectedLocation =
    wsLocations.find((loc) => loc.id === selectedLocationId) ?? wsLocations[0] ?? null;

  const [fallbackSsid, setFallbackSsid] = useState("HIYELX-SETUP-AP");
  const [copiedDefaults, setCopiedDefaults] = useState(false);

  const locationSlugs = useMemo(
    () =>
      selectedLocation
        ? getLocationPath(selectedLocation.id, wsLocations).map((l) => l.slug)
        : ["production"],
    [selectedLocation, wsLocations],
  );

  const defaultsJson = useMemo(
    () =>
      buildZeroTouchDefaultsJson({
        workspaceSlug: workspace.slug,
        locationPath: locationSlugs,
        rolloutTag: targetTag,
        defaultFragmentRef: selectedFrag?.ref ?? null,
        fallbackSetupSsid: fallbackSsid,
        requirePreflightPass: selectedLocation?.maintenanceWindow.requirePreflightPass ?? true,
      }),
    [fallbackSsid, locationSlugs, selectedFrag?.ref, selectedLocation, targetTag, workspace.slug],
  );

  const activeRev =
    selectedFrag?.revisions.find((r) => r.revision === selectedRevision) ??
    selectedFrag?.revisions[0] ??
    null;

  function handlePromote() {
    if (!selectedFrag || !activeRev) return;
    const result = onPromoteFragment(selectedFrag.id, targetTag, activeRev.revision);
    setLastOutcome(result);
  }

  function handleToggleWeekday(day: WeekdayCode) {
    if (!selectedLocation) return;
    const current = selectedLocation.maintenanceWindow.weekdays;
    const nextDays = current.includes(day)
      ? current.filter((d) => d !== day)
      : [...current, day];
    if (nextDays.length === 0) return;
    onUpdateMaintenanceWindow(selectedLocation.id, {
      ...selectedLocation.maintenanceWindow,
      weekdays: nextDays,
    });
  }

  function handleDownloadDefaults() {
    if (typeof window === "undefined" || typeof URL.createObjectURL !== "function") return;
    const blob = new Blob([defaultsJson + "\n"], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "hiyelx-defaults.json";
    link.click();
    URL.revokeObjectURL(url);
  }

  const cliProvisionCmd = `uv run hiyelx deploy provision-defaults --workspace ${workspace.slug} --location ${locationSlugs.join("/")} --rollout-tag ${targetTag}${selectedFrag ? ` --fragment ${selectedFrag.ref}` : ""} --out hiyelx-defaults.json`;

  return (
    <section
      aria-label="HIYELX Canary Deployments and Zero-Touch Provisioning"
      className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-[#f6f8fb] text-slate-900"
    >
      <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-6 px-7 py-7">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-mono text-[10.5px] font-semibold tracking-wider text-emerald-600 uppercase">
              Staged Canary Rollouts · Maintenance Windows · Zero-Touch Provisioning
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-950">
              Deployments & Fleet Rollout Control
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              Promote Fragment revisions across <span className="font-mono">dev → staging → stable</span>{" "}
              behind fail-closed Pre-Flight + 3D Simulation gates, while keeping every robot
              local-first offline-capable.
            </p>
          </div>
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 font-mono text-[11px] font-medium text-emerald-700">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            {Object.keys(machines).length} Fleet Machines Tracked
          </div>
        </div>

        {/* Section 1: Canary Tag Promotion Pipeline */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-slate-950">
              <Rocket className="h-4 w-4 text-blue-600" aria-hidden="true" />
              Staged Rollout Tag Promotion (dev → staging → stable)
            </h2>
            {selectedFrag && (
              <span className="font-mono text-[11px] text-slate-500">
                Current tags: dev={selectedFrag.tags.dev} · staging={selectedFrag.tags.staging} ·
                stable={selectedFrag.tags.stable}
              </span>
            )}
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-4">
            <label className="text-[11px] font-semibold text-slate-600">
              Fragment
              <select
                aria-label="Rollout fragment"
                value={selectedFrag?.id ?? ""}
                onChange={(event) => {
                  const nextId = event.target.value;
                  setSelectedFragId(nextId);
                  const found = wsFragments.find((f) => f.id === nextId);
                  if (found) {
                    setSelectedRevision(
                      found.revisions[found.revisions.length - 1]?.revision ?? "rev-1",
                    );
                  }
                  setLastOutcome(null);
                }}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900"
              >
                {wsFragments.map((frag) => (
                  <option key={frag.id} value={frag.id}>
                    {frag.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-[11px] font-semibold text-slate-600">
              Candidate Revision
              <select
                aria-label="Candidate revision"
                value={activeRev?.revision ?? ""}
                onChange={(event) => {
                  setSelectedRevision(event.target.value);
                  setLastOutcome(null);
                }}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900"
              >
                {(selectedFrag?.revisions ?? []).map((rev) => (
                  <option key={rev.revision} value={rev.revision}>
                    {rev.revision} ({rev.simVerified ? "Sim OK" : "Sim Pending"})
                  </option>
                ))}
              </select>
            </label>

            <label className="text-[11px] font-semibold text-slate-600">
              Target Rollout Tag
              <select
                aria-label="Target rollout tag"
                value={targetTag}
                onChange={(event) => setTargetTag(event.target.value as RolloutTag)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900"
              >
                <option value="dev">dev (Lab Pilot)</option>
                <option value="staging">staging (Canary Line)</option>
                <option value="stable">stable (Production Fleet)</option>
              </select>
            </label>

            <div className="flex items-end gap-2">
              {selectedFrag && activeRev && !activeRev.simVerified && (
                <button
                  type="button"
                  onClick={() => onVerifyRevisionInSim(selectedFrag.id, activeRev.revision)}
                  className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 transition hover:bg-blue-100"
                >
                  Run Sim Gate
                </button>
              )}
              <button
                type="button"
                onClick={handlePromote}
                className="flex-1 rounded-xl bg-slate-950 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800"
              >
                Promote Revision
              </button>
            </div>
          </div>

          {lastOutcome && (
            <div
              role="status"
              className={`mt-4 flex items-center gap-2.5 rounded-xl border px-4 py-3 text-xs ${
                lastOutcome.status === "promoted"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-rose-200 bg-rose-50 text-rose-800"
              }`}
            >
              {lastOutcome.status === "promoted" ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{lastOutcome.reason}</span>
            </div>
          )}
        </div>

        {/* Section 2: Maintenance Window & Zero-Touch Provisioning Split */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Location Maintenance Window */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-slate-950">
              <Clock className="h-4 w-4 text-blue-600" aria-hidden="true" />
              Location Maintenance Window
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Robots in this Location defer OTA updates until the approved window and auto-rollback
              if <span className="font-mono">safe_stop()</span> triggers after rollout.
            </p>

            {selectedLocation && (
              <div className="mt-4 space-y-3.5">
                <label className="block text-[11px] font-semibold text-slate-600">
                  Target Location
                  <select
                    aria-label="Maintenance window location"
                    value={selectedLocation.id}
                    onChange={(event) => setSelectedLocationId(event.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900"
                  >
                    {wsLocations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {getLocationPath(loc.id, wsLocations)
                          .map((n) => n.name)
                          .join(" › ")}
                      </option>
                    ))}
                  </select>
                </label>

                <div>
                  <span className="block text-[11px] font-semibold text-slate-600">
                    Allowed Weekdays
                  </span>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {WEEKDAYS.map((day) => {
                      const active = selectedLocation.maintenanceWindow.weekdays.includes(day);
                      return (
                        <button
                          key={day}
                          type="button"
                          onClick={() => handleToggleWeekday(day)}
                          className={`rounded-lg border px-2.5 py-1 font-mono text-[10.5px] uppercase transition ${
                            active
                              ? "border-slate-900 bg-slate-900 text-white"
                              : "border-slate-200 bg-white text-slate-500 hover:border-slate-300"
                          }`}
                        >
                          {day}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <label className="text-[11px] font-semibold text-slate-600">
                    Timezone
                    <input
                      type="text"
                      value={selectedLocation.maintenanceWindow.timezone}
                      onChange={(event) =>
                        onUpdateMaintenanceWindow(selectedLocation.id, {
                          ...selectedLocation.maintenanceWindow,
                          timezone: event.target.value,
                        })
                      }
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs"
                    />
                  </label>
                  <label className="text-[11px] font-semibold text-slate-600">
                    Start (24h)
                    <input
                      type="text"
                      value={selectedLocation.maintenanceWindow.startTime}
                      onChange={(event) =>
                        onUpdateMaintenanceWindow(selectedLocation.id, {
                          ...selectedLocation.maintenanceWindow,
                          startTime: event.target.value,
                        })
                      }
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs"
                    />
                  </label>
                  <label className="text-[11px] font-semibold text-slate-600">
                    Duration (min)
                    <input
                      type="number"
                      min={15}
                      max={1440}
                      value={selectedLocation.maintenanceWindow.durationMinutes}
                      onChange={(event) =>
                        onUpdateMaintenanceWindow(selectedLocation.id, {
                          ...selectedLocation.maintenanceWindow,
                          durationMinutes: Math.max(15, Number(event.target.value) || 120),
                        })
                      }
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap gap-4 pt-1 text-xs text-slate-700">
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={selectedLocation.maintenanceWindow.requirePreflightPass}
                      onChange={(event) =>
                        onUpdateMaintenanceWindow(selectedLocation.id, {
                          ...selectedLocation.maintenanceWindow,
                          requirePreflightPass: event.target.checked,
                        })
                      }
                    />
                    Require Pre-Flight & Sim Gate
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={selectedLocation.maintenanceWindow.autoRollbackOnSafeStop}
                      onChange={(event) =>
                        onUpdateMaintenanceWindow(selectedLocation.id, {
                          ...selectedLocation.maintenanceWindow,
                          autoRollbackOnSafeStop: event.target.checked,
                        })
                      }
                    />
                    Auto-Rollback on safe_stop()
                  </label>
                </div>
              </div>
            )}
          </div>

          {/* Zero-Touch Provisioning hiyelx-defaults.json */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div className="flex items-center justify-between gap-2">
              <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-slate-950">
                <Terminal className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                Zero-Touch Provisioning (hiyelx-defaults.json)
              </h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(defaultsJson);
                    setCopiedDefaults(true);
                    setTimeout(() => setCopiedDefaults(false), 1800);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                >
                  {copiedDefaults ? (
                    <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3 w-3" aria-hidden="true" />
                  )}
                  {copiedDefaults ? "Copied" : "Copy JSON"}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadDefaults}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                >
                  <Download className="h-3 w-3" aria-hidden="true" />
                  Download
                </button>
              </div>
            </div>

            <div className="mt-3">
              <label className="block text-[11px] font-semibold text-slate-600">
                Fallback Wi-Fi / BLE Setup AP SSID
                <input
                  type="text"
                  aria-label="Fallback setup SSID"
                  value={fallbackSsid}
                  onChange={(event) => setFallbackSsid(event.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-900"
                />
              </label>
            </div>

            <pre
              aria-label="hiyelx-defaults.json preview"
              className="mt-3 max-h-48 overflow-auto rounded-xl bg-slate-950 p-3.5 font-mono text-[11px] leading-relaxed text-emerald-300"
            >
              {defaultsJson}
            </pre>

            <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-[10.5px] text-slate-600">
              $ {cliProvisionCmd}
            </div>
          </div>
        </div>

        {/* Section 3: Rollout Audit Trail */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <h2 className="text-sm font-semibold text-slate-950">
            Rollout Audit Log ({rolloutAudit.length})
          </h2>
          <div className="mt-3 space-y-2">
            {rolloutAudit.map((entry) => (
              <div
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/80 px-3.5 py-2.5 text-xs"
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                      entry.status === "promoted"
                        ? "bg-emerald-100 text-emerald-700"
                        : "bg-rose-100 text-rose-700"
                    }`}
                  >
                    {entry.status}
                  </span>
                  <span className="font-mono font-semibold text-slate-900">
                    {entry.fragmentRef}@{entry.revision} → {entry.toTag}
                  </span>
                  <span className="text-slate-500">({entry.reason})</span>
                </div>
                <span className="font-mono text-[10.5px] text-slate-400">
                  {entry.actor} · {entry.affectedMachineIds.length} machines
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
