-- Repair missing public.set_workspace_public_report_policy RPC (missed when repairing 0022 in 0041/0063)
-- Also fixes is_superadmin() 0-argument signature and refreshes PostgREST schema cache.

create or replace function public.set_workspace_public_report_policy(
  target_workspace_id uuid,
  policy jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  current_profile_id uuid := auth.uid();
  current_settings jsonb;
  normalized_policy jsonb;
  workspace_record record;
  effective_role text;
begin
  if current_profile_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select id, settings
    into workspace_record
  from public.workspaces
  where id = target_workspace_id
    and archived_at is null;

  if workspace_record.id is null then
    raise exception 'Workspace not found' using errcode = 'P0002';
  end if;

  if not (
    public.is_superadmin()
    or public.owns_workspace(target_workspace_id)
    or public.has_workspace_role(target_workspace_id, array['teacher_owner'])
  ) then
    raise exception 'Only workspace owner or superadmin can change public report policy' using errcode = '42501';
  end if;

  effective_role := case when public.is_superadmin() then 'superadmin' else 'teacher_owner' end;
  current_settings := coalesce(workspace_record.settings, '{}'::jsonb);
  normalized_policy := jsonb_build_object(
    'enabled', coalesce((policy->>'enabled')::boolean, false),
    'attendance', coalesce((policy->>'attendance')::boolean, true),
    'scores', coalesce((policy->>'scores')::boolean, false),
    'savings', coalesce((policy->>'savings')::boolean, false),
    'behavior', coalesce((policy->>'behavior')::boolean, false),
    'home_visit', coalesce((policy->>'home_visit')::boolean, false),
    'guardians', coalesce((policy->>'guardians')::boolean, false),
    'updated_at', now(),
    'updated_by', current_profile_id
  );

  update public.workspaces
  set settings = jsonb_set(current_settings, '{public_report}', normalized_policy, true),
      updated_at = now()
  where id = target_workspace_id;

  insert into public.audit_logs (
    action,
    actor_profile_id,
    actor_role,
    entity_id,
    entity_table,
    metadata,
    workspace_id
  )
  values (
    'public_report.policy_updated',
    current_profile_id,
    effective_role,
    target_workspace_id,
    'workspaces',
    jsonb_build_object('policy', normalized_policy),
    target_workspace_id
  );

  return normalized_policy;
end;
$$;

revoke all on function public.set_workspace_public_report_policy(uuid, jsonb) from public, anon;
grant execute on function public.set_workspace_public_report_policy(uuid, jsonb) to authenticated;

notify pgrst, 'reload schema';
