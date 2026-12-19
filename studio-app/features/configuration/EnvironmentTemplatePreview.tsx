import { useId, useMemo } from "react";
import { getSceneZones, type SharedSimulationScene } from "../simulation/sceneTypes.ts";

interface EnvironmentTemplatePreviewProps {
  readonly scene: SharedSimulationScene;
  readonly label?: string;
  readonly reachM?: number;
  readonly theme?: "light" | "dark";
  readonly className?: string;
}

const VIEW_W = 280;
const VIEW_H = 148;
const PAD = 18;

/**
 * Deterministic top-down CAD blueprint SVG rendered directly from a
 * SharedSimulationScene (Z-up robotics frame projected to X-right, Y-up).
 */
export function EnvironmentTemplatePreview({
  scene,
  label = "Environment blueprint preview",
  reachM,
  theme = "light",
  className = "h-32 w-full",
}: EnvironmentTemplatePreviewProps) {
  const isLight = theme === "light";
  const uid = useId().replace(/:/g, "");
  const zones = useMemo(() => getSceneZones(scene), [scene]);

  const { toX, toY, scale, spanM } = useMemo(() => {
    let minX = -0.35;
    let maxX = 0.35;
    let minY = -0.28;
    let maxY = 0.28;

    const expand = (x: number, y: number, rX = 0.08, rY = 0.08) => {
      minX = Math.min(minX, x - rX);
      maxX = Math.max(maxX, x + rX);
      minY = Math.min(minY, y - rY);
      maxY = Math.max(maxY, y + rY);
    };

    expand(0, 0, 0.14, 0.14);
    for (const z of zones) {
      expand(z.position[0], z.position[1], z.sizeXyz[0] * 0.65, z.sizeXyz[1] * 0.65);
    }
    for (const c of scene.conveyors) {
      const rad = (c.yawDeg * Math.PI) / 180;
      const hx = Math.abs(Math.cos(rad) * c.lengthM * 0.5) + Math.abs(Math.sin(rad) * c.widthM * 0.5);
      const hy = Math.abs(Math.sin(rad) * c.lengthM * 0.5) + Math.abs(Math.cos(rad) * c.widthM * 0.5);
      expand(c.position[0], c.position[1], hx + 0.06, hy + 0.06);
    }
    for (const o of scene.obstacles) {
      const hx = (o.sizeXyz?.[0] ?? o.sizeM) * 0.6;
      const hy = (o.sizeXyz?.[1] ?? o.sizeM) * 0.6;
      expand(o.x, o.y, hx + 0.04, hy + 0.04);
    }
    for (const w of scene.workpieces) {
      expand(w.position[0], w.position[1], 0.08, 0.08);
    }

    const worldW = Math.max(0.7, maxX - minX);
    const worldH = Math.max(0.55, maxY - minY);
    const s = Math.min((VIEW_W - PAD * 2) / worldW, (VIEW_H - PAD * 2) / worldH);
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    return {
      scale: s,
      spanM: Math.max(worldW, worldH),
      toX: (x: number) => VIEW_W * 0.5 + (x - cx) * s,
      toY: (y: number) => VIEW_H * 0.5 - (y - cy) * s,
    };
  }, [scene.conveyors, scene.obstacles, scene.workpieces, zones]);

  const originX = toX(0);
  const originY = toY(0);
  const reachRadiusPx = reachM && reachM > 0 ? Math.min(reachM * scale, VIEW_H * 0.8) : null;
  const gridStepPx = Math.max(12, Math.min(28, 0.25 * scale));
  const scaleBarM = spanM > 1.8 ? 0.5 : 0.25;
  const scaleBarPx = Math.max(18, Math.min(56, scaleBarM * scale));

  return (
    <svg
      role="img"
      aria-label={label}
      data-preview-theme={theme}
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      preserveAspectRatio="xMidYMid slice"
      className={`block select-none ${isLight ? "bg-[#f6f8fb]" : "bg-[#0b1017]"} ${className}`}
    >
      <defs>
        <pattern
          id={`grid-${uid}`}
          width={gridStepPx}
          height={gridStepPx}
          patternUnits="userSpaceOnUse"
        >
          <path
            d={`M ${gridStepPx} 0 L 0 0 0 ${gridStepPx}`}
            fill="none"
            stroke={isLight ? "rgba(100,116,139,0.16)" : "rgba(148,163,184,0.12)"}
            strokeWidth="0.7"
          />
        </pattern>
        <pattern
          id={`hazard-${uid}`}
          width="6"
          height="6"
          patternTransform="rotate(45 0 0)"
          patternUnits="userSpaceOnUse"
        >
          <line x1="0" y1="0" x2="0" y2="6" stroke="rgba(225,29,72,0.45)" strokeWidth="2" />
        </pattern>
        <radialGradient id={`glow-${uid}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={isLight ? "rgba(37,99,235,0.10)" : "rgba(59,130,246,0.18)"} />
          <stop offset="100%" stopColor="rgba(59,130,246,0)" />
        </radialGradient>
      </defs>

      {/* Precision CAD blueprint surface */}
      <rect width={VIEW_W} height={VIEW_H} fill={isLight ? "#f6f8fb" : "#0b1017"} />
      <rect width={VIEW_W} height={VIEW_H} fill={`url(#grid-${uid})`} />

      {/* Origin axis crosshairs */}
      <line
        x1={0}
        y1={originY}
        x2={VIEW_W}
        y2={originY}
        stroke={isLight ? "rgba(100,116,139,0.28)" : "rgba(148,163,184,0.18)"}
        strokeWidth="0.75"
        strokeDasharray="3 3"
      />
      <line
        x1={originX}
        y1={0}
        x2={originX}
        y2={VIEW_H}
        stroke={isLight ? "rgba(100,116,139,0.28)" : "rgba(148,163,184,0.18)"}
        strokeWidth="0.75"
        strokeDasharray="3 3"
      />

      {/* Optional reach envelope ring */}
      {reachRadiusPx !== null && (
        <circle
          cx={originX}
          cy={originY}
          r={reachRadiusPx}
          fill={`url(#glow-${uid})`}
          stroke="rgba(59,130,246,0.28)"
          strokeWidth="1"
          strokeDasharray="4 3"
        />
      )}

      {/* Semantic Zones */}
      {zones.map((z) => {
        const zx = toX(z.position[0]);
        const zy = toY(z.position[1]);
        const zw = Math.max(12, z.sizeXyz[0] * scale);
        const zh = Math.max(12, z.sizeXyz[1] * scale);
        const isKeepOut = z.kind === "keep_out";
        const isWaypoint = z.kind === "waypoint";
        return (
          <g key={z.id} transform={`translate(${zx}, ${zy}) rotate(${-z.yawDeg})`}>
            {z.shape === "circle" ? (
              <circle
                r={Math.max(7, zw * 0.5)}
                fill={isKeepOut ? `url(#hazard-${uid})` : z.color}
                fillOpacity={isKeepOut ? 0.85 : 0.22}
                stroke={z.color}
                strokeWidth="1.25"
                strokeDasharray={isWaypoint ? "3 2" : undefined}
              />
            ) : (
              <rect
                x={-zw * 0.5}
                y={-zh * 0.5}
                width={zw}
                height={zh}
                rx={isWaypoint ? 4 : 2.5}
                fill={isKeepOut ? `url(#hazard-${uid})` : z.color}
                fillOpacity={isKeepOut ? 0.85 : 0.2}
                stroke={z.color}
                strokeWidth="1.2"
                strokeDasharray={isWaypoint || isKeepOut ? "3 2" : undefined}
              />
            )}
            <circle r="1.8" fill={z.color} fillOpacity="0.9" />
          </g>
        );
      })}

      {/* Conveyor Belts */}
      {scene.conveyors.map((c) => {
        const cx = toX(c.position[0]);
        const cy = toY(c.position[1]);
        const lenPx = Math.max(24, c.lengthM * scale);
        const widPx = Math.max(11, c.widthM * scale);
        return (
          <g key={c.id} transform={`translate(${cx}, ${cy}) rotate(${-c.yawDeg})`}>
            <rect
              x={-lenPx * 0.5}
              y={-widPx * 0.5}
              width={lenPx}
              height={widPx}
              rx={2}
              fill={isLight ? "#cbd5e1" : "#1e293b"}
              stroke={isLight ? "#475569" : "#64748b"}
              strokeWidth="1.2"
            />
            <line
              x1={-lenPx * 0.32}
              y1={0}
              x2={lenPx * 0.32}
              y2={0}
              stroke={isLight ? "#0284c7" : "#38bdf8"}
              strokeWidth="1"
              strokeDasharray="3 3"
              strokeOpacity="0.8"
            />
            <path
              d={`M ${lenPx * 0.24} -3 L ${lenPx * 0.34} 0 L ${lenPx * 0.24} 3`}
              fill="none"
              stroke={isLight ? "#0284c7" : "#38bdf8"}
              strokeWidth="1.15"
            />
          </g>
        );
      })}

      {/* Obstacles */}
      {scene.obstacles.map((o) => {
        const ox = toX(o.x);
        const oy = toY(o.y);
        const ow = Math.max(8, (o.sizeXyz?.[0] ?? o.sizeM) * scale);
        const oh = Math.max(8, (o.sizeXyz?.[1] ?? o.sizeM) * scale);
        const color = o.color ?? "#f43f5e";
        return (
          <g key={o.id} transform={`translate(${ox}, ${oy}) rotate(${-(o.yawDeg ?? 0)})`}>
            {o.shape === "cylinder" || o.shape === "sphere" ? (
              <circle
                r={Math.max(4.5, ow * 0.5)}
                fill={color}
                fillOpacity="0.45"
                stroke={color}
                strokeWidth="1.4"
              />
            ) : (
              <rect
                x={-ow * 0.5}
                y={-oh * 0.5}
                width={ow}
                height={oh}
                rx={1.5}
                fill={color}
                fillOpacity="0.38"
                stroke={color}
                strokeWidth="1.35"
              />
            )}
          </g>
        );
      })}

      {/* Color-Tagged Workpieces */}
      {scene.workpieces.map((w) => {
        const wx = toX(w.position[0]);
        const wy = toY(w.position[1]);
        const r = Math.max(3.6, Math.min(8, w.sizeM * scale * 0.58));
        if (w.shape === "cylinder" || w.shape === "sphere") {
          return (
            <circle
              key={w.id}
              cx={wx}
              cy={wy}
              r={r}
              fill={w.color}
              stroke="#f8fafc"
              strokeWidth="1"
            />
          );
        }
        return (
          <rect
            key={w.id}
            x={wx - r}
            y={wy - r * 0.85}
            width={r * 2}
            height={r * 1.7}
            rx={1.2}
            fill={w.color}
            stroke="#f8fafc"
            strokeWidth="1"
          />
        );
      })}

      {/* Robot Base Origin Marker */}
      <g transform={`translate(${originX}, ${originY})`}>
        <circle r="7" fill="#111317" stroke={isLight ? "#ffffff" : "#f8fafc"} strokeWidth="1.5" />
        <circle r="2.5" fill={isLight ? "#2563eb" : "#38bdf8"} />
        <line x1="7" y1="0" x2="11.5" y2="0" stroke={isLight ? "#2563eb" : "#38bdf8"} strokeWidth="1.3" />
      </g>

      {/* Top-Left Frame Badge + Bottom-Right Scale Bar */}
      <text
        x="8"
        y="13"
        fill={isLight ? "rgba(71,85,105,0.78)" : "rgba(148,163,184,0.75)"}
        fontFamily="ui-monospace, SFMono-Regular, monospace"
        fontSize="7.5"
        letterSpacing="0.06em"
      >
        TOP-DOWN · +X→ +Y↑
      </text>
      <g transform={`translate(${VIEW_W - scaleBarPx - 10}, ${VIEW_H - 12})`}>
        <line
          x1="0"
          y1="4"
          x2={scaleBarPx}
          y2="4"
          stroke={isLight ? "rgba(71,85,105,0.65)" : "rgba(226,232,240,0.65)"}
          strokeWidth="1.1"
        />
        <line
          x1="0"
          y1="1.5"
          x2="0"
          y2="6.5"
          stroke={isLight ? "rgba(71,85,105,0.65)" : "rgba(226,232,240,0.65)"}
          strokeWidth="1.1"
        />
        <line
          x1={scaleBarPx}
          y1="1.5"
          x2={scaleBarPx}
          y2="6.5"
          stroke={isLight ? "rgba(71,85,105,0.65)" : "rgba(226,232,240,0.65)"}
          strokeWidth="1.1"
        />
        <text
          x={scaleBarPx * 0.5}
          y="1"
          textAnchor="middle"
          fill={isLight ? "rgba(51,65,85,0.8)" : "rgba(226,232,240,0.75)"}
          fontFamily="ui-monospace, SFMono-Regular, monospace"
          fontSize="7"
        >
          {scaleBarM === 0.5 ? "500 mm" : "250 mm"}
        </text>
      </g>
    </svg>
  );
}
