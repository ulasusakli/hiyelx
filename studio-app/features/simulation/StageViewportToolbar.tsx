import type { ReactNode } from "react";
import { Moon, Sun } from "lucide-react";
import type { StageCameraPreset } from "./WebGLRobotStage.tsx";
import type { StageThemeMode } from "../shell/uiStore.ts";

export const STAGE_CAMERA_PRESETS: readonly {
  readonly id: StageCameraPreset;
  readonly label: string;
}[] = [
  { id: "iso", label: "Iso" },
  { id: "front", label: "Front" },
  { id: "side", label: "Side" },
  { id: "top", label: "Top" },
] as const;

export interface StageViewportToolbarProps {
  readonly cameraPreset: StageCameraPreset;
  readonly onSelectCameraPreset: (preset: StageCameraPreset) => void;
  readonly stageTheme: StageThemeMode;
  readonly onToggleStageTheme: () => void;
  readonly themeAriaLabel?: string;
  readonly ariaLabel?: string;
  readonly compact?: boolean;
  readonly leading?: ReactNode;
  readonly trailing?: ReactNode;
}

/**
 * Unified floating 3D viewport toolbar shared across Operate, Observe -> Replay,
 * and Observe -> Forge Verification so camera presets and Light/Dark stage lighting
 * stay consistent everywhere in HIYELX Studio.
 */
export function StageViewportToolbar({
  cameraPreset,
  onSelectCameraPreset,
  stageTheme,
  onToggleStageTheme,
  themeAriaLabel = "Toggle 3D stage theme",
  ariaLabel = "3D viewport camera and theme controls",
  compact = false,
  leading,
  trailing,
}: StageViewportToolbarProps) {
  const iconBtnSize = compact ? "h-6 w-6" : "h-7 w-7";
  const camTextSize = compact ? "text-[10px]" : "text-[10.5px]";

  return (
    <div
      role="toolbar"
      aria-label={ariaLabel}
      className="pointer-events-auto flex items-center gap-1 rounded-xl border border-[#d6dae0] bg-white/95 p-1 shadow-xs backdrop-blur-md"
    >
      {leading && (
        <>
          {leading}
          <div className="mx-0.5 h-4 w-px bg-[#e2e5e9]" aria-hidden="true" />
        </>
      )}

      {STAGE_CAMERA_PRESETS.map((cam) => (
        <button
          key={cam.id}
          type="button"
          aria-pressed={cameraPreset === cam.id}
          onClick={() => onSelectCameraPreset(cam.id)}
          className={`rounded-lg px-2 py-1 ${camTextSize} font-medium transition-colors duration-150 ${
            cameraPreset === cam.id
              ? "bg-[#111317] text-white"
              : "text-slate-600 hover:bg-[#f4f5f6] hover:text-[#111317]"
          }`}
        >
          {cam.label}
        </button>
      ))}

      <div className="mx-0.5 h-4 w-px bg-[#e2e5e9]" aria-hidden="true" />

      <button
        type="button"
        aria-label={themeAriaLabel}
        title={stageTheme === "light" ? "Switch to dark stage" : "Switch to light stage"}
        onClick={onToggleStageTheme}
        className={`grid ${iconBtnSize} place-items-center rounded-lg text-slate-500 transition-colors duration-150 hover:bg-[#f4f5f6] hover:text-[#111317]`}
      >
        {stageTheme === "light" ? (
          <Moon className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <Sun className="h-3.5 w-3.5" aria-hidden="true" />
        )}
      </button>

      {trailing}
    </div>
  );
}
