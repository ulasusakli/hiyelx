-- HIYELX Control Plane Patch 0002:
-- 1. Fixes `handle_new_auth_user()` so usernames containing underscores (`_`) or short email
--    prefixes always produce a valid, unique `workspaces.slug` (`^[a-z0-9][a-z0-9-]{1,62}$`).
-- 2. Adds explicit PostgREST `GRANT` permissions for `anon` and `authenticated` roles
--    (row-level visibility remains strictly enforced by RLS policies).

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
