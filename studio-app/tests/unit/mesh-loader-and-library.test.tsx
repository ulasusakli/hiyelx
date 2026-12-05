import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as THREE from "three";
import { StudioApiClient } from "@hiyelx/api-client";
import {
  detectCadMeshFormat,
  parseCadMeshBuffer,
} from "../../features/simulation/meshLoader.ts";
import { SimulationStageView } from "../../features/simulation/SimulationStageView.tsx";

const VALID_ASCII_STL = `solid tetra
  facet normal 0 0 -1
    outer loop
      vertex 0.0 0.0 0.0
      vertex 0.04 0.0 0.0
      vertex 0.0 0.04 0.0
    endloop
  endfacet
  facet normal 0 -1 0
    outer loop
      vertex 0.0 0.0 0.0
      vertex 0.0 0.0 0.08
      vertex 0.04 0.0 0.0
    endloop
  endfacet
  facet normal -1 0 0
    outer loop
      vertex 0.0 0.0 0.0
      vertex 0.0 0.04 0.0
      vertex 0.0 0.0 0.08
    endloop
  endfacet
  facet normal 0.577 0.577 0.577
    outer loop
      vertex 0.04 0.0 0.0
      vertex 0.0 0.0 0.08
      vertex 0.0 0.04 0.0
    endloop
  endfacet
endsolid tetra
`;

function stringToArrayBuffer(text: string): ArrayBuffer {
  const encoded = new TextEncoder().encode(text);
  return encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength);
}

describe("Three.js CAD mesh loader (STLLoader / GLTFLoader)", () => {
  it("detects supported CAD mesh extensions and rejects unsupported files", () => {
    expect(detectCadMeshFormat("upper_arm.stl")).toBe("stl");
    expect(detectCadMeshFormat("SO101_LINK.GLB")).toBe("glb");
    expect(detectCadMeshFormat("gripper.gltf")).toBe("gltf");
    expect(detectCadMeshFormat("firmware.bin")).toBeNull();
  });

  it("parses a real STL mesh buffer into a shadow-enabled Three.js Mesh with normals", async () => {
    const mat = new THREE.MeshStandardMaterial({ color: "#e2e8f0" });
    const obj = await parseCadMeshBuffer(stringToArrayBuffer(VALID_ASCII_STL), "stl", mat);
    expect(obj).toBeInstanceOf(THREE.Mesh);
    const mesh = obj as THREE.Mesh;
    expect(mesh.castShadow).toBe(true);
    expect(mesh.receiveShadow).toBe(true);
    const posAttr = mesh.geometry.getAttribute("position");
    expect(posAttr.count).toBe(12); // 4 triangles x 3 vertices
    expect(mesh.geometry.getAttribute("normal")).toBeDefined();
    mesh.geometry.dispose();
    mat.dispose();
  });
});

describe("StudioApiClient Design Library & Mesh endpoints", () => {
  it("calls /api/v1/library/designs and fetches mesh bytes with capability header", async () => {
    const validCapability = "A".repeat(43);
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      expect(headers.get("X-HIYELX-Studio-Capability")).toBe(validCapability);

      if (url.endsWith("/api/v1/library/designs")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { action?: string };
        if (body.action === "list") {
          return new Response(
            JSON.stringify({
              schema_version: "1",
              action: "list",
              workspace_id: null,
              count: 1,
              designs: [
                {
                  ref: "local/so101-arm@1.0.0",
                  id: "so101-arm",
                  name: "SO-101 Desktop Manipulator",
                  version: "1.0.0",
                  archetype: "arm",
                  visibility: "local",
                  owner_workspace_id: null,
                  author: "hiyelx",
                  license: "Apache-2.0",
                  sha256: "abc123",
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            schema_version: "1",
            action: "init_so101",
            design: {
              ref: "local/so101-arm@1.0.0",
              id: "so101-arm",
              name: "SO-101 Desktop Manipulator",
              version: "1.0.0",
              archetype: "arm",
              visibility: "local",
              owner_workspace_id: null,
              author: "hiyelx",
              license: "Apache-2.0",
              sha256: "abc123",
              root_link: "base_link",
              floating_base: false,
              mesh_url_prefix: "/api/v1/library/mesh/local/so101-arm/1.0.0",
              kinematic_groups: {
                arm: {
                  joints: ["shoulder_pan", "shoulder_lift"],
                  end_effector_link: "tool0",
                  role: "manipulator",
                },
              },
              mounts: [
                {
                  name: "wrist_camera_mount",
                  parent_link: "wrist_roll_link",
                  origin_xyz: [0.032, 0, 0.025],
                  origin_rpy: [0, 0.35, 0],
                  accepted_categories: ["vision"],
                },
                {
                  name: "tool0",
                  parent_link: "wrist_roll_link",
                  origin_xyz: [0, 0, 0.095],
                  origin_rpy: [0, 0, 0],
                  accepted_categories: ["actuator"],
                },
              ],
              links: [],
              joints: [],
              default_bindings: {},
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (url.endsWith("/api/v1/library/mesh/local/so101-arm/1.0.0/meshes/visual/arm.stl")) {
        return new Response(stringToArrayBuffer(VALID_ASCII_STL), {
          status: 200,
          headers: { "Content-Type": "model/stl" },
        });
      }
      return new Response("not found", { status: 404 });
    });

    const client = new StudioApiClient({
      origin: "http://127.0.0.1:43123",
      capability: validCapability,
      fetchImpl: fetchMock,
    });

    const listed = await client.listLibraryDesigns();
    expect(listed.count).toBe(1);
    expect(listed.designs[0]?.ref).toBe("local/so101-arm@1.0.0");

    const so101 = await client.initSo101Design({ visibility: "local" });
    expect(so101.design.mounts).toHaveLength(2);

    const meshBytes = await client.fetchLibraryMeshBuffer(
      "/api/v1/library/mesh/local/so101-arm/1.0.0/meshes/visual/arm.stl",
    );
    expect(meshBytes.byteLength).toBeGreaterThan(100);

    await expect(
      client.fetchLibraryMeshBuffer("/api/v1/library/mesh/local/so101-arm/1.0.0/../../secret.stl"),
    ).rejects.toThrow("Invalid library mesh path.");
  });
});

describe("SimulationStageView Robot Design & 3D CAD Mesh UI", () => {
  it("loads SO-101 mount frames and attaches/clears a local STL visual mesh", async () => {
    render(
      <SimulationStageView
        projectTemplate="six-dof-arm"
        physicsEngine="kinematic"
        onChangePhysicsEngine={() => undefined}
        onEmitFaultLog={() => undefined}
      />,
    );

    const loadBtn = screen.getByRole("button", { name: /Load SO-101/i });
    fireEvent.click(loadBtn);

    await waitFor(() => {
      expect(screen.getByText(/so101-arm@1.0.0/i)).toBeTruthy();
      expect(screen.getByRole("img", { name: /Live 3D Simulation Robot Viewport/i }).textContent)
        .toContain("2 mount(s)");
    });

    const fileInput = screen.getByLabelText(/Upload 3D CAD mesh file/i) as HTMLInputElement;
    const stlFile = new File([VALID_ASCII_STL], "upper_arm.stl", { type: "model/stl" });
    Object.defineProperty(stlFile, "arrayBuffer", {
      value: async () => stringToArrayBuffer(VALID_ASCII_STL),
    });

    fireEvent.change(fileInput, { target: { files: [stlFile] } });

    await waitFor(() => {
      expect(screen.getByText(/Attached upper_arm\.stl/i)).toBeTruthy();
      expect(screen.getByRole("img", { name: /Live 3D Simulation Robot Viewport/i }).textContent)
        .toContain("1 CAD mesh(es)");
    });

    fireEvent.click(screen.getByRole("button", { name: /^Clear$/i }));
    await waitFor(() => {
      expect(screen.getByRole("img", { name: /Live 3D Simulation Robot Viewport/i }).textContent)
        .not.toContain("CAD mesh(es)");
    });
  });
});
