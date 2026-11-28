# ADR 0002: Local-First Studio Stack, Single Authority & Loopback Security Boundary

- **Status:** Accepted
- **Date:** 2026-11-28 (Consolidated v1.0 Baseline)

## Context

HIYELX Studio provides visual configuration, motion planning, 3D simulation, and live telemetry replay. Without strict process and security boundaries, browser-based tooling introduces port contention, DNS rebinding / CSRF risks, and cloud lock-in.

## Decision

1. **Single Execution Authority:** HIYELX Studio never opens USB, Serial, CAN, or GPIO ports directly. HIYELX Runtime owns device locking, command arbitration, operation deadlines, and `safe_stop()`. Closing Studio never terminates an active runtime process.
2. **Local-First Invariant:** Core robotics operation and Studio (`hiyelx studio --web`) work 100% offline on `127.0.0.1` with zero required cloud service, CDN asset fetch, or Supabase dependency.
3. **Studio Frontend Stack (`studio-app/`):** React 18+, strict TypeScript (zero `any`), Vite, Zustand (ephemeral UI state only), TanStack Query (runtime cache), React Flow + ELK.js (visual layout only), Three.js WebGL2 (3D stage), Vitest + Testing Library, with optional Tauri 2 desktop packaging.
4. **Defense-in-Depth Loopback Security (`StudioHost`):**
   - Bind strictly to `127.0.0.1` on an ephemeral port (`port=0`).
   - Issue a per-session 256-bit capability token (`secrets.token_urlsafe(32)`) via URL fragment (`#capability=...`), strip it immediately with `history.replaceState`, hold it only in memory, and verify it via `X-HIYELX-Studio-Capability` in constant time.
   - Enforce exact `Host` checks (`421`), exact `Origin` checks (`403`), zero permissive CORS headers, strict CSP, and bounded 15–30 Hz SSE ring buffers with explicit sequence-gap detection.

## Consequences

- **Positive:** Safe local browser execution, zero cloud dependency for robotics engineers, and clean separation between visual design and hardware execution.
- **Trade-offs:** Dual local/cloud web builds require disciplined feature gating (`VITE_HIYELX_MODE=local | cloud`) and strict API contract tests.
