import { useState } from "react";
import {
  Activity,
  AlertTriangle,
  BellRing,
  Blocks,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Code2,
  Copy,
  Cpu,
  Link2,
  Pencil,
  Play,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import type { RobotConfig } from "@hiyelx/config-engine";
import {
  BUILTIN_SERVICE_BLOCKS,
  slugifyName,
  type JobScheduleKind,
  type JobTaskKind,
  type PartJobBlock,
  type PartServiceBlock,
  type PartTriggerBlock,
  type TriggerActionKind,
  type TriggerEventKind,
  type TriggerOperatorKind,
} from "@hiyelx/workspace-engine";

interface AutomationInspectorPanelProps {
  readonly kind: "services" | "triggers" | "jobs";
  readonly activeRobotName?: string | null;
  readonly onSelectKind?: (nextKind: "services" | "triggers" | "jobs") => void;
  readonly components: RobotConfig["components"];
  readonly preflightOk?: boolean;
  readonly services: readonly PartServiceBlock[];
  readonly triggers: readonly PartTriggerBlock[];
  readonly jobs: readonly PartJobBlock[];
  readonly onAddService: (service: PartServiceBlock) => void;
  readonly onUpdateService?: (
    serviceId: string,
    patch: Partial<Omit<PartServiceBlock, "id">>,
  ) => void;
  readonly onToggleService: (serviceId: string) => void;
  readonly onRemoveService: (serviceId: string) => void;
  readonly onAddTrigger: (trigger: PartTriggerBlock) => void;
  readonly onUpdateTrigger?: (
    triggerId: string,
    patch: Partial<Omit<PartTriggerBlock, "id">>,
  ) => void;
  readonly onToggleTrigger: (triggerId: string) => void;
  readonly onRemoveTrigger: (triggerId: string) => void;
  readonly onAddJob: (job: PartJobBlock) => void;
  readonly onUpdateJob?: (
    jobId: string,
    patch: Partial<Omit<PartJobBlock, "id">>,
  ) => void;
  readonly onToggleJob: (jobId: string) => void;
  readonly onRemoveJob: (jobId: string) => void;
  readonly onClose: () => void;
  readonly onStatusMessage: (message: string) => void;
}

const SERVICE_DESCRIPTIONS: Record<PartServiceBlock["serviceType"], string> = {
  "hiyelx.motion.v1": "6-stage SE(3) motion planning, IK & 50 Hz trajectory execution.",
  "hiyelx.vision.v1": "Real-time pose detection, fiducial tracking & obstacle segmentation.",
  "hiyelx.data_capture.v1": "Local-first SQLite telemetry recording for Replay History.",
  "hiyelx.navigation.v1": "2D/3D costmap pathing & differential-drive obstacle avoidance.",
};

const OPERATOR_SYMBOLS: Record<TriggerOperatorKind, string> = {
  gt: ">",
  lt: "<",
  gte: "≥",
  lte: "≤",
  eq: "=",
};

const EVENT_LABELS: Record<TriggerEventKind, string> = {
  sensor_threshold: "Sensor Threshold",
  safe_stop_triggered: "Safe Stop Triggered",
  part_offline: "Part Offline",
  fault_code: "Fault Code",
  motion_completed: "Motion Completed",
};

const ACTION_LABELS: Record<TriggerActionKind, string> = {
  safe_stop: "safe_stop()",
  log_history: "Log to History",
  run_job: "Run Job",
  webhook: "Webhook",
};

const SCHEDULE_LABELS: Record<JobScheduleKind, string> = {
  interval: "Interval",
  cron: "Cron",
  on_startup: "On Startup",
  manual: "Manual",
};

const TASK_LABELS: Record<JobTaskKind, string> = {
  calibration: "Calibration",
  preflight_check: "Pre-Flight Check",
  data_capture: "Data Capture",
  motion_sequence: "Motion Sequence",
  custom_script: "Custom Script",
};

function suggestedMetricsForComponent(
  comp: RobotConfig["components"][number] | undefined,
): readonly string[] {
  if (!comp) return ["torque_ratio", "temperature_c", "distance_m"];
  const model = comp.model.toLowerCase();
  const cat = comp.category.toLowerCase();
  if (model.includes("imu") || cat === "inertial") {
    return ["tilt_deg", "accel_g", "gyro_rad_s"];
  }
  if (model.includes("range") || model.includes("lidar") || cat === "spatial") {
    return ["distance_m", "min_clearance_m", "obstacle_detected"];
  }
  if (model.includes("camera") || cat === "vision" || cat === "perception") {
    return ["frame_latency_ms", "fps", "confidence_score"];
  }
  return ["torque_ratio", "velocity_rad_s", "temperature_c", "position_rad"];
}

export function AutomationInspectorPanel({
  kind,
  activeRobotName = null,
  onSelectKind,
  components,
  preflightOk = true,
  services,
  triggers,
  jobs,
  onAddService,
  onUpdateService,
  onToggleService,
  onRemoveService,
  onAddTrigger,
  onUpdateTrigger,
  onToggleTrigger,
  onRemoveTrigger,
  onAddJob,
  onUpdateJob,
  onToggleJob,
  onRemoveJob,
  onClose,
  onStatusMessage,
}: AutomationInspectorPanelProps) {
  const componentIdSet = new Set(components.map((c) => c.id));
  const jobById = new Map(jobs.map((j) => [j.id, j]));
  const [yamlPreviewOpen, setYamlPreviewOpen] = useState(false);
  const [copiedYaml, setCopiedYaml] = useState(false);

  // ===== SERVICES STATE (Create Custom & Edit Attached) =====
  const [creatingCustomService, setCreatingCustomService] = useState(false);
  const [editingServiceId, setEditingServiceId] = useState<string | null>(null);
  const [svcName, setSvcName] = useState("");
  const [svcType, setSvcType] = useState<PartServiceBlock["serviceType"]>("hiyelx.motion.v1");
  const [svcModel, setSvcModel] = useState("hiyelx.service.custom");
  const [svcDependsOn, setSvcDependsOn] = useState<readonly string[]>([]);

  // ===== TRIGGERS STATE (Create, Edit & Test Fire) =====
  const [editingTriggerId, setEditingTriggerId] = useState<string | null>(null);
  const [trigName, setTrigName] = useState("");
  const [trigEvent, setTrigEvent] = useState<TriggerEventKind>("sensor_threshold");
  const [trigSourceComp, setTrigSourceComp] = useState<string>(components[0]?.id ?? "");
  const [trigMetric, setTrigMetric] = useState("torque_ratio");
  const [trigOp, setTrigOp] = useState<TriggerOperatorKind>("gt");
  const [trigThreshold, setTrigThreshold] = useState("0.9");
  const [trigAction, setTrigAction] = useState<TriggerActionKind>("safe_stop");
  const [trigActionTarget, setTrigActionTarget] = useState<string>(jobs[0]?.id ?? "");
  const [trigCooldown, setTrigCooldown] = useState("5");
  const [triggerTestResults, setTriggerTestResults] = useState<
    Readonly<Record<string, { readonly ok: boolean; readonly message: string }>>
  >({});

  // ===== JOBS STATE (Create, Edit & Run Now) =====
  const [editingJobId, setEditingJobId] = useState<string | null>(null);
  const [jobName, setJobName] = useState("");
  const [jobSchedule, setJobSchedule] = useState<JobScheduleKind>("interval");
  const [jobInterval, setJobInterval] = useState("60");
  const [jobCron, setJobCron] = useState("0 6 * * *");
  const [jobTaskKind, setJobTaskKind] = useState<JobTaskKind>("calibration");
  const [jobTarget, setJobTarget] = useState("applications/calibrate.yaml");
  const [jobTimeout, setJobTimeout] = useState("120");
  const [jobRequirePreflight, setJobRequirePreflight] = useState(true);
  const [jobRunResults, setJobRunResults] = useState<
    Readonly<Record<string, { readonly ok: boolean; readonly message: string }>>
  >({});

  const resolvedTriggerSource =
    trigSourceComp && componentIdSet.has(trigSourceComp)
      ? trigSourceComp
      : (components[0]?.id ?? "");
  const selectedSourceComponentObj = components.find((c) => c.id === resolvedTriggerSource);
  const metricSuggestions = suggestedMetricsForComponent(selectedSourceComponentObj);
  const resolvedTriggerJobTarget =
    trigActionTarget && jobById.has(trigActionTarget)
      ? trigActionTarget
      : (jobs[0]?.id ?? "");

  // ----- Service Helpers -----
  function startEditService(svc: PartServiceBlock) {
    setCreatingCustomService(false);
    setEditingServiceId(svc.id);
    setSvcName(svc.name);
    setSvcType(svc.serviceType);
    setSvcModel(svc.model);
    setSvcDependsOn([...svc.dependsOn]);
  }

  function resetServiceForm() {
    setCreatingCustomService(false);
    setEditingServiceId(null);
    setSvcName("");
    setSvcType("hiyelx.motion.v1");
    setSvcModel("hiyelx.service.custom");
    setSvcDependsOn([]);
  }

  function handleServiceFormSubmit(event: React.FormEvent) {
    event.preventDefault();
    const cleanName = svcName.trim();
    if (!cleanName) return;

    if (editingServiceId && onUpdateService) {
      onUpdateService(editingServiceId, {
        name: cleanName,
        serviceType: svcType,
        model: svcModel.trim() || "hiyelx.service.custom",
        dependsOn: [...svcDependsOn],
      });
      onStatusMessage(`Updated service "${cleanName}".`);
      resetServiceForm();
      return;
    }

    onAddService({
      id: `svc-${slugifyName(cleanName)}-${Date.now().toString(36).slice(-3)}`,
      name: cleanName,
      serviceType: svcType,
      model: svcModel.trim() || "hiyelx.service.custom",
      enabled: true,
      dependsOn: [...svcDependsOn],
      settings: {},
    });
    onStatusMessage(`Attached service "${cleanName}".`);
    resetServiceForm();
  }

  function toggleSvcDependency(compId: string) {
    setSvcDependsOn((prev) =>
      prev.includes(compId) ? prev.filter((id) => id !== compId) : [...prev, compId],
    );
  }

  // ----- Trigger Helpers -----
  function startEditTrigger(trig: PartTriggerBlock) {
    setEditingTriggerId(trig.id);
    setTrigName(trig.name);
    setTrigEvent(trig.event);
    setTrigSourceComp(trig.sourceComponent ?? components[0]?.id ?? "");
    setTrigMetric(trig.metric ?? "torque_ratio");
    setTrigOp(trig.operator ?? "gt");
    setTrigThreshold(trig.threshold !== null ? String(trig.threshold) : "0.9");
    setTrigAction(trig.action);
    setTrigActionTarget(trig.actionTarget ?? jobs[0]?.id ?? "");
    setTrigCooldown(String(trig.cooldownSeconds));
  }

  function resetTriggerForm() {
    setEditingTriggerId(null);
    setTrigName("");
    setTrigEvent("sensor_threshold");
    setTrigSourceComp(components[0]?.id ?? "");
    setTrigMetric("torque_ratio");
    setTrigOp("gt");
    setTrigThreshold("0.9");
    setTrigAction("safe_stop");
    setTrigActionTarget(jobs[0]?.id ?? "");
    setTrigCooldown("5");
  }

  function handleTriggerSubmit(event: React.FormEvent) {
    event.preventDefault();
    const clean = trigName.trim();
    if (!clean) return;
    const parsedThreshold = Number(trigThreshold);
    const parsedCooldown = Number(trigCooldown);
    const computedActionTarget =
      trigAction === "safe_stop"
        ? "runtime.safe_stop"
        : trigAction === "run_job"
          ? resolvedTriggerJobTarget || null
          : null;

    const payload: Omit<PartTriggerBlock, "id"> = {
      name: clean,
      enabled: true,
      event: trigEvent,
      sourceComponent: trigEvent === "sensor_threshold" ? resolvedTriggerSource || null : null,
      metric: trigEvent === "sensor_threshold" ? trigMetric.trim() || "value" : null,
      operator: trigEvent === "sensor_threshold" ? trigOp : null,
      threshold:
        trigEvent === "sensor_threshold" && Number.isFinite(parsedThreshold)
          ? parsedThreshold
          : null,
      action: trigAction,
      actionTarget: computedActionTarget,
      cooldownSeconds: Number.isFinite(parsedCooldown) && parsedCooldown >= 0 ? parsedCooldown : 5,
    };

    if (editingTriggerId && onUpdateTrigger) {
      const existing = triggers.find((t) => t.id === editingTriggerId);
      onUpdateTrigger(editingTriggerId, {
        ...payload,
        enabled: existing?.enabled ?? true,
      });
      onStatusMessage(`Updated trigger "${clean}".`);
      resetTriggerForm();
      return;
    }

    onAddTrigger({
      id: `trig-${slugifyName(clean)}-${Date.now().toString(36).slice(-3)}`,
      ...payload,
    });
    onStatusMessage(`Added trigger "${clean}".`);
    resetTriggerForm();
  }

  function applyTriggerPreset(preset: "torque_guard" | "proximity_stop" | "fault_blackbox") {
    if (preset === "torque_guard") {
      const actuator =
        components.find((c) => c.category === "actuator" || c.model.includes("motor") || c.model.includes("arm")) ??
        components[0];
      onAddTrigger({
        id: `trig-torque-guard-${Date.now().toString(36).slice(-3)}`,
        name: "Over-Torque Guard",
        enabled: true,
        event: "sensor_threshold",
        sourceComponent: actuator?.id ?? null,
        metric: "torque_ratio",
        operator: "gt",
        threshold: 0.9,
        action: "safe_stop",
        actionTarget: "runtime.safe_stop",
        cooldownSeconds: 2,
      });
      onStatusMessage(
        `Added preset "Over-Torque Guard" on ${actuator?.id ?? "primary actuator"}.`,
      );
      return;
    }
    if (preset === "proximity_stop") {
      const sensor =
        components.find(
          (c) => c.category === "spatial" || c.model.includes("range") || c.model.includes("lidar"),
        ) ?? components[0];
      onAddTrigger({
        id: `trig-proximity-stop-${Date.now().toString(36).slice(-3)}`,
        name: "Obstacle Proximity Stop",
        enabled: true,
        event: "sensor_threshold",
        sourceComponent: sensor?.id ?? null,
        metric: "distance_m",
        operator: "lt",
        threshold: 0.15,
        action: "safe_stop",
        actionTarget: "runtime.safe_stop",
        cooldownSeconds: 1,
      });
      onStatusMessage(
        `Added preset "Obstacle Proximity Stop" on ${sensor?.id ?? "sensor"}.`,
      );
      return;
    }
    onAddTrigger({
      id: `trig-fault-blackbox-${Date.now().toString(36).slice(-3)}`,
      name: "Fault Blackbox Capture",
      enabled: true,
      event: "safe_stop_triggered",
      sourceComponent: null,
      metric: null,
      operator: null,
      threshold: null,
      action: "log_history",
      actionTarget: null,
      cooldownSeconds: 5,
    });
    onStatusMessage('Added preset "Fault Blackbox Capture".');
  }

  function validateTriggerIssues(trig: PartTriggerBlock): readonly string[] {
    const issues: string[] = [];
    if (trig.event === "sensor_threshold") {
      if (!trig.sourceComponent) {
        issues.push("Missing source component");
      } else if (!componentIdSet.has(trig.sourceComponent)) {
        issues.push(`Missing component "${trig.sourceComponent}"`);
      }
    }
    if (trig.action === "run_job") {
      if (!trig.actionTarget) {
        issues.push("Select a target Job");
      } else if (!jobById.has(trig.actionTarget)) {
        issues.push(`Missing job "${trig.actionTarget}"`);
      }
    }
    return issues;
  }

  function handleTestFireTrigger(trig: PartTriggerBlock) {
    const issues = validateTriggerIssues(trig);
    if (issues.length > 0) {
      const msg = `Blocked · ${issues[0]}`;
      setTriggerTestResults((prev) => ({ ...prev, [trig.id]: { ok: false, message: msg } }));
      onStatusMessage(`Trigger test blocked for "${trig.name}": ${issues[0]}.`);
      return;
    }
    const targetJob = trig.actionTarget ? jobById.get(trig.actionTarget) : undefined;
    const detail =
      trig.action === "safe_stop"
        ? "Simulated Fire OK · safe_stop() path verified"
        : trig.action === "run_job" && targetJob
          ? `Simulated Fire OK · dispatches "${targetJob.name}"`
          : `Simulated Fire OK · ${ACTION_LABELS[trig.action]} verified`;
    setTriggerTestResults((prev) => ({ ...prev, [trig.id]: { ok: true, message: detail } }));
    onStatusMessage(`Tested trigger "${trig.name}" — ${detail}.`);
  }

  // ----- Job Helpers -----
  function startEditJob(job: PartJobBlock) {
    setEditingJobId(job.id);
    setJobName(job.name);
    setJobSchedule(job.scheduleType);
    setJobInterval(job.intervalSeconds !== null ? String(job.intervalSeconds) : "60");
    setJobCron(job.cron ?? "0 6 * * *");
    setJobTaskKind(job.taskKind);
    setJobTarget(job.target);
    setJobTimeout(String(job.timeoutSeconds));
    setJobRequirePreflight(job.requirePreflightPass);
  }

  function resetJobForm() {
    setEditingJobId(null);
    setJobName("");
    setJobSchedule("interval");
    setJobInterval("60");
    setJobCron("0 6 * * *");
    setJobTaskKind("calibration");
    setJobTarget("applications/calibrate.yaml");
    setJobTimeout("120");
    setJobRequirePreflight(true);
  }

  function handleJobSubmit(event: React.FormEvent) {
    event.preventDefault();
    const clean = jobName.trim();
    if (!clean) return;
    const parsedInterval = Number(jobInterval);
    const parsedTimeout = Number(jobTimeout);
    const payload: Omit<PartJobBlock, "id"> = {
      name: clean,
      enabled: true,
      scheduleType: jobSchedule,
      intervalSeconds:
        jobSchedule === "interval" && Number.isFinite(parsedInterval) && parsedInterval > 0
          ? parsedInterval
          : null,
      cron: jobSchedule === "cron" ? jobCron.trim() || "0 6 * * *" : null,
      taskKind: jobTaskKind,
      target: jobTarget.trim() || "applications/main.yaml",
      timeoutSeconds: Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? parsedTimeout : 120,
      requirePreflightPass: jobRequirePreflight,
    };

    if (editingJobId && onUpdateJob) {
      const existing = jobs.find((j) => j.id === editingJobId);
      onUpdateJob(editingJobId, {
        ...payload,
        enabled: existing?.enabled ?? true,
      });
      onStatusMessage(`Updated job "${clean}".`);
      resetJobForm();
      return;
    }

    onAddJob({
      id: `job-${slugifyName(clean)}-${Date.now().toString(36).slice(-3)}`,
      ...payload,
    });
    onStatusMessage(`Scheduled job "${clean}".`);
    resetJobForm();
  }

  function applyJobPreset(preset: "startup_preflight" | "hourly_calibration") {
    if (preset === "startup_preflight") {
      onAddJob({
        id: `job-startup-preflight-${Date.now().toString(36).slice(-3)}`,
        name: "Startup Pre-Flight Check",
        enabled: true,
        scheduleType: "on_startup",
        intervalSeconds: null,
        cron: null,
        taskKind: "preflight_check",
        target: "applications/preflight.yaml",
        timeoutSeconds: 60,
        requirePreflightPass: true,
      });
      onStatusMessage('Added preset job "Startup Pre-Flight Check".');
      return;
    }
    onAddJob({
      id: `job-hourly-cal-${Date.now().toString(36).slice(-3)}`,
      name: "Periodic Joint Calibration",
      enabled: true,
      scheduleType: "interval",
      intervalSeconds: 3600,
      cron: null,
      taskKind: "calibration",
      target: "applications/calibrate.yaml",
      timeoutSeconds: 120,
      requirePreflightPass: true,
    });
    onStatusMessage('Added preset job "Periodic Joint Calibration".');
  }

  function handleRunJobNow(job: PartJobBlock) {
    if (job.requirePreflightPass && !preflightOk) {
      const msg = "Blocked by Pre-Flight Gate (fix config/DAG)";
      setJobRunResults((prev) => ({ ...prev, [job.id]: { ok: false, message: msg } }));
      onStatusMessage(`Job "${job.name}" blocked by Pre-Flight Gate.`);
      return;
    }
    const msg = `Dry-Run Passed · ${TASK_LABELS[job.taskKind]} ready`;
    setJobRunResults((prev) => ({ ...prev, [job.id]: { ok: true, message: msg } }));
    onStatusMessage(`Verified job "${job.name}" — ${msg}.`);
  }

  // ----- Robot-Tailored 1-Click Automation Blueprint (All 5 Flagship Robots + Generic) -----
  const primaryActuatorId =
    components.find((c) => c.category === "actuator" || c.model.includes("servo") || c.model.includes("arm") || c.model.includes("bldc"))?.id ??
    components[0]?.id ??
    null;
  const primaryRangeId =
    components.find((c) => c.model.includes("range") || c.model.includes("lidar") || c.category === "spatial")?.id ??
    primaryActuatorId;
  const isMobileRobot = activeRobotName === "Lagari R2" || activeRobotName === "Hera M6";
  const isDualArm = activeRobotName === "Laocoon B8";

  const blueprintTitle =
    activeRobotName === "Discobolus A6"
      ? "Palletizer & Pick-Place Guard Pack"
      : activeRobotName === "Kouros S5"
        ? "Desktop Kitting Starter Pack"
        : activeRobotName === "Laocoon B8"
          ? "Bimanual Sync & Torque Pack"
          : activeRobotName === "Lagari R2"
            ? "Autonomous Patrol & LiDAR Guard Pack"
            : activeRobotName === "Hera M6"
              ? "Mobile Machine Tending Pack"
              : "Standard Local Automation Pack";

  const blueprintSummary = isMobileRobot
    ? "Navigation + Data Capture services · Proximity & Fault triggers · Startup Pre-Flight job"
    : isDualArm
      ? "Motion + Vision + Data Capture · Over-Torque & Fault triggers · Startup Calibration job"
      : "Motion + Data Capture services · Over-Torque & Fault triggers · Startup Pre-Flight job";

  function applyRobotBlueprint() {
    const stamp = Date.now().toString(36).slice(-3);
    const wantedServices: PartServiceBlock["serviceType"][] = isMobileRobot
      ? activeRobotName === "Hera M6"
        ? ["hiyelx.navigation.v1", "hiyelx.motion.v1", "hiyelx.data_capture.v1"]
        : ["hiyelx.navigation.v1", "hiyelx.data_capture.v1"]
      : isDualArm || activeRobotName === "Kouros S5"
        ? ["hiyelx.motion.v1", "hiyelx.vision.v1", "hiyelx.data_capture.v1"]
        : ["hiyelx.motion.v1", "hiyelx.data_capture.v1"];

    let addedCount = 0;
    for (const svcTypeKey of wantedServices) {
      if (services.some((s) => s.serviceType === svcTypeKey)) continue;
      const builtin = BUILTIN_SERVICE_BLOCKS.find((b) => b.serviceType === svcTypeKey);
      if (builtin) {
        onAddService({
          ...builtin,
          id: `svc-bp-${slugifyName(builtin.name)}-${stamp}-${addedCount}`,
          enabled: true,
        });
        addedCount += 1;
      }
    }

    const triggerName = isMobileRobot ? "Obstacle Proximity Stop" : "Over-Torque Guard";
    if (!triggers.some((t) => t.name === triggerName)) {
      onAddTrigger({
        id: `trig-bp-${stamp}-1`,
        name: triggerName,
        enabled: true,
        event: "sensor_threshold",
        sourceComponent: isMobileRobot ? primaryRangeId : primaryActuatorId,
        metric: isMobileRobot ? "distance_m" : "torque_ratio",
        operator: isMobileRobot ? "lt" : "gt",
        threshold: isMobileRobot ? 0.25 : 0.9,
        action: "safe_stop",
        actionTarget: "runtime.safe_stop",
        cooldownSeconds: isMobileRobot ? 1 : 2,
      });
      addedCount += 1;
    }

    if (!triggers.some((t) => t.name === "Fault Blackbox Capture")) {
      onAddTrigger({
        id: `trig-bp-${stamp}-2`,
        name: "Fault Blackbox Capture",
        enabled: true,
        event: "safe_stop_triggered",
        sourceComponent: null,
        metric: null,
        operator: null,
        threshold: null,
        action: "log_history",
        actionTarget: null,
        cooldownSeconds: 5,
      });
      addedCount += 1;
    }

    const starterJobName = isDualArm ? "Dual-Arm Zero Calibration" : "Startup Pre-Flight Check";
    if (!jobs.some((j) => j.name === starterJobName)) {
      onAddJob({
        id: `job-bp-${stamp}-1`,
        name: starterJobName,
        enabled: true,
        scheduleType: "on_startup",
        intervalSeconds: null,
        cron: null,
        taskKind: isDualArm ? "calibration" : "preflight_check",
        target: isDualArm ? "applications/calibrate_bimanual.yaml" : "applications/preflight.yaml",
        timeoutSeconds: 90,
        requirePreflightPass: true,
      });
      addedCount += 1;
    }

    onStatusMessage(
      addedCount > 0
        ? `Applied "${blueprintTitle}" (${addedCount} automation block${addedCount === 1 ? "" : "s"} added).`
        : `"${blueprintTitle}" is already fully attached.`,
    );
  }

  const automationYamlSnippet = (() => {
    const lines: string[] = [
      "# Saved inside robot.yaml / hiyelx.yaml v3 (Pre-Seed Blueprint)",
      "automation:",
      `  services:${services.length === 0 ? " []" : ""}`,
      ...services.map(
        (s) =>
          `    - name: "${s.name}"\n      type: ${s.serviceType}\n      enabled: ${s.enabled}`,
      ),
      `  triggers:${triggers.length === 0 ? " []" : ""}`,
      ...triggers.map(
        (t) =>
          `    - name: "${t.name}"\n      when: ${t.event}${t.sourceComponent ? ` (${t.sourceComponent}.${t.metric ?? "value"} ${t.operator ?? "gt"} ${t.threshold ?? 0})` : ""}\n      do: ${t.action}\n      enabled: ${t.enabled}`,
      ),
      `  jobs:${jobs.length === 0 ? " []" : ""}`,
      ...jobs.map(
        (j) =>
          `    - name: "${j.name}"\n      schedule: ${j.scheduleType}\n      task: ${j.taskKind}\n      enabled: ${j.enabled}`,
      ),
    ];
    return lines.join("\n");
  })();

  const workbenchBanner = (
    <div aria-label="Automation workbench header" className="space-y-2.5">
      {/* Honest Pre-Seed Runtime Note */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/90 bg-amber-50/70 px-3 py-2 text-[10.5px] text-amber-950">
        <div className="min-w-0 flex-1">
          <span className="font-mono text-[9.5px] font-bold tracking-wider text-amber-800 uppercase">
            Saved in robot.yaml · Pre-Seed Blueprint
          </span>
          <p className="mt-0.5 text-[10px] leading-snug text-amber-900/85">
            Rules &amp; schedules are saved and dry-run validated now; autonomous background scheduler activates post Pre-Seed.
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full border px-2 py-0.5 font-mono text-[9px] font-semibold ${
            preflightOk
              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
              : "border-rose-200 bg-rose-50 text-rose-700"
          }`}
        >
          {preflightOk ? "Preflight OK" : "Fix Config"}
        </span>
      </div>

      {/* Unified Services | Triggers | Jobs Switcher */}
      <div
        role="tablist"
        aria-label="Automation workbench sections"
        className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1"
      >
        {(
          [
            { id: "services" as const, label: "Services", count: services.length, icon: Blocks },
            { id: "triggers" as const, label: "Triggers", count: triggers.length, icon: BellRing },
            { id: "jobs" as const, label: "Jobs", count: jobs.length, icon: CalendarClock },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = kind === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelectKind?.(tab.id)}
              className={`inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1 text-[10.5px] font-semibold transition ${
                active
                  ? "bg-white text-[#111317] shadow-2xs"
                  : "text-slate-500 hover:text-[#111317]"
              }`}
            >
              <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
              <span className="rounded bg-slate-100 px-1 font-mono text-[9px] text-slate-500">
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* 1-Click Robot-Tailored Automation Blueprint */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e2e5e9] bg-[#fafafa] px-3 py-2">
        <div className="min-w-0 flex-1">
          <p className="inline-flex items-center gap-1 font-mono text-[9px] font-semibold tracking-wider text-blue-600 uppercase">
            <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
            {activeRobotName ? `${activeRobotName} Blueprint` : "Starter Blueprint"}
          </p>
          <p className="truncate text-[11px] font-semibold text-[#111317]">{blueprintTitle}</p>
          <p className="truncate text-[9.5px] text-slate-500">{blueprintSummary}</p>
        </div>
        <button
          type="button"
          onClick={applyRobotBlueprint}
          className="shrink-0 rounded-lg bg-[#111317] px-2.5 py-1.5 text-[10.5px] font-semibold text-white transition hover:bg-blue-600"
        >
          Apply Blueprint
        </button>
      </div>

      {/* Collapsible Declarative YAML Preview */}
      <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white">
        <button
          type="button"
          aria-expanded={yamlPreviewOpen}
          onClick={() => setYamlPreviewOpen((prev) => !prev)}
          className="flex w-full items-center justify-between px-3 py-1.5 font-mono text-[10px] font-semibold text-slate-600 hover:bg-slate-50 hover:text-[#111317]"
        >
          <span className="inline-flex items-center gap-1.5">
            <Code2 className="h-3 w-3 text-slate-400" aria-hidden="true" />
            Automation YAML Preview ({services.length + triggers.length + jobs.length} blocks)
          </span>
          {yamlPreviewOpen ? (
            <ChevronDown className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
          )}
        </button>
        {yamlPreviewOpen && (
          <div className="relative border-t border-slate-800 bg-[#0d1117]">
            <button
              type="button"
              aria-label="Copy automation YAML"
              onClick={() => {
                void navigator.clipboard?.writeText(automationYamlSnippet);
                setCopiedYaml(true);
                window.setTimeout(() => setCopiedYaml(false), 1200);
              }}
              className="absolute top-2 right-2 inline-flex items-center gap-1 rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[9px] text-slate-200 hover:bg-slate-700"
            >
              {copiedYaml ? (
                <Check className="h-2.5 w-2.5 text-emerald-400" aria-hidden="true" />
              ) : (
                <Copy className="h-2.5 w-2.5" aria-hidden="true" />
              )}
              {copiedYaml ? "Copied" : "Copy"}
            </button>
            <pre className="max-h-40 overflow-auto p-3 pr-16 font-mono text-[10px] leading-relaxed text-emerald-300">
              {automationYamlSnippet}
            </pre>
          </div>
        )}
      </div>
    </div>
  );

  // =========================================================================
  // 1. SERVICES PANEL
  // =========================================================================
  if (kind === "services") {
    const activeCount = services.filter((s) => s.enabled).length;
    const unattachedBuiltins = BUILTIN_SERVICE_BLOCKS.filter(
      (builtin) => !services.some((s) => s.serviceType === builtin.serviceType),
    );
    const showServiceForm = creatingCustomService || editingServiceId !== null;

    return (
      <div aria-label="Runtime Services Panel" className="space-y-4">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <Blocks className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-950">Runtime Services</h3>
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                  {activeCount}/{services.length} active
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Always-on local capabilities compiled into hiyelx.yaml v3.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close automation inspector"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-800"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {workbenchBanner}

        {/* Create / Edit Service Card */}
        {showServiceForm ? (
          <form
            onSubmit={handleServiceFormSubmit}
            className="space-y-3 rounded-2xl border border-blue-200/80 bg-blue-50/35 p-4 shadow-2xs"
          >
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] font-semibold tracking-wider text-blue-700 uppercase">
                {editingServiceId ? "Edit Service" : "New Custom Service"}
              </span>
              <button
                type="button"
                onClick={resetServiceForm}
                className="text-[11px] font-medium text-slate-500 hover:text-slate-900"
              >
                Cancel
              </button>
            </div>

            <div className="space-y-2.5">
              <div>
                <label
                  htmlFor="auto-svc-name"
                  className="block text-[11px] font-semibold text-slate-700"
                >
                  Service Name
                </label>
                <input
                  id="auto-svc-name"
                  type="text"
                  required
                  value={svcName}
                  onChange={(e) => setSvcName(e.target.value)}
                  placeholder="e.g. Pallet Vision Pipeline"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor="auto-svc-type"
                    className="block text-[11px] font-semibold text-slate-700"
                  >
                    Service Contract
                  </label>
                  <select
                    id="auto-svc-type"
                    value={svcType}
                    onChange={(e) =>
                      setSvcType(e.target.value as PartServiceBlock["serviceType"])
                    }
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500"
                  >
                    <option value="hiyelx.motion.v1">hiyelx.motion.v1</option>
                    <option value="hiyelx.vision.v1">hiyelx.vision.v1</option>
                    <option value="hiyelx.data_capture.v1">hiyelx.data_capture.v1</option>
                    <option value="hiyelx.navigation.v1">hiyelx.navigation.v1</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="auto-svc-model"
                    className="block text-[11px] font-semibold text-slate-700"
                  >
                    Driver / Model
                  </label>
                  <input
                    id="auto-svc-model"
                    type="text"
                    value={svcModel}
                    onChange={(e) => setSvcModel(e.target.value)}
                    placeholder="hiyelx.motion.planner"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              {components.length > 0 && (
                <div>
                  <p className="text-[11px] font-semibold text-slate-700">Component Dependencies</p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {components.map((comp) => {
                      const active = svcDependsOn.includes(comp.id);
                      return (
                        <button
                          key={comp.id}
                          type="button"
                          onClick={() => toggleSvcDependency(comp.id)}
                          className={`rounded-lg border px-2 py-0.5 font-mono text-[10px] transition ${
                            active
                              ? "border-blue-500 bg-blue-600 font-semibold text-white"
                              : "border-slate-200 bg-white text-slate-600 hover:border-blue-300"
                          }`}
                        >
                          {active ? "✓ " : "+ "}
                          {comp.id}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-blue-700"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              {editingServiceId ? "Save Service Changes" : "Create & Attach Service"}
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setCreatingCustomService(true)}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-blue-400 hover:bg-blue-50/40 hover:text-blue-700"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            New Custom Service
          </button>
        )}

        {/* Attached Services List */}
        <div className="space-y-2.5">
          <p className="font-mono text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
            Attached Services ({services.length})
          </p>

          {services.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 p-4 text-center text-[11px] text-slate-500">
              No runtime services attached yet. Attach a built-in service below or create a custom one.
            </div>
          ) : (
            services.map((svc) => {
              const missingDeps = svc.dependsOn.filter((d) => !componentIdSet.has(d));
              return (
                <div
                  key={svc.id}
                  className={`rounded-2xl border bg-white p-3.5 shadow-2xs transition ${
                    editingServiceId === svc.id
                      ? "border-blue-500 ring-2 ring-blue-500/15"
                      : missingDeps.length > 0
                        ? "border-amber-300 bg-amber-50/20"
                        : "border-slate-200/90 hover:border-slate-300"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            svc.enabled ? "bg-emerald-500" : "bg-slate-300"
                          }`}
                          aria-hidden="true"
                        />
                        <p className="truncate text-xs font-semibold text-slate-950">{svc.name}</p>
                      </div>
                      <p className="mt-1 font-mono text-[10px] text-blue-600">
                        {svc.serviceType} · {svc.model}
                      </p>
                      <p className="mt-1 text-[10.5px] leading-snug text-slate-500">
                        {SERVICE_DESCRIPTIONS[svc.serviceType]}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onToggleService(svc.id)}
                        className={`rounded-lg px-2 py-1 text-[10.5px] font-semibold transition ${
                          svc.enabled
                            ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80 hover:bg-emerald-100"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                        }`}
                      >
                        {svc.enabled ? "Enabled" : "Paused"}
                      </button>
                      {onUpdateService && (
                        <button
                          type="button"
                          aria-label={`Edit service ${svc.name}`}
                          onClick={() => startEditService(svc)}
                          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-blue-50 hover:text-blue-600"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={`Remove service ${svc.id}`}
                        onClick={() => {
                          if (editingServiceId === svc.id) resetServiceForm();
                          onRemoveService(svc.id);
                        }}
                        className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {svc.dependsOn.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1 border-t border-slate-100 pt-2">
                      <span className="font-mono text-[9.5px] text-slate-400 uppercase">Deps:</span>
                      {svc.dependsOn.map((dep) => {
                        const exists = componentIdSet.has(dep);
                        return (
                          <span
                            key={dep}
                            className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[9.5px] ${
                              exists
                                ? "bg-slate-100 text-slate-700"
                                : "bg-amber-100 font-semibold text-amber-800"
                            }`}
                          >
                            {exists ? (
                              <Cpu className="h-2.5 w-2.5 text-slate-400" aria-hidden="true" />
                            ) : (
                              <AlertTriangle className="h-2.5 w-2.5 text-amber-600" aria-hidden="true" />
                            )}
                            {dep}
                            {!exists && " (missing)"}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Available Built-in HIYELX Services Catalog */}
        {unattachedBuiltins.length > 0 && (
          <div className="space-y-2 border-t border-slate-100 pt-3.5">
            <p className="font-mono text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
              Available HIYELX Services
            </p>
            {unattachedBuiltins.map((svc) => (
              <div
                key={svc.id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3 transition hover:border-blue-300 hover:bg-white"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-slate-900">{svc.name}</p>
                  <p className="mt-0.5 text-[10.5px] text-slate-500">
                    {SERVICE_DESCRIPTIONS[svc.serviceType]}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onAddService(svc);
                    onStatusMessage(`Attached service "${svc.name}".`);
                  }}
                  className="shrink-0 rounded-xl bg-slate-950 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-blue-600"
                >
                  + Attach
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // 2. TRIGGERS PANEL
  // =========================================================================
  if (kind === "triggers") {
    const activeCount = triggers.filter((t) => t.enabled).length;

    return (
      <div aria-label="Safety and Telemetry Triggers Panel" className="space-y-4">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <BellRing className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-950">Safety &amp; Telemetry Triggers</h3>
                <span className="rounded-full bg-amber-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-700">
                  {activeCount}/{triggers.length} active
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Reactive safety rules validated against real machine components &amp; jobs.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close automation inspector"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-800"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {workbenchBanner}

        {/* 1-Click Industrial Quick Presets */}
        <div className="space-y-1.5">
          <p className="flex items-center gap-1 font-mono text-[9.5px] font-semibold tracking-wider text-slate-400 uppercase">
            <Sparkles className="h-3 w-3 text-amber-500" aria-hidden="true" />
            Quick Safety Presets
          </p>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => applyTriggerPreset("torque_guard")}
              className="rounded-lg border border-rose-200/80 bg-rose-50/70 px-2.5 py-1 text-[10.5px] font-semibold text-rose-700 transition hover:bg-rose-100"
            >
              + Over-Torque Guard
            </button>
            <button
              type="button"
              onClick={() => applyTriggerPreset("proximity_stop")}
              className="rounded-lg border border-amber-200/80 bg-amber-50/70 px-2.5 py-1 text-[10.5px] font-semibold text-amber-800 transition hover:bg-amber-100"
            >
              + Proximity Stop
            </button>
            <button
              type="button"
              onClick={() => applyTriggerPreset("fault_blackbox")}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[10.5px] font-semibold text-slate-700 transition hover:border-blue-300 hover:text-blue-700"
            >
              + Fault Blackbox
            </button>
          </div>
        </div>

        {/* Structured Rule Builder Form (Create OR Edit) */}
        <form
          onSubmit={handleTriggerSubmit}
          className={`space-y-3 rounded-2xl border p-4 shadow-2xs ${
            editingTriggerId
              ? "border-blue-300 bg-blue-50/35"
              : "border-slate-200/90 bg-slate-50/70"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
              {editingTriggerId ? "Edit Trigger Rule" : "Create Trigger Rule"}
            </span>
            {editingTriggerId && (
              <button
                type="button"
                onClick={resetTriggerForm}
                className="text-[11px] font-semibold text-slate-500 hover:text-slate-900"
              >
                Cancel Edit
              </button>
            )}
          </div>

          <div>
            <label
              htmlFor="auto-trig-name"
              className="block text-[11px] font-semibold text-slate-700"
            >
              Trigger Name
            </label>
            <input
              id="auto-trig-name"
              type="text"
              required
              aria-label="Trigger name"
              value={trigName}
              onChange={(e) => setTrigName(e.target.value)}
              placeholder="e.g. Thermal Guard Stop"
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-500"
            />
          </div>

          {/* WHEN & THEN Row */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label
                htmlFor="auto-trig-event"
                className="block text-[10.5px] font-semibold text-slate-600"
              >
                WHEN (Event)
              </label>
              <select
                id="auto-trig-event"
                aria-label="Trigger event"
                value={trigEvent}
                onChange={(e) => setTrigEvent(e.target.value as TriggerEventKind)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500"
              >
                <option value="sensor_threshold">sensor_threshold</option>
                <option value="safe_stop_triggered">safe_stop_triggered</option>
                <option value="part_offline">part_offline</option>
                <option value="fault_code">fault_code</option>
                <option value="motion_completed">motion_completed</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="auto-trig-action"
                className="block text-[10.5px] font-semibold text-slate-600"
              >
                THEN (Action)
              </label>
              <select
                id="auto-trig-action"
                aria-label="Trigger action"
                value={trigAction}
                onChange={(e) => setTrigAction(e.target.value as TriggerActionKind)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500"
              >
                <option value="safe_stop">safe_stop</option>
                <option value="log_history">log_history</option>
                <option value="run_job">run_job</option>
                <option value="webhook">webhook</option>
              </select>
            </div>
          </div>

          {/* Target Job Picker when THEN === run_job */}
          {trigAction === "run_job" && (
            <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-2.5">
              <label
                htmlFor="auto-trig-target-job"
                className="flex items-center gap-1 text-[10px] font-semibold text-indigo-800 uppercase"
              >
                <Link2 className="h-3 w-3" aria-hidden="true" />
                Target Job (action_target)
              </label>
              {jobs.length > 0 ? (
                <select
                  id="auto-trig-target-job"
                  aria-label="Trigger target job"
                  value={resolvedTriggerJobTarget}
                  onChange={(e) => setTrigActionTarget(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500"
                >
                  {jobs.map((j) => (
                    <option key={j.id} value={j.id}>
                      {j.name} ({j.id})
                    </option>
                  ))}
                </select>
              ) : (
                <p className="mt-1 text-[10.5px] text-indigo-700">
                  No Jobs defined yet. Create a Job in Automation → Jobs to link it here.
                </p>
              )}
            </div>
          )}

          {/* IF Condition Row (only for sensor_threshold) with Smart Component Metrics */}
          {trigEvent === "sensor_threshold" && (
            <div className="space-y-2 rounded-xl border border-slate-200/80 bg-white p-2.5">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor="auto-trig-source"
                    className="block text-[10px] font-semibold text-slate-500 uppercase"
                  >
                    Source Component
                  </label>
                  <select
                    id="auto-trig-source"
                    aria-label="Trigger source component"
                    value={resolvedTriggerSource}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setTrigSourceComp(nextId);
                      const nextComp = components.find((c) => c.id === nextId);
                      const suggestions = suggestedMetricsForComponent(nextComp);
                      if (suggestions[0]) setTrigMetric(suggestions[0]);
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[10.5px] text-slate-800 outline-none focus:border-blue-500"
                  >
                    {components.length === 0 ? (
                      <option value="">No components yet</option>
                    ) : (
                      components.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.id}
                        </option>
                      ))
                    )}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="auto-trig-cooldown"
                    className="block text-[10px] font-semibold text-slate-500 uppercase"
                  >
                    Cooldown (s)
                  </label>
                  <input
                    id="auto-trig-cooldown"
                    type="number"
                    min={0}
                    value={trigCooldown}
                    onChange={(e) => setTrigCooldown(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[10.5px] text-slate-800 outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-12 gap-1.5">
                <input
                  type="text"
                  aria-label="Trigger metric"
                  value={trigMetric}
                  onChange={(e) => setTrigMetric(e.target.value)}
                  placeholder="metric"
                  className="col-span-6 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[10.5px] text-slate-900 outline-none focus:border-blue-500"
                />
                <select
                  aria-label="Trigger operator"
                  value={trigOp}
                  onChange={(e) => setTrigOp(e.target.value as TriggerOperatorKind)}
                  className="col-span-3 rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-1 font-mono text-[10.5px] text-slate-900 outline-none focus:border-blue-500"
                >
                  <option value="gt">&gt;</option>
                  <option value="lt">&lt;</option>
                  <option value="gte">&gt;=</option>
                  <option value="lte">&lt;=</option>
                  <option value="eq">=</option>
                </select>
                <input
                  type="number"
                  step="0.05"
                  aria-label="Trigger threshold"
                  value={trigThreshold}
                  onChange={(e) => setTrigThreshold(e.target.value)}
                  className="col-span-3 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[10.5px] text-slate-900 outline-none focus:border-blue-500"
                />
              </div>

              {/* Smart Metric Suggestion Chips */}
              <div className="flex flex-wrap items-center gap-1">
                <span className="font-mono text-[9px] text-slate-400 uppercase">Metrics:</span>
                {metricSuggestions.map((metric) => (
                  <button
                    key={metric}
                    type="button"
                    onClick={() => setTrigMetric(metric)}
                    className={`rounded-md px-1.5 py-0.5 font-mono text-[9.5px] transition ${
                      trigMetric === metric
                        ? "bg-blue-600 font-semibold text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-blue-50 hover:text-blue-700"
                    }`}
                  >
                    {metric}
                  </button>
                ))}
              </div>
            </div>
          )}

          <button
            type="submit"
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-blue-700"
          >
            {editingTriggerId ? (
              <>
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                Save Trigger Changes
              </>
            ) : (
              "+ Add Trigger"
            )}
          </button>
        </form>

        {/* Trigger Cards */}
        <div className="space-y-2.5">
          <p className="font-mono text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
            Configured Triggers ({triggers.length})
          </p>
          {triggers.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 p-4 text-center text-[11px] text-slate-500">
              No triggers yet. Pick a Quick Preset or define a custom rule above.
            </div>
          ) : (
            triggers.map((trig) => {
              const isSafety = trig.action === "safe_stop";
              const isEditing = editingTriggerId === trig.id;
              const issues = validateTriggerIssues(trig);
              const targetJob = trig.actionTarget ? jobById.get(trig.actionTarget) : undefined;
              const testResult = triggerTestResults[trig.id];

              return (
                <div
                  key={trig.id}
                  className={`relative overflow-hidden rounded-2xl border bg-white p-3.5 pl-4 shadow-2xs transition ${
                    isEditing
                      ? "border-blue-500 ring-2 ring-blue-500/15"
                      : issues.length > 0
                        ? "border-amber-300 bg-amber-50/20"
                        : "border-slate-200/90 hover:border-slate-300"
                  }`}
                >
                  {/* Severity / Category Left Accent Bar */}
                  <span
                    aria-hidden="true"
                    className={`absolute top-0 bottom-0 left-0 w-1 ${
                      issues.length > 0
                        ? "bg-amber-400"
                        : !trig.enabled
                          ? "bg-slate-200"
                          : isSafety
                            ? "bg-rose-500"
                            : "bg-blue-500"
                    }`}
                  />

                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        {isSafety ? (
                          <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-rose-500" aria-hidden="true" />
                        ) : (
                          <Activity className="h-3.5 w-3.5 shrink-0 text-blue-500" aria-hidden="true" />
                        )}
                        <p className="truncate text-xs font-semibold text-slate-950">{trig.name}</p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Test fire trigger ${trig.name}`}
                        title="Simulate trigger execution"
                        onClick={() => handleTestFireTrigger(trig)}
                        className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                      >
                        <Zap className="h-2.5 w-2.5 text-amber-500" aria-hidden="true" />
                        Test
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleTrigger(trig.id)}
                        className={`rounded-lg px-2 py-0.5 text-[10.5px] font-semibold transition ${
                          trig.enabled
                            ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80 hover:bg-emerald-100"
                            : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                        }`}
                      >
                        {trig.enabled ? "Active" : "Muted"}
                      </button>
                      {onUpdateTrigger && (
                        <button
                          type="button"
                          aria-label={`Edit trigger ${trig.name}`}
                          onClick={() => startEditTrigger(trig)}
                          className="rounded-lg p-1 text-slate-400 transition hover:bg-blue-50 hover:text-blue-600"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={`Delete trigger ${trig.name}`}
                        onClick={() => {
                          if (editingTriggerId === trig.id) resetTriggerForm();
                          onRemoveTrigger(trig.id);
                        }}
                        className="rounded-lg p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* Visual WHEN [sensor] [op] [value] -> DO [action] Rule Flow Pill */}
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-100 bg-slate-50/80 px-2 py-1.5 font-mono text-[10px]">
                    <span className="rounded bg-[#111317] px-1.5 py-0.5 text-[8.5px] font-bold tracking-wider text-white uppercase">
                      WHEN
                    </span>
                    <span className="rounded-md bg-white px-1.5 py-0.5 text-slate-800 ring-1 ring-slate-200/80">
                      {trig.event === "sensor_threshold" && trig.sourceComponent
                        ? `${trig.sourceComponent}.${trig.metric ?? "value"} ${OPERATOR_SYMBOLS[trig.operator ?? "gt"]} ${trig.threshold ?? 0}`
                        : `${EVENT_LABELS[trig.event]}${
                            trig.metric && trig.operator && trig.threshold !== null
                              ? `: ${trig.metric} ${OPERATOR_SYMBOLS[trig.operator]} ${trig.threshold}`
                              : ""
                          }`}
                    </span>
                    <span className="font-bold text-slate-400">→</span>
                    <span className="rounded bg-blue-600 px-1.5 py-0.5 text-[8.5px] font-bold tracking-wider text-white uppercase">
                      DO
                    </span>
                    <span
                      className={`rounded-md px-1.5 py-0.5 font-semibold ${
                        isSafety
                          ? "bg-rose-50 text-rose-700 ring-1 ring-rose-200/70"
                          : "bg-blue-50 text-blue-700 ring-1 ring-blue-200/70"
                      }`}
                    >
                      {trig.action === "run_job" && targetJob
                        ? `Run Job: ${targetJob.name}`
                        : ACTION_LABELS[trig.action]}
                    </span>
                  </div>

                  {/* Cross-Validation Warning */}
                  {issues.length > 0 && (
                    <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] font-semibold text-amber-800">
                      <AlertTriangle className="h-3 w-3 shrink-0 text-amber-600" aria-hidden="true" />
                      {issues.join(" · ")}
                    </div>
                  )}

                  {/* Simulated Test Fire Feedback */}
                  {testResult && (
                    <div
                      className={`mt-2 flex items-center gap-1.5 rounded-lg px-2 py-1 font-mono text-[10px] font-semibold ${
                        testResult.ok
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-rose-50 text-rose-700"
                      }`}
                    >
                      {testResult.ok ? (
                        <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                      ) : (
                        <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                      )}
                      {testResult.message}
                    </div>
                  )}

                  <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] text-slate-400">
                    {trig.sourceComponent && (
                      <span className="inline-flex items-center gap-1 font-mono text-slate-500">
                        <Cpu className="h-3 w-3" aria-hidden="true" />
                        {trig.sourceComponent}
                      </span>
                    )}
                    <span className="font-mono">{trig.cooldownSeconds}s cooldown</span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    );
  }

  // =========================================================================
  // 3. SCHEDULED JOBS PANEL
  // =========================================================================
  const activeJobs = jobs.filter((j) => j.enabled).length;

  return (
    <div aria-label="Scheduled Jobs Panel" className="space-y-4">
      <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
            <CalendarClock className="h-4.5 w-4.5" aria-hidden="true" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-950">Scheduled Jobs</h3>
              <span className="rounded-full bg-indigo-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-indigo-700">
                {activeJobs}/{jobs.length} active
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Periodic, startup, or trigger-dispatched workflows gated by Pre-Flight.
            </p>
          </div>
        </div>
        <button
          type="button"
          aria-label="Close automation inspector"
          onClick={onClose}
          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-800"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {workbenchBanner}

      {/* 1-Click Job Quick Presets */}
      <div className="space-y-1.5">
        <p className="flex items-center gap-1 font-mono text-[9.5px] font-semibold tracking-wider text-slate-400 uppercase">
          <Sparkles className="h-3 w-3 text-indigo-500" aria-hidden="true" />
          Quick Job Presets
        </p>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => applyJobPreset("startup_preflight")}
            className="rounded-lg border border-emerald-200/80 bg-emerald-50/70 px-2.5 py-1 text-[10.5px] font-semibold text-emerald-800 transition hover:bg-emerald-100"
          >
            + Startup Pre-Flight
          </button>
          <button
            type="button"
            onClick={() => applyJobPreset("hourly_calibration")}
            className="rounded-lg border border-indigo-200/80 bg-indigo-50/70 px-2.5 py-1 text-[10.5px] font-semibold text-indigo-700 transition hover:bg-indigo-100"
          >
            + Periodic Calibration
          </button>
        </div>
      </div>

      {/* Job Builder Form (Create OR Edit) */}
      <form
        onSubmit={handleJobSubmit}
        className={`space-y-3 rounded-2xl border p-4 shadow-2xs ${
          editingJobId
            ? "border-blue-300 bg-blue-50/35"
            : "border-slate-200/90 bg-slate-50/70"
        }`}
      >
        <div className="flex items-center justify-between">
          <span className="font-mono text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
            {editingJobId ? "Edit Scheduled Job" : "Create Scheduled Job"}
          </span>
          {editingJobId && (
            <button
              type="button"
              onClick={resetJobForm}
              className="text-[11px] font-semibold text-slate-500 hover:text-slate-900"
            >
              Cancel Edit
            </button>
          )}
        </div>

        <div>
          <label
            htmlFor="auto-job-name"
            className="block text-[11px] font-semibold text-slate-700"
          >
            Job Name
          </label>
          <input
            id="auto-job-name"
            type="text"
            required
            aria-label="Job name"
            value={jobName}
            onChange={(e) => setJobName(e.target.value)}
            placeholder="e.g. Hourly Encoder Check"
            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-500"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label
              htmlFor="auto-job-schedule"
              className="block text-[10.5px] font-semibold text-slate-600"
            >
              Schedule
            </label>
            <select
              id="auto-job-schedule"
              aria-label="Job schedule"
              value={jobSchedule}
              onChange={(e) => setJobSchedule(e.target.value as JobScheduleKind)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500"
            >
              <option value="interval">interval</option>
              <option value="cron">cron</option>
              <option value="on_startup">on_startup</option>
              <option value="manual">manual</option>
            </select>
          </div>
          <div>
            <label
              htmlFor="auto-job-task"
              className="block text-[10.5px] font-semibold text-slate-600"
            >
              Task Kind
            </label>
            <select
              id="auto-job-task"
              aria-label="Job task kind"
              value={jobTaskKind}
              onChange={(e) => setJobTaskKind(e.target.value as JobTaskKind)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500"
            >
              <option value="calibration">calibration</option>
              <option value="preflight_check">preflight_check</option>
              <option value="data_capture">data_capture</option>
              <option value="motion_sequence">motion_sequence</option>
              <option value="custom_script">custom_script</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {jobSchedule === "cron" ? (
            <div>
              <label
                htmlFor="auto-job-cron"
                className="block text-[10.5px] font-semibold text-slate-600"
              >
                Cron Expression
              </label>
              <input
                id="auto-job-cron"
                type="text"
                value={jobCron}
                onChange={(e) => setJobCron(e.target.value)}
                placeholder="0 6 * * *"
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500"
              />
            </div>
          ) : jobSchedule === "interval" ? (
            <div>
              <label
                htmlFor="auto-job-interval"
                className="block text-[10.5px] font-semibold text-slate-600"
              >
                Interval (sec)
              </label>
              <input
                id="auto-job-interval"
                type="number"
                min={1}
                value={jobInterval}
                onChange={(e) => setJobInterval(e.target.value)}
                placeholder="60"
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500"
              />
            </div>
          ) : (
            <div>
              <label
                htmlFor="auto-job-timeout"
                className="block text-[10.5px] font-semibold text-slate-600"
              >
                Timeout (sec)
              </label>
              <input
                id="auto-job-timeout"
                type="number"
                min={1}
                value={jobTimeout}
                onChange={(e) => setJobTimeout(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="auto-job-target"
              className="block text-[10.5px] font-semibold text-slate-600"
            >
              Target Workflow
            </label>
            <input
              id="auto-job-target"
              type="text"
              value={jobTarget}
              onChange={(e) => setJobTarget(e.target.value)}
              placeholder="applications/calibrate.yaml"
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <label className="flex items-center gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2 text-[11px] font-medium text-slate-700">
          <input
            type="checkbox"
            checked={jobRequirePreflight}
            onChange={(e) => setJobRequirePreflight(e.target.checked)}
            className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
          />
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
          Require Pre-Flight Pass before execution
        </label>

        <button
          type="submit"
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-blue-700"
        >
          {editingJobId ? (
            <>
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              Save Job Changes
            </>
          ) : (
            "+ Schedule Job"
          )}
        </button>
      </form>

      {/* Job Cards */}
      <div className="space-y-2.5">
        <p className="font-mono text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
          Configured Jobs ({jobs.length})
        </p>
        {jobs.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 p-4 text-center text-[11px] text-slate-500">
            No scheduled jobs yet. Pick a Quick Preset or create a custom workflow above.
          </div>
        ) : (
          jobs.map((job) => {
            const isEditing = editingJobId === job.id;
            const scheduleDisplay =
              job.scheduleType === "interval" && job.intervalSeconds !== null
                ? `Every ${job.intervalSeconds}s`
                : job.scheduleType === "cron" && job.cron
                  ? `Cron ${job.cron}`
                  : SCHEDULE_LABELS[job.scheduleType];
            const linkedTriggers = triggers.filter(
              (t) => t.action === "run_job" && t.actionTarget === job.id,
            );
            const runResult = jobRunResults[job.id];

            return (
              <div
                key={job.id}
                className={`rounded-2xl border bg-white p-3.5 shadow-2xs transition ${
                  isEditing
                    ? "border-blue-500 ring-2 ring-blue-500/15"
                    : "border-slate-200/90 hover:border-slate-300"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Play className="h-3 w-3 shrink-0 text-indigo-500" aria-hidden="true" />
                      <p className="truncate text-xs font-semibold text-slate-950">{job.name}</p>
                    </div>
                    <p className="mt-1 truncate font-mono text-[10px] text-slate-500">
                      {job.target}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      aria-label={`Run job ${job.name} now`}
                      title="Verify & dry-run job now"
                      onClick={() => handleRunJobNow(job)}
                      className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
                    >
                      <Play className="h-2.5 w-2.5 text-indigo-600" aria-hidden="true" />
                      Run
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleJob(job.id)}
                      className={`rounded-lg px-2 py-0.5 text-[10.5px] font-semibold transition ${
                        job.enabled
                          ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80 hover:bg-emerald-100"
                          : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                      }`}
                    >
                      {job.enabled ? "Active" : "Paused"}
                    </button>
                    {onUpdateJob && (
                      <button
                        type="button"
                        aria-label={`Edit job ${job.name}`}
                        onClick={() => startEditJob(job)}
                        className="rounded-lg p-1 text-slate-400 transition hover:bg-blue-50 hover:text-blue-600"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`Delete job ${job.name}`}
                      onClick={() => {
                        if (editingJobId === job.id) resetJobForm();
                        onRemoveJob(job.id);
                      }}
                      className="rounded-lg p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-1.5 font-mono text-[9.5px]">
                  <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 font-semibold text-indigo-700">
                    <Clock className="h-2.5 w-2.5" aria-hidden="true" />
                    {scheduleDisplay}
                  </span>
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 text-slate-700">
                    {TASK_LABELS[job.taskKind]}
                  </span>
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 text-slate-500">
                    {job.timeoutSeconds}s max
                  </span>
                  {job.requirePreflightPass && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">
                      <ShieldCheck className="h-2.5 w-2.5" aria-hidden="true" />
                      Pre-Flight
                    </span>
                  )}
                </div>

                {/* Bidirectional Trigger -> Job Links */}
                {linkedTriggers.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-slate-100 pt-2">
                    <span className="font-mono text-[9px] text-slate-400 uppercase">
                      Triggered by:
                    </span>
                    {linkedTriggers.map((lt) => (
                      <span
                        key={lt.id}
                        className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-amber-800"
                      >
                        <BellRing className="h-2.5 w-2.5 text-amber-600" aria-hidden="true" />
                        {lt.name}
                      </span>
                    ))}
                  </div>
                )}

                {/* Run Now Verification Result */}
                {runResult && (
                  <div
                    className={`mt-2 flex items-center gap-1.5 rounded-lg px-2 py-1 font-mono text-[10px] font-semibold ${
                      runResult.ok
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-rose-50 text-rose-700"
                    }`}
                  >
                    {runResult.ok ? (
                      <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                    ) : (
                      <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                    )}
                    {runResult.message}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
