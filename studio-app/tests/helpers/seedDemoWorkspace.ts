import {
  createDemoWorkspacePlatformState,
  resolveStudioRuntimeEnv,
  saveWorkspacePlatformState,
} from "@hiyelx/workspace-engine";
import {
  createDemoProjectLibrary,
  saveProjectLibrary,
} from "../../features/projects/projectLibrary.ts";

/**
 * Populates localStorage with the 5-machine reference fleet fixture for component tests
 * that verify machine-level Configure, Motion, Simulate, Connect, and Observe workflows.
 * Production fresh launches start clean with 0 machines.
 */
export function seedDemoWorkspaceInStorage(): void {
  saveProjectLibrary(createDemoProjectLibrary());
  saveWorkspacePlatformState(createDemoWorkspacePlatformState(resolveStudioRuntimeEnv()));
}
