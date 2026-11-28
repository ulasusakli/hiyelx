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

  if (key.includes("servo")) {
    graphic = (
      <g>
        {/* Servo housing + mounting tabs */}
        <rect x="20" y="20" width="44" height="34" rx="6" fill="#ffffff" stroke="#334155" strokeWidth="2" />
        <rect x="13" y="27" width="7" height="20" rx="2" fill="#e2e8f0" stroke="#64748b" strokeWidth="1.4" />
        <rect x="64" y="27" width="7" height="20" rx="2" fill="#e2e8f0" stroke="#64748b" strokeWidth="1.4" />
        <rect x="26" y="25" width="16" height="24" rx="3" fill="#f1f5f9" />
        {/* Angle sweep arc */}
        <path d="M 46 15 A 20 20 0 0 1 68 33" stroke="#2563eb" strokeWidth="1.6" strokeDasharray="3 2.5" fill="none" />
        {/* Spline horn & pivot */}
        <line x1="50" y1="37" x2="64" y2="23" stroke="#0f172a" strokeWidth="4.5" strokeLinecap="round" />
        <circle cx="50" cy="37" r="7.5" fill="#eff6ff" stroke="#2563eb" strokeWidth="2" />
        <circle cx="50" cy="37" r="2.5" fill="#2563eb" />
      </g>
    );
  } else if (key.includes("gripper")) {
    graphic = (
      <g>
        {/* Actuator base */}
        <rect x="24" y="14" width="36" height="16" rx="4" fill="#ffffff" stroke="#334155" strokeWidth="2" />
        <rect x="33" y="18" width="18" height="7" rx="2" fill="#eff6ff" stroke="#2563eb" strokeWidth="1.4" />
        {/* Parallel jaws */}
        <path d="M30 30V48L36 54" stroke="#0f172a" strokeWidth="3.8" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M54 30V48L48 54" stroke="#0f172a" strokeWidth="3.8" strokeLinecap="round" strokeLinejoin="round" />
        {/* Aperture motion arrows */}
        <path d="M36 41H48" stroke="#2563eb" strokeWidth="1.8" strokeDasharray="2.5 2" />
        <circle cx="30" cy="30" r="2.4" fill="#2563eb" />
        <circle cx="54" cy="30" r="2.4" fill="#2563eb" />
      </g>
    );
  } else if (key.includes("bldc") || key.includes("motor") || category === "actuator") {
    graphic = (
      <g>
        {/* Brushless stator outer ring */}
        <circle cx="42" cy="34" r="21" fill="#ffffff" stroke="#334155" strokeWidth="2" />
        <circle cx="42" cy="34" r="14.5" fill="#f8fafc" stroke="#2563eb" strokeWidth="1.8" strokeDasharray="5 3" />
        {/* Copper coil lobes */}
        <circle cx="42" cy="22" r="2.6" fill="#d97706" />
        <circle cx="53" cy="29" r="2.6" fill="#d97706" />
        <circle cx="53" cy="39" r="2.6" fill="#d97706" />
        <circle cx="42" cy="46" r="2.6" fill="#d97706" />
        <circle cx="31" cy="39" r="2.6" fill="#d97706" />
        <circle cx="31" cy="29" r="2.6" fill="#d97706" />
        {/* Keyed output shaft */}
        <circle cx="42" cy="34" r="6" fill="#0f172a" />
        <circle cx="42" cy="34" r="2.2" fill="#ffffff" />
      </g>
    );
  } else if (key.includes("camera") || category === "vision") {
    graphic = (
      <g>
        {/* Camera body */}
        <rect x="17" y="18" width="50" height="32" rx="7" fill="#ffffff" stroke="#334155" strokeWidth="2" />
        {/* Optical barrel */}
        <circle cx="42" cy="34" r="12.5" fill="#0f172a" stroke="#2563eb" strokeWidth="2" />
        <circle cx="42" cy="34" r="7.5" fill="#1e293b" stroke="#60a5fa" strokeWidth="1.3" />
        <circle cx="45" cy="31" r="2.2" fill="#93c5fd" />
        {/* Status LED */}
        <circle cx="58" cy="24" r="2" fill="#10b981" />
      </g>
    );
  } else if (key.includes("encoder") || category === "feedback") {
    graphic = (
      <g>
        {/* Optical slotted codewheel */}
        <circle cx="38" cy="34" r="19" fill="#ffffff" stroke="#334155" strokeWidth="2" />
        <circle cx="38" cy="34" r="12" fill="none" stroke="#059669" strokeWidth="3.5" strokeDasharray="3.5 3.5" />
        <circle cx="38" cy="34" r="4.5" fill="#0f172a" />
        {/* Quadrature optical readhead */}
        <rect x="52" y="24" width="16" height="20" rx="3.5" fill="#ecfdf5" stroke="#059669" strokeWidth="1.8" />
        <line x1="56" y1="30" x2="64" y2="30" stroke="#059669" strokeWidth="1.6" />
        <line x1="56" y1="36" x2="62" y2="36" stroke="#059669" strokeWidth="1.6" />
      </g>
    );
  } else if (key.includes("range")) {
    graphic = (
      <g>
        {/* ToF / Ultrasonic emitter board */}
        <rect x="15" y="18" width="22" height="32" rx="5" fill="#ffffff" stroke="#334155" strokeWidth="2" />
        <circle cx="26" cy="27" r="4.5" fill="#0f172a" stroke="#2563eb" strokeWidth="1.5" />
        <circle cx="26" cy="41" r="4.5" fill="#0f172a" stroke="#2563eb" strokeWidth="1.5" />
        {/* Conical wave arcs */}
        <path d="M44 26C48 30 48 38 44 42" stroke="#2563eb" strokeWidth="2" strokeLinecap="round" fill="none" />
        <path d="M52 20C59 27 59 41 52 48" stroke="#3b82f6" strokeOpacity="0.7" strokeWidth="2" strokeLinecap="round" fill="none" />
        <path d="M60 15C70 25 70 43 60 53" stroke="#60a5fa" strokeOpacity="0.45" strokeWidth="2" strokeLinecap="round" fill="none" />
      </g>
    );
  } else if (key.includes("imu") || category === "spatial") {
    graphic = (
      <g>
        {/* MEMS IMU PCB */}
        <rect x="20" y="16" width="44" height="36" rx="6" fill="#ffffff" stroke="#334155" strokeWidth="2" />
        <rect x="33" y="25" width="18" height="18" rx="3" fill="#0f172a" />
        {/* 3-Axis XYZ triad */}
        <line x1="42" y1="34" x2="57" y2="34" stroke="#ef4444" strokeWidth="2" strokeLinecap="round" />
        <line x1="42" y1="34" x2="42" y2="19" stroke="#2563eb" strokeWidth="2" strokeLinecap="round" />
        <line x1="42" y1="34" x2="31" y2="44" stroke="#10b981" strokeWidth="2" strokeLinecap="round" />
        <circle cx="42" cy="34" r="2.2" fill="#ffffff" />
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
        <rect x="20" y="16" width="44" height="36" rx="7" fill="#ffffff" stroke="#334155" strokeWidth="2" />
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
