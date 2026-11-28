# Security & Safety Policy

## Security Boundaries

HIYELX enforces defense-in-depth for local robotics development:

- **Local Loopback Only:** `StudioHost` binds exclusively to IPv4 loopback `127.0.0.1` on an OS-assigned ephemeral port (`port=0`). `0.0.0.0`, `::`, and external network listeners are prohibited by default.
- **256-Bit Capability Token:** Each `StudioHost` session generates a single-use cryptographic token (`secrets.token_urlsafe(32)`), delivered via URL fragment (`#capability=...`), immediately stripped from browser history, held only in memory, and verified in constant time via `X-HIYELX-Studio-Capability`.
- **Host & Origin Hardening:** Strict `Host` validation (`421` against DNS rebinding), strict `Origin` checks (`403` against CSRF), zero permissive CORS headers, and strict CSP/framing headers.
- **Private Runtime Control Socket:** Local runtime sessions communicate over a current-user-only (`0700`) Unix-domain socket with sanitized, fail-closed error responses.
- **Zero Dynamic Code Imports from Config:** `hiyelx.yaml` is strictly declarative data; loading or validating configuration never imports Python modules or opens hardware ports.

## Safety Disclosure

HIYELX's Pre-Flight gates, collision clearance checks, operation deadlines, and `safe_stop()` handlers provide a deterministic best-effort software engineering baseline. **HIYELX is not a certified functional-safety controller (e.g., ISO 13849 / IEC 61508).** Always maintain an independent physical emergency stop and power cutoff when operating real actuators.

## Reporting a Vulnerability

Please report security issues privately through GitHub Security Advisories on this repository rather than opening a public issue. Include:

1. Affected component (`hiyelx` Python package, `StudioHost`, or `studio-app/`).
2. Minimal reproduction steps and impact assessment.
3. Suggested mitigation, if known.

We aim to acknowledge reports within 72 hours and coordinate a fix before public disclosure.
