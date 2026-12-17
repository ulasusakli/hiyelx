/**
 * HIYELX Cortex — Local-First Natural-Language VLA Task Planner.
 *
 * Translates bilingual (Turkish & English) multi-step commands grounded in the live
 * Working Environment v2 (objects + semantic colored zones + obstacles) into executable
 * 50 Hz HIYELX motion sequences across all robot archetypes:
 *   - Manipulators (Discobolus A6, Kouros S5)
 *   - Bimanual Dual-Arm (Laocoon B8)
 *   - Differential-Drive AMR (Nike R2)
 *   - Optical Pan-Tilt Gimbal (Apollo G2)
 *
 * Clean CortexBackend interface supports future plug-in local VLA / ONNX / LLM models
 * without changing the UI or motion execution contract.
 */

import type {
  JointPositions,
  KinematicChainSpec,
  KinematicGroupChain,
  MotionTaskStep,
  RobotArchetype,
  WorkspaceObstacle,
} from "./index.ts";
import { getDefaultJointPositions } from "./index.ts";
import {
  buildAmrNavigationSteps,
  buildSinglePickAndPlaceSteps,
  resolveChainArchetype,
  solveGimbalAimAngles,
  solveSafeCartesianPose,
  type RoutineSceneWorkpiece,
  type RoutineSceneZone,
} from "./routines.ts";

export type CortexIntentKind =
  | "pick_and_place"
  | "handover"
  | "navigate_to"
  | "inspect"
  | "wait"
  | "return_home";

export interface CortexMissingEntitySuggestion {
  readonly kind: "workpiece" | "zone";
  readonly label: string;
  readonly colorName: string;
  readonly colorHex: string;
  readonly shape: "cube" | "box" | "cylinder" | "sphere" | "rect" | "circle";
  readonly zoneKind?: "place" | "pick" | "keep_out" | "waypoint" | "inspect";
}

export interface CortexCompiledAction {
  readonly index: number;
  readonly rawClause: string;
  readonly intent: CortexIntentKind;
  readonly status: "ready" | "warning" | "missing_entity";
  readonly summary: string;
  readonly limbHint?: "left" | "right" | null;
  readonly matchedObjectId?: string | null;
  readonly matchedObjectName?: string | null;
  readonly matchedZoneId?: string | null;
  readonly matchedZoneName?: string | null;
  readonly detail?: string;
}

export interface CortexPlanRequest {
  readonly prompt: string;
  readonly chain: KinematicChainSpec;
  readonly robotGroups?: readonly KinematicGroupChain[];
  readonly activeGroupId?: string | null;
  readonly workpieces: readonly RoutineSceneWorkpiece[];
  readonly zones: readonly RoutineSceneZone[];
  readonly obstacles: readonly WorkspaceObstacle[];
  readonly dropZone: readonly [number, number, number];
}

export interface CortexPlanResult {
  readonly ok: boolean;
  readonly backendId: string;
  readonly archetype: RobotArchetype;
  readonly normalizedPrompt: string;
  readonly actions: readonly CortexCompiledAction[];
  readonly steps: readonly MotionTaskStep[];
  readonly missingEntities: readonly CortexMissingEntitySuggestion[];
  readonly warnings: readonly string[];
  readonly summary: string;
}

export interface CortexBackend {
  readonly id: string;
  readonly label: string;
  readonly kind: "local_symbolic" | "vla_policy" | "local_llm";
  readonly plan: (request: CortexPlanRequest) => CortexPlanResult;
}

const COLOR_SYNONYMS: readonly {
  readonly colorName: string;
  readonly hex: string;
  readonly labelEn: string;
  readonly tokens: readonly string[];
}[] = [
  { colorName: "blue", hex: "#2563eb", labelEn: "Blue", tokens: ["mavi", "lacivert", "blue"] },
  { colorName: "red", hex: "#dc2626", labelEn: "Red", tokens: ["kirmizi", "kırmızı", "red"] },
  { colorName: "green", hex: "#10b981", labelEn: "Green", tokens: ["yesil", "yeşil", "green"] },
  { colorName: "purple", hex: "#9333ea", labelEn: "Purple", tokens: ["mor", "lila", "eflatun", "purple", "violet"] },
  { colorName: "yellow", hex: "#eab308", labelEn: "Yellow", tokens: ["sari", "sarı", "yellow"] },
  { colorName: "orange", hex: "#ea580c", labelEn: "Orange", tokens: ["turuncu", "orange"] },
  { colorName: "cyan", hex: "#0891b2", labelEn: "Cyan", tokens: ["camgobegi", "camgöbeği", "turkuaz", "cyan"] },
  { colorName: "slate", hex: "#475569", labelEn: "Slate", tokens: ["gri", "metalik", "gray", "grey", "slate"] },
];

const SHAPE_SYNONYMS: readonly {
  readonly shape: "cube" | "box" | "cylinder" | "sphere";
  readonly labelEn: string;
  readonly tokens: readonly string[];
}[] = [
  { shape: "cube", labelEn: "Cube", tokens: ["kup", "küp", "cube", "blok", "block"] },
  { shape: "box", labelEn: "Box", tokens: ["kutu", "prizma", "sandik", "sandık", "box", "crate", "prism"] },
  { shape: "cylinder", labelEn: "Cylinder", tokens: ["silindir", "tup", "tüp", "cylinder", "cyl"] },
  { shape: "sphere", labelEn: "Sphere", tokens: ["kure", "küre", "top", "sphere", "ball", "beacon"] },
];

function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .replace(/ı/g, "i")
    .replace(/İ/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[’'`]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function splitClauses(prompt: string): readonly string[] {
  const cleaned = prompt.trim();
  if (!cleaned) return [];
  // Split on Turkish and English sequence connectors as well as semicolons / commas / newlines
  const parts = cleaned
    .split(
      /(?:\s*;\s*|\s*\n+\s*|\s*,\s*(?:ardından|ardindan|daha sonra|sonra|ve sonra|then|and then|after that|next)\s+|\s+(?:ardından|ardindan|daha sonra|ve sonra|and then|after that)\s+|\s*,\s*|\s+then\s+)/i,
    )
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return parts.length > 0 ? parts : [cleaned];
}

function findColorsWithPositions(normClause: string): readonly {
  readonly colorName: string;
  readonly hex: string;
  readonly labelEn: string;
  readonly index: number;
}[] {
  const hits: { colorName: string; hex: string; labelEn: string; index: number }[] = [];
  for (const entry of COLOR_SYNONYMS) {
    for (const tok of entry.tokens) {
      const normTok = normalizeText(tok);
      const regex = new RegExp(`(?:^|\\b)${normTok}[a-z]*`, "g");
      let m: RegExpExecArray | null;
      while ((m = regex.exec(normClause)) !== null) {
        hits.push({
          colorName: entry.colorName,
          hex: entry.hex,
          labelEn: entry.labelEn,
          index: m.index,
        });
      }
    }
  }
  hits.sort((a, b) => a.index - b.index);
  // Deduplicate overlapping matches at same index
  const deduped: typeof hits = [];
  for (const h of hits) {
    if (deduped.length === 0 || Math.abs(deduped[deduped.length - 1]!.index - h.index) > 2) {
      deduped.push(h);
    }
  }
  return deduped;
}

function findShapeInText(normClause: string): {
  readonly shape: "cube" | "box" | "cylinder" | "sphere";
  readonly labelEn: string;
} | null {
  for (const entry of SHAPE_SYNONYMS) {
    for (const tok of entry.tokens) {
      const normTok = normalizeText(tok);
      if (new RegExp(`(?:^|\\b)${normTok}`).test(normClause)) {
        return { shape: entry.shape, labelEn: entry.labelEn };
      }
    }
  }
  return null;
}

function detectIntent(norm: string, archetype: RobotArchetype): CortexIntentKind {
  if (/(?:eve don|baslangica don|home|return home|sifirla|reset pose)/.test(norm)) {
    return "return_home";
  }
  if (/(?:bekle|durakla|wait|pause|dwell)/.test(norm) && !/(?:al|pick|birak|place|git|go|bak|track)/.test(norm)) {
    return "wait";
  }
  if (/(?:aktar|devret|el degistir|handover|pass to|transfer to)/.test(norm)) {
    return "handover";
  }
  if (
    archetype === "amr_diff" ||
    /(?:devriye|patrol|istasyona git|sur|drive|navigate|go to|git|ilerle|sarj|dock)/.test(norm)
  ) {
    if (!/(?:al|pick|grab|tut|kaldir)/.test(norm)) {
      return "navigate_to";
    }
  }
  if (
    archetype === "gimbal" ||
    /(?:bak|izle|tara|odaklan|takip|incele|look|track|scan|inspect|aim|focus)/.test(norm)
  ) {
    if (!/(?:al|pick|birak|place|koy)/.test(norm)) {
      return "inspect";
    }
  }
  return "pick_and_place";
}

function detectLimbHint(norm: string): "left" | "right" | null {
  if (/(?:sol kol|sol el|left arm|arm_left|left hand)/.test(norm)) return "left";
  if (/(?:sag kol|sag el|right arm|arm_right|right hand)/.test(norm)) return "right";
  return null;
}

function matchWorkpiece(
  normClause: string,
  colorHint: string | null,
  shapeHint: "cube" | "box" | "cylinder" | "sphere" | null,
  workpieces: readonly RoutineSceneWorkpiece[],
  alreadyMovedIds: ReadonlySet<string>,
): RoutineSceneWorkpiece | null {
  let best: RoutineSceneWorkpiece | null = null;
  let bestScore = -1;

  for (const wp of workpieces) {
    const wpName = normalizeText(wp.name);
    const wpColor = normalizeText(wp.colorName ?? "");
    let score = 0;

    if (normClause.includes(wpName) || normClause.includes(normalizeText(wp.id))) {
      score += 10;
    }
    if (colorHint) {
      if (wpColor === colorHint || wpName.includes(colorHint)) {
        score += 6;
      } else {
        continue; // Explicit color mismatch — fail closed so we offer missing-entity quick-add!
      }
    }
    if (shapeHint) {
      if (wp.shape === shapeHint || (shapeHint === "cube" && wp.shape === "box")) {
        score += 4;
      } else if (colorHint) {
        score += 0; // Color matched, shape slightly different
      } else {
        continue;
      }
    }
    if (!alreadyMovedIds.has(wp.id)) {
      score += 1;
    }
    if (score > bestScore && score > 0) {
      bestScore = score;
      best = wp;
    }
  }

  // If no color/shape was specified at all (e.g. "nesneyi al yeşil alana bırak"), pick first unmoved workpiece
  if (!best && !colorHint && !shapeHint && workpieces.length > 0) {
    return workpieces.find((w) => !alreadyMovedIds.has(w.id)) ?? workpieces[0] ?? null;
  }
  return best;
}

function matchZone(
  normClause: string,
  colorHint: string | null,
  preferredKinds: readonly RoutineSceneZone["kind"][],
  zones: readonly RoutineSceneZone[],
): RoutineSceneZone | null {
  let best: RoutineSceneZone | null = null;
  let bestScore = -1;

  for (const z of zones) {
    if (z.kind === "keep_out") continue;
    const zName = normalizeText(z.name);
    const zColor = normalizeText(z.colorName);
    let score = 0;

    if (normClause.includes(zName) || normClause.includes(normalizeText(z.id))) {
      score += 12;
    }
    // Check explicit station letter (e.g. "istasyon a", "station b", "dock", "handover")
    if (/(?:istasyon a|station a|\ba\b)/.test(normClause) && zName.includes("station a")) score += 9;
    if (/(?:istasyon b|station b|\bb\b)/.test(normClause) && zName.includes("station b")) score += 9;
    if (/(?:sarj|dock|charging)/.test(normClause) && zName.includes("dock")) score += 9;
    if (/(?:handover|aktarim|merkez|orta)/.test(normClause) && zName.includes("handover")) score += 9;

    if (colorHint) {
      if (zColor === colorHint || zName.includes(colorHint)) {
        score += 7;
      } else if (score === 0) {
        continue; // Explicit zone color mismatch
      }
    }
    if (preferredKinds.includes(z.kind)) {
      score += 2;
    }
    if (score > bestScore && score > 2) {
      bestScore = score;
      best = z;
    }
  }

  if (!best && !colorHint) {
    return zones.find((z) => preferredKinds.includes(z.kind)) ?? null;
  }
  return best;
}

export function getCortexSamplePrompts(archetype: RobotArchetype): readonly {
  readonly label: string;
  readonly prompt: string;
}[] {
  if (archetype === "bimanual") {
    return [
      {
        label: "TR · Çift Renk Ayırma",
        prompt: "Mavi küpü al yeşil alana bırak, ardından kırmızı silindiri al mor alana bırak",
      },
      {
        label: "TR · Merkez Aktarım",
        prompt: "Mavi küpü al merkez handover alanına aktar",
      },
      {
        label: "EN · Dual Pick & Place",
        prompt: "Pick the blue cube and place it in the green zone",
      },
    ];
  }
  if (archetype === "mobile_manipulator") {
    return [
      {
        label: "TR · Mobil Hücre Taşıma",
        prompt: "Mavi küpü al yeşil alana bırak, ardından kırmızı silindiri al mor alana bırak",
      },
      {
        label: "EN · Mobile Cell Pick & Place",
        prompt: "Pick the blue cube and place it in the green zone",
      },
    ];
  }
  if (archetype === "amr_diff") {
    return [
      {
        label: "TR · İstasyon Devriyesi",
        prompt: "Yeşil İstasyon A'ya git, ardından Mor İstasyon B'ye git, sonra Mavi Şarj İstasyonuna dön",
      },
      {
        label: "EN · Station Patrol",
        prompt: "Navigate to Green Station A, then go to Purple Station B, then return home",
      },
    ];
  }
  if (archetype === "gimbal") {
    return [
      {
        label: "TR · Çoklu Hedef Takip",
        prompt: "Mavi hedefe odaklan, ardından kırmızı hedefi izle, sonra sarı silindire bak",
      },
      {
        label: "EN · Optical Target Scan",
        prompt: "Track the blue target, then inspect the red target, then return home",
      },
    ];
  }
  return [
    {
      label: "TR · Çoklu Sıralı Taşıma",
      prompt: "Mavi küpü al yeşil alana bırak, ardından kırmızı silindiri al mor alana bırak",
    },
    {
      label: "EN · Multi-Object Sort",
      prompt: "Pick the blue cube and place it in the green zone, then pick the red cylinder and place it in the purple zone",
    },
    {
      label: "TR · Sarı Küp → Yeşil Alan",
      prompt: "Sarı küpü al yeşil alana bırak",
    },
  ];
}

export const LOCAL_CORTEX_BACKEND: CortexBackend = {
  id: "hiyelx-cortex-local-v1",
  label: "HIYELX Cortex Local (Offline Symbolic VLA)",
  kind: "local_symbolic",
  plan(request: CortexPlanRequest): CortexPlanResult {
    const archetype = resolveChainArchetype(request.chain);
    const clauses = splitClauses(request.prompt);
    const actions: CortexCompiledAction[] = [];
    const missingEntities: CortexMissingEntitySuggestion[] = [];
    const warnings: string[] = [];

    if (clauses.length === 0) {
      return {
        ok: false,
        backendId: this.id,
        archetype,
        normalizedPrompt: "",
        actions: [],
        steps: [],
        missingEntities: [],
        warnings: ["Enter a natural-language task instruction for HIYELX Cortex."],
        summary: "Prompt is empty.",
      };
    }

    const homeJoints = getDefaultJointPositions(request.chain);
    let cursorJoints: JointPositions = homeJoints;
    const allSteps: MotionTaskStep[] = [];
    const movedIds = new Set<string>();
    const amrTargets: { name: string; xy: readonly [number, number]; zoneId?: string | null }[] = [];
    const missingKeys = new Set<string>();

    const pushMissing = (suggestion: CortexMissingEntitySuggestion) => {
      const k = `${suggestion.kind}:${suggestion.colorName}:${suggestion.shape}`;
      if (!missingKeys.has(k)) {
        missingKeys.add(k);
        missingEntities.push(suggestion);
      }
    };

    const groups = request.robotGroups ?? [];
    const companionGrp = groups.find((g) => g.chain.id !== request.chain.id) ?? null;
    const compHome = companionGrp ? getDefaultJointPositions(companionGrp.chain) : undefined;

    clauses.forEach((rawClause, idx) => {
      const norm = normalizeText(rawClause);
      const intent = detectIntent(norm, archetype);
      const limbHint = detectLimbHint(norm);
      const colors = findColorsWithPositions(norm);
      const shapeHit = findShapeInText(norm);

      // ---- 1. RETURN HOME ----
      if (intent === "return_home") {
        if (archetype === "amr_diff") {
          amrTargets.push({ name: "Home Origin", xy: [0, 0], zoneId: null });
        } else {
          allSteps.push({
            id: `cortex-home-${idx + 1}`,
            name: "Return Home",
            joints: homeJoints,
            action: "move",
            gripperApertureM: request.chain.gripper?.maxApertureM ?? 0.07,
            dwellS: 0,
            blendRadiusM: 0,
            speedScale: 0.85,
            space: "joint",
            targetObjectId: null,
            ...(companionGrp && compHome
              ? { companionJoints: { [companionGrp.groupId]: compHome } }
              : {}),
          });
          cursorJoints = homeJoints;
        }
        actions.push({
          index: idx + 1,
          rawClause,
          intent,
          status: "ready",
          summary: "Return to Home pose",
        });
        return;
      }

      // ---- 2. WAIT / DWELL ----
      if (intent === "wait") {
        const secMatch = /(\d+(?:[.,]\d+)?)\s*(?:s|sn|saniye|sec)/.exec(norm);
        const dwellS = secMatch ? Math.max(0.2, Math.min(5.0, Number(secMatch[1]!.replace(",", ".")))) : 0.8;
        if (allSteps.length === 0) {
          allSteps.push({
            id: `cortex-start-${idx + 1}`,
            name: "Current Pose",
            joints: cursorJoints,
            action: "move",
            gripperApertureM: request.chain.gripper?.maxApertureM ?? 0.07,
            dwellS: 0,
            blendRadiusM: 0,
            speedScale: 0.85,
            space: "joint",
            targetObjectId: null,
          });
        }
        allSteps.push({
          id: `cortex-wait-${idx + 1}`,
          name: `Wait ${dwellS.toFixed(1)} s`,
          joints: cursorJoints,
          action: "dwell",
          gripperApertureM: request.chain.gripper?.maxApertureM ?? 0.07,
          dwellS,
          blendRadiusM: 0,
          speedScale: 0.6,
          space: "joint",
          targetObjectId: null,
        });
        actions.push({
          index: idx + 1,
          rawClause,
          intent,
          status: "ready",
          summary: `Wait ${dwellS.toFixed(1)} s`,
        });
        return;
      }

      // ---- 3. NAVIGATE (AMR Nike R2) ----
      if (intent === "navigate_to" || archetype === "amr_diff") {
        const zoneColor = colors[0] ?? null;
        const zone = matchZone(norm, zoneColor?.colorName ?? null, ["waypoint", "place", "pick"], request.zones);
        if (!zone) {
          const suggestedColor = zoneColor ?? COLOR_SYNONYMS[2]!;
          pushMissing({
            kind: "zone",
            label: `${suggestedColor.labelEn} Station`,
            colorName: suggestedColor.colorName,
            colorHex: suggestedColor.hex,
            shape: "rect",
            zoneKind: "waypoint",
          });
          actions.push({
            index: idx + 1,
            rawClause,
            intent: "navigate_to",
            status: "missing_entity",
            summary: `Target waypoint not found (${suggestedColor.labelEn})`,
            detail: "Add the requested Waypoint Zone to the scene.",
          });
          return;
        }
        amrTargets.push({
          name: zone.name,
          xy: [zone.position[0], zone.position[1]],
          zoneId: zone.id,
        });
        actions.push({
          index: idx + 1,
          rawClause,
          intent: "navigate_to",
          status: "ready",
          summary: `Navigate (2D A*) → ${zone.name}`,
          matchedZoneId: zone.id,
          matchedZoneName: zone.name,
        });
        return;
      }

      // ---- 4. INSPECT / TRACK (Apollo G2 Gimbal or Arm Inspection) ----
      if (intent === "inspect" || archetype === "gimbal") {
        const colorHint = colors[0] ?? null;
        const wp = matchWorkpiece(
          norm,
          colorHint?.colorName ?? null,
          shapeHit?.shape ?? null,
          request.workpieces,
          movedIds,
        );
        const zone = !wp
          ? matchZone(norm, colorHint?.colorName ?? null, ["inspect", "place", "waypoint"], request.zones)
          : null;
        const targetPos = wp?.position ?? zone?.position ?? null;
        const targetLabel = wp?.name ?? zone?.name ?? null;
        if (!targetPos || !targetLabel) {
          const suggested = colorHint ?? COLOR_SYNONYMS[0]!;
          pushMissing({
            kind: "workpiece",
            label: `${suggested.labelEn} ${shapeHit?.labelEn ?? "Target"}`,
            colorName: suggested.colorName,
            colorHex: suggested.hex,
            shape: shapeHit?.shape ?? "sphere",
          });
          actions.push({
            index: idx + 1,
            rawClause,
            intent: "inspect",
            status: "missing_entity",
            summary: `Inspection target not found (${suggested.labelEn})`,
            detail: "Add this target to the scene so Apollo G2 can lock onto it.",
          });
          return;
        }
        if (allSteps.length === 0) {
          allSteps.push({
            id: "cortex-gimbal-start",
            name: "Boresight Zero",
            joints: homeJoints,
            action: "move",
            gripperApertureM: 0,
            dwellS: 0,
            blendRadiusM: 0,
            speedScale: 0.85,
            space: "joint",
            targetObjectId: null,
          });
        }
        const aimJoints =
          archetype === "gimbal"
            ? solveGimbalAimAngles(request.chain, targetPos)
            : solveSafeCartesianPose(
                request.chain,
                [targetPos[0], targetPos[1], targetPos[2] + 0.14],
                cursorJoints,
              ).joints;
        allSteps.push({
          id: `cortex-inspect-${idx + 1}`,
          name: `Lock On: ${targetLabel}`,
          joints: aimJoints,
          action: "dwell",
          gripperApertureM: request.chain.gripper?.maxApertureM ?? 0,
          dwellS: 0.45,
          blendRadiusM: 0,
          speedScale: 0.75,
          space: "joint",
          targetObjectId: wp?.id ?? null,
          targetZoneId: zone?.id ?? null,
        });
        cursorJoints = aimJoints;
        actions.push({
          index: idx + 1,
          rawClause,
          intent: "inspect",
          status: "ready",
          summary: `Optical Lock → ${targetLabel}`,
          matchedObjectId: wp?.id ?? null,
          matchedObjectName: wp?.name ?? null,
          matchedZoneId: zone?.id ?? null,
          matchedZoneName: zone?.name ?? null,
        });
        return;
      }

      // ---- 5. PICK & PLACE / HANDOVER (Manipulator & Bimanual) ----
      const objColor = colors[0] ?? null;
      const zoneColor = colors.length >= 2 ? colors[1]! : null;

      const matchedWp = matchWorkpiece(
        norm,
        objColor?.colorName ?? null,
        shapeHit?.shape ?? null,
        request.workpieces,
        movedIds,
      );

      // If clause mentions handover explicitly, prefer handover / inspect zone; otherwise place zone
      const preferredZoneKinds: readonly RoutineSceneZone["kind"][] =
        intent === "handover" ? ["inspect", "place"] : ["place", "inspect", "waypoint"];
      const matchedZone = matchZone(
        norm,
        zoneColor?.colorName ?? (colors.length === 1 && !matchedWp ? null : zoneColor?.colorName ?? null),
        preferredZoneKinds,
        request.zones,
      );

      if (!matchedWp) {
        const c = objColor ?? COLOR_SYNONYMS[0]!;
        const sh = shapeHit ?? SHAPE_SYNONYMS[0]!;
        pushMissing({
          kind: "workpiece",
          label: `${c.labelEn} ${sh.labelEn}`,
          colorName: c.colorName,
          colorHex: c.hex,
          shape: sh.shape,
        });
        actions.push({
          index: idx + 1,
          rawClause,
          intent,
          status: "missing_entity",
          limbHint,
          summary: `Missing object: ${c.labelEn} ${sh.labelEn}`,
          detail: "Click '+ Add to Scene' below to place this object into the workcell.",
        });
        return;
      }

      if (zoneColor && !matchedZone) {
        pushMissing({
          kind: "zone",
          label: `${zoneColor.labelEn} Place Zone`,
          colorName: zoneColor.colorName,
          colorHex: zoneColor.hex,
          shape: "rect",
          zoneKind: "place",
        });
        actions.push({
          index: idx + 1,
          rawClause,
          intent,
          status: "missing_entity",
          limbHint,
          matchedObjectId: matchedWp.id,
          matchedObjectName: matchedWp.name,
          summary: `Missing target zone: ${zoneColor.labelEn} Place Zone`,
          detail: "Click '+ Add to Scene' below to create this colored zone.",
        });
        return;
      }

      const finalZone = matchedZone ?? request.zones.find((z) => z.kind === "place") ?? null;
      const targetPos = finalZone?.position ?? request.dropZone;
      const targetZoneName = finalZone?.name ?? "Drop Zone";

      // Companion limb coordination for bimanual Laocoon B8
      let companionWorkMap: Readonly<Record<string, JointPositions>> | undefined =
        companionGrp && compHome ? { [companionGrp.groupId]: compHome } : undefined;
      if (archetype === "bimanual" && companionGrp && compHome) {
        const compTarget: readonly [number, number, number] =
          intent === "handover"
            ? [targetPos[0], targetPos[1] - 0.08, targetPos[2]]
            : [0.24, request.chain.id.includes("left") ? -0.22 : 0.22, 0.3];
        companionWorkMap = {
          [companionGrp.groupId]: solveSafeCartesianPose(
            companionGrp.chain,
            compTarget,
            compHome,
          ).joints,
        };
      }

      const built = buildSinglePickAndPlaceSteps({
        chain: request.chain,
        startJoints: cursorJoints,
        workpiece: matchedWp,
        targetPos,
        targetZoneId: finalZone?.id ?? null,
        targetZoneName,
        obstacles: request.obstacles,
        idPrefix: `cortex-${idx + 1}`,
        includeHomeStart: allSteps.length === 0,
        includeHomeEnd: idx === clauses.length - 1,
        ...(companionWorkMap ? { companionJoints: companionWorkMap } : {}),
      });

      allSteps.push(...built.steps);
      cursorJoints = built.endJoints;
      movedIds.add(matchedWp.id);
      warnings.push(...built.warnings);

      actions.push({
        index: idx + 1,
        rawClause,
        intent,
        status: built.warnings.length > 0 ? "warning" : "ready",
        limbHint,
        matchedObjectId: matchedWp.id,
        matchedObjectName: matchedWp.name,
        matchedZoneId: finalZone?.id ?? null,
        matchedZoneName: targetZoneName,
        summary:
          intent === "handover"
            ? `Handover ${matchedWp.name} → ${targetZoneName}`
            : `Pick ${matchedWp.name} → Place in ${targetZoneName}`,
        ...(built.warnings[0] ? { detail: built.warnings[0] } : {}),
      });
    });

    // Compile accumulated AMR targets into continuous 2D A* steps
    const finalSteps =
      archetype === "amr_diff" && amrTargets.length > 0
        ? buildAmrNavigationSteps(request.chain, amrTargets, request.obstacles)
        : allSteps;

    // For gimbal, return to zero smoothly if last step wasn't home
    if (
      archetype === "gimbal" &&
      finalSteps.length >= 2 &&
      finalSteps[finalSteps.length - 1]!.name !== "Return Home"
    ) {
      allSteps.push({
        id: "cortex-gimbal-end",
        name: "Return Home",
        joints: homeJoints,
        action: "move",
        gripperApertureM: 0,
        dwellS: 0,
        blendRadiusM: 0,
        speedScale: 0.85,
        space: "joint",
        targetObjectId: null,
      });
    }

    const readyCount = actions.filter((a) => a.status !== "missing_entity").length;
    const ok = readyCount > 0 && finalSteps.length >= 2 && missingEntities.length === 0;

    return {
      ok,
      backendId: this.id,
      archetype,
      normalizedPrompt: request.prompt.trim(),
      actions,
      steps: finalSteps,
      missingEntities,
      warnings,
      summary: ok
        ? `HIYELX Cortex compiled ${readyCount} task${readyCount === 1 ? "" : "s"} into ${finalSteps.length} executable steps.`
        : missingEntities.length > 0
          ? `Found ${missingEntities.length} missing scene item(s) — add them in 1 click to execute.`
          : "Could not compile an executable motion sequence from this instruction.",
    };
  },
};

export function planWithHiyelxCortex(
  request: CortexPlanRequest,
  backend: CortexBackend = LOCAL_CORTEX_BACKEND,
): CortexPlanResult {
  return backend.plan(request);
}
