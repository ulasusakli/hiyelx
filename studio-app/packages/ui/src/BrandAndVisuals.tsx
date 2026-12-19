import type { ReactNode } from "react";

export type HardwareVisualSize = "sm" | "md" | "lg";

const SIZE_DIMS: Record<HardwareVisualSize, { readonly w: number; readonly h: number }> = {
  sm: { w: 40, h: 40 },
  md: { w: 76, h: 56 },
  lg: { w: 148, h: 104 },
};

/**
 * Signature HIYELX precision robotics mark — geometric articulated-link monogram
 * with cobalt kinematic pivot node.
 */
export function HiyelxLogoMark({ size = 26 }: { readonly size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="32" height="32" rx="8" fill="#0f172a" />
      <path
        d="M9.5 8.5V23.5M22.5 8.5V23.5M9.5 16H22.5"
        stroke="#f8fafc"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <circle cx="9.5" cy="16" r="2.2" fill="#2563eb" />
      <circle cx="22.5" cy="16" r="2.2" fill="#38bdf8" />
      <circle cx="16" cy="16" r="2.6" fill="#2563eb" stroke="#0f172a" strokeWidth="1.2" />
    </svg>
  );
}

/**
 * Technical studio-lit vector schematic for every HIYELX robotics hardware family.
 */
export function HardwareVisual({
  model,
  category,
  kind,
  size = "md",
}: {
  readonly model?: string | null;
  readonly category?: string | null;
  readonly kind?: string | null;
  readonly size?: HardwareVisualSize;
}) {
  const { w, h } = SIZE_DIMS[size];
  const key = (model ?? "").toLowerCase();

  let graphic: ReactNode;

  if (key.includes("arm")) {
    graphic = (
      <g>
        {/* Dashed workspace reach arc */}
        <path d="M16 56 A 28 28 0 0 1 70 40" stroke="#3b82f6" strokeOpacity="0.4" strokeWidth="1.4" strokeDasharray="3 2.5" fill="none" />
        {/* Machined pedestal base */}
        <rect x="20" y="52" width="28" height="7" rx="2.5" fill="#1e293b" stroke="#0f172a" strokeWidth="1.5" />
        <rect x="26" y="45" width="16" height="8" rx="2.5" fill="url(#hx-metal)" stroke="#334155" strokeWidth="1.6" />
        {/* Upper arm, forearm & wrist links */}
        <line x1="34" y1="44" x2="22" y2="26" stroke="#334155" strokeWidth="8.5" strokeLinecap="round" />
        <line x1="34" y1="44" x2="22" y2="26" stroke="#f8fafc" strokeWidth="5" strokeLinecap="round" />
        <line x1="22" y1="26" x2="48" y2="16" stroke="#334155" strokeWidth="7" strokeLinecap="round" />
        <line x1="22" y1="26" x2="48" y2="16" stroke="#e2e8f0" strokeWidth="3.8" strokeLinecap="round" />
        <line x1="48" y1="16" x2="60" y2="28" stroke="#0f172a" strokeWidth="4.5" strokeLinecap="round" />
        {/* Articulated servo joints */}
        <circle cx="34" cy="44" r="6" fill="#0f172a" stroke="#2563eb" strokeWidth="2" />
        <circle cx="34" cy="44" r="2" fill="#93c5fd" />
        <circle cx="22" cy="26" r="5.5" fill="#0f172a" stroke="#2563eb" strokeWidth="2" />
        <circle cx="22" cy="26" r="1.8" fill="#93c5fd" />
        <circle cx="48" cy="16" r="4.8" fill="#0f172a" stroke="#38bdf8" strokeWidth="1.8" />
        <circle cx="48" cy="16" r="1.6" fill="#ffffff" />
        {/* ISO tool flange */}
        <rect x="56" y="27" width="11" height="5" rx="1.5" transform="rotate(35 56 27)" fill="#2563eb" stroke="#0f172a" strokeWidth="1.2" />
      </g>
    );
  } else if (key.includes("servo")) {
    graphic = (
      <g>
        {/* Mounting tabs with bolt holes */}
        <rect x="11" y="26" width="9" height="22" rx="2.5" fill="url(#hx-metal)" stroke="#475569" strokeWidth="1.5" />
        <rect x="64" y="26" width="9" height="22" rx="2.5" fill="url(#hx-metal)" stroke="#475569" strokeWidth="1.5" />
        <circle cx="15.5" cy="31" r="1.4" fill="#475569" />
        <circle cx="15.5" cy="43" r="1.4" fill="#475569" />
        <circle cx="68.5" cy="31" r="1.4" fill="#475569" />
        <circle cx="68.5" cy="43" r="1.4" fill="#475569" />
        {/* Anodized servo housing */}
        <rect x="19" y="19" width="46" height="36" rx="6.5" fill="url(#hx-metal)" stroke="#1e293b" strokeWidth="2" />
        <rect x="24" y="24" width="16" height="26" rx="3" fill="#0f172a" />
        <line x1="27" y1="29" x2="37" y2="29" stroke="#334155" strokeWidth="1.4" />
        <line x1="27" y1="34" x2="37" y2="34" stroke="#334155" strokeWidth="1.4" />
        <line x1="27" y1="39" x2="37" y2="39" stroke="#334155" strokeWidth="1.4" />
        {/* Angle sweep arc */}
        <path d="M 46 13 A 22 22 0 0 1 70 33" stroke="#2563eb" strokeWidth="1.8" strokeDasharray="3 2.5" fill="none" />
        {/* Spline horn & pivot */}
        <line x1="51" y1="37" x2="65" y2="22" stroke="#0f172a" strokeWidth="5.2" strokeLinecap="round" />
        <circle cx="51" cy="37" r="8" fill="#eff6ff" stroke="#2563eb" strokeWidth="2.2" />
        <circle cx="51" cy="37" r="2.8" fill="#2563eb" />
      </g>
    );
  } else if (key.includes("gripper")) {
    graphic = (
      <g>
        {/* Top wrist coupling */}
        <rect x="33" y="8" width="18" height="7" rx="2" fill="#334155" />
        {/* Actuator body */}
        <rect x="20" y="14" width="44" height="18" rx="4.5" fill="url(#hx-metal)" stroke="#1e293b" strokeWidth="2" />
        <rect x="29" y="19" width="26" height="8" rx="2" fill="#0f172a" stroke="#2563eb" strokeWidth="1.4" />
        <circle cx="57" cy="23" r="1.8" fill="#10b981" />
        {/* Parallel sliding jaws */}
        <path d="M28 32V49L35 56" stroke="#0f172a" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M56 32V49L49 56" stroke="#0f172a" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M28 32V49L35 56" stroke="#cbd5e1" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M56 32V49L49 56" stroke="#cbd5e1" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        {/* Rubber grip pads */}
        <line x1="34" y1="49" x2="37" y2="53" stroke="#2563eb" strokeWidth="2.2" strokeLinecap="round" />
        <line x1="50" y1="49" x2="47" y2="53" stroke="#2563eb" strokeWidth="2.2" strokeLinecap="round" />
        {/* Aperture stroke guide */}
        <path d="M35 42H49" stroke="#2563eb" strokeWidth="1.8" strokeDasharray="2.5 2" />
        <circle cx="28" cy="32" r="2.6" fill="#2563eb" />
        <circle cx="56" cy="32" r="2.6" fill="#2563eb" />
      </g>
    );
  } else if (key.includes("dynamixel")) {
    graphic = (
      <g>
        <rect x="21" y="13" width="42" height="42" rx="6" fill="#0f172a" stroke="#334155" strokeWidth="2" />
        <rect x="26" y="18" width="32" height="32" rx="4" fill="#1e293b" stroke="#475569" strokeWidth="1.2" />
        <circle cx="42" cy="30" r="10" fill="url(#hx-metal)" stroke="#2563eb" strokeWidth="2" />
        <circle cx="42" cy="30" r="5" fill="#0f172a" />
        <circle cx="42" cy="30" r="1.8" fill="#60a5fa" />
        {/* TTL 3-pin bus header */}
        <rect x="33" y="44" width="18" height="4.5" rx="1.2" fill="#e2e8f0" />
        <circle cx="37" cy="46.2" r="1" fill="#0f172a" />
        <circle cx="42" cy="46.2" r="1" fill="#0f172a" />
        <circle cx="47" cy="46.2" r="1" fill="#0f172a" />
        <circle cx="54" cy="21" r="2" fill="#f59e0b" />
      </g>
    );
  } else if (key.includes("bldc") || key.includes("motor") || category === "actuator") {
    graphic = (
      <g>
        {/* Brushless outrunner stator outer bell */}
        <circle cx="42" cy="34" r="23" fill="url(#hx-metal)" stroke="#1e293b" strokeWidth="2" />
        <circle cx="42" cy="34" r="16.5" fill="#0f172a" stroke="#2563eb" strokeWidth="1.8" strokeDasharray="5 3" />
        {/* Copper stator winding lobes */}
        <circle cx="42" cy="21.5" r="3.1" fill="#f59e0b" stroke="#b45309" strokeWidth="0.9" />
        <circle cx="53" cy="27.8" r="3.1" fill="#f59e0b" stroke="#b45309" strokeWidth="0.9" />
        <circle cx="53" cy="40.2" r="3.1" fill="#f59e0b" stroke="#b45309" strokeWidth="0.9" />
        <circle cx="42" cy="46.5" r="3.1" fill="#f59e0b" stroke="#b45309" strokeWidth="0.9" />
        <circle cx="31" cy="40.2" r="3.1" fill="#f59e0b" stroke="#b45309" strokeWidth="0.9" />
        <circle cx="31" cy="27.8" r="3.1" fill="#f59e0b" stroke="#b45309" strokeWidth="0.9" />
        {/* Keyed output shaft */}
        <circle cx="42" cy="34" r="6.8" fill="#e2e8f0" stroke="#334155" strokeWidth="1.6" />
        <circle cx="42" cy="34" r="2.6" fill="#0f172a" />
      </g>
    );
  } else if (key.includes("camera") || category === "vision") {
    graphic = (
      <g>
        {/* Depth/RGB-D machined camera bar */}
        <rect x="13" y="18" width="58" height="32" rx="7.5" fill="url(#hx-metal)" stroke="#1e293b" strokeWidth="2" />
        <rect x="18" y="22" width="48" height="24" rx="4.5" fill="#0f172a" />
        {/* Primary optical lens */}
        <circle cx="38" cy="34" r="10.5" fill="#1e293b" stroke="#2563eb" strokeWidth="2" />
        <circle cx="38" cy="34" r="6.2" fill="#0f172a" stroke="#60a5fa" strokeWidth="1.3" />
        <circle cx="40.5" cy="31.5" r="2" fill="#93c5fd" />
        {/* Stereo IR emitter */}
        <circle cx="56" cy="34" r="4.8" fill="#1e293b" stroke="#38bdf8" strokeWidth="1.4" />
        <circle cx="56" cy="34" r="1.8" fill="#38bdf8" />
        {/* Status LED */}
        <circle cx="24" cy="27" r="2" fill="#10b981" />
      </g>
    );
  } else if (key.includes("encoder") || category === "feedback") {
    graphic = (
      <g>
        {/* Optical slotted codewheel */}
        <circle cx="37" cy="34" r="21" fill="url(#hx-metal)" stroke="#1e293b" strokeWidth="2" />
        <circle cx="37" cy="34" r="14" fill="#0f172a" />
        <circle cx="37" cy="34" r="10.5" fill="none" stroke="#10b981" strokeWidth="3.5" strokeDasharray="3.2 3.2" />
        <circle cx="37" cy="34" r="4.6" fill="#e2e8f0" stroke="#0f172a" strokeWidth="1.4" />
        {/* Quadrature optical readhead */}
        <rect x="52" y="23" width="18" height="22" rx="4" fill="#064e3b" stroke="#10b981" strokeWidth="1.8" />
        <line x1="56" y1="30" x2="66" y2="30" stroke="#6ee7b7" strokeWidth="1.7" />
        <line x1="56" y1="36" x2="64" y2="36" stroke="#6ee7b7" strokeWidth="1.7" />
        <circle cx="64" cy="40.5" r="1.4" fill="#34d399" />
      </g>
    );
  } else if (key.includes("range")) {
    graphic = (
      <g>
        {/* ToF / LiDAR emitter housing */}
        <rect x="13" y="16" width="24" height="36" rx="5.5" fill="#0f172a" stroke="#1e293b" strokeWidth="2" />
        <rect x="17" y="20" width="16" height="28" rx="3" fill="#1e293b" />
        <circle cx="25" cy="28" r="4.5" fill="#0f172a" stroke="#38bdf8" strokeWidth="1.7" />
        <circle cx="25" cy="40" r="4.5" fill="#0f172a" stroke="#2563eb" strokeWidth="1.7" />
        {/* Laser cone sweep */}
        <path d="M40 24 L69 12 L69 56 L40 44 Z" fill="#3b82f6" fillOpacity="0.1" />
        <path d="M44 26C48 30 48 38 44 42" stroke="#2563eb" strokeWidth="2.2" strokeLinecap="round" fill="none" />
        <path d="M52 20C59 27 59 41 52 48" stroke="#3b82f6" strokeOpacity="0.75" strokeWidth="2" strokeLinecap="round" fill="none" />
        <path d="M60 14C70 25 70 43 60 54" stroke="#60a5fa" strokeOpacity="0.5" strokeWidth="2" strokeLinecap="round" fill="none" />
      </g>
    );
  } else if (key.includes("imu") || category === "spatial") {
    graphic = (
      <g>
        {/* Precision MEMS IMU PCB */}
        <rect x="17" y="14" width="50" height="40" rx="6.5" fill="#0f172a" stroke="#334155" strokeWidth="2" />
        {/* Corner mounting pads */}
        <circle cx="23" cy="20" r="2" fill="#f59e0b" />
        <circle cx="61" cy="20" r="2" fill="#f59e0b" />
        <circle cx="23" cy="48" r="2" fill="#f59e0b" />
        <circle cx="61" cy="48" r="2" fill="#f59e0b" />
        {/* MEMS die */}
        <rect x="32" y="24" width="20" height="20" rx="3.5" fill="#1e293b" stroke="#64748b" strokeWidth="1.4" />
        {/* 3-Axis XYZ triad */}
        <line x1="42" y1="34" x2="58" y2="34" stroke="#ef4444" strokeWidth="2.2" strokeLinecap="round" />
        <line x1="42" y1="34" x2="42" y2="18" stroke="#3b82f6" strokeWidth="2.2" strokeLinecap="round" />
        <line x1="42" y1="34" x2="30" y2="45" stroke="#10b981" strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="42" cy="34" r="2.4" fill="#ffffff" />
      </g>
    );
  } else if (kind === "controller" || kind === "safety" || category === "service") {
    graphic = (
      <g>
        {/* HIYELX Compute / Controller Module */}
        <rect x="22" y="16" width="40" height="36" rx="7" fill="#0f172a" stroke="#2563eb" strokeWidth="2" />
        <rect x="30" y="24" width="24" height="20" rx="3" fill="#1e293b" stroke="#60a5fa" strokeWidth="1.4" />
        {/* Bus pins */}
        <line x1="15" y1="26" x2="22" y2="26" stroke="#64748b" strokeWidth="2" strokeLinecap="round" />
        <line x1="15" y1="34" x2="22" y2="34" stroke="#64748b" strokeWidth="2" strokeLinecap="round" />
        <line x1="15" y1="42" x2="22" y2="42" stroke="#64748b" strokeWidth="2" strokeLinecap="round" />
        <line x1="62" y1="26" x2="69" y2="26" stroke="#64748b" strokeWidth="2" strokeLinecap="round" />
        <line x1="62" y1="34" x2="69" y2="34" stroke="#64748b" strokeWidth="2" strokeLinecap="round" />
        <line x1="62" y1="42" x2="69" y2="42" stroke="#64748b" strokeWidth="2" strokeLinecap="round" />
        <circle cx="42" cy="34" r="3.5" fill="#38bdf8" />
      </g>
    );
  } else {
    graphic = (
      <g>
        <rect x="20" y="16" width="44" height="36" rx="7" fill="url(#hx-metal)" stroke="#334155" strokeWidth="2" />
        <circle cx="42" cy="34" r="9" fill="#eff6ff" stroke="#2563eb" strokeWidth="2" />
        <circle cx="42" cy="34" r="3" fill="#2563eb" />
      </g>
    );
  }

  return (
    <svg
      width={w}
      height={h}
      viewBox="0 0 84 68"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <defs>
        <linearGradient id="hx-metal" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#e2e8f0" />
        </linearGradient>
      </defs>
      {graphic}
    </svg>
  );
}

export interface SettingFieldSpec {
  readonly key: string;
  readonly label: string;
  readonly type: "number" | "text" | "select";
  readonly unit?: string;
  readonly step?: number;
  readonly options?: readonly string[];
}

export const MODEL_SETTING_SCHEMAS: Readonly<Record<string, readonly SettingFieldSpec[]>> = {
  "sim.servo": [
    { key: "profile", label: "Hardware Profile", type: "select", options: ["MG995", "XL430", "GENERIC"] },
    { key: "min_angle_deg", label: "Min Angle", type: "number", unit: "deg", step: 5 },
    { key: "max_angle_deg", label: "Max Angle", type: "number", unit: "deg", step: 5 },
    { key: "max_speed_deg_per_s", label: "Max Speed", type: "number", unit: "deg/s", step: 10 },
    { key: "max_torque_nm", label: "Max Torque", type: "number", unit: "Nm", step: 0.1 },
  ],
  "sim.bldc": [
    { key: "max_rpm", label: "Max Speed", type: "number", unit: "RPM", step: 50 },
    { key: "max_torque_nm", label: "Max Torque", type: "number", unit: "Nm", step: 0.5 },
  ],
  "sim.gripper": [
    { key: "min_aperture_m", label: "Min Aperture", type: "number", unit: "m", step: 0.005 },
    { key: "max_aperture_m", label: "Max Aperture", type: "number", unit: "m", step: 0.005 },
    { key: "max_force_n", label: "Max Grip Force", type: "number", unit: "N", step: 5 },
  ],
  "sim.imu": [{ key: "sample_rate_hz", label: "Sample Rate", type: "number", unit: "Hz", step: 10 }],
  "sim.encoder": [{ key: "resolution_cpr", label: "Resolution", type: "number", unit: "CPR", step: 256 }],
  "sim.range_sensor": [
    { key: "min_range_m", label: "Min Range", type: "number", unit: "m", step: 0.01 },
    { key: "max_range_m", label: "Max Range", type: "number", unit: "m", step: 0.5 },
    { key: "fov_deg", label: "Field of View", type: "number", unit: "deg", step: 1 },
  ],
  "mock.motor": [{ key: "max_rpm", label: "Max Speed", type: "number", unit: "RPM", step: 25 }],
  "mock.encoder": [{ key: "resolution", label: "Resolution", type: "number", unit: "CPR", step: 256 }],
  "mock.imu": [{ key: "sample_rate_hz", label: "Sample Rate", type: "number", unit: "Hz", step: 10 }],
  "mock.camera": [
    { key: "width", label: "Width", type: "number", unit: "px", step: 16 },
    { key: "height", label: "Height", type: "number", unit: "px", step: 16 },
    { key: "fps", label: "Frame Rate", type: "number", unit: "fps", step: 5 },
  ],
  "motor.dynamixel.xl430": [
    { key: "port", label: "Serial Port", type: "text" },
    { key: "baudrate", label: "Baudrate", type: "number", unit: "bps", step: 9600 },
    { key: "motor_id", label: "Protocol ID", type: "number", step: 1 },
  ],
};

/**
 * Produces 2-3 scannable engineering spec chips for a component card or Builder node.
 */
export function formatComponentQuickSpecs(
  model: string | null | undefined,
  settings: Readonly<Record<string, unknown>> | undefined,
): readonly string[] {
  if (!settings) return [];
  const chips: string[] = [];
  if (model === "sim.servo") {
    if (typeof settings["profile"] === "string") chips.push(settings["profile"]);
    if (
      typeof settings["min_angle_deg"] === "number" &&
      typeof settings["max_angle_deg"] === "number"
    ) {
      chips.push(`${settings["min_angle_deg"]}°..${settings["max_angle_deg"]}°`);
    }
    if (typeof settings["max_torque_nm"] === "number") {
      chips.push(`${settings["max_torque_nm"]} Nm`);
    }
    return chips;
  }
  if (model === "sim.bldc" || model === "mock.motor") {
    if (typeof settings["max_rpm"] === "number") chips.push(`${settings["max_rpm"]} RPM`);
    if (typeof settings["max_torque_nm"] === "number") chips.push(`${settings["max_torque_nm"]} Nm`);
    return chips;
  }
  if (model === "sim.gripper") {
    if (typeof settings["max_aperture_m"] === "number") {
      chips.push(`${Math.round(settings["max_aperture_m"] * 1000)} mm`);
    }
    if (typeof settings["max_force_n"] === "number") chips.push(`${settings["max_force_n"]} N`);
    return chips;
  }
  if (model === "sim.encoder" || model === "mock.encoder") {
    const cpr = settings["resolution_cpr"] ?? settings["resolution"];
    if (typeof cpr === "number") chips.push(`${cpr} CPR`);
    return chips;
  }
  if (model === "sim.imu" || model === "mock.imu") {
    if (typeof settings["sample_rate_hz"] === "number") chips.push(`${settings["sample_rate_hz"]} Hz`);
    return chips;
  }
  if (model === "sim.range_sensor") {
    if (typeof settings["max_range_m"] === "number") chips.push(`0..${settings["max_range_m"]} m`);
    if (typeof settings["fov_deg"] === "number") chips.push(`${settings["fov_deg"]}° FOV`);
    return chips;
  }
  if (model === "mock.camera") {
    if (typeof settings["width"] === "number" && typeof settings["height"] === "number") {
      chips.push(`${settings["width"]}×${settings["height"]}`);
    }
    if (typeof settings["fps"] === "number") chips.push(`${settings["fps"]} fps`);
    return chips;
  }
  for (const [key, val] of Object.entries(settings).slice(0, 2)) {
    if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
      chips.push(`${key}: ${String(val)}`);
    }
  }
  return chips;
}
