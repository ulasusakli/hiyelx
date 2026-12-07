import { useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Compass,
  Play,
  RotateCcw,
  Save,
  Sliders,
  X,
} from "lucide-react";
import type { LibraryDesignDetail } from "@hiyelx/api-client";
import { logicalToHardwareRad, type JointCalibration } from "@hiyelx/config-engine";

export interface CalibrationWizardEntry {
  readonly zero_offset_rad: number;
  readonly direction: 1 | -1;
  readonly trim_rad: number;
}

type WizardStep = 1 | 2 | 3;

const DEG_PER_RAD = 180 / Math.PI;
const RAD_PER_DEG = Math.PI / 180;
const TEST_JOG_DEG = 10;

const DEFAULT_ENTRY: CalibrationWizardEntry = {
  zero_offset_rad: 0,
  direction: 1,
  trim_rad: 0,
};

function radToDeg(rad: number): number {
  return rad * DEG_PER_RAD;
}

function degToRad(deg: number): number {
  return Number((deg * RAD_PER_DEG).toFixed(4));
}

function formatDeg(rad: number): string {
  const deg = radToDeg(rad);
  const sign = deg > 0.05 ? "+" : "";
  return `${sign}${deg.toFixed(1)}°`;
}

function isNonDefaultCalibration(cal: CalibrationWizardEntry): boolean {
  return cal.direction === -1 || Math.abs(cal.zero_offset_rad) > 1e-6 || Math.abs(cal.trim_rad) > 1e-6;
}

export function GuidedCalibrationWizard({
  design,
  initialCalibrations,
  saving = false,
  onSave,
  onCancel,
}: {
  readonly design: LibraryDesignDetail;
  readonly initialCalibrations: Readonly<Record<string, CalibrationWizardEntry>>;
  readonly saving?: boolean;
  readonly onSave: (calibrations: Readonly<Record<string, JointCalibration>>) => void;
  readonly onCancel: () => void;
}) {
  const actuatedJoints = useMemo(
    () => design.joints.filter((j) => j.joint_type !== "fixed"),
    [design.joints],
  );

  const [step, setStep] = useState<WizardStep>(1);
  const [activeJointIdx, setActiveJointIdx] = useState<number>(0);
  const [drafts, setDrafts] = useState<Record<string, CalibrationWizardEntry>>(() => {
    const seeded: Record<string, CalibrationWizardEntry> = {};
    for (const j of actuatedJoints) {
      seeded[j.name] = initialCalibrations[j.name] ?? DEFAULT_ENTRY;
    }
    return seeded;
  });

  // Simulated / live bench jog angle in degrees for Step 1 zero capture
  const [measuredMotorDegByJoint, setMeasuredMotorDegByJoint] = useState<Record<string, number>>(
    () => {
      const init: Record<string, number> = {};
      for (const j of actuatedJoints) {
        const existing = initialCalibrations[j.name] ?? DEFAULT_ENTRY;
        init[j.name] = Number(radToDeg(existing.zero_offset_rad).toFixed(1));
      }
      return init;
    },
  );
  const [verifiedJoints, setVerifiedJoints] = useState<ReadonlySet<string>>(() => new Set());
  const [testMoveActive, setTestMoveActive] = useState(false);

  const activeJoint = actuatedJoints[activeJointIdx] ?? actuatedJoints[0] ?? null;

  if (!activeJoint) {
    return (
      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold text-slate-950">Guided Calibration</h4>
          <button
            type="button"
            aria-label="Close Guided Calibration Wizard"
            onClick={onCancel}
            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
        <p className="text-[11px] text-slate-500">
          This robot design has no actuated joints to calibrate.
        </p>
      </div>
    );
  }

  const activeCal = drafts[activeJoint.name] ?? DEFAULT_ENTRY;
  const activeMeasuredDeg = measuredMotorDegByJoint[activeJoint.name] ?? 0;

  function patchActiveCal(patch: Partial<CalibrationWizardEntry>) {
    if (!activeJoint) return;
    setDrafts((prev) => ({
      ...prev,
      [activeJoint.name]: { ...(prev[activeJoint.name] ?? DEFAULT_ENTRY), ...patch },
    }));
  }

  function setMeasuredDeg(nextDeg: number) {
    if (!activeJoint || !Number.isFinite(nextDeg)) return;
    const clamped = Math.max(-180, Math.min(180, Number(nextDeg.toFixed(1))));
    setMeasuredMotorDegByJoint((prev) => ({
      ...prev,
      [activeJoint.name]: clamped,
    }));
  }

  function handleCaptureZero() {
    if (!activeJoint) return;
    patchActiveCal({ zero_offset_rad: degToRad(activeMeasuredDeg) });
    setVerifiedJoints((prev) => {
      const next = new Set(prev);
      next.add(activeJoint.name);
      return next;
    });
  }

  function handleSelectDirection(direction: 1 | -1) {
    if (!activeJoint) return;
    patchActiveCal({ direction });
    setVerifiedJoints((prev) => {
      const next = new Set(prev);
      next.add(activeJoint.name);
      return next;
    });
  }

  function handleSelectJoint(index: number) {
    setActiveJointIdx(index);
    setTestMoveActive(false);
  }

  function handleResetAll() {
    const cleared: Record<string, CalibrationWizardEntry> = {};
    const clearedDeg: Record<string, number> = {};
    for (const j of actuatedJoints) {
      cleared[j.name] = DEFAULT_ENTRY;
      clearedDeg[j.name] = 0;
    }
    setDrafts(cleared);
    setMeasuredMotorDegByJoint(clearedDeg);
    setVerifiedJoints(new Set());
    setTestMoveActive(false);
  }

  function handleSaveAll() {
    const out: Record<string, JointCalibration> = {};
    for (const j of actuatedJoints) {
      const c = drafts[j.name] ?? DEFAULT_ENTRY;
      out[j.name] = {
        zero_offset_rad: c.zero_offset_rad,
        direction: c.direction,
        trim_rad: c.trim_rad,
      };
    }
    onSave(out);
  }

  const zeroHwRad = logicalToHardwareRad(0, activeCal);
  const testTargetHwRad = logicalToHardwareRad(degToRad(TEST_JOG_DEG), activeCal);
  const hasNextJoint = activeJointIdx < actuatedJoints.length - 1;

  return (
    <div
      aria-label="Guided Calibration Wizard"
      className="space-y-3.5 rounded-2xl border border-indigo-200 bg-white p-3.5 shadow-2xs"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-600 uppercase">
            <Compass className="h-3 w-3" aria-hidden="true" />
            3-Step Calibration Wizard
          </p>
          <h4 className="text-xs font-semibold text-slate-950">{design.name}</h4>
        </div>
        <button
          type="button"
          aria-label="Close Guided Calibration Wizard"
          onClick={onCancel}
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* 3-Step Progress Indicator */}
      <ol
        aria-label="Calibration wizard steps"
        className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100/80 p-1 text-[10px] font-medium"
      >
        {(
          [
            { id: 1 as const, label: "1. Zero Pose" },
            { id: 2 as const, label: "2. Direction" },
            { id: 3 as const, label: "3. Save" },
          ] as const
        ).map((item) => {
          const active = step === item.id;
          const completed = step > item.id;
          return (
            <li key={item.id}>
              <button
                type="button"
                aria-current={active ? "step" : undefined}
                onClick={() => {
                  setStep(item.id);
                  setTestMoveActive(false);
                }}
                className={`flex w-full items-center justify-center gap-1 rounded-lg px-2 py-1 transition ${
                  active
                    ? "bg-white font-semibold text-indigo-700 shadow-2xs"
                    : completed
                      ? "text-emerald-700 hover:bg-white/70"
                      : "text-slate-500 hover:text-slate-800"
                }`}
              >
                {completed && <Check className="h-3 w-3" aria-hidden="true" />}
                <span>{item.label}</span>
              </button>
            </li>
          );
        })}
      </ol>

      {/* Joint Selector Strip (Steps 1 & 2) */}
      {step !== 3 && (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[10px] text-slate-500">
            <span>
              Joint {activeJointIdx + 1} of {actuatedJoints.length}
            </span>
            <span className="font-mono text-slate-700">{activeJoint.name}</span>
          </div>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Select joint to calibrate">
            {actuatedJoints.map((joint, idx) => {
              const selected = idx === activeJointIdx;
              const isCal =
                verifiedJoints.has(joint.name) ||
                isNonDefaultCalibration(drafts[joint.name] ?? DEFAULT_ENTRY);
              return (
                <button
                  key={joint.name}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => handleSelectJoint(idx)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 font-mono text-[10px] transition ${
                    selected
                      ? "border-indigo-500 bg-indigo-50 font-semibold text-indigo-800"
                      : isCal
                        ? "border-emerald-200 bg-emerald-50/70 text-emerald-800 hover:border-emerald-300"
                        : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                  }`}
                >
                  {isCal && <Check className="h-2.5 w-2.5" aria-hidden="true" />}
                  {joint.name}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* STEP 1: Move to Zero & Capture */}
      {step === 1 && (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
          <div>
            <p className="text-[11px] font-semibold text-slate-900">
              Step 1 · Set neutral zero for{" "}
              <span className="font-mono text-indigo-700">{activeJoint.name}</span>
            </p>
            <p className="mt-0.5 text-[10.5px] text-slate-600">
              Align this joint to its neutral zero pose, then capture the current motor position.
            </p>
          </div>

          <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-2.5">
            <div className="flex items-center justify-between text-[10.5px]">
              <span className="font-medium text-slate-700">Current motor angle</span>
              <span className="font-mono font-semibold text-slate-950">
                {activeMeasuredDeg.toFixed(1)}° ({degToRad(activeMeasuredDeg).toFixed(3)} rad)
              </span>
            </div>

            <input
              type="range"
              min={-180}
              max={180}
              step={0.5}
              aria-label={`Measured motor angle in degrees for ${activeJoint.name}`}
              value={activeMeasuredDeg}
              onChange={(e) => setMeasuredDeg(Number(e.target.value))}
              className="w-full accent-indigo-600"
            />

            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="inline-flex items-center gap-1">
                {([-5, -1, 1, 5] as const).map((delta) => (
                  <button
                    key={delta}
                    type="button"
                    aria-label={`Jog ${activeJoint.name} by ${delta > 0 ? `+${delta}` : delta} degrees`}
                    onClick={() => setMeasuredDeg(activeMeasuredDeg + delta)}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] font-medium text-slate-700 hover:bg-slate-100"
                  >
                    {delta > 0 ? `+${delta}°` : `${delta}°`}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={handleCaptureZero}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[10.5px] font-semibold text-white transition hover:bg-indigo-700"
              >
                <Check className="h-3 w-3" aria-hidden="true" />
                Capture Zero Position
              </button>
            </div>
          </div>

          {/* Optional Fine Trim in Degrees */}
          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 text-[10.5px]">
            <span className="inline-flex items-center gap-1 text-slate-600">
              <Sliders className="h-3 w-3 text-slate-400" aria-hidden="true" />
              Fine trim:{" "}
              <strong className="font-mono text-slate-900">{formatDeg(activeCal.trim_rad)}</strong>
            </span>
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                aria-label={`Decrease trim for ${activeJoint.name}`}
                onClick={() =>
                  patchActiveCal({
                    trim_rad: degToRad(radToDeg(activeCal.trim_rad) - 0.5),
                  })
                }
                className="rounded border border-slate-200 px-1.5 py-0.5 font-mono text-[10px] text-slate-700 hover:bg-slate-100"
              >
                -0.5°
              </button>
              <button
                type="button"
                aria-label={`Increase trim for ${activeJoint.name}`}
                onClick={() =>
                  patchActiveCal({
                    trim_rad: degToRad(radToDeg(activeCal.trim_rad) + 0.5),
                  })
                }
                className="rounded border border-slate-200 px-1.5 py-0.5 font-mono text-[10px] text-slate-700 hover:bg-slate-100"
              >
                +0.5°
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="font-mono text-[10px] text-slate-500">
              Saved zero: {formatDeg(activeCal.zero_offset_rad)}
            </span>
            <button
              type="button"
              onClick={() => {
                setTestMoveActive(false);
                setStep(2);
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-950 px-3 py-1.5 text-[10.5px] font-semibold text-white hover:bg-blue-600"
            >
              Next: Check Direction
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 2: Verify Direction (+1 Normal vs -1 Inverted) */}
      {step === 2 && (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
          <div>
            <p className="text-[11px] font-semibold text-slate-900">
              Step 2 · Check movement direction for{" "}
              <span className="font-mono text-indigo-700">{activeJoint.name}</span>
            </p>
            <p className="mt-0.5 text-[10.5px] text-slate-600">
              Run a gentle +{TEST_JOG_DEG}° test move and confirm whether the joint moves in the
              expected positive direction.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-2.5">
            <div className="text-[10.5px]">
              <span className="block font-medium text-slate-800">
                Test +{TEST_JOG_DEG}° logical jog
              </span>
              <span className="font-mono text-[10px] text-slate-500">
                Motor target: {formatDeg(zeroHwRad)} → {formatDeg(testTargetHwRad)} (
                {activeCal.direction === 1 ? "Normal +1" : "Inverted -1"})
              </span>
            </div>
            <button
              type="button"
              onClick={() => setTestMoveActive(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[10.5px] font-semibold text-indigo-700 hover:bg-indigo-600 hover:text-white"
            >
              <Play className="h-3 w-3" aria-hidden="true" />
              Test +{TEST_JOG_DEG}° Move
            </button>
          </div>

          {testMoveActive && (
            <p
              role="status"
              className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[10.5px] text-blue-900"
            >
              Command preview sent: logical +{TEST_JOG_DEG}° maps to motor angle{" "}
              <span className="font-mono font-semibold">{formatDeg(testTargetHwRad)}</span> (zero
              anchor stays fixed at{" "}
              <span className="font-mono font-semibold">{formatDeg(zeroHwRad)}</span>).
            </p>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              aria-pressed={activeCal.direction === 1}
              onClick={() => handleSelectDirection(1)}
              className={`rounded-xl border p-2.5 text-left transition ${
                activeCal.direction === 1
                  ? "border-emerald-400 bg-emerald-50 text-emerald-900 ring-1 ring-emerald-200"
                  : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
              }`}
            >
              <span className="block text-[11px] font-semibold">Yes, moved right (+1)</span>
              <span className="mt-0.5 block text-[10px] opacity-80">Keep normal direction</span>
            </button>

            <button
              type="button"
              aria-pressed={activeCal.direction === -1}
              onClick={() => handleSelectDirection(-1)}
              className={`rounded-xl border p-2.5 text-left transition ${
                activeCal.direction === -1
                  ? "border-amber-400 bg-amber-50 text-amber-950 ring-1 ring-amber-200"
                  : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
              }`}
            >
              <span className="block text-[11px] font-semibold">Moved backwards (-1)</span>
              <span className="mt-0.5 block text-[10px] opacity-80">Flip motor direction</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[10.5px] font-medium text-slate-700 hover:bg-slate-100"
            >
              <ArrowLeft className="h-3 w-3" aria-hidden="true" />
              Back
            </button>
            <div className="flex items-center gap-1.5">
              {hasNextJoint && (
                <button
                  type="button"
                  onClick={() => {
                    handleSelectJoint(activeJointIdx + 1);
                    setStep(1);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-[10.5px] font-semibold text-indigo-700 hover:bg-indigo-100"
                >
                  Next Joint
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setStep(3)}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-950 px-3 py-1.5 text-[10.5px] font-semibold text-white hover:bg-blue-600"
              >
                Review &amp; Save
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 3: Review & Save Strictly to robot.yaml */}
      {step === 3 && (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
          <div>
            <p className="text-[11px] font-semibold text-slate-900">
              Step 3 · Review &amp; save machine calibration
            </p>
            <p className="mt-0.5 text-[10.5px] text-slate-600">
              Calibration is saved strictly in this machine&apos;s{" "}
              <span className="font-mono">robot.yaml</span> — shared{" "}
              <span className="font-mono">design.yaml</span> stays untouched.
            </p>
          </div>

          <div className="space-y-1">
            {actuatedJoints.map((joint, idx) => {
              const cal = drafts[joint.name] ?? DEFAULT_ENTRY;
              const customized = isNonDefaultCalibration(cal) || verifiedJoints.has(joint.name);
              return (
                <div
                  key={joint.name}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[10.5px]"
                >
                  <button
                    type="button"
                    onClick={() => {
                      handleSelectJoint(idx);
                      setStep(1);
                    }}
                    className="truncate font-mono font-semibold text-slate-800 hover:text-indigo-700"
                  >
                    {joint.name}
                  </button>
                  <div className="flex items-center gap-2 font-mono text-[10px]">
                    <span className="text-slate-600">zero {formatDeg(cal.zero_offset_rad)}</span>
                    <span
                      className={`rounded px-1.5 py-0.5 font-semibold ${
                        cal.direction === 1
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-amber-50 text-amber-800"
                      }`}
                    >
                      {cal.direction === 1 ? "+1" : "-1"}
                    </span>
                    {Math.abs(cal.trim_rad) > 1e-6 && (
                      <span className="text-slate-500">trim {formatDeg(cal.trim_rad)}</span>
                    )}
                    {customized && (
                      <CheckCircle2
                        className="h-3.5 w-3.5 text-emerald-600"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[10.5px] font-medium text-slate-700 hover:bg-slate-100"
              >
                <ArrowLeft className="h-3 w-3" aria-hidden="true" />
                Back
              </button>
              <button
                type="button"
                onClick={handleResetAll}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[10.5px] font-medium text-slate-600 hover:bg-slate-100"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                Reset
              </button>
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveAll}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-3.5 py-2 text-[11px] font-semibold text-white transition hover:bg-emerald-600 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              {saving ? "Saving…" : "Save Calibration to robot.yaml"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
