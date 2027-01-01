-- HIYELX Control Plane Migration 0004:
-- 1. Simplifies `public.workspace_members.role` strictly to 3 roles:
--      - `workspace_owner` (Owner)
--      - `workspace_admin` (Admin)
--      - `member`          (Member)
--    Migrates any legacy `robotics_engineer`, `fleet_operator`, `viewer` rows to `member`.
-- 2. Audits and hardens all relational links, triggers, and RLS policies across:
--      `auth.users` -> `profiles` -> `workspaces` -> `workspace_members` -> `machines` -> `machine_heartbeats`
-- 3. Self-heals any orphaned rows (ensures every `auth.users` has a `profiles` row, every
--    `workspaces.created_by` has a `workspace_owner` membership, and every profile has at least 1 workspace).
-- 4. Adds automatic `updated_at` triggers and flushes the PostgREST schema cache (`NOTIFY pgrst`).

-- 1. Simplify workspace roles strictly to Owner, Admin, Member
update public.workspace_members
set role = 'member'
where role not in ('workspace_owner', 'workspace_admin', 'member');

alter table public.workspace_members
  drop constraint if exists workspace_members_role_check;

alter table public.workspace_members
  add constraint workspace_members_role_check
  check (role in ('workspace_owner', 'workspace_admin', 'member'));

-- 2. Ensure `machines.team_id` stays nullable and non-blocking
alter table public.machines
  alter column team_id drop not null;

alter table public.machines
  drop constraint if exists machines_team_id_fkey;

alter table public.machines
  add constraint machines_team_id_fkey
  foreign key (team_id) references public.teams (id) on delete set null;

-- 3. Automatic `updated_at` trigger for profiles, workspaces, and machines
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute procedure public.set_updated_at();

drop trigger if exists trg_workspaces_updated_at on public.workspaces;
create trigger trg_workspaces_updated_at
  before update on public.workspaces
  for each row execute procedure public.set_updated_at();

drop trigger if exists trg_machines_updated_at on public.machines;
create trigger trg_machines_updated_at
  before update on public.machines
  for each row execute procedure public.set_updated_at();

-- 4. Non-recursive SECURITY DEFINER RBAC helpers (3 roles: Owner, Admin, Member)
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
      and wm.role in ('workspace_owner', 'workspace_admin', 'member')
  );
$$;

-- 5. Auto-register workspace creator as `workspace_owner`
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

-- 6. Clean RLS policies across Workspaces, Workspace Members, Machines, and Heartbeats
drop policy if exists "workspaces_member_read" on public.workspaces;
create policy "workspaces_member_read" on public.workspaces for select
  using (public.is_workspace_member(id) or created_by = auth.uid());

drop policy if exists "workspaces_authenticated_insert" on public.workspaces;
create policy "workspaces_authenticated_insert" on public.workspaces for insert
  with check (auth.uid() = created_by);

drop policy if exists "workspaces_admin_update" on public.workspaces;
create policy "workspaces_admin_update" on public.workspaces for update
  using (public.is_workspace_admin(id) or created_by = auth.uid())
  with check (public.is_workspace_admin(id) or created_by = auth.uid());

drop policy if exists "workspaces_admin_delete" on public.workspaces;
create policy "workspaces_admin_delete" on public.workspaces for delete
  using (public.is_workspace_admin(id) or created_by = auth.uid());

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

-- 7. Self-heal any orphaned auth/profile/workspace/member rows (idempotent)
do $$
declare
  u record;
  w record;
  v_handle text;
  v_display text;
  v_ws_slug text;
  v_ws_id uuid;
begin
  -- 7a. Ensure every auth.users row has a public.profiles row
  for u in
    select au.id, au.email, au.raw_user_meta_data, au.raw_app_meta_data
    from auth.users au
    left join public.profiles p on p.id = au.id
    where p.id is null and au.email is not null
  loop
    v_handle := lower(trim(leading '@' from coalesce(u.raw_user_meta_data ->> 'username', '')));
    if v_handle = '' or v_handle !~ '^[a-z0-9][a-z0-9_-]{2,29}$' then
      v_handle := 'dev-' || substr(u.id::text, 1, 8);
    end if;
    if exists (select 1 from public.profiles where username = v_handle) then
      v_handle := left(v_handle, 20) || '-' || substr(u.id::text, 1, 6);
    end if;
    v_display := coalesce(nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''), v_handle);

    insert into public.profiles (id, email, username, display_name, auth_provider)
    values (
      u.id,
      lower(u.email),
      v_handle,
      v_display,
      case when coalesce(u.raw_app_meta_data ->> 'provider', '') = 'google' then 'google' else 'email' end
    )
    on conflict (id) do nothing;
  end loop;

  -- 7b. Ensure every workspace creator is a workspace_owner in workspace_members
  for w in
    select ws.id, ws.created_by
    from public.workspaces ws
    where ws.created_by is not null
  loop
    insert into public.workspace_members (workspace_id, user_id, role, all_teams_access)
    values (w.id, w.created_by, 'workspace_owner', true)
    on conflict (workspace_id, user_id) do nothing;
  end loop;

  -- 7c. Ensure every profile belongs to at least one workspace
  for u in
    select p.id, p.username, p.display_name
    from public.profiles p
    where not exists (
      select 1 from public.workspace_members wm where wm.user_id = p.id
    )
  loop
    v_ws_slug := lower(regexp_replace(u.username, '[^a-z0-9-]+', '-', 'g'));
    v_ws_slug := trim(both '-' from v_ws_slug);
    if v_ws_slug = '' or v_ws_slug !~ '^[a-z0-9]' then
      v_ws_slug := 'lab';
    end if;
    v_ws_slug := left(v_ws_slug, 50) || '-ws-' || substr(u.id::text, 1, 4);

    insert into public.workspaces (name, slug, description, created_by)
    values (u.display_name || ' Workspace', v_ws_slug, 'Personal HIYELX Robotics Workspace', u.id)
    returning id into v_ws_id;

    insert into public.workspace_members (workspace_id, user_id, role, all_teams_access)
    values (v_ws_id, u.id, 'workspace_owner', true)
    on conflict (workspace_id, user_id) do nothing;
  end loop;
end;
$$;

-- 8. Explicit PostgREST role grants & immediate schema cache reload
grant usage on schema public to anon, authenticated;
grant select on public.profiles, public.community_machines, public.community_stars to anon, authenticated;
grant select, insert, update, delete on
  public.profiles,
  public.workspaces,
  public.workspace_members,
  public.machines,
  public.machine_heartbeats,
  public.community_machines,
  public.community_stars
to authenticated;
grant execute on function
  public.is_workspace_member(uuid),
  public.is_workspace_admin(uuid),
  public.can_edit_workspace(uuid)
to anon, authenticated;

notify pgrst, 'reload schema';
