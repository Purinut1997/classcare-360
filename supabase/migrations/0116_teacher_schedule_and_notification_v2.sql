-- 0116_teacher_schedule_and_notification_v2.sql
-- 1. Per-teacher personal timetable table (Expand-and-Contract with fallback to workspace_schedule_settings).
-- 2. summary_preview column + teacher-scoped RPC to inspect own Telegram delivery history.

create table if not exists public.teacher_schedule_settings (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  profile_id uuid not null,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, profile_id),
  constraint teacher_schedule_settings_membership_fk
    foreign key (workspace_id, profile_id)
    references public.workspace_memberships (workspace_id, profile_id)
    on delete cascade
);

create index if not exists teacher_schedule_settings_profile_idx
  on public.teacher_schedule_settings (profile_id, workspace_id);

drop trigger if exists teacher_schedule_settings_touch_updated_at on public.teacher_schedule_settings;
create trigger teacher_schedule_settings_touch_updated_at
before update on public.teacher_schedule_settings
for each row execute function public.touch_updated_at();

alter table public.teacher_schedule_settings enable row level security;

drop policy if exists "teachers_read_own_schedule_settings" on public.teacher_schedule_settings;
create policy "teachers_read_own_schedule_settings"
on public.teacher_schedule_settings
for select
to authenticated
using (
  public.is_superadmin()
  or (
    profile_id = auth.uid()
    and public.has_workspace_role(workspace_id, array['teacher_owner', 'teacher_member'])
  )
);

drop policy if exists "teachers_create_own_schedule_settings" on public.teacher_schedule_settings;
create policy "teachers_create_own_schedule_settings"
on public.teacher_schedule_settings
for insert
to authenticated
with check (
  public.is_superadmin()
  or (
    profile_id = auth.uid()
    and public.has_workspace_role(workspace_id, array['teacher_owner', 'teacher_member'])
  )
);

drop policy if exists "teachers_update_own_schedule_settings" on public.teacher_schedule_settings;
create policy "teachers_update_own_schedule_settings"
on public.teacher_schedule_settings
for update
to authenticated
using (
  public.is_superadmin()
  or (
    profile_id = auth.uid()
    and public.has_workspace_role(workspace_id, array['teacher_owner', 'teacher_member'])
  )
)
with check (
  public.is_superadmin()
  or (
    profile_id = auth.uid()
    and public.has_workspace_role(workspace_id, array['teacher_owner', 'teacher_member'])
  )
);

alter table public.teacher_notification_delivery_log
  add column if not exists summary_preview text;

create or replace function public.get_my_notification_delivery_log(
  target_workspace_id uuid,
  limit_rows integer default 20
)
returns table (
  delivery_key text,
  delivery_kind text,
  status text,
  summary_preview text,
  error_message text,
  created_at timestamptz,
  completed_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_limit integer := least(50, greatest(1, coalesce(limit_rows, 20)));
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  if not (
    public.is_superadmin()
    or public.has_workspace_role(target_workspace_id, array['teacher_owner', 'teacher_member'])
  ) then
    raise exception 'Not authorized';
  end if;

  return query
    select
      l.delivery_key,
      l.delivery_kind,
      l.status,
      l.summary_preview,
      l.error_message,
      l.created_at,
      l.completed_at
    from public.teacher_notification_delivery_log l
    where l.workspace_id = target_workspace_id
      and l.profile_id = v_uid
    order by l.created_at desc
    limit v_limit;
end;
$$;

revoke all on function public.get_my_notification_delivery_log(uuid, integer) from public, anon;
grant execute on function public.get_my_notification_delivery_log(uuid, integer) to authenticated;

notify pgrst, 'reload schema';
