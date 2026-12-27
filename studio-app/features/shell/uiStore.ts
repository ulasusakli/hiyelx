import { create } from "zustand";
import type { StudioEdgeKind } from "@hiyelx/graph-engine";

export type StudioViewId =
  | "projects"
  | "community"
  | "fragments"
  | "deploy"
  | "workspace-settings"
  | "account-settings"
  | "configurator"
  | "builder"
  | "kinematics"
  | "simulation"
  | "connect"
  | "replay"
  | "config"
  | "diff"
  | "applications"
  | "dev-env"
  | "monitor";

export type StageThemeMode = "light" | "dark";

/**
 * Transient UI state ONLY (ADR 0002 v1.1 Decision 6).
 * Authoritative project and robot files live on the local filesystem, never in Zustand.
 */
interface StudioUiState {
  readonly activeView: StudioViewId;
  readonly activeProfile: string;
  readonly selectedNodeId: string | null;
  readonly activeEdgeKind: StudioEdgeKind;
  readonly commandPaletteOpen: boolean;
  readonly stageTheme: StageThemeMode;
  setActiveView: (view: StudioViewId) => void;
  setActiveProfile: (profile: string) => void;
  setSelectedNodeId: (nodeId: string | null) => void;
  setActiveEdgeKind: (kind: StudioEdgeKind) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setStageTheme: (theme: StageThemeMode) => void;
  toggleStageTheme: () => void;
}

export const useStudioUiStore = create<StudioUiState>((set) => ({
  activeView: "projects",
  activeProfile: "sim",
  selectedNodeId: null,
  activeEdgeKind: "dependency",
  commandPaletteOpen: false,
  stageTheme: "light",
  setActiveView: (activeView) => set({ activeView }),
  setActiveProfile: (activeProfile) => set({ activeProfile }),
  setSelectedNodeId: (selectedNodeId) => set({ selectedNodeId }),
  setActiveEdgeKind: (activeEdgeKind) => set({ activeEdgeKind }),
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  setStageTheme: (stageTheme) => set({ stageTheme }),
  toggleStageTheme: () =>
    set((state) => ({ stageTheme: state.stageTheme === "light" ? "dark" : "light" })),
}));
