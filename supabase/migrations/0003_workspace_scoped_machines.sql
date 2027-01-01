-- HIYELX Control Plane Migration 0003:
-- 1. Simplifies Control Plane scope strictly to Workspaces + Workspace Members + Machines
--    (makes `public.machines.team_id` optional so Teams are no longer required).
-- 2. Fixes recursive RLS on `public.workspace_members` by using SECURITY DEFINER helpers
--    (`is_workspace_member`, `can_edit_workspace`, `is_workspace_admin`), eliminating
--    PostgreSQL 42P17 (`infinite recursion detected in policy for relation "workspace_members"`).
-- 3. Adds `workspaces_admin_delete` policy, allows workspace creators to read their newly
--    inserted workspace row immediately, and grants workspace editors (`owner`, `admin`,
--    `robotics_engineer`) full CRUD on workspace machines.
-- 4. Updates `handle_new_auth_user()` so new accounts provision Profile + Workspace +
--    Workspace Member without creating legacy Teams rows.

-- 1. Make `machines.team_id` optional and non-blocking on delete
alter table public.machines
  alter column team_id drop not null;

alter table public.machines
  drop constraint if exists machines_team_id_fkey;

alter table public.machines
  add constraint machines_team_id_fkey
  foreign key (team_id) references public.teams(id) on delete set null;

-- 2. Non-recursive SECURITY DEFINER workspace RBAC helpers
create or replace function public.is_workspace_member(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.workspace_members wm
    where wm.workspace_id = p_workspace_id
      and wm.user_id = auth.uid()
  );
$$;

create or replace function public.is_workspace_admin(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.workspace_members wm
    where wm.workspace_id = p_workspace_id
      and wm.user_id = auth.uid()
      and wm.role in ('workspace_owner', 'workspace_admin')
  );
$$;

create or replace function public.can_edit_workspace(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.workspace_members wm
    where wm.workspace_id = p_workspace_id
      and wm.user_id = auth.uid()
      and wm.role in ('workspace_owner', 'workspace_admin', 'robotics_engineer')
  );
$$;

-- 3. Auto-add creator as workspace_owner whenever a new workspace is created via PostgREST
create or replace function public.handle_new_workspace()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.created_by is not null then
    insert into public.workspace_members (workspace_id, user_id, role, all_teams_access)
    values (new.id, new.created_by, 'workspace_owner', true)
    on conflict (workspace_id, user_id) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists on_workspace_created on public.workspaces;
create trigger on_workspace_created
  after insert on public.workspaces
  for each row execute procedure public.handle_new_workspace();

-- 4. Update signup trigger: Profile + Workspace + Workspace Owner (no Teams required)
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
  values (v_ws_id, new.id, 'workspace_owner', true)
  on conflict (workspace_id, user_id) do nothing;

  return new;
end;
$$;

-- 5. Replace recursive and team-gated RLS policies with clean Workspace + Workspace Members RLS
drop policy if exists "workspaces_member_read" on public.workspaces;
create policy "workspaces_member_read" on public.workspaces for select
  using (public.is_workspace_member(id) or created_by = auth.uid());

drop policy if exists "workspaces_admin_update" on public.workspaces;
create policy "workspaces_admin_update" on public.workspaces for update
  using (public.is_workspace_admin(id));

drop policy if exists "workspaces_admin_delete" on public.workspaces;
create policy "workspaces_admin_delete" on public.workspaces for delete
  using (public.is_workspace_admin(id));

drop policy if exists "workspaces_authenticated_insert" on public.workspaces;
create policy "workspaces_authenticated_insert" on public.workspaces for insert
  with check (auth.uid() = created_by);

drop policy if exists "workspace_members_read" on public.workspace_members;
create policy "workspace_members_read" on public.workspace_members for select
  using (public.is_workspace_member(workspace_id) or user_id = auth.uid());

drop policy if exists "workspace_members_admin_write" on public.workspace_members;
create policy "workspace_members_admin_write" on public.workspace_members for all
  using (public.is_workspace_admin(workspace_id))
  with check (public.is_workspace_admin(workspace_id));

drop policy if exists "machines_scoped_read" on public.machines;
create policy "machines_scoped_read" on public.machines for select
  using (public.is_workspace_member(workspace_id));

drop policy if exists "machines_engineer_write" on public.machines;
create policy "machines_engineer_write" on public.machines for insert
  with check (public.can_edit_workspace(workspace_id));

drop policy if exists "machines_engineer_update" on public.machines;
create policy "machines_engineer_update" on public.machines for update
  using (public.can_edit_workspace(workspace_id))
  with check (public.can_edit_workspace(workspace_id));

drop policy if exists "machines_admin_delete" on public.machines;
create policy "machines_admin_delete" on public.machines for delete
  using (public.can_edit_workspace(workspace_id));

drop policy if exists "heartbeats_scoped_read" on public.machine_heartbeats;
create policy "heartbeats_scoped_read" on public.machine_heartbeats for select
  using (public.is_workspace_member(workspace_id));

drop policy if exists "heartbeats_member_upsert" on public.machine_heartbeats;
create policy "heartbeats_member_upsert" on public.machine_heartbeats for all
  using (public.is_workspace_member(workspace_id))
  with check (public.is_workspace_member(workspace_id));

-- 6. Explicit grants for new helper functions
grant execute on function
  public.is_workspace_member(uuid),
  public.is_workspace_admin(uuid),
  public.can_edit_workspace(uuid)
to anon, authenticated;
