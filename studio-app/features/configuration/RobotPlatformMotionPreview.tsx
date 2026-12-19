import { useEffect, useMemo, useState } from "react";
import { Pause, Play, Rotate3d, SlidersHorizontal, Sparkles } from "lucide-react";
import type { JointPositions, Pose2D } from "@hiyelx/kinematics-engine";
import { StudioTabBar } from "@hiyelx/ui";
import type { RobotTemplateSpec } from "@hiyelx/workspace-engine";
import { buildProjectSnapshotFromRobotTemplate } from "../projects/projectLibrary.ts";
import { WebGLRobotStage, type CompanionLimbStageInput } from "../simulation/WebGLRobotStage.tsx";
import { buildRobotPreviewFromYaml } from "./urdfPreview.ts";

export type RobotPlatformKey =
  | "discobolus"
  | "kouros"
  | "laocoon"
  | "lagari"
  | "hera"
  | "blank";

type PreviewMode = "turntable" | "idle";

const META_BY_PLATFORM: Readonly<
  Record<RobotPlatformKey, { readonly tag: string; readonly accent: string }>
> = {
  discobolus: { tag: "6-DOF ARM", accent: "#2563eb" },
  kouros: { tag: "5-DOF BENCH", accent: "#0284c7" },
  laocoon: { tag: "2×4-DOF DUAL", accent: "#4f46e5" },
  lagari: { tag: "DIFF AMR", accent: "#059669" },
  hera: { tag: "AMR + 6-DOF", accent: "#d97706" },
  blank: { tag: "CUSTOM · 0-DOF", accent: "#64748b" },
};

export function resolveRobotPlatformKey(
  templateIdOrRef: string | null | undefined,
): RobotPlatformKey {
  if (!templateIdOrRef) return "blank";
  const lower = templateIdOrRef.toLowerCase();
  if (lower.includes("discobolus")) return "discobolus";
  if (lower.includes("kouros")) return "kouros";
  if (lower.includes("laocoon")) return "laocoon";
  if (lower.includes("lagari")) return "lagari";
  if (lower.includes("hera")) return "hera";
  return "blank";
}

function applySubtleIdlePose(
  base: JointPositions,
  jointNames: readonly string[],
  phaseRad: number,
  amplitudeScale: number,
): JointPositions {
  const next: Record<string, number> = { ...base };
  jointNames.forEach((name, idx) => {
    const origin = base[name] ?? 0;
    const lowered = name.toLowerCase();
    if (lowered.includes("wheel")) {
      next[name] = origin + Math.sin(phaseRad) * 0.25 * amplitudeScale;
      return;
    }
    const baseAmp = idx === 0 ? 0.08 : idx === 1 ? 0.055 : idx === 2 ? 0.07 : 0.09;
    next[name] = origin + Math.sin(phaseRad + idx * 0.65) * baseAmp * amplitudeScale;
  });
  return next;
}

/**
 * Crisp light-mode technical vector thumbnail for robot platform cards in
 * New Machine & HIYELX Registry.
 */
export function RobotPlatformThumb({
  templateId,
  className = "h-10 w-10",
}: {
  readonly templateId: string | null | undefined;
  readonly className?: string;
}) {
  const key = resolveRobotPlatformKey(templateId);
  const { accent } = META_BY_PLATFORM[key];
  return (
    <svg
      viewBox="0 0 44 44"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 rounded-lg bg-[#f4f6f9] ${className}`}
    >
      <rect x="0.5" y="0.5" width="43" height="43" rx="7.5" stroke="#dce1e8" />
      {key === "discobolus" && (
        <g>
          <rect x="13" y="33" width="16" height="4.5" rx="2" fill="#1e293b" />
          <path
            d="M21 33 L15 21 L27 13 L32 18"
            stroke="#334155"
            strokeWidth="3.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="21" cy="31" r="2.8" fill={accent} />
          <circle cx="15" cy="21" r="2.8" fill={accent} />
          <circle cx="27" cy="13" r="2.4" fill="#64748b" />
          <circle cx="33" cy="19.5" r="2" fill={accent} />
        </g>
      )}
      {key === "kouros" && (
        <g>
          <rect x="14" y="33" width="14" height="4.5" rx="2" fill="#1e293b" />
          <path
            d="M21 33 L18 22 L28 16 L31 21"
            stroke="#334155"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="21" cy="31" r="2.5" fill={accent} />
          <circle cx="18" cy="22" r="2.5" fill={accent} />
          <circle cx="28" cy="16" r="2.2" fill="#64748b" />
        </g>
      )}
      {key === "laocoon" && (
        <g>
          <rect x="18.5" y="21" width="7" height="15" rx="2" fill="#1e293b" />
          <path
            d="M19 23 L12 18 L10 12"
            stroke="#334155"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M25 23 L32 18 L34 12"
            stroke="#334155"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="19" cy="23" r="2.2" fill={accent} />
          <circle cx="25" cy="23" r="2.2" fill={accent} />
          <circle cx="12" cy="18" r="2" fill="#64748b" />
          <circle cx="32" cy="18" r="2" fill="#64748b" />
        </g>
      )}
      {key === "lagari" && (
        <g>
          <rect x="10" y="22" width="24" height="9" rx="3" fill="#e2e8f0" stroke="#1e293b" strokeWidth="1.8" />
          <rect x="18" y="16" width="8" height="5" rx="1.5" fill="#1e293b" />
          <circle cx="15" cy="32" r="3.4" fill="#1e293b" stroke={accent} strokeWidth="1.4" />
          <circle cx="29" cy="32" r="3.4" fill="#1e293b" stroke={accent} strokeWidth="1.4" />
        </g>
      )}
      {key === "hera" && (
        <g>
          <rect x="10" y="27" width="24" height="7" rx="2.5" fill="#e2e8f0" stroke="#1e293b" strokeWidth="1.7" />
          <circle cx="15" cy="34.5" r="2.8" fill="#1e293b" />
          <circle cx="29" cy="34.5" r="2.8" fill="#1e293b" />
          <path
            d="M22 27 L17 18 L27 12 L31 15"
            stroke="#334155"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="22" cy="26" r="2.4" fill={accent} />
          <circle cx="17" cy="18" r="2.3" fill={accent} />
        </g>
      )}
      {key === "blank" && (
        <g>
          <line x1="16" y1="28" x2="31" y2="28" stroke="#dc2626" strokeWidth="2" strokeLinecap="round" />
          <line x1="16" y1="28" x2="16" y2="13" stroke="#2563eb" strokeWidth="2" strokeLinecap="round" />
          <line x1="16" y1="28" x2="10" y2="33" stroke="#059669" strokeWidth="2" strokeLinecap="round" />
          <circle cx="16" cy="28" r="2.4" fill="#111317" />
        </g>
      )}
    </svg>
  );
}

/**
 * Realistic, light-mode PBR 3D studio preview shared by New Machine & HIYELX Registry.
 * Reuses the real Three.js `WebGLRobotStage` with a short, natural idle posture and smooth
 * interactive turntable orbit (no artificial 2D task-box loops).
 */
export function RobotPlatformMotionPreview({
  template,
  recommendedEnvName,
  showSpecs = true,
  compact = false,
}: {
  readonly template: RobotTemplateSpec | null;
  readonly recommendedEnvName?: string | null;
  readonly showSpecs?: boolean;
  readonly compact?: boolean;
}) {
  const isJsdom = typeof navigator !== "undefined" && navigator.userAgent.includes("jsdom");
  const platformKey = resolveRobotPlatformKey(template?.id ?? template?.designRef);
  const meta = META_BY_PLATFORM[platformKey];
  const displayName = template?.name ?? "Blank Machine";
  const specs = template?.mechanicalSpecs ?? null;

  const [mode, setMode] = useState<PreviewMode>("turntable");
  const [playing, setPlaying] = useState(true);
  const [phaseRad, setPhaseRad] = useState(0);

  useEffect(() => {
    setMode("turntable");
    setPlaying(true);
    setPhaseRad(0);
  }, [platformKey]);

  const previewData = useMemo(() => {
    if (!template) return null;
    const snap = buildProjectSnapshotFromRobotTemplate({
      projectId: `preview-${template.id}`,
      projectName: template.name,
      templateSlug: template.id,
      template,
      physicsEngine: "kinematic",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    const resolved = buildRobotPreviewFromYaml(snap.robotYaml);
    return resolved.ok ? resolved : null;
  }, [template]);

  // Subtle ~2.8–3.2 s idle posture cycle, throttled to ~30 Hz outside jsdom.
  useEffect(() => {
    if (isJsdom || !playing || !previewData || typeof window === "undefined") return;
    let rafId = 0;
    let lastEmit = 0;
    const startMs = performance.now();
    const periodSec = mode === "idle" ? 2.6 : 3.4;

    const tick = (now: number) => {
      rafId = window.requestAnimationFrame(tick);
      if (now - lastEmit < 33) return;
      lastEmit = now;
      setPhaseRad(((now - startMs) / 1000 / periodSec) * Math.PI * 2);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isJsdom, mode, playing, previewData]);

  const amplitude = playing ? (mode === "idle" ? 1.0 : 0.32) : 0;

  const activeJoints = useMemo<JointPositions>(() => {
    if (!previewData) return {};
    if (amplitude === 0) return previewData.baseJoints;
    return applySubtleIdlePose(
      previewData.baseJoints,
      previewData.chain.joints.map((j) => j.name),
      phaseRad,
      amplitude,
    );
  }, [amplitude, phaseRad, previewData]);

  const companionLimbs = useMemo<readonly CompanionLimbStageInput[]>(() => {
    if (!previewData || previewData.companionLimbs.length === 0) return [];
    if (amplitude === 0) return previewData.companionLimbs;
    return previewData.companionLimbs.map((limb, idx) => ({
      ...limb,
      joints: applySubtleIdlePose(
        limb.joints,
        limb.chain.joints.map((j) => j.name),
        phaseRad + Math.PI * (idx + 1) * 0.5,
        amplitude,
      ),
    }));
  }, [amplitude, phaseRad, previewData]);

  const basePose2D: Pose2D | null =
    platformKey === "lagari" || platformKey === "hera"
      ? { x: 0, y: 0, theta: mode === "idle" ? Math.sin(phaseRad) * 0.08 * amplitude : 0 }
      : null;

  const gripperApertureM = previewData?.chain.gripper
    ? previewData.chain.gripper.maxApertureM * (0.58 + Math.sin(phaseRad) * 0.14 * amplitude)
    : 0.04;

  return (
    <div
      aria-label={`${displayName} 3D studio preview`}
      className="flex flex-col overflow-hidden rounded-xl border border-[#e2e5e9] bg-white text-[#111317]"
    >
      {/* Crisp Light Top Bar */}
      <div className="flex items-center justify-between gap-2 border-b border-[#eceef1] bg-[#fafafa] px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: meta.accent }}
            aria-hidden="true"
          />
          <span className="truncate text-xs font-semibold text-[#111317]">{displayName}</span>
          <span className="shrink-0 rounded border border-[#e2e5e9] bg-white px-1.5 py-0.5 font-mono text-[9px] font-medium text-slate-600">
            {meta.tag}
          </span>
        </div>

        {previewData && (
          <div className="flex shrink-0 items-center gap-1.5">
            <StudioTabBar<PreviewMode>
              ariaLabel="3D preview camera mode"
              size="xs"
              activeId={mode}
              onChange={(next) => {
                setMode(next);
                setPlaying(true);
              }}
              tabs={[
                {
                  id: "turntable",
                  label: "Turntable",
                  icon: <Rotate3d className="h-3 w-3" aria-hidden="true" />,
                },
                {
                  id: "idle",
                  label: "Idle Pose",
                  icon: <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />,
                },
              ]}
            />
            <button
              type="button"
              aria-label={playing ? "Pause 3D preview" : "Play 3D preview"}
              onClick={() => setPlaying((p) => !p)}
              className="inline-flex h-6.5 w-6.5 items-center justify-center rounded-md border border-[#d6dae0] bg-white text-slate-600 transition-colors duration-150 hover:border-[#111317] hover:text-[#111317]"
            >
              {playing ? (
                <Pause className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Play className="h-3 w-3" aria-hidden="true" />
              )}
            </button>
          </div>
        )}
      </div>

      {/* Real Light-Mode PBR 3D Stage (or Clean Blank Origin Plate) */}
      <div className={`relative w-full bg-[#f4f6f9] ${compact ? "h-48" : "h-60"}`}>
        {previewData ? (
          <>
            <WebGLRobotStage
              ariaLabel={`${displayName} real-time 3D model`}
              theme="light"
              compact
              chain={previewData.chain}
              maxReachM={previewData.maxReachM}
              activeJoints={activeJoints}
              companionLimbs={companionLimbs}
              basePose2D={basePose2D}
              gripperApertureM={gripperApertureM}
              cameraPreset="iso"
              showDome={false}
              showTrail={false}
              showObstacles={false}
              showFrames={false}
              showWorldAxes={false}
              showReachRing
              frameTree={previewData.frameTree}
              autoRotate={playing && mode === "turntable"}
              autoRotateSpeed={0.95}
            />
            <div className="pointer-events-none absolute right-2.5 bottom-2 left-2.5 flex items-center justify-between gap-2 font-mono text-[9.5px] text-slate-500">
              <span className="rounded-md border border-[#dce1e8] bg-white/85 px-2 py-0.5 backdrop-blur-xs">
                Drag to orbit · Scroll to zoom
              </span>
              <span className="rounded-md border border-[#dce1e8] bg-white/85 px-2 py-0.5 backdrop-blur-xs">
                {previewData.dofCount}-DOF · Z-up
              </span>
            </div>
          </>
        ) : (
          <div
            role="img"
            aria-label="Blank machine world origin preview"
            data-stage-theme="light-studio"
            className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[#f4f6f9] text-center"
            style={{
              backgroundImage:
                "linear-gradient(to right, #e2e8f0 1px, transparent 1px), linear-gradient(to bottom, #e2e8f0 1px, transparent 1px)",
              backgroundSize: "24px 24px",
            }}
          >
            <svg viewBox="0 0 80 80" className="h-14 w-14" aria-hidden="true">
              <line x1="34" y1="48" x2="66" y2="48" stroke="#dc2626" strokeWidth="2.4" strokeLinecap="round" />
              <text x="69" y="51" fill="#dc2626" fontSize="9" fontFamily="monospace" fontWeight="600">X</text>
              <line x1="34" y1="48" x2="34" y2="16" stroke="#2563eb" strokeWidth="2.4" strokeLinecap="round" />
              <text x="31" y="12" fill="#2563eb" fontSize="9" fontFamily="monospace" fontWeight="600">Z</text>
              <line x1="34" y1="48" x2="18" y2="62" stroke="#059669" strokeWidth="2.4" strokeLinecap="round" />
              <text x="10" y="69" fill="#059669" fontSize="9" fontFamily="monospace" fontWeight="600">Y</text>
              <circle cx="34" cy="48" r="3.5" fill="#111317" />
            </svg>
            <p className="rounded-md border border-[#dce1e8] bg-white/90 px-2.5 py-1 font-mono text-[10px] text-slate-600">
              0-DOF · Bring your own URDF or robot.yaml
            </p>
          </div>
        )}
      </div>

      {/* Concise Light-Mode Mechanical Specs */}
      {showSpecs && specs && (
        <div className="space-y-2 border-t border-[#eceef1] bg-white px-3 py-2.5">
          <div className="grid grid-cols-4 gap-1.5 font-mono text-[10px]">
            <div className="rounded-lg border border-[#eceef1] bg-[#fafafa] px-2 py-1">
              <span className="block text-[8.5px] text-slate-400 uppercase">
                {specs.reachMm ? "Reach" : "Speed"}
              </span>
              <span className="font-semibold text-[#111317]">
                {specs.reachMm ? `${specs.reachMm} mm` : `${(specs.maxSpeedMps ?? 0).toFixed(1)} m/s`}
              </span>
            </div>
            <div className="rounded-lg border border-[#eceef1] bg-[#fafafa] px-2 py-1">
              <span className="block text-[8.5px] text-slate-400 uppercase">Payload</span>
              <span className="font-semibold text-[#111317]">{specs.payloadKg.toFixed(1)} kg</span>
            </div>
            <div className="rounded-lg border border-[#eceef1] bg-[#fafafa] px-2 py-1">
              <span className="block text-[8.5px] text-slate-400 uppercase">
                {specs.repeatabilityMm ? "Repeat." : "Base"}
              </span>
              <span className="font-semibold text-[#111317]">
                {specs.repeatabilityMm
                  ? `±${specs.repeatabilityMm} mm`
                  : `${(specs.maxSpeedMps ?? 0).toFixed(1)} m/s`}
              </span>
            </div>
            <div className="rounded-lg border border-[#eceef1] bg-[#fafafa] px-2 py-1">
              <span className="block text-[8.5px] text-slate-400 uppercase">Mass</span>
              <span className="font-semibold text-[#111317]">{specs.massKg.toFixed(1)} kg</span>
            </div>
          </div>
          {recommendedEnvName && (
            <p className="inline-flex items-center gap-1.5 text-[11px] text-slate-600">
              <Sparkles className="h-3 w-3 shrink-0 text-[#2563eb]" aria-hidden="true" />
              <span>
                Default scene: <strong className="font-medium text-[#111317]">{recommendedEnvName}</strong>
              </span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
