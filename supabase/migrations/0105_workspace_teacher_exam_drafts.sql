-- Add a separate owner/workspace draft; leave legacy metadata untouched for older clients.
create table public.teacher_exam_drafts (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  config jsonb not null default '{}',
  updated_at timestamptz not null default now(),
  primary key(workspace_id, profile_id),
  constraint teacher_exam_draft_object check(jsonb_typeof(config) = 'object')
);
alter table public.teacher_exam_drafts enable row level security;
revoke all on public.teacher_exam_drafts from anon, authenticated;
grant select,insert,update,delete on public.teacher_exam_drafts to authenticated;
create policy teacher_exam_drafts_owner on public.teacher_exam_drafts for all to authenticated
  using(profile_id = auth.uid() and public.has_workspace_capability(workspace_id, 'scores.write'))
  with check(profile_id = auth.uid() and public.has_workspace_capability(workspace_id, 'scores.write'));
