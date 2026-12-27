-- HIYELX Cloud Control Plane Schema (auth.hiyelx.com + app.hiyelx.com)
-- ADR 0010: Unique Developer Handles (@username), Workspace-Owned Machines,
-- Team-Scoped RBAC, Live IDE/Runtime Heartbeats, and Open Community Hub.
--
-- Note: HIYELX Runtime remains 100% local-first and never requires this database to run robots.

create extension if not exists pgcrypto;

-- ============================================================================
-- 1. Developer Profiles (1:1 with auth.users, globally unique @username)
-- ============================================================================
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  username text not null unique
    check (username ~ '^[a-z0-9][a-z0-9_-]{2,29}$')
    check (username not in (
      'admin','api','app','auth','community','docs','explore','legal',
      'login','privacy','register','settings','signin','signup','studio',
      'support','team','teams','terms','w','workspace','workspaces'
    )),
  display_name text not null,
  role_title text not null default 'Robotics Engineer',
  bio text not null default '',
  auth_provider text not null default 'email' check (auth_provider in ('google', 'email')),
  verified boolean not null default false,
  accepted_terms_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ============================================================================
-- 2. Workspaces & Flat Teams (Workspace -> Team -> Machine)
-- ============================================================================
create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  description text not null default '',
  default_physics_engine text not null default 'kinematic'
    check (default_physics_engine in ('kinematic', 'mujoco')),
  default_motion_profile text not null default 'toppra'
    check (default_motion_profile in ('toppra', 's_curve', 'smooth')),
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null,
  slug text not null check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  description text not null default '',
  created_at timestamptz not null default now(),
  unique (workspace_id, slug)
);

-- ============================================================================
-- 3. Membership & Team-Scoped RBAC
-- ============================================================================
create table if not exists public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (
    role in ('workspace_owner', 'workspace_admin', 'robotics_engineer', 'fleet_operator', 'viewer')
  ),
  all_teams_access boolean not null default false,
  invited_by uuid references public.profiles (id) on delete set null,
  joined_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create table if not exists public.team_members (
  team_id uuid not null references public.teams (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  team_role text not null default 'member' check (team_role in ('lead', 'member', 'viewer')),
  assigned_at timestamptz not null default now(),
  primary key (team_id, user_id)
);

-- ============================================================================
-- 4. Workspace-Owned Machines (NEVER user-owned!) + Live Presence Heartbeats
-- ============================================================================
create table if not exists public.machines (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  team_id uuid not null references public.teams (id) on delete restrict,
  name text not null,
  slug text not null check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  archetype text not null default 'manipulator'
    check (archetype in ('manipulator', 'mobile', 'gimbal', 'custom')),
  compute_target text not null default 'local-runtime'
    check (compute_target in ('local-runtime', 'edge-hardware')),
  robot_yaml text not null default '',
  environment_yaml text not null default '',
  motion_sequences_json jsonb not null default '[]'::jsonb,
  starter_files_json jsonb not null default '[]'::jsonb,
  forked_from_ref text,
  published_community_ref text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, slug)
);

create table if not exists public.machine_heartbeats (
  machine_id uuid primary key references public.machines (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  status text not null check (status in ('online', 'offline')),
  host_origin text not null default 'http://127.0.0.1:8765',
  latency_ms double precision,
  revision integer not null default 0,
  active_step text,
  last_seen_at timestamptz not null default now()
);

-- ============================================================================
-- 5. Open Community Hub (`/@<username>/<slug>`) & Stars
-- ============================================================================
create table if not exists public.community_machines (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique,
  slug text not null check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  name text not null,
  summary text not null default '',
  version text not null default '1.0.0',
  license text not null default 'Apache-2.0' check (license in ('Apache-2.0', 'MIT', 'BSD-3-Clause')),
  publisher_user_id uuid not null references public.profiles (id) on delete cascade,
  publisher_username text not null references public.profiles (username) on update cascade,
  archetype text not null default 'manipulator',
  dof_count integer not null default 6,
  sim_engine text not null default 'kinematic',
  design_ref text,
  tags text[] not null default '{}',
  verified boolean not null default false,
  stars_count integer not null default 0,
  forks_count integer not null default 0,
  readme_md text not null default '',
  robot_yaml text not null,
  environment_yaml text not null default '',
  routes_json jsonb not null default '[]'::jsonb,
  code_files_json jsonb not null default '[]'::jsonb,
  published_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (publisher_username, slug)
);

create table if not exists public.community_stars (
  community_machine_id uuid not null references public.community_machines (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (community_machine_id, user_id)
);

-- ============================================================================
-- 6. RBAC Helper Functions & Row-Level Security (RLS)
-- ============================================================================
create or replace function public.is_workspace_admin(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
as $$
  select exists (
    select 1
    from public.workspace_members wm
    where wm.workspace_id = p_workspace_id
      and wm.user_id = auth.uid()
      and wm.role in ('workspace_owner', 'workspace_admin')
  );
$$;

create or replace function public.can_access_team(p_workspace_id uuid, p_team_id uuid)
returns boolean
language sql
stable
security definer
as $$
  select exists (
    select 1
    from public.workspace_members wm
    where wm.workspace_id = p_workspace_id
      and wm.user_id = auth.uid()
      and (
        wm.role in ('workspace_owner', 'workspace_admin')
        or wm.all_teams_access = true
        or exists (
          select 1
          from public.team_members tm
          where tm.team_id = p_team_id
            and tm.user_id = auth.uid()
        )
      )
  );
$$;

create or replace function public.can_edit_team(p_workspace_id uuid, p_team_id uuid)
returns boolean
language sql
stable
security definer
as $$
  select exists (
    select 1
    from public.workspace_members wm
    where wm.workspace_id = p_workspace_id
      and wm.user_id = auth.uid()
      and wm.role in ('workspace_owner', 'workspace_admin', 'robotics_engineer')
      and (
        wm.role in ('workspace_owner', 'workspace_admin')
        or wm.all_teams_access = true
        or exists (
          select 1
          from public.team_members tm
          where tm.team_id = p_team_id
            and tm.user_id = auth.uid()
        )
      )
  );
$$;

-- Auto-create Profile + Personal Workspace + Core Robotics Team on signup
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_raw_handle text;
  v_username text;
  v_display text;
  v_ws_slug_base text;
  v_ws_slug text;
  v_ws_id uuid;
  v_team_id uuid;
begin
  v_raw_handle := lower(trim(leading '@' from coalesce(new.raw_user_meta_data ->> 'username', '')));
  if v_raw_handle = '' then
    v_raw_handle := lower(regexp_replace(split_part(coalesce(new.email, 'dev'), '@', 1), '[^a-z0-9_-]+', '-', 'g'));
    v_raw_handle := trim(both '-_' from v_raw_handle);
    if length(v_raw_handle) < 3 then
      v_raw_handle := 'dev-' || substr(new.id::text, 1, 6);
    else
      v_raw_handle := left(v_raw_handle, 24) || '-' || substr(new.id::text, 1, 4);
    end if;
  end if;

  if v_raw_handle !~ '^[a-z0-9][a-z0-9_-]{2,29}$' then
    v_raw_handle := 'dev-' || substr(new.id::text, 1, 8);
  end if;

  if v_raw_handle in (
    'admin','api','app','auth','community','docs','explore','legal',
    'login','privacy','register','settings','signin','signup','studio',
    'support','team','teams','terms','w','workspace','workspaces'
  ) then
    v_raw_handle := left(v_raw_handle, 20) || '-' || substr(new.id::text, 1, 4);
  end if;

  v_username := v_raw_handle;
  v_display := coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), v_username);

  -- workspaces.slug allows only [a-z0-9-] (no underscores), length 2..63, and must be unique.
  v_ws_slug_base := lower(regexp_replace(v_username, '[^a-z0-9-]+', '-', 'g'));
  v_ws_slug_base := trim(both '-' from v_ws_slug_base);
  if v_ws_slug_base = '' or v_ws_slug_base !~ '^[a-z0-9]' then
    v_ws_slug_base := 'lab';
  end if;
  v_ws_slug := left(v_ws_slug_base, 50) || '-lab-' || substr(new.id::text, 1, 4);

  insert into public.profiles (id, email, username, display_name, auth_provider)
  values (
    new.id,
    lower(new.email),
    v_username,
    v_display,
    case when coalesce(new.raw_app_meta_data ->> 'provider', '') = 'google' then 'google' else 'email' end
  );

  insert into public.workspaces (name, slug, description, created_by)
  values (v_display || ' Workspace', v_ws_slug, 'Personal HIYELX Robotics Workspace', new.id)
  returning id into v_ws_id;

  insert into public.workspace_members (workspace_id, user_id, role, all_teams_access)
  values (v_ws_id, new.id, 'workspace_owner', true);

  insert into public.teams (workspace_id, name, slug, description)
  values (v_ws_id, 'Core Robotics Team', 'core-robotics', 'Default engineering team')
  returning id into v_team_id;

  insert into public.team_members (team_id, user_id, team_role)
  values (v_team_id, new.id, 'lead');

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_auth_user();

-- Explicit PostgREST role grants (RLS enforces row-level authorization)
grant usage on schema public to anon, authenticated;
grant select on public.profiles, public.community_machines, public.community_stars to anon, authenticated;
grant select, insert, update, delete on
  public.profiles,
  public.workspaces,
  public.teams,
  public.workspace_members,
  public.team_members,
  public.machines,
  public.machine_heartbeats,
  public.community_machines,
  public.community_stars
to authenticated;
grant execute on function
  public.is_workspace_admin(uuid),
  public.can_access_team(uuid, uuid),
  public.can_edit_team(uuid, uuid)
to anon, authenticated;

-- Enable RLS across all Control Plane tables
alter table public.profiles enable row level security;
alter table public.workspaces enable row level security;
alter table public.teams enable row level security;
alter table public.workspace_members enable row level security;
alter table public.team_members enable row level security;
alter table public.machines enable row level security;
alter table public.machine_heartbeats enable row level security;
alter table public.community_machines enable row level security;
alter table public.community_stars enable row level security;

-- Public Developer Profiles (`/@username`) readable by everyone; editable only by owner
drop policy if exists "profiles_public_read" on public.profiles;
create policy "profiles_public_read" on public.profiles for select using (true);
drop policy if exists "profiles_owner_update" on public.profiles;
create policy "profiles_owner_update" on public.profiles for update using (auth.uid() = id);

-- Workspaces visible strictly to active members
drop policy if exists "workspaces_member_read" on public.workspaces;
create policy "workspaces_member_read" on public.workspaces for select
  using (exists (select 1 from public.workspace_members wm where wm.workspace_id = id and wm.user_id = auth.uid()));
drop policy if exists "workspaces_admin_update" on public.workspaces;
create policy "workspaces_admin_update" on public.workspaces for update
  using (public.is_workspace_admin(id));
drop policy if exists "workspaces_authenticated_insert" on public.workspaces;
create policy "workspaces_authenticated_insert" on public.workspaces for insert
  with check (auth.uid() = created_by);

-- Teams visible strictly to permitted workspace/team members
drop policy if exists "teams_scoped_read" on public.teams;
create policy "teams_scoped_read" on public.teams for select
  using (public.can_access_team(workspace_id, id));
drop policy if exists "teams_admin_write" on public.teams;
create policy "teams_admin_write" on public.teams for all
  using (public.is_workspace_admin(workspace_id));

-- Workspace Memberships
drop policy if exists "workspace_members_read" on public.workspace_members;
create policy "workspace_members_read" on public.workspace_members for select
  using (exists (select 1 from public.workspace_members self where self.workspace_id = workspace_id and self.user_id = auth.uid()));
drop policy if exists "workspace_members_admin_write" on public.workspace_members;
create policy "workspace_members_admin_write" on public.workspace_members for all
  using (public.is_workspace_admin(workspace_id));

-- Team Memberships
drop policy if exists "team_members_read" on public.team_members;
create policy "team_members_read" on public.team_members for select
  using (exists (select 1 from public.teams t where t.id = team_id and public.can_access_team(t.workspace_id, t.id)));
drop policy if exists "team_members_admin_write" on public.team_members;
create policy "team_members_admin_write" on public.team_members for all
  using (exists (select 1 from public.teams t where t.id = team_id and public.is_workspace_admin(t.workspace_id)));

-- Workspace-Owned Machines (Strict Team-Scoped Isolation)
drop policy if exists "machines_scoped_read" on public.machines;
create policy "machines_scoped_read" on public.machines for select
  using (public.can_access_team(workspace_id, team_id));
drop policy if exists "machines_engineer_write" on public.machines;
create policy "machines_engineer_write" on public.machines for insert
  with check (public.can_edit_team(workspace_id, team_id));
drop policy if exists "machines_engineer_update" on public.machines;
create policy "machines_engineer_update" on public.machines for update
  using (public.can_edit_team(workspace_id, team_id));
drop policy if exists "machines_admin_delete" on public.machines;
create policy "machines_admin_delete" on public.machines for delete
  using (public.is_workspace_admin(workspace_id));

-- Machine Live Heartbeats
drop policy if exists "heartbeats_scoped_read" on public.machine_heartbeats;
create policy "heartbeats_scoped_read" on public.machine_heartbeats for select
  using (exists (select 1 from public.machines m where m.id = machine_id and public.can_access_team(m.workspace_id, m.team_id)));
drop policy if exists "heartbeats_member_upsert" on public.machine_heartbeats;
create policy "heartbeats_member_upsert" on public.machine_heartbeats for all
  using (exists (select 1 from public.machines m where m.id = machine_id and public.can_access_team(m.workspace_id, m.team_id)));

-- Open Community Hub (Public Read; Publisher-Owned Write)
drop policy if exists "community_machines_public_read" on public.community_machines;
create policy "community_machines_public_read" on public.community_machines for select using (true);
drop policy if exists "community_machines_publisher_write" on public.community_machines;
create policy "community_machines_publisher_write" on public.community_machines for insert
  with check (auth.uid() = publisher_user_id);
drop policy if exists "community_machines_publisher_update" on public.community_machines;
create policy "community_machines_publisher_update" on public.community_machines for update
  using (auth.uid() = publisher_user_id);
drop policy if exists "community_machines_publisher_delete" on public.community_machines;
create policy "community_machines_publisher_delete" on public.community_machines for delete
  using (auth.uid() = publisher_user_id);

drop policy if exists "community_stars_public_read" on public.community_stars;
create policy "community_stars_public_read" on public.community_stars for select using (true);
drop policy if exists "community_stars_owner_write" on public.community_stars;
create policy "community_stars_owner_write" on public.community_stars for all
  using (auth.uid() = user_id);
