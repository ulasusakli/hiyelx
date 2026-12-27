# Security & Safety Policy

## Supported Versions

| Version | Security Updates |
|---|---|
| `2.0.0-alpha.x` (Active Pre-Seed GA Track) | Active |
| `1.4.x` (Shipped Baseline) | Active |
| `1.0.x` – `1.2.x` | Upgrade to `1.4.0+` recommended |
| `< 1.0.0` | Unsupported |

---

## Local Security Boundaries

HIYELX enforces defense-in-depth across local runtime sessions, `StudioHost`, and the `hiyelx.Machine` Python SDK:

- **IPv4 Loopback Only:** `StudioHost` binds exclusively to `127.0.0.1` on an OS-assigned ephemeral port (`port=0`). Wildcard (`0.0.0.0`, `::`) and external network listeners are prohibited by default.
- **256-Bit Ephemeral Capability Token:** Every `StudioHost` session generates a single-use cryptographic token (`secrets.token_urlsafe(32)`):
  - Delivered to browser clients once via URL fragment (`#capability=...`), immediately stripped via `history.replaceState`, and held only in memory.
  - Exportable locally as `api-key.json` solely for loopback `hiyelx.Machine` scripts on the same machine (`Never commit api-key.json` — `.env*` and local secrets are git-ignored).
  - Verified in constant time (`secrets.compare_digest`) via `X-HIYELX-Studio-Capability` on every `/api/v1/*` request.
- **DNS Rebinding, CSRF & Payload Guards:** Strict `Host` validation (`421 Misdirected Request`), strict `Origin` validation (`403 Forbidden`), zero permissive CORS headers, strict `Content-Security-Policy` and `X-Frame-Options: DENY`, and explicit request-body size limits on allow-listed POST endpoints (`/api/v1/machine/command`, `/api/v1/motion/plan`, `/api/v1/simulation/forge`, `/api/v1/policy/shield`, `/api/v1/library/designs`).
- **Private Runtime Control Socket:** Local foreground runtime processes communicate over a current-user-only (`0700`) Unix-domain socket with sanitized, fail-closed error payloads that never leak filesystem paths or capability tokens.
- **Declarative Configuration & Symlink Guards:** `robot.yaml` (`v2`), `hiyelx.yaml` (`v3`), and `design.yaml` are strictly validated data (`extra="forbid"`). Loading or validating configuration never dynamically imports Python modules, executes shell commands, or opens hardware ports. Bundled Studio web assets (`resolve_web_app_bundle` and `scripts/bundle_studio_web.py`) fail closed on symlinks.

---

## Physical & Embodied-AI Safety Disclosure

- **Best-Effort Engineering Baseline:** Pre-Flight checks, `FrameTree` / `CollisionChecker` clearance guards, operation deadlines, fail-closed `PolicyShield`, and reverse-DAG `safe_stop()` handlers provide deterministic software reliability. **HIYELX is not a certified functional-safety system (e.g., ISO 13849, IEC 61508, ISO 10218).**
- **Mandatory Physical Cutoff:** Python user-space scheduling cannot guarantee hard real-time bounds. Always operate physical actuators with an independent, reachable hardware emergency stop (E-stop) and physical power cutoff.
- **Opt-In Hardware Gate:** Automated `pytest` suites never touch physical serial, USB, or CAN ports unless explicit operator consent environment variables and `-m hardware` are supplied.

---

## Reporting a Vulnerability

Please report security vulnerabilities or loopback boundary bypasses **privately** via [**GitHub Security Advisories**](https://github.com/ulasusakli/hiyelx/security/advisories/new) rather than opening a public issue. Include:

1. Affected subsystem (`hiyelx` Python runtime, `StudioHost`, `hiyelx.Machine` client, or `studio-app/`).
2. Minimal reproduction steps and security/safety impact assessment.
3. Suggested mitigation, if available.

We aim to acknowledge reports within **72 hours** and coordinate remediation prior to public disclosure.
