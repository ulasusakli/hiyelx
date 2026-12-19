import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { UrdfParsedJoint, UrdfParsedLink, UrdfParseSuccess } from "../configuration/urdfPreview.ts";

interface AnimatedJointRef {
  readonly group: THREE.Group;
  readonly joint: UrdfParsedJoint;
  readonly axis: THREE.Vector3;
  readonly phaseOffset: number;
}

/**
 * Lightweight, offline Three.js PBR Light-Mode 3D viewer for user-authored URDF XML.
 * Renders `<box>`, `<cylinder>`, and `<sphere>` visuals directly in Z-up robotics coordinates
 * with subtle idle articulation and translucent placeholders for external mesh files.
 */
export function UrdfLightStage({
  parsed,
  ariaLabel,
  autoRotate = true,
  animateJoints = true,
  className = "h-72 w-full",
}: {
  readonly parsed: UrdfParseSuccess;
  readonly ariaLabel?: string;
  readonly autoRotate?: boolean;
  readonly animateJoints?: boolean;
  readonly className?: string;
}) {
  const isJsdom = typeof navigator !== "undefined" && navigator.userAgent.includes("jsdom");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const autoRotateRef = useRef(autoRotate);
  autoRotateRef.current = autoRotate;
  const animateJointsRef = useRef(animateJoints);
  animateJointsRef.current = animateJoints;

  const label = ariaLabel ?? `${parsed.robotName} live URDF 3D preview`;

  useEffect(() => {
    if (isJsdom) return;
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: "high-performance",
      });
    } catch {
      return;
    }

    const width = container.clientWidth || 480;
    const height = container.clientHeight || 288;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setSize(width, height);
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#f4f6f9");
    scene.fog = new THREE.Fog("#f4f6f9", 3.5, 11.0);

    let envTarget: THREE.WebGLRenderTarget | null = null;
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const room = new RoomEnvironment();
      envTarget = pmrem.fromScene(room, 0.04);
      scene.environment = envTarget.texture;
      scene.environmentIntensity = 0.72;
      room.dispose();
      pmrem.dispose();
    } catch {
      // Directional 3-point lighting handles rendering when PMREM is unavailable.
    }

    const camera = new THREE.PerspectiveCamera(34, width / Math.max(1, height), 0.01, 40);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.autoRotate = autoRotateRef.current;
    controls.autoRotateSpeed = 1.1;

    // 3-Point light cyclorama lighting
    scene.add(new THREE.HemisphereLight("#ffffff", "#cbd5e1", 1.15));
    const key = new THREE.DirectionalLight("#fffdf9", 2.0);
    key.position.set(1.6, 2.8, 1.9);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 0.1;
    key.shadow.camera.far = 10;
    key.shadow.camera.left = -1.5;
    key.shadow.camera.right = 1.5;
    key.shadow.camera.top = 1.5;
    key.shadow.camera.bottom = -1.5;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.01;
    scene.add(key);

    const fill = new THREE.DirectionalLight("#dbeafe", 0.85);
    fill.position.set(-1.8, 1.4, -1.5);
    scene.add(fill);

    const floorGeo = new THREE.PlaneGeometry(20, 20);
    const floorMat = new THREE.MeshStandardMaterial({
      color: "#f8fafc",
      roughness: 0.92,
      metalness: 0.02,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const gridFine = new THREE.GridHelper(4.0, 40, "#dce3ec", "#e8edf3");
    gridFine.position.y = 0.0005;
    scene.add(gridFine);

    const gridMajor = new THREE.GridHelper(4.0, 8, "#94a3b8", "#cbd5e1");
    gridMajor.position.y = 0.001;
    scene.add(gridMajor);

    // Z-up robotics root
    const worldZUp = new THREE.Group();
    worldZUp.rotation.x = -Math.PI / 2;
    scene.add(worldZUp);

    const geometries: THREE.BufferGeometry[] = [floorGeo];
    const materials: THREE.Material[] = [floorMat];

    const linkByName = new Map<string, UrdfParsedLink>();
    for (const link of parsed.links) {
      linkByName.set(link.name, link);
    }
    const jointsByParent = new Map<string, UrdfParsedJoint[]>();
    for (const joint of parsed.joints) {
      const list = jointsByParent.get(joint.parent) ?? [];
      list.push(joint);
      jointsByParent.set(joint.parent, list);
    }

    const robotGroup = new THREE.Group();
    worldZUp.add(robotGroup);
    const animatedJoints: AnimatedJointRef[] = [];
    const visited = new Set<string>();
    const defaultColors = ["#1e293b", "#e2e8f0", "#cbd5e1", "#2563eb", "#64748b"];

    function buildLinkSubtree(linkName: string, host: THREE.Group, depth: number) {
      if (visited.has(linkName) || depth > 48) return;
      visited.add(linkName);

      const link = linkByName.get(linkName);
      if (link) {
        if (link.visuals.length === 0 && depth === 0) {
          const g = new THREE.CylinderGeometry(0.06, 0.07, 0.04, 24);
          g.rotateX(Math.PI / 2);
          const m = new THREE.MeshStandardMaterial({ color: "#334155", roughness: 0.4, metalness: 0.4 });
          geometries.push(g);
          materials.push(m);
          const mesh = new THREE.Mesh(g, m);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          host.add(mesh);
        }

        for (const vis of link.visuals) {
          const visHolder = new THREE.Group();
          visHolder.position.set(vis.originXyz[0], vis.originXyz[1], vis.originXyz[2]);
          visHolder.rotation.set(vis.originRpy[0], vis.originRpy[1], vis.originRpy[2], "ZYX");

          const fallbackColor = defaultColors[depth % defaultColors.length]!;
          const hex = vis.colorHex ?? fallbackColor;
          const opacity = vis.opacity ?? 1;

          if (vis.kind === "mesh") {
            const sx = Math.max(0.04, Math.min(0.35, Math.abs(vis.meshScale?.[0] ?? 1) * 0.09));
            const sy = Math.max(0.04, Math.min(0.35, Math.abs(vis.meshScale?.[1] ?? 1) * 0.09));
            const sz = Math.max(0.04, Math.min(0.35, Math.abs(vis.meshScale?.[2] ?? 1) * 0.09));
            const g = new THREE.BoxGeometry(sx, sy, sz);
            const m = new THREE.MeshBasicMaterial({
              color: "#2563eb",
              wireframe: true,
              transparent: true,
              opacity: 0.65,
            });
            geometries.push(g);
            materials.push(m);
            visHolder.add(new THREE.Mesh(g, m));
          } else {
            let g: THREE.BufferGeometry;
            if (vis.kind === "box") {
              const s = vis.sizeXyz ?? [0.06, 0.06, 0.06];
              g = new THREE.BoxGeometry(s[0], s[1], s[2]);
            } else if (vis.kind === "cylinder") {
              // URDF cylinders are aligned with local Z; Three.js defaults to Y.
              g = new THREE.CylinderGeometry(vis.radiusM ?? 0.03, vis.radiusM ?? 0.03, vis.lengthM ?? 0.1, 28);
              g.rotateX(Math.PI / 2);
            } else {
              g = new THREE.SphereGeometry(vis.radiusM ?? 0.03, 24, 20);
            }
            const m = new THREE.MeshPhysicalMaterial({
              color: hex,
              roughness: 0.28,
              metalness: hex === "#1e293b" || hex === "#1c2433" ? 0.55 : 0.2,
              clearcoat: 0.38,
              clearcoatRoughness: 0.2,
              transparent: opacity < 0.99,
              opacity,
            });
            geometries.push(g);
            materials.push(m);
            const mesh = new THREE.Mesh(g, m);
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            visHolder.add(mesh);
          }

          host.add(visHolder);
        }
      }

      const children = jointsByParent.get(linkName) ?? [];
      for (const joint of children) {
        const originGroup = new THREE.Group();
        originGroup.position.set(joint.originXyz[0], joint.originXyz[1], joint.originXyz[2]);
        originGroup.rotation.set(joint.originRpy[0], joint.originRpy[1], joint.originRpy[2], "ZYX");
        host.add(originGroup);

        const moveGroup = new THREE.Group();
        originGroup.add(moveGroup);

        if (joint.type !== "fixed") {
          const axis = new THREE.Vector3(joint.axisXyz[0], joint.axisXyz[1], joint.axisXyz[2]);
          if (axis.lengthSq() < 1e-6) axis.set(0, 0, 1);
          axis.normalize();
          animatedJoints.push({
            group: moveGroup,
            joint,
            axis,
            phaseOffset: animatedJoints.length * 0.9,
          });
        }

        buildLinkSubtree(joint.child, moveGroup, depth + 1);
      }
    }

    buildLinkSubtree(parsed.rootLink, robotGroup, 0);

    // Auto-frame camera cleanly around the rendered URDF bounding box
    worldZUp.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(robotGroup);
    if (!box.isEmpty()) {
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);
      const floorY = Math.min(0, box.min.y - 0.002);
      floor.position.y = floorY;
      gridFine.position.y = floorY + 0.0005;
      gridMajor.position.y = floorY + 0.001;

      const maxDim = Math.max(0.22, size.x, size.y, size.z);
      const dist = maxDim * 2.15;
      controls.target.copy(center);
      camera.position.set(center.x + dist * 0.72, center.y + dist * 0.54, center.z + dist * 0.78);
      controls.minDistance = maxDim * 0.55;
      controls.maxDistance = maxDim * 8;
      controls.update();
    } else {
      controls.target.set(0, 0.15, 0);
      camera.position.set(0.65, 0.48, 0.72);
      controls.update();
    }

    let rafId = 0;
    const startMs = performance.now();
    const renderLoop = (now: number) => {
      rafId = window.requestAnimationFrame(renderLoop);
      controls.autoRotate = autoRotateRef.current;

      if (animateJointsRef.current && animatedJoints.length > 0) {
        const t = ((now - startMs) / 1000) * ((Math.PI * 2) / 3.0);
        for (const item of animatedJoints) {
          const { group, joint, axis, phaseOffset } = item;
          if (joint.type === "continuous") {
            group.setRotationFromAxisAngle(axis, t * 0.85);
          } else if (joint.type === "revolute") {
            const span = Math.max(0, joint.upper - joint.lower);
            const mid = (joint.lower + joint.upper) * 0.5;
            const amp = Math.min(0.18, span * 0.25);
            const angle = Math.abs(mid) < 0.25 ? Math.sin(t + phaseOffset) * amp : mid + Math.sin(t + phaseOffset) * amp * 0.6;
            group.setRotationFromAxisAngle(axis, Math.max(joint.lower, Math.min(joint.upper, angle)));
          } else if (joint.type === "prismatic") {
            const span = Math.max(0, joint.upper - joint.lower);
            const mid = (joint.lower + joint.upper) * 0.5;
            const offset = mid + Math.sin(t + phaseOffset) * Math.min(0.06, span * 0.32);
            group.position.copy(axis).multiplyScalar(offset);
          }
        }
      }

      controls.update();
      renderer.render(scene, camera);
    };
    rafId = window.requestAnimationFrame(renderLoop);

    const resizeObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            const w = container.clientWidth || 480;
            const h = container.clientHeight || 288;
            camera.aspect = w / Math.max(1, h);
            camera.updateProjectionMatrix();
            renderer.setSize(w, h);
          })
        : null;
    resizeObserver?.observe(container);

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      envTarget?.dispose();
      controls.dispose();
      renderer.dispose();
    };
  }, [isJsdom, parsed]);

  if (isJsdom) {
    return (
      <div
        role="img"
        aria-label={label}
        data-stage-theme="light-studio"
        data-urdf-robot={parsed.robotName}
        className={`flex items-center justify-center bg-[#f4f6f9] font-mono text-[11px] text-slate-600 ${className}`}
      >
        HIYELX URDF 3D Preview · {parsed.robotName} · {parsed.links.length} link(s) ·{" "}
        {parsed.actuatedCount} joint(s)
        {parsed.meshRefCount > 0 ? ` · ${parsed.meshRefCount} mesh ref(s)` : ""}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label={label}
      data-stage-theme="light-studio"
      data-urdf-robot={parsed.robotName}
      className={`cursor-grab bg-[#f4f6f9] active:cursor-grabbing ${className}`}
    />
  );
}
