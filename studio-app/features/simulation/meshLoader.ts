import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";

export type CadMeshFormat = "stl" | "glb" | "gltf";

export interface LinkVisualMeshOverride {
  /** Stable cache/identity key (e.g. StudioHost mesh URL or local filename+size). */
  readonly id: string;
  readonly format: CadMeshFormat;
  readonly label: string;
  /** Capability-protected local StudioHost path (`/api/v1/library/mesh/...`). */
  readonly url?: string;
  /** In-memory binary buffer from local browser `<input type="file">` (strict CSP safe). */
  readonly buffer?: ArrayBuffer;
  readonly originXyz?: readonly [number, number, number];
  readonly originRpy?: readonly [number, number, number];
  readonly scale?: readonly [number, number, number];
}

export interface StageMountFrameSpec {
  readonly name: string;
  readonly parentLink: string;
  readonly originXyz: readonly [number, number, number];
  readonly originRpy: readonly [number, number, number];
}

const stlLoader = new STLLoader();
const gltfLoader = new GLTFLoader();

/**
 * Infers supported Three.js visual CAD mesh format from a filename or path.
 */
export function detectCadMeshFormat(filename: string): CadMeshFormat | null {
  const lower = filename.trim().toLowerCase();
  if (lower.endsWith(".stl")) return "stl";
  if (lower.endsWith(".glb")) return "glb";
  if (lower.endsWith(".gltf")) return "gltf";
  return null;
}

/**
 * Parses an STL, GLB, or glTF ArrayBuffer into a shadow-enabled Three.js Object3D.
 * Preserves embedded glTF PBR materials; applies the provided HIYELX PBR material to STL.
 */
export async function parseCadMeshBuffer(
  buffer: ArrayBuffer,
  format: CadMeshFormat,
  defaultMaterial: THREE.Material,
): Promise<THREE.Object3D> {
  if (format === "stl") {
    const geometry = stlLoader.parse(buffer);
    if (!geometry.getAttribute("normal")) {
      geometry.computeVertexNormals();
    }
    const mesh = new THREE.Mesh(geometry, defaultMaterial);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  const parsed = await gltfLoader.parseAsync(buffer, "");
  const root = parsed.scene;
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  return root;
}

/**
 * Loads a visual CAD mesh from either an in-memory local File buffer or a
 * capability-authenticated StudioHost URL and applies its URDF origin & scale transform.
 */
export async function loadCadMeshObject(
  spec: LinkVisualMeshOverride,
  defaultMaterial: THREE.Material,
  fetchMeshBuffer?: (meshPath: string) => Promise<ArrayBuffer>,
): Promise<THREE.Object3D> {
  let rawBuffer: ArrayBuffer;
  if (spec.buffer) {
    rawBuffer = spec.buffer;
  } else if (spec.url && fetchMeshBuffer) {
    rawBuffer = await fetchMeshBuffer(spec.url);
  } else {
    throw new Error(`No binary buffer or mesh fetcher available for ${spec.label}`);
  }

  const inner = await parseCadMeshBuffer(rawBuffer, spec.format, defaultMaterial);
  const wrapper = new THREE.Group();
  wrapper.name = `cad_mesh_${spec.id}`;

  if (spec.originXyz) {
    wrapper.position.set(spec.originXyz[0], spec.originXyz[1], spec.originXyz[2]);
  }
  if (spec.originRpy) {
    wrapper.quaternion.setFromEuler(
      new THREE.Euler(spec.originRpy[0], spec.originRpy[1], spec.originRpy[2], "ZYX"),
    );
  }
  if (spec.scale) {
    wrapper.scale.set(spec.scale[0], spec.scale[1], spec.scale[2]);
  }

  wrapper.add(inner);
  return wrapper;
}

/**
 * Safely disposes geometries and non-shared materials inside a dynamically mounted mesh host.
 */
export function disposeCadMeshChildren(
  host: THREE.Object3D,
  sharedMaterials: ReadonlySet<THREE.Material>,
): void {
  while (host.children.length > 0) {
    const child = host.children[0]!;
    host.remove(child);
    child.traverse((node) => {
      if (node instanceof THREE.Mesh) {
        node.geometry.dispose();
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        for (const mat of mats) {
          if (mat && !sharedMaterials.has(mat)) {
            mat.dispose();
          }
        }
      }
    });
  }
}
