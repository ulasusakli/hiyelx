# Deploying HIYELX Studio (`auth.hiyelx.com` & `app.hiyelx.com`) on Vercel + Supabase

HIYELX Runtime (`uv run hiyelx ...`) always remains **100% local-first** and never requires cloud auth or a network connection to run robots. This guide covers deploying the optional hosted Studio Control Plane & Community Hub on **Vercel** and **Supabase** ([ADR 0010](../decisions/0010-cloud-auth-rbac-and-community-hub.md)).

---

## 1. Deploy `studio-app` to Vercel

1. In Vercel, create a new project pointing to this Git repository and set **Root Directory** to `studio-app`.
2. Vercel automatically reads [`studio-app/vercel.json`](../../studio-app/vercel.json):
   - **Install Command:** `pnpm install --frozen-lockfile`
   - **Build Command:** `pnpm build:cloud`
   - **Output Directory:** `apps/desktop/dist-cloud`
   - **SPA Rewrites:** `/signin`, `/register`, `/legal/*`, `/w/*`, `/community`, `/@*` all serve `index.html`.
3. Configure Environment Variables in Vercel:
   - `VITE_HIYELX_MODE=cloud` *(required for hosted landing page & auth gate)*
   - `VITE_SUPABASE_URL` *(project root URL `https://<project-ref>.supabase.co`, without `/rest/v1` — leave blank for zero-DB preview mode)*
   - `VITE_SUPABASE_ANON_KEY` *(optional — supports both legacy JWT `anon` keys and modern `sb_publishable_...` keys)*
   - `VITE_AUTH_ORIGIN` *(optional — auto-detects your active Vercel `window.location.origin` when omitted)*
   - `VITE_APP_ORIGIN` *(optional — auto-detects your active Vercel `window.location.origin` when omitted)*

Once deployed, the single Vercel project immediately serves:
- `/` — HIYELX Product Landing Page (`hiyelx.com` / `hiyelx.vercel.app`) with top-right **Sign In** and **Get Started**
- `/signin` — Sign In (Google OAuth + Email/Password)
- `/register` — Register (Google + Email/Password + unique `@username` + HIYELX Legal consent)
- `/legal/terms`, `/legal/privacy`, `/legal/agreement` — HIYELX Legal documents
- `/w/<workspace-slug>` — Workspace Fleet Console (Workspace Members & Machines)
- `/community` — Open Robotics Community Hub
- `/@<username>` and `/@<username>/<machine-slug>` — Developer Profiles & Machine Packages

When DNS is ready, add `hiyelx.com`, `auth.hiyelx.com`, and `app.hiyelx.com` as custom domains on the same Vercel project; the router automatically serves the product landing page on `hiyelx.com`, `/signin` on `auth.hiyelx.com`, and the Studio console on `app.hiyelx.com`.

---

## 2. Enable Persistent Auth, Workspace RBAC & Community DB on Supabase

1. Create a Supabase project and run [`supabase/migrations/0001_hiyelx_control_plane.sql`](../../supabase/migrations/0001_hiyelx_control_plane.sql), [`supabase/migrations/0002_fix_signup_trigger_and_grants.sql`](../../supabase/migrations/0002_fix_signup_trigger_and_grants.sql), [`supabase/migrations/0003_workspace_scoped_machines.sql`](../../supabase/migrations/0003_workspace_scoped_machines.sql), and [`supabase/migrations/0004_simplify_roles_and_verify_relations.sql`](../../supabase/migrations/0004_simplify_roles_and_verify_relations.sql) in the SQL Editor (or via `supabase db push`). Migrations `0003` + `0004` remove `team_id NOT NULL`, simplify workspace roles strictly to **Owner / Admin / Member**, repair all relational links and non-recursive RLS helpers, and reload the PostgREST schema cache.
2. In **Authentication → Providers**:
   - Enable **Email** (password auth).
   - Enable **Google** OAuth and paste your Google Cloud OAuth Client ID & Secret.
3. In **Authentication → URL Configuration**:
   - Set Site URL to `https://app.hiyelx.com` (or your Vercel URL).
   - Add Redirect URLs: `https://app.hiyelx.com/**`, `https://auth.hiyelx.com/**`, and your `https://*.vercel.app/**` preview pattern.
4. Paste `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` into Vercel Environment Variables and redeploy.

---

## 3. Connect Your Local Workstation / IDE Live to `app.hiyelx.com`

Start the local HIYELX StudioHost on a fixed port and explicitly allowlist your hosted Studio origin:

```bash
uv run hiyelx studio --web --port 8765 \
  --allow-origin https://app.hiyelx.com \
  --write-credentials api-key.json
```

- `StudioHost` stays bound strictly to `127.0.0.1:8765`, requires the 256-bit `X-HIYELX-Studio-Capability` token, and emits exact-origin CORS + `Access-Control-Allow-Private-Network: true` **only** for origins passed via `--allow-origin` (never `*`).
- Paste the printed Launch URL into **Connect → Step 01** inside `app.hiyelx.com`, and run your Python scripts in VS Code / Cursor / PyCharm with `api-key.json` to see live `ONLINE` status and 3D Operate motion in real time.
